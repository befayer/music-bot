import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpath, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, sql } from "./db";
import { validateProduction } from "./config";

validateProduction();
await migrate();
const root = await realpath(resolve(process.env.IMPORT_DIR ?? "storage/import"));
const once = process.argv.includes("--once");
let stopping = false;
let child: ReturnType<typeof spawn> | undefined;
const heartbeat = () => writeFile("/tmp/music-worker-heartbeat", String(Date.now()));
function stopChild() {
  if (!child?.pid) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch { /* already stopped */ }
}
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => { stopping = true; stopChild(); });

type Job = { id: number; source: string; track_id: number | null; attempts: number };
try {
  do {
    await heartbeat();
    // The lease is renewed while ffmpeg runs; crashed workers are reclaimed after two minutes.
    await sql`update ingest_jobs set status = case when attempts >= 3 then 'failed' else 'queued' end,
      error = 'worker lease expired', locked_at = null, lock_token = null, finished_at = case when attempts >= 3 then now() else null end
      where status = 'running' and locked_at < now() - interval '2 minutes'`;
    const leaseToken = randomUUID();
    const [job] = await sql<Job[]>`update ingest_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), lock_token = ${leaseToken}, error = null
      where id = (select id from ingest_jobs where status = 'queued' and run_after <= now() order by id for update skip locked limit 1)
      returning id, source, track_id, attempts`;
    if (!job) {
      if (once || stopping) break;
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    let failure: string | null = null;
    try {
      const path = await realpath(resolve(root, job.source));
      if (!path.startsWith(root + sep)) throw new Error("Job source is outside IMPORT_DIR");
      const args = ["--import", "tsx", fileURLToPath(new URL("ingest.ts", import.meta.url)), path];
      if (job.track_id) args.push("--id", String(job.track_id));
      const output: string[] = [];
      child = spawn(process.execPath, args, { detached: true, stdio: ["ignore", "pipe", "pipe"] });
      const jobChild = child;
      child.stdout?.on("data", (d: Buffer) => { process.stdout.write(d); output.push(d.toString()); if (output.length > 20) output.shift(); });
      child.stderr?.on("data", (d: Buffer) => { process.stderr.write(d); output.push(d.toString()); if (output.length > 20) output.shift(); });
      const lease = setInterval(() => {
        void sql`update ingest_jobs set locked_at = now() where id = ${job.id} and status = 'running' and lock_token = ${leaseToken} returning id`
          .then((rows) => { if (!rows.length && child === jobChild) stopChild(); }).catch(() => { if (child === jobChild) stopChild(); });
        void heartbeat();
      }, 10000);
      const timeout = setTimeout(() => { if (child?.pid) try { process.kill(-child.pid, "SIGKILL"); } catch { /* stopped */ } }, 20 * 60_000);
      try {
        const code = await new Promise<number | null>((ok, fail) => { child!.once("error", fail); child!.once("exit", ok); });
        if (code !== 0) throw new Error(output.join("").slice(-4000) || `ingest exited ${code}`);
      } finally { clearInterval(lease); clearTimeout(timeout); child = undefined; }
    } catch (e) { failure = (e as Error).message.slice(-4000); }
    if (!failure) await sql`update ingest_jobs set status = 'done', locked_at = null, lock_token = null, finished_at = now() where id = ${job.id} and lock_token = ${leaseToken}`;
    else await sql`update ingest_jobs set status = ${job.attempts >= 3 ? "failed" : "queued"}, locked_at = null, lock_token = null,
      error = ${failure}, run_after = now() + interval '1 minute' * ${job.attempts}, finished_at = case when attempts >= 3 then now() else null end where id = ${job.id} and lock_token = ${leaseToken}`;
    console.log(JSON.stringify({ job: job.id, status: failure ? "retry or failed" : "done" }));
    if (once && failure) process.exitCode = 1;
  } while (!once && !stopping);
} finally { await sql.end({ timeout: 5 }); }
