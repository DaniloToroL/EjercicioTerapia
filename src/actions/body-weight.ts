"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/actions/auth";
import { isCoach, requireUser } from "@/lib/auth";
import { deleteBodyWeight, recordBodyWeight } from "@/lib/body-weight";
import { todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

/** El atleta registra su propio peso; el entrenador, el de un atleta de su centro. */
async function target(athleteId: string | undefined) {
  const user = await requireUser();
  if (!athleteId || athleteId === user.id) return user.id;
  if (!isCoach(user)) return null;
  const a = await prisma.user.findFirst({ where: { id: athleteId, orgId: user.orgId }, select: { id: true } });
  return a?.id ?? null;
}

function refresh(athleteId: string) {
  revalidatePath("/atleta/progreso");
  revalidatePath("/atleta/fisico");
  revalidatePath(`/coach/atletas/${athleteId}`);
}

const saveSchema = z.object({
  athleteId: z.string().optional(),
  kg: z.number().min(20, "Peso inválido").max(400, "Peso inválido"),
  date: isoDate.optional(),
});

export async function saveBodyWeight(input: z.input<typeof saveSchema>): Promise<ActionResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const id = await target(parsed.data.athleteId);
  if (!id) return { ok: false, error: "Atleta no encontrado" };
  const date = parsed.data.date ?? todayISO();
  if (date > todayISO()) return { ok: false, error: "La fecha no puede ser futura" };
  await recordBodyWeight(id, Math.round(parsed.data.kg * 10) / 10, date);
  refresh(id);
  return { ok: true };
}

export async function removeBodyWeight(input: { athleteId?: string; date: string }): Promise<ActionResult> {
  if (!isoDate.safeParse(input.date).success) return { ok: false, error: "Fecha inválida" };
  const id = await target(input.athleteId);
  if (!id) return { ok: false, error: "Atleta no encontrado" };
  await deleteBodyWeight(id, input.date);
  refresh(id);
  return { ok: true };
}
