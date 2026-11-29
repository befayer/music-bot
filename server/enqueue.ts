import { readdir, realpath, stat } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { migrate, sql } from "./db";

const root = await realpath(resolve(process.env.IMPORT_DIR ?? "storage/import"));
const extensions = new Set([".flac", ".wav", ".aif", ".aiff", ".mp3", ".m4a", ".alac", ".ogg", ".opus"]);
const args = process.argv.slice(2);
const option = args.indexOf("--id");
const id = option < 0 ? null : Number(args.splice(option, 2)[1]);
if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) throw new Error("--id requires a positive track id");
if (!args.length) args.push(root);
const directories = new Set<string>();
async function* walk(path: string): AsyncGenerator<string> {
  const real = await realpath(path);
  if (real !== root && !real.startsWith(root + sep)) throw new Error("Imports must be inside IMPORT_DIR");
  if ((await stat(real)).isDirectory()) {
    if (directories.has(real)) return;
    directories.add(real);
    for (const name of (await readdir(real)).sort()) if (!name.startsWith(".")) yield* walk(join(real, name));
  } else if (extensions.has(extname(real).toLowerCase())) yield relative(root, real);
}
await migrate();
let count = 0;
try {
  for (const input of args) for await (const source of walk(resolve(input))) {
    const rows = await sql`insert into ingest_jobs (source, track_id) values (${source}, ${id}) on conflict (source) where status in ('queued', 'running') do nothing returning id`;
    count += rows.length;
  }
  console.log(`Queued ${count} files. Start the worker to process them.`);
} finally { await sql.end(); }
