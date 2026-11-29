import assert from "node:assert/strict";
import test from "node:test";
import { validateProduction } from "../server/config";

test("Production refuses anonymous access, weak secrets and incomplete access policy", () => {
  const previous = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "production", ALLOW_ANON: "0", ACCESS_MODE: "allowlist", ALLOWED_USERS: "123",
    STREAM_SECRET: "a".repeat(32), MEDIA_SECRET: "b".repeat(32), TELEGRAM_BOT_TOKEN: "900001:test",
    APP_URL: "https://music.example.org/", STORAGE_BACKEND: "s3", S3_ENDPOINT: "https://s3.example.org",
    S3_BUCKET: "music", S3_REGION: "test", AWS_ACCESS_KEY_ID: "key", AWS_SECRET_ACCESS_KEY: "secret" });
  try {
    validateProduction();
    process.env.ALLOW_ANON = "1"; assert.throws(validateProduction, /ALLOW_ANON/); process.env.ALLOW_ANON = "0";
    process.env.ALLOWED_USERS = ""; assert.throws(validateProduction, /ALLOWED_USERS/);
    process.env.ACCESS_MODE = "public"; validateProduction();
    process.env.STREAM_SECRET = "short"; assert.throws(validateProduction, /32 characters/);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
