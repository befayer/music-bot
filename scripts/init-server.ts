import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const [domain, owner] = process.argv.slice(2);
if (!domain || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain) || !owner || !/^[1-9]\d*$/.test(owner)) {
  throw new Error("Usage: pnpm exec tsx scripts/init-server.ts music.example.ru <owner Telegram id>");
}
let template = await readFile(new URL("../.env.production.example", import.meta.url), "utf8");
template = template.replaceAll("music.example.ru", domain);
for (const name of ["POSTGRES_PASSWORD", "STREAM_SECRET", "MEDIA_SECRET"]) {
  template = template.replace(new RegExp(`^${name}=$`, "m"), `${name}=${randomBytes(32).toString("hex")}`);
}
template = template.replace(/^ALLOWED_USERS=$/m, `ALLOWED_USERS=${owner}`);
await writeFile(new URL("../.env.production", import.meta.url), template, { flag: "wx", mode: 0o600 });
console.log("Created .env.production with random secrets; fill bot and S3 credentials. Existing files are never overwritten.");
