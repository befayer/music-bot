import { readFile, writeFile } from "node:fs/promises";
import type { Catalog } from "../src/types";
import { applyStaticAudio } from "./static-audio";

const path = new URL("../public/catalog.json", import.meta.url);
const before = await readFile(path, "utf8");
const catalog = JSON.parse(before) as Catalog;
if (process.env.VITE_SERVER_MODE !== "1") await applyStaticAudio(catalog);
if (JSON.stringify(catalog, null, 1) + "\n" !== before) {
  catalog.updatedAt = new Date().toISOString();
  await writeFile(path, JSON.stringify(catalog, null, 1) + "\n");
}
console.log(`Static audio: ${catalog.tracks.filter((t) => t.audioUrl).length} catalog entries ready`);
