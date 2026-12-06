import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  assignProgram,
  deleteBlock,
  deleteMesocycle,
  deleteMicrocycle,
  deletePrescription,
  deleteSession,
  duplicateMicrocycle,
  duplicateSession,
  moveBlock,
  movePrescription,
  removeProgram,
  saveAsTemplate,
  updateBlock,
  updateMesocycle,
  updateMicrocycle,
  updateProgram,
  updateSession,
} from "@/actions/programs";
import type { Prisma } from "@/generated/prisma/client";
import { MesocycleGoal } from "@/generated/prisma/enums";
import { WEEKDAYS } from "@/lib/constants";
import { addDaysISO, fromISODate, mondayOf, toISODate } from "@/lib/dates";
import { parseReps } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";
import { getProgramFull } from "@/lib/queries";
import { computeSchedule } from "@/lib/schedule";
import {
  blockData,
  blockSchema,
  checkRefs,
  COLORS,
  type Ctx,
  isoDate,
  itemData,
  itemSchema,
  type MesoInput,
  mesoSchema,
  prescriptionText,
  programUrl,
  sessionData,
  sessionRefs,
  sessionSchema,
  ToolError,
  unwrap,
} from "@/lib/mcp/shared";

function revalidate(programId: string) {
  revalidatePath(`/coach/programas/${programId}`);
  revalidatePath("/coach/programas");
}

const programWhere = (orgId: string) => ({ program: { orgId } });

/** Cambios de un ejercicio prescrito: solo lo enviado; null borra el valor. */
const changeFields = {
  series: z.number().int().min(1).max(20).optional(),
  reps: z.string().trim().max(40).nullable().optional(),
  kg: z.number().min(0).max(1000).nullable().optional(),
  rpe: z.number().min(1).max(10).nullable().optional(),
  porcentaje1RM: z.number().min(1).max(120).nullable().optional(),
  tempo: z.string().trim().max(20).nullable().optional(),
  descansoSeg: z.number().int().min(0).max(1800).nullable().optional(),
  grupo: z.string().trim().max(3).nullable().optional(),
  notas: z.string().trim().max(500).nullable().optional(),
  cambiarEjercicioId: z.string().optional().describe("Reemplaza el ejercicio por otro de buscar_ejercicios, manteniendo series y reps"),
};
type Changes = { [K in keyof typeof changeFields]?: z.infer<(typeof changeFields)[K]> };

function changeData(c: Changes): Prisma.PrescriptionUncheckedUpdateManyInput {
  const data: Prisma.PrescriptionUncheckedUpdateManyInput = {};
  if (c.series !== undefined) data.sets = c.series;
  if (c.reps !== undefined) Object.assign(data, { repsText: c.reps || null, ...parseReps(c.reps) });
  if (c.kg !== undefined) data.loadKg = c.kg;
  if (c.rpe !== undefined) data.rpeTarget = c.rpe;
  if (c.porcentaje1RM !== undefined) data.loadPct = c.porcentaje1RM;
  if (c.tempo !== undefined) data.tempo = c.tempo || null;
  if (c.descansoSeg !== undefined) data.restSec = c.descansoSeg;
  if (c.grupo !== undefined) data.group = c.grupo || null;
  if (c.notas !== undefined) data.notes = c.notas || null;
  if (c.cambiarEjercicioId) data.exerciseId = c.cambiarEjercicioId;
  return data;
}

export function registerProgramTools({ server, user, orgId, run, athlete, ownProgram }: Ctx) {
  // ---------- Pertenencia al centro ----------

  async function ownMeso(id: string) {
    const m = await prisma.mesocycle.findFirst({ where: { id, ...programWhere(orgId) }, select: { id: true, programId: true } });
    if (!m) throw new ToolError(`Mesociclo no encontrado: ${id}. Usa ver_programa para ver los ids.`);
    return m;
  }
  async function ownWeek(id: string) {
    const m = await prisma.microcycle.findFirst({ where: { id, mesocycle: programWhere(orgId) }, select: { id: true, mesocycle: { select: { programId: true } } } });
    if (!m) throw new ToolError(`Semana no encontrada: ${id}. Usa ver_programa para ver los ids.`);
    return { id: m.id, programId: m.mesocycle.programId };
  }
  async function ownSession(id: string) {
    const s = await prisma.trainingSession.findFirst({
      where: { id, microcycle: { mesocycle: programWhere(orgId) } },
      select: { id: true, microcycle: { select: { mesocycle: { select: { programId: true } } } } },
    });
    if (!s) throw new ToolError(`Sesión no encontrada: ${id}. Usa ver_programa para ver los ids.`);
    return { id: s.id, programId: s.microcycle.mesocycle.programId };
  }
  async function ownBlock(id: string) {
    const b = await prisma.sessionBlock.findFirst({
      where: { id, session: { microcycle: { mesocycle: programWhere(orgId) } } },
      select: { id: true, session: { select: { microcycle: { select: { mesocycle: { select: { programId: true } } } } } } },
    });
    if (!b) throw new ToolError(`Bloque no encontrado: ${id}. Usa ver_programa para ver los ids.`);
    return { id: b.id, programId: b.session.microcycle.mesocycle.programId };
  }
  async function ownItem(id: string) {
    const p = await prisma.prescription.findFirst({
      where: { id, block: { session: { microcycle: { mesocycle: programWhere(orgId) } } } },
      select: { id: true, blockId: true, order: true, block: { select: { session: { select: { microcycle: { select: { mesocycle: { select: { programId: true } } } } } } } } },
    });
    if (!p) throw new ToolError(`Ejercicio prescrito no encontrado: ${id}. Usa ver_programa para ver los ids.`);
    return { id: p.id, blockId: p.blockId, programId: p.block.session.microcycle.mesocycle.programId };
  }
  async function checkExercise(id: string) {
    await checkRefs(orgId, [id], []);
  }
  function checkMonday(date: string) {
    if (mondayOf(date) !== date) throw new ToolError(`La fecha debe ser un lunes; el lunes de esa semana es ${mondayOf(date)}.`);
  }

  /** Convierte los mesociclos recibidos en datos de creación, validando ejercicios y bloques. */
  async function mesocycleData(mesos: MesoInput[], firstOrder: number, firstWeek: number) {
    const weeks = mesos.reduce((n, m) => n + m.semanas.reduce((k, w) => k + (w.repetir ?? 1), 0), 0);
    if (firstWeek + weeks > 52) throw new ToolError("Un programa puede tener hasta 52 semanas.");
    const sessions = mesos.flatMap((m) => m.semanas.flatMap((w) => w.sesiones));
    const refs = sessionRefs(sessions);
    const types = await checkRefs(orgId, refs.exerciseIds, refs.blockKeys);
    let week = firstWeek;
    let count = 0;
    const data = mesos.map((m, mi) => {
      const micros: Prisma.MicrocycleCreateWithoutMesocycleInput[] = [];
      for (const w of m.semanas) {
        for (let r = 0; r < (w.repetir ?? 1); r++) {
          week++;
          count += w.sesiones.length;
          micros.push({
            order: micros.length,
            name: w.nombre && (w.repetir ?? 1) === 1 ? w.nombre : `Semana ${week}`,
            objective: w.objetivo ?? null,
            sessions: { create: w.sesiones.map((s, si) => sessionData(s, si, types)) },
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
    if (count > 400 || refs.exerciseIds.length > 6000) throw new ToolError("El programa es demasiado grande para cargarlo de una vez.");
    return { data, weeks, sessions: count };
  }

  /** Archiva los demás programas activos del atleta, o avisa que siguen visibles. */
  async function otherActive(athleteId: string, keepId: string, archive?: boolean) {
    const rest = await prisma.program.findMany({
      where: { orgId, athleteId, active: true, isTemplate: false, id: { not: keepId } },
      select: { id: true, name: true },
    });
    if (!rest.length) return {};
    if (archive) {
      await prisma.program.updateMany({ where: { id: { in: rest.map((r) => r.id) } }, data: { active: false } });
      return { archivados: rest.map((r) => r.name) };
    }
    return { aviso: `El atleta tiene otros programas activos (${rest.map((r) => r.name).join(", ")}); sus sesiones también se muestran.` };
  }

  // ---------- Programas ----------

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
      description:
        "Detalle de un programa: mesociclos, semanas con fecha, sesiones, bloques y ejercicios prescritos. Cada nivel trae su id, que usan las herramientas de edición (editar_semana, editar_sesion, editar_bloque, editar_ejercicio...).",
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
                  id: mc.id,
                  numero: byMicrocycle.get(mc.id)!.weekIndex + 1,
                  nombre: mc.name,
                  objetivo: mc.objective,
                  sesiones: mc.sessions.map((s) => ({
                    id: s.id,
                    dia: WEEKDAYS[s.weekday],
                    fecha: bySession.get(s.id)?.date,
                    nombre: s.name,
                    notas: s.notes,
                    bloques: s.blocks.map((b) => ({
                      id: b.id,
                      titulo: b.title,
                      ejercicios: b.items.map((i) => ({
                        id: i.id,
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
        inicio: isoDate.optional().describe("Lunes de la primera semana (AAAA-MM-DD). Obligatorio con atleta"),
        archivarAnteriores: z.boolean().optional().describe("Archiva los otros programas activos del atleta"),
        mesociclos: z.array(mesoSchema).min(1).max(12),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    ({ atletaId, nombre, descripcion, inicio, archivarAnteriores, mesociclos }) =>
      run(async () => {
        if (atletaId) await athlete(atletaId);
        if (atletaId && !inicio) throw new ToolError("Falta inicio: el lunes de la primera semana (AAAA-MM-DD).");
        if (inicio) checkMonday(inicio);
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
        revalidatePath("/coach/programas");
        return {
          programaId: program.id,
          url: programUrl(program.id),
          semanas: weeks,
          sesiones: sessions,
          desde: atletaId ? inicio : null,
          hasta: atletaId && inicio ? addDaysISO(inicio, weeks * 7 - 1) : null,
          ...(atletaId ? await otherActive(atletaId, program.id, archivarAnteriores) : {}),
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
        revalidate(programaId);
        return { programaId, url: programUrl(programaId), semanasAgregadas: weeks, sesiones: sessions, semanasTotales: weeksBefore + weeks };
      }),
  );

  server.registerTool(
    "editar_programa",
    {
      title: "Editar programa",
      description: "Cambia nombre, descripción, fecha de inicio (lunes) o atleta de un programa. Solo se cambia lo que se envía.",
      inputSchema: {
        programaId: z.string(),
        nombre: z.string().trim().min(2).max(120).optional(),
        descripcion: z.string().trim().max(2000).nullable().optional(),
        inicio: isoDate.optional().describe("Nuevo lunes de inicio; mueve todas las fechas"),
        atletaId: z.string().optional().describe("Pasa el programa a otro atleta"),
      },
      annotations: { idempotentHint: true },
    },
    ({ programaId, nombre, descripcion, inicio, atletaId }) =>
      run(async () => {
        await ownProgram(programaId);
        if (inicio) checkMonday(inicio);
        if (atletaId) await athlete(atletaId);
        unwrap(await updateProgram(programaId, { name: nombre, description: descripcion, startDate: inicio, athleteId: atletaId }));
        return { programaId, url: programUrl(programaId), guardado: true };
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
        unwrap(await updateProgram(p.id, { active: activo }));
        return { programaId: p.id, nombre: p.name, activo };
      }),
  );

  server.registerTool(
    "eliminar_programa",
    {
      title: "Eliminar programa",
      description: "Borra un programa. Si el atleta ya registró sesiones de él, no se borra: se archiva para conservar el historial.",
      inputSchema: { programaId: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ programaId }) =>
      run(async () => {
        const p = await ownProgram(programaId);
        const data = unwrap(await removeProgram(programaId))!;
        return { nombre: p.name, resultado: data.archived ? "archivado (tenía registros del atleta)" : "eliminado" };
      }),
  );

  server.registerTool(
    "asignar_programa",
    {
      title: "Asignar plantilla o copiar programa a un atleta",
      description: "Copia una plantilla (o cualquier programa) completo a un atleta, desde un lunes. El original no cambia.",
      inputSchema: {
        programaId: z.string().describe("Plantilla o programa a copiar (listar_programas, con plantillas: true para las plantillas)"),
        atletaId: z.string(),
        inicio: isoDate.describe("Lunes de la primera semana"),
        nombre: z.string().trim().min(2).max(120).optional().describe("Por defecto, el del original"),
        archivarAnteriores: z.boolean().optional().describe("Archiva los otros programas activos del atleta"),
      },
    },
    ({ programaId, atletaId, inicio, nombre, archivarAnteriores }) =>
      run(async () => {
        await ownProgram(programaId);
        await athlete(atletaId);
        checkMonday(inicio);
        const data = unwrap(await assignProgram({ sourceId: programaId, athleteId: atletaId, startDate: inicio, name: nombre }))!;
        return { programaId: data.id, url: programUrl(data.id), ...(await otherActive(atletaId, data.id, archivarAnteriores)) };
      }),
  );

  server.registerTool(
    "guardar_como_plantilla",
    {
      title: "Guardar como plantilla",
      description: "Copia un programa como plantilla reutilizable, sin atleta ni fechas.",
      inputSchema: { programaId: z.string(), nombre: z.string().trim().min(2).max(120).optional() },
    },
    ({ programaId, nombre }) =>
      run(async () => {
        await ownProgram(programaId);
        const data = unwrap(await saveAsTemplate(programaId, nombre))!;
        return { plantillaId: data.id, url: programUrl(data.id) };
      }),
  );

  // ---------- Mesociclos y semanas ----------

  server.registerTool(
    "editar_mesociclo",
    {
      title: "Editar mesociclo",
      description: "Cambia nombre, objetivo o notas de un mesociclo.",
      inputSchema: {
        mesocicloId: z.string(),
        nombre: z.string().trim().min(1).max(80).optional(),
        objetivo: z.enum(MesocycleGoal).optional(),
        notas: z.string().trim().max(1000).nullable().optional(),
      },
      annotations: { idempotentHint: true },
    },
    ({ mesocicloId, nombre, objetivo, notas }) =>
      run(async () => {
        await ownMeso(mesocicloId);
        unwrap(await updateMesocycle(mesocicloId, { name: nombre, goal: objetivo, notes: notas }));
        return { mesocicloId, guardado: true };
      }),
  );

  server.registerTool(
    "eliminar_mesociclo",
    {
      title: "Eliminar mesociclo",
      description: "Borra un mesociclo con sus semanas. No se puede si el atleta ya registró sesiones en él, ni si es el único del programa.",
      inputSchema: { mesocicloId: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ mesocicloId }) =>
      run(async () => {
        await ownMeso(mesocicloId);
        unwrap(await deleteMesocycle(mesocicloId));
        return { eliminado: mesocicloId };
      }),
  );

  server.registerTool(
    "editar_semana",
    {
      title: "Editar semana",
      description: "Cambia el nombre o el objetivo de una semana (microciclo).",
      inputSchema: {
        semanaId: z.string(),
        nombre: z.string().trim().min(1).max(80).optional(),
        objetivo: z.string().trim().max(300).nullable().optional(),
      },
      annotations: { idempotentHint: true },
    },
    ({ semanaId, nombre, objetivo }) =>
      run(async () => {
        await ownWeek(semanaId);
        unwrap(await updateMicrocycle(semanaId, { name: nombre, objective: objetivo }));
        return { semanaId, guardado: true };
      }),
  );

  server.registerTool(
    "duplicar_semana",
    {
      title: "Duplicar semana",
      description: "Copia una semana completa justo después de ella, con una progresión opcional (sumar kg, reps, series o RPE a todos sus ejercicios).",
      inputSchema: {
        semanaId: z.string(),
        sumarKg: z.number().min(-100).max(100).optional(),
        sumarReps: z.number().int().min(-20).max(20).optional(),
        sumarSeries: z.number().int().min(-10).max(10).optional(),
        sumarRpe: z.number().min(-5).max(5).optional(),
      },
    },
    ({ semanaId, sumarKg, sumarReps, sumarSeries, sumarRpe }) =>
      run(async () => {
        const w = await ownWeek(semanaId);
        const data = unwrap(await duplicateMicrocycle(semanaId, { addKg: sumarKg, addReps: sumarReps, addSets: sumarSeries, addRpe: sumarRpe }))!;
        return { semanaNuevaId: data.id, url: programUrl(w.programId) };
      }),
  );

  server.registerTool(
    "eliminar_semana",
    {
      title: "Eliminar semana",
      description: "Borra una semana; las siguientes se corren hacia atrás. No se puede si tiene sesiones registradas o si es la única del mesociclo.",
      inputSchema: { semanaId: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ semanaId }) =>
      run(async () => {
        await ownWeek(semanaId);
        unwrap(await deleteMicrocycle(semanaId));
        return { eliminada: semanaId };
      }),
  );

  // ---------- Sesiones ----------

  server.registerTool(
    "agregar_sesion",
    {
      title: "Agregar sesión",
      description: "Agrega un día de entrenamiento a una semana, con sus bloques y ejercicios.",
      inputSchema: { semanaId: z.string(), sesion: sessionSchema },
    },
    ({ semanaId, sesion }) =>
      run(async () => {
        const w = await ownWeek(semanaId);
        const refs = sessionRefs([sesion]);
        const types = await checkRefs(orgId, refs.exerciseIds, refs.blockKeys);
        const count = await prisma.trainingSession.count({ where: { microcycleId: semanaId } });
        const s = await prisma.trainingSession.create({ data: { microcycleId: semanaId, ...sessionData(sesion, count, types) } });
        revalidate(w.programId);
        return { sesionId: s.id, url: programUrl(w.programId) };
      }),
  );

  server.registerTool(
    "editar_sesion",
    {
      title: "Editar sesión",
      description:
        "Cambia nombre, día, color o notas de una sesión. Con bloques, reemplaza todo su contenido (no se puede si el atleta ya registró series en ella). Solo se cambia lo que se envía.",
      inputSchema: {
        sesionId: z.string(),
        nombre: z.string().trim().min(1).max(80).optional(),
        dia: z.number().int().min(0).max(6).optional().describe("0 = lunes ... 6 = domingo"),
        color: z.enum(COLORS).optional(),
        notas: z.string().trim().max(1000).nullable().optional(),
        bloques: z.array(blockSchema).max(12).optional().describe("Contenido nuevo completo de la sesión"),
      },
    },
    ({ sesionId, nombre, dia, color, notas, bloques }) =>
      run(async () => {
        const s = await ownSession(sesionId);
        if (bloques) {
          const logs = await prisma.setLog.count({ where: { prescription: { block: { sessionId: sesionId } } } });
          const rpeLogs = await prisma.exerciseLog.count({ where: { prescription: { block: { sessionId: sesionId } } } });
          if (logs + rpeLogs > 0) throw new ToolError("La sesión tiene series registradas por el atleta: edita sus ejercicios uno a uno con editar_ejercicio.");
          const refs = sessionRefs([{ dia: 0, nombre: "", bloques }]);
          const types = await checkRefs(orgId, refs.exerciseIds, refs.blockKeys);
          await prisma.$transaction([
            prisma.sessionBlock.deleteMany({ where: { sessionId: sesionId } }),
            ...bloques.map((b, i) => prisma.sessionBlock.create({ data: { sessionId: sesionId, ...blockData(b, i, types) } })),
          ]);
        }
        if (nombre !== undefined || dia !== undefined || color !== undefined || notas !== undefined) {
          unwrap(await updateSession(sesionId, { name: nombre, weekday: dia, color, notes: notas }));
        }
        revalidate(s.programId);
        return { sesionId, guardado: true };
      }),
  );

  server.registerTool(
    "duplicar_sesion",
    {
      title: "Duplicar sesión",
      description: "Copia un día completo a la misma semana o a otra semana del mismo programa. Para cambiarle el día después, usa editar_sesion.",
      inputSchema: { sesionId: z.string(), semanaDestinoId: z.string().optional().describe("Por defecto, la misma semana") },
    },
    ({ sesionId, semanaDestinoId }) =>
      run(async () => {
        const s = await ownSession(sesionId);
        if (semanaDestinoId) await ownWeek(semanaDestinoId);
        unwrap(await duplicateSession(sesionId, semanaDestinoId));
        const target = semanaDestinoId ?? (await prisma.trainingSession.findUniqueOrThrow({ where: { id: sesionId }, select: { microcycleId: true } })).microcycleId;
        const copy = await prisma.trainingSession.findFirst({ where: { microcycleId: target }, orderBy: { order: "desc" }, select: { id: true } });
        return { sesionNuevaId: copy?.id, url: programUrl(s.programId) };
      }),
  );

  server.registerTool(
    "eliminar_sesion",
    {
      title: "Eliminar sesión",
      description: "Borra un día de entrenamiento. No se puede si el atleta ya lo registró.",
      inputSchema: { sesionId: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ sesionId }) =>
      run(async () => {
        await ownSession(sesionId);
        unwrap(await deleteSession(sesionId));
        return { eliminada: sesionId };
      }),
  );

  // ---------- Bloques ----------

  server.registerTool(
    "agregar_bloque",
    {
      title: "Agregar bloque",
      description: "Agrega un bloque con sus ejercicios a una sesión, al final o en la posición indicada.",
      inputSchema: {
        sesionId: z.string(),
        bloque: blockSchema,
        posicion: z.number().int().min(1).optional().describe("1 = primero; por defecto al final"),
      },
    },
    ({ sesionId, bloque, posicion }) =>
      run(async () => {
        const s = await ownSession(sesionId);
        const types = await checkRefs(orgId, bloque.ejercicios.map((e) => e.ejercicioId), [bloque.tipo]);
        const created = await prisma.$transaction(async (tx) => {
          const count = await tx.sessionBlock.count({ where: { sessionId: sesionId } });
          const at = posicion == null ? count : Math.min(count, posicion - 1);
          const blocks = await tx.sessionBlock.findMany({ where: { sessionId: sesionId }, orderBy: { order: "asc" }, select: { id: true } });
          for (const [i, b] of blocks.entries()) await tx.sessionBlock.update({ where: { id: b.id }, data: { order: i < at ? i : i + 1 } });
          return tx.sessionBlock.create({ data: { sessionId: sesionId, ...blockData(bloque, at, types) } });
        });
        revalidate(s.programId);
        return { bloqueId: created.id };
      }),
  );

  server.registerTool(
    "editar_bloque",
    {
      title: "Editar bloque",
      description: "Cambia el título de un bloque o lo mueve un lugar arriba o abajo dentro de la sesión.",
      inputSchema: {
        bloqueId: z.string(),
        titulo: z.string().trim().min(1).max(80).optional(),
        mover: z.enum(["arriba", "abajo"]).optional(),
      },
    },
    ({ bloqueId, titulo, mover }) =>
      run(async () => {
        await ownBlock(bloqueId);
        if (titulo) unwrap(await updateBlock(bloqueId, { title: titulo }));
        if (mover) unwrap(await moveBlock(bloqueId, mover === "arriba" ? -1 : 1));
        return { bloqueId, guardado: true };
      }),
  );

  server.registerTool(
    "eliminar_bloque",
    {
      title: "Eliminar bloque",
      description: "Borra un bloque con sus ejercicios. No se puede si tiene series registradas.",
      inputSchema: { bloqueId: z.string() },
      annotations: { destructiveHint: true },
    },
    ({ bloqueId }) =>
      run(async () => {
        await ownBlock(bloqueId);
        unwrap(await deleteBlock(bloqueId));
        return { eliminado: bloqueId };
      }),
  );

  // ---------- Ejercicios prescritos ----------

  server.registerTool(
    "agregar_ejercicio",
    {
      title: "Agregar ejercicio a un bloque",
      description: "Agrega un ejercicio prescrito a un bloque de una sesión, al final o en la posición indicada.",
      inputSchema: {
        bloqueId: z.string(),
        ejercicio: itemSchema,
        posicion: z.number().int().min(1).optional().describe("1 = primero; por defecto al final"),
      },
    },
    ({ bloqueId, ejercicio, posicion }) =>
      run(async () => {
        const b = await ownBlock(bloqueId);
        await checkExercise(ejercicio.ejercicioId);
        const created = await prisma.$transaction(async (tx) => {
          const count = await tx.prescription.count({ where: { blockId: bloqueId } });
          const at = posicion == null ? count : Math.min(count, posicion - 1);
          await tx.prescription.updateMany({ where: { blockId: bloqueId, order: { gte: at } }, data: { order: { increment: 1 } } });
          return tx.prescription.create({ data: { blockId: bloqueId, ...itemData(ejercicio, at) } });
        });
        revalidate(b.programId);
        return { id: created.id };
      }),
  );

  server.registerTool(
    "editar_ejercicio",
    {
      title: "Editar ejercicio prescrito",
      description:
        "Cambia series, reps, kg, RPE, descanso, notas... de un ejercicio de la rutina (id de ver_programa), lo reemplaza por otro ejercicio o lo mueve a otro bloque o posición. Solo se cambia lo que se envía; null borra el valor. Para cambiarlo en varias semanas a la vez usa editar_ejercicio_en_semanas.",
      inputSchema: {
        id: z.string().describe("id del ejercicio prescrito (ver_programa)"),
        ...changeFields,
        moverABloqueId: z.string().optional().describe("Bloque de destino, del mismo programa"),
        posicion: z.number().int().min(1).optional().describe("Posición dentro del bloque (1 = primero)"),
      },
    },
    ({ id, moverABloqueId, posicion, ...changes }) =>
      run(async () => {
        const p = await ownItem(id);
        if (changes.cambiarEjercicioId) await checkExercise(changes.cambiarEjercicioId);
        const data = changeData(changes);
        if (Object.keys(data).length) await prisma.prescription.update({ where: { id }, data });
        if (moverABloqueId || posicion) {
          const to = moverABloqueId ?? p.blockId;
          if (moverABloqueId) await ownBlock(moverABloqueId);
          unwrap(await movePrescription(id, to, posicion ? posicion - 1 : 999));
        }
        revalidate(p.programId);
        const now = await prisma.prescription.findUniqueOrThrow({ where: { id }, select: { sets: true, repsText: true, loadKg: true, rpeTarget: true, exercise: { select: { name: true } } } });
        return { id, ejercicio: now.exercise.name, prescrito: prescriptionText(now) };
      }),
  );

  server.registerTool(
    "editar_ejercicio_en_semanas",
    {
      title: "Editar un ejercicio en varias semanas",
      description:
        "Aplica los mismos cambios a un ejercicio en todas las semanas de un programa, o en un rango de semanas, día o bloque. Ej.: subir a RPE 9 la sentadilla de las semanas 5 a 8.",
      inputSchema: {
        programaId: z.string(),
        ejercicioId: z.string().describe("Ejercicio de la biblioteca (ejercicioId de ver_programa)"),
        desdeSemana: z.number().int().min(1).optional().describe("1 = primera semana del programa"),
        hastaSemana: z.number().int().min(1).optional(),
        dia: z.number().int().min(0).max(6).optional().describe("Solo las sesiones de ese día (0 = lunes)"),
        tituloBloque: z.string().optional().describe("Solo en bloques con este título"),
        ...changeFields,
      },
    },
    ({ programaId, ejercicioId, desdeSemana, hastaSemana, dia, tituloBloque, ...changes }) =>
      run(async () => {
        const program = await getProgramFull(programaId, orgId);
        if (!program) throw new ToolError(`Programa no encontrado: ${programaId}`);
        if (changes.cambiarEjercicioId) await checkExercise(changes.cambiarEjercicioId);
        const data = changeData(changes);
        if (!Object.keys(data).length) throw new ToolError("No hay cambios: envía al menos un campo (series, reps, kg, rpe...).");
        const { byMicrocycle } = computeSchedule(program);
        const from = (desdeSemana ?? 1) - 1;
        const to = (hastaSemana ?? 999) - 1;
        const weeks = new Set<number>();
        const ids = program.mesocycles.flatMap((m) =>
          m.microcycles.flatMap((mc) => {
            const w = byMicrocycle.get(mc.id)!.weekIndex;
            if (w < from || w > to) return [];
            return mc.sessions
              .filter((s) => dia == null || s.weekday === dia)
              .flatMap((s) =>
                s.blocks
                  .filter((b) => !tituloBloque || b.title.toLowerCase() === tituloBloque.trim().toLowerCase())
                  .flatMap((b) => b.items.filter((i) => i.exerciseId === ejercicioId).map((i) => (weeks.add(w + 1), i.id))),
              );
          }),
        );
        if (!ids.length) throw new ToolError("Ese ejercicio no aparece en las semanas, día o bloque indicados.");
        await prisma.prescription.updateMany({ where: { id: { in: ids } }, data });
        revalidate(programaId);
        return { modificados: ids.length, semanas: [...weeks].sort((a, b) => a - b) };
      }),
  );

  server.registerTool(
    "quitar_ejercicio",
    {
      title: "Quitar ejercicio de la rutina",
      description: "Quita un ejercicio prescrito de su bloque. No se puede si el atleta ya registró series de él.",
      inputSchema: { id: z.string().describe("id del ejercicio prescrito (ver_programa)") },
      annotations: { destructiveHint: true },
    },
    ({ id }) =>
      run(async () => {
        await ownItem(id);
        unwrap(await deletePrescription(id));
        return { quitado: id };
      }),
  );
}
