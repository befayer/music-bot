import { useSyncExternalStore } from "react";
import { storage } from "./telegram";

/**
 * The user's own playlists. Stored per Telegram user in CloudStorage (synced between phone and computer):
 *   plIndex          → JSON [{ id, name, created, updated }]
 *   pl_<id>_<n>      → track ids, comma-separated, ≤ 350 per key (4 KB limit); an empty key ends the list
 */
export type Playlist = { id: string; name: string; created: number; updated: number; trackIds: number[] };

export const MAX_PLAYLISTS = 40;
export const MAX_NAME = 50;
export const MAX_TRACKS = 2000;
const CHUNK = 350;

let playlists: Playlist[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function loadPlaylists() {
  let index: Omit<Playlist, "trackIds">[] = [];
  try {
    const raw = await storage.get("plIndex");
    index = raw ? (JSON.parse(raw) as typeof index) : [];
  } catch {
    index = [];
  }
  playlists = await Promise.all(
    index.map(async (p) => {
      const ids: number[] = [];
      for (let i = 0; i * CHUNK < MAX_TRACKS; i++) {
        const v = await storage.get(`pl_${p.id}_${i}`);
        if (!v) break;
        ids.push(...v.split(",").map(Number).filter(Boolean));
      }
      return { ...p, trackIds: ids };
    }),
  );
  emit();
}

function saveIndex() {
  storage.set("plIndex", JSON.stringify(playlists.map(({ id, name, created, updated }) => ({ id, name, created, updated }))));
}
function saveTracks(p: Playlist) {
  const n = Math.ceil(p.trackIds.length / CHUNK);
  for (let i = 0; i < n; i++) storage.set(`pl_${p.id}_${i}`, p.trackIds.slice(i * CHUNK, (i + 1) * CHUNK).join(","));
  storage.set(`pl_${p.id}_${n}`, ""); // terminator: drops leftovers of a longer list
}
/** Replace a playlist immutably and persist it. */
function update(id: string, change: (p: Playlist) => Partial<Playlist>, tracksChanged = true): Playlist | null {
  const old = playlists.find((p) => p.id === id);
  if (!old) return null;
  const p = { ...old, ...change(old), updated: Date.now() };
  playlists = playlists.map((x) => (x === old ? p : x));
  if (tracksChanged) saveTracks(p);
  saveIndex();
  emit();
  return p;
}

export const getPlaylist = (id: string) => playlists.find((p) => p.id === id);
export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);

/** New playlist on top of the list. Returns null when the limit is reached. */
export function createPlaylist(name: string, trackIds: number[] = []): Playlist | null {
  if (playlists.length >= MAX_PLAYLISTS) return null;
  const now = Date.now();
  const p: Playlist = { id: now.toString(36), name: cleanName(name) || "Новый плейлист", created: now, updated: now, trackIds: [...new Set(trackIds)].slice(0, MAX_TRACKS) };
  playlists = [p, ...playlists];
  saveTracks(p);
  saveIndex();
  emit();
  return p;
}

export function renamePlaylist(id: string, name: string) {
  if (cleanName(name)) update(id, () => ({ name: cleanName(name) }), false);
}

export function deletePlaylist(id: string) {
  if (!getPlaylist(id)) return;
  playlists = playlists.filter((x) => x.id !== id);
  saveIndex();
  storage.set(`pl_${id}_0`, "");
  emit();
}

/** Add to the end, skipping tracks already there. Returns how many were added. */
export function addTracks(id: string, trackIds: number[]): number {
  const p = getPlaylist(id);
  if (!p) return 0;
  const have = new Set(p.trackIds);
  const fresh = [...new Set(trackIds)].filter((t) => !have.has(t)).slice(0, Math.max(0, MAX_TRACKS - p.trackIds.length));
  if (fresh.length) update(id, (p) => ({ trackIds: [...p.trackIds, ...fresh] }));
  return fresh.length;
}

export function removeTrack(id: string, trackId: number) {
  update(id, (p) => ({ trackIds: p.trackIds.filter((t) => t !== trackId) }));
}

export function moveTrack(id: string, from: number, to: number) {
  const p = getPlaylist(id);
  if (!p || to < 0 || to >= p.trackIds.length || from === to) return;
  const ids = [...p.trackIds];
  const [t] = ids.splice(from, 1);
  ids.splice(to, 0, t!);
  update(id, () => ({ trackIds: ids }));
}

export const usePlaylists = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => playlists,
  );
