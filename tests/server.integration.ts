import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { sql } from "../server/db";

if (process.env.RUN_INTEGRATION !== "1" || new URL(process.env.DATABASE_URL!).pathname !== "/music_test" ||
  !["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname) ||
  !["localhost", "127.0.0.1"].includes(new URL(process.env.S3_ENDPOINT!).hostname) || process.env.S3_BUCKET !== "music-test") {
  throw new Error("Use a disposable local music_test database and music-test bucket with RUN_INTEGRATION=1");
}
const exec = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), "music-integration-"));
Object.assign(process.env, { NODE_ENV: "test", STORAGE_BACKEND: "s3", KEEP_LOCAL_AUDIO: "0", ALLOW_ANON: "0",
  ALLOWED_USERS: "123", STREAM_SECRET: "integration-stream-secret-32-characters", MEDIA_SECRET: "integration-media-secret-32-characters",
  TELEGRAM_BOT_TOKEN: "900001:integration-only", IMPORT_DIR: join(dir, "import"), MEDIA_DIR: join(dir, "media"), MASTERS_DIR: join(dir, "masters"), PORT: "3119" });
await mkdir(process.env.IMPORT_DIR!, { recursive: true });
const env = { ...process.env };
const cli = (script: string, ...args: string[]) => exec(process.execPath, ["--import", "tsx", script, ...args], { env, timeout: 60000, maxBuffer: 1 << 20 });
const s3 = new S3Client({ endpoint: env.S3_ENDPOINT, region: env.S3_REGION, forcePathStyle: true,
  credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID!, secretAccessKey: env.AWS_SECRET_ACCESS_KEY! }, requestChecksumCalculation: "WHEN_REQUIRED" });
const base = "http://127.0.0.1:3119";
let api: ReturnType<typeof spawn> | undefined;
async function start() {
  api = spawn(process.execPath, ["--import", "tsx", "server/main.ts"], { env, stdio: "pipe" });
  let log = ""; api.stderr?.on("data", (d: Buffer) => { log += d.toString(); });
  for (let i = 0; i < 50; i++) {
    if (api.exitCode !== null) throw new Error(log || "API exited");
    try { if ((await fetch(base + "/api/health")).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("API did not start: " + log);
}
async function stop() {
  if (!api || api.exitCode !== null) return;
  const exited = new Promise((r) => api!.once("exit", r)); api.kill("SIGTERM"); await exited;
}
function auth(id: number) {
  const p = new URLSearchParams({ user: JSON.stringify({ id, first_name: "Integration" }), auth_date: String(Math.floor(Date.now() / 1000)) });
  const secret = createHmac("sha256", "WebAppData").update(env.TELEGRAM_BOT_TOKEN!).digest();
  p.set("hash", createHmac("sha256", secret).update([...p].sort().map(([k, v]) => `${k}=${v}`).join("\n")).digest("hex"));
  return p.toString();
}
const post = (body: unknown, user?: number) => fetch(base + "/api/play", { method: "POST", headers: { "content-type": "application/json", ...(user ? { "x-telegram-init-data": auth(user) } : {}) }, body: JSON.stringify(body) });
try {
  await sql.unsafe("drop schema public cascade; create schema public");
  for (const bucket of ["music-test", "music-backup-test"]) {
    try { await s3.send(new CreateBucketCommand({ Bucket: bucket })); } catch (e) { if ((e as { name: string }).name !== "BucketAlreadyOwnedByYou") throw e; }
    const old = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
    if (old.Contents?.length) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: old.Contents.map((o) => ({ Key: o.Key! })) } }));
  }
  const catalog = { updatedAt: new Date().toISOString(), artists: [{ id: 7777777, name: "Test Artist", picture: "", fans: 0, top: [1000001] }],
    albums: [{ id: 8888888, artistId: 7777777, title: "Test Album", type: "album", released: "2026-01-01", cover: "", coverSmall: "", explicit: false, label: null, live: false, trackIds: [1000001, 1000002] }],
    tracks: [{ id: 1000001, albumId: 8888888, title: "Integration Track", artists: ["Test Artist"], duration: 13, explicit: false, rank: 1 },
      { id: 1000002, albumId: 8888888, title: "Integration Track", artists: ["Other Artist"], duration: 13, explicit: false, rank: 1 }] };
  const catalogPath = join(dir, "catalog.json"); await writeFile(catalogPath, JSON.stringify(catalog));
  await cli("server/import-catalog.ts", catalogPath);
  const file = join(env.IMPORT_DIR!, "recording.flac");
  await exec("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=13", "-metadata", "title=Integration Track", "-metadata", "artist=Test Artist", "-c:a", "flac", file]);
  await cli("server/enqueue.ts", file);
  assert.match((await cli("server/enqueue.ts", file)).stdout, /Queued 0/);
  await cli("server/worker.ts", "--once");
  const jobs = await sql`select status from ingest_jobs`; assert.equal(jobs[0]!.status, "done");
  const statuses = await sql`select id,status from tracks order by id`; assert.equal(statuses[0]!.status, "ready"); assert.equal(statuses[1]!.status, "none");
  const objects = await s3.send(new ListObjectsV2Command({ Bucket: "music-test" })); assert.equal(objects.KeyCount, 5);
  const files = await sql`select path from track_files where kind='master'`; assert.equal(files.length, 1);
  const mediaPath = (await sql`select path from track_files where kind='aac256'`)[0]!.path as string;
  const unsigned = await fetch(`${env.S3_ENDPOINT}/music-test/media/${mediaPath}.mp4`); assert.equal(unsigned.status, 403);
  await assert.rejects(readFile(join(env.MASTERS_DIR!, files[0]!.path as string)));
  await cli("server/ingest.ts", file); assert.equal((await sql`select * from track_files`).length, 3);
  console.log("PASS: queued import, duplicate detection, artist matching, private S3, local cache cleanup and repeat import");

  const broken = join(env.IMPORT_DIR!, "broken.flac"); await writeFile(broken, "not audio"); await cli("server/enqueue.ts", broken);
  for (let i = 0; i < 3; i++) {
    await sql`update ingest_jobs set run_after = now() where status = 'queued'`;
    await assert.rejects(cli("server/worker.ts", "--once"));
  }
  assert.equal((await sql`select attempts from ingest_jobs where status = 'failed'`)[0]!.attempts, 3);
  const recovered = join(env.IMPORT_DIR!, "recovered.flac"); await copyFile(file, recovered);
  await sql`insert into ingest_jobs(source,status,attempts,locked_at,lock_token) values ('recovered.flac','running',1,now()-interval '5 minutes','abandoned')`;
  await cli("server/worker.ts", "--once"); assert.equal((await sql`select status from ingest_jobs where source='recovered.flac'`)[0]!.status, "done");
  console.log("PASS: failed imports retry three times; abandoned jobs recover");

  await start();
  assert.equal((await post({ trackId: 1000001 })).status, 401);
  assert.equal((await post({ trackId: 1000001 }, 456)).status, 403);
  assert.equal((await post(null, 123)).status, 400);
  assert.equal((await post({ trackId: 1000001, oversized: "x".repeat(17000) }, 123)).status, 413);
  const play = await (await post({ trackId: 1000001 }, 123)).json() as { url: string; playToken: string };
  assert(play.url);
  const master = await (await fetch(base + play.url)).text(); assert(master.includes("#EXTM3U"));
  for (const variant of master.split("\n").filter((s) => s && !s.startsWith("#"))) {
    const list = await (await fetch(new URL(variant, base + play.url))).text();
    const audio = list.split("\n").find((s) => s.startsWith("http"))!; assert(audio.includes("X-Amz-Signature="));
    const range = await fetch(audio, { headers: { Range: "bytes=0-1023" } }); assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 1024);
  }
  await exec("ffmpeg", ["-v", "error", "-i", base + play.url, "-t", "1", "-f", "null", "-"], { timeout: 20000 });
  assert.equal((await fetch(base + "/api/stream/1000001/index.m3u8?t=invalid")).status, 403);
  await fetch(base + "/api/plays", { method: "POST", body: JSON.stringify({ t: play.playToken, seconds: 1000 }) });
  assert.equal((await sql`select seconds from plays`)[0]!.seconds, 13);
  await sql`update tracks set status = 'blocked' where id = 1000001`;
  assert.equal((await fetch(base + play.url)).status, 403);
  assert.equal((await post({ trackId: 1000001 }, 123)).status, 404);
  const visible = await (await fetch(base + "/api/catalog")).json() as typeof catalog;
  assert(!visible.tracks.some((t) => t.id === 1000001)); assert(!visible.albums[0]!.trackIds.includes(1000001)); assert(!visible.artists[0]!.top.includes(1000001));
  console.log("PASS: Telegram authentication, access policy, request limits, signed HLS decoding/ranges, blocked-track revocation and catalog integrity");
  await stop();

  const dump = join(dir, "music-test.dump");
  await exec("docker", ["exec", "music-readiness-db-1", "pg_dump", "-U", "music", "-d", "music_test", "-Fc", "-f", "/tmp/music-test.dump"]);
  await exec("docker", ["cp", "music-readiness-db-1:/tmp/music-test.dump", dump]);
  await exec(process.execPath, ["--import", "tsx", "server/backup.ts", dump, "--masters"], { env: { ...env, S3_BUCKET: "music-backup-test",
    SOURCE_S3_ENDPOINT: env.S3_ENDPOINT, SOURCE_S3_REGION: env.S3_REGION, SOURCE_S3_BUCKET: "music-test",
    SOURCE_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID, SOURCE_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY } });
  const originalCopy = await s3.send(new GetObjectCommand({ Bucket: "music-backup-test", Key: `backups/masters/${files[0]!.path}` }));
  assert.deepEqual(Buffer.from(await originalCopy.Body!.transformToByteArray()), await readFile(file));
  const uploaded = await s3.send(new GetObjectCommand({ Bucket: "music-backup-test", Key: "backups/music-test.dump" }));
  const restored = join(dir, "restored.dump"); await writeFile(restored, await uploaded.Body!.transformToByteArray());
  await sql`update tracks set title='changed after backup' where id=1000001`;
  await exec("docker", ["cp", restored, "music-readiness-db-1:/tmp/restored.dump"]);
  await exec("docker", ["exec", "music-readiness-db-1", "pg_restore", "--clean", "--if-exists", "--single-transaction", "--no-owner", "-U", "music", "-d", "music_test", "/tmp/restored.dump"]);
  assert.equal((await sql`select title from tracks where id=1000001`)[0]!.title, "Integration Track");
  console.log("PASS: database dump uploaded to separate bucket, downloaded and restored successfully");
} finally { await stop(); await sql.end({ timeout: 5 }); s3.destroy(); await rm(dir, { recursive: true, force: true }); }
