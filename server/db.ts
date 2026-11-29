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
  connect_timeout: 10,
  idle_timeout: 30,
});

/** Apply server/migrations/*.sql that haven't run yet, in name order. */
export async function migrate() {
  const dir = join(import.meta.dirname, "migrations");
  const names = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(217406, 1)`;
    await tx`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`;
    for (const name of names) {
      if ((await tx`select name from _migrations where name = ${name}`).length) continue;
      const text = await readFile(join(dir, name), "utf8");
      await tx.unsafe(text);
      await tx`insert into _migrations (name) values (${name})`;
      console.log(`migration ${name} applied`);
    }
  });
}
