const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export class TelegramError extends Error {
  constructor(public code: number) { super(`Telegram API error ${code}`); }
}
// One serial queue per process, conservatively below both global and per-chat limits.
let tail: Promise<unknown> = Promise.resolve();
let nextSendAt = 0;
export function sendMessage(chatId: string, text: string, beforeSend?: () => Promise<boolean>): Promise<boolean> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return Promise.resolve(false);
  const job = tail.then(async () => {
    await delay(Math.max(0, nextSendAt - Date.now()));
    if (beforeSend && !await beforeSend()) return false;
    try {
      await telegramRequest("sendMessage", { chat_id: chatId, text: text.slice(0, 4000) });
      return true;
    } finally { nextSendAt = Date.now() + 1100; }
  });
  tail = job.catch(() => undefined);
  return job;
}
export async function telegramRequest(method: string, body: object): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(4000),
      });
    } catch { throw new Error("Telegram transport failed"); }
    const data = await response.json() as { ok?: boolean; error_code?: number; parameters?: { retry_after?: number } };
    const code = data.error_code ?? response.status;
    if (response.ok && data.ok) return;
    if (code === 429 && attempt < 2) {
      const seconds = Math.max(1, data.parameters?.retry_after ?? 1);
      nextSendAt = Math.max(nextSendAt, Date.now() + seconds * 1000);
      if (seconds > 30) throw new TelegramError(code);
      await delay(seconds * 1000);
      continue;
    }
    throw new TelegramError(code);
  }
}
