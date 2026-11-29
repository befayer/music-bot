import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type TgUser = { id: number; first_name?: string; username?: string; language_code?: string };

const MAX_AGE = 24 * 3600;

/**
 * Verify Telegram.WebApp.initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
 * Returns the user, or null if the signature is wrong or too old.
 */
export function verifyInitData(initData: string, botToken: string, now = Date.now() / 1000): TgUser | null {
  const params = new URLSearchParams(initData);
  if (initData.length > 16384 || [...new Set(params.keys())].some((k) => params.getAll(k).length !== 1)) return null;
  const hash = params.get("hash");
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null;
  params.delete("hash");
  const check = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  const got = Buffer.from(hash, "hex");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  const authDate = Number(params.get("auth_date"));
  if (!Number.isSafeInteger(authDate) || authDate <= 0 || authDate > now + 60 || now - authDate > MAX_AGE) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null") as TgUser | null;
    return user && Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

// ───────────── signed tokens ─────────────

const b64url = (b: Buffer) => b.toString("base64url");

/** Compact HMAC token: `<payload base64url>.<sig>`; payload is JSON with `exp` (unix seconds). */
export function signToken(payload: Record<string, unknown>, secret: string, ttlSeconds: number): string {
  const body = b64url(Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })));
  const sig = b64url(createHmac("sha256", secret).update(body).digest()).slice(0, 32);
  return `${body}.${sig}`;
}

export function readToken<T extends Record<string, unknown>>(token: string | undefined, secret: string): T | null {
  if (typeof token !== "string" || !token) return null;
  const [body, sig, extra] = token.split(".");
  if (extra !== undefined || token.length > 4096) return null;
  if (!body || !sig) return null;
  const expected = b64url(createHmac("sha256", secret).update(body).digest()).slice(0, 32);
  if (Buffer.byteLength(sig) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    return Number.isFinite(data.exp) && data.exp > Date.now() / 1000 ? data : null;
  } catch {
    return null;
  }
}

/**
 * Link checked by nginx `secure_link` (see deploy/nginx.conf.template):
 * md5 = base64url(md5("<expires><uri> <secret>")).
 */
export function mediaUrl(uri: string, secret: string, ttlSeconds: number): string {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const md5 = createHash("md5").update(`${expires}${uri} ${secret}`).digest("base64url");
  return `${uri}?md5=${md5}&expires=${expires}`;
}
