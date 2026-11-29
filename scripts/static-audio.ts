import { readFile, stat } from "node:fs/promises";
import type { Album, Catalog, Track } from "../src/types";

const root = new URL("../", import.meta.url);
type StaticAudio = { albums: Album[]; tracks: (Track & { audioUrl: string })[] };

/** Keep uploaded recordings and their metadata when the Deezer catalog is rebuilt. */
export async function applyStaticAudio(catalog: Catalog): Promise<void> {
  const manifest = JSON.parse(await readFile(new URL("data/static-audio.json", root), "utf8")) as StaticAudio;
  const albums = new Map(catalog.albums.map((a) => [a.id, a]));
  const tracks = new Map(catalog.tracks.map((t) => [t.id, t]));
  const artists = new Set(catalog.artists.map((a) => a.id));
  const seen = new Set<number>();
  for (const a of manifest.albums) {
    if (!artists.has(a.artistId)) throw new Error(`Static audio: artist ${a.artistId} is absent from the catalog`);
    if (!albums.has(a.id)) {
      const album = { ...a, trackIds: [] as number[] };
      catalog.albums.push(album);
      albums.set(a.id, album);
    }
  }
  for (const t of manifest.tracks) {
    if (!Number.isSafeInteger(t.id) || seen.has(t.id)) throw new Error(`Static audio: invalid or duplicate track id ${t.id}`);
    seen.add(t.id);
    if (!/^audio\/[a-f0-9]{16}\.m4a$/.test(t.audioUrl)) throw new Error(`Static audio: invalid path ${t.audioUrl}`);
    const file = await stat(new URL(`public/${t.audioUrl}`, root));
    if (!file.isFile() || !file.size) throw new Error(`Static audio: missing or empty file ${t.audioUrl}`);
    let track = tracks.get(t.id);
    if (track) track.audioUrl = t.audioUrl;
    else {
      track = { ...t };
      catalog.tracks.push(track);
      tracks.set(track.id, track);
    }
    const album = albums.get(track.albumId);
    if (!album) throw new Error(`Static audio: album ${track.albumId} is absent from the catalog`);
    if (!album.trackIds.includes(track.id)) album.trackIds.push(track.id);
  }
  catalog.albums.sort((a, b) => b.released.localeCompare(a.released));
}
