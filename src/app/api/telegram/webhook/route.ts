import { after } from "next/server";
import { validWebhookSecret } from "@/lib/telegram/token";
import { processCommand, updateSchema } from "@/lib/telegram/commands";
import { sendMessage } from "@/lib/telegram/api";

export async function POST(request: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return new Response(null, { status: 204 });
  if (!validWebhookSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), process.env.TELEGRAM_WEBHOOK_SECRET)) return new Response(null, { status: 403 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    const reply = await processCommand(parsed.data);
    if (reply) after(async () => {
      try {
        // Telegram's text limit applies to each message, including large coach lists.
        for (let i = 0; i < reply.text.length; i += 4000) await sendMessage(reply.chatId, reply.text.slice(i, i + 4000));
      } catch { console.error("Telegram command reply failed"); }
    });
    return new Response(null, { status: 204 });
  } catch {
    console.error("Telegram command processing failed");
    return new Response(null, { status: 503 });
  }
}
