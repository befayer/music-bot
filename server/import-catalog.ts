/**
 * Load public/catalog.json (built by `pnpm catalog` from Deezer) into the database.
 * Upserts metadata only — audio status and files of already ingested tracks are kept.
 *   pnpm db:catalog [path/to/catalog.json]
 */
import { readFile } from "node:fs/promises";
import type { Catalog } from "../src/types";
import { migrate, sql } from "./db";

const path = process.argv[2] ?? "public/catalog.json";
const c = JSON.parse(await readFile(path, "utf8")) as Catalog;
await migrate();

await sql.begin(async (tx) => {
  for (const a of c.artists)
    await tx`
      insert into artists (id, name, picture, fans, top) values (${a.id}, ${a.name}, ${a.picture}, ${a.fans}, ${a.top}::bigint[])
      on conflict (id) do update set name = excluded.name, picture = excluded.picture, fans = excluded.fans, top = excluded.top`;
  for (const a of c.albums)
    await tx`
      insert into albums (id, artist_id, title, type, released, cover, cover_small, explicit, label, live, track_ids)
      values (${a.id}, ${a.artistId}, ${a.title}, ${a.type}, ${a.released}, ${a.cover}, ${a.coverSmall}, ${a.explicit}, ${a.label}, ${a.live}, ${a.trackIds}::bigint[])
      on conflict (id) do update set artist_id = excluded.artist_id, title = excluded.title, type = excluded.type, released = excluded.released,
        cover = excluded.cover, cover_small = excluded.cover_small, explicit = excluded.explicit, label = excluded.label, live = excluded.live, track_ids = excluded.track_ids`;
  for (const t of c.tracks)
    await tx`
      insert into tracks (id, album_id, title, artists, duration, explicit, rank, isrc)
      values (${t.id}, ${t.albumId}, ${t.title}, ${t.artists}, ${t.duration}, ${t.explicit}, ${t.rank}, ${t.isrc ?? null})
      on conflict (id) do update set album_id = excluded.album_id, title = excluded.title, artists = excluded.artists, duration = excluded.duration,
        explicit = excluded.explicit, rank = excluded.rank, isrc = coalesce(excluded.isrc, tracks.isrc)`;
});

const [n] = await sql<{ ready: number; total: number }[]>`select count(*) filter (where status = 'ready')::int as ready, count(*)::int as total from tracks`;
console.log(`catalog: ${c.artists.length} artists, ${c.albums.length} releases, ${c.tracks.length} tracks imported; with audio ${n!.ready}/${n!.total}`);
await sql.end();
