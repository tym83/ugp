export type DeliveryKey = { matchId: string; chatId: string; kind: string };
export interface DeliveryStore {
  claim(key: DeliveryKey): Promise<boolean>;
  sent(key: DeliveryKey): Promise<void>;
}
// Claim before I/O: concurrent workers cannot both send. Ambiguous network failures
// retain the claim, because Telegram does not offer idempotency keys for sendMessage.
export async function deliverOnce(store: DeliveryStore, key: DeliveryKey, send: () => Promise<boolean>): Promise<boolean> {
  if (!await store.claim(key)) return false;
  if (!await send()) return false;
  await store.sent(key);
  return true;
}
