import { addDaysISO, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { getAthleteSchedule } from "@/lib/queries";

/** Días hacia adelante cuyas sesiones quedan guardadas en el teléfono para verlas sin señal. */
export const OFFLINE_DAYS_AHEAD = 7;
const MAX_SESSIONS = 12;

const TABS = ["/atleta", "/atleta/calendario", "/atleta/progreso", "/atleta/fisico"];

/**
 * Pantallas que el service worker (public/sw.js) descarga por adelantado: las pestañas, las sesiones
 * de hoy a OFFLINE_DAYS_AHEAD días y las que quedaron sin cerrar, cada una con su vista previa.
 */
export async function offlineUrls(athleteId: string) {
  const [schedule, open] = await Promise.all([
    getAthleteSchedule(athleteId),
    prisma.workoutLog.findMany({ where: { athleteId, completedAt: null }, select: { sessionId: true } }),
  ]);
  const today = todayISO();
  const until = addDaysISO(today, OFFLINE_DAYS_AHEAD);
  const openIds = new Set(open.map((l) => l.sessionId));
  const ids = [
    ...new Set(schedule.filter((s) => openIds.has(s.session.id) || (s.date && s.date >= today && s.date <= until)).map((s) => s.session.id)),
  ].slice(0, MAX_SESSIONS);
  return [...TABS, ...ids.flatMap((id) => [`/atleta/sesion/${id}`, `/atleta/sesion/${id}/ver`])];
}
