import { after } from "next/server";
export function scheduleNotifications(categoryId: string, matchId?: string, event: "call" | "result" | "queue" = "queue") {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    after(async () => {
      try {
        const { notifyCategory } = await import("./service");
        await notifyCategory(categoryId, matchId, event);
      } catch { console.error("Telegram notification processing failed"); }
    });
  } catch { console.error("Telegram notification scheduling failed"); }
}
