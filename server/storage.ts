import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { mediaUrl } from "./auth";
import { required } from "./config";

export function objectKey(key: string): string {
  if (!/^(media|masters|backups)\/[a-zA-Z0-9._/-]+$/.test(key) || key.split("/").some((p) => p === ".." || p === "." || !p)) {
    throw new Error("Invalid storage key");
  }
  return key;
}

export class Storage {
  readonly backend: "local" | "s3";
  private client?: S3Client;
  private bucket = "";

  constructor(backend = process.env.STORAGE_BACKEND ?? "local", private readonly config: NodeJS.ProcessEnv = { ...process.env }) {
    if (backend !== "local" && backend !== "s3") throw new Error("STORAGE_BACKEND must be local or s3");
    this.backend = backend;
    if (backend === "s3") {
      const read = (name: string) => { const value = config[name]; if (!value) throw new Error(`${name} is not set`); return value; };
      this.bucket = read("S3_BUCKET");
      this.client = new S3Client({
        endpoint: read("S3_ENDPOINT"), region: read("S3_REGION"),
        forcePathStyle: config.S3_FORCE_PATH_STYLE !== "0",
        credentials: { accessKeyId: read("AWS_ACCESS_KEY_ID"), secretAccessKey: read("AWS_SECRET_ACCESS_KEY") },
        requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED", maxAttempts: 3,
        requestHandler: { connectionTimeout: 5000, requestTimeout: 15000 },
      });
    }
  }

  private path(key: string) {
    const [kind, ...parts] = objectKey(key).split("/");
    const dir = kind === "media" ? this.config.MEDIA_DIR ?? "storage/media" : kind === "masters" ? this.config.MASTERS_DIR ?? "storage/masters" : "storage/backups";
    return resolve(dir, ...parts);
  }

  async health() {
    if (this.client) await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  async exists(key: string): Promise<boolean> {
    objectKey(key);
    try {
      if (this.client) await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      else await stat(this.path(key));
      return true;
    } catch (e) {
      const error = e as { code?: string; $metadata?: { httpStatusCode?: number } };
      if (error.code === "ENOENT" || error.$metadata?.httpStatusCode === 404) return false;
      throw e;
    }
  }

  async putFile(key: string, source: string, contentType = "application/octet-stream") {
    objectKey(key);
    if (this.client) {
      await this.client.send(new PutObjectCommand({
        Bucket: this.bucket, Key: key, Body: createReadStream(source), ContentLength: (await stat(source)).size,
        ContentType: contentType, CacheControl: "private, max-age=3600",
      }));
    } else {
      const target = this.path(key);
      if (target === resolve(source)) return;
      await mkdir(dirname(target), { recursive: true });
      await copyFile(source, target);
    }
  }

  async text(key: string): Promise<string> {
    objectKey(key);
    if (!this.client) return readFile(this.path(key), "utf8");
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!r.Body) throw new Error("Empty storage response");
    return r.Body.transformToString();
  }

  async download(key: string, target: string) {
    objectKey(key);
    await mkdir(dirname(target), { recursive: true });
    if (!this.client) return copyFile(this.path(key), target);
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!(r.Body instanceof Readable)) throw new Error("Missing object body");
    await pipeline(r.Body, createWriteStream(target, { mode: 0o600 }));
  }

  async mediaLink(key: string, ttl: number): Promise<string> {
    if (!/^media\/a\/[a-f0-9]{2}\/[a-f0-9]{16}\/aac(128|256)\.mp4$/.test(objectKey(key))) throw new Error("Only prepared audio can be shared");
    if (!this.client) return mediaUrl(`/${key}`, required("MEDIA_SECRET"), ttl);
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: ttl });
  }
}
