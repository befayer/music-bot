/**
 * Add audio files to the library: match each file to catalog tracks, keep the master,
 * measure loudness and encode HLS renditions (AAC 256 + 128, fMP4, single file with byte ranges).
 *
 *   pnpm ingest <file-or-folder>... [--id <trackId>] [--dry-run] [--force]
 *
 * Matching, in order: --id; a Deezer track id at the start of the file name ("1234567 - Name.flac");
 * the ISRC tag; title + duration (± 3 s), narrowed by the album tag when it helps.
 * Files are stored by content hash, so one recording on an album and a single is stored once.
 * Needs ffmpeg/ffprobe on PATH and DATABASE_URL.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { migrate, sql } from "./db";
import { Storage } from "./storage";

const run = promisify(execFile);
const MASTERS_DIR = resolve(process.env.MASTERS_DIR ?? "storage/masters");
const MEDIA_DIR = resolve(process.env.MEDIA_DIR ?? "storage/media");
const storage = new Storage();
const AUDIO_EXT = new Set([".flac", ".wav", ".aif", ".aiff", ".mp3", ".m4a", ".alac", ".ogg", ".opus"]);
const VARIANTS = [
  { kind: "aac256", bitrate: 256_000 },
  { kind: "aac128", bitrate: 128_000 },
] as const;

// ───────────── args ─────────────

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args.splice(i, 1), true) : false;
};
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const dryRun = flag("--dry-run");
const force = flag("--force");
const forcedId = option("--id");
if (!args.length) {
  console.log("usage: pnpm ingest <file-or-folder>... [--id <trackId>] [--dry-run] [--force]");
  process.exit(1);
}

// ───────────── helpers ─────────────

async function* walk(path: string): AsyncGenerator<string> {
  const s = await stat(path);
  if (s.isFile()) {
    if (AUDIO_EXT.has(extname(path).toLowerCase())) yield path;
    return;
  }
  for (const name of (await readdir(path)).sort()) if (!name.startsWith(".")) yield* walk(join(path, name));
}

const sha256 = (path: string) =>
  new Promise<string>((ok, fail) => {
    const h = createHash("sha256");
    createReadStream(path).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", fail);
  });

type Probe = { duration: number; codec: string; bitrate: number | null; sampleRate: number; bits: number | null; tags: Record<string, string> };

async function probe(path: string): Promise<Probe> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path], { maxBuffer: 32 << 20 });
  const j = JSON.parse(stdout) as {
    format: { duration?: string; bit_rate?: string; tags?: Record<string, string> };
    streams: { codec_type: string; codec_name: string; sample_rate?: string; bits_per_raw_sample?: string; bit_rate?: string; tags?: Record<string, string> }[];
  };
  const a = j.streams.find((s) => s.codec_type === "audio");
  if (!a) throw new Error("no audio stream");
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...a.tags, ...j.format.tags })) tags[k.toLowerCase()] = v;
  return {
    duration: Number(j.format.duration ?? 0),
    codec: a.codec_name,
    bitrate: Number(a.bit_rate ?? j.format.bit_rate) || null,
    sampleRate: Number(a.sample_rate ?? 0),
    bits: Number(a.bits_per_raw_sample) || null,
    tags,
  };
}

/** Integrated loudness (LUFS) and true peak (dBTP), EBU R128. */
async function loudness(path: string): Promise<{ lufs: number | null; peak: number | null }> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", path, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"], { maxBuffer: 256 << 20, timeout: 10 * 60_000, killSignal: "SIGKILL" });
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const num = (re: RegExp) => {
    const m = summary.match(re);
    return m && Number.isFinite(Number(m[1])) ? Number(m[1]) : null;
  };
  return { lufs: num(/I:\s+(-?[\d.]+) LUFS/), peak: num(/True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\((feat|ft|при уч)[^)]*\)|\[(feat|ft)[^\]]*\]/g, " ")
    .replace(/\b(feat|ft)\.? .*$/, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

type CatalogTrack = { id: number; title: string; artists: string[]; duration: number; isrc: string | null; album: string };

async function match(path: string, p: Probe, all: CatalogTrack[]): Promise<{ how: string; tracks: CatalogTrack[] }> {
  const byId = (id: number) => all.filter((t) => t.id === id);
  if (forcedId) return { how: "--id", tracks: byId(Number(forcedId)) };
  const fromName = basename(path).match(/^(\d{6,})(?!\d)/)?.[1];
  if (fromName && byId(Number(fromName)).length) return { how: "id в имени файла", tracks: byId(Number(fromName)) };

  const isrc = (p.tags.isrc ?? p.tags.tsrc ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (isrc) {
    const hits = all.filter((t) => t.isrc === isrc);
    if (hits.length) return { how: `ISRC ${isrc}`, tracks: hits };
  }

  const title = p.tags.title ?? basename(path, extname(path)).replace(/^\d+[\s.\-_]+/, "");
  const artistKey = (s: string) => norm(s).replace(/\bguf\b/g, "гуф");
  const artists = (p.tags.artist ?? "").split(/[,;]/).map(artistKey).filter(Boolean);
  const close = all.filter((t) => norm(t.title) === norm(title) && Math.abs(t.duration - p.duration) <= 3 &&
    (!artists.length || t.artists.some((a) => artists.includes(artistKey(a)))));
  if (!artists.length && new Set(close.map((t) => t.artists.map(artistKey).sort().join(","))).size > 1) {
    throw new Error("несколько исполнителей с таким названием — добавь тег artist или используй --id");
  }
  const album = p.tags.album ? close.filter((t) => norm(t.album) === norm(p.tags.album!)) : [];
  return { how: `название «${title}» + длительность`, tracks: album.length ? album : close };
}

// ───────────── main ─────────────

await migrate();
const all = await sql<CatalogTrack[]>`select t.id, t.title, t.artists, t.duration, t.isrc, a.title as album from tracks t join albums a on a.id = t.album_id where t.status <> 'blocked'`;
if (!all.length) {
  console.log("Каталог в базе пуст — сначала pnpm db:catalog");
  process.exit(1);
}

let ok = 0;
const skipped: string[] = [];
if (Number(process.env.DB_POOL ?? 10) < 2) throw new Error("Ingest requires DB_POOL >= 2");
// Serialize writes across the CLI and workers, including filesystem changes before DB commit.
const lock = await sql.reserve();
await lock`select pg_advisory_lock(217406, 2)`;
try {
for (const input of args) {
  for await (const file of walk(resolve(input))) {
    const name = basename(file);
    try {
      const p = await probe(file);
      if (!Number.isFinite(p.duration) || p.duration < 1 || p.duration > 7200) throw new Error("некорректная длительность (ожидается 1–7200 секунд)");
      const { how, tracks } = await match(file, p, all);
      if (!tracks.length) {
        skipped.push(`${name}: не нашёл в каталоге (title=${p.tags.title ?? "—"}, isrc=${p.tags.isrc ?? p.tags.tsrc ?? "—"}, ${Math.round(p.duration)} с)`);
        continue;
      }
      const off = tracks.filter((t) => Math.abs(t.duration - p.duration) > 10);
      if (off.length && !force) {
        skipped.push(`${name}: длительность ${Math.round(p.duration)} с, а в каталоге ${off.map((t) => `${t.duration} с`).join(", ")} — другая версия? (--force, если всё верно)`);
        continue;
      }
      const label = tracks.map((t) => `${t.title} [${t.album}] #${t.id}`).join("; ");
      if (dryRun) {
        console.log(`✓ ${name} → ${label} (${how})`);
        ok++;
        continue;
      }

      const hash = await sha256(file);
      const dir = `a/${hash.slice(0, 2)}/${hash.slice(0, 16)}`; // relative to MEDIA_DIR
      const masterRel = `${hash.slice(0, 2)}/${hash}${extname(file).toLowerCase()}`;
      const [known] = await sql<{ n: number }[]>`select count(*)::int as n from track_files where kind = 'master' and sha256 = ${hash} and backend = ${storage.backend}`;
      const keys = [`masters/${masterRel}`, ...VARIANTS.flatMap((v) => [`media/${dir}/${v.kind}.mp4`, `media/${dir}/${v.kind}.m3u8`])];
      const complete = known?.n && (await Promise.all(keys.map((k) => storage.exists(k)))).every(Boolean);

      const lossy = !["flac", "pcm_s16le", "pcm_s24le", "pcm_s32le", "alac", "pcm_s16be", "pcm_s24be"].includes(p.codec);
      if (lossy) console.log(`  ! ${name}: исходник сжатый (${p.codec}${p.bitrate ? ` ${Math.round(p.bitrate / 1000)} кбит/с` : ""}) — для лучшего качества нужен FLAC/WAV`);

      let lufs: number | null = null;
      let peak: number | null = null;
      const sizes: Record<string, number> = {};
      if (!complete || force) {
        // Master: kept as delivered, never served.
        await mkdir(join(MASTERS_DIR, hash.slice(0, 2)), { recursive: true });
        await copyFile(file, join(MASTERS_DIR, masterRel));
        ({ lufs, peak } = await loudness(file));

        // Renditions: encode into a temp dir, then swap in atomically.
        const out = join(MEDIA_DIR, dir);
        const tmp = `${out}.tmp-${process.pid}`;
        await rm(tmp, { recursive: true, force: true });
        await mkdir(tmp, { recursive: true });
        const ff = ["-hide_banner", "-loglevel", "error", "-y", "-i", file];
        for (const v of VARIANTS)
          ff.push(
            ...["-map", "0:a:0", "-map_metadata", "-1", "-vn", "-c:a", "aac", "-b:a", String(v.bitrate), "-ar", "44100", "-ac", "2"],
            ...["-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4", "-hls_flags", "single_file"],
            ...["-hls_segment_filename", join(tmp, `${v.kind}.mp4`), join(tmp, `${v.kind}.m3u8`)],
          );
        await run("ffmpeg", ff, { maxBuffer: 64 << 20, timeout: 10 * 60_000, killSignal: "SIGKILL" });
        await rm(out, { recursive: true, force: true });
        await mkdir(join(out, ".."), { recursive: true });
        await rename(tmp, out);
        for (const v of VARIANTS) sizes[v.kind] = (await stat(join(out, `${v.kind}.mp4`))).size;
        // A recording becomes ready only after every object is durable in the chosen backend.
        await storage.putFile(`masters/${masterRel}`, join(MASTERS_DIR, masterRel));
        for (const v of VARIANTS) {
          await storage.putFile(`media/${dir}/${v.kind}.mp4`, join(out, `${v.kind}.mp4`), "audio/mp4");
          await storage.putFile(`media/${dir}/${v.kind}.m3u8`, join(out, `${v.kind}.m3u8`), "application/vnd.apple.mpegurl");
        }
      } else {
        const [prev] = await sql<{ loudness_lufs: number | null; true_peak_db: number | null }[]>`
          select t.loudness_lufs, t.true_peak_db from track_files f join tracks t on t.id = f.track_id where f.kind = 'master' and f.sha256 = ${hash} and f.backend = ${storage.backend} limit 1`;
        lufs = prev?.loudness_lufs ?? null;
        peak = prev?.true_peak_db ?? null;
        const existing = await sql<{ kind: string; bytes: number }[]>`select kind, bytes from track_files where track_id = (select track_id from track_files where kind = 'master' and sha256 = ${hash} and backend = ${storage.backend} limit 1)`;
        for (const v of VARIANTS) sizes[v.kind] = existing.find((f) => f.kind === v.kind)!.bytes;
      }
      const masterSize = (await stat(file)).size;

      await sql.begin(async (tx) => {
        for (const t of tracks) {
          await tx`
            insert into track_files (track_id, kind, path, bytes, bitrate, codec, sha256, backend)
            values (${t.id}, 'master', ${masterRel}, ${masterSize}, ${p.bitrate}, ${p.codec}, ${hash}, ${storage.backend})
            on conflict (track_id, kind) do update set path = excluded.path, bytes = excluded.bytes, bitrate = excluded.bitrate, codec = excluded.codec, sha256 = excluded.sha256, backend = excluded.backend, created_at = now()`;
          for (const v of VARIANTS)
            await tx`
              insert into track_files (track_id, kind, path, bytes, bitrate, codec, backend)
              values (${t.id}, ${v.kind}, ${`${dir}/${v.kind}`}, ${sizes[v.kind]!}, ${v.bitrate}, 'aac', ${storage.backend})
              on conflict (track_id, kind) do update set path = excluded.path, bytes = excluded.bytes, bitrate = excluded.bitrate, codec = excluded.codec, backend = excluded.backend, created_at = now()`;
          await tx`
            update tracks set status = 'ready', loudness_lufs = ${lufs}, true_peak_db = ${peak}, audio_duration = ${p.duration}, ingested_at = now()
            where id = ${t.id} and status <> 'blocked'`;
        }
      });
      ok++;
      console.log(`✓ ${name} → ${label} (${how}; ${lufs ?? "?"} LUFS)`);
      if (storage.backend === "s3" && process.env.KEEP_LOCAL_AUDIO !== "1") {
        await rm(join(MASTERS_DIR, masterRel), { force: true });
        await rm(join(MEDIA_DIR, dir), { recursive: true, force: true });
      }
    } catch (e) {
      skipped.push(`${name}: ошибка — ${(e as Error).message.split("\n")[0]}`);
    }
  }
}
} finally {
  await lock`select pg_advisory_unlock(217406, 2)`;
  lock.release();
}

if (skipped.length) {
  console.log(`\nПропущено ${skipped.length}:`);
  for (const s of skipped) console.log(`  ✗ ${s}`);
}
const [n] = await sql<{ ready: number; total: number }[]>`select count(*) filter (where status = 'ready')::int as ready, count(*)::int as total from tracks`;
console.log(`\n${dryRun ? "Сопоставлено" : "Добавлено"} ${ok}. В каталоге с полной версией: ${n!.ready} из ${n!.total}.`);
await sql.end();
if (skipped.length) process.exitCode = 1;
