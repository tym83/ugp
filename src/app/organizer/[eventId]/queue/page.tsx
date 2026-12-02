import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireEventRole } from "@/lib/auth/session";
import { categoryLabel } from "@/lib/domain/snapshot";
import { restRemainingMs } from "@/lib/domain/matQueue";
import { queueTexts as t } from "@/lib/matQueue/texts";
import QueuePanel from "./QueuePanel";

export const dynamic = "force-dynamic";

export default async function QueuePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await prisma.event.findFirst({ where: { OR: [{ id: eventId }, { slug: eventId }] } });
  if (!event) notFound();
  await requireEventRole(event.id, "ORGANIZER");
  const categories = await prisma.category.findMany({ where: { eventId: event.id, mergedIntoId: null, matches: { some: {} } }, include: { matches: true, registrations: { include: { athlete: true } } }, orderBy: { order: "asc" } });
  const all = categories.flatMap(c => c.matches);
  const names = new Map(categories.flatMap(c => c.registrations.map(r => [r.athleteId, r.athlete.fullName] as const)));
  const pending = all.filter(m => m.status !== "COMPLETED").sort((a, b) => (a.orderOnMat ?? Infinity) - (b.orderOnMat ?? Infinity) || a.id.localeCompare(b.id));
  return <main className="mx-auto max-w-7xl space-y-5 p-6">
    <Link className="text-blue-700" href={`/organizer/${eventId}`}>{t.back}</Link>
    <h1 className="text-2xl font-bold">{t.title} · {event.name}</h1>
    <QueuePanel data={{
      eventId: event.id, revision: event.queueRevision, restBouts: event.queueRestBouts ?? 3, groupMedals: event.queueGroupMedals ?? true, matsCount: event.matsCount,
      categories: categories.map(c => ({ id: c.id, label: categoryLabel(c), mat: c.matNumber, pinned: c.matPinned ?? c.matNumber != null, started: c.matches.some(m => m.status === "RUNNING" || (m.status === "COMPLETED" && !!m.slotAAthleteId && !!m.slotBAthleteId)) })),
      bouts: pending.map(m => {
        const category = categories.find(c => c.id === m.categoryId)!;
        const history = all.filter(x => x.matNumber === m.matNumber);
        const rest = restRemainingMs(m, history, event.queueRestBouts ?? 3, category.boutSeconds, new Date());
        const ready = !!m.slotAAthleteId && !!m.slotBAthleteId && [m.slotAFromMatchId, m.slotBFromMatchId].every(id => !id || all.some(x => x.id === id && x.status === "COMPLETED"));
        return { id: m.id, categoryId: m.categoryId, mat: m.matNumber, order: m.orderOnMat, status: m.status, a: names.get(m.slotAAthleteId ?? "") ?? t.unknown, b: names.get(m.slotBAthleteId ?? "") ?? t.unknown, round: m.roundNumber, bronze: m.isBronzeMatch, restMinutes: Math.ceil(rest / 60000), callable: event.queueRevision != null && ready && rest === 0 && pending.find(x => x.matNumber === m.matNumber)?.id === m.id && !history.some(x => x.status === "RUNNING") };
      }),
    }} />
  </main>;
}
