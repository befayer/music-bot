import { showToast } from "./menus";
import { tg } from "./telegram";

/**
 * Sharing through Telegram. A link opens the bot's Main Mini App on the shared item:
 *   https://t.me/<bot>?startapp=<param>
 * params: track_<id> · album_<id> · artist_<id> · c_<artistId>_<slug> (collection) · p<payload> (playlist)
 * (@BotFather → Bot Settings → Configure Mini App must be enabled for startapp links.)
 */
export const BOT = import.meta.env.VITE_BOT_USERNAME || "befayer_music_bot";
export const appLink = (param: string) => `https://t.me/${BOT}?startapp=${param}`;

const MAX_PARAM = 512; // Telegram's limit for startapp

// ───────────── playlist in a link ─────────────
// p + base64url([name length][name UTF-8][track ids as varints]) — no server needed.

function b64url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function varint(n: number, out: number[]) {
  while (n >= 128) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

/** Encode a playlist into a startapp param. Long playlists are cut to what fits (≈ 60 tracks). */
export function encodePlaylist(name: string, ids: number[]): { param: string; count: number } {
  let nameBytes = new TextEncoder().encode(name);
  while (nameBytes.length > 40) nameBytes = new TextEncoder().encode((name = [...name].slice(0, -1).join("")));
  const head = [nameBytes.length, ...nameBytes];
  let count = 0;
  let body: number[] = [];
  for (const id of ids) {
    const next = [...body];
    varint(id, next);
    // 4 base64 chars per 3 bytes, +1 for the "p" prefix
    if (1 + Math.ceil(((head.length + next.length) * 4) / 3) > MAX_PARAM) break;
    body = next;
    count++;
  }
  return { param: `p${b64url(Uint8Array.from([...head, ...body]))}`, count };
}

export function decodePlaylist(param: string): { name: string; ids: number[] } | null {
  try {
    const bytes = fromB64url(param.replace(/^p/, ""));
    const len = bytes[0]!;
    const name = new TextDecoder().decode(bytes.slice(1, 1 + len));
    const ids: number[] = [];
    let n = 0;
    let mul = 1;
    for (let i = 1 + len; i < bytes.length; i++) {
      const b = bytes[i]!;
      n += (b & 127) * mul;
      if (b < 128) {
        ids.push(n);
        n = 0;
        mul = 1;
      } else mul *= 128;
    }
    return { name, ids };
  } catch {
    return null;
  }
}

// ───────────── share sheet ─────────────

/** Telegram's own «choose a chat» screen; outside Telegram — the system share sheet or the clipboard. */
export async function share(param: string, text: string) {
  const url = appLink(param);
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
    return;
  }
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const copied = await navigator.clipboard?.writeText(`${text}\n${url}`).then(
    () => true,
    () => false,
  );
  showToast(copied || copyViaTextarea(`${text}\n${url}`) ? "Ссылка скопирована" : "Не удалось скопировать ссылку");
}

/** Clipboard API can be unavailable (no focus / permissions) — the old way still works in most WebViews. */
function copyViaTextarea(value: string) {
  const ta = document.createElement("textarea");
  ta.value = value;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
