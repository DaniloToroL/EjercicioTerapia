import { fromISODate, toISODate, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export type BodyWeightPoint = { date: string; kg: number };

export async function getBodyWeightHistory(athleteId: string): Promise<BodyWeightPoint[]> {
  const rows = await prisma.bodyWeightEntry.findMany({ where: { athleteId }, orderBy: { date: "asc" }, select: { date: true, kg: true } });
  return rows.map((r) => ({ date: toISODate(r.date), kg: r.kg }));
}

/**
 * Peso corporal vigente en una fecha: el último registro hasta esa fecha.
 * Antes del primer registro se usa el primero; sin historial, el peso de la ficha.
 */
export function bodyWeightAt(history: BodyWeightPoint[], fallback: number | null) {
  return (date: string): number | null => {
    if (!history.length) return fallback;
    let kg = history[0].kg;
    for (const h of history) {
      if (h.date > date) break;
      kg = h.kg;
    }
    return kg;
  };
}

/** Registra el peso de un día (reemplaza el de ese día) y deja en la ficha el más reciente. */
export async function recordBodyWeight(athleteId: string, kg: number, date: string = todayISO()) {
  await prisma.$transaction(async (tx) => {
    await tx.bodyWeightEntry.upsert({
      where: { athleteId_date: { athleteId, date: fromISODate(date) } },
      create: { athleteId, date: fromISODate(date), kg },
      update: { kg },
    });
    const latest = await tx.bodyWeightEntry.findFirst({ where: { athleteId }, orderBy: { date: "desc" }, select: { kg: true } });
    await tx.user.update({ where: { id: athleteId }, data: { bodyWeightKg: latest?.kg ?? kg } });
  });
}

/** Borra el registro de un día y deja en la ficha el más reciente que quede. */
export async function deleteBodyWeight(athleteId: string, date: string) {
  await prisma.$transaction(async (tx) => {
    await tx.bodyWeightEntry.deleteMany({ where: { athleteId, date: fromISODate(date) } });
    const latest = await tx.bodyWeightEntry.findFirst({ where: { athleteId }, orderBy: { date: "desc" }, select: { kg: true } });
    await tx.user.update({ where: { id: athleteId }, data: { bodyWeightKg: latest?.kg ?? null } });
  });
}
