import { z } from "zod";
import { WEEKDAYS_SHORT } from "@/lib/constants";

/** Hora en formato 24 h, HH:MM. */
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const slotSchema = z.object({ weekday: z.number().int().min(0).max(6), time: z.string().regex(TIME_RE, "Hora inválida (HH:MM)") });

/** Horario fijo del atleta: a lo más un horario por día de la semana. */
export const slotsSchema = z
  .array(slotSchema)
  .max(7)
  .refine((s) => new Set(s.map((x) => x.weekday)).size === s.length, "Un solo horario por día");

export type TrainingSlot = z.infer<typeof slotSchema>;

/** Lee el JSON guardado en User.trainingSlots; si no es válido, sin horario. */
export function parseSlots(value: unknown): TrainingSlot[] {
  const r = slotsSchema.safeParse(value);
  return r.success ? [...r.data].sort((a, b) => a.weekday - b.weekday) : [];
}

export function timeForWeekday(slots: TrainingSlot[], weekday: number): string | null {
  return slots.find((s) => s.weekday === weekday)?.time ?? null;
}

/** "Mar 19:00 · Jue 19:00" */
export function formatSlots(slots: TrainingSlot[]) {
  return slots.map((s) => `${WEEKDAYS_SHORT[s.weekday]} ${s.time}`).join(" · ");
}
