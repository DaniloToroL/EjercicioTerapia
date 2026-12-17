import "server-only";
import { z } from "zod";
import type { Meal } from "@/generated/prisma/enums";
import { ACTIVITIES } from "@/lib/activities";
import { createActivity, deleteActivity } from "@/lib/activity-log";
import { fromISODate, toISODate, todayISO } from "@/lib/dates";
import { getDay, getFoodEntries } from "@/lib/fisico";
import { type Ctx, ToolError } from "@/lib/mcp/shared";
import { WEEKDAYS } from "@/lib/constants";
import { MEALS } from "@/lib/meals";
import { type DayGoal, type GoalPlan, deleteGoalPlan, getGoalPlans, goalAt, planAt, saveGoalPlan } from "@/lib/nutrition-goals";
import { type FoodItem, basicByRef, getOffProduct, isDubious, searchBasic, searchOFF } from "@/lib/nutrition/foods";
import { prisma } from "@/lib/prisma";

const COMIDAS = { desayuno: "BREAKFAST", almuerzo: "LUNCH", once: "ONCE", cena: "DINNER", colacion: "SNACK" } as const satisfies Record<string, Meal>;
const MEAL_LABEL = Object.fromEntries(MEALS.map((m) => [m.key, m.label])) as Record<Meal, string>;
const MEAL_ORDER = Object.fromEntries(MEALS.map((m, i) => [m.key, i])) as Record<Meal, number>;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function itemOut(f: FoodItem) {
  return {
    ref: f.ref ?? undefined,
    nombre: f.name,
    marca: f.brand ?? undefined,
    por100g: { kcal: f.kcal, proteinaG: f.protein, carbosG: f.carbs, grasaG: f.fat },
    porciones: f.portions.length ? f.portions.map((p) => `${p.label}: ${p.g} g`) : undefined,
    dudoso: f.dubious || undefined,
  };
}

async function byRef(ref: string): Promise<FoodItem | null> {
  if (ref.startsWith("usda:")) return basicByRef(ref);
  if (ref.startsWith("off:")) return getOffProduct(ref.slice(4));
  return null;
}

const goalOut = (g: DayGoal | null) => (g ? { kcal: g.kcal, proteinaG: g.protein, carbosG: g.carbs, grasaG: g.fat } : null);

/** Metas de la semana para las respuestas del MCP. */
export function planOut(p: GoalPlan | null) {
  return p ? { desde: p.startDate, nota: p.note, semana: p.days.map((d, i) => ({ dia: WEEKDAYS[i], ...(goalOut(d) ?? { kcal: null }) })) } : null;
}

async function dayOut(athleteId: string, date: string) {
  const [all, plans] = await Promise.all([getFoodEntries(athleteId, date), getGoalPlans(athleteId)]);
  const entries = all.sort((a, b) => MEAL_ORDER[a.meal] - MEAL_ORDER[b.meal]);
  const sum = (k: "kcal" | "protein" | "carbs" | "fat") => Math.round(entries.reduce((s, e) => s + (e[k] ?? 0), 0));
  return {
    fecha: date,
    total: { kcal: sum("kcal"), proteinaG: sum("protein"), carbosG: sum("carbs"), grasaG: sum("fat") },
    meta: goalOut(goalAt(plans, date)),
    alimentos: entries.map((e) => ({ id: e.id, comida: MEAL_LABEL[e.meal], nombre: e.name, marca: e.brand, gramos: e.grams, kcal: e.kcal, proteinaG: e.protein, carbosG: e.carbs, grasaG: e.fat })),
  };
}

export function registerFoodTools({ server, run, athlete }: Ctx) {
  server.registerTool(
    "buscar_alimentos",
    {
      title: "Buscar alimentos",
      description:
        'Busca alimentos con sus valores por 100 g, para registrar_comida. Básicos (USDA, en español: "arroz cocido", "pechuga de pollo", "plátano") con porciones típicas en gramos; productos de marca en Open Food Facts (texto o código de barras). Devuelve un ref ("usda:..." u "off:<código>"). dudoso = las calorías no cuadran con los macros (dato mal cargado en la fuente).',
      inputSchema: {
        texto: z.string().trim().min(2).max(80).optional(),
        codigoBarras: z.string().trim().max(20).optional(),
        marcas: z.boolean().optional().describe("Buscar también productos de marca en Open Food Facts (más lento). Por defecto solo si no hay básicos"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ texto, codigoBarras, marcas }) =>
      run(async () => {
        if (codigoBarras) {
          const item = await getOffProduct(codigoBarras).catch(() => {
            throw new ToolError("Open Food Facts no respondió. Intenta de nuevo.");
          });
          return { producto: item ? itemOut(item) : null };
        }
        if (!texto) throw new ToolError("Indica texto o codigoBarras.");
        const basicos = searchBasic(texto, 10);
        let deMarca: FoodItem[] | undefined;
        let aviso: string | undefined;
        if (marcas || !basicos.length) {
          try {
            deMarca = await searchOFF(texto, 10);
          } catch {
            aviso = "Open Food Facts no respondió; solo hay básicos.";
          }
        }
        return { basicos: basicos.map(itemOut), deMarca: deMarca?.map(itemOut), aviso };
      }),
  );

  server.registerTool(
    "registrar_comida",
    {
      title: "Registrar comida",
      description:
        "Anota lo que comió el atleta, como si lo hiciera en su pestaña Físico. Por alimento: gramos y, o bien el ref de buscar_alimentos (toma sus valores por 100 g), o bien nombre y valores por 100 g (kcal obligatorio; proteína, carbos y grasa si se conocen). Si das ref y valores, mandan los valores. Para porciones (\"1 plátano\"), convierte a gramos con las porciones de buscar_alimentos. Devuelve el día completo con los ids de cada registro.",
      inputSchema: {
        atletaId: z.string(),
        fecha: isoDate.optional().describe("AAAA-MM-DD, por defecto hoy"),
        comida: z.enum(["desayuno", "almuerzo", "once", "cena", "colacion"]),
        alimentos: z
          .array(
            z.object({
              ref: z.string().max(40).optional(),
              nombre: z.string().trim().min(1).max(120).optional(),
              marca: z.string().trim().max(80).optional(),
              gramos: z.number().min(1).max(3000),
              kcal100: z.number().min(0).max(900).optional(),
              proteina100: z.number().min(0).max(100).optional(),
              carbos100: z.number().min(0).max(100).optional(),
              grasa100: z.number().min(0).max(100).optional(),
            }),
          )
          .min(1)
          .max(30),
      },
    },
    ({ atletaId, fecha, comida, alimentos }) =>
      run(async () => {
        await athlete(atletaId);
        const date = fecha ?? todayISO();
        if (date > todayISO()) throw new ToolError("La fecha no puede ser futura.");
        const rows = [];
        const avisos: string[] = [];
        for (const [i, a] of alimentos.entries()) {
          const where = `Alimento ${i + 1}`;
          let base: FoodItem | null = null;
          if (a.ref) {
            base = await byRef(a.ref).catch(() => null);
            if (!base && a.kcal100 == null) throw new ToolError(`${where}: no encontré el ref "${a.ref}". Usa buscar_alimentos o da nombre y kcal100.`);
          }
          const name = a.nombre ?? base?.name;
          const kcal = a.kcal100 ?? base?.kcal;
          if (!name) throw new ToolError(`${where}: falta el nombre.`);
          if (kcal == null) throw new ToolError(`${where} (${name}): falta kcal100 o un ref.`);
          const protein = a.proteina100 ?? base?.protein ?? null;
          const carbs = a.carbos100 ?? base?.carbs ?? null;
          const fat = a.grasa100 ?? base?.fat ?? null;
          if (isDubious(kcal, protein, carbs, fat)) avisos.push(`${name}: las calorías no cuadran con los macros; revisa los valores por 100 g.`);
          rows.push({
            athleteId: atletaId,
            date: fromISODate(date),
            meal: COMIDAS[comida],
            foodRef: base?.ref ?? null,
            name,
            brand: a.marca ?? base?.brand ?? null,
            grams: Math.round(a.gramos * 10) / 10,
            kcal100: kcal,
            protein100: protein,
            carbs100: carbs,
            fat100: fat,
          });
        }
        await prisma.foodLog.createMany({ data: rows });
        return { registrados: rows.length, avisos: avisos.length ? avisos : undefined, dia: await dayOut(atletaId, date) };
      }),
  );

  server.registerTool(
    "eliminar_comida",
    {
      title: "Eliminar comida",
      description: "Borra registros de comida del atleta (ids de registrar_comida o ver_fisico con fecha). Para corregir gramos, borra y vuelve a registrar. Confirma con el entrenador antes de borrar.",
      inputSchema: { atletaId: z.string(), ids: z.array(z.string()).min(1).max(50) },
      annotations: { destructiveHint: true },
    },
    ({ atletaId, ids }) =>
      run(async () => {
        await athlete(atletaId);
        const found = await prisma.foodLog.findMany({ where: { id: { in: ids }, athleteId: atletaId }, select: { id: true, date: true } });
        if (!found.length) throw new ToolError("No encontré esos registros para este atleta.");
        await prisma.foodLog.deleteMany({ where: { id: { in: found.map((f) => f.id) } } });
        const dates = [...new Set(found.map((f) => toISODate(f.date)))];
        return { borrados: found.length, noEncontrados: ids.length - found.length || undefined, dias: await Promise.all(dates.map((d) => dayOut(atletaId, d))) };
      }),
  );

  /** Deportes del día y cómo quedan los pasos y el gasto. */
  async function sportDay(athleteId: string, date: string) {
    const d = await getDay(athleteId, date);
    return {
      fecha: date,
      deportes: d.activities.map((a) => ({ id: a.id, deporte: a.label, minutos: a.minutes, met: a.met, conReloj: a.watchSteps != null, pasosDescontados: a.watchSteps ?? undefined, kcal: a.kcal })),
      pasosDelDia: d.steps,
      pasosDescontados: d.stepsDeducted || undefined,
      gastoEstimado: d.expenditure ? { pasos: d.expenditure.steps, deportes: d.expenditure.activities, total: d.expenditure.total } : null,
    };
  }

  const kinds = Object.keys(ACTIVITIES) as [string, ...string[]];
  const levels = [...new Set(Object.values(ACTIVITIES).flatMap((k) => Object.keys(k.levels)))] as [string, ...string[]];
  const catalog = Object.entries(ACTIVITIES)
    .map(([k, a]) => `${k}: ${Object.entries(a.levels).map(([l, v]) => `${l} = ${v.label}, ${v.met} MET`).join("; ")}`)
    .join(". ");

  server.registerTool(
    "registrar_deporte",
    {
      title: "Registrar deporte",
      description: `Anota un deporte fuera del programa (p. ej., un partido de fútbol); suma (MET − 1) × peso × horas al gasto del día (Compendio de Actividades Físicas 2024). ${catalog}. Antes de llamarla, pregúntale al atleta si jugó con reloj: si contó pasos, esos pasos se descuentan de los del día para no sumarlos dos veces.`,
      inputSchema: {
        atletaId: z.string(),
        fecha: isoDate.optional().describe("Por defecto hoy"),
        deporte: z.enum(kinds),
        intensidad: z.enum(levels),
        minutos: z.number().int().min(5).max(300).describe("Minutos jugados"),
        conReloj: z.boolean().describe("Si el reloj (o el teléfono) iba puesto y contó pasos durante el deporte. Pregúntaselo al atleta; no lo supongas."),
        pasosDelReloj: z.number().int().min(0).max(60000).optional().describe("Pasos que marcó el reloj durante el deporte; si falta, se estiman por minuto"),
      },
    },
    ({ atletaId, fecha, deporte, intensidad, minutos, conReloj, pasosDelReloj }) =>
      run(async () => {
        await athlete(atletaId);
        const date = fecha ?? todayISO();
        const res = await createActivity(atletaId, { date, kind: deporte, level: intensidad, minutes: minutos, withWatch: conReloj, watchSteps: pasosDelReloj });
        if (!res.ok) throw new ToolError(res.error);
        return { registrado: res.id, dia: await sportDay(atletaId, date) };
      }),
  );

  server.registerTool(
    "eliminar_deporte",
    {
      title: "Eliminar deporte",
      description: "Borra un deporte registrado (id de registrar_deporte o ver_fisico). Confirma con el entrenador antes de borrar.",
      inputSchema: { atletaId: z.string(), id: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ atletaId, id }) =>
      run(async () => {
        await athlete(atletaId);
        const row = await prisma.activityLog.findFirst({ where: { id, athleteId: atletaId }, select: { date: true } });
        if (!row || !(await deleteActivity(atletaId, id))) throw new ToolError("No encontré ese deporte para este atleta.");
        return { borrado: id, dia: await sportDay(atletaId, toISODate(row.date)) };
      }),
  );

  const goalShape = {
    kcal: z.number().int().min(500).max(10000),
    proteinaG: z.number().int().min(0).max(1000).optional(),
    carbosG: z.number().int().min(0).max(1000).optional(),
    grasaG: z.number().int().min(0).max(1000).optional(),
  };
  const toGoal = (g: { kcal: number; proteinaG?: number; carbosG?: number; grasaG?: number }): DayGoal => ({
    kcal: g.kcal,
    protein: g.proteinaG ?? null,
    carbs: g.carbosG ?? null,
    fat: g.grasaG ?? null,
  });

  server.registerTool(
    "definir_metas",
    {
      title: "Definir metas de nutrición",
      description:
        'Metas diarias de kcal y macros del atleta (por ejemplo, las de la pauta de su nutricionista), por día de la semana, vigentes desde una fecha. Las ve en su comida del día. "todos" aplica a los 7 días y "dias" fija días puntuales (0 = lunes ... 6 = domingo); un día sin meta queda vacío. Reemplaza las metas que empiezan en esa misma fecha; las anteriores siguen valiendo para los días previos. borrar = quita las metas que empiezan en "desde".',
      inputSchema: {
        atletaId: z.string(),
        desde: isoDate.optional().describe("AAAA-MM-DD, por defecto hoy"),
        todos: z.object(goalShape).optional(),
        dias: z.array(z.object({ dia: z.number().int().min(0).max(6), ...goalShape })).max(7).optional(),
        nota: z.string().trim().max(200).optional().describe('De dónde salen, p. ej. "pauta nutricionista 08-09-2025"'),
        borrar: z.boolean().optional(),
      },
    },
    ({ atletaId, desde, todos, dias, nota, borrar }) =>
      run(async () => {
        await athlete(atletaId);
        const start = desde ?? todayISO();
        if (borrar) {
          await deleteGoalPlan(atletaId, start);
        } else {
          if (!todos && !dias?.length) throw new ToolError('Indica "todos", "dias" o borrar.');
          const days: (DayGoal | null)[] = Array.from({ length: 7 }, () => (todos ? toGoal(todos) : null));
          for (const d of dias ?? []) days[d.dia] = toGoal(d);
          await saveGoalPlan(atletaId, start, days, nota || null);
        }
        const plans = await getGoalPlans(atletaId);
        return { vigentesHoy: planOut(planAt(plans, todayISO())), todas: plans.map((p) => ({ desde: p.startDate, nota: p.note, dias: p.days.filter(Boolean).length })) };
      }),
  );
}
