import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ process: vi.fn(), send: vi.fn(), after: vi.fn() }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/telegram/token", () => import("./token"));
vi.mock("@/lib/telegram/commands", async () => {
  const { z } = await import("zod");
  return { processCommand: mocks.process, updateSchema: z.object({ update_id: z.number() }) };
});
vi.mock("@/lib/telegram/api", () => ({ sendMessage: mocks.send }));
import { POST } from "../../app/api/telegram/webhook/route";
const request = (secret?: string, body = '{"update_id":1}') => new Request("https://example.test/api/telegram/webhook", { method: "POST", headers: secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}, body });
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("TELEGRAM_BOT_TOKEN", "token"); vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "secret"); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it("rejects unauthorized requests before touching subscriptions", async () => {
  expect((await POST(request())).status).toBe(403); expect((await POST(request("wrong"))).status).toBe(403); expect(mocks.process).not.toHaveBeenCalled();
});
it("acknowledges only after processing, deferring network replies", async () => {
  mocks.process.mockResolvedValue({ chatId: "123", text: "reply" });
  expect((await POST(request("secret"))).status).toBe(204);
  expect(mocks.process).toHaveBeenCalledOnce(); expect(mocks.send).not.toHaveBeenCalled();
  await mocks.after.mock.calls[0][0](); expect(mocks.send).toHaveBeenCalledWith("123", "reply");
});
it("returns retryable failure if command persistence fails", async () => {
  mocks.process.mockRejectedValue(new Error("database")); vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await POST(request("secret"))).status).toBe(503); expect(mocks.after).not.toHaveBeenCalled();
});
it("handles invalid input and disabled configuration", async () => {
  expect((await POST(request("secret", "invalid"))).status).toBe(400);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", ""); expect((await POST(request())).status).toBe(204); expect(mocks.process).not.toHaveBeenCalled();
});
