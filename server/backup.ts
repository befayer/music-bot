import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { tmpdir } from "node:os";
import { Storage } from "./storage";

// This process receives separate backup-bucket credentials from the tools service.
const file = process.argv[2];
if (!file || !/^[a-zA-Z0-9._-]+\.dump$/.test(basename(file))) throw new Error("Usage: backup.ts /srv/backups/music-<timestamp>.dump");
const hash = createHash("sha256");
for await (const chunk of createReadStream(file)) hash.update(chunk);
const checksum = `${hash.digest("hex")}  ${basename(file)}\n`;
await writeFile(`${file}.sha256`, checksum, { mode: 0o600 });
const storage = new Storage();
await storage.putFile(`backups/${basename(file)}`, file);
await storage.putFile(`backups/${basename(file)}.sha256`, `${file}.sha256`, "text/plain");
if (!await storage.exists(`backups/${basename(file)}`)) throw new Error("Backup verification failed");
console.log(`Uploaded backups/${basename(file)} and its SHA-256 checksum`);
if (process.argv.includes("--masters")) {
  const { sql } = await import("./db");
  const source = new Storage("s3", {
    S3_ENDPOINT: process.env.SOURCE_S3_ENDPOINT, S3_REGION: process.env.SOURCE_S3_REGION, S3_BUCKET: process.env.SOURCE_S3_BUCKET,
    S3_FORCE_PATH_STYLE: process.env.SOURCE_S3_FORCE_PATH_STYLE ?? "1",
    AWS_ACCESS_KEY_ID: process.env.SOURCE_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: process.env.SOURCE_SECRET_ACCESS_KEY,
  });
  const temp = await mkdtemp(tmpdir() + "/music-backup-");
  let copied = 0;
  try {
    const originals = await sql<{ path: string; sha256: string }[]>`select distinct path,sha256 from track_files where kind='master' and backend='s3'`;
    for (const original of originals) {
      const key = `backups/masters/${original.path}`;
      if (await storage.exists(key)) continue;
      const local = temp + "/master";
      await source.download(`masters/${original.path}`, local);
      const sum = createHash("sha256");
      for await (const chunk of createReadStream(local)) sum.update(chunk);
      if (sum.digest("hex") !== original.sha256) throw new Error(`Master checksum mismatch: ${original.path}`);
      await storage.putFile(key, local);
      await rm(local);
      copied++;
    }
    console.log(`Backed up ${copied} new masters; ${originals.length} total`);
  } finally { await rm(temp, { recursive: true, force: true }); await sql.end(); }
}
