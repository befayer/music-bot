import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

export const sql = postgres(url, {
  max: Number(process.env.DB_POOL ?? 10),
  onnotice: () => {},
  // bigint ids fit in JS numbers (Deezer and Telegram ids < 2^53)
  types: { bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) } },
  transform: { undefined: null },
});

/** Apply server/migrations/*.sql that haven't run yet, in name order. */
export async function migrate() {
  await sql`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`;
  const dir = join(import.meta.dirname, "migrations");
  const done = new Set((await sql<{ name: string }[]>`select name from _migrations`).map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    const text = await readFile(join(dir, name), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into _migrations (name) values (${name})`;
    });
    console.log(`migration ${name} applied`);
  }
}
