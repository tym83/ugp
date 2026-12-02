import { prisma } from "../prisma";
import { categoryLabel } from "../domain/snapshot";
import { isMinor, maskName } from "../privacy";
import { verifyToken } from "./token";
import { texts } from "./texts";
import { z } from "zod";

export const updateSchema = z.object({
  update_id: z.number().int().nonnegative(),
  message: z.object({ chat: z.object({ id: z.number().int().safe(), type: z.string() }), text: z.string().max(4096).optional() }).optional(),
});
export async function processCommand(update: z.infer<typeof updateSchema>): Promise<{ chatId: string; text: string } | null> {
  if (!process.env.TELEGRAM_BOT_TOKEN || update.message?.chat.type !== "private" || !update.message.text) return null;
  const chatId = String(update.message.chat.id);
  const [command, token] = update.message.text.trim().split(/\s+/);
  const verb = command.split("@")[0];
  const target = verb === "/start" && token ? verifyToken(token, process.env.TELEGRAM_BOT_TOKEN) : null;
  return prisma.$transaction(async tx => {
    const previous = await tx.telegramChat.findUnique({ where: { chatId } });
    if (previous && previous.lastUpdateId >= update.update_id) return null;
    await tx.telegramChat.upsert({ where: { chatId }, create: { chatId, lastUpdateId: update.update_id }, update: { lastUpdateId: update.update_id } });
    if (verb === "/stop") {
      await tx.telegramSubscription.deleteMany({ where: { chatId } });
      return { chatId, text: texts.stopped };
    }
    if (verb === "/start" && token && !target) return { chatId, text: texts.invalidToken };
    if (verb !== "/list" && !target) return { chatId, text: texts.help };
    const subscriptions = verb === "/list" ? await tx.telegramSubscription.findMany({ where: { chatId } }) : [];
    const athletes = await tx.athlete.findMany({
      where: target ? target.kind === "a" ? { id: target.id } : {
        OR: [{ coachUserId: target.id }, { entries: { some: { coachUserId: target.id } } }],
      } : { id: { in: subscriptions.map(s => s.athleteId) } },
      include: { registrations: { where: { status: { in: ["ENTERED", "ADMITTED"] } }, include: { category: { include: { event: true } } } } },
      orderBy: { fullName: "asc" },
    });
    if (target) for (const athlete of athletes) await tx.telegramSubscription.upsert({
      where: { athleteId_chatId: { athleteId: athlete.id, chatId } }, create: { athleteId: athlete.id, chatId }, update: {},
    });
    const rows = athletes.map(a => `${maskName(a.fullName, isMinor(a.birthDate))}: ${a.registrations.map(r => `${r.category.event.name} · ${categoryLabel(r.category)}`).join("; ") || texts.noCategories}`);
    return { chatId, text: rows.length ? `${target ? texts.subscribed : texts.subscriptions}\n${rows.join("\n")}` : texts.empty };
  }, { isolationLevel: "Serializable" });
}
