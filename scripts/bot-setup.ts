/**
 * One-time bot setup through the Bot API (re-run after changing APP_URL):
 *   pnpm bot:setup
 *   pnpm bot:setup --profile-only (only descriptions)
 * - «Слушать» menu button opening the player for everyone
 * - name, descriptions, no commands
 * - webhook → <APP_URL>/telegram (Cloudflare Pages Function) when WEBHOOK_SECRET is set
 */
const token = process.env.TELEGRAM_BOT_TOKEN;
const profileOnly = process.argv.includes("--profile-only");
// Telegram strips a trailing slash (and «index.html»), and GitHub Pages then answers /music-bot with a redirect.
// A query string keeps the path intact; the version also makes Telegram's webview skip its cache.
const appUrl = process.env.APP_URL?.trim().replace(/(\/index\.html)?\/?$/, "/");
const openUrl = `${appUrl}?v=${Date.now().toString(36)}`;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set (.env)");
if (!appUrl?.startsWith("https://")) throw new Error("APP_URL must be the public https:// address of the app (.env)");
const privacyUrl = new URL("privacy.html", appUrl).href;
const shortDescription = "Музыкальный плеер в Telegram: треки, альбомы и плейлисты.";
const description = `🎧 Музыкальный плеер в Telegram — треки, альбомы и твои плейлисты. Нажми «Слушать» внизу.\n\nПолитика конфиденциальности: ${privacyUrl}`;
type ApiResult = { ok: boolean; description?: string; result?: unknown };

async function call(method: string, body: Record<string, unknown> = {}) {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error(`${method}: Telegram API connection failed`);
  }
  const json = (await res.json()) as ApiResult;
  console.log(`${json.ok ? "✓" : "✗"} ${method}${json.ok ? "" : `: ${json.description}`}`);
  if (!res.ok || !json.ok) throw new Error(`${method}: Telegram API rejected the request`);
  return json;
}

const me = (await call("getMe")) as { result?: { username?: string } };
// Update both the fallback and Russian text, so an old localized description cannot override it.
for (const language_code of ["", "ru"]) {
  await call("setMyShortDescription", { short_description: shortDescription, language_code });
  await call("setMyDescription", { description, language_code });
  const short = await call("getMyShortDescription", { language_code });
  const full = await call("getMyDescription", { language_code });
  if ((short.result as { short_description?: string })?.short_description !== shortDescription ||
      (full.result as { description?: string })?.description !== description) {
    throw new Error("Telegram bot description verification failed");
  }
}

if (!profileOnly) {
  await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Слушать", web_app: { url: openUrl } } });
  await call("deleteMyCommands");
  const secret = process.env.WEBHOOK_SECRET;
  if (secret) await call("setWebhook", { url: `${appUrl}telegram`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
  else console.log("· WEBHOOK_SECRET not set — skipped webhook (the bot won't answer /start, the «Слушать» button still works)");
}

console.log(`\nОткрыть: https://t.me/${me.result?.username}`);
console.log(`Политика: ${privacyUrl}`);
console.log("· Register the Privacy Policy URL in your bot's Privacy Policy settings in @BotFather");

export {};
