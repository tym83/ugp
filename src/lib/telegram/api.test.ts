import { afterEach, beforeEach, expect, it, vi } from "vitest";
beforeEach(() => { vi.useFakeTimers(); vi.resetModules(); vi.stubEnv("TELEGRAM_BOT_TOKEN", "secret"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("does no network I/O when disabled", async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", ""); const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  const { sendMessage } = await import("./api");
  expect(await sendMessage("1", "test")).toBe(false); expect(fetch).not.toHaveBeenCalled();
});
it("serializes messages and honors retry_after", async () => {
  const times: number[] = [];
  const fetch = vi.fn(async () => { times.push(Date.now()); return Response.json(times.length === 1 ? { ok: false, error_code: 429, parameters: { retry_after: 2 } } : { ok: true }); });
  vi.stubGlobal("fetch", fetch);
  const { sendMessage } = await import("./api");
  const pending = Promise.all([sendMessage("1", "first"), sendMessage("1", "second")]);
  await vi.runAllTimersAsync(); await pending;
  expect(times).toHaveLength(3); expect(times[1] - times[0]).toBeGreaterThanOrEqual(2000); expect(times[2] - times[1]).toBeGreaterThanOrEqual(1100);
});
it("checks stale subscriptions after waiting and keeps processing after failure", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error("secret URL")).mockResolvedValue(Response.json({ ok: true })); vi.stubGlobal("fetch", fetch);
  const { sendMessage } = await import("./api");
  const first = sendMessage("1", "one").catch(e => e.message);
  const stale = sendMessage("1", "stale", async () => false);
  const second = sendMessage("2", "two");
  await vi.runAllTimersAsync();
  expect(await first).toBe("Telegram transport failed"); expect(await stale).toBe(false); expect(await second).toBe(true); expect(fetch).toHaveBeenCalledTimes(2);
});
