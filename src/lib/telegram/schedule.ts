import { after } from "next/server";
import type { MatQueueEvent } from "../domain/matQueue";

function schedule(work: () => Promise<void>) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    after(async () => {
      try { await work(); }
      catch { console.error("Telegram notification processing failed"); }
    });
  } catch { console.error("Telegram notification scheduling failed"); }
}

export function scheduleNotifications(categoryId: string, matchId?: string, event: "result" | "places" = "places") {
  schedule(async () => {
    const { notifyCategory } = await import("./service");
    await notifyCategory(categoryId, matchId, event);
  });
}

export function scheduleQueueNotification(event: MatQueueEvent) {
  schedule(async () => {
    const { notifyQueueEvent } = await import("./service");
    await notifyQueueEvent(event);
  });
}
