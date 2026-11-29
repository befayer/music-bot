import { isStudio, library } from "./catalog";
import { isDisliked } from "./dislikes";
import { getRecent } from "./history";
import { getLikes } from "./likes";
import type { Track } from "./types";

/** A full version plays — not just the 30-second preview. */
export const isFull = (t: Track) => !!(t.audioUrl || t.audio || t.yt);

const songKey = (t: Track) =>
  t.title
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j]!, r[i]!];
  }
  return r;
}

const day = () => Math.floor((Date.now() + 4 * 3600e3) / 864e5); // changes at local midnight (UTC+4…)

/**
 * Track of the day — for a first visit or when there's no listening history.
 * One of the artists' hits, preferring tracks that play in full; changes daily.
 */
export function trackOfDay(): Track | undefined {
  const l = library();
  const hits = l.artists.flatMap((a) => a.top.slice(0, 20)).map((id) => l.track.get(id)!).filter(Boolean);
  const ok = hits.filter((t) => !isDisliked(t.id));
  const full = ok.filter(isFull);
  const pool = full.length ? full : ok.length ? ok : hits;
  return pool[day() % Math.max(1, pool.length)];
}

/**
 * «Моя волна»: an endless-feeling mix — liked songs, hits and the rest of the catalog interleaved,
 * one version per song, recently played pushed to the end. `first` starts the queue.
 */
export function wave(first?: number, size = 80): number[] {
  const l = library();
  const seen = new Set<string>();
  const one = (ids: number[]) =>
    ids
      .map((id) => l.track.get(id))
      .filter((t): t is Track => !!t && !isDisliked(t.id) && !seen.has(songKey(t)) && (seen.add(songKey(t)), true))
      .map((t) => t.id);

  const firstTrack = first !== undefined ? l.track.get(first) : undefined;
  if (firstTrack) seen.add(songKey(firstTrack));
  const recent = new Set(getRecent().slice(0, 15));
  const liked = one(shuffle(getLikes()));
  const hits = one(shuffle(l.artists.flatMap((a) => a.top)));
  const rest = one(shuffle(l.tracks.filter((t) => isStudio(t)).map((t) => t.id)));

  // Interleave: like, hit, discovery, discovery…
  const out: number[] = [];
  for (let i = 0; out.length < size && (i < liked.length || i < hits.length || i * 2 < rest.length); i++) {
    for (const id of [liked[i], hits[i], rest[i * 2], rest[i * 2 + 1]]) if (id !== undefined) out.push(id);
  }
  const fresh = out.filter((id) => !recent.has(id));
  const stale = out.filter((id) => recent.has(id));
  const list = [...fresh, ...stale].slice(0, size);
  return firstTrack ? [firstTrack.id, ...list] : list;
}
