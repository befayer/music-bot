/**
 * Builds public/catalog.json from the Deezer API (discography, covers, explicit flags)
 * and, with YOUTUBE_API_KEY, finds full official versions on YouTube.
 *
 *   pnpm catalog
 *
 * Artists are listed in data/artists.json. YouTube matches are cached in data/youtube-cache.json
 * (the free API quota allows ~100 searches a day — re-run daily until everything is matched).
 * Manual fixes: data/youtube-overrides.json { "<deezer track id>": "<videoId>" | null }.
 */
import { readFile, writeFile } from "node:fs/promises";
import { applyStaticAudio } from "./static-audio";
import type { Album, AlbumType, Artist, Catalog, Track } from "../src/types";

/** youtubeTopicChannels: ids of the auto-generated «Artist - Topic» channels with the label's official uploads. */
type ArtistConfig = { deezerId: number; name: string; youtubeTopicChannels?: string[] };

const root = new URL("../", import.meta.url);
const readJson = async <T>(path: string, fallback: T): Promise<T> => {
  try {
    return JSON.parse(await readFile(new URL(path, root), "utf8")) as T;
  } catch {
    return fallback;
  }
};
const writeJson = (path: string, data: unknown) => writeFile(new URL(path, root), JSON.stringify(data, null, 1) + "\n");

// ───────────── Deezer ─────────────

let lastCall = 0;
async function deezer<T>(path: string): Promise<T> {
  // Limit is 50 requests / 5 s.
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + 120 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    const res = await fetch(`https://api.deezer.com${path}`);
    const body = (await res.json()) as T & { error?: { code: number; message: string } };
    if (!body.error) return body;
    if (body.error.code === 4 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    throw new Error(`Deezer ${path}: ${body.error.message}`);
  }
}

type DzList<T> = { data: T[]; next?: string };
async function deezerAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = `${path}${path.includes("?") ? "&" : "?"}limit=100`;
  while (url) {
    const page: DzList<T> = await deezer<DzList<T>>(url);
    out.push(...page.data);
    url = page.next?.replace("https://api.deezer.com", "");
  }
  return out;
}

type DzArtist = { id: number; name: string; picture_xl: string; nb_fan: number };
type DzAlbumShort = { id: number; title: string; record_type: AlbumType; release_date: string; explicit_lyrics: boolean };
type DzAlbum = DzAlbumShort & {
  cover_xl: string;
  cover_medium: string;
  label: string;
  nb_tracks: number;
  contributors?: { name: string }[];
};
type DzTrack = {
  id: number;
  title: string;
  title_version?: string;
  duration: number;
  rank: number;
  readable: boolean;
  explicit_lyrics: boolean;
  /** 0 clean, 1 explicit, 2 unknown, 3 edited (bleeped), 4 partially explicit, 5 partially unknown, 6 no advice. */
  explicit_content_lyrics: number;
  artist: { id: number; name: string };
  contributors?: { name: string }[];
  isrc?: string;
  disk_number?: number;
  track_position?: number;
};

const SKIP_ALBUM = /инструментал|instrumental|караоке|karaoke|минус|acapella|a cappella/i;
const EDITED = /\b(clean|radio edit|censored|цензур)/i;
const LIVE = /\blive\b|живьём|концерт|crocus|ледовый|зел[её]ный театр/i;
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

async function loadArtist(cfg: ArtistConfig) {
  const artist = await deezer<DzArtist>(`/artist/${cfg.deezerId}`);
  const short = (await deezerAll<DzAlbumShort>(`/artist/${cfg.deezerId}/albums`)).filter((a) => !SKIP_ALBUM.test(a.title));

  // Same release in clean and explicit editions → keep the explicit one (then the one with more tracks).
  const details: DzAlbum[] = [];
  for (const a of short) details.push(await deezer<DzAlbum>(`/album/${a.id}`));
  const byKey = new Map<string, DzAlbum>();
  for (const a of details) {
    // Keep the bracketed part: «Сансара» and «Сансара (DFM Mix)» are different releases.
    const key = `${a.record_type}:${a.title.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
    const prev = byKey.get(key);
    const better = !prev || +a.explicit_lyrics - +prev.explicit_lyrics || a.nb_tracks - prev.nb_tracks || a.release_date.localeCompare(prev.release_date);
    if (!prev || (typeof better === "number" ? better > 0 : better)) byKey.set(key, a);
  }

  const albums: Album[] = [];
  const tracks: Track[] = [];
  let dropped = 0;
  for (const a of [...byKey.values()].sort((x, y) => y.release_date.localeCompare(x.release_date))) {
    const list = await deezerAll<DzTrack>(`/album/${a.id}/tracks`);
    const kept: number[] = [];
    for (const t of list) {
      if (!t.readable) continue;
      if (t.explicit_content_lyrics === 3 || EDITED.test(t.title_version ?? "") || EDITED.test(t.title)) {
        dropped++;
        continue;
      }
      const full = await deezer<DzTrack>(`/track/${t.id}`);
      const names = [full.artist.name, ...(full.contributors ?? []).map((c) => c.name)];
      tracks.push({
        id: t.id,
        albumId: a.id,
        title: t.title,
        artists: [...new Set(names)],
        duration: t.duration,
        explicit: [1, 4].includes(t.explicit_content_lyrics) || t.explicit_lyrics,
        rank: t.rank,
        ...(full.isrc ? { isrc: full.isrc } : {}),
      });
      kept.push(t.id);
    }
    if (!kept.length) continue;
    albums.push({
      id: a.id,
      artistId: cfg.deezerId,
      title: a.title,
      type: a.record_type,
      released: a.release_date,
      cover: a.cover_xl,
      coverSmall: a.cover_medium,
      explicit: a.explicit_lyrics,
      label: a.label || null,
      live: LIVE.test(a.title),
      trackIds: kept,
    });
    process.stdout.write(`\r  ${albums.length} releases, ${tracks.length} tracks   `);
  }
  process.stdout.write("\n");

  // Deezer's top may point at editions we dropped — map by title onto kept tracks.
  const topRaw = (await deezer<DzList<DzTrack>>(`/artist/${cfg.deezerId}/top?limit=50`)).data;
  // Prefer the studio version of a hit over live recordings and remixes.
  const isLive = (t: Track) => LIVE.test(t.title) || !!albums.find((a) => a.id === t.albumId)?.live;
  const isAlt = (t: Track) => isLive(t) || /remix|mix\b|ремикс/i.test(t.title);
  const byTitle = new Map<string, Track>();
  for (const t of [...tracks].sort((x, y) => +isAlt(x) - +isAlt(y) || y.rank - x.rank)) if (!byTitle.has(norm(t.title))) byTitle.set(norm(t.title), t);
  const top = [...new Set(topRaw.map((t) => byTitle.get(norm(t.title))?.id ?? tracks.find((k) => k.id === t.id)?.id).filter((id): id is number => !!id))];

  const out: Artist = { id: cfg.deezerId, name: artist.name, picture: artist.picture_xl, fans: artist.nb_fan, top };
  console.log(`  ${artist.name}: ${albums.length} releases, ${tracks.length} tracks, ${dropped} bleeped versions skipped`);
  return { artist: out, albums, tracks };
}

// ───────────── YouTube ─────────────

type YtCache = Record<string, { videoId: string | null; checked: string }>;
class QuotaExceeded extends Error {}

async function yt<T>(path: string, key: string, attempt = 0): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`);
  const body = (await res.json()) as T & { error?: { message: string; errors?: { reason: string }[] } };
  if (body.error) {
    // Per-minute search limit: wait it out.
    if (/per minute/i.test(body.error.message) && attempt < 5) {
      process.stdout.write("  (YouTube rate limit — waiting a minute)\n");
      await new Promise((r) => setTimeout(r, 61_000));
      return yt(path, key, attempt + 1);
    }
    if (body.error.errors?.some((e) => e.reason === "quotaExceeded" || e.reason === "dailyLimitExceeded")) throw new QuotaExceeded();
    throw new Error(`YouTube: ${body.error.message}`);
  }
  return body;
}

const isoSeconds = (d: string) => {
  const m = d.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : 0;
};

type YtVideo = { id: string; title: string; duration: number; embeddable: boolean };
type ChannelCache = Record<
  string,
  { fetched: string | null; videos: YtVideo[]; progress?: { ids: string[]; done: string[]; order?: string; page?: string } }
>;

/** Title key for matching: no «feat./при уч.» credits, no punctuation; versions like «(Live)» or «(DFM Mix)» stay. */
const ytKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[([](?:feat\.?|ft\.?|при уч\.?|при участии|prod\.?)[^)\]]*[)\]]/gi, " ")
    .replace(/\s(?:feat\.?|ft\.?)\s.*$/i, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

async function videoDetails(ids: string[], key: string): Promise<YtVideo[]> {
  const out: YtVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await yt<{ items: { id: string; snippet: { title: string }; contentDetails: { duration: string }; status: { embeddable: boolean } }[] }>(
      `videos?part=snippet,contentDetails,status&id=${ids.slice(i, i + 50).join(",")}`,
      key,
    );
    out.push(...r.items.map((v) => ({ id: v.id, title: v.snippet.title, duration: isoSeconds(v.contentDetails.duration), embeddable: v.status.embeddable })));
  }
  return out;
}

/**
 * All uploads of an auto-generated «Artist - Topic» channel (official label uploads, audio only).
 * Topic channels have no listable uploads playlist, so it's a channel search in several orders
 * (each order returns up to ~500). ~100 quota units per 50 videos; cached for a week.
 */
async function channelVideos(channelId: string, key: string, cache: ChannelCache): Promise<YtVideo[]> {
  const c = (cache[channelId] ??= { fetched: null, videos: [] });
  if (c.fetched && Date.now() - Date.parse(c.fetched) < 7 * 86400_000) return c.videos;
  // Resumable: the daily search limit can stop us mid-way; progress is saved after every page.
  const p = (c.progress ??= { ids: [], done: [] });
  const ids = new Set(p.ids);
  const save = () => ((p.ids = [...ids]), writeJson("data/youtube-channels.json", cache));
  for (const order of ["date", "viewCount", "title"]) {
    if (p.done.includes(order)) continue;
    const before = ids.size;
    let page: string | undefined = p.order === order ? p.page : undefined;
    do {
      const r: { items: { id: { videoId: string } }[]; nextPageToken?: string } = await yt(
        `search?part=id&type=video&maxResults=50&channelId=${channelId}&order=${order}${page ? `&pageToken=${page}` : ""}`,
        key,
      );
      r.items.forEach((i) => i.id.videoId && ids.add(i.id.videoId));
      page = r.nextPageToken;
      p.order = order;
      p.page = page;
      await save();
    } while (page);
    p.done.push(order);
    await save();
    console.log(`  YouTube channel ${channelId}: ${ids.size} videos (order=${order}, +${ids.size - before})`);
    if (ids.size - before < 5 && order !== "date") break; // nothing new — stop spending quota
  }
  c.videos = await videoDetails([...ids], key);
  c.fetched = new Date().toISOString();
  delete c.progress;
  await writeJson("data/youtube-channels.json", cache);
  return c.videos;
}

function bestMatch(track: Track, videos: YtVideo[]): string | null {
  const want = ytKey(track.title);
  let best: { id: string; diff: number } | null = null;
  for (const v of videos) {
    if (!v.embeddable || ytKey(v.title) !== want) continue;
    const diff = Math.abs(v.duration - track.duration);
    if (diff > Math.max(6, track.duration * 0.04)) continue;
    if (!best || diff < best.diff) best = { id: v.id, diff };
  }
  return best?.id ?? null;
}

async function matchYoutube(catalog: Catalog, configs: ArtistConfig[]) {
  const key = process.env.YOUTUBE_API_KEY;
  const channelCache = await readJson<ChannelCache>("data/youtube-channels.json", {});
  const searchCache = await readJson<YtCache>("data/youtube-cache.json", {});
  const overrides = await readJson<Record<string, string | null>>("data/youtube-overrides.json", {});
  let quota = false;
  let searched = 0;

  for (const cfg of configs) {
    const tracks = catalog.tracks.filter((t) => catalog.albums.find((a) => a.id === t.albumId)!.artistId === cfg.deezerId);
    let videos: YtVideo[] = [];
    for (const ch of cfg.youtubeTopicChannels ?? []) {
      if (!key || quota) {
        videos.push(...(channelCache[ch]?.videos ?? []));
        continue;
      }
      try {
        videos.push(...(await channelVideos(ch, key, channelCache)));
      } catch (e) {
        if (!(e instanceof QuotaExceeded)) throw e;
        quota = true;
        videos.push(...(channelCache[ch]?.videos ?? []));
      }
    }
    for (const t of tracks) t.yt = bestMatch(t, videos) ?? undefined;

    // Not on the channel list: one search per song inside the channel, most popular first, while quota lasts.
    const missing = tracks.filter((t) => !t.yt).sort((a, b) => b.rank - a.rank);
    for (const t of missing) {
      const cached = searchCache[t.id];
      if (cached) {
        if (cached.videoId) t.yt = cached.videoId;
        continue;
      }
      if (!key || quota) continue;
      try {
        const found: YtVideo[] = [];
        for (const ch of cfg.youtubeTopicChannels ?? []) {
          const r = await yt<{ items: { id: { videoId: string } }[] }>(
            `search?part=id&type=video&maxResults=10&channelId=${ch}&q=${encodeURIComponent(t.title.replace(/\(.*$/, ""))}`,
            key,
          );
          found.push(...(await videoDetails(r.items.map((i) => i.id.videoId), key)));
        }
        searched++;
        const id = bestMatch(t, found);
        searchCache[t.id] = { videoId: id, checked: new Date().toISOString().slice(0, 10) };
        if (id) t.yt = id;
        if (searched % 10 === 0) await writeJson("data/youtube-cache.json", searchCache);
      } catch (e) {
        if (!(e instanceof QuotaExceeded)) throw e;
        quota = true;
      }
    }
  }

  for (const t of catalog.tracks) {
    const o = overrides[String(t.id)];
    if (o !== undefined) t.yt = o ?? undefined;
  }
  await writeJson("data/youtube-channels.json", channelCache);
  await writeJson("data/youtube-cache.json", searchCache);

  const matched = catalog.tracks.filter((t) => t.yt).length;
  if (!key) console.log("YouTube: YOUTUBE_API_KEY not set — only cached/overridden matches used.");
  console.log(`YouTube: ${matched}/${catalog.tracks.length} tracks have a full version (${searched} extra searches${quota ? ", daily quota reached — run again tomorrow" : ""}).`);
}

// ───────────── main ─────────────

const configs = await readJson<ArtistConfig[]>("data/artists.json", []);
const catalog: Catalog = { updatedAt: new Date().toISOString(), artists: [], albums: [], tracks: [] };
for (const cfg of configs) {
  console.log(`Deezer: ${cfg.name}…`);
  const r = await loadArtist(cfg);
  catalog.artists.push(r.artist);
  catalog.albums.push(...r.albums);
  catalog.tracks.push(...r.tracks);
}
await matchYoutube(catalog, configs);
await applyStaticAudio(catalog);
await writeJson("public/catalog.json", catalog);
console.log("✓ public/catalog.json");
