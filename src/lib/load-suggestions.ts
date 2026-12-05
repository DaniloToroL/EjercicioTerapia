import "server-only";
import { pickReference, suggestLoad, type LoadSuggestion, type ReferenceSet } from "@/lib/autoregulation";
import { toISODate, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { getAthleteSchedule } from "@/lib/queries";

/** Lo que se hizo de un ejercicio prescrito en una sesión registrada. */
export type HistoryEntry = {
  exerciseId: string;
  date: string;
  sets: { kg: number | null; reps: number | null }[];
  rpe: number | null;
};

type HistorySet = {
  reps: number | null;
  loadKg: number | null;
  rpe: number | null;
  prescriptionId: string;
  workout: { id: string; date: Date };
  prescription: { exerciseId: string };
};

/**
 * Agrupa las series por sesión y ejercicio prescrito, con el RPE del ejercicio
 * (o el más alto de las series, en registros antiguos).
 */
export function groupHistory(sets: HistorySet[], exerciseRpe: Map<string, number | null>): HistoryEntry[] {
  const groups = new Map<string, HistoryEntry>();
  for (const s of sets) {
    const k = `${s.workout.id}:${s.prescriptionId}`;
    const g = groups.get(k) ?? { exerciseId: s.prescription.exerciseId, date: toISODate(s.workout.date), sets: [], rpe: exerciseRpe.get(k) ?? null };
    g.sets.push({ kg: s.loadKg, reps: s.reps });
    if (s.rpe != null && (g.rpe == null || s.rpe > g.rpe)) g.rpe = s.rpe;
    groups.set(k, g);
  }
  return [...groups.values()];
}

/** Series hechas y RPE por ejercicio de un atleta, sin la sesión indicada. */
export async function getExerciseHistory(athleteId: string, exerciseIds: string[], excludeSessionId?: string) {
  if (!exerciseIds.length) return [];
  const workout = { athleteId, ...(excludeSessionId ? { NOT: { sessionId: excludeSessionId } } : {}) };
  const [sets, rpes] = await Promise.all([
    prisma.setLog.findMany({
      where: { done: true, workout, prescription: { exerciseId: { in: exerciseIds } } },
      orderBy: { workout: { date: "desc" } },
      take: 2000,
      select: {
        reps: true,
        loadKg: true,
        rpe: true,
        prescriptionId: true,
        workout: { select: { id: true, date: true } },
        prescription: { select: { exerciseId: true } },
      },
    }),
    prisma.exerciseLog.findMany({
      where: { rpe: { not: null }, workout, prescription: { exerciseId: { in: exerciseIds } } },
      select: { workoutLogId: true, prescriptionId: true, rpe: true },
    }),
  ]);
  return groupHistory(sets, new Map(rpes.map((e) => [`${e.workoutLogId}:${e.prescriptionId}`, e.rpe])));
}

/**
 * Serie de referencia para un ejercicio: la sesión más reciente con RPE registrado. Si ese día el
 * ejercicio se hizo más de una vez (serie pesada y series de respaldo), se usa la más parecida en
 * repeticiones a lo que viene, porque Epley es más exacto entre esquemas cercanos.
 */
export function referenceFor(history: HistoryEntry[], exerciseId: string, targetReps: number | null, before?: string): ReferenceSet | null {
  const candidates = history
    .filter((h) => h.exerciseId === exerciseId && h.rpe != null && (!before || h.date < before))
    .map((h) => pickReference(h.sets, h.rpe!, h.date))
    .filter((r): r is ReferenceSet => r != null);
  if (!candidates.length) return null;
  const latest = candidates.reduce((d, r) => (r.date! > d ? r.date! : d), "");
  const sameDay = candidates.filter((r) => r.date === latest);
  const target = targetReps ?? sameDay[0].reps;
  sameDay.sort((a, b) => Math.abs(a.reps - target) - Math.abs(b.reps - target) || b.kg * (1 + b.reps / 30) - a.kg * (1 + a.reps / 30));
  return sameDay[0];
}

type PrescriptionForSuggestion = {
  repsMin: number | null;
  repsMax: number | null;
  rpeTarget: number | null;
  exercise: { id: string; loadType: string; pattern: string };
};

/** Carga sugerida para un ejercicio prescrito, o null si no hay con qué calcularla. */
export function suggestionFor(
  p: PrescriptionForSuggestion,
  history: HistoryEntry[],
  bodyWeightKg: number | null,
  before?: string,
): LoadSuggestion | null {
  const { loadType } = p.exercise;
  // Con peso corporal se calcula sobre la masa total (cuerpo + lastre) y se devuelve el lastre.
  if (loadType !== "EXTERNAL" && !(loadType === "BODYWEIGHT" && bodyWeightKg)) return null;
  const targetReps = p.repsMax ?? p.repsMin;
  const reference = referenceFor(history, p.exercise.id, targetReps, before);
  if (!reference) return null;
  return suggestLoad({
    reference,
    targetReps,
    targetRpe: p.rpeTarget,
    pattern: p.exercise.pattern,
    extraMassKg: loadType === "BODYWEIGHT" ? (bodyWeightKg ?? 0) : 0,
  });
}

/** Próximas sesiones del atleta con la carga sugerida por RPE para cada ejercicio con carga. */
export async function getUpcomingLoadSuggestions(athleteId: string, limitSessions = 8) {
  const [schedule, athlete] = await Promise.all([
    getAthleteSchedule(athleteId),
    prisma.user.findUnique({ where: { id: athleteId }, select: { bodyWeightKg: true } }),
  ]);
  const today = todayISO();
  const done = new Set(
    (await prisma.workoutLog.findMany({ where: { athleteId, completedAt: { not: null } }, select: { sessionId: true } })).map((w) => w.sessionId),
  );
  const upcoming = schedule.filter((s) => s.date && s.date >= today && !done.has(s.session.id)).slice(0, limitSessions);
  const exerciseIds = [...new Set(upcoming.flatMap((s) => s.session.blocks.flatMap((b) => b.items.map((i) => i.exercise.id))))];
  const history = await getExerciseHistory(athleteId, exerciseIds);
  const bodyWeightKg = athlete?.bodyWeightKg ?? null;

  return upcoming.map((s) => ({
    sessionId: s.session.id,
    date: s.date!,
    name: s.session.name,
    microcycleName: s.microcycleName,
    items: s.session.blocks.flatMap((b) =>
      b.items
        // Peso corporal solo cuando lleva lastre.
        .filter((i) => i.exercise.loadType === "EXTERNAL" || (i.exercise.loadType === "BODYWEIGHT" && i.loadKg != null))
        .map((i) => ({
          id: i.id,
          block: b.title,
          exercise: i.exercise.name,
          loadType: i.exercise.loadType,
          sets: i.sets,
          repsText: i.repsText,
          loadKg: i.loadKg,
          rpeTarget: i.rpeTarget,
          suggestion: suggestionFor(i, history, bodyWeightKg, s.date!),
        })),
    ),
  }));
}

export type UpcomingLoadSuggestions = Awaited<ReturnType<typeof getUpcomingLoadSuggestions>>;
