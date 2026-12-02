import { emitMatQueueEvents } from "./events";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appendAudit } from "@/lib/domain/audit";
import { restRemainingMs, type MatQueueEvent } from "@/lib/domain/matQueue";
import { lockMatQueue, recomputeMatQueue } from "@/lib/domain/persistMatQueue";
import { queueTexts as t } from "./texts";

export type QueueCommand =
  | { type: "recompute"; restBouts: number; groupMedals: boolean }
  | { type: "category"; categoryId: string; matNumber: number | null }
  | { type: "move"; matchId: string; direction: -1 | 1 }
  | { type: "call"; matchId: string };

/** Caller must authorize event-scoped organizer access. All writes are atomic and audited. */
export async function changeMatQueue(eventId: string, revision: number | null, command: QueueCommand, actorId: string) {
  const events = await prisma.$transaction(async tx => {
    const event = await lockMatQueue(tx, eventId);
    if ((event.queueRevision == null ? null : event.queueRevision - 1) !== revision) throw new Error(t.stale);
    const notifications: MatQueueEvent[] = [];
    if (command.type === "recompute") {
      if (!Number.isInteger(command.restBouts) || command.restBouts < 0 || command.restBouts > 20) throw new Error(t.invalid);
      await tx.event.update({ where: { id: eventId }, data: { queueRestBouts: command.restBouts, queueGroupMedals: command.groupMedals } });
    } else if (command.type === "category") {
      if (command.matNumber !== null && (!Number.isInteger(command.matNumber) || command.matNumber < 1 || command.matNumber > event.matsCount)) throw new Error(t.invalid);
      const category = await tx.category.findFirst({ where: { id: command.categoryId, eventId }, include: { matches: true } });
      if (!category) throw new Error(t.invalid);
      if (category.matches.some(m => m.status === "RUNNING" || (m.status === "COMPLETED" && m.slotAAthleteId && m.slotBAthleteId))) throw new Error(t.activeCategory);
      await tx.category.update({ where: { id: category.id }, data: { matNumber: command.matNumber, matPinned: command.matNumber != null } });
      await tx.match.updateMany({ where: { categoryId: category.id }, data: { queuePriority: null } });
    } else {
      if (event.queueRevision == null) throw new Error(t.disabled);
      const match = await tx.match.findFirst({ where: { id: command.matchId, category: { eventId } }, include: { category: true } });
      if (!match || match.status === "COMPLETED" || match.matNumber == null) throw new Error(t.invalid);
      const all = await tx.match.findMany({ where: { category: { eventId }, matNumber: match.matNumber }, orderBy: [{ orderOnMat: "asc" }, { id: "asc" }] });
      const pending = all.filter(m => m.status !== "COMPLETED");
      if (command.type === "move") {
        const index = pending.findIndex(m => m.id === match.id);
        const other = pending[index + command.direction];
        if (!other || match.status === "RUNNING" || other.status === "RUNNING" || ![-1, 1].includes(command.direction)) throw new Error(t.forbiddenMove);
        [pending[index], pending[index + command.direction]] = [pending[index + command.direction], pending[index]];
        for (const [priority, m] of pending.entries()) await tx.match.update({ where: { id: m.id }, data: { queuePriority: priority } });
        notifications.push(...await recomputeMatQueue(tx, eventId));
        const updated = await tx.match.findMany({ where: { category: { eventId }, matNumber: match.matNumber, status: { not: "COMPLETED" } }, orderBy: [{ orderOnMat: "asc" }, { id: "asc" }] });
        if (updated.map(m => m.id).join() !== pending.map(m => m.id).join()) throw new Error(t.forbiddenMove);
      } else {
        if (all.some(m => m.status === "RUNNING")) throw new Error(t.busy);
        const ready = pending[0]?.id === match.id && match.slotAAthleteId && match.slotBAthleteId
          && [match.slotAFromMatchId, match.slotBFromMatchId].every(id => !id || all.some(m => m.id === id && m.status === "COMPLETED"));
        if (!ready || restRemainingMs(match, all, event.queueRestBouts ?? 3, match.category.boutSeconds, new Date()) > 0) throw new Error(t.notReady);
        const busyAthlete = await tx.match.count({ where: { category: { eventId }, status: "RUNNING", OR: [
          { slotAAthleteId: { in: [match.slotAAthleteId!, match.slotBAthleteId!] } },
          { slotBAthleteId: { in: [match.slotAAthleteId!, match.slotBAthleteId!] } },
        ] } });
        if (busyAthlete) throw new Error(t.notReady);
        await tx.match.update({ where: { id: match.id, version: match.version }, data: { status: "RUNNING", startedAt: new Date(), version: { increment: 1 } } });
        notifications.push({ type: "called", eventId, matNumber: match.matNumber, matchId: match.id });
      }
    }
    if (command.type !== "move") notifications.push(...await recomputeMatQueue(tx, eventId, { enable: true }));
    await appendAudit(tx, { actorId, action: "MAT_QUEUE_CHANGE", entity: "Event", entityId: eventId, after: command });
    return notifications;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
  await emitMatQueueEvents(events);
}
