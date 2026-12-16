"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/actions/auth";
import { isCoach, requireUser } from "@/lib/auth";
import { deleteGoalPlan, saveGoalPlan } from "@/lib/nutrition-goals";
import { prisma } from "@/lib/prisma";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const grams = z.number().int().min(0).max(1000).nullable();
const day = z
  .object({ kcal: z.number().int().min(500, "Mínimo 500 kcal").max(10000, "Máximo 10.000 kcal"), protein: grams, carbs: grams, fat: grams })
  .nullable();
const saveSchema = z.object({
  athleteId: z.string().optional(),
  startDate: isoDate,
  days: z.array(day).length(7),
  note: z.string().trim().max(200).nullable(),
});

/** El atleta define sus metas; el entrenador, las de un atleta de su centro. */
async function target(athleteId: string | undefined) {
  const user = await requireUser();
  if (!athleteId || athleteId === user.id) return user.id;
  if (!isCoach(user)) return null;
  const a = await prisma.user.findFirst({ where: { id: athleteId, orgId: user.orgId }, select: { id: true } });
  return a?.id ?? null;
}

function refresh(athleteId: string) {
  revalidatePath("/atleta/fisico");
  revalidatePath("/atleta/fisico/comida");
  revalidatePath(`/coach/atletas/${athleteId}`);
}

export async function saveNutritionGoals(input: z.input<typeof saveSchema>): Promise<ActionResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const id = await target(parsed.data.athleteId);
  if (!id) return { ok: false, error: "Atleta no encontrado" };
  const { startDate, days, note } = parsed.data;
  await saveGoalPlan(id, startDate, days, note || null);
  refresh(id);
  return { ok: true };
}

export async function removeNutritionGoals(input: { athleteId?: string; startDate: string }): Promise<ActionResult> {
  if (!isoDate.safeParse(input.startDate).success) return { ok: false, error: "Fecha inválida" };
  const id = await target(input.athleteId);
  if (!id) return { ok: false, error: "Atleta no encontrado" };
  await deleteGoalPlan(id, input.startDate);
  refresh(id);
  return { ok: true };
}
