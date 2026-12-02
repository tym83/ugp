import { expect, it, vi } from "vitest";
import { deliverOnce, type DeliveryKey, type DeliveryStore } from "./delivery";
function memoryStore() {
  const claims = new Set<string>();
  const store: DeliveryStore = {
    claim: async key => { const id = JSON.stringify(key); if (claims.has(id)) return false; claims.add(id); return true; },
    sent: vi.fn(async () => {}),
  };
  return store;
}
const key: DeliveryKey = { matchId: "match", chatId: "chat", kind: "READY" };
it("claims atomically before sending and deduplicates concurrent retries", async () => {
  const store = memoryStore(), send = vi.fn(async () => true);
  await Promise.all(Array.from({ length: 10 }, () => deliverOnce(store, key, send)));
  expect(send).toHaveBeenCalledTimes(1); expect(store.sent).toHaveBeenCalledTimes(1);
  await deliverOnce(store, { ...key, chatId: "parent" }, send);
  await deliverOnce(store, { ...key, kind: "RESULT" }, send);
  expect(send).toHaveBeenCalledTimes(3);
});
it("does not retry ambiguous transport failures or falsely mark them sent", async () => {
  const store = memoryStore(), send = vi.fn(async () => { throw new Error("timeout"); });
  await expect(deliverOnce(store, key, send)).rejects.toThrow("timeout");
  expect(await deliverOnce(store, key, send)).toBe(false);
  expect(store.sent).not.toHaveBeenCalled();
});
