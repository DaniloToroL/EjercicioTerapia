import "server-only";
import { addDaysISO, mondayOf, toISODate } from "@/lib/dates";
import { addVolume, emptyVolume, evaluateWellness, prescribedVolume, setVolume, type SetVolume } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";
import { getAthleteSchedule, getWellnessThresholds } from "@/lib/queries";
import { sessionStatus } from "@/lib/session-status";
import { parseSlots, timeForWeekday } from "@/lib/training-slots";

/**
 * Semana del atleta como en la planilla del entrenador: cada sesión en una columna, con la
 * regeneración del día, cada bloque con lo planificado y lo que hizo, y el volumen por bloque.
 */
export async function getWeekSheet(athleteId: string, orgId: string, weekStart: string, today: string) {
  const weekEnd = addDaysISO(weekStart, 6);
  const [schedule, user, thresholds] = await Promise.all([
    getAthleteSchedule(athleteId),
    prisma.user.findUniqueOrThrow({ where: { id: athleteId }, select: { trainingSlots: true } }),
    getWellnessThresholds(orgId),
  ]);
  const slots = parseSlots(user.trainingSlots);
  const week = schedule.filter((s) => s.date && s.date >= weekStart && s.date <= weekEnd);
  const ids = week.map((s) => s.session.id);

  const [logs, checkins] = await Promise.all([
    prisma.workoutLog.findMany({
      where: { athleteId, sessionId: { in: ids } },
      select: {
        sessionId: true,
        completedAt: true,
        sessionRpe: true,
        durationMin: true,
        comment: true,
        sets: { where: { done: true }, orderBy: { setNumber: "asc" }, select: { prescriptionId: true, reps: true, loadKg: true, seconds: true, rpe: true } },
        exerciseLogs: { select: { prescriptionId: true, rpe: true } },
      },
    }),
    prisma.wellnessCheckin.findMany({
      where: { athleteId, sessionId: { in: ids } },
      select: { sessionId: true, sleepTime: true, sleepQuality: true, rest: true, pain: true, stress: true, nutrition: true, total: true },
    }),
  ]);
  const logBy = new Map(logs.map((l) => [l.sessionId, l]));
  const checkinBy = new Map(checkins.map((c) => [c.sessionId, c]));

  const sessions = week.map((s) => {
    const log = logBy.get(s.session.id);
    const checkin = checkinBy.get(s.session.id) ?? null;
    const status = sessionStatus(log, s.date!, today);
    let doneTotal = emptyVolume();
    const blocks = s.session.blocks.map((b) => {
      let planned: SetVolume = emptyVolume();
      let done: SetVolume = emptyVolume();
      const items = b.items.map((p) => {
        const sets = log?.sets.filter((x) => x.prescriptionId === p.id) ?? [];
        const legacy = sets.filter((x) => x.rpe != null).map((x) => x.rpe!);
        const rpe = log?.exerciseLogs.find((e) => e.prescriptionId === p.id)?.rpe ?? (legacy.length ? Math.max(...legacy) : null);
        planned = addVolume(planned, prescribedVolume(p.exercise.loadType, p));
        for (const x of sets) done = addVolume(done, setVolume(p.exercise.loadType, x));
        return {
          id: p.id,
          group: p.group,
          sets: p.sets,
          repsText: p.repsText,
          repsMin: p.repsMin,
          repsMax: p.repsMax,
          loadKg: p.loadKg,
          rpeTarget: p.rpeTarget,
          notes: p.notes,
          exercise: {
            name: p.exercise.name,
            loadType: p.exercise.loadType,
            videoProvider: p.exercise.videoProvider,
            videoUrl: p.exercise.videoUrl,
            instructions: p.exercise.instructions,
          },
          done: sets.map((x) => ({ reps: x.reps, loadKg: x.loadKg, seconds: x.seconds })),
          rpe,
        };
      });
      doneTotal = addVolume(doneTotal, done);
      return { id: b.id, title: b.title, items, planned, done };
    });
    return {
      id: s.session.id,
      name: s.session.name,
      color: s.session.color,
      notes: s.session.notes,
      date: s.date!,
      weekday: s.session.weekday,
      time: timeForWeekday(slots, s.session.weekday),
      status,
      checkin: checkin ? { ...checkin, level: evaluateWellness(checkin.total, thresholds) } : null,
      log: log ? { sessionRpe: log.sessionRpe, durationMin: log.durationMin, comment: log.comment } : null,
      blocks,
      doneTotal,
    };
  });

  const first = week[0];
  return {
    weekStart,
    sessions,
    programId: first?.programId ?? null,
    microcycleId: first?.session.microcycleId ?? null,
    microcycleName: first?.microcycleName ?? null,
    microcycleObjective: first?.microcycleObjective ?? null,
    mesocycleName: first?.mesocycleName ?? null,
  };
}

export type WeekSheet = Awaited<ReturnType<typeof getWeekSheet>>;

/** Próxima sesión, sesiones de esta semana y última registrada: lo primero que mira el entrenador. */
export async function getAthleteSummary(athleteId: string, today: string) {
  const [schedule, logs, user] = await Promise.all([
    getAthleteSchedule(athleteId),
    prisma.workoutLog.findMany({
      where: { athleteId },
      orderBy: { date: "desc" },
      take: 1,
      select: { date: true, completedAt: true, sessionRpe: true, durationMin: true, comment: true, sessionId: true, session: { select: { name: true } } },
    }),
    prisma.user.findUniqueOrThrow({ where: { id: athleteId }, select: { trainingSlots: true } }),
  ]);
  const slots = parseSlots(user.trainingSlots);
  const allLogs = await prisma.workoutLog.findMany({ where: { athleteId }, select: { sessionId: true, completedAt: true } });
  const logBy = new Map(allLogs.map((l) => [l.sessionId, l]));
  const done = new Set(allLogs.filter((l) => l.completedAt).map((l) => l.sessionId));
  const weekStart = mondayOf(today);
  const thisWeek = schedule
    .filter((s) => s.date && s.date >= weekStart && s.date <= addDaysISO(weekStart, 6))
    .map((s) => ({ id: s.session.id, name: s.session.name, date: s.date!, weekday: s.session.weekday, status: sessionStatus(logBy.get(s.session.id), s.date!, today) }));
  const next = schedule.find((s) => s.date && s.date >= today && !done.has(s.session.id));
  const last = logs[0];
  const checkin = last
    ? await prisma.wellnessCheckin.findFirst({ where: { athleteId, sessionId: last.sessionId }, select: { total: true } })
    : null;
  const programDays = [...new Set(schedule.filter((s) => s.date && s.date >= addDaysISO(today, -28)).map((s) => s.session.weekday))].sort();
  return {
    next: next
      ? {
          name: next.session.name,
          color: next.session.color,
          date: next.date!,
          time: timeForWeekday(slots, next.session.weekday),
          programId: next.programId,
          microcycleId: next.session.microcycleId,
          exercises: next.session.blocks.reduce((n, b) => n + b.items.length, 0),
        }
      : null,
    last: last
      ? {
          name: last.session.name,
          date: toISODate(last.date),
          completed: !!last.completedAt,
          sessionRpe: last.sessionRpe,
          durationMin: last.durationMin,
          comment: last.comment,
          wellnessTotal: checkin?.total ?? null,
        }
      : null,
    thisWeek,
    slots,
    programDays,
  };
}
