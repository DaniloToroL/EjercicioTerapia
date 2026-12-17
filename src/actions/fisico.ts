"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/actions/auth";
import { type ActivityInput, createActivity, deleteActivity } from "@/lib/activity-log";
import { requireUser } from "@/lib/auth";
import { fromISODate, todayISO } from "@/lib/dates";
import { getRecentFoods } from "@/lib/fisico";
import { type FoodItem, basicByRef, getOffProduct, normalize, searchBasic, searchOFF } from "@/lib/nutrition/foods";
import { prisma } from "@/lib/prisma";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const MEAL = z.enum(["BREAKFAST", "LUNCH", "ONCE", "DINNER", "SNACK"]);

function refresh() {
  revalidatePath("/atleta/fisico");
  revalidatePath("/atleta/fisico/comida");
}

function recentToItem(r: Awaited<ReturnType<typeof getRecentFoods>>[number]): FoodItem & { lastGrams: number } {
  const basic = r.ref?.startsWith("usda:") ? basicByRef(r.ref) : null;
  return {
    ref: r.ref,
    name: r.name,
    brand: r.brand,
    kcal: r.kcal,
    protein: r.protein,
    carbs: r.carbs,
    fat: r.fat,
    portions: basic?.portions ?? [],
    lastGrams: r.lastGrams,
  };
}

/** Búsqueda rápida: lo que el atleta ya usó y los alimentos básicos. */
export async function searchFoodsLocal(q: string) {
  const user = await requireUser();
  const recents = (await getRecentFoods(user.id)).map(recentToItem);
  const words = normalize(q).split(/\s+/).filter(Boolean);
  const mine = words.length ? recents.filter((f) => words.every((w) => normalize(`${f.name} ${f.brand ?? ""}`).includes(w))) : recents;
  const seen = new Set(mine.map((f) => f.ref).filter(Boolean));
  return { recents: mine.slice(0, 10), basics: searchBasic(q).filter((b) => !seen.has(b.ref)) };
}

/** Productos de marca en Open Food Facts. */
export async function searchFoodsOff(q: string): Promise<ActionResult<{ items: FoodItem[] }>> {
  await requireUser();
  try {
    return { ok: true, data: { items: await searchOFF(q) } };
  } catch {
    return { ok: false, error: "Open Food Facts no respondió. Intenta de nuevo o usa los alimentos básicos." };
  }
}

export async function lookupBarcode(code: string): Promise<ActionResult<{ item: FoodItem | null }>> {
  await requireUser();
  try {
    return { ok: true, data: { item: await getOffProduct(code) } };
  } catch {
    return { ok: false, error: "Open Food Facts no respondió. Intenta de nuevo." };
  }
}

const per100 = (max: number) => z.number().min(0).max(max).nullable();
const addSchema = z.object({
  date: isoDate,
  meal: MEAL,
  ref: z.string().max(40).nullable(),
  name: z.string().trim().min(1, "Falta el nombre").max(120),
  brand: z.string().trim().max(80).nullable(),
  grams: z.number().min(1, "Indica los gramos").max(3000, "Máximo 3000 g"),
  kcal: z.number().min(0).max(900, "Máximo 900 kcal por 100 g"),
  protein: per100(100),
  carbs: per100(100),
  fat: per100(100),
});

/** El atleta anota lo que comió. Se guardan los valores por 100 g del momento. */
export async function addFood(input: z.input<typeof addSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.date > todayISO()) return { ok: false, error: "La fecha no puede ser futura" };
  await prisma.foodLog.create({
    data: {
      athleteId: user.id,
      date: fromISODate(d.date),
      meal: d.meal,
      foodRef: d.ref,
      name: d.name,
      brand: d.brand || null,
      grams: Math.round(d.grams * 10) / 10,
      kcal100: d.kcal,
      protein100: d.protein,
      carbs100: d.carbs,
      fat100: d.fat,
    },
  });
  refresh();
  return { ok: true };
}

export async function updateFoodGrams(input: { id: string; grams: number; meal?: string }): Promise<ActionResult> {
  const user = await requireUser();
  const grams = z.number().min(1).max(3000).safeParse(input.grams);
  if (!grams.success) return { ok: false, error: "Gramos inválidos" };
  const meal = input.meal ? MEAL.safeParse(input.meal) : null;
  if (meal && !meal.success) return { ok: false, error: "Comida inválida" };
  const res = await prisma.foodLog.updateMany({
    where: { id: input.id, athleteId: user.id },
    data: { grams: Math.round(grams.data * 10) / 10, ...(meal?.success ? { meal: meal.data } : {}) },
  });
  if (!res.count) return { ok: false, error: "Registro no encontrado" };
  refresh();
  return { ok: true };
}

export async function deleteFood(id: string): Promise<ActionResult> {
  const user = await requireUser();
  await prisma.foodLog.deleteMany({ where: { id, athleteId: user.id } });
  refresh();
  return { ok: true };
}

/** Pasos ingresados a mano (si no se usa el Atajo del iPhone). null borra el registro del día. */
export async function saveSteps(input: { date: string; steps: number | null }): Promise<ActionResult> {
  const user = await requireUser();
  if (!isoDate.safeParse(input.date).success || input.date > todayISO()) return { ok: false, error: "Fecha inválida" };
  const key = { athleteId_date: { athleteId: user.id, date: fromISODate(input.date) } };
  if (input.steps == null) {
    await prisma.dailySteps.deleteMany({ where: { athleteId: user.id, date: fromISODate(input.date) } });
  } else {
    const steps = z.number().int().min(0).max(150000).safeParse(input.steps);
    if (!steps.success) return { ok: false, error: "Pasos inválidos" };
    await prisma.dailySteps.upsert({
      where: key,
      create: { athleteId: user.id, date: fromISODate(input.date), steps: steps.data, source: "manual" },
      update: { steps: steps.data, source: "manual" },
    });
  }
  refresh();
  return { ok: true };
}

const profileSchema = z.object({
  heightCm: z.number().min(120, "Estatura inválida").max(230, "Estatura inválida"),
  sex: z.enum(["MALE", "FEMALE"]),
  birthDate: isoDate,
});

/** Datos para estimar el gasto en reposo (Mifflin-St Jeor). */
export async function saveProfile(input: z.input<typeof profileSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { heightCm, sex, birthDate } = parsed.data;
  if (birthDate > todayISO() || birthDate < "1920-01-01") return { ok: false, error: "Fecha de nacimiento inválida" };
  await prisma.user.update({ where: { id: user.id }, data: { heightCm, sex, birthDate: fromISODate(birthDate) } });
  refresh();
  return { ok: true };
}

/** Crea (o reemplaza) el token que usa el Atajo del iPhone para enviar los pasos. */
export async function regenerateHealthToken(): Promise<ActionResult<{ token: string }>> {
  const user = await requireUser();
  const token = randomBytes(24).toString("base64url");
  await prisma.user.update({ where: { id: user.id }, data: { healthToken: token } });
  refresh();
  return { ok: true, data: { token } };
}

/** El atleta anota un deporte fuera del programa (p. ej., fútbol). withWatch es obligatorio: evita contar dos veces los pasos. */
export async function addActivity(input: ActivityInput): Promise<ActionResult> {
  const user = await requireUser();
  const res = await createActivity(user.id, input);
  if (!res.ok) return res;
  refresh();
  return { ok: true };
}

export async function removeActivity(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!(await deleteActivity(user.id, id))) return { ok: false, error: "Registro no encontrado" };
  refresh();
  return { ok: true };
}
