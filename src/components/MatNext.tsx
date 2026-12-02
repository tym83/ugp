import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/session";
import { queueTexts as t } from "@/lib/matQueue/texts";

export default async function MatNext({ eventId, matNumber }: { eventId: string; matNumber: number }) {
  const user = await getCurrentUser();
  const allowed = user?.memberships.some(m => m.role === "ADMIN" || ((m.scope === "PLATFORM" || m.eventId === eventId) &&
    (m.role === "ORGANIZER" || (["REFEREE", "MAT_COORDINATOR"].includes(m.role) && (m.matNumber == null || m.matNumber === matNumber)))));
  if (!allowed) return null;
  const matches = await prisma.match.findMany({ where: { category: { eventId }, matNumber, orderOnMat: { not: null }, status: { not: "COMPLETED" } }, orderBy: [{ orderOnMat: "asc" }, { id: "asc" }], take: 2 });
  if (!matches.length) return null;
  const athletes = await prisma.athlete.findMany({ where: { id: { in: matches.flatMap(m => [m.slotAAthleteId, m.slotBAthleteId].filter((id): id is string => !!id)) } }, select: { id: true, fullName: true } });
  const names = new Map(athletes.map(a => [a.id, a.fullName]));
  const shown = matches[0].status === "RUNNING" ? matches : matches.slice(0, 1);
  return <section className="my-4 space-y-2 rounded border p-3">
    <h2 className="font-semibold">{t.mat} {matNumber}</h2>
    {shown.map(m => <p key={m.id}>{m.status === "RUNNING" ? t.now : t.next}: <Link className="underline" href={`/judge/${m.categoryId}`}>{names.get(m.slotAAthleteId ?? "") ?? t.unknown} — {names.get(m.slotBAthleteId ?? "") ?? t.unknown}</Link></p>)}
  </section>;
}
