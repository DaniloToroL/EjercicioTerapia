import "server-only";
import type { Meal } from "@/generated/prisma/enums";
import { bodyWeightAt, getBodyWeightHistory } from "@/lib/body-weight";
import { addDaysISO, fromISODate, toISODate, todayISO } from "@/lib/dates";
import { activityLabel } from "@/lib/activities";
import { KCAL_PER_KG, TEF, ageAt, bmrMifflin, metKcal, stepsKcal, trainingKcal, weightSlope } from "@/lib/energy";
import { type DayGoal, getGoalPlans, goalAt } from "@/lib/nutrition-goals";
import { prisma } from "@/lib/prisma";


export type FoodEntry = {
  id: string;
  meal: Meal;
  ref: string | null;
  name: string;
  brand: string | null;
  grams: number;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  per100: { kcal: number; protein: number | null; carbs: number | null; fat: number | null };
};

export type Profile = { heightCm: number | null; sex: "MALE" | "FEMALE" | null; birthDate: string | null; bodyWeightKg: number | null };

export type DayEnergy = {
  date: string;
  intake: { kcal: number; protein: number; carbs: number; fat: number; entries: number };
  steps: number | null;
  stepsSource: string | null;
  workouts: { name: string; minutes: number; rpe: number | null; kcal: number }[];
  /** Deportes fuera del programa (p. ej., fútbol). */
  activities: DayActivity[];
  /** Pasos del día que se descuentan porque el reloj los contó durante un deporte. */
  stepsDeducted: number;
  weightKg: number | null;
  /** null si falta estatura, sexo, fecha de nacimiento o peso. pasos ya descuenta los del deporte. */
  expenditure: { bmr: number; tef: number; steps: number; training: number; activities: number; total: number } | null;
  /** Meta de nutrición vigente ese día, si el atleta tiene. */
  goal: DayGoal | null;
};

export type DayActivity = { id: string; kind: string; level: string; label: string; minutes: number; met: number; watchSteps: number | null; kcal: number };

const r = (n: number) => Math.round(n);

export async function getProfile(athleteId: string): Promise<Profile> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: athleteId },
    select: { heightCm: true, sex: true, birthDate: true, bodyWeightKg: true },
  });
  return { heightCm: u.heightCm, sex: u.sex, birthDate: u.birthDate ? toISODate(u.birthDate) : null, bodyWeightKg: u.bodyWeightKg };
}

export function missingProfile(p: Profile, weightKg: number | null) {
  const out: string[] = [];
  if (!weightKg) out.push("peso");
  if (!p.heightCm) out.push("estatura");
  if (!p.sex) out.push("sexo");
  if (!p.birthDate) out.push("fecha de nacimiento");
  return out;
}

function entryValues(f: { grams: number; kcal100: number; protein100: number | null; carbs100: number | null; fat100: number | null }) {
  const k = f.grams / 100;
  return {
    kcal: f.kcal100 * k,
    protein: f.protein100 != null ? f.protein100 * k : null,
    carbs: f.carbs100 != null ? f.carbs100 * k : null,
    fat: f.fat100 != null ? f.fat100 * k : null,
  };
}

/** Datos crudos de un rango de días [from, to], agrupados por día. */
async function loadRange(athleteId: string, from: string, to: string) {
  const range = { gte: fromISODate(from), lte: fromISODate(to) };
  const [foods, steps, workouts, activities, profile, history, goals] = await Promise.all([
    prisma.foodLog.findMany({ where: { athleteId, date: range }, orderBy: { createdAt: "asc" } }),
    prisma.dailySteps.findMany({ where: { athleteId, date: range } }),
    prisma.workoutLog.findMany({
      where: { athleteId, date: range, completedAt: { not: null } },
      select: { date: true, durationMin: true, sessionRpe: true, session: { select: { name: true } } },
    }),
    prisma.activityLog.findMany({ where: { athleteId, date: range }, orderBy: { createdAt: "asc" } }),
    getProfile(athleteId),
    getBodyWeightHistory(athleteId),
    getGoalPlans(athleteId),
  ]);
  return { foods, steps, workouts, activities, profile, history, goals };
}

function computeDay(date: string, data: Awaited<ReturnType<typeof loadRange>>): DayEnergy {
  const { profile, history } = data;
  const weightKg = bodyWeightAt(history, profile.bodyWeightKg)(date);
  const foods = data.foods.filter((f) => toISODate(f.date) === date);
  const intake = { kcal: 0, protein: 0, carbs: 0, fat: 0, entries: foods.length };
  for (const f of foods) {
    const v = entryValues(f);
    intake.kcal += v.kcal;
    intake.protein += v.protein ?? 0;
    intake.carbs += v.carbs ?? 0;
    intake.fat += v.fat ?? 0;
  }
  const stepsRow = data.steps.find((s) => toISODate(s.date) === date);
  const workouts = data.workouts
    .filter((w) => toISODate(w.date) === date)
    .map((w) => {
      const minutes = w.durationMin ?? 60;
      return { name: w.session.name, minutes, rpe: w.sessionRpe, kcal: weightKg ? r(trainingKcal(minutes, weightKg, w.sessionRpe)) : 0 };
    });
  const activities: DayActivity[] = data.activities
    .filter((a) => toISODate(a.date) === date)
    .map((a) => ({
      id: a.id,
      kind: a.kind,
      level: a.level,
      label: activityLabel(a.kind, a.level),
      minutes: a.minutes,
      met: a.met,
      watchSteps: a.watchSteps,
      kcal: weightKg ? r(metKcal(a.met, a.minutes, weightKg)) : 0,
    }));
  // Lo que el reloj contó durante el deporte ya está en su MET: se resta de los pasos (sin pasar de los del día).
  const stepsDeducted = Math.min(activities.reduce((s, a) => s + (a.watchSteps ?? 0), 0), stepsRow?.steps ?? 0);

  let expenditure: DayEnergy["expenditure"] = null;
  if (weightKg && profile.heightCm && profile.sex && profile.birthDate) {
    const bmr = bmrMifflin(weightKg, profile.heightCm, ageAt(profile.birthDate, date), profile.sex);
    const tef = intake.kcal * TEF;
    const steps = stepsRow ? stepsKcal(stepsRow.steps - stepsDeducted, weightKg, profile.heightCm) : 0;
    const training = workouts.reduce((s, w) => s + w.kcal, 0);
    const sport = activities.reduce((s, a) => s + a.kcal, 0);
    expenditure = { bmr: r(bmr), tef: r(tef), steps: r(steps), training: r(training), activities: r(sport), total: r(bmr + tef + steps + training + sport) };
  }
  return {
    date,
    intake: { kcal: r(intake.kcal), protein: r(intake.protein), carbs: r(intake.carbs), fat: r(intake.fat), entries: intake.entries },
    steps: stepsRow?.steps ?? null,
    stepsSource: stepsRow?.source ?? null,
    workouts,
    activities,
    stepsDeducted,
    weightKg,
    expenditure,
    goal: goalAt(data.goals, date),
  };
}

export async function getFoodEntries(athleteId: string, date: string): Promise<FoodEntry[]> {
  const rows = await prisma.foodLog.findMany({ where: { athleteId, date: fromISODate(date) }, orderBy: { createdAt: "asc" } });
  return rows.map((f) => {
    const v = entryValues(f);
    return {
      id: f.id,
      meal: f.meal,
      ref: f.foodRef,
      name: f.name,
      brand: f.brand,
      grams: f.grams,
      kcal: r(v.kcal),
      protein: v.protein != null ? Math.round(v.protein * 10) / 10 : null,
      carbs: v.carbs != null ? Math.round(v.carbs * 10) / 10 : null,
      fat: v.fat != null ? Math.round(v.fat * 10) / 10 : null,
      per100: { kcal: f.kcal100, protein: f.protein100, carbs: f.carbs100, fat: f.fat100 },
    };
  });
}

export type Trend = {
  from: string;
  to: string;
  days: DayEnergy[];
  weighIns: number;
  /** kg por semana; null con menos de 3 pesajes en 10+ días. */
  kgPerWeek: number | null;
  pctPerWeek: number | null;
  verdict: "deficit" | "mantencion" | "superavit" | null;
  /** Días con comida registrada (sin contar hoy) y cuántos días abarca el período con registro. */
  loggedDays: number;
  periodDays: number;
  avgIntake: number | null;
  /** Gasto real implícito: ingesta media − cambio de peso × 7700. Requiere 14+ días con 70 % registrados. */
  observedTdee: number | null;
  /** Gasto por fórmulas en los mismos días, para comparar. */
  formulaTdee: number | null;
  reasons: string[];
};

/**
 * Tendencia de las últimas 4 semanas. El veredicto sale del peso (lo que pasó de verdad);
 * cruzado con lo comido da el gasto observado, que corrige el error de las fórmulas.
 */
export async function getTrend(athleteId: string, windowDays = 28): Promise<Trend> {
  const today = todayISO();
  const to = today;
  const from = addDaysISO(today, -(windowDays - 1));
  const data = await loadRange(athleteId, from, to);
  const days: DayEnergy[] = [];
  for (let d = from; d <= to; d = addDaysISO(d, 1)) days.push(computeDay(d, data));

  const reasons: string[] = [];
  const dayIndex = (iso: string) => Math.round((fromISODate(iso).getTime() - fromISODate(from).getTime()) / 86400000);
  const weights = data.history.filter((h) => h.date >= from && h.date <= to);
  const fit = weights.length >= 3 && dayIndex(weights.at(-1)!.date) - dayIndex(weights[0].date) >= 10
    ? weightSlope(weights.map((w) => ({ day: dayIndex(w.date), kg: w.kg })))
    : null;
  if (!fit) reasons.push("Faltan pesajes: se necesitan al menos 3 en 10 días o más (ideal: 2 o más por semana, en ayunas).");

  let kgPerWeek: number | null = null;
  let pctPerWeek: number | null = null;
  let verdict: Trend["verdict"] = null;
  if (fit) {
    kgPerWeek = fit.slope * 7;
    const ref = weights.at(-1)!.kg;
    pctPerWeek = (kgPerWeek / ref) * 100;
    // Sin cambio claro si la pendiente no se distingue del ruido (agua, sal, tránsito) o es < 0,1 kg/sem.
    verdict = Math.abs(fit.slope) < 2 * fit.se || Math.abs(kgPerWeek) < 0.1 ? "mantencion" : kgPerWeek < 0 ? "deficit" : "superavit";
  }

  // Ingesta: días completos (hoy todavía no termina), desde el primer día con registro.
  const past = days.filter((d) => d.date < today);
  const firstLogged = past.find((d) => d.intake.entries > 0);
  const period = firstLogged ? past.filter((d) => d.date >= firstLogged.date) : [];
  const logged = period.filter((d) => d.intake.entries > 0);
  const avgIntake = logged.length ? r(logged.reduce((s, d) => s + d.intake.kcal, 0) / logged.length) : null;
  const formulaDays = logged.filter((d) => d.expenditure);
  const formulaTdee = formulaDays.length ? r(formulaDays.reduce((s, d) => s + d.expenditure!.total, 0) / formulaDays.length) : null;

  let observedTdee: number | null = null;
  if (period.length < 14) reasons.push(`Registra la comida al menos 14 días (llevas ${period.length}).`);
  else if (logged.length / period.length < 0.7) reasons.push(`Registraste ${logged.length} de ${period.length} días: se necesita el 70 % para estimar tu gasto real.`);
  else if (fit && avgIntake != null) {
    const periodWeights = weights.filter((w) => w.date >= period[0].date);
    const pf = periodWeights.length >= 3 ? weightSlope(periodWeights.map((w) => ({ day: dayIndex(w.date), kg: w.kg }))) : fit;
    observedTdee = r(avgIntake - (pf ?? fit).slope * KCAL_PER_KG);
  }

  return {
    from,
    to,
    days,
    weighIns: weights.length,
    kgPerWeek: kgPerWeek != null ? Math.round(kgPerWeek * 100) / 100 : null,
    pctPerWeek: pctPerWeek != null ? Math.round(pctPerWeek * 100) / 100 : null,
    verdict,
    loggedDays: logged.length,
    periodDays: period.length,
    avgIntake,
    observedTdee,
    formulaTdee,
    reasons,
  };
}

export async function getDay(athleteId: string, date: string): Promise<DayEnergy> {
  return computeDay(date, await loadRange(athleteId, date, date));
}

/** Alimentos usados recientemente por el atleta (para agregarlos con un toque). */
export async function getRecentFoods(athleteId: string, limit = 30) {
  const rows = await prisma.foodLog.findMany({
    where: { athleteId, date: { gte: fromISODate(addDaysISO(todayISO(), -90)) } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const seen = new Set<string>();
  const out: { ref: string | null; name: string; brand: string | null; kcal: number; protein: number | null; carbs: number | null; fat: number | null; lastGrams: number }[] = [];
  for (const f of rows) {
    const key = f.foodRef ?? `${f.name}|${f.brand ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ref: f.foodRef, name: f.name, brand: f.brand, kcal: f.kcal100, protein: f.protein100, carbs: f.carbs100, fat: f.fat100, lastGrams: f.grams });
    if (out.length >= limit) break;
  }
  return out;
}
