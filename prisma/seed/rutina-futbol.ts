// Carga la rutina de fútbol (fuerza, potencia y hombro) como programa de un atleta: 15 semanas en 3 bloques,
// con piernas el martes, tren superior A el jueves y tren superior B el sábado (o el domingo si el partido
// es el sábado). Fundamentos y fuentes: docs/rutina-futbol.md
//
// Uso (en el servidor, después de desplegar):
//   docker compose run --rm migrate npx tsx prisma/seed/rutina-futbol.ts --email tu-email-de-la-cuenta
// Opciones:
//   --inicio 2026-12-07        lunes de la primera semana; por defecto, el lunes que viene (o hoy, si es lunes)
//   --reemplazar               borra la carga anterior de esta rutina y la vuelve a crear (con sus registros)
//   --archivar-anteriores      archiva los otros programas activos del atleta, para que no se mezclen sesiones
//
// Solo la primera semana trae kilos (los últimos de la planilla). Desde la segunda, la app calcula la carga
// con el RPE registrado (src/lib/autoregulation.ts), así que hay que anotar el RPE de cada ejercicio.

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import type { MesocycleGoal } from "../../src/generated/prisma/enums";
import { addDaysISO, fromISODate, mondayOf, todayISO } from "../../src/lib/dates";
import { parseReps } from "../../src/lib/metrics";
import { importCatalog } from "./catalog";

const MARKER = "Rutina fútbol: fuerza, potencia y hombro (prisma/seed/rutina-futbol.ts)";

/** "planilla:id" o "dataset:id" (exercises-dataset). */
type Ref = `planilla:${string}` | `dataset:${string}`;
type Item = { ex: Ref; sets: number; reps: string; kg?: number; rpe?: number; notes?: string };
type Block = { key: string; items: Item[] };
type SessionDef = { name: string; weekday: number; color: string; notes: string; blocks: Block[] };

type Phase = {
  name: string;
  goal: MesocycleGoal;
  objective: string;
  weeks: number;
  legs: [number, string];
  pushPress: [number, string];
  bench: [number, string];
  pullUp: [number, string];
  ohp: [number, string];
  jumps: { cmj: [number, string]; broad: [number, string]; box: [number, string] };
};

const PHASES: Phase[] = [
  {
    name: "Bloque 1: base de fuerza y potencia",
    goal: "STRENGTH",
    objective: "Fuerza en series de 5 a RPE 8, subiendo rápido. Laterales cerca del fallo.",
    weeks: 5,
    legs: [3, "5"],
    pushPress: [4, "3"],
    bench: [3, "6"],
    pullUp: [3, "5"],
    ohp: [3, "8"],
    jumps: { cmj: [3, "5"], broad: [3, "3"], box: [3, "3"] },
  },
  {
    name: "Bloque 2: fuerza",
    goal: "STRENGTH",
    objective: "Más series y menos repeticiones en los básicos, misma intención de velocidad.",
    weeks: 5,
    legs: [4, "4"],
    pushPress: [5, "3"],
    bench: [4, "5"],
    pullUp: [4, "4"],
    ohp: [3, "6"],
    jumps: { cmj: [3, "5"], broad: [4, "3"], box: [3, "4"] },
  },
  {
    name: "Bloque 3: potencia",
    goal: "POWER",
    objective: "Series cortas y pesadas, más saltos. Llegar fresco a los partidos.",
    weeks: 5,
    legs: [4, "3"],
    pushPress: [5, "2"],
    bench: [4, "4"],
    pullUp: [4, "3"],
    ohp: [3, "6"],
    jumps: { cmj: [4, "5"], broad: [4, "3"], box: [4, "3"] },
  },
];

/** Semana de la rutina. withKg: kilos iniciales (solo la primera semana). */
function week(p: Phase, withKg: boolean): SessionDef[] {
  const kg = (v: number) => (withKg ? v : undefined);
  return [
    {
      name: "Piernas: fuerza y potencia",
      weekday: 1,
      color: "blue",
      notes:
        "Martes. Si no puedes, hazla el miércoles en versión corta: saltos, sentadilla y hex 3x3 a RPE 7, sin nórdico ni split squat (al día siguiente tienes club).",
      blocks: [
        {
          key: "calentamiento",
          items: [
            { ex: "planilla:front-monster-walk", sets: 2, reps: "80" },
            { ex: "planilla:deep-squat-spine-rotation", sets: 2, reps: "14" },
            { ex: "planilla:wall-drill-load-lift", sets: 2, reps: "14" },
            { ex: "planilla:a-skip", sets: 2, reps: '30"' },
          ],
        },
        {
          key: "pliometria",
          items: [
            { ex: "planilla:cmj", sets: p.jumps.cmj[0], reps: p.jumps.cmj[1], notes: "Máxima altura, descansa entre saltos." },
            { ex: "planilla:broad-jump", sets: p.jumps.broad[0], reps: p.jumps.broad[1], notes: "Máxima distancia, aterriza estable." },
            { ex: "planilla:salto-cajon", sets: p.jumps.box[0], reps: p.jumps.box[1] },
          ],
        },
        {
          key: "primario",
          items: [
            { ex: "planilla:bb-squat-profunda", sets: p.legs[0], reps: p.legs[1], kg: kg(105), rpe: 8, notes: "Sin pausa: baja controlado y sube lo más rápido posible." },
            { ex: "planilla:bb-hex-deadlift-pause", sets: p.legs[0], reps: p.legs[1], kg: kg(140), rpe: 8, notes: "Sin pausa, explosivo." },
          ],
        },
        {
          key: "secundario",
          items: [
            { ex: "planilla:2db-split-squat", sets: 3, reps: "6 a 8", kg: kg(65), rpe: 8, notes: "Kg totales (2 de 32,5)." },
            { ex: "planilla:nordic-hamstring-ecc", sets: 2, reps: "5" },
            { ex: "planilla:copenhagen-corto", sets: 2, reps: '20"', notes: "Por lado." },
            { ex: "planilla:elevacion-talones", sets: 3, reps: "10", kg: kg(70), rpe: 9 },
          ],
        },
      ],
    },
    {
      name: "Tren superior A: fuerza",
      weekday: 3,
      color: "green",
      notes: "Jueves, al menos 3 horas antes del club.",
      blocks: [
        {
          key: "calentamiento",
          items: [
            { ex: "planilla:swimming-prone", sets: 1, reps: "10", notes: "1,25 kg por mano." },
            { ex: "planilla:shoulder-cars-half-kneeling", sets: 1, reps: "14" },
            { ex: "planilla:shoulder-act-band", sets: 1, reps: "15" },
          ],
        },
        {
          key: "potencia",
          items: [{ ex: "planilla:bb-push-press", sets: p.pushPress[0], reps: p.pushPress[1], kg: kg(50), rpe: 7, notes: "Explosivo." }],
        },
        {
          key: "primario",
          items: [
            { ex: "planilla:bb-bench-press-pause", sets: p.bench[0], reps: p.bench[1], kg: kg(80), rpe: 8 },
            { ex: "planilla:pull-up-lastrado", sets: p.pullUp[0], reps: p.pullUp[1], kg: kg(10), rpe: 8, notes: "Kg = lastre." },
          ],
        },
        {
          key: "secundario",
          items: [
            { ex: "planilla:bb-overhead-press", sets: p.ohp[0], reps: p.ohp[1], kg: kg(35), rpe: 8 },
            { ex: "planilla:bent-over-row", sets: 3, reps: "8", kg: kg(70), rpe: 8 },
          ],
        },
        {
          key: "variabilidad",
          items: [{ ex: "dataset:0334", sets: 4, reps: "12 a 15", rpe: 9, notes: "Hasta la altura del hombro. Elige un peso que te deje 1 repetición." }],
        },
      ],
    },
    {
      name: "Tren superior B: hombro y espalda",
      weekday: 5,
      color: "purple",
      notes: "Sábado. Si el partido es el sábado, hazla el domingo. Si el partido es el domingo, el sábado no hagas piernas.",
      blocks: [
        {
          key: "calentamiento",
          items: [
            { ex: "planilla:hanging-scapular-cars", sets: 1, reps: "10" },
            { ex: "planilla:pull-up-escapular", sets: 1, reps: "10" },
            { ex: "planilla:lat-pull-down", sets: 2, reps: "10", kg: 55 },
          ],
        },
        {
          key: "primario",
          items: [
            { ex: "planilla:lat-pull-down", sets: 3, reps: "6", kg: kg(80), rpe: 9 },
            { ex: "planilla:chest-press-machine", sets: 3, reps: "6", kg: kg(62.5), rpe: 9 },
          ],
        },
        {
          key: "secundario",
          items: [
            { ex: "planilla:pull-over", sets: 3, reps: "10", kg: kg(57.5), rpe: 9 },
            { ex: "planilla:pallof-press-tk", sets: 3, reps: "20", kg: kg(10) },
            { ex: "planilla:2db-seated-arnold-press", sets: 3, reps: "8", kg: kg(40), rpe: 9, notes: "Kg totales (2 de 20)." },
          ],
        },
        {
          key: "variabilidad",
          items: [
            { ex: "planilla:db-single-arm-bench-row", sets: 3, reps: "15 a 20", kg: kg(26), rpe: 9 },
            { ex: "dataset:0178", sets: 4, reps: "15 a 20", rpe: 9, notes: "Hasta la altura del hombro." },
            { ex: "planilla:2db-reverse-fly", sets: 3, reps: "12", kg: kg(20), rpe: 9, notes: "Kg totales (2 de 10)." },
            { ex: "planilla:bb-biceps-scott", sets: 3, reps: "10", kg: kg(30), rpe: 9 },
            { ex: "planilla:triceps-polea", sets: 3, reps: "12", kg: kg(30), rpe: 9 },
          ],
        },
      ],
    },
  ];
}

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : (process.argv[i + 1] ?? "");
}

function defaultStart() {
  const today = todayISO();
  const monday = mondayOf(today);
  return monday === today ? today : addDaysISO(monday, 7);
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  if (!email) throw new Error("Falta --email con la cuenta que va a entrenar");
  const start = arg("inicio") ?? defaultStart();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || mondayOf(start) !== start) throw new Error(`--inicio debe ser un lunes (AAAA-MM-DD): ${start}`);
  const replace = process.argv.includes("--reemplazar");
  const archiveOthers = process.argv.includes("--archivar-anteriores");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.active) throw new Error(`No existe una cuenta activa con el email ${email}`);
    const coachId =
      user.role !== "ATHLETE"
        ? user.id
        : (user.coachId ?? (await prisma.user.findFirst({ where: { orgId: user.orgId, role: "OWNER" } }))?.id ?? user.id);

    const previous = await prisma.program.findFirst({ where: { athleteId: user.id, description: MARKER } });
    if (previous) {
      if (!replace) {
        console.log(`La rutina ya estaba cargada para ${email} ("${previous.name}"). Usa --reemplazar para volver a crearla.`);
        return;
      }
      await prisma.program.delete({ where: { id: previous.id } });
      console.log("Carga anterior eliminada.");
    }

    // Asegura los ejercicios de la biblioteca (idempotente; también corre en cada despliegue).
    await importCatalog(prisma);
    const refs = [...new Set(PHASES.flatMap((p) => week(p, true).flatMap((s) => s.blocks.flatMap((b) => b.items.map((i) => i.ex)))))];
    const found = await prisma.exercise.findMany({
      where: {
        OR: [
          { source: "planilla", sourceId: { in: refs.filter((r) => r.startsWith("planilla:")).map((r) => r.slice(9)) } },
          { source: "exercises-dataset", sourceId: { in: refs.filter((r) => r.startsWith("dataset:")).map((r) => r.slice(8)) } },
        ],
      },
      select: { id: true, source: true, sourceId: true },
    });
    const idByRef = new Map(found.map((e) => [`${e.source === "planilla" ? "planilla" : "dataset"}:${e.sourceId}`, e.id]));
    const missing = refs.filter((r) => !idByRef.has(r));
    if (missing.length) throw new Error(`Faltan ejercicios en la biblioteca: ${missing.join(", ")}`);

    const blockTypes = new Map((await prisma.blockType.findMany({ where: { orgId: user.orgId } })).map((b) => [b.key, b]));
    let weekNumber = 0;

    const program = await prisma.program.create({
      data: {
        orgId: user.orgId,
        coachId,
        athleteId: user.id,
        name: "Fútbol: fuerza, potencia y hombro",
        description: MARKER,
        startDate: fromISODate(start),
        mesocycles: {
          create: PHASES.map((p, pi) => ({
            order: pi,
            name: p.name,
            goal: p.goal,
            notes: p.objective,
            microcycles: {
              create: Array.from({ length: p.weeks }, (_, wi) => {
                weekNumber++;
                return {
                  order: wi,
                  name: `Semana ${weekNumber}`,
                  objective: p.objective,
                  sessions: {
                    create: week(p, weekNumber === 1).map((s, si) => ({
                      order: si,
                      weekday: s.weekday,
                      name: s.name,
                      color: s.color,
                      notes: s.notes,
                      blocks: {
                        create: s.blocks.map((b, bi) => {
                          const type = blockTypes.get(b.key);
                          return {
                            order: bi,
                            blockTypeId: type?.id ?? null,
                            title: type?.name ?? b.key,
                            items: {
                              create: b.items.map((it, ii) => ({
                                order: ii,
                                exerciseId: idByRef.get(it.ex)!,
                                sets: it.sets,
                                repsText: it.reps,
                                ...parseReps(it.reps),
                                loadKg: it.kg ?? null,
                                rpeTarget: it.rpe ?? null,
                                notes: it.notes ?? null,
                              })),
                            },
                          };
                        }),
                      },
                    })),
                  },
                };
              }),
            },
          })),
        },
      },
    });

    const others = await prisma.program.findMany({
      where: { athleteId: user.id, active: true, isTemplate: false, id: { not: program.id } },
      select: { id: true, name: true },
    });
    if (others.length && archiveOthers) {
      await prisma.program.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { active: false } });
      console.log(`Programas archivados: ${others.map((o) => o.name).join(", ")}.`);
    } else if (others.length) {
      console.log(`Ojo: hay otros programas activos (${others.map((o) => o.name).join(", ")}). Sus sesiones también aparecen; usa --archivar-anteriores para archivarlos.`);
    }

    const end = addDaysISO(start, weekNumber * 7 - 1);
    console.log(`Rutina cargada para ${email}: "${program.name}", ${weekNumber} semanas, del ${start} al ${end}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
