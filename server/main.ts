import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { Album, Artist, Catalog, Track } from "../src/types";
import { mediaUrl, readToken, signToken, verifyInitData, type TgUser } from "./auth";
import { migrate, sql } from "./db";

const env = (name: string, fallback?: string) => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`${name} is not set`);
  return v;
};
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const STREAM_SECRET = env("STREAM_SECRET");
const MEDIA_SECRET = env("MEDIA_SECRET");
const MEDIA_DIR = env("MEDIA_DIR", "storage/media");
/** Let a plain browser (no Telegram) stream — for local development only. */
const ALLOW_ANON = process.env.ALLOW_ANON === "1";
/** Comma-separated Telegram user ids allowed to stream full tracks; empty = everyone. Others hear the 30 s preview. */
const ALLOWED = new Set((process.env.ALLOWED_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(Number));
const TTL = 12 * 3600; // a paused track can be resumed hours later
const TARGET_LUFS = -14;
const VARIANTS = { aac256: { bandwidth: 270_000 }, aac128: { bandwidth: 140_000 } } as const;
type Variant = keyof typeof VARIANTS;

const app = new Hono();

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal" }, 500);
});

app.get("/api/health", async (c) => {
  await sql`select 1`;
  return c.json({ ok: true });
});

// ───────────── catalog ─────────────

let catalogCache: { at: number; json: string } | null = null;

async function buildCatalog(): Promise<Catalog> {
  const [artists, albums, tracks] = await Promise.all([
    sql<{ id: number; name: string; picture: string; fans: number; top: string[] }[]>`select id, name, picture, fans, top::text[] as top from artists order by fans desc`,
    sql<(Omit<Album, "trackIds" | "artistId" | "coverSmall"> & { artist_id: number; cover_small: string; track_ids: string[] })[]>`
      select id, artist_id, title, type, released::text as released, cover, cover_small, explicit, label, live, track_ids::text[] as track_ids
      from albums order by released desc`,
    sql<(Omit<Track, "albumId" | "audio"> & { album_id: number; status: string })[]>`
      select id, album_id, title, artists, duration, explicit, rank, isrc, status from tracks`,
  ]);
  return {
    updatedAt: new Date().toISOString(),
    artists: artists.map((a): Artist => ({ ...a, top: a.top.map(Number) })),
    albums: albums.map(({ artist_id, cover_small, track_ids, ...a }): Album => ({ ...a, artistId: artist_id, coverSmall: cover_small, trackIds: track_ids.map(Number) })),
    tracks: tracks
      .filter((t) => t.status !== "blocked")
      .map(({ album_id, status, isrc, ...t }): Track => ({ ...t, albumId: album_id, ...(isrc ? { isrc } : {}), ...(status === "ready" ? { audio: true } : {}) })),
  };
}

app.get("/api/catalog", async (c) => {
  if (!catalogCache || Date.now() - catalogCache.at > 60_000) catalogCache = { at: Date.now(), json: JSON.stringify(await buildCatalog()) };
  return c.body(catalogCache.json, 200, { "content-type": "application/json", "cache-control": "no-cache" });
});

// ───────────── auth ─────────────

async function userOf(initData: string | undefined): Promise<TgUser | null> {
  const user = initData && BOT_TOKEN ? verifyInitData(initData, BOT_TOKEN) : null;
  if (user) {
    await sql`
      insert into users (id, first_name, username, language) values (${user.id}, ${user.first_name ?? null}, ${user.username ?? null}, ${user.language_code ?? null})
      on conflict (id) do update set first_name = excluded.first_name, username = excluded.username, language = excluded.language, last_seen = now()`;
    return user;
  }
  if (ALLOW_ANON && !initData) {
    await sql`insert into users (id, first_name) values (0, 'browser') on conflict (id) do update set last_seen = now()`;
    return { id: 0, first_name: "browser" };
  }
  return null;
}

// ───────────── playback ─────────────

/** Start playing a track: check the user, log the play, hand out a signed stream link. */
app.post("/api/play", async (c) => {
  const user = await userOf(c.req.header("x-telegram-init-data"));
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (ALLOWED.size && !ALLOWED.has(user.id)) return c.json({ error: "forbidden" }, 403);
  const { trackId } = (await c.req.json().catch(() => ({}))) as { trackId?: number };
  if (!Number.isSafeInteger(trackId)) return c.json({ error: "bad request" }, 400);

  const [t] = await sql<{ status: string; loudness_lufs: number | null; true_peak_db: number | null; path: string | null }[]>`
    select t.status, t.loudness_lufs, t.true_peak_db, f.path from tracks t
    left join track_files f on f.track_id = t.id and f.kind = 'aac256'
    where t.id = ${trackId!}`;
  if (!t || t.status !== "ready" || !t.path) return c.json({ error: "unavailable" }, 404);
  const dir = t.path.replace(/\/aac256$/, "");

  const [play] = await sql<{ id: number }[]>`insert into plays (user_id, track_id) values (${user.id}, ${trackId!}) returning id`;
  // Turn loud masters down to the target, never push the peak over −1 dBTP.
  const gain = t.loudness_lufs === null ? 0 : Math.min(TARGET_LUFS - t.loudness_lufs, -1 - (t.true_peak_db ?? -1));
  const token = signToken({ track: trackId, user: user.id, dir }, STREAM_SECRET, TTL);
  return c.json({
    url: `/api/stream/${trackId}/index.m3u8?t=${token}`,
    gain: Math.round(gain * 10) / 10,
    playToken: signToken({ play: play!.id }, STREAM_SECRET, 24 * 3600),
  });
});

/** The stream token names the track and its folder in MEDIA_DIR (files are stored by content hash). */
const streamToken = (trackId: number, t: string | undefined) => {
  const p = readToken<{ track: number; dir: string }>(t, STREAM_SECRET);
  return p?.track === trackId && /^a\/[0-9a-f]{2}\/[0-9a-f]{16}$/.test(p.dir) ? { t: t!, dir: p.dir } : null;
};
const m3u8 = { "content-type": "application/vnd.apple.mpegurl", "cache-control": "private, no-store" };

app.get("/api/stream/:id/index.m3u8", (c) => {
  const id = Number(c.req.param("id"));
  const t = streamToken(id, c.req.query("t"))?.t;
  if (!t) return c.text("forbidden", 403);
  const lines = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"];
  for (const [v, { bandwidth }] of Object.entries(VARIANTS)) lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},CODECS="mp4a.40.2"`, `${v}.m3u8?t=${t}`);
  return c.body(lines.join("\n") + "\n", 200, m3u8);
});

app.get("/api/stream/:id/:file{aac(256|128)\\.m3u8}", async (c) => {
  const id = Number(c.req.param("id"));
  const tok = streamToken(id, c.req.query("t"));
  if (!tok) return c.text("forbidden", 403);
  const variant = c.req.param("file").replace(".m3u8", "") as Variant;
  let text: string;
  try {
    text = await readFile(join(MEDIA_DIR, tok.dir, `${variant}.m3u8`), "utf8");
  } catch {
    return c.text("not found", 404);
  }
  // single_file HLS: every segment is a byte range of one .mp4 — sign that one file.
  const signed = mediaUrl(`/media/${tok.dir}/${variant}.mp4`, MEDIA_SECRET, TTL);
  return c.body(text.replaceAll(`${variant}.mp4`, signed), 200, m3u8);
});

/** How long it was listened to — sent with navigator.sendBeacon when the track changes or the app closes. */
app.post("/api/plays", async (c) => {
  const body = (await c.req.text().then(JSON.parse).catch(() => ({}))) as { t?: string; seconds?: number; completed?: boolean };
  const p = readToken<{ play: number }>(body.t, STREAM_SECRET);
  const seconds = Math.round(Number(body.seconds));
  if (!p || !Number.isFinite(seconds) || seconds < 0 || seconds > 24 * 3600) return c.body(null, 204);
  await sql`update plays set seconds = greatest(seconds, ${seconds}), completed = completed or ${!!body.completed} where id = ${p.play}`;
  return c.body(null, 204);
});

// ───────────── start ─────────────

await migrate();
const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`api on :${port}`));
