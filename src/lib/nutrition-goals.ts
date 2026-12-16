import "server-only";
import { fromISODate, toISODate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export type DayGoal = { kcal: number; protein: number | null; carbs: number | null; fat: number | null };

/** Metas desde una fecha: days[0] = lunes ... days[6] = domingo; null = sin meta ese día. */
export type GoalPlan = { startDate: string; note: string | null; days: (DayGoal | null)[] };

/** 0 = lunes ... 6 = domingo. */
export const weekdayOf = (iso: string) => (fromISODate(iso).getUTCDay() + 6) % 7;

/** Todas las metas del atleta, de la más antigua a la más reciente. */
export async function getGoalPlans(athleteId: string): Promise<GoalPlan[]> {
  const rows = await prisma.nutritionGoal.findMany({ where: { athleteId }, orderBy: { startDate: "asc" }, include: { days: true } });
  return rows.map((g) => {
    const days: (DayGoal | null)[] = Array(7).fill(null);
    for (const d of g.days) days[d.weekday] = { kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat };
    return { startDate: toISODate(g.startDate), note: g.note, days };
  });
}

/** La meta vigente en una fecha: la de inicio más reciente que no sea posterior. */
export function planAt(plans: GoalPlan[], date: string): GoalPlan | null {
  let found: GoalPlan | null = null;
  for (const p of plans) if (p.startDate <= date) found = p;
  return found && found.days.some(Boolean) ? found : null;
}

export function goalAt(plans: GoalPlan[], date: string): DayGoal | null {
  return planAt(plans, date)?.days[weekdayOf(date)] ?? null;
}

/** Crea o reemplaza las metas que rigen desde startDate. */
export async function saveGoalPlan(athleteId: string, startDate: string, days: (DayGoal | null)[], note: string | null) {
  const rows = days.flatMap((d, weekday) => (d ? [{ weekday, ...d }] : []));
  const key = { athleteId_startDate: { athleteId, startDate: fromISODate(startDate) } };
  await prisma.$transaction(async (tx) => {
    const goal = await tx.nutritionGoal.upsert({
      where: key,
      create: { athleteId, startDate: fromISODate(startDate), note },
      update: { note },
    });
    await tx.nutritionGoalDay.deleteMany({ where: { goalId: goal.id } });
    if (rows.length) await tx.nutritionGoalDay.createMany({ data: rows.map((r) => ({ goalId: goal.id, ...r })) });
  });
}

export async function deleteGoalPlan(athleteId: string, startDate: string) {
  await prisma.nutritionGoal.deleteMany({ where: { athleteId, startDate: fromISODate(startDate) } });
}
