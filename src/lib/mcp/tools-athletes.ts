import "server-only";
import { randomBytes } from "crypto";
import { z } from "zod";
import { deleteAthlete, regenerateAccessLink, regenerateInvite, setAccessMode, setAthleteActive, setTrainingSlots, updateAthlete } from "@/actions/athletes";
import { deleteBodyWeight, getBodyWeightHistory, recordBodyWeight } from "@/lib/body-weight";
import { WEEKDAYS } from "@/lib/constants";
import { toISODate, todayISO } from "@/lib/dates";
import { evaluateWellness } from "@/lib/metrics";
import { baseUrl } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";
import { getAthleteSchedule, getWellnessThresholds } from "@/lib/queries";
import { parseSlots, TIME_RE } from "@/lib/training-slots";
import { type Ctx, programUrl, ToolError, unwrap } from "@/lib/mcp/shared";

export function registerAthleteTools({ server, user, orgId, run, athlete }: Ctx) {
  server.registerTool(
    "listar_atletas",
    {
      title: "Listar atletas",
      description: "Atletas del centro (incluye al propio entrenador) con sus programas activos. Para su estado de la semana usa resumen_atletas.",
      inputSchema: { incluirDesactivados: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ incluirDesactivados }) =>
      run(async () => {
        const users = await prisma.user.findMany({
          where: { orgId, ...(incluirDesactivados ? {} : { active: true }), OR: [{ role: "ATHLETE" }, { id: user.id }] },
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            email: true,
            active: true,
            bodyWeightKg: true,
            programs: { where: { active: true, isTemplate: false }, select: { id: true, name: true, startDate: true } },
          },
        });
        return users.map((u) => ({
          id: u.id,
          nombre: u.name,
          email: u.email,
          esUsted: u.id === user.id || null,
          desactivado: !u.active || null,
          pesoKg: u.bodyWeightKg,
          programasActivos: u.programs.map((p) => ({ id: p.id, nombre: p.name, inicio: p.startDate ? toISODate(p.startDate) : null })),
        }));
      }),
  );

  server.registerTool(
    "ver_atleta",
    {
      title: "Ver atleta",
      description: "Ficha del atleta: datos, acceso, programas (también archivados), última regeneración, último entrenamiento y próxima sesión.",
      inputSchema: { atletaId: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId }) =>
      run(async () => {
        await athlete(atletaId);
        const a = await prisma.user.findUniqueOrThrow({
          where: { id: atletaId },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            active: true,
            bodyWeightKg: true,
            notes: true,
            trainingSlots: true,
            accessMode: true,
            accessToken: true,
            passwordHash: true,
            createdAt: true,
            programs: {
              where: { isTemplate: false },
              orderBy: [{ active: "desc" }, { startDate: "desc" }],
              select: { id: true, name: true, active: true, startDate: true },
            },
            checkins: { orderBy: { date: "desc" }, take: 1, select: { date: true, total: true } },
            workouts: { where: { completedAt: { not: null } }, orderBy: { date: "desc" }, take: 1, select: { date: true, session: { select: { name: true } } } },
          },
        });
        const [thresholds, schedule] = await Promise.all([getWellnessThresholds(orgId), getAthleteSchedule(atletaId)]);
        const today = todayISO();
        const next = schedule.find((s) => s.date && s.date >= today);
        const c = a.checkins[0];
        const isAthlete = a.role === "ATHLETE";
        return {
          id: a.id,
          nombre: a.name,
          email: a.email,
          activo: a.active,
          pesoKg: a.bodyWeightKg,
          notas: a.notes,
          horario: parseSlots(a.trainingSlots).map((x) => ({ dia: WEEKDAYS[x.weekday], hora: x.time })),
          acceso: isAthlete
            ? {
                modo: a.accessMode === "OPEN" ? "link abierto, sin contraseña" : "con contraseña",
                link: a.accessToken ? `${baseUrl()}/r/${a.accessToken}` : null,
                pendiente: a.accessMode === "LOGIN" && !a.passwordHash ? "aún no crea su contraseña" : null,
              }
            : null,
          ficha: `${baseUrl()}/coach/atletas/${a.id}`,
          programas: a.programs.map((p) => ({ id: p.id, nombre: p.name, activo: p.active, inicio: p.startDate ? toISODate(p.startDate) : null, url: programUrl(p.id) })),
          ultimaRegeneracion: c ? { fecha: toISODate(c.date), total: c.total, nivel: evaluateWellness(c.total, thresholds).level } : null,
          ultimoEntrenamiento: a.workouts[0] ? { fecha: toISODate(a.workouts[0].date), sesion: a.workouts[0].session.name } : null,
          proximaSesion: next ? { fecha: next.date, nombre: next.session.name, programa: next.programName } : null,
        };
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
        if (pesoKg) await recordBodyWeight(a.id, pesoKg);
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
    "editar_atleta",
    {
      title: "Editar atleta",
      description:
        "Cambia nombre, email, peso, notas u horario del atleta. Solo se cambia lo que se envía; null borra el valor. El horario (un día y hora por sesión semanal) ubica sus sesiones en la agenda del entrenador.",
      inputSchema: {
        atletaId: z.string(),
        nombre: z.string().trim().min(2).max(80).optional(),
        email: z.email().trim().toLowerCase().nullable().optional(),
        pesoKg: z.number().positive().max(400).nullable().optional(),
        notas: z.string().trim().max(2000).nullable().optional(),
        horario: z
          .array(z.object({ dia: z.number().int().min(0).max(6).describe("0 = lunes ... 6 = domingo"), hora: z.string().regex(TIME_RE).describe("HH:MM, 24 h") }))
          .max(7)
          .nullable()
          .optional()
          .describe("Reemplaza el horario completo; un horario por día"),
      },
      annotations: { idempotentHint: true },
    },
    ({ atletaId, nombre, email, pesoKg, notas, horario }) =>
      run(async () => {
        await athlete(atletaId);
        if (horario !== undefined) unwrap(await setTrainingSlots(atletaId, (horario ?? []).map((h) => ({ weekday: h.dia, time: h.hora }))));
        if (nombre === undefined && email === undefined && pesoKg === undefined && notas === undefined) return { atletaId, guardado: true };
        const a = await prisma.user.findUniqueOrThrow({ where: { id: atletaId }, select: { name: true, email: true, bodyWeightKg: true, notes: true } });
        unwrap(
          await updateAthlete(atletaId, {
            name: nombre ?? a.name,
            email: email !== undefined ? email : a.email,
            bodyWeightKg: pesoKg !== undefined ? pesoKg : a.bodyWeightKg,
            notes: notas !== undefined ? notas : a.notes,
          }),
        );
        return { atletaId, guardado: true };
      }),
  );

  server.registerTool(
    "registrar_peso",
    {
      title: "Registrar peso corporal",
      description:
        "Agrega o corrige el peso corporal del atleta en una fecha (por defecto hoy) o lo borra con borrar=true. Cada entrenamiento usa el peso vigente en su fecha: en ejercicios con peso corporal (dominadas, fondos...) el 1RM estimado es peso corporal + lastre, y el progreso muestra la fuerza relativa (1RM / peso corporal). Para cargar un historial, una llamada por fecha.",
      inputSchema: {
        atletaId: z.string(),
        pesoKg: z.number().min(20).max(400).optional().describe("Requerido salvo al borrar"),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("AAAA-MM-DD, por defecto hoy"),
        borrar: z.boolean().optional(),
      },
      annotations: { idempotentHint: true },
    },
    ({ atletaId, pesoKg, fecha, borrar }) =>
      run(async () => {
        await athlete(atletaId);
        const date = fecha ?? todayISO();
        if (borrar) await deleteBodyWeight(atletaId, date);
        else {
          if (pesoKg == null) throw new ToolError("Indica pesoKg.");
          if (date > todayISO()) throw new ToolError("La fecha no puede ser futura.");
          await recordBodyWeight(atletaId, Math.round(pesoKg * 10) / 10, date);
        }
        const historial = await getBodyWeightHistory(atletaId);
        return { atletaId, pesoActual: historial.at(-1)?.kg ?? null, historial: historial.slice(-12).map((h) => ({ fecha: h.date, kg: h.kg })) };
      }),
  );

  server.registerTool(
    "acceso_atleta",
    {
      title: "Acceso del atleta",
      description:
        'Link de acceso del atleta. accion: "ver" (link y modo actual), "abierto" (el link entra directo, sin contraseña), "con_contrasena" (el link pide contraseña; requiere email), "nuevo_link" (reemplaza el link; el anterior deja de funcionar), "invitacion" (link para crear o restablecer la contraseña).',
      inputSchema: {
        atletaId: z.string(),
        accion: z.enum(["ver", "abierto", "con_contrasena", "nuevo_link", "invitacion"]),
      },
    },
    ({ atletaId, accion }) =>
      run(async () => {
        await athlete(atletaId);
        const base = baseUrl();
        if (accion === "invitacion") {
          const data = unwrap(await regenerateInvite(atletaId))!;
          return { invitacion: `${base}${data.invitePath}`, vence: "en 14 días" };
        }
        if (accion === "abierto") unwrap(await setAccessMode(atletaId, "OPEN"));
        if (accion === "con_contrasena") unwrap(await setAccessMode(atletaId, "LOGIN"));
        if (accion === "nuevo_link") unwrap(await regenerateAccessLink(atletaId));
        const a = await prisma.user.findUniqueOrThrow({ where: { id: atletaId }, select: { role: true, accessMode: true, accessToken: true, passwordHash: true } });
        if (a.role !== "ATHLETE") throw new ToolError("La cuenta del entrenador no tiene link de acceso.");
        return {
          modo: a.accessMode === "OPEN" ? "link abierto, sin contraseña" : "con contraseña",
          link: a.accessToken ? `${base}/r/${a.accessToken}` : null,
          pendiente: a.accessMode === "LOGIN" && !a.passwordHash ? "aún no crea su contraseña" : null,
        };
      }),
  );

  server.registerTool(
    "activar_atleta",
    {
      title: "Activar o desactivar atleta",
      description: "Un atleta desactivado no puede entrar; sus datos se conservan.",
      inputSchema: { atletaId: z.string(), activo: z.boolean() },
      annotations: { idempotentHint: true },
    },
    ({ atletaId, activo }) =>
      run(async () => {
        unwrap(await setAthleteActive(atletaId, activo));
        return { atletaId, activo };
      }),
  );

  server.registerTool(
    "eliminar_atleta",
    {
      title: "Eliminar atleta",
      description:
        "Borra al atleta y TODOS sus datos (programas, registros, regeneración). No se puede deshacer: confírmalo antes con el entrenador. Para solo quitarle el acceso usa activar_atleta.",
      inputSchema: {
        atletaId: z.string(),
        confirmarNombre: z.string().describe("Nombre exacto del atleta, como confirmación"),
      },
      annotations: { destructiveHint: true },
    },
    ({ atletaId, confirmarNombre }) =>
      run(async () => {
        const a = await athlete(atletaId);
        if (confirmarNombre.trim().toLowerCase() !== a.name.trim().toLowerCase()) throw new ToolError(`El nombre no coincide con "${a.name}".`);
        unwrap(await deleteAthlete(atletaId));
        return { eliminado: a.name };
      }),
  );
}
