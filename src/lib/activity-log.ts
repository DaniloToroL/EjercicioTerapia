import "server-only";
import { z } from "zod";
import { activityInfo, estimateWatchSteps } from "@/lib/activities";
import { fromISODate, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

const activitySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  kind: z.string(),
  level: z.string(),
  minutes: z.number().int("Minutos enteros").min(5, "Mínimo 5 minutos").max(300, "Máximo 300 minutos"),
  /** Obligatorio: si el reloj contó pasos durante el deporte, se descuentan de los del día. */
  withWatch: z.boolean({ error: "Indica si jugaste con reloj" }),
  /** Pasos que contó el reloj durante el deporte; si falta, se estima por minuto. */
  watchSteps: z.number().int("Pasos enteros").min(0).max(60000, "Máximo 60.000 pasos").nullish(),
});
export type ActivityInput = z.input<typeof activitySchema>;

export async function createActivity(athleteId: string, input: ActivityInput) {
  const parsed = activitySchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  const d = parsed.data;
  const info = activityInfo(d.kind, d.level);
  if (!info) return { ok: false as const, error: "Deporte o intensidad inválidos" };
  if (d.date > todayISO()) return { ok: false as const, error: "La fecha no puede ser futura" };
  const row = await prisma.activityLog.create({
    data: {
      athleteId,
      date: fromISODate(d.date),
      kind: d.kind,
      level: d.level,
      minutes: d.minutes,
      met: info.level.met,
      watchSteps: d.withWatch ? (d.watchSteps ?? estimateWatchSteps(d.kind, d.minutes)) : null,
    },
  });
  return { ok: true as const, id: row.id };
}

export async function deleteActivity(athleteId: string, id: string) {
  const res = await prisma.activityLog.deleteMany({ where: { id, athleteId } });
  return res.count > 0;
}
