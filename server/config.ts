export function required(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function validateProduction() {
  if (process.env.NODE_ENV !== "production") return;
  for (const name of ["STREAM_SECRET", "MEDIA_SECRET"]) {
    if (required(name).length < 32) throw new Error(`${name} must contain at least 32 characters`);
  }
  if (required("STREAM_SECRET") === required("MEDIA_SECRET")) throw new Error("Use different signing secrets");
  required("TELEGRAM_BOT_TOKEN");
  if (process.env.ALLOW_ANON === "1") throw new Error("ALLOW_ANON is forbidden in production");
  const mode = process.env.ACCESS_MODE ?? "allowlist";
  if (!["public", "allowlist"].includes(mode)) throw new Error("ACCESS_MODE must be public or allowlist");
  if (mode === "allowlist" && !/^[1-9]\d*(,[1-9]\d*)*$/.test(process.env.ALLOWED_USERS ?? "")) {
    throw new Error("Set ALLOWED_USERS or explicitly choose ACCESS_MODE=public");
  }
  const url = new URL(required("APP_URL"));
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/") throw new Error("APP_URL must be an HTTPS origin ending in /");
  if (process.env.STORAGE_BACKEND !== "s3") throw new Error("Production requires STORAGE_BACKEND=s3");
  for (const name of ["S3_BUCKET", "S3_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) required(name);
  if (new URL(required("S3_ENDPOINT")).protocol !== "https:") throw new Error("S3_ENDPOINT must use HTTPS");
}
