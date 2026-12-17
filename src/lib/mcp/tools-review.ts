import "server-only";
import { z } from "zod";
import { addDaysISO, fromISODate, toISODate, todayISO } from "@/lib/dates";
import { getFoodEntries, getProfile, getTrend, missingProfile } from "@/lib/fisico";
import { getUpcomingLoadSuggestions } from "@/lib/load-suggestions";
import { evaluateWellness } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";
import { getAthletesOverview, getProgress, getWellnessThresholds } from "@/lib/queries";
import { type Ctx, prescriptionText } from "@/lib/mcp/shared";
import { planOut } from "@/lib/mcp/tools-food";
import { getGoalPlans, planAt } from "@/lib/nutrition-goals";

const round = (n: number | null | undefined, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

export function registerReviewTools({ server, user, orgId, run, athlete }: Ctx) {
  server.registerTool(
    "resumen_atletas",
    {
      title: "Resumen de atletas",
      description:
        "Tablero del entrenador: por atleta, sesiones planificadas y hechas esta semana, última regeneración, último entrenamiento, próxima sesión y alertas (regeneración baja, RPE sobre lo planificado, sesiones sin registrar).",
      inputSchema: { soloConAlertas: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ soloConAlertas }) =>
      run(async () => {
        const rows = await getAthletesOverview(orgId, user.id);
        return rows
          .filter((a) => a.active && (!soloConAlertas || a.alerts.length))
          .map((a) => ({
            id: a.id,
            nombre: a.name,
            esUsted: a.isSelf || null,
            semana: a.plannedThisWeek || a.doneThisWeek ? `${a.doneThisWeek} de ${a.plannedThisWeek} sesiones` : null,
            regeneracion: a.wellness ? { fecha: a.wellness.date, total: a.wellness.total, nivel: a.wellness.level } : null,
            ultimoEntrenamiento: a.lastWorkoutDate,
            proximaSesion: a.nextSession ? { fecha: a.nextSession.date, nombre: a.nextSession.name } : null,
            sinPrograma: !a.hasProgram || null,
            accesoPendiente: a.pendingInvite ? "aún no crea su contraseña" : null,
            alertas: a.alerts.length ? a.alerts : null,
          }));
      }),
  );

  server.registerTool(
    "ver_regeneracion",
    {
      title: "Ver check-ins de regeneración",
      description:
        "Check-ins de regeneración del atleta (antes de cada sesión). Cada ítem va de 1 (muy bien) a 7 (muy mal); el total va de 6 a 42 y más bajo es mejor. Incluye el nivel según los umbrales del centro y el comentario.",
      inputSchema: {
        atletaId: z.string(),
        dias: z.number().int().min(1).max(365).optional().describe("Días hacia atrás, por defecto 28"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, dias }) =>
      run(async () => {
        await athlete(atletaId);
        const thresholds = await getWellnessThresholds(orgId);
        const from = fromISODate(addDaysISO(todayISO(), -(dias ?? 28)));
        const checkins = await prisma.wellnessCheckin.findMany({
          where: { athleteId: atletaId, date: { gte: from } },
          orderBy: { date: "desc" },
          take: 120,
          include: { session: { select: { name: true } } },
        });
        return {
          umbrales: thresholds.map((t) => ({ hasta: t.max, nivel: t.level, mensaje: t.message })),
          checkins: checkins.map((c) => ({
            fecha: toISODate(c.date),
            sesion: c.session?.name,
            total: c.total,
            nivel: evaluateWellness(c.total, thresholds).level,
            sueñoTiempo: c.sleepTime,
            sueñoCalidad: c.sleepQuality,
            descanso: c.rest,
            dolor: c.pain,
            estres: c.stress,
            alimentacion: c.nutrition,
            comentario: c.comment,
          })),
        };
      }),
  );

  server.registerTool(
    "ver_fisico",
    {
      title: "Ver físico",
      description:
        "Comida, pasos y balance energético del atleta (lo registra en su pestaña Físico). Por día: kcal y macros consumidos, pasos, entrenamientos, deportes (registrar_deporte), gasto estimado (Mifflin-St Jeor + pasos + entrenamiento y deportes por MET + 10 % digestión; los pasos que el reloj contó durante un deporte se descuentan, ajustado por su tendencia si hay datos) y balance. Tendencia de 4 semanas: kg/semana por regresión del peso, veredicto del peso (deficit = bajando, mantencion = estable, superavit = subiendo) y gasto real implícito (ingesta media − cambio de peso × 7700). Las cifras diarias son estimaciones; el veredicto sale del peso. metas = metas de nutrición vigentes (definir_metas) y la meta de cada día.",
      inputSchema: {
        atletaId: z.string(),
        dias: z.number().int().min(1).max(28).optional().describe("Días recientes a detallar, por defecto 7"),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Además, el detalle de alimentos de este día"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, dias, fecha }) =>
      run(async () => {
        await athlete(atletaId);
        const [trend, profile, plans] = await Promise.all([getTrend(atletaId), getProfile(atletaId), getGoalPlans(atletaId)]);
        const offset = trend.observedTdee != null && trend.formulaTdee != null ? trend.observedTdee - trend.formulaTdee : null;
        const days = trend.days
          .slice(-(dias ?? 7))
          .reverse()
          .map((d) => {
            const gasto = d.expenditure ? d.expenditure.total + (offset ?? 0) : null;
            return {
              fecha: d.date,
              consumido: d.intake.entries ? { kcal: d.intake.kcal, proteinaG: d.intake.protein, carbosG: d.intake.carbs, grasaG: d.intake.fat, registros: d.intake.entries } : null,
              pasos: d.steps,
              entrenamientos: d.workouts.length ? d.workouts.map((w) => ({ sesion: w.name, minutos: w.minutes, rpe: w.rpe, kcal: w.kcal })) : null,
              deportes: d.activities.length
                ? d.activities.map((a) => ({ id: a.id, deporte: a.label, minutos: a.minutes, met: a.met, conReloj: a.watchSteps != null, pasosDescontados: a.watchSteps ?? undefined, kcal: a.kcal }))
                : null,
              pasosDescontados: d.stepsDeducted || undefined,
              pesoKg: d.weightKg,
              gastoEstimado: d.expenditure
                ? { reposo: d.expenditure.bmr, pasos: d.expenditure.steps, entrenamiento: d.expenditure.training, deportes: d.expenditure.activities, digestion: d.expenditure.tef, ajustePorTendencia: offset, total: gasto }
                : null,
              balance: gasto != null && d.intake.entries ? d.intake.kcal - gasto : null,
              meta: d.goal ? { kcal: d.goal.kcal, proteinaG: d.goal.protein, carbosG: d.goal.carbs, grasaG: d.goal.fat } : null,
            };
          });
        return {
          faltaParaEstimarGasto: missingProfile(profile, profile.bodyWeightKg),
          metas: planOut(planAt(plans, todayISO())),
          tendencia4Semanas: {
            veredicto: trend.verdict,
            kgPorSemana: trend.kgPerWeek,
            porcentajePorSemana: trend.pctPerWeek,
            pesajes: trend.weighIns,
            diasConComida: `${trend.loggedDays} de ${trend.periodDays}`,
            consumoMedio: trend.avgIntake,
            gastoReal: trend.observedTdee,
            gastoPorFormulas: trend.formulaTdee,
            faltan: trend.reasons.length ? trend.reasons : null,
          },
          dias: days,
          alimentos: fecha
            ? (await getFoodEntries(atletaId, fecha)).map((f) => ({ id: f.id, comida: f.meal, nombre: f.name, marca: f.brand, gramos: f.grams, kcal: f.kcal, proteinaG: f.protein, carbosG: f.carbs, grasaG: f.fat }))
            : undefined,
        };
      }),
  );

  server.registerTool(
    "ver_progreso",
    {
      title: "Ver progreso",
      description:
        "Progreso del atleta: por ejercicio, 1RM estimado (con kg, reps y RPE), relativo al peso corporal, y kilos máximos por sesión (en ejercicios con peso corporal, peso corporal + lastre); resumen por ejercicio base (variantes agrupadas con agrupar_ejercicios); por semana, tonelaje, reps, contactos, sesiones y carga interna (RPE x minutos).",
      inputSchema: {
        atletaId: z.string(),
        ejercicioId: z.string().optional().describe("Solo este ejercicio, con todas sus sesiones"),
        semanas: z.number().int().min(1).max(52).optional().describe("Semanas recientes a mostrar, por defecto 8"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ atletaId, ejercicioId, semanas }) =>
      run(async () => {
        await athlete(atletaId);
        const p = await getProgress(atletaId, orgId);
        const baseName = new Map(p.groups.filter((g) => g.isBase).flatMap((g) => g.variants.map((v) => [v.id, g.name] as const)));
        const exercises = p.exercises
          .filter((e) => !ejercicioId || e.id === ejercicioId)
          .map((e) => ({
            ejercicioId: e.id,
            nombre: e.name,
            ejercicioBase: baseName.get(e.id) ?? null,
            sesiones: e.sessions,
            mejor1RM: round(e.best1RM),
            mejorKg: e.bestKg,
            mejorRelativo: e.bestRelative,
            incluyePesoCorporal: e.withBodyWeight || null,
            historial: (ejercicioId ? e.points : e.points.slice(-4)).map((x) => ({
              fecha: x.date,
              e1RM: round(x.e1rm),
              relativo: x.e1rm && x.bodyWeightKg ? round(x.e1rm / x.bodyWeightKg, 2) : null,
              maxKg: x.maxKg || null,
              tonelaje: Math.round(x.tonnage) || null,
              reps: x.reps || null,
            })),
          }));
        return {
          entrenamientosCompletados: p.totalWorkouts,
          pesoCorporal: p.bodyWeight.current,
          historialPeso: p.bodyWeight.history.length ? p.bodyWeight.history.slice(-12).map((h) => ({ fecha: h.date, kg: h.kg })) : null,
          porEjercicioBase: ejercicioId
            ? undefined
            : p.groups
                .filter((g) => g.isBase)
                .map((g) => ({
                  ejercicioBase: g.name,
                  variantes: g.variants.length,
                  sesiones: g.sessions,
                  mejor1RM: round(g.best1RM),
                  mejorVariante: g.bestVariant,
                  mejorRelativo: g.bestRelative,
                })),
          ejercicios: exercises,
          semanas: ejercicioId
            ? undefined
            : p.weeks.slice(-(semanas ?? 8)).map((w) => ({
                lunes: w.week,
                sesiones: w.sessions,
                tonelaje: Math.round(w.tonnage),
                reps: w.reps,
                contactos: w.contacts || null,
                segundos: w.seconds || null,
                cargaInterna: Math.round(w.load) || null,
              })),
        };
      }),
  );

  server.registerTool(
    "ver_registros",
    {
      title: "Ver registros de entrenamiento",
      description: "Lo que el atleta registró: series hechas (kg x reps), RPE por ejercicio, RPE de la sesión, duración y comentarios.",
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
}
