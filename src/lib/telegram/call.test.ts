import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ match: vi.fn(), count: vi.fn(), update: vi.fn(), audit: vi.fn(), schedule: vi.fn() }));
vi.mock("../prisma", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({ match: { findUnique: mocks.match, count: mocks.count, update: mocks.update } }) } }));
vi.mock("../domain/audit", () => ({ appendAudit: mocks.audit }));
vi.mock("./schedule", () => ({ scheduleNotifications: mocks.schedule }));
import { callMatch, canCall } from "./call";
const member = { role: "REFEREE", scope: "EVENT", eventId: "event", matNumber: 1 };
const user = { id: "judge", memberships: [member] };
beforeEach(() => {
  vi.clearAllMocks(); mocks.count.mockResolvedValue(0);
  mocks.match.mockResolvedValue({ id: "match", categoryId: "cat", category: { eventId: "event" }, matNumber: 1, slotAAthleteId: "a", slotBAthleteId: "b", status: "PENDING", version: 2 });
});
it("restricts calls to the assigned event and mat", () => {
  expect(canCall([member], "event", 1)).toBe(true);
  expect(canCall([member], "other", 1)).toBe(false);
  expect(canCall([member], "event", 2)).toBe(false);
  expect(canCall([{ ...member, role: "COACH" }], "event", 1)).toBe(false);
  expect(canCall([{ ...member, role: "ORGANIZER" }], "other", 1)).toBe(false);
  expect(canCall([{ ...member, role: "ADMIN", scope: "PLATFORM" }], "other", 2)).toBe(true);
});
it("records a call with optimistic locking and schedules only after commit", async () => {
  await callMatch("match", user);
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: "match", version: 2 }, data: { status: "RUNNING", startedAt: expect.any(Date), version: { increment: 1 } } });
  expect(mocks.audit).toHaveBeenCalledOnce(); expect(mocks.schedule).toHaveBeenCalledWith("cat", "match", "call");
});
it("does not call two bouts on the same mat", async () => {
  mocks.count.mockResolvedValue(1);
  await expect(callMatch("match", user)).rejects.toThrow();
  expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.schedule).not.toHaveBeenCalled();
});
it.each([null, { status: "COMPLETED" }, { matNumber: null }, { slotBAthleteId: null }])("rejects unavailable bouts %s", async patch => {
  const base = await mocks.match(); mocks.match.mockResolvedValue(patch ? { ...base, ...patch } : null);
  await expect(callMatch("match", user)).rejects.toThrow(); expect(mocks.schedule).not.toHaveBeenCalled();
});
it("does not mutate or audit an already called bout", async () => {
  const base = await mocks.match(); mocks.match.mockResolvedValue({ ...base, status: "RUNNING" });
  await callMatch("match", user); expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
});
