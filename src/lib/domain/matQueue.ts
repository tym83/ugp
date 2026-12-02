/** Pure scheduling and process-local notification hooks. See docs/mat-queue.md. */
export type QueueMatch = {
  id: string;
  categoryId: string;
  roundNumber: number;
  positionInRound: number;
  status: string;
  slotAAthleteId: string | null;
  slotBAthleteId: string | null;
  slotAFromMatchId: string | null;
  slotBFromMatchId: string | null;
  isBronzeMatch?: boolean;
  isRoundRobin?: boolean;
  orderOnMat?: number | null;
  queuePriority?: number | null;
  endedAt?: Date | null;
};
export type QueueCategory = {
  id: string;
  matNumber: number | null;
  matPinned?: boolean | null;
  birthYearTo: number;
  matches: QueueMatch[];
};
export type QueueRow = { id: string; matNumber: number; orderOnMat: number; restSlotsBefore: number };
export type QueuePlan = { assignments: Record<string, number>; rows: QueueRow[] };

export function scheduleMatQueue(categories: QueueCategory[], matsCount: number, options: { restBouts?: number; groupMedals?: boolean } = {}): QueuePlan {
  const rest = options.restBouts ?? 3;
  if (!Number.isInteger(matsCount) || matsCount < 1 || !Number.isInteger(rest) || rest < 0) throw new Error("Invalid queue configuration");
  const assignments: Record<string, number> = {};
  const loads = Array<number>(matsCount).fill(0);
  const bouts = (c: QueueCategory) => c.matches.filter(m => m.slotAFromMatchId || m.slotBFromMatchId || (m.slotAAthleteId && m.slotBAthleteId));
  const locked = (c: QueueCategory) => c.matNumber != null && (c.matPinned !== false || c.matches.some(m => m.status === "RUNNING" || (m.status === "COMPLETED" && m.slotAAthleteId && m.slotBAthleteId)));
  for (const c of categories.filter(locked)) {
    if (c.matNumber! < 1 || c.matNumber! > matsCount) throw new Error("Invalid pinned mat");
    assignments[c.id] = c.matNumber!;
    loads[c.matNumber! - 1] += bouts(c).length;
  }
  for (const c of categories.filter(c => !locked(c)).sort((a, b) => bouts(b).length - bouts(a).length || b.birthYearTo - a.birthYearTo || a.id.localeCompare(b.id))) {
    const index = loads.indexOf(Math.min(...loads));
    assignments[c.id] = index + 1;
    loads[index] += bouts(c).length;
  }
  const rows: QueueRow[] = [];
  for (let mat = 1; mat <= matsCount; mat++) {
    const cats = categories.filter(c => assignments[c.id] === mat);
    const all = cats.flatMap(c => c.matches);
    const byId = new Map(all.map(m => [m.id, m]));
    if (byId.size !== all.length) throw new Error("Duplicate match");
    const catById = new Map(cats.map(c => [c.id, c]));
    const possible = new Map<string, Set<string>>();
    const visiting = new Set<string>();
    function athletes(m: QueueMatch): Set<string> {
      if (possible.has(m.id)) return possible.get(m.id)!;
      if (visiting.has(m.id)) throw new Error("Cyclic feeders");
      visiting.add(m.id);
      const ids = new Set<string>();
      for (const [id, feeder] of [[m.slotAAthleteId, m.slotAFromMatchId], [m.slotBAthleteId, m.slotBFromMatchId]]) {
        if (id) ids.add(id);
        else if (feeder) {
          const source = byId.get(feeder);
          if (!source) throw new Error("Missing feeder");
          for (const id of athletes(source)) ids.add(id);
        }
      }
      visiting.delete(m.id); possible.set(m.id, ids); return ids;
    }
    for (const m of all) {
      for (const feeder of [m.slotAFromMatchId, m.slotBFromMatchId]) if (feeder && !byId.has(feeder)) throw new Error("Missing feeder");
      athletes(m);
    }
    const completed = all.filter(m => m.status === "COMPLETED");
    const done = new Set(completed.map(m => m.id));
    const history = completed.filter(m => m.slotAAthleteId && m.slotBAthleteId).sort((a, b) => (a.endedAt?.getTime() ?? 0) - (b.endedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
    const last = new Map<string, number>();
    history.forEach((m, i) => { for (const id of athletes(m)) last.set(id, i); });
    let cursor = history.length;
    const pending = all.filter(m => m.status !== "COMPLETED");
    const running = pending.filter(m => m.status === "RUNNING");
    if (running.length > 1) throw new Error("Multiple running bouts on one mat");
    const readyAt = (m: QueueMatch) => Math.max(cursor, ...[...athletes(m)].map(id => (last.get(id) ?? -rest - 1) + rest + 1));
    const demand = new Map<string, number>();
    for (const m of pending) for (const id of athletes(m)) demand.set(id, (demand.get(id) ?? 0) + 1);
    const pressure = (m: QueueMatch) => Math.max(0, ...[...athletes(m)].map(id => demand.get(id) ?? 0));
    const medal = (m: QueueMatch) => !m.isRoundRobin && (m.isBronzeMatch || m.roundNumber === Math.max(...catById.get(m.categoryId)!.matches.map(x => x.roundNumber)));
    while (pending.length) {
      const ready = pending.filter(m => [m.slotAFromMatchId, m.slotBFromMatchId].every(id => !id || done.has(id)));
      if (!ready.length) throw new Error("Cyclic feeders");
      ready.sort((a, b) => Number(b.status === "RUNNING") - Number(a.status === "RUNNING") || readyAt(a) - readyAt(b)
        || (a.queuePriority ?? Number.MAX_SAFE_INTEGER) - (b.queuePriority ?? Number.MAX_SAFE_INTEGER)
        || (options.groupMedals ? Number(medal(a)) - Number(medal(b)) : 0)
        || a.roundNumber - b.roundNumber || pressure(b) - pressure(a) || a.positionInRound - b.positionInRound
        || catById.get(b.categoryId)!.birthYearTo - catById.get(a.categoryId)!.birthYearTo || a.id.localeCompare(b.id));
      const m = ready[0];
      const slot = m.status === "RUNNING" ? cursor : readyAt(m);
      rows.push({ id: m.id, matNumber: mat, orderOnMat: slot, restSlotsBefore: slot - cursor });
      for (const id of athletes(m)) last.set(id, slot);
      cursor = slot + 1; done.add(m.id); pending.splice(pending.indexOf(m), 1);
    }
  }
  return { assignments, rows };
}

/** Actual rest: completed intervening bouts, or an equivalent timed pause when the mat is idle. */
export function restRemainingMs(match: QueueMatch, history: QueueMatch[], restBouts: number, boutSeconds: number, now: Date): number {
  const played = history.filter(m => m.status === "COMPLETED" && m.slotAAthleteId && m.slotBAthleteId && m.endedAt)
    .sort((a, b) => a.endedAt!.getTime() - b.endedAt!.getTime() || a.id.localeCompare(b.id));
  let remaining = 0;
  for (const id of [match.slotAAthleteId, match.slotBAthleteId].filter(Boolean)) {
    const index = played.findLastIndex(m => m.slotAAthleteId === id || m.slotBAthleteId === id);
    if (index < 0 || played.length - index - 1 >= restBouts) continue;
    remaining = Math.max(remaining, played[index].endedAt!.getTime() + restBouts * boutSeconds * 1000 - now.getTime());
  }
  return remaining;
}

export type MatQueueEvent = { type: "second" | "called"; eventId: string; matNumber: number; matchId: string };
const listeners = new Set<(event: MatQueueEvent) => void | Promise<void>>();
export function onMatQueueEvent(listener: (event: MatQueueEvent) => void | Promise<void>): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** Invoke only after committing. A subscriber failure never rolls back a recorded result. */
export async function emitMatQueueEvents(events: MatQueueEvent[]): Promise<void> {
  await Promise.allSettled(events.flatMap(event => [...listeners].map(listener => Promise.resolve().then(() => listener(event)))));
}
