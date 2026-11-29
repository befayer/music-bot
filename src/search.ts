import { useSyncExternalStore } from "react";
import { albumOf, isStudio, library } from "./catalog";
import { storage } from "./telegram";
import type { Album, Artist, Track } from "./types";

/**
 * Catalog search that forgives the usual phone mistakes:
 *  - wrong keyboard layout: «,fcnf» / «ифыеф» → «баста» / «basta»
 *  - transliteration: «kinolenta» → «кинолента», «мона» → «mona»
 *  - typos: one wrong/missing/extra letter (two in long words)
 */

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
/** Text typed with the other keyboard layout. */
export function swapLayout(s: string) {
  return [...s.toLowerCase()]
    .map((ch) => {
      const e = EN.indexOf(ch);
      if (e >= 0) return RU[e]!;
      const r = RU.indexOf(ch);
      return r >= 0 ? EN[r]! : ch;
    })
    .join("");
}

const LAT2CYR: [string, string][] = [
  ["shch", "щ"], ["sch", "щ"], ["yo", "е"], ["yu", "ю"], ["ya", "я"], ["ye", "е"], ["zh", "ж"], ["kh", "х"], ["ts", "ц"], ["ch", "ч"], ["sh", "ш"],
  ["a", "а"], ["b", "б"], ["v", "в"], ["g", "г"], ["d", "д"], ["e", "е"], ["z", "з"], ["i", "и"], ["y", "ы"], ["j", "й"], ["k", "к"], ["l", "л"],
  ["m", "м"], ["n", "н"], ["o", "о"], ["p", "п"], ["r", "р"], ["s", "с"], ["t", "т"], ["u", "у"], ["f", "ф"], ["h", "х"], ["c", "к"], ["w", "в"], ["x", "кс"], ["q", "к"],
];
const CYR2LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};
export function toCyrillic(s: string) {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const hit = LAT2CYR.find(([l]) => s.startsWith(l, i));
    if (hit) (out += hit[1]), (i += hit[0].length);
    else (out += s[i]), i++;
  }
  return out;
}
export const toLatin = (s: string) => [...s].map((ch) => CYR2LAT[ch] ?? ch).join("");

/** Edit distance with an early exit above `max`. */
function within(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]!);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length]! <= max;
}

type Field = { text: string; tokens: string[] };
const field = (s: string): Field => {
  const text = norm(s);
  return { text, tokens: text.split(" ") };
};

/** How well one query word matches a field: 0 — not at all. */
function wordScore(w: string, f: Field) {
  if (f.tokens.includes(w)) return 5;
  if (f.tokens.some((t) => t.startsWith(w))) return 4;
  if (f.text.includes(w)) return 3;
  if (w.length >= 4) {
    const max = w.length >= 7 ? 2 : 1;
    if (f.tokens.some((t) => within(w, t.slice(0, w.length), max) || within(w, t, max))) return 1.5;
  }
  return 0;
}

/** Every word must match one of the fields (the first field counts more). */
function score(words: string[], fields: Field[], weights: number[]) {
  let total = 0;
  for (const w of words) {
    let best = 0;
    fields.forEach((f, i) => (best = Math.max(best, wordScore(w, f) * weights[i]!)));
    if (!best) return 0;
    total += best;
  }
  return total;
}

type Index = { tracks: { t: Track; title: Field; artists: Field }[]; albums: { a: Album; title: Field; artist: Field }[]; artists: { a: Artist; name: Field }[] };
let index: { lib: unknown; idx: Index } | null = null;
function getIndex(): Index {
  const l = library();
  if (index?.lib === l) return index.idx;
  const idx: Index = {
    tracks: l.tracks.map((t) => ({ t, title: field(t.title), artists: field(t.artists.join(" ")) })),
    albums: l.albums.map((a) => ({ a, title: field(a.title), artist: field(l.artist.get(a.artistId)?.name ?? "") })),
    artists: l.artists.map((a) => ({ a, name: field(a.name) })),
  };
  index = { lib: l, idx };
  return idx;
}

export type Results = {
  artists: Artist[];
  tracks: Track[];
  albums: Album[];
  top: { kind: "artist"; artist: Artist } | { kind: "track"; track: Track } | { kind: "album"; album: Album } | null;
  /** The query as it was understood, when it differs (other layout / transliteration). */
  understood: string | null;
};

const EMPTY: Results = { artists: [], tracks: [], albums: [], top: null, understood: null };

function run(q: string): Results & { quality: number } {
  const words = q.split(" ").filter(Boolean);
  if (!words.length) return { ...EMPTY, quality: 0 };
  const idx = getIndex();
  const exact = (f: Field) => (f.text === q ? 8 : f.text.startsWith(q) ? 3 : 0);

  const artists = idx.artists
    .map((x) => ({ x, s: score(words, [x.name], [1.2]) + exact(x.name) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s);

  const seen = new Set<string>();
  const tracks = idx.tracks
    .map((x) => ({ x, s: score(words, [x.title, x.artists], [1, 0.7]) + exact(x.title) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || +isStudio(b.x.t) - +isStudio(a.x.t) || b.x.t.rank - a.x.t.rank)
    // Same song on an album and a single: show it once.
    .filter(({ x }) => {
      const k = `${x.title.text}|${albumOf(x.t).live}`;
      return !seen.has(k) && (seen.add(k), true);
    });

  const albums = idx.albums
    .map((x) => ({ x, s: score(words, [x.title, x.artist], [1, 0.5]) + exact(x.title) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || b.x.a.released.localeCompare(a.x.a.released));

  const best = [
    artists[0] && { s: artists[0].s + 1, top: { kind: "artist" as const, artist: artists[0].x.a } },
    tracks[0] && { s: tracks[0].s, top: { kind: "track" as const, track: tracks[0].x.t } },
    albums[0] && { s: albums[0].s - 0.5, top: { kind: "album" as const, album: albums[0].x.a } },
  ]
    .filter((b): b is NonNullable<typeof b> => !!b)
    .sort((a, b) => b.s - a.s)[0];

  return {
    artists: artists.map((r) => r.x.a),
    tracks: tracks.slice(0, 50).map((r) => r.x.t),
    albums: albums.slice(0, 20).map((r) => r.x.a),
    top: best?.top ?? null,
    understood: null,
    quality: (best?.s ?? 0) / words.length,
  };
}

/** Search the catalog; if the query reads better in the other layout or alphabet, use that. */
export function searchCatalog(query: string): Results {
  const q = norm(query);
  if (!q) return EMPTY;
  const direct = run(q);
  if (direct.quality >= 3) return direct;
  let best = direct;
  const swapped = norm(swapLayout(query));
  // Other layout, transliteration, and both (Latin word typed on the Russian layout: «ифыеф» → «basta» → «баста»).
  for (const v of new Set([swapped, norm(toCyrillic(q)), norm(toLatin(q)), norm(toCyrillic(swapped))])) {
    if (!v || v === q) continue;
    const r = run(v);
    if (r.quality > best.quality + 0.5) best = { ...r, understood: v };
  }
  return best;
}

// ───────────── recent queries ─────────────

let recent: string[] = (() => {
  try {
    return JSON.parse(localStorage.getItem("searches") ?? "[]") as string[];
  } catch {
    return [];
  }
})();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function loadSearches() {
  try {
    const v = await storage.get("searches");
    if (v) recent = JSON.parse(v) as string[];
  } catch {
    /* keep local */
  }
  emit();
}

export function rememberSearch(q: string) {
  const t = q.trim().replace(/\s+/g, " ").slice(0, 60);
  if (t.length < 2) return;
  recent = [t, ...recent.filter((x) => norm(x) !== norm(t))].slice(0, 10);
  storage.set("searches", JSON.stringify(recent));
  emit();
}

export function clearSearches() {
  recent = [];
  storage.set("searches", "[]");
  emit();
}

export const useSearches = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => recent,
  );
