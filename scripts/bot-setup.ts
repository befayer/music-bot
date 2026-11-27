/**
 * One-time bot setup through the Bot API (re-run after changing APP_URL):
 *   pnpm bot:setup
 * - «Слушать» menu button opening the player for everyone
 * - name, descriptions, no commands
 * - webhook → <APP_URL>/telegram (Cloudflare Pages Function) when WEBHOOK_SECRET is set
 */
const token = process.env.TELEGRAM_BOT_TOKEN;
// Telegram strips a trailing slash (and «index.html»), and GitHub Pages then answers /music-bot with a redirect.
// A query string keeps the path intact; the version also makes Telegram's webview skip its cache.
const appUrl = process.env.APP_URL?.trim().replace(/(\/index\.html)?\/?$/, "/");
const openUrl = `${appUrl}?v=${Date.now().toString(36)}`;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set (.env)");
if (!appUrl?.startsWith("https://")) throw new Error("APP_URL must be the public https:// address of the app (.env)");

async function call(method: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; description?: string; result?: unknown };
  console.log(`${json.ok ? "✓" : "✗"} ${method}${json.ok ? "" : `: ${json.description}`}`);
  return json;
}

const me = (await call("getMe")) as { result?: { username?: string } };
await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Слушать", web_app: { url: openUrl } } });
await call("setMyShortDescription", { short_description: "Официальная музыка в Telegram: альбомы, синглы, концерты." });
await call("setMyDescription", {
  description: "🎧 Слушай официальную музыку прямо в Telegram — альбомы, синглы и концерты. Нажми «Слушать» внизу.",
});
await call("deleteMyCommands");

const secret = process.env.WEBHOOK_SECRET;
if (secret) await call("setWebhook", { url: `${appUrl}telegram`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
else console.log("· WEBHOOK_SECRET not set — skipped webhook (the bot won't answer /start, the «Слушать» button still works)");

console.log(`\nОткрыть: https://t.me/${me.result?.username}`);

export {};
