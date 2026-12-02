import SubscribeLink from "@/components/telegram/SubscribeLink";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/session";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Мой кабинет",
  description: "Ближайшая схватка, ковёр и результаты участника.",
};

type Athlete = { id: string; fullName: string };

async function resolveAthletes(searchId?: string): Promise<{ list: Athlete[]; via: string }> {
  const user = await getCurrentUser();
  if (user) {
    // свой профиль + все, кого заявили с этого аккаунта (родитель с несколькими детьми)
    const linked = await prisma.athlete.findMany({
      where: { OR: [{ userId: user.id }, { entries: { some: { submittedByUserId: user.id } } }] },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    });
    if (linked.length) return { list: linked, via: "user" };
    // авторизован, но профиль не привязан — попробуем по совпадению ФИО
    const byName = await prisma.athlete.findMany({ where: { fullName: user.fullName }, select: { id: true, fullName: true } });
    if (byName.length) return { list: byName, via: "name" };
  }
  if (searchId) {
    const a = await prisma.athlete.findUnique({ where: { id: searchId }, select: { id: true, fullName: true } });
    if (a) return { list: [a], via: "query" };
  }
  return { list: [], via: "none" };
}

function matchLabel(round: number, isBronze: boolean) {
  if (isBronze) return "за 3-е место";
  return `круг ${round}`;
}

export default async function MePage({ searchParams }: { searchParams: Promise<{ athleteId?: string }> }) {
  const { athleteId } = await searchParams;
  const user = await getCurrentUser();
  const { list, via } = await resolveAthletes(athleteId);

  if (!list.length) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="text-2xl font-bold mb-3">Мой кабинет</h1>
        {!user ? (
          <p className="text-sm text-gray-600">
            Войдите как участник, чтобы видеть свою ближайшую схватку.{" "}
            <Link href="/login" className="text-blue-600">Вход →</Link>
          </p>
        ) : (
          <div className="text-sm text-gray-700">
            <p>Вы вошли, но ещё не подавали заявку на турнир.</p>
            <p className="mt-2">
              <Link href="/" className="text-blue-600 font-medium">Выбрать турнир и зарегистрироваться →</Link>
            </p>
          </div>
        )}
      </main>
    );
  }

  const athleteIds = list.map((a) => a.id);
  const nameById = new Map(list.map((a) => [a.id, a.fullName]));

  // Заявки участника: статус оплаты + инструкция «как оплатить».
  const entries = await prisma.eventEntry.findMany({
    where: { athleteId: { in: athleteIds } },
    include: { event: { select: { name: true, paymentInfo: true } } },
    orderBy: { createdAt: "desc" },
  });

  // все матчи атлета(ов)
  const matches = await prisma.match.findMany({
    where: { OR: [{ slotAAthleteId: { in: athleteIds } }, { slotBAthleteId: { in: athleteIds } }] },
    include: { category: { include: { event: true } } },
    orderBy: [{ matNumber: "asc" }, { orderOnMat: "asc" }, { roundNumber: "asc" }],
  });

  // имена оппонентов
  const oppIds = new Set<string>();
  for (const m of matches) {
    if (m.slotAAthleteId && !athleteIds.includes(m.slotAAthleteId)) oppIds.add(m.slotAAthleteId);
    if (m.slotBAthleteId && !athleteIds.includes(m.slotBAthleteId)) oppIds.add(m.slotBAthleteId);
  }
  const opps = await prisma.athlete.findMany({ where: { id: { in: [...oppIds] } }, select: { id: true, fullName: true } });
  for (const o of opps) nameById.set(o.id, o.fullName);

  // сколько PENDING-схваток впереди на том же ковре (для ETA)
  const matNumbers = [...new Set(matches.filter((m) => m.matNumber != null).map((m) => m.matNumber!))];
  const pendingByMat = new Map<number, { orderOnMat: number | null }[]>();
  for (const mn of matNumbers) {
    const rows = await prisma.match.findMany({
      where: { matNumber: mn, status: "PENDING" },
      select: { orderOnMat: true },
    });
    pendingByMat.set(mn, rows);
  }

  const upcoming = matches.filter((m) => !(m.status === "COMPLETED" || m.winnerAthleteId));
  const past = matches.filter((m) => m.status === "COMPLETED" || m.winnerAthleteId);

  const eta = (m: (typeof matches)[number]): number | null => {
    if (m.matNumber == null || m.orderOnMat == null) return null;
    const ahead = (pendingByMat.get(m.matNumber) ?? []).filter(
      (x) => x.orderOnMat != null && x.orderOnMat < m.orderOnMat!
    ).length;
    return ahead;
  };

  // при нескольких детях на аккаунте подписываем, чья схватка
  const meOf = (m: (typeof matches)[number]) => {
    if (list.length < 2) return null;
    const meId = m.slotAAthleteId && athleteIds.includes(m.slotAAthleteId) ? m.slotAAthleteId : m.slotBAthleteId;
    return meId ? (nameById.get(meId) ?? null) : null;
  };

  const oppOf = (m: (typeof matches)[number]) => {
    const meIsA = m.slotAAthleteId && athleteIds.includes(m.slotAAthleteId);
    const oppId = meIsA ? m.slotBAthleteId : m.slotAAthleteId;
    return oppId ? (nameById.get(oppId) ?? "?") : "— (ожидается)";
  };

  return (
    <main className="mx-auto max-w-lg px-4 py-6 sm:p-8">
      <h1 className="text-2xl font-bold mb-1">Мой кабинет</h1>
      <p className="text-sm text-gray-500 mb-6 break-words">{list.map((a) => a.fullName).join(", ")}</p>

      {list.map(a => <div key={a.id}><span className="text-sm">{a.fullName}</span><SubscribeLink athleteId={a.id} /></div>)}

      {via === "user" && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Анкеты</h2>
          <ul className="space-y-2 text-sm">
            {list.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span className="min-w-0 break-words">{a.fullName}</span>
                <Link href={`/participant/${a.id}/edit?next=/me`} className="shrink-0 text-blue-600">изменить</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {entries.length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Заявки и оплата</h2>
          <ul className="space-y-2">
            {entries.map((e) => (
              <li key={e.id} className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 break-words font-medium">
                    {list.length > 1 && <span className="block">{nameById.get(e.athleteId)}</span>}
                    <span className={list.length > 1 ? "font-normal text-gray-600" : undefined}>{e.event.name}</span>
                  </span>
                  <span
                    className={
                      "shrink-0 rounded px-2 py-0.5 text-xs font-semibold " +
                      (e.paid ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")
                    }
                  >
                    {e.paid ? "оплачено" : "ожидает оплаты"}
                  </span>
                </div>
                <div className="mt-1 text-gray-600">Взнос: {e.priceTotal} ₽</div>
                {!e.paid && e.event.paymentInfo && (
                  <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
                    <p className="font-semibold">Как оплатить</p>
                    <p className="mt-1 whitespace-pre-line">{e.event.paymentInfo}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold mb-2">Ближайшие схватки</h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-gray-500">Пока нет назначенных схваток.</p>
        ) : (
          <ul className="space-y-4">
            {upcoming.map((m) => {
              const ahead = eta(m);
              return (
                <li key={m.id} className="rounded-lg border p-4">
                  <div className="flex items-start gap-4">
                    {m.matNumber != null && (
                      <div className="flex shrink-0 flex-col items-center justify-center rounded-lg bg-gray-100 px-3 py-2 text-center">
                        <span className="text-3xl font-extrabold leading-none tabular-nums">{m.matNumber}</span>
                        <span className="text-[10px] uppercase tracking-wide text-gray-500">ковёр</span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      {meOf(m) && <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 break-words">{meOf(m)}</div>}
                      <div className="text-lg font-semibold break-words">{oppOf(m)}</div>
                      <div className="text-sm text-gray-600 break-words">
                        {m.category.event.name} · {matchLabel(m.roundNumber, m.isBronzeMatch)}
                      </div>
                      {ahead != null && (
                        <div className="mt-1 text-sm font-medium text-amber-700">
                          {ahead === 0 ? "вы следующий на ковре" : `примерно через ${ahead} ${schvatok(ahead)} на ковре`}
                        </div>
                      )}
                    </div>
                  </div>
                  <Link href={`/category/${m.categoryId}`} className="mt-3 block rounded-md border py-2 text-center text-sm text-blue-600">
                    открыть сетку →
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold mb-2">Результаты</h2>
        {past.length === 0 ? (
          <p className="text-sm text-gray-500">Пока нет завершённых схваток.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {past.map((m) => {
              const won = m.winnerAthleteId && athleteIds.includes(m.winnerAthleteId);
              return (
                <li key={m.id} className="flex flex-col gap-1 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 break-words">
                    {meOf(m) && <span className="font-medium">{meOf(m)} — </span>}
                    {oppOf(m)} <span className="text-gray-400">· {m.category.event.name}</span>
                  </span>
                  <span className={"shrink-0 font-semibold " + (won ? "text-green-700" : "text-red-600")}>
                    {won ? "победа" : "поражение"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

function schvatok(n: number): string {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "схватку";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "схватки";
  return "схваток";
}
