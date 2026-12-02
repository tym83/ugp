import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ chat: vi.fn(), upsertChat: vi.fn(), athletes: vi.fn(), list: vi.fn(), subscribe: vi.fn(), stop: vi.fn() }));
vi.mock("../prisma", () => ({ prisma: { $transaction: async (run: (tx: unknown) => unknown) => run({
  telegramChat: { findUnique: mocks.chat, upsert: mocks.upsertChat },
  telegramSubscription: { findMany: mocks.list, upsert: mocks.subscribe, deleteMany: mocks.stop },
  athlete: { findMany: mocks.athletes },
}) } }));
vi.mock("../domain/snapshot", () => ({ categoryLabel: () => "Category" }));
import { processCommand } from "./commands";
import { signToken } from "./token";
import { texts } from "./texts";
const update = (text: string) => ({ update_id: 2, message: { text, chat: { id: 123, type: "private" } } });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("TELEGRAM_BOT_TOKEN", "secret"); mocks.chat.mockResolvedValue(null); mocks.list.mockResolvedValue([{ athleteId: "athlete" }]);
  mocks.athletes.mockResolvedValue([{ id: "athlete", fullName: "First Last", birthDate: new Date("2016-01-01"), registrations: [{ category: { event: { name: "Event" } } }] }]);
});
afterEach(() => vi.unstubAllEnvs());
it("subscribes a private chat and confirms masked athlete name and category", async () => {
  const reply = await processCommand(update(`/start ${signToken({ kind: "a", id: "athlete" }, "secret")}`));
  expect(mocks.subscribe).toHaveBeenCalledWith(expect.objectContaining({ create: { athleteId: "athlete", chatId: "123" } }));
  expect(reply?.text).toContain("First L."); expect(reply?.text).toContain("Category"); expect(reply?.text).not.toContain("Last");
});
it("expands a coach link into all current athletes", async () => {
  await processCommand(update(`/start ${signToken({ kind: "c", id: "coach" }, "secret")}`));
  expect(mocks.athletes).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ coachUserId: "coach" }, { entries: { some: { coachUserId: "coach" } } }] } }));
});
it("lists only subscriptions for the requesting chat", async () => {
  expect((await processCommand(update("/list")))?.text).toContain(texts.subscriptions);
  expect(mocks.list).toHaveBeenCalledWith({ where: { chatId: "123" } }); expect(mocks.subscribe).not.toHaveBeenCalled();
});
it("stops all subscriptions and rejects older replayed updates", async () => {
  expect((await processCommand(update("/stop")))?.text).toBe(texts.stopped);
  expect(mocks.stop).toHaveBeenCalledWith({ where: { chatId: "123" } });
  mocks.chat.mockResolvedValue({ lastUpdateId: 3 });
  expect(await processCommand(update(`/start ${signToken({ kind: "a", id: "athlete" }, "secret")}`))).toBeNull();
  expect(mocks.subscribe).not.toHaveBeenCalled();
});
it("does not subscribe invalid tokens, group chats, or disabled bots", async () => {
  expect((await processCommand(update("/start forged")))?.text).toBe(texts.invalidToken);
  const group = update("/list"); group.message.chat.type = "group";
  expect(await processCommand(group)).toBeNull();
  vi.stubEnv("TELEGRAM_BOT_TOKEN", ""); expect(await processCommand(update("/list"))).toBeNull();
  expect(mocks.subscribe).not.toHaveBeenCalled();
});
