import { prisma } from "../prisma";
import { categoryLabel } from "../domain/snapshot";
import { isMinor, maskName } from "../privacy";
import { sendMessage, TelegramError } from "./api";
import { deliverOnce, type DeliveryStore } from "./delivery";
import { formatMessage } from "./format";
import { finalPlaces, selectNotices, type Bout } from "./selection";
import type { MatQueueEvent } from "../domain/matQueue";
import { texts } from "./texts";

const store: DeliveryStore = {
  async claim(key) {
    try { await prisma.notificationLog.create({ data: key }); return true; }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") return false;
      throw error;
    }
  },
  async sent(key) {
    await prisma.notificationLog.update({ where: { matchId_chatId_kind: key }, data: { sentAt: new Date() } });
  },
};

export async function notifyQueueEvent(event: MatQueueEvent) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const match = await prisma.match.findUnique({ where: { id: event.matchId }, include: { category: true } });
  if (!match || match.category.eventId !== event.eventId || match.matNumber !== event.matNumber) return;
  await notifyCategory(match.categoryId, match.id, event.type);
}

export async function notifyCategory(categoryId: string, matchId?: string, event: "called" | "second" | "result" | "places" = "places") {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const category = await prisma.category.findUnique({ where: { id: categoryId }, include: { event: true } });
  if (!category) return;
  const matches = await prisma.match.findMany({
    where: { category: { eventId: category.eventId, mergedIntoId: null } }, include: { category: true, result: true },
  });
  const own = matches.filter(m => m.categoryId === categoryId);
  const anchor = matchId ? own.find(m => m.id === matchId) : undefined;
  const notices: { matchId: string; kind: "READY" | "CALLED" | "RESULT" | "PLACE"; athleteIds: string[] }[] = anchor && event !== "places" ? selectNotices(anchor, event) : [];
  const places = finalPlaces(category, own.map(m => ({ ...m, winType: m.result?.winType })));
  if (places && (event === "result" || event === "places")) {
    const ids = [...new Set(own.flatMap(m => [m.slotAAthleteId, m.slotBAthleteId]).filter((id): id is string => !!id))];
    const finalKey = [...own].sort((a, b) => a.id.localeCompare(b.id)).at(-1)!.id;
    notices.push({ matchId: finalKey, kind: "PLACE", athleteIds: ids });
  }
  if (!notices.length) return;
  const athletes = await prisma.athlete.findMany({
    where: { id: { in: [...new Set(matches.flatMap(m => [m.slotAAthleteId, m.slotBAthleteId]).filter((id): id is string => !!id))] } }, include: { club: true },
  });
  const byId = new Map(athletes.map(a => [a.id, a]));
  // Links are public: preserve the same masking as the public bracket.
  const name = (id: string | null) => { const a = id ? byId.get(id) : undefined; return a ? maskName(a.fullName, isMinor(a.birthDate)) : texts.unknown; };
  const opponent = (m: Bout, id: string) => m.slotAAthleteId === id ? m.slotBAthleteId : m.slotAAthleteId;
  for (const notice of notices) {
    const match = matches.find(m => m.id === notice.matchId)!;
    const subscriptions = await prisma.telegramSubscription.findMany({ where: { athleteId: { in: notice.athleteIds } } });
    const chats = new Map<string, string[]>();
    for (const sub of subscriptions) chats.set(sub.chatId, [...(chats.get(sub.chatId) ?? []), sub.athleteId]);
    for (const [chatId, ids] of chats) {
      try {
        // Recheck immediately before sending, including after waiting for earlier chats.
        const live = await prisma.match.findUnique({ where: { id: match.id } });
        if (!live || (notice.kind === "CALLED" && live.status !== "RUNNING") || (notice.kind === "READY" && live.status !== "PENDING")) continue;
        const text = ids.map(id => {
          const contextMatch = notice.kind === "PLACE" ? own.filter(m => m.slotAAthleteId === id || m.slotBAthleteId === id).sort((a, b) => b.roundNumber - a.roundNumber || b.positionInRound - a.positionInRound)[0] ?? match : match;
          const opp = opponent(contextMatch, id);
          const next = matches.filter(m => m.categoryId === match.categoryId && m.status !== "COMPLETED" && (m.slotAAthleteId === id || m.slotBAthleteId === id))
            .sort((a, b) => a.roundNumber - b.roundNumber || a.positionInRound - b.positionInRound)[0];
          return formatMessage({ kind: notice.kind, athlete: name(id), category: `${category.event.name} · ${categoryLabel(match.category)}`,
            mat: contextMatch.matNumber, opponent: name(opp), club: (opp && byId.get(opp)?.club?.name) || texts.noClub,
            won: match.winnerAthleteId === id, place: places?.get(id),
            next: next ? { mat: next.matNumber, opponent: name(opponent(next, id)) } : undefined,
          });
        }).join("\n\n");
        await deliverOnce(store, { matchId: match.id, chatId, kind: notice.kind }, async () => {
          const stillRelevant = async () => {
            const active = await prisma.telegramSubscription.count({ where: { chatId, athleteId: { in: ids } } });
            if (!active) return false;
            const current = await prisma.match.findUnique({ where: { id: match.id } });
            if (!current || current.slotAAthleteId !== match.slotAAthleteId || current.slotBAthleteId !== match.slotBAthleteId) return false;
            if (notice.kind === "RESULT") return current.status === "COMPLETED" && current.winnerAthleteId === match.winnerAthleteId;
            if (notice.kind === "CALLED") return current.status === "RUNNING" && current.matNumber === match.matNumber;
            if (notice.kind === "READY") {
              if (current.status !== "PENDING" || current.matNumber !== match.matNumber) return false;
              const mat = await prisma.mat.findFirst({ where: { eventId: category.eventId, number: match.matNumber! } });
              return mat?.queueSecondMatchId === match.id;
            }
            if (notice.kind === "PLACE") {
              const freshCategory = await prisma.category.findUnique({ where: { id: categoryId }, include: { matches: { include: { result: true } } } });
              if (!freshCategory) return false;
              const currentPlaces = finalPlaces(freshCategory, freshCategory.matches.map(m => ({ ...m, winType: m.result?.winType })));
              return !!currentPlaces && ids.every(id => currentPlaces.get(id) === places?.get(id));
            }
            return true;
          };
          for (let i = 0; i < text.length; i += 4000) {
            if (!await sendMessage(chatId, text.slice(i, i + 4000), stillRelevant)) return false;
          }
          return true;
        });
      } catch (error) {
        if (error instanceof TelegramError && error.code === 403) await prisma.telegramSubscription.deleteMany({ where: { chatId } });
        console.error("Telegram delivery failed", { matchId: match.id, kind: notice.kind });
      }
    }
  }
}
