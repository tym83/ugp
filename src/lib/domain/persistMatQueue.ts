import type { Prisma } from "@prisma/client";
import { scheduleMatQueue, type MatQueueEvent } from "./matQueue";

type Tx = Prisma.TransactionClient;

/** Event-row write lock serializes queue mutations and scheduling after results. */
export async function lockMatQueue(tx: Tx, eventId: string) {
  return tx.event.update({ where: { id: eventId }, data: { queueRevision: { increment: 1 } } });
}

export async function recomputeMatQueue(tx: Tx, eventId: string, options: { enable?: boolean } = {}): Promise<MatQueueEvent[]> {
  const event = await lockMatQueue(tx, eventId);
  if (event.queueRevision == null && !options.enable) return [];
  if (event.queueRevision == null) await tx.event.update({ where: { id: eventId }, data: { queueRevision: 1 } });
  const categories = await tx.category.findMany({
    where: { eventId, mergedIntoId: null, matches: { some: {} } },
    include: { matches: true }, orderBy: { id: "asc" },
  });
  const plan = scheduleMatQueue(categories, event.matsCount, { restBouts: event.queueRestBouts ?? 3, groupMedals: event.queueGroupMedals ?? true });
  const mats = await tx.mat.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const matIds = new Map<number, string>();
  for (let number = 1; number <= event.matsCount; number++) {
    const mat = mats.find(m => m.number === number) ?? await tx.mat.create({ data: { eventId, number } });
    matIds.set(number, mat.id);
  }
  const events: MatQueueEvent[] = [];
  for (const c of categories) {
    const matNumber = plan.assignments[c.id];
    await tx.category.update({ where: { id: c.id }, data: { matNumber, matPinned: c.matPinned ?? (c.matNumber != null) } });
    await tx.match.updateMany({ where: { categoryId: c.id }, data: { matNumber, matId: matIds.get(matNumber) } });
  }
  // scheduledAt is an estimate, never a replacement for the call-time dependency/rest guard.
  const now = Date.now();
  for (let mat = 1; mat <= event.matsCount; mat++) {
    const rows = plan.rows.filter(r => r.matNumber === mat);
    let time = now;
    for (const row of rows) {
      const category = categories.find(c => c.matches.some(m => m.id === row.id))!;
      time += row.restSlotsBefore * category.boutSeconds * 1000;
      await tx.match.update({ where: { id: row.id }, data: { orderOnMat: row.orderOnMat, scheduledAt: new Date(time) } });
      time += category.boutSeconds * 1000;
    }
    const second = rows[1]?.id ?? null;
    if (second && mats.find(m => m.number === mat)?.queueSecondMatchId !== second) events.push({ type: "second", eventId, matNumber: mat, matchId: second });
    await tx.mat.update({ where: { id: matIds.get(mat)! }, data: { queueSecondMatchId: second } });
  }
  return events;
}

export async function lockCategoryQueue(tx: Tx, categoryId: string): Promise<void> {
  const category = await tx.category.findUniqueOrThrow({ where: { id: categoryId }, select: { eventId: true } });
  await lockMatQueue(tx, category.eventId);
}

export async function recomputeCategoryQueue(tx: Tx, categoryId: string): Promise<MatQueueEvent[]> {
  const category = await tx.category.findUniqueOrThrow({ where: { id: categoryId }, select: { eventId: true } });
  return recomputeMatQueue(tx, category.eventId);
}
