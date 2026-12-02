import { prisma } from "../prisma";
import { appendAudit } from "../domain/audit";
import { scheduleNotifications } from "./schedule";
import { texts } from "./texts";

type Member = { role: string; scope: string; eventId: string | null; matNumber: number | null };
export function canCall(memberships: Member[], eventId: string, mat: number): boolean {
  return memberships.some(m =>
    (m.role === "ADMIN" && m.scope === "PLATFORM") ||
    ((m.scope === "PLATFORM" || m.eventId === eventId) &&
      (m.role === "ORGANIZER" || (["REFEREE", "MAT_COORDINATOR"].includes(m.role) && m.matNumber === mat))));
}
export async function callMatch(matchId: string, user: { id: string; memberships: Member[] }) {
  const categoryId = await prisma.$transaction(async tx => {
    const match = await tx.match.findUnique({ where: { id: matchId }, include: { category: true } });
    if (!match || !match.matNumber || !match.slotAAthleteId || !match.slotBAthleteId || match.winnerAthleteId || !["PENDING", "RUNNING"].includes(match.status)) throw new Error(texts.unavailable);
    if (!canCall(user.memberships, match.category.eventId, match.matNumber)) throw new Error(texts.forbidden);
    if (match.status === "RUNNING") return match.categoryId;
    const active = await tx.match.count({ where: { category: { eventId: match.category.eventId }, matNumber: match.matNumber, status: "RUNNING" } });
    if (active) throw new Error(texts.unavailable);
    await tx.match.update({ where: { id: match.id, version: match.version }, data: { status: "RUNNING", startedAt: new Date(), version: { increment: 1 } } });
    await appendAudit(tx, { actorId: user.id, action: "MATCH_CALL", entity: "Match", entityId: match.id, after: { matNumber: match.matNumber } });
    return match.categoryId;
  }, { isolationLevel: "Serializable" });
  scheduleNotifications(categoryId, matchId, "call");
}
