import { migrate, sql } from "./db";

await migrate();
try {
  if (process.argv[2] === "retry") {
    const id = Number(process.argv[3]);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Usage: jobs.ts retry <job id>");
    const rows = await sql`update ingest_jobs j set status='queued', attempts=0, run_after=now(), error=null, finished_at=null
      where j.id=${id} and j.status='failed' and not exists (select 1 from ingest_jobs a where a.source=j.source and a.status in ('queued','running')) returning id`;
    console.log(`Queued ${rows.length} job(s)`);
  } else {
    console.table(await sql`select status,count(*)::int from ingest_jobs group by status order by status`);
    console.table(await sql`select id,source,attempts,left(error,200) as error from ingest_jobs where status='failed' order by id desc limit 20`);
  }
} finally { await sql.end(); }
