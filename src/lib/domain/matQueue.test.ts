import { describe, expect, it, vi } from "vitest";
import { generateSingleElim } from "./bracket";
import { emitMatQueueEvents, onMatQueueEvent, restRemainingMs, scheduleMatQueue, type QueueCategory, type QueueMatch } from "./matQueue";

const match = (id: string, categoryId = "c", extra: Partial<QueueMatch> = {}): QueueMatch => ({
  id, categoryId, roundNumber: 1, positionInRound: 0, status: "PENDING", slotAAthleteId: `${id}a`, slotBAthleteId: `${id}b`, slotAFromMatchId: null, slotBFromMatchId: null, ...extra,
});
const category = (id: string, count: number, extra: Partial<QueueCategory> = {}): QueueCategory => ({ id, matNumber: null, birthYearTo: 2010, matches: Array.from({ length: count }, (_, i) => match(`${id}${i}`, id, { positionInRound: i })), ...extra });

function elimination(id: string, n: number): QueueCategory {
  const bracket = generateSingleElim(Array.from({ length: n }, (_, i) => ({ id: `${id}a${i}` })), { rng: () => 0.5 });
  const key = (round: number, pos: number) => `${id}-${round}-${pos}`;
  return { id, matNumber: null, birthYearTo: 2015, matches: bracket.matches.map(m => match(key(m.round, m.pos), id, {
    roundNumber: m.round, positionInRound: m.pos, slotAAthleteId: m.aId ?? null, slotBAthleteId: m.bId ?? null,
    slotAFromMatchId: m.aFrom ? key(m.aFrom.round, m.aFrom.pos) : null,
    slotBFromMatchId: m.bFrom ? key(m.bFrom.round, m.bFrom.pos) : null, isBronzeMatch: m.isBronze,
  })) };
}

describe("mat scheduler", () => {
  it("balances whole categories deterministically with LPT and respects existing/manual pins", () => {
    const cats = [category("a", 10), category("b", 8), category("c", 6), category("d", 4), category("e", 2)];
    const plan = scheduleMatQueue(cats, 3);
    const loads = [1, 2, 3].map(mat => plan.rows.filter(r => r.matNumber === mat).length);
    expect(loads).toEqual([10, 10, 10]);
    expect(scheduleMatQueue([...cats].reverse(), 3)).toEqual(plan);
    cats[0].matNumber = 3;
    cats[1].matNumber = 3; cats[1].matPinned = true;
    const pinned = scheduleMatQueue(cats, 3);
    expect(pinned.assignments.a).toBe(3); expect(pinned.assignments.b).toBe(3);
    for (const c of cats) expect(new Set(pinned.rows.filter(r => c.matches.some(m => m.id === r.id)).map(r => r.matNumber)).size).toBe(1);
  });

  it("rebalances unpinned categories but keeps a started category on its mat", () => {
    const cats = [category("a", 8, { matNumber: 2, matPinned: false }), category("b", 8, { matNumber: 2, matPinned: false })];
    cats[0].matches[0].status = "RUNNING";
    const plan = scheduleMatQueue(cats, 2);
    expect(plan.assignments).toEqual({ a: 2, b: 1 });
    expect(plan.rows.find(r => r.matNumber === 2)?.id).toBe("a0");
  });

  it("respects all feeder paths and potential athlete rest across random bracket combinations", () => {
    for (let trial = 0; trial < 100; trial++) {
      const cats = Array.from({ length: 1 + trial % 7 }, (_, i) => elimination(`c${i}`, 2 ** (1 + (trial + i) % 4)));
      const rest = trial % 5;
      const plan = scheduleMatQueue(cats, 1 + trial % 3, { restBouts: rest });
      const matches = cats.flatMap(c => c.matches);
      expect(new Set(plan.rows.map(r => r.id)).size).toBe(matches.length);
      const rows = new Map(plan.rows.map(r => [r.id, r]));
      function participants(m: QueueMatch): string[] {
        return [...new Set([...[m.slotAAthleteId, m.slotBAthleteId].filter((id): id is string => !!id), ...[m.slotAFromMatchId, m.slotBFromMatchId].filter(Boolean).flatMap(id => participants(matches.find(m => m.id === id)!))])];
      }
      for (const m of matches) for (const feeder of [m.slotAFromMatchId, m.slotBFromMatchId].filter(Boolean)) expect(rows.get(feeder!)!.orderOnMat).toBeLessThan(rows.get(m.id)!.orderOnMat);
      for (let mat = 1; mat <= 1 + trial % 3; mat++) {
        const last = new Map<string, number>();
        for (const row of plan.rows.filter(r => r.matNumber === mat)) {
          for (const id of participants(matches.find(m => m.id === row.id)!)) {
            if (last.has(id)) expect(row.orderOnMat - last.get(id)! - 1).toBeGreaterThanOrEqual(rest);
            last.set(id, row.orderOnMat);
          }
        }
      }
      expect(scheduleMatQueue(cats, 1 + trial % 3, { restBouts: rest })).toEqual(plan);
    }
  });

  it("fills rest with other categories and exposes unavoidable idle slots", () => {
    const rr = category("rr", 2);
    rr.matches[1].slotAAthleteId = rr.matches[0].slotAAthleteId;
    const filler = category("filler", 3);
    const rows = scheduleMatQueue([rr, filler], 1).rows;
    expect(rows.every(r => r.restSlotsBefore === 0)).toBe(true);
    const solo = scheduleMatQueue([rr], 1).rows;
    expect(solo[1].orderOnMat - solo[0].orderOnMat).toBe(4);
    expect(solo[1].restSlotsBefore).toBe(3);
  });

  it("orders rounds across categories, younger first, and accepts valid priority changes", () => {
    const young = elimination("young", 4), old = elimination("old", 4);
    old.birthYearTo = 1990;
    const cats = [old, young];
    const rows = scheduleMatQueue(cats, 1, { restBouts: 0, groupMedals: true }).rows;
    expect(rows.slice(0, 4).map(r => r.id)).toEqual(["young-1-0", "old-1-0", "young-1-1", "old-1-1"]);
    old.matches[0].queuePriority = 0;
    expect(scheduleMatQueue(cats, 1, { restBouts: 0 }).rows[0].id).toBe("old-1-0");
  });

  it("includes actual completed-bout history but ignores BYEs for rest", () => {
    const cat = category("a", 3);
    cat.matches[0] = match("done", "a", { status: "COMPLETED", endedAt: new Date(0), slotAAthleteId: "athlete" });
    cat.matches[1] = match("bye", "a", { status: "COMPLETED", slotAAthleteId: "athlete", slotBAthleteId: null });
    cat.matches[2].slotAAthleteId = "athlete";
    const plan = scheduleMatQueue([cat], 1);
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0].orderOnMat).toBe(4);
  });

  it("rejects broken dependencies and multiple running bouts", () => {
    const cat = category("a", 2);
    cat.matches[0].slotAFromMatchId = "missing";
    expect(() => scheduleMatQueue([cat], 1)).toThrow("Missing feeder");
    cat.matches[0].slotAFromMatchId = cat.matches[1].id;
    cat.matches[1].slotAFromMatchId = cat.matches[0].id;
    expect(() => scheduleMatQueue([cat], 1)).toThrow("Cyclic feeders");
    cat.matches.forEach(m => { m.slotAFromMatchId = null; m.status = "RUNNING"; });
    expect(() => scheduleMatQueue([cat], 1)).toThrow("Multiple running");
    expect(() => scheduleMatQueue([], 0)).toThrow();
  });
});

describe("call-time rest and notifications", () => {
  it("requires three actual intervening bouts or equivalent elapsed time", () => {
    const now = new Date("2026-11-22T10:00:00Z");
    const bout = match("next", "c", { slotAAthleteId: "a" });
    const previous = match("previous", "c", { status: "COMPLETED", slotAAthleteId: "a", endedAt: new Date(now.getTime() - 60_000) });
    expect(restRemainingMs(bout, [previous], 3, 60, now)).toBe(120_000);
    expect(restRemainingMs(bout, [previous], 3, 60, new Date(now.getTime() + 120_000))).toBe(0);
    const history = [previous, ...Array.from({ length: 3 }, (_, i) => match(`f${i}`, "c", { status: "COMPLETED", endedAt: now }))];
    expect(restRemainingMs(bout, history, 3, 60, now)).toBe(0);
    expect(restRemainingMs(bout, [previous], 0, 60, now)).toBe(0);
  });

  it("delivers both event types, isolates failures and supports unsubscribe", async () => {
    const listener = vi.fn();
    const unsubscribe = onMatQueueEvent(listener);
    const failing = onMatQueueEvent(() => { throw new Error("subscriber failed"); });
    await emitMatQueueEvents([{ type: "second", eventId: "e", matNumber: 1, matchId: "b" }, { type: "called", eventId: "e", matNumber: 1, matchId: "a" }]);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe(); failing();
    await emitMatQueueEvents([{ type: "called", eventId: "e", matNumber: 1, matchId: "b" }]);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
