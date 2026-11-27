/**
 * Cloudflare Pages Function: Telegram webhook at /telegram.
 * The bot only ever answers with a button that opens the player — no voice, no chat.
 * Env (Cloudflare → Settings → Variables): TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET, APP_URL.
 */
type Env = { TELEGRAM_BOT_TOKEN: string; WEBHOOK_SECRET: string; APP_URL: string };
type Update = { message?: { chat: { id: number; type: string }; text?: string; from?: { first_name?: string } } };

export async function onRequestPost({ request, env }: { request: Request; env: Env }): Promise<Response> {
  if (request.headers.get("x-telegram-bot-api-secret-token") !== env.WEBHOOK_SECRET) return new Response("forbidden", { status: 403 });
  const update = (await request.json()) as Update;
  const msg = update.message;
  if (!msg || msg.chat.type !== "private") return new Response("ok");

  const name = msg.from?.first_name ? `, ${msg.from.first_name}` : "";
  const text = msg.text?.startsWith("/start")
    ? `Привет${name}! 🎧\n\nЗдесь официальная музыка — альбомы, синглы и концерты. Жми кнопку, чтобы слушать.`
    : "Вся музыка — в плеере 👇";

  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: msg.chat.id,
      text,
      reply_markup: { inline_keyboard: [[{ text: "🎧 Слушать", web_app: { url: env.APP_URL } }]] },
    }),
  });
  return new Response("ok");
}
