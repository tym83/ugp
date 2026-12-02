import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ category: vi.fn(), matches: vi.fn(), match: vi.fn(), athletes: vi.fn(), subscriptions: vi.fn(), count: vi.fn(), claim: vi.fn(), sent: vi.fn(), send: vi.fn(), stop: vi.fn(), mat: vi.fn() }));
vi.mock("../prisma", () => ({ prisma: {
  mat: { findFirst: mocks.mat }, category: { findUnique: mocks.category }, match: { findMany: mocks.matches, findUnique: mocks.match }, athlete: { findMany: mocks.athletes },
  telegramSubscription: { findMany: mocks.subscriptions, count: mocks.count, deleteMany: mocks.stop },
  notificationLog: { create: mocks.claim, update: mocks.sent },
} }));
vi.mock("../domain/snapshot", () => ({ categoryLabel: () => "Category" }));
vi.mock("./api", () => ({ sendMessage: mocks.send, TelegramError: class extends Error {} }));
import { notifyCategory, notifyQueueEvent } from "./service";
const match = { id: "match", categoryId: "cat", category: { id: "cat", eventId: "event" }, status: "RUNNING", matNumber: 1, orderOnMat: null, roundNumber: 1, positionInRound: 1, isBronzeMatch: false, isRoundRobin: false, slotAAthleteId: "a", slotBAthleteId: "b", winnerAthleteId: null, loserAthleteId: null };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("TELEGRAM_BOT_TOKEN", "secret");
  mocks.category.mockResolvedValue({ id: "cat", eventId: "event", event: { name: "Event" }, bracketType: "SINGLE_ELIM", isAbsolute: false });
  mocks.matches.mockResolvedValue([match]); mocks.match.mockResolvedValue(match);
  mocks.athletes.mockResolvedValue(["a", "b"].map(id => ({ id, fullName: id.toUpperCase(), birthDate: new Date("1990-01-01"), club: { name: `Club ${id}` } })));
  mocks.subscriptions.mockResolvedValue([{ athleteId: "a", chatId: "coach" }, { athleteId: "b", chatId: "coach" }, { athleteId: "a", chatId: "parent" }]);
  mocks.count.mockResolvedValue(1);
  mocks.send.mockImplementation(async (_chat: string, _text: string, check: () => Promise<boolean>) => check());
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it("groups both athletes into one coach notice while also notifying a parent", async () => {
  await notifyCategory("cat", "match", "called");
  expect(mocks.claim).toHaveBeenCalledTimes(2); expect(mocks.send).toHaveBeenCalledTimes(2); expect(mocks.sent).toHaveBeenCalledTimes(2);
  const coachMessage = mocks.send.mock.calls.find(c => c[0] === "coach")![1];
  expect(coachMessage).toContain("Club a"); expect(coachMessage).toContain("Club b");
});
it("skips database uniqueness conflicts without sending again", async () => {
  mocks.claim.mockRejectedValue({ code: "P2002" });
  await notifyCategory("cat", "match", "called"); expect(mocks.send).not.toHaveBeenCalled();
});
it("does not deliver after /stop while queued", async () => {
  mocks.count.mockResolvedValue(0);
  await notifyCategory("cat", "match", "called"); expect(mocks.sent).not.toHaveBeenCalled();
});
it("does not send old call notices for a match already completed", async () => {
  mocks.match.mockResolvedValue({ ...match, status: "COMPLETED" });
  await notifyCategory("cat", "match", "called"); expect(mocks.send).not.toHaveBeenCalled();
});
it("continues to another subscriber after delivery failure", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.send.mockRejectedValueOnce(new Error("network"));
  await notifyCategory("cat", "match", "called"); expect(mocks.send).toHaveBeenCalledTimes(2); expect(mocks.sent).toHaveBeenCalledTimes(1);
});
it("does not read the database when disabled", async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", ""); await notifyCategory("cat", "match", "called"); expect(mocks.category).not.toHaveBeenCalled();
});

it("resolves the called queue event and notifies its athletes", async () => {
  await notifyQueueEvent({ type: "called", eventId: "event", matNumber: 1, matchId: "match" });
  expect(mocks.sent).toHaveBeenCalledTimes(2);
});
it("rejects a stale queue event after reassignment", async () => {
  await notifyQueueEvent({ type: "called", eventId: "other", matNumber: 1, matchId: "match" });
  expect(mocks.send).not.toHaveBeenCalled();
});
it("checks the queue's persisted second position again at delivery", async () => {
  const second = { ...match, status: "PENDING" };
  mocks.matches.mockResolvedValue([second]); mocks.match.mockResolvedValue(second);
  mocks.mat.mockResolvedValueOnce({ queueSecondMatchId: "match" }).mockResolvedValue({ queueSecondMatchId: "another" });
  await notifyQueueEvent({ type: "second", eventId: "event", matNumber: 1, matchId: "match" });
  expect(mocks.sent).toHaveBeenCalledTimes(1);
});
it("keeps result and final-place notifications on result processing", async () => {
  const done = { ...match, status: "COMPLETED", winnerAthleteId: "a", loserAthleteId: "b" };
  mocks.matches.mockResolvedValue([done]); mocks.match.mockResolvedValue(done);
  mocks.category.mockResolvedValue({ id: "cat", eventId: "event", event: { name: "Event" }, bracketType: "SINGLE_ELIM", isAbsolute: false, matches: [done] });
  await notifyCategory("cat", "match", "result");
  expect(mocks.claim.mock.calls.map(([arg]) => arg.data.kind)).toEqual(["RESULT", "RESULT", "PLACE", "PLACE"]);
  expect(mocks.sent).toHaveBeenCalledTimes(4);
});
