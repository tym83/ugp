import { telegramRequest } from "../src/lib/telegram/api";

async function main() {
  const origin = process.argv[2];
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_WEBHOOK_SECRET) throw new Error("TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET are required");
  if (!origin || new URL(origin).protocol !== "https:") throw new Error("Usage: tsx scripts/telegram-webhook.ts https://your-host");
  await telegramRequest("setWebhook", {
    url: new URL("/api/telegram/webhook", origin).href,
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message"], max_connections: 1,
  });
  console.log("Telegram webhook configured");
}
main().catch(() => { console.error("Webhook setup failed; check configuration and connectivity"); process.exitCode = 1; });
