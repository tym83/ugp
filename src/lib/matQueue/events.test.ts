import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ after: vi.fn(), notify: vi.fn() }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("../telegram/service", () => ({ notifyQueueEvent: mocks.notify }));
import { emitMatQueueEvents } from "./events";
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it("subscribes Telegram once and defers both queue events until after the response", async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "test");
  const events = [
    { type: "second" as const, eventId: "e", matNumber: 1, matchId: "second" },
    { type: "called" as const, eventId: "e", matNumber: 1, matchId: "first" },
  ];
  await emitMatQueueEvents(events);
  expect(mocks.after).toHaveBeenCalledTimes(2);
  expect(mocks.notify).not.toHaveBeenCalled();
  for (const [work] of mocks.after.mock.calls) await work();
  expect(mocks.notify.mock.calls).toEqual(events.map(event => [event]));
});
