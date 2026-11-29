import { isStudio, library, year } from "./catalog";
import type { Track } from "./types";

/** Ready-made playlists built from the catalog (like editorial playlists in music apps). */
export type Collection = { id: string; title: string; subtitle: string; trackIds: number[]; colors: [string, string] };

const key = (t: Track) =>
  t.title
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** One track per song: album version over the single, most played first within a song. */
function uniqueSongs(tracks: Track[]) {
  const l = library();
  const typeOrder = { album: 0, ep: 1, compile: 2, single: 3 } as const;
  const best = new Map<string, Track>();
  for (const t of tracks) {
    const k = key(t);
    const prev = best.get(k);
    const rankOf = (x: Track) => typeOrder[l.album.get(x.albumId)!.type];
    if (!prev || rankOf(t) < rankOf(prev) || (rankOf(t) === rankOf(prev) && t.rank > prev.rank)) best.set(k, t);
  }
  return [...best.values()];
}

const byRank = (a: Track, b: Track) => b.rank - a.rank;

let cache: { lib: unknown; list: Collection[] } | null = null;

export function collections(): Collection[] {
  const l = library();
  if (cache?.lib === l) return cache.list;
  const out: Collection[] = [];

  for (const artist of l.artists) {
    const albums = l.albums.filter((a) => a.artistId === artist.id);
    const all = albums.flatMap((a) => a.trackIds.map((id) => l.track.get(id)!)).filter(Boolean);
    const studio = uniqueSongs(all.filter((t) => isStudio(t)));
    const add = (slug: string, c: Omit<Collection, "id">) => c.trackIds.length >= 4 && out.push({ id: `c:${artist.id}:${slug}`, ...c });

    add("hits", { title: "Главные хиты", subtitle: artist.name, trackIds: artist.top.slice(0, 30), colors: ["#ff5a36", "#b0306a"] });

    const fresh = studio.filter((t) => Date.now() - Date.parse(l.album.get(t.albumId)!.released) < 2 * 365 * 864e5).sort(byRank);
    add("new", { title: "Новое", subtitle: `${artist.name} за два года`, trackIds: fresh.map((t) => t.id), colors: ["#2b8cff", "#5b3cc4"] });

    const feats = studio.filter((t) => t.artists.length > 1).sort(byRank);
    add("feat", { title: "Совместные треки", subtitle: `${artist.name} и гости`, trackIds: feats.map((t) => t.id), colors: ["#16a37a", "#0d5e74"] });

    const decades = new Map<number, Track[]>();
    for (const t of studio) {
      const d = Math.floor(Number(year(l.album.get(t.albumId)!)) / 10) * 10;
      decades.set(d, [...(decades.get(d) ?? []), t]);
    }
    const decadeName: Record<number, string> = { 2000: "Нулевые", 2010: "2010-е", 2020: "2020-е" };
    const palette: [string, string][] = [
      ["#f2a93b", "#c2410c"],
      ["#e0457b", "#7c2d92"],
      ["#3fb6c9", "#1e40af"],
    ];
    [...decades.keys()]
      .sort()
      .forEach((d, i) =>
        add(`y${d}`, { title: decadeName[d] ?? `${d}-е`, subtitle: artist.name, trackIds: decades.get(d)!.sort(byRank).map((t) => t.id), colors: palette[i % palette.length]! }),
      );

    const live = uniqueSongs(all.filter((t) => l.album.get(t.albumId)!.live)).sort(byRank);
    add("live", { title: "Живьём", subtitle: "Концертные записи", trackIds: live.slice(0, 40).map((t) => t.id), colors: ["#3a3a44", "#111114"] });

    const top = new Set(artist.top);
    const deep = studio.filter((t) => !top.has(t.id) && l.album.get(t.albumId)!.type !== "single").sort((a, b) => a.rank - b.rank);
    add("deep", { title: "Не из хитов", subtitle: "Песни, которые знают не все", trackIds: deep.slice(0, 30).map((t) => t.id), colors: ["#6d5dfc", "#2a1d7a"] });
  }

  cache = { lib: l, list: out };
  return out;
}

export const getCollection = (id: string) => collections().find((c) => c.id === id);
