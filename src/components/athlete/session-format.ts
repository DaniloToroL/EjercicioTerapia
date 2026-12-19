import type { SessionView } from "@/lib/athlete-view";
import { formatDateShort } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";

// Textos de la prescripción que comparten la sesión en curso y la vista previa.

export type Prescription = SessionView["session"]["blocks"][number]["items"][number];
export type LastTime = SessionView["lastByExercise"][string];
export type Suggestion = SessionView["suggestions"][string];

/** Texto que abre un detalle al mantenerlo presionado: sin selección ni menú de iOS, y con respuesta al tocar. */
export const PRESSABLE = "select-none [-webkit-touch-callout:none] rounded-sm transition-opacity active:opacity-60";

function roundTo(value: number, step = 2.5) {
  return Math.round(value / step) * step;
}

/** Carga indicada por el entrenador; si la dio en % del 1RM se calcula con el mejor 1RM estimado. */
export function prescribedKg(p: Prescription, best1RM: number | undefined) {
  if (p.loadKg != null) return p.loadKg;
  if (p.loadPct && best1RM) return roundTo((p.loadPct / 100) * best1RM);
  return null;
}

/** Con columna de kilos: carga externa, o peso corporal con lastre indicado o sugerido. */
export function hasKgFor(p: Prescription, suggestion: Suggestion | undefined) {
  const t = p.exercise.loadType;
  return t === "EXTERNAL" || (t === "BODYWEIGHT" && (p.loadKg != null || !!suggestion));
}

/** De dónde sale la carga sugerida: "19 nov: 8x75 a RPE 9; para 6 reps a RPE 8". */
export function suggestionDetail(s: Suggestion) {
  const r = s.reference;
  const from = `${r.date ? `${formatDateShort(r.date)}: ` : ""}${r.reps}x${formatNumber(r.kg, 1)} a RPE ${formatNumber(r.rpe, 1)}`;
  const to = `para ${s.targetReps} reps a RPE ${formatNumber(s.targetRpe, 1)}${s.defaultTarget ? " (por defecto)" : ""}`;
  const notes = [s.capped && "ajuste limitado", s.confidence === "baja" && "estimación aproximada"].filter(Boolean).join(", ");
  return `${from}; ${to}${notes ? ` (${notes})` : ""}`;
}

/** Datos que no están en la tabla (tempo, descanso, % del 1RM). */
export function extras(p: Prescription) {
  const parts: string[] = [];
  if (p.loadKg == null && p.loadPct) parts.push(`${p.loadPct}% 1RM`);
  if (p.tempo) parts.push(`tempo ${p.tempo}`);
  if (p.restSec) parts.push(`descanso ${p.restSec >= 60 ? `${Math.floor(p.restSec / 60)}:${String(p.restSec % 60).padStart(2, "0")} min` : `${p.restSec} s`}`);
  return parts.join(", ");
}

/** Lo que registró la última vez: "19 nov: 5x90, 5x90, RPE 8". */
export function lastText(last: LastTime | undefined, isTime: boolean) {
  if (!last) return null;
  const sets = last.sets
    .slice(0, 6)
    .map((s) => `${isTime ? `${s.seconds ?? 0}s` : (s.reps ?? 0)}${s.loadKg != null ? `x${formatNumber(s.loadKg, 1)}` : ""}`);
  return `${formatDateShort(last.date)}: ${sets.join(", ")}${last.rpe != null ? `, RPE ${formatNumber(last.rpe, 1)}` : ""}`;
}

/** Texto del botón para pasar a la sesión según su estado. */
export function openSessionLabel(status: "done" | "in-progress" | "pending") {
  return status === "done" ? "Ver registro" : status === "in-progress" ? "Continuar sesión" : "Empezar sesión";
}
