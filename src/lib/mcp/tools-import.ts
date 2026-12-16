import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SESSION_COLOR_ORDER } from "@/lib/constants";
import { addDaysISO, fromISODate, mondayOf, toISODate } from "@/lib/dates";
import { autoAssignBase } from "@/lib/exercise-bases";
import { parseReps } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";
import { type Ctx, isoDate, programUrl, ToolError } from "@/lib/mcp/shared";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const DEFAULT_PROGRAM = "Histórico (planilla)";

/** Clave para comparar nombres de ejercicio: minúsculas, sin tildes, comillas unificadas y espacios simples. */
export function exerciseKey(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[“”″]|''|[’´`']/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

type SetDone = { reps: number | null; kg: number | null };

const GROUP_RE = /^(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?|\?)(?:\s*@\s*(\d+(?:[.,]\d+)?))?$/i;

/** "3x7@100", "8@90, 8@81", "1x10", "3x?@40" -> series hechas. */
export function parseSetsText(text: string): SetDone[] | null {
  const out: SetDone[] = [];
  for (const raw of text.split(",")) {
    const g = raw.trim();
    if (!g) continue;
    const m = GROUP_RE.exec(g);
    if (!m) return null;
    const count = m[1] ? Number(m[1]) : 1;
    const reps = m[2] === "?" ? null : Math.round(Number(m[2].replace(",", ".")));
    const kg = m[3] ? Number(m[3].replace(",", ".")) : null;
    if (count < 1 || count > 30) return null;
    for (let i = 0; i < count; i++) out.push({ reps, kg });
  }
  return out.length ? out : null;
}

type ParsedExercise = { name: string; key: string; sets: SetDone[]; setsText: string | null; rpe: number | null; notes: string | null };

/** "Nombre | 3x7@100 | rpe 8 | nota libre" */
function parseExerciseLine(line: string, where: string): ParsedExercise {
  const parts = line.split("|").map((p) => p.trim());
  const name = parts[0];
  if (!name) throw new ToolError(`${where}: falta el nombre del ejercicio en "${line}".`);
  let sets: SetDone[] = [];
  let setsText: string | null = null;
  let rpe: number | null = null;
  const notes: string[] = [];
  parts.slice(1).forEach((p, i) => {
    if (!p) return;
    const r = /^rpe\s*(\d+(?:[.,]\d+)?)$/i.exec(p);
    if (r) {
      rpe = Number(r[1].replace(",", "."));
      if (rpe < 1 || rpe > 10) throw new ToolError(`${where}: RPE fuera de rango en "${line}".`);
      return;
    }
    if (i === 0) {
      const parsed = parseSetsText(p);
      if (!parsed) throw new ToolError(`${where}: series ilegibles "${p}" en "${line}". Usa 3x7@100 o 8@90, 8@81.`);
      sets = parsed;
      setsText = p;
      return;
    }
    notes.push(p);
  });
  return { name, key: exerciseKey(name), sets, setsText, rpe, notes: notes.join(" · ") || null };
}

/** Lo que se prescribe a partir de lo hecho: series, reps ("7" o "8, 8, 6") y kg si fue el mismo en todas. */
function prescriptionFrom(e: ParsedExercise) {
  const reps = e.sets.map((s) => s.reps);
  const same = reps.every((r) => r === reps[0]);
  const repsText = reps[0] == null && same ? null : same ? String(reps[0]) : reps.map((r) => r ?? "?").join(", ");
  const kgs = e.sets.map((s) => s.kg);
  const loadKg = kgs.length && kgs.every((k) => k === kgs[0]) ? kgs[0] : null;
  return { sets: Math.max(1, e.sets.length), repsText, ...parseReps(repsText), loadKg };
}

const sessionInput = z.object({
  fecha: isoDate,
  nombre: z.string().trim().min(1).max(80),
  bienestar: z
    .array(z.number().int().min(1).max(7))
    .length(6)
    .optional()
    .describe("Regeneración 1 (bien) a 7 (mal): tiempo de sueño, calidad del sueño, descanso, dolor, estrés, alimentación"),
  comentario: z.string().trim().max(2000).optional(),
  bloques: z
    .array(
      z.object({
        tipo: z.string().optional().describe("key de listar_bloques; si no coincide queda sin tipo, con su título"),
        titulo: z.string().trim().min(1).max(80),
        ejercicios: z
          .array(z.string().trim().min(1).max(400))
          .max(40)
          .describe('Una línea por ejercicio: "Nombre | series | rpe 8 | nota". Series: 3x7@100 (3 de 7 reps con 100 kg), 8@90, 8@81 (serie a serie), 1x10, 3x?@40 (reps sin anotar).'),
      }),
    )
    .max(15),
});

export function registerImportTools({ server, user, orgId, run, athlete }: Ctx) {
  server.registerTool(
    "importar_historial",
    {
      title: "Importar historial de entrenamientos",
      description:
        "Carga entrenamientos ya hechos (por ejemplo, desde una planilla) como registros completados del atleta, para que cuenten en su progreso. " +
        "Se guardan en un programa archivado (por defecto \"Histórico (planilla)\"), con una semana por cada semana real y un mesociclo por mes; se puede llamar varias veces en orden cronológico para cargar por partes. " +
        "Los ejercicios se buscan por nombre exacto en la biblioteca (sin distinguir mayúsculas, tildes ni tipo de comillas). " +
        "Se omiten las sesiones ya importadas (misma fecha y nombre) y los días en que el atleta ya tiene un registro en otro programa. " +
        "Con simular no guarda nada y dice qué ejercicios faltan; sin crearEjercicios, si falta alguno no se guarda nada.",
      inputSchema: {
        atletaId: z.string(),
        programa: z.string().trim().min(2).max(120).optional().describe(`Nombre del programa histórico; por defecto "${DEFAULT_PROGRAM}"`),
        simular: z.boolean().optional().describe("Solo revisa: no guarda nada"),
        crearEjercicios: z.boolean().optional().describe("Crea en la biblioteca del centro los ejercicios que no existan"),
        sesiones: z.array(sessionInput).min(1).max(60),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ atletaId, programa, simular, crearEjercicios, sesiones }) =>
      run(async () => {
        await athlete(atletaId);
        const name = programa ?? DEFAULT_PROGRAM;

        // 1) Leer y validar todo antes de tocar la base.
        const parsed = sesiones.map((s, si) => ({
          ...s,
          bloques: s.bloques.map((b, bi) => ({
            ...b,
            items: b.ejercicios.map((line, ei) => parseExerciseLine(line, `Sesión ${s.fecha} (${si + 1}), bloque ${bi + 1}, ejercicio ${ei + 1}`)),
          })),
        }));
        const sorted = [...parsed].sort((a, b) => a.fecha.localeCompare(b.fecha));

        // 2) Ejercicios: propios del centro primero, luego la biblioteca global por prioridad.
        const library = await prisma.exercise.findMany({
          where: { archived: false, OR: [{ orgId }, { orgId: null }] },
          select: { id: true, name: true, orgId: true, priority: true },
        });
        const byKey = new Map<string, { id: string; name: string; rank: number }>();
        for (const e of library) {
          const rank = (e.orgId ? 10 : 0) + e.priority;
          const k = exerciseKey(e.name);
          const cur = byKey.get(k);
          if (!cur || rank > cur.rank) byKey.set(k, { id: e.id, name: e.name, rank });
        }
        const missing = new Map<string, { name: string; withKg: boolean }>();
        for (const s of parsed)
          for (const b of s.bloques)
            for (const it of b.items) {
              if (byKey.has(it.key)) continue;
              const m = missing.get(it.key) ?? { name: it.name, withKg: false };
              m.withKg ||= it.sets.some((x) => x.kg != null);
              missing.set(it.key, m);
            }

        // 3) Programa histórico y omisiones.
        const program = await prisma.program.findFirst({
          where: { orgId, athleteId: atletaId, isTemplate: false, name },
          select: {
            id: true,
            startDate: true,
            mesocycles: {
              orderBy: { order: "asc" },
              select: { id: true, name: true, order: true, microcycles: { orderBy: { order: "asc" }, select: { id: true, sessions: { select: { weekday: true, name: true } } } } },
            },
          },
        });
        const start = program?.startDate ? toISODate(program.startDate) : mondayOf(sorted[0].fecha);
        if (sorted[0].fecha < start)
          throw new ToolError(`El programa "${name}" parte el ${start}; importa en orden cronológico (la primera sesión enviada es del ${sorted[0].fecha}).`);
        const weeks = program?.mesocycles.flatMap((m) => m.microcycles.map((mc) => ({ ...mc, mesocycleId: m.id }))) ?? [];
        const weekIndex = (fecha: string) => Math.round((fromISODate(mondayOf(fecha)).getTime() - fromISODate(start).getTime()) / (7 * 86400000));
        const weekday = (fecha: string) => (fromISODate(fecha).getUTCDay() + 6) % 7;

        const otherLogs = await prisma.workoutLog.findMany({
          where: {
            athleteId: atletaId,
            date: { in: [...new Set(sorted.map((s) => fromISODate(s.fecha)))] },
            ...(program ? { session: { microcycle: { mesocycle: { programId: { not: program.id } } } } } : {}),
          },
          select: { date: true },
        });
        const busy = new Set(otherLogs.map((w) => toISODate(w.date)));
        const skipped: { fecha: string; nombre: string; motivo: string }[] = [];
        const seen = new Set<string>();
        const toImport = sorted.filter((s) => {
          const tag = `${s.fecha}|${s.nombre.toLowerCase()}`;
          const existing = weeks[weekIndex(s.fecha)]?.sessions.some((x) => x.weekday === weekday(s.fecha) && x.name.toLowerCase() === s.nombre.toLowerCase());
          let motivo: string | null = null;
          if (existing) motivo = "ya importada";
          else if (seen.has(tag)) motivo = "repetida en este envío";
          else if (busy.has(s.fecha)) motivo = "ese día ya hay un registro en otro programa";
          seen.add(tag);
          if (motivo) skipped.push({ fecha: s.fecha, nombre: s.nombre, motivo });
          return !motivo;
        });

        const summary = {
          programa: name,
          inicio: start,
          sesionesNuevas: toImport.length,
          omitidas: skipped.length ? skipped : undefined,
          ejerciciosEncontrados: new Set(parsed.flatMap((s) => s.bloques.flatMap((b) => b.items.map((i) => i.key))).filter((k) => byKey.has(k))).size,
          ejerciciosFaltantes: missing.size ? [...missing.values()].map((m) => m.name) : undefined,
        };
        if (simular) return { simulacion: true, ...summary };
        if (missing.size && !crearEjercicios)
          throw new ToolError(
            `Faltan ${missing.size} ejercicios en la biblioteca (no se guardó nada): ${[...missing.values()].map((m) => m.name).join("; ")}. ` +
              "Corrige los nombres o vuelve a llamar con crearEjercicios.",
          );
        if (!toImport.length) return summary;

        const types = new Map(
          (await prisma.blockType.findMany({ where: { orgId, archived: false }, select: { id: true, key: true } })).map((t) => [t.key, t.id]),
        );

        // 4) Guardar todo en una transacción.
        const created: { id: string; name: string }[] = [];
        const result = await prisma.$transaction(
          async (tx) => {
            for (const [key, m] of missing) {
              const ex = await tx.exercise.create({
                data: { orgId, source: "custom", name: m.name, loadType: m.withKg ? "EXTERNAL" : "BODYWEIGHT" },
                select: { id: true, name: true },
              });
              byKey.set(key, { id: ex.id, name: ex.name, rank: 99 });
              created.push(ex);
            }

            const programId =
              program?.id ??
              (
                await tx.program.create({
                  data: {
                    orgId,
                    coachId: user.id,
                    athleteId: atletaId,
                    name,
                    description: "Entrenamientos ya hechos, importados con importar_historial. Archivado: no aparece en la rutina del atleta, pero cuenta en su progreso.",
                    startDate: fromISODate(start),
                    active: false,
                  },
                  select: { id: true },
                })
              ).id;

            // Semanas que faltan hasta la última sesión, agrupadas por mes en mesociclos.
            const mesos = program?.mesocycles.map((m) => ({ id: m.id, name: m.name, order: m.order, count: m.microcycles.length })) ?? [];
            const lastWeek = Math.max(...toImport.map((s) => weekIndex(s.fecha)));
            for (let w = weeks.length; w <= lastWeek; w++) {
              const monday = addDaysISO(start, w * 7);
              const d = fromISODate(monday);
              const mesoName = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
              let meso = mesos.at(-1);
              if (!meso || meso.name !== mesoName) {
                const created = await tx.mesocycle.create({ data: { programId, order: (meso?.order ?? -1) + 1, name: mesoName }, select: { id: true } });
                meso = { id: created.id, name: mesoName, order: (meso?.order ?? -1) + 1, count: 0 };
                mesos.push(meso);
              }
              const mc = await tx.microcycle.create({
                data: { mesocycleId: meso.id, order: meso.count, name: `Semana del ${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}` },
                select: { id: true },
              });
              meso.count++;
              weeks.push({ id: mc.id, sessions: [], mesocycleId: meso.id });
            }

            let sets = 0;
            let checkins = 0;
            for (const s of toImport) {
              const week = weeks[weekIndex(s.fecha)];
              const order = week.sessions.length;
              const session = await tx.trainingSession.create({
                data: {
                  microcycleId: week.id,
                  order,
                  weekday: weekday(s.fecha),
                  name: s.nombre,
                  color: SESSION_COLOR_ORDER[order % SESSION_COLOR_ORDER.length],
                  blocks: {
                    create: s.bloques.map((b, bi) => ({
                      order: bi,
                      title: b.titulo,
                      blockTypeId: (b.tipo && types.get(b.tipo)) || null,
                      items: {
                        create: b.items.map((it, ii) => ({ order: ii, exerciseId: byKey.get(it.key)!.id, notes: it.notes, ...prescriptionFrom(it) })),
                      },
                    })),
                  },
                },
                select: { id: true, blocks: { orderBy: { order: "asc" }, select: { items: { orderBy: { order: "asc" }, select: { id: true } } } } },
              });
              week.sessions.push({ weekday: weekday(s.fecha), name: s.nombre });

              const at = new Date(`${s.fecha}T12:00:00.000Z`);
              const workout = await tx.workoutLog.create({
                data: { sessionId: session.id, athleteId: atletaId, date: fromISODate(s.fecha), startedAt: at, completedAt: at, comment: s.comentario || null },
                select: { id: true },
              });
              const setRows: { workoutLogId: string; prescriptionId: string; setNumber: number; reps: number | null; loadKg: number | null; done: boolean }[] = [];
              const rpeRows: { workoutLogId: string; prescriptionId: string; rpe: number }[] = [];
              s.bloques.forEach((b, bi) =>
                b.items.forEach((it, ii) => {
                  const prescriptionId = session.blocks[bi].items[ii].id;
                  it.sets.forEach((x, n) => setRows.push({ workoutLogId: workout.id, prescriptionId, setNumber: n + 1, reps: x.reps, loadKg: x.kg, done: true }));
                  if (it.rpe != null) rpeRows.push({ workoutLogId: workout.id, prescriptionId, rpe: it.rpe });
                }),
              );
              if (setRows.length) await tx.setLog.createMany({ data: setRows });
              if (rpeRows.length) await tx.exerciseLog.createMany({ data: rpeRows });
              sets += setRows.length;
              if (s.bienestar) {
                const [sleepTime, sleepQuality, rest, pain, stress, nutrition] = s.bienestar;
                await tx.wellnessCheckin.create({
                  data: { athleteId: atletaId, sessionId: session.id, date: fromISODate(s.fecha), sleepTime, sleepQuality, rest, pain, stress, nutrition, total: s.bienestar.reduce((a, v) => a + v, 0) },
                });
                checkins++;
              }
            }
            return { programId, sets, checkins };
          },
          { timeout: 120_000, maxWait: 10_000 },
        );

        // Ejercicios nuevos: si el nombre calza con un ejercicio base (ej. "BB squat 2\" pausa" -> Back squat), quedan agrupados.
        const grouped: Record<string, string> = {};
        for (const ex of created) {
          const base = await autoAssignBase(orgId, ex.id, ex.name);
          if (base) grouped[ex.name] = base;
        }

        revalidatePath("/coach/programas");
        revalidatePath(`/coach/atletas/${atletaId}`);
        return {
          ...summary,
          programaId: result.programId,
          url: programUrl(result.programId),
          seriesGuardadas: result.sets,
          regeneraciones: result.checkins,
          ejerciciosCreados: missing.size ? [...missing.values()].map((m) => m.name) : undefined,
          ejerciciosAgrupados: Object.keys(grouped).length ? grouped : undefined,
          ejerciciosFaltantes: undefined,
        };
      }),
  );
}

