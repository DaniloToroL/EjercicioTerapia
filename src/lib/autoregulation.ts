/**
 * Carga sugerida a partir del RPE (escala de repeticiones en reserva, RIR).
 *
 * Método, reglas y fuentes: docs/autorregulacion-rpe.md
 *
 * 1. Repeticiones hasta el fallo de la serie de referencia = reps hechas + (10 - RPE).
 * 2. 1RM estimado con Epley sobre esas repeticiones: kg * (1 + repsAlFallo / 30).
 * 3. Carga para la próxima prescripción: 1RM / (1 + (reps objetivo + (10 - RPE objetivo)) / 30).
 * 4. El ajuste por esfuerzo se limita al rango de progresión del ACSM (hasta 10% en ejercicios
 *    de tren inferior, 5% en el resto) y se redondea al incremento de carga del ejercicio. Si ese
 *    tope es menor que un incremento y el RPE pide subir o bajar, se usa un incremento.
 *
 * Archivo sin dependencias de servidor: se usa en el servidor y en el teléfono.
 */

/** RPE objetivo cuando el entrenador no lo indicó: 2 repeticiones en reserva. */
export const DEFAULT_RPE_TARGET = 8;

/** Sobre este número de repeticiones la estimación pierde precisión (LeSuer 1997, Halperin 2022). */
export const RELIABLE_REPS = 10;

/** La escala RIR solo describe repeticiones en reserva desde RPE 5 (4 a 6 RIR). */
const MIN_RPE = 5;
const MAX_RPE = 10;

/** Ajuste máximo por esfuerzo, de una sesión a la siguiente. */
const MAX_INCREASE_LARGE = 0.1;
const MAX_INCREASE_SMALL = 0.05;
const MAX_DECREASE = 0.1;

/** Patrones de gran masa muscular: el ACSM sugiere el extremo alto del 2-10%. */
const LARGE_MUSCLE_PATTERNS = new Set(["SQUAT", "HINGE", "LUNGE"]);

export type ReferenceSet = { kg: number; reps: number; rpe: number; date?: string };

export type LoadSuggestion = {
  /** Carga sugerida, redondeada al incremento del ejercicio. */
  kg: number;
  /** 1RM estimado de la serie de referencia. */
  e1rm: number;
  reference: ReferenceSet;
  targetReps: number;
  targetRpe: number;
  /** El RPE objetivo no lo puso el entrenador: se usó DEFAULT_RPE_TARGET. */
  defaultTarget: boolean;
  /** Variación respecto de la carga de referencia, en %. */
  changePct: number;
  /** El ajuste por esfuerzo se limitó al tope de progresión. */
  capped: boolean;
  /** alta: 10 reps o menos y RPE 7 o más. baja: más de 12 reps o RPE bajo 6. */
  confidence: "alta" | "media" | "baja";
  /** Masa que se movió además de los kg (peso corporal en dominadas lastradas); 0 con carga externa. */
  extraMassKg: number;
};

export const clampRpe = (rpe: number) => Math.min(MAX_RPE, Math.max(MIN_RPE, rpe));

/** Tope del ajuste por esfuerzo de una sesión a la siguiente, como fracción (0,1 = 10%). */
export function effortCap(pattern?: string | null) {
  return { up: pattern && LARGE_MUSCLE_PATTERNS.has(pattern) ? MAX_INCREASE_LARGE : MAX_INCREASE_SMALL, down: MAX_DECREASE };
}

/** Repeticiones que se habrían podido hacer hasta el fallo. */
export function repsToFailure(reps: number, rpe: number) {
  return reps + (MAX_RPE - clampRpe(rpe));
}

/** 1RM estimado (Epley) desde una serie con su RPE. */
export function e1rmFromSet(kg: number, reps: number, rpe: number) {
  return kg * (1 + repsToFailure(reps, rpe) / 30);
}

/** Carga que corresponde a un 1RM para cierto número de reps y RPE. */
export function loadFor(e1rm: number, reps: number, rpe: number) {
  return e1rm / (1 + repsToFailure(reps, rpe) / 30);
}

/**
 * Incremento de carga disponible. Si la carga de referencia es múltiplo de 2,5 se asume barra y discos;
 * si no (mancuernas de 26 kg, máquinas de 54 kg), incrementos de 1 kg.
 */
export function loadStep(kg: number) {
  return Math.abs(kg / 2.5 - Math.round(kg / 2.5)) < 1e-6 ? 2.5 : 1;
}

export function roundToStep(kg: number, step: number) {
  return Math.round(kg / step) * step;
}

/**
 * Serie que se usa como referencia de una sesión: la de mayor 1RM estimado. El RPE se registra
 * una vez por ejercicio y describe la serie más exigente.
 */
export function pickReference(sets: { kg: number | null; reps: number | null }[], rpe: number, date?: string): ReferenceSet | null {
  let best: ReferenceSet | null = null;
  let bestE1rm = 0;
  for (const s of sets) {
    if (!s.kg || !s.reps || s.kg <= 0 || s.reps <= 0) continue;
    const e = e1rmFromSet(s.kg, s.reps, rpe);
    if (e > bestE1rm) {
      bestE1rm = e;
      best = { kg: s.kg, reps: s.reps, rpe, date };
    }
  }
  return best;
}

/**
 * Carga para la próxima sesión.
 * @param extraMassKg masa que también se mueve y no está en kg (peso corporal en dominadas lastradas).
 */
export function suggestLoad({
  reference,
  targetReps,
  targetRpe,
  pattern,
  extraMassKg = 0,
}: {
  reference: ReferenceSet;
  targetReps: number | null | undefined;
  targetRpe: number | null | undefined;
  pattern?: string | null;
  extraMassKg?: number;
}): LoadSuggestion | null {
  const { kg, reps, rpe } = reference;
  if (!kg || !reps || kg <= 0 || reps <= 0 || rpe == null) return null;
  const tReps = targetReps && targetReps > 0 ? targetReps : reps;
  const defaultTarget = targetRpe == null;
  const tRpe = clampRpe(targetRpe ?? DEFAULT_RPE_TARGET);

  const mass = kg + extraMassKg;
  const e1rm = e1rmFromSet(mass, reps, rpe);

  // Se separa el cambio de esquema (otras reps) del ajuste por esfuerzo (otro RPE):
  // solo este último se limita, porque es la progresión de una semana a la siguiente.
  const effort = (30 + repsToFailure(reps, rpe)) / (30 + repsToFailure(reps, tRpe));
  const scheme = (30 + repsToFailure(reps, tRpe)) / (30 + repsToFailure(tReps, tRpe));
  const cap = effortCap(pattern);
  const limited = Math.min(1 + cap.up, Math.max(1 - cap.down, effort));
  const capped = limited !== effort;

  const raw = mass * limited * scheme - extraMassKg;
  if (raw <= 0) return null;
  const step = loadStep(kg);
  let suggested = roundToStep(raw, step);
  // Si el tope queda bajo el incremento más chico disponible (5% de 20 kg = 1 kg con discos de 2,5),
  // pero el RPE pide al menos un incremento, se usa un incremento.
  const uncapped = roundToStep(mass * effort * scheme - extraMassKg, step);
  const schemeOnly = roundToStep(mass * scheme - extraMassKg, step);
  if (capped && suggested === schemeOnly && uncapped !== schemeOnly) suggested = schemeOnly + Math.sign(uncapped - schemeOnly) * step;
  suggested = Math.max(step, suggested);

  const maxReps = Math.max(reps, tReps);
  const confidence = maxReps > 12 || rpe < 6 ? "baja" : maxReps <= RELIABLE_REPS && rpe >= 7 ? "alta" : "media";

  return {
    kg: suggested,
    e1rm: Math.round((e1rm - extraMassKg) * 10) / 10,
    reference,
    targetReps: tReps,
    targetRpe: tRpe,
    defaultTarget,
    changePct: Math.round(((suggested - kg) / kg) * 1000) / 10,
    capped,
    confidence,
    extraMassKg,
  };
}
