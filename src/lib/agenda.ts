import "server-only";
import { addDaysISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { computeSchedule } from "@/lib/schedule";
import { sessionStatus, type SessionStatus } from "@/lib/session-status";
import { parseSlots, timeForWeekday } from "@/lib/training-slots";

export type AgendaStatus = SessionStatus;

export type AgendaEntry = {
  athleteId: string;
  athleteName: string;
  sessionId: string;
  sessionName: string;
  color: string;
  date: string;
  /** Hora del horario fijo del atleta para ese día; null si no tiene. */
  time: string | null;
  status: AgendaStatus;
  wellnessTotal: number | null;
};

/**
 * Sesiones de todos los atletas del centro en una semana, ubicadas a la hora del horario fijo de
 * cada atleta (User.trainingSlots). Incluye al entrenador si tiene un programa activo.
 */
export async function getAgendaWeek(orgId: string, coachId: string, weekStart: string, today: string) {
  const weekEnd = addDaysISO(weekStart, 6);
  const athletes = await prisma.user.findMany({
    where: { orgId, active: true, OR: [{ role: "ATHLETE" }, { id: coachId, programs: { some: { active: true } } }] },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      trainingSlots: true,
      programs: {
        where: { active: true, isTemplate: false },
        select: {
          startDate: true,
          mesocycles: {
            select: {
              order: true,
              microcycles: { select: { id: true, order: true, sessions: { select: { id: true, weekday: true, name: true, color: true, order: true } } } },
            },
          },
        },
      },
    },
  });

  const raw: Omit<AgendaEntry, "status" | "wellnessTotal">[] = [];
  const withoutSlots: { id: string; name: string }[] = [];
  for (const a of athletes) {
    const slots = parseSlots(a.trainingSlots);
    const before = raw.length;
    for (const program of a.programs) {
      const { bySession } = computeSchedule(program);
      for (const meso of program.mesocycles) {
        for (const micro of meso.microcycles) {
          for (const s of micro.sessions) {
            const date = bySession.get(s.id)?.date;
            if (!date || date < weekStart || date > weekEnd) continue;
            raw.push({
              athleteId: a.id,
              athleteName: a.name,
              sessionId: s.id,
              sessionName: s.name,
              color: s.color,
              date,
              time: timeForWeekday(slots, s.weekday),
            });
          }
        }
      }
    }
    if (raw.length > before && slots.length === 0) withoutSlots.push({ id: a.id, name: a.name });
  }

  const ids = raw.map((e) => e.sessionId);
  const [logs, checkins] = await Promise.all([
    prisma.workoutLog.findMany({ where: { sessionId: { in: ids } }, select: { sessionId: true, athleteId: true, completedAt: true } }),
    prisma.wellnessCheckin.findMany({ where: { sessionId: { in: ids } }, select: { sessionId: true, athleteId: true, total: true } }),
  ]);
  const logBy = new Map(logs.map((l) => [`${l.athleteId}:${l.sessionId}`, l]));
  const checkinBy = new Map(checkins.map((c) => [`${c.athleteId}:${c.sessionId}`, c.total]));

  const entries: AgendaEntry[] = raw.map((e) => {
    const log = logBy.get(`${e.athleteId}:${e.sessionId}`);
    const status = sessionStatus(log, e.date, today);
    return { ...e, status, wellnessTotal: checkinBy.get(`${e.athleteId}:${e.sessionId}`) ?? null };
  });
  entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "") || a.athleteName.localeCompare(b.athleteName));

  return {
    weekStart,
    days: Array.from({ length: 7 }, (_, d) => {
      const date = addDaysISO(weekStart, d);
      return { date, weekday: d, entries: entries.filter((e) => e.date === date) };
    }),
    withoutSlots,
  };
}

export type AgendaWeek = Awaited<ReturnType<typeof getAgendaWeek>>;
