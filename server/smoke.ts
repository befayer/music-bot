import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Catalog } from "../src/types";

const base = new URL(process.argv[2] ?? process.env.APP_URL ?? "");
if (base.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("Use HTTPS for deployment checks");
const health = await fetch(new URL("api/health", base), { signal: AbortSignal.timeout(20000) }); assert(health.ok, "Health check failed");
const res = await fetch(new URL("api/catalog", base)); assert(res.ok);
const catalog = await res.json() as Catalog;
assert(catalog.artists.length && catalog.tracks.length, "Import the catalog first");
assert(!catalog.tracks.some((t) => t.audioUrl), "Server catalog exposes a static audio fallback");
assert.equal((await fetch(new URL("audio/unknown.m4a", base))).status, 404);
assert.equal((await fetch(new URL("catalog.json", base))).status, 404);
assert.equal((await fetch(new URL("api/play", base), { method: "POST", headers: { "content-type": "application/json" }, body: '{"trackId":1}' })).status, 401);
if (process.env.TELEGRAM_INIT_DATA_FILE) {
  const initData = (await readFile(process.env.TELEGRAM_INIT_DATA_FILE, "utf8")).trim();
  const track = catalog.tracks.find((t) => t.audio); assert(track, "No full tracks have been imported");
  const response = await fetch(new URL("api/play", base), { method: "POST", headers: { "content-type": "application/json", "x-telegram-init-data": initData }, body: JSON.stringify({ trackId: track.id }) });
  assert(response.ok, `Authenticated playback failed: ${response.status}`);
  const { url } = await response.json() as { url: string };
  const masterUrl = new URL(url, base);
  const master = await (await fetch(masterUrl)).text(); assert(master.startsWith("#EXTM3U"));
  const variants = master.split("\n").filter((line) => line && !line.startsWith("#")); assert.equal(variants.length, 2);
  for (const variant of variants) {
    const playlist = await (await fetch(new URL(variant, masterUrl))).text();
    const media = playlist.split("\n").find((line) => /^https?:\/\//.test(line) || line.startsWith("/media/")); assert(media);
    if (base.protocol === "https:") assert(new URL(media, base).protocol === "https:");
    const range = await fetch(new URL(media, base), { headers: { Range: "bytes=0-1023" } });
    assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 1024);
    const unsigned = new URL(media, base); unsigned.search = "";
    assert.equal((await fetch(unsigned)).status, 403, "Audio is accessible without a signature");
  }
  console.log(`Authenticated HLS and byte ranges verified for track ${track.id}`);
}
console.log("Health, catalog, closed static paths and authentication verified");
