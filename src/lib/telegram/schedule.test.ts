import { afterEach, expect, it, vi } from "vitest";
const after = vi.hoisted(() => vi.fn());
vi.mock("next/server", () => ({ after }));
import { scheduleNotifications } from "./schedule";
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });
it("does not schedule work without a bot token", () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", ""); scheduleNotifications("cat"); expect(after).not.toHaveBeenCalled();
});
it("never propagates scheduling failures to the tournament action", () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "secret"); after.mockImplementation(() => { throw new Error("no request context"); });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => scheduleNotifications("cat", "match", "result")).not.toThrow(); expect(log).toHaveBeenCalledOnce();
});
