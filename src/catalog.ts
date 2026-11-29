import type { Album, Artist, Catalog, Track } from "./types";

export type Library = Catalog & {
  track: Map<number, Track>;
  album: Map<number, Album>;
  artist: Map<number, Artist>;
};

let lib: Library | null = null;

/** Our API (same origin). Absent on static hosting (GitHub Pages) — then the static catalog is used. */
export const API = `${import.meta.env.BASE_URL}api`;

async function fetchCatalog(): Promise<Catalog> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${API}/catalog`, { cache: "no-cache", signal: controller.signal });
    if (res.ok && res.headers.get("content-type")?.includes("json")) return (await res.json()) as Catalog;
    if (import.meta.env.VITE_SERVER_MODE === "1") throw new Error(`catalog API: ${res.status}`);
  } catch (e) {
    if (import.meta.env.VITE_SERVER_MODE === "1") throw e;
    /* no API here */
  } finally { clearTimeout(timer); }
  const res = await fetch(`${import.meta.env.BASE_URL}catalog.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`catalog: ${res.status}`);
  return (await res.json()) as Catalog;
}

export async function loadCatalog(): Promise<Library> {
  const c = await fetchCatalog();
  lib = {
    ...c,
    track: new Map(c.tracks.map((t) => [t.id, t])),
    album: new Map(c.albums.map((a) => [a.id, a])),
    artist: new Map(c.artists.map((a) => [a.id, a])),
  };
  return lib;
}

export function library(): Library {
  if (!lib) throw new Error("catalog not loaded");
  return lib;
}

export const albumOf = (t: Track) => library().album.get(t.albumId)!;
export const coverOf = (t: Track, big = false) => (big ? albumOf(t).cover : albumOf(t).coverSmall);
export const artistsLine = (t: Track) => t.artists.join(", ");

const LIVE_TRACK = /\(live|live\)|живьём/i;
export const isStudio = (t: Track) => !albumOf(t).live && !LIVE_TRACK.test(t.title) && !/remix|mix\)|ремикс/i.test(t.title);

export const TYPE_LABEL: Record<Album["type"], string> = { album: "Альбом", ep: "EP", single: "Сингл", compile: "Сборник" };
export const year = (a: Album) => a.released.slice(0, 4);

export function formatTime(s: number) {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatTotal(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
}

export function formatFans(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} млн`;
  if (n >= 1000) return `${Math.round(n / 1000)} тыс.`;
  return String(n);
}

const searchKey = (s: string) => s.toLowerCase().replace(/ё/g, "е");
export function search(q: string) {
  const l = library();
  const k = searchKey(q.trim());
  if (!k) return { tracks: [], albums: [] };
  const words = k.split(/\s+/);
  const hit = (s: string) => words.every((w) => searchKey(s).includes(w));
  const tracks = l.tracks
    .filter((t) => hit(`${t.title} ${t.artists.join(" ")}`))
    .sort((a, b) => +isStudio(b) - +isStudio(a) || b.rank - a.rank);
  // Same song on an album and a single: show it once.
  const seen = new Set<string>();
  const unique = tracks.filter((t) => {
    const key = `${searchKey(t.title)}|${albumOf(t).live}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const albums = l.albums.filter((a) => hit(a.title));
  return { tracks: unique.slice(0, 50), albums: albums.slice(0, 20) };
}
