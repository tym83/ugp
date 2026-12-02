import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => session.token ? { value: session.token } : undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { queueAction } from "@/app/organizer/[eventId]/queue/actions";
import { swapSeeds } from "@/app/organizer-actions";
import { prisma } from "@/lib/prisma";
import { buildBracketForCategory } from "@/lib/domain/persistBracket";
import { submitResult, undoResult } from "@/lib/domain/results";
import { changeMatQueue } from "@/lib/matQueue/service";
import { buildEventSnapshot } from "@/lib/domain/snapshot";
import { onMatQueueEvent } from "@/lib/domain/matQueue";
import { queueTexts as t } from "@/lib/matQueue/texts";
import { makeToken, makeAthlete, makeCategory, makeEvent, makeUser, registerAthlete, uniq } from "./_harness";

async function fixture(count = 2) {
  const event = await makeEvent({ matsCount: 2 });
  const user = await makeUser(["ORGANIZER"], { eventId: event.id });
  const cats = [];
  for (let c = 0; c < count; c++) {
    const cat = await makeCategory(event.id);
    for (let i = 0; i < 4; i++) {
      const athlete = await makeAthlete();
      await registerAthlete(event.id, cat.id, athlete.id, { status: "ADMITTED", seed: i === 0 ? 1 : null });
    }
    await buildBracketForCategory(cat.id);
    cats.push(cat);
  }
  return { event, user, cats };
}
async function revision(eventId: string) { return (await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).queueRevision; }
async function queued(eventId: string, mat = 1) {
  return prisma.match.findMany({ where: { category: { eventId }, matNumber: mat, status: { not: "COMPLETED" } }, orderBy: [{ orderOnMat: "asc" }, { id: "asc" }] });
}

describe("persistent mat queue", () => {
  it("balances, records mat relations, exports offline order and emits second only on transitions", async () => {
    const { event, user, cats } = await fixture();
    const listener = vi.fn(); const unsubscribe = onMatQueueEvent(listener);
    try {
      await changeMatQueue(event.id, null, { type: "recompute", restBouts: 0, groupMedals: true }, user.id);
      const categories = await prisma.category.findMany({ where: { eventId: event.id } });
      expect(new Set(categories.map(c => c.matNumber)).size).toBe(2);
      expect(categories.every(c => c.matPinned === false)).toBe(true);
      const matches = await queued(event.id);
      expect(matches.every(m => m.matId && m.orderOnMat != null && m.scheduledAt)).toBe(true);
      expect(listener.mock.calls.filter(([e]) => e.type === "second")).toHaveLength(2);
      await changeMatQueue(event.id, await revision(event.id), { type: "recompute", restBouts: 0, groupMedals: true }, user.id);
      expect(listener.mock.calls.filter(([e]) => e.type === "second")).toHaveLength(2);
      const snapshot = await buildEventSnapshot(event.id);
      expect(snapshot.categories.flatMap(c => c.matches).every(m => m.orderOnMat != null && m.scheduledAt)).toBe(true);
      await changeMatQueue(event.id, await revision(event.id), { type: "category", categoryId: cats[0].id, matNumber: 2 }, user.id);
      expect((await prisma.category.findUniqueOrThrow({ where: { id: cats[0].id } })).matPinned).toBe(true);
    } finally { unsubscribe(); }
  });

  it("calls only the head, rejects duplicate/stale calls and recomputes atomically after a result", async () => {
    const { event, user } = await fixture(1);
    await changeMatQueue(event.id, null, { type: "recompute", restBouts: 0, groupMedals: true }, user.id);
    const matches = await queued(event.id);
    const rev = await revision(event.id);
    await expect(changeMatQueue(event.id, rev, { type: "call", matchId: matches[1].id }, user.id)).rejects.toThrow(t.notReady);
    const listener = vi.fn(); const unsubscribe = onMatQueueEvent(listener);
    try {
      await changeMatQueue(event.id, rev, { type: "call", matchId: matches[0].id }, user.id);
      expect(listener.mock.calls.filter(([e]) => e.type === "called")).toHaveLength(1);
      await expect(changeMatQueue(event.id, rev, { type: "call", matchId: matches[0].id }, user.id)).rejects.toThrow(t.stale);
      await expect(changeMatQueue(event.id, await revision(event.id), { type: "call", matchId: matches[1].id }, user.id)).rejects.toThrow(t.busy);
      const cmid = uniq("result");
      await submitResult({ matchId: matches[0].id, winnerAthleteId: matches[0].slotAAthleteId!, winType: "SUBMISSION", clientMutationId: cmid, refereeUserId: user.id });
      expect((await queued(event.id))[0].id).toBe(matches[1].id);
      expect(listener.mock.calls.some(([e]) => e.type === "second")).toBe(true);
      const calls = listener.mock.calls.length;
      await submitResult({ matchId: matches[0].id, winnerAthleteId: matches[0].slotAAthleteId!, winType: "SUBMISSION", clientMutationId: cmid, refereeUserId: user.id });
      expect(listener).toHaveBeenCalledTimes(calls);
      await undoResult({ matchId: matches[0].id, actorUserId: user.id });
      expect((await queued(event.id)).some(m => m.id === matches[0].id)).toBe(true);
    } finally { unsubscribe(); }
  });

  it("retains valid manual ordering and rolls back an impossible dependency reorder", async () => {
    const { event, user } = await fixture(1);
    await changeMatQueue(event.id, null, { type: "recompute", restBouts: 0, groupMedals: true }, user.id);
    const before = await queued(event.id);
    await changeMatQueue(event.id, await revision(event.id), { type: "move", matchId: before[1].id, direction: -1 }, user.id);
    expect((await queued(event.id))[0].id).toBe(before[1].id);
    await changeMatQueue(event.id, await revision(event.id), { type: "recompute", restBouts: 0, groupMedals: true }, user.id);
    const stable = await queued(event.id);
    expect(stable[0].id).toBe(before[1].id);
    const rev = await revision(event.id);
    await expect(changeMatQueue(event.id, rev, { type: "move", matchId: stable[2].id, direction: -1 }, user.id)).rejects.toThrow(t.forbiddenMove);
    expect(await revision(event.id)).toBe(rev);
    expect((await queued(event.id)).map(m => m.id)).toEqual(stable.map(m => m.id));
  });

  it("rejects early rest calls and moving a started category", async () => {
    const { event, user, cats } = await fixture(1);
    await changeMatQueue(event.id, null, { type: "recompute", restBouts: 3, groupMedals: true }, user.id);
    const initial = await queued(event.id);
    for (const m of initial.filter(m => m.roundNumber === 1)) await submitResult({ matchId: m.id, winnerAthleteId: m.slotAAthleteId!, winType: "SUBMISSION", clientMutationId: uniq("result") });
    const next = (await queued(event.id))[0];
    await expect(changeMatQueue(event.id, await revision(event.id), { type: "call", matchId: next.id }, user.id)).rejects.toThrow(t.notReady);
    await expect(changeMatQueue(event.id, await revision(event.id), { type: "category", categoryId: cats[0].id, matNumber: 2 }, user.id)).rejects.toThrow(t.activeCategory);
  });

  it("authorizes queue mutations for the correct event and validates untrusted commands", async () => {
    const { event, user } = await fixture(1);
    const outsider = await makeUser(["ORGANIZER"], { eventId: (await makeEvent()).id });
    const command = { type: "recompute", restBouts: 3, groupMedals: true };
    session.token = makeToken(outsider.id);
    expect(await queueAction(event.id, null, command)).toHaveProperty("error");
    expect(await revision(event.id)).toBe(null);
    session.token = makeToken(user.id);
    expect(await queueAction(event.id, null, { ...command, restBouts: -1 })).toHaveProperty("error");
    expect(await queueAction(event.id, null, command)).toEqual({});
    session.token = null;
  });

  it("manual seed swaps retain the visible draw for every other athlete", async () => {
    const { user, cats } = await fixture(1);
    session.token = makeToken(user.id);
    const firstRound = () => prisma.match.findMany({ where: { categoryId: cats[0].id, roundNumber: 1 }, orderBy: { positionInRound: "asc" } });
    const before = (await firstRound()).flatMap(m => [m.slotAAthleteId!, m.slotBAthleteId!]);
    await swapSeeds(cats[0].id, before[0], before[2]);
    const after = (await firstRound()).flatMap(m => [m.slotAAthleteId!, m.slotBAthleteId!]);
    expect(after).toEqual([before[2], before[1], before[0], before[3]]);
    session.token = null;
  });

  it("preserves actual seeds when persisting a bracket", async () => {
    const { cats } = await fixture(1);
    const regs = await prisma.registration.findMany({ where: { categoryId: cats[0].id } });
    expect(regs.filter(r => r.seed === null)).toHaveLength(3);
    const first = await prisma.match.findFirstOrThrow({ where: { categoryId: cats[0].id, roundNumber: 1, positionInRound: 0 } });
    expect(first.slotAAthleteId).toBe(regs.find(r => r.seed === 1)!.athleteId);
  });
});
