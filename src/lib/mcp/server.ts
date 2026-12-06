import "server-only";
import { randomBytes } from "crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { MesocycleGoal, MovementPattern } from "@/generated/prisma/enums";
import { SESSION_COLOR_ORDER, WEEKDAYS } from "@/lib/constants";
import { addDaysISO, fromISODate, mondayOf, toISODate, todayISO } from "@/lib/dates";
import { getUpcomingLoadSuggestions } from "@/lib/load-suggestions";
import { parseReps } from "@/lib/metrics";
import { baseUrl, type McpUser } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";
import { getProgramFull } from "@/lib/queries";
import { computeSchedule } from "@/lib/schedule";

const INSTRUCTIONS = `Plataforma de entrenamiento de fuerza. Actúas como el entrenador que autorizó la conexión, dentro de su centro.

Estructura: programa > mesociclos (bloques de semanas con un objetivo) > semanas > sesiones (un día de la semana) > bloques (calentamiento, pliometría, primario...) > ejercicios prescritos.
- Días: 0 = lunes ... 6 = domingo. La fecha de cada sesión es el lunes de inicio + semana * 7 + día.
- RPE: 10 = no pudo hacer otra repetición, 9 = quedaba 1, 8 = quedaban 2.
- La app calcula la carga sugerida con el último RPE registrado de cada ejercicio. Lo habitual es poner kilos solo en la primera semana y dejar kg vacío después, con el RPE objetivo.
- Los programas activos de un atleta se muestran todos a la vez: al cargar uno nuevo conviene archivar los anteriores.

Para crear un programa: listar_atletas (o crear_atleta si el alumno es nuevo), listar_bloques y buscar_ejercicios para obtener los ids; luego crear_programa. Usa "repetir" en una semana para no repetir el mismo contenido.`;

const COLORS = ["blue", "green", "red", "black", "violet", "slate"] as const;

const itemSchema = z.object({
  ejercicioId: z.string().describe("id que entrega buscar_ejercicios"),
  series: z.number().int().min(1).max(20),
  reps: z.string().trim().max(40).optional().describe('Como lo escribe el entrenador: "5", "6 a 8", "30\\"", "20 m"'),
  kg: z.number().min(0).max(1000).optional().describe("Carga en kg; con peso corporal es el lastre. Omitir para que la app la calcule por RPE"),
  rpe: z.number().min(1).max(10).optional().describe("RPE objetivo"),
  porcentaje1RM: z.number().min(1).max(120).optional(),
  tempo: z.string().trim().max(20).optional(),
  descansoSeg: z.number().int().min(0).max(1800).optional(),
  grupo: z.string().trim().max(3).optional().describe("Superserie: A, B, C"),
  notas: z.string().trim().max(500).optional(),
});

const blockSchema = z.object({
  tipo: z.string().describe("key de listar_bloques, p. ej. primario"),
  titulo: z.string().trim().max(80).optional().describe("Por defecto, el nombre del tipo de bloque"),
  ejercicios: z.array(itemSchema).max(30),
});

const sessionSchema = z.object({
  dia: z.number().int().min(0).max(6).describe("0 = lunes ... 6 = domingo"),
  nombre: z.string().trim().min(1).max(80),
  color: z.enum(COLORS).optional(),
  notas: z.string().trim().max(1000).optional(),
  bloques: z.array(blockSchema).max(12),
});

const weekSchema = z.object({
  nombre: z.string().trim().max(80).optional().describe('Por defecto "Semana N"'),
  objetivo: z.string().trim().max(300).optional(),
  repetir: z.number().int().min(1).max(12).optional().describe("Crea esta semana N veces seguidas (por defecto 1)"),
  sesiones: z.array(sessionSchema).max(7),
});

const mesoSchema = z.object({
  nombre: z.string().trim().min(1).max(80),
  objetivo: z.enum(MesocycleGoal).optional().describe("Por defecto CUSTOM"),
  notas: z.string().trim().max(1000).optional(),
  semanas: z.array(weekSchema).min(1).max(26),
});

type MesoInput = z.infer<typeof mesoSchema>;

/** Minúsculas y sin tildes. */
function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// La biblioteca usa sobre todo nombres en inglés de gimnasio: cada término en español se busca también en inglés.
const SYNONYMS: [string, string[]][] = [
  ["peso muerto", ["deadlift", "rdl"]],
  ["press militar", ["overhead press", "military"]],
  ["press de banca", ["bench press"]],
  ["elevacion lateral", ["lateral raise"]],
  ["elevaciones laterales", ["lateral raise"]],
  ["sentadilla", ["squat"]],
  ["sentadillas", ["squat"]],
  ["zancada", ["lunge"]],
  ["estocada", ["lunge"]],
  ["dominada", ["pull up", "chin up"]],
  ["dominadas", ["pull up", "chin up"]],
  ["jalon", ["pull down"]],
  ["remo", ["row"]],
  ["banca", ["bench"]],
  ["salto", ["jump"]],
  ["saltos", ["jump"]],
  ["talones", ["calf"]],
  ["gemelos", ["calf", "calves"]],
  ["pantorrilla", ["calf", "calves"]],
  ["hombro", ["shoulder", "delts"]],
  ["hombros", ["shoulder", "delts"]],
  ["pecho", ["chest", "pectorals"]],
  ["espalda", ["back", "lats"]],
  ["gluteo", ["glute"]],
  ["gluteos", ["glute"]],
  ["isquiotibiales", ["hamstring"]],
  ["femoral", ["hamstring", "leg curl"]],
  ["cuadriceps", ["quad"]],
  ["nordico", ["nordic"]],
  ["biceps", ["biceps", "curl"]],
  ["triceps", ["triceps"]],
  ["abdominales", ["abs", "crunch"]],
  ["plancha", ["plank"]],
  ["cadera", ["hip"]],
  ["mancuerna", ["db", "dumbbell"]],
  ["mancuernas", ["db", "dumbbell"]],
  ["barra", ["bb", "barbell"]],
  ["polea", ["cable"]],
  ["maquina", ["machine"]],
  ["banda", ["band"]],
  ["unilateral", ["single", "split"]],
];

/** Grupos de búsqueda: cada palabra (o frase conocida) con sus equivalentes; todos los grupos deben aparecer. */
function searchGroups(text: string) {
  let rest = ` ${normalize(text).replace(/\s+/g, " ").trim()} `;
  const groups: string[][] = [];
  for (const [es, en] of SYNONYMS) {
    if (es.includes(" ") && rest.includes(` ${es} `)) {
      groups.push([es, ...en]);
      rest = rest.replace(` ${es} `, " ");
    }
  }
  for (const w of rest.split(" ").filter(Boolean).slice(0, 6)) {
    const syn = SYNONYMS.find(([es]) => es === w)?.[1] ?? [];
    groups.push([w, ...syn]);
  }
  return groups;
}

/** La frase buscada tal cual y traducida, para ordenar primero las coincidencias exactas. */
function phraseVariants(text: string) {
  const q = normalize(text).replace(/\s+/g, " ").trim();
  let translated = ` ${q} `;
  for (const [es, en] of SYNONYMS) translated = translated.replace(` ${es} `, ` ${en[0]} `);
  return [...new Set([q, translated.trim()])];
}

class ToolError extends Error {}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, (_k, v) => (v === null ? undefined : v), 1) }] };
}

function fail(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Ejecuta la herramienta y convierte los errores esperados en una respuesta de error para el agente. */
async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (e) {
    if (e instanceof ToolError) return fail(e.message);
    console.error("[mcp]", e);
    return fail("Error interno al ejecutar la herramienta.");
  }
}

function programUrl(id: string) {
  return `${baseUrl()}/coach/programas/${id}`;
}

function prescriptionText(p: { sets: number; repsText: string | null; loadKg: number | null; rpeTarget: number | null }) {
  return [`${p.sets}x${p.repsText ?? "?"}`, p.loadKg != null ? `${p.loadKg} kg` : null, p.rpeTarget != null ? `RPE ${p.rpeTarget}` : null].filter(Boolean).join(" ");
}

export function createMcpServer(user: McpUser) {
  const orgId = user.orgId;
  const server = new McpServer({ name: "entrenamiento", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  /** Atleta del centro (o el propio entrenador, que también puede tener programa). */
  async function athlete(id: string) {
    const a = await prisma.user.findFirst({ where: { id, orgId, OR: [{ role: "ATHLETE" }, { id: user.id }] }, select: { id: true, name: true } });
    if (!a) throw new ToolError(`Atleta no encontrado: ${id}. Usa listar_atletas.`);
    return a;
  }

  async function ownProgram(id: string) {
    const p = await prisma.program.findFirst({ where: { id, orgId }, select: { id: true, name: true, athleteId: true, active: true, isTemplate: true } });
    if (!p) throw new ToolError(`Programa no encontrado: ${id}. Usa listar_programas.`);
    return p;
  }

  /** Convierte los mesociclos recibidos en datos de creación, validando ejercicios y bloques. */
  async function mesocycleData(mesos: MesoInput[], firstOrder: number, firstWeek: number) {
    const weeks = mesos.reduce((n, m) => n + m.semanas.reduce((k, w) => k + (w.repetir ?? 1), 0), 0);
    if (firstWeek + weeks > 52) throw new ToolError("Un programa puede tener hasta 52 semanas.");
    const items = mesos.flatMap((m) => m.semanas.flatMap((w) => w.sesiones.flatMap((s) => s.bloques.flatMap((b) => b.ejercicios))));
    const ids = [...new Set(items.map((i) => i.ejercicioId))];
    const exercises = await prisma.exercise.findMany({
      where: { id: { in: ids }, archived: false, OR: [{ orgId }, { orgId: null }] },
      select: { id: true },
    });
    const found = new Set(exercises.map((e) => e.id));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length) throw new ToolError(`Ejercicios no encontrados: ${missing.join(", ")}. Usa buscar_ejercicios para obtener los ids.`);
    const types = new Map((await prisma.blockType.findMany({ where: { orgId, archived: false } })).map((t) => [t.key, t]));
    const badTypes = [...new Set(mesos.flatMap((m) => m.semanas.flatMap((w) => w.sesiones.flatMap((s) => s.bloques.map((b) => b.tipo)))))].filter((k) => !types.has(k));
    if (badTypes.length) throw new ToolError(`Tipos de bloque desconocidos: ${badTypes.join(", ")}. Válidos: ${[...types.keys()].join(", ")}.`);

    let week = firstWeek;
    let sessions = 0;
    const data = mesos.map((m, mi) => {
      const micros: Prisma.MicrocycleCreateWithoutMesocycleInput[] = [];
      for (const w of m.semanas) {
        for (let r = 0; r < (w.repetir ?? 1); r++) {
          week++;
          sessions += w.sesiones.length;
          micros.push({
            order: micros.length,
            name: w.nombre && (w.repetir ?? 1) === 1 ? w.nombre : `Semana ${week}`,
            objective: w.objetivo ?? null,
            sessions: {
              create: w.sesiones.map((s, si) => ({
                order: si,
                weekday: s.dia,
                name: s.nombre,
                color: s.color ?? SESSION_COLOR_ORDER[si % SESSION_COLOR_ORDER.length],
                notes: s.notas ?? null,
                blocks: {
                  create: s.bloques.map((b, bi) => {
                    const type = types.get(b.tipo)!;
                    return {
                      order: bi,
                      blockTypeId: type.id,
                      title: b.titulo || type.name,
                      items: {
                        create: b.ejercicios.map((it, ii) => ({
                          order: ii,
                          exerciseId: it.ejercicioId,
                          group: it.grupo || null,
                          sets: it.series,
                          repsText: it.reps || null,
                          ...parseReps(it.reps),
                          loadKg: it.kg ?? null,
                          loadPct: it.porcentaje1RM ?? null,
                          rpeTarget: it.rpe ?? null,
                          tempo: it.tempo || null,
                          restSec: it.descansoSeg ?? null,
                          notes: it.notas || null,
                        })),
                      },
                    };
                  }),
                },
              })),
            },
          });
        }
      }
      return {
        order: firstOrder + mi,
        name: m.nombre,
        goal: m.objetivo ?? "CUSTOM",
        notes: m.notas ?? null,
        microcycles: { create: micros },
      } satisfies Prisma.MesocycleCreateWithoutProgramInput;
    });
    if (sessions > 400 || items.length > 6000) throw new ToolError("El programa es demasiado grande para cargarlo de una vez.");
    return { data, weeks, sessions };
  }

  server.registerTool(
    "listar_atletas",
    {
      title: "Listar atletas",
      description: "Atletas del centro (incluye al propio entrenador) con sus programas activos.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const users = await prisma.user.findMany({
          where: { orgId, active: true, OR: [{ role: "ATHLETE" }, { id: user.id }] },
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            email: true,
            bodyWeightKg: true,
            programs: { where: { active: true, isTemplate: false }, select: { id: true, name: true, startDate: true } },
          },
        });
        return users.map((u) => ({
          id: u.id,
          nombre: u.name,
          email: u.email,
          esUsted: u.id === user.id,
          pesoKg: u.bodyWeightKg,
          programasActivos: u.programs.map((p) => ({ id: p.id, nombre: p.name, inicio: p.startDate ? toISODate(p.startDate) : null })),
        }));
      }),
  );

  server.registerTool(
    "crear_atleta",
    {
      title: "Crear atleta",
      description:
        "Agrega un atleta al centro, a cargo de este entrenador. Devuelve su link de acceso: con email, el link lleva a crear su contraseña; sin email, da acceso directo sin contraseña.",
      inputSchema: {
        nombre: z.string().trim().min(2).max(80),
        email: z.email().trim().toLowerCase().optional(),
        pesoKg: z.number().positive().max(400).optional(),
        notas: z.string().trim().max(2000).optional(),
      },
    },
    ({ nombre, email, pesoKg, notas }) =>
      run(async () => {
        const same = await prisma.user.findFirst({
          where: { orgId, role: "ATHLETE", name: { equals: nombre, mode: "insensitive" } },
          select: { id: true, active: true },
        });
        if (same) throw new ToolError(`Ya existe un atleta llamado ${nombre} (id ${same.id}${same.active ? "" : ", desactivado"}).`);
        if (email && (await prisma.user.findUnique({ where: { email } }))) throw new ToolError("Ya existe una cuenta con ese email.");
        const accessToken = randomBytes(24).toString("base64url");
        const a = await prisma.user.create({
          data: {
            name: nombre,
            email: email ?? null,
            role: "ATHLETE",
            orgId,
            coachId: user.id,
            accessMode: email ? "LOGIN" : "OPEN",
            accessToken,
            bodyWeightKg: pesoKg ?? null,
            notes: notas ?? null,
          },
        });
        return {
          id: a.id,
          nombre: a.name,
          acceso: email ? "con contraseña (el link lleva a crearla)" : "link directo, sin contraseña",
          link: `${baseUrl()}/r/${accessToken}`,
          ficha: `${baseUrl()}/coach/atletas/${a.id}`,
        };
      }),
  );

  server.registerTool(
    "listar_bloques",
    {
      title: "Listar tipos de bloque",
      description: "Tipos de bloque de sesión del centro. Su key se usa en crear_programa.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const types = await prisma.blockType.findMany({ where: { orgId, archived: false }, orderBy: { order: "asc" }, select: { key: true, name: true } });
        return types.map((t) => ({ key: t.key, nombre: t.name }));
      }),
  );

  server.registerTool(
    "buscar_ejercicios",
    {
      title: "Buscar ejercicios",
      description:
        "Busca en la biblioteca de ejercicios (propios del centro, planilla y catálogo base) por nombre, músculo o equipamiento. Los nombres están casi todos en inglés de gimnasio (BB = barra, DB = mancuerna, KB = kettlebell); los términos comunes en español se traducen solos. Cada palabra debe aparecer.",
      inputSchema: {
        texto: z.string().trim().max(80).optional().describe('Ej.: "sentadilla", "lateral raise", "mancuerna"'),
        patron: z.enum(MovementPattern).optional(),
        limite: z.number().int().min(1).max(50).optional().describe("Por defecto 20"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ texto, patron, limite }) =>
      run(async () => {
        const groups = searchGroups(texto ?? "");
        const field = (w: string) => [
          { name: { contains: w, mode: "insensitive" as const } },
          { nameEn: { contains: w, mode: "insensitive" as const } },
          { targetMuscle: { contains: w, mode: "insensitive" as const } },
          { equipment: { has: w } },
        ];
        const candidates = await prisma.exercise.findMany({
          where: {
            archived: false,
            OR: [{ orgId }, { orgId: null }],
            AND: [...groups.map((g) => ({ OR: g.flatMap(field) })), patron ? { pattern: patron } : {}],
          },
          orderBy: [{ priority: "desc" }, { name: "asc" }],
          take: 200,
          select: { id: true, name: true, nameEn: true, pattern: true, loadType: true, equipment: true, targetMuscle: true, defaultBlockKey: true, unilateral: true, source: true, priority: true },
        });
        // Primero los que tienen la frase completa en el nombre, luego los propios y de la planilla, luego los nombres cortos.
        const phrases = groups.length > 1 ? phraseVariants(texto ?? "") : [];
        const hit = (e: (typeof candidates)[number]) => phrases.some((p) => normalize(`${e.name} ${e.nameEn ?? ""}`).includes(p));
        const exercises = candidates
          .map((e) => ({ e, hit: hit(e) }))
          .sort((a, b) => Number(b.hit) - Number(a.hit) || b.e.priority - a.e.priority || a.e.name.length - b.e.name.length)
          .slice(0, limite ?? 20)
          .map((x) => x.e);
        return exercises.map((e) => ({
          id: e.id,
          nombre: e.name,
          nombreEn: e.nameEn,
          patron: e.pattern,
          tipoCarga: e.loadType,
          equipamiento: e.equipment.length ? e.equipment : null,
          musculo: e.targetMuscle,
          bloqueSugerido: e.defaultBlockKey,
          unilateral: e.unilateral || null,
          origen: e.source,
        }));
      }),
  );

  server.registerTool(
    "listar_programas",
    {
      title: "Listar programas",
      description: "Programas del centro, por defecto solo los activos y sin plantillas.",
      inputSchema: {
        atletaId: z.string().optional(),
        incluirArchivados: z.boolean().optional(),
        plantillas: z.boolean().optional().describe("true: solo plantillas"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, incluirArchivados, plantillas }) =>
      run(async () => {
        if (atletaId) await athlete(atletaId);
        const programs = await prisma.program.findMany({
          where: { orgId, isTemplate: !!plantillas, ...(atletaId ? { athleteId: atletaId } : {}), ...(incluirArchivados ? {} : { active: true }) },
          orderBy: [{ active: "desc" }, { startDate: "desc" }, { createdAt: "desc" }],
          take: 100,
          select: {
            id: true,
            name: true,
            active: true,
            startDate: true,
            athlete: { select: { id: true, name: true } },
            mesocycles: { select: { _count: { select: { microcycles: true } } } },
          },
        });
        return programs.map((p) => {
          const weeks = p.mesocycles.reduce((n, m) => n + m._count.microcycles, 0);
          const start = p.startDate ? toISODate(p.startDate) : null;
          return {
            id: p.id,
            nombre: p.name,
            atleta: p.athlete ? { id: p.athlete.id, nombre: p.athlete.name } : null,
            activo: p.active,
            inicio: start,
            fin: start && weeks ? addDaysISO(start, weeks * 7 - 1) : null,
            semanas: weeks,
            url: programUrl(p.id),
          };
        });
      }),
  );

  server.registerTool(
    "ver_programa",
    {
      title: "Ver programa",
      description: "Detalle de un programa: mesociclos, semanas con fecha, sesiones, bloques y ejercicios prescritos.",
      inputSchema: {
        programaId: z.string(),
        desdeSemana: z.number().int().min(1).optional().describe("Primera semana a mostrar (1 = primera)"),
        hastaSemana: z.number().int().min(1).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ programaId, desdeSemana, hastaSemana }) =>
      run(async () => {
        const program = await getProgramFull(programaId, orgId);
        if (!program) throw new ToolError(`Programa no encontrado: ${programaId}`);
        const { bySession, byMicrocycle, totalWeeks } = computeSchedule(program);
        const from = (desdeSemana ?? 1) - 1;
        const to = (hastaSemana ?? totalWeeks) - 1;
        return {
          id: program.id,
          nombre: program.name,
          descripcion: program.description,
          atleta: program.athlete ? { id: program.athlete.id, nombre: program.athlete.name } : null,
          activo: program.active,
          plantilla: program.isTemplate || null,
          inicio: program.startDate ? toISODate(program.startDate) : null,
          semanas: totalWeeks,
          url: programUrl(program.id),
          mesociclos: program.mesocycles
            .map((m) => ({
              id: m.id,
              nombre: m.name,
              objetivo: m.goal,
              notas: m.notes,
              semanas: m.microcycles
                .filter((mc) => {
                  const i = byMicrocycle.get(mc.id)!.weekIndex;
                  return i >= from && i <= to;
                })
                .map((mc) => ({
                  numero: byMicrocycle.get(mc.id)!.weekIndex + 1,
                  nombre: mc.name,
                  objetivo: mc.objective,
                  sesiones: mc.sessions.map((s) => ({
                    dia: WEEKDAYS[s.weekday],
                    fecha: bySession.get(s.id)?.date,
                    nombre: s.name,
                    notas: s.notes,
                    bloques: s.blocks.map((b) => ({
                      titulo: b.title,
                      ejercicios: b.items.map((i) => ({
                        ejercicioId: i.exerciseId,
                        nombre: i.exercise.name,
                        grupo: i.group,
                        prescrito: prescriptionText(i),
                        pct1RM: i.loadPct,
                        tempo: i.tempo,
                        descansoSeg: i.restSec,
                        notas: i.notes,
                      })),
                    })),
                  })),
                })),
            }))
            .filter((m) => m.semanas.length),
        };
      }),
  );

  server.registerTool(
    "crear_programa",
    {
      title: "Crear programa",
      description:
        "Crea un programa completo para un atleta (o una plantilla si no se indica atleta). Valida ejercicios y bloques antes de guardar; si algo falla no se guarda nada.",
      inputSchema: {
        atletaId: z.string().optional().describe("id de listar_atletas; omitir para crear una plantilla"),
        nombre: z.string().trim().min(2).max(120),
        descripcion: z.string().trim().max(2000).optional(),
        inicio: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Lunes de la primera semana (AAAA-MM-DD). Obligatorio con atleta"),
        archivarAnteriores: z.boolean().optional().describe("Archiva los otros programas activos del atleta"),
        mesociclos: z.array(mesoSchema).min(1).max(12),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    ({ atletaId, nombre, descripcion, inicio, archivarAnteriores, mesociclos }) =>
      run(async () => {
        if (atletaId) await athlete(atletaId);
        if (atletaId && !inicio) throw new ToolError("Falta inicio: el lunes de la primera semana (AAAA-MM-DD).");
        if (inicio && mondayOf(inicio) !== inicio) throw new ToolError(`inicio debe ser un lunes; el lunes de esa semana es ${mondayOf(inicio)}.`);
        const { data, weeks, sessions } = await mesocycleData(mesociclos, 0, 0);
        const program = await prisma.program.create({
          data: {
            orgId,
            coachId: user.id,
            athleteId: atletaId ?? null,
            isTemplate: !atletaId,
            name: nombre,
            description: descripcion ?? null,
            startDate: atletaId && inicio ? fromISODate(inicio) : null,
            mesocycles: { create: data },
          },
        });
        let archived: string[] = [];
        let others: string[] = [];
        if (atletaId) {
          const rest = await prisma.program.findMany({
            where: { orgId, athleteId: atletaId, active: true, isTemplate: false, id: { not: program.id } },
            select: { id: true, name: true },
          });
          if (archivarAnteriores && rest.length) {
            await prisma.program.updateMany({ where: { id: { in: rest.map((r) => r.id) } }, data: { active: false } });
            archived = rest.map((r) => r.name);
          } else others = rest.map((r) => r.name);
        }
        return {
          programaId: program.id,
          url: programUrl(program.id),
          semanas: weeks,
          sesiones: sessions,
          desde: atletaId ? inicio : null,
          hasta: atletaId && inicio ? addDaysISO(inicio, weeks * 7 - 1) : null,
          archivados: archived.length ? archived : null,
          aviso: others.length ? `El atleta tiene otros programas activos (${others.join(", ")}); sus sesiones también se muestran.` : null,
        };
      }),
  );

  server.registerTool(
    "agregar_semanas",
    {
      title: "Agregar semanas a un programa",
      description: "Agrega uno o más mesociclos al final de un programa existente. Las semanas nuevas siguen a la última.",
      inputSchema: {
        programaId: z.string(),
        mesociclos: z.array(mesoSchema).min(1).max(12),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    ({ programaId, mesociclos }) =>
      run(async () => {
        await ownProgram(programaId);
        const existing = await prisma.mesocycle.findMany({ where: { programId: programaId }, select: { order: true, _count: { select: { microcycles: true } } } });
        const lastOrder = existing.reduce((n, m) => Math.max(n, m.order), -1);
        const weeksBefore = existing.reduce((n, m) => n + m._count.microcycles, 0);
        const { data, weeks, sessions } = await mesocycleData(mesociclos, lastOrder + 1, weeksBefore);
        await prisma.program.update({ where: { id: programaId }, data: { mesocycles: { create: data } } });
        return { programaId, url: programUrl(programaId), semanasAgregadas: weeks, sesiones: sessions, semanasTotales: weeksBefore + weeks };
      }),
  );

  server.registerTool(
    "archivar_programa",
    {
      title: "Archivar o reactivar un programa",
      description: "Un programa archivado deja de mostrarse al atleta; no se borra nada y se puede reactivar.",
      inputSchema: {
        programaId: z.string(),
        activo: z.boolean().describe("false archiva, true reactiva"),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ programaId, activo }) =>
      run(async () => {
        const p = await ownProgram(programaId);
        await prisma.program.update({ where: { id: p.id }, data: { active: activo } });
        return { programaId: p.id, nombre: p.name, activo };
      }),
  );

  server.registerTool(
    "ver_registros",
    {
      title: "Ver registros de entrenamiento",
      description: "Lo que el atleta registró: series hechas (kg x reps), RPE por ejercicio, RPE de la sesión y comentarios.",
      inputSchema: {
        atletaId: z.string(),
        dias: z.number().int().min(1).max(365).optional().describe("Días hacia atrás, por defecto 28"),
        ejercicioId: z.string().optional().describe("Solo este ejercicio"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, dias, ejercicioId }) =>
      run(async () => {
        await athlete(atletaId);
        const from = fromISODate(addDaysISO(todayISO(), -(dias ?? 28)));
        const logs = await prisma.workoutLog.findMany({
          where: { athleteId: atletaId, date: { gte: from } },
          orderBy: { date: "desc" },
          take: 100,
          select: {
            date: true,
            completedAt: true,
            sessionRpe: true,
            durationMin: true,
            comment: true,
            session: { select: { name: true } },
            sets: { where: { done: true }, orderBy: { setNumber: "asc" }, select: { prescriptionId: true, reps: true, loadKg: true, seconds: true, rpe: true } },
            exerciseLogs: { select: { prescriptionId: true, rpe: true } },
          },
        });
        const ids = [...new Set(logs.flatMap((l) => [...l.sets.map((s) => s.prescriptionId), ...l.exerciseLogs.map((e) => e.prescriptionId)]))];
        const prescriptions = new Map(
          (
            await prisma.prescription.findMany({
              where: { id: { in: ids } },
              select: { id: true, order: true, sets: true, repsText: true, loadKg: true, rpeTarget: true, exercise: { select: { id: true, name: true } }, block: { select: { order: true } } },
            })
          ).map((p) => [p.id, p]),
        );
        return logs
          .map((l) => {
            const rpe = new Map(l.exerciseLogs.map((e) => [e.prescriptionId, e.rpe]));
            const pids = [...new Set([...l.sets.map((s) => s.prescriptionId), ...rpe.keys()])]
              .map((id) => prescriptions.get(id)!)
              .filter((p) => p && (!ejercicioId || p.exercise.id === ejercicioId))
              .sort((a, b) => a.block.order - b.block.order || a.order - b.order);
            return {
              fecha: toISODate(l.date),
              sesion: l.session.name,
              completada: !!l.completedAt,
              rpeSesion: l.sessionRpe,
              minutos: l.durationMin,
              comentario: l.comment,
              ejercicios: pids.map((p) => {
                const sets = l.sets.filter((s) => s.prescriptionId === p.id);
                const setRpe = sets.reduce<number | null>((m, s) => (s.rpe != null && (m == null || s.rpe > m) ? s.rpe : m), null);
                return {
                  ejercicioId: p.exercise.id,
                  nombre: p.exercise.name,
                  prescrito: prescriptionText(p),
                  series: sets.map((s) => (s.seconds != null ? `${s.seconds}"` : `${s.loadKg ?? "-"}x${s.reps ?? "-"}`)),
                  rpe: rpe.get(p.id) ?? setRpe,
                };
              }),
            };
          })
          .filter((l) => !ejercicioId || l.ejercicios.length);
      }),
  );

  server.registerTool(
    "cargas_sugeridas",
    {
      title: "Cargas sugeridas",
      description: "Próximas sesiones del atleta con la carga que sugiere la app para cada ejercicio, calculada con el último RPE registrado.",
      inputSchema: {
        atletaId: z.string(),
        sesiones: z.number().int().min(1).max(12).optional().describe("Por defecto 4"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, sesiones }) =>
      run(async () => {
        await athlete(atletaId);
        const upcoming = await getUpcomingLoadSuggestions(atletaId, sesiones ?? 4);
        return upcoming.map((s) => ({
          fecha: s.date,
          sesion: s.name,
          semana: s.microcycleName,
          ejercicios: s.items.map((i) => ({
            nombre: i.exercise,
            prescrito: prescriptionText(i),
            sugeridoKg: i.suggestion?.kg,
            referencia: i.suggestion
              ? `${i.suggestion.reference.kg} kg x ${i.suggestion.reference.reps} a RPE ${i.suggestion.reference.rpe} (${i.suggestion.reference.date})`
              : null,
            confianza: i.suggestion?.confidence,
          })),
        }));
      }),
  );

  return server;
}
