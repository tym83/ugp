"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireEventRole } from "@/lib/auth/session";
import { changeMatQueue } from "@/lib/matQueue/service";
import { queueTexts as t } from "@/lib/matQueue/texts";

const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("recompute"), restBouts: z.number().int().min(0).max(20), groupMedals: z.boolean() }),
  z.object({ type: z.literal("category"), categoryId: z.string().min(1), matNumber: z.number().int().positive().nullable() }),
  z.object({ type: z.literal("move"), matchId: z.string().min(1), direction: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ type: z.literal("call"), matchId: z.string().min(1) }),
]);

export async function queueAction(eventId: string, revision: number | null, input: unknown): Promise<{ error?: string }> {
  try {
    const user = await requireEventRole(eventId, "ORGANIZER");
    const command = commandSchema.safeParse(input);
    if (!command.success || (revision !== null && (!Number.isInteger(revision) || revision < 0))) return { error: t.invalid };
    await changeMatQueue(eventId, revision, command.data, user.id);
    revalidatePath("/organizer/[eventId]", "layout");
    revalidatePath("/judge/[categoryId]", "page");
    revalidatePath("/referee");
    return {};
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { error: Object.values(t).includes(message) ? message : t.error };
  }
}
