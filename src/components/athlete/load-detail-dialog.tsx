"use client";

import { type LastTime, type Prescription, type Suggestion } from "@/components/athlete/session-format";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clampRpe, e1rmFromSet, effortCap, loadFor, loadStep, repsToFailure } from "@/lib/autoregulation";
import { formatDateLong, formatDateShort } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";

const f = (n: number) => formatNumber(n, 1);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const CONFIDENCE: Record<Suggestion["confidence"], string> = {
  alta: "10 repeticiones o menos y RPE 7 o más.",
  media: "11 a 12 repeticiones, o RPE entre 6 y 7.",
  baja: "más de 12 repeticiones o RPE bajo 6. En series largas el cálculo y la percepción del RPE pierden precisión.",
};

function setLine(s: LastTime["sets"][number], isTime: boolean) {
  if (isTime) return `${s.seconds ?? 0} s`;
  const reps = `${s.reps ?? 0} reps`;
  return s.loadKg != null ? `${reps} × ${f(s.loadKg)} kg` : reps;
}

function LastSection({ last, isTime, usedForSuggestion }: { last: LastTime; isTime: boolean; usedForSuggestion: boolean | null }) {
  return (
    <section className="space-y-1.5">
      <h3 className="font-semibold">La última vez</h3>
      <p className="text-muted-foreground">{capitalize(formatDateLong(last.date))}</p>
      <ol className="space-y-0.5 tabular-nums">
        {last.sets.map((s, i) => (
          <li key={i}>
            <span className="text-muted-foreground">Serie {i + 1}:</span> {setLine(s, isTime)}
          </li>
        ))}
      </ol>
      {last.rpe != null ? (
        <p>
          RPE {f(last.rpe)}: en la serie más exigente te quedaban {f(10 - clampRpe(last.rpe))} repeticiones.
        </p>
      ) : (
        <p className="text-muted-foreground">
          Sin RPE registrado.{usedForSuggestion === false && " Sin RPE no se puede calcular la carga, por eso la sugerencia usa otro día."}
        </p>
      )}
    </section>
  );
}

function SuggestionSection({ p, s, last, coachKg }: { p: Prescription; s: Suggestion; last: LastTime | undefined; coachKg: number | null | undefined }) {
  const r = s.reference;
  const extra = s.extraMassKg ?? 0;
  const mass = r.kg + extra;
  const refToFailure = repsToFailure(r.reps, r.rpe);
  const e1rm = e1rmFromSet(mass, r.reps, r.rpe);
  const targetToFailure = repsToFailure(s.targetReps, s.targetRpe);
  const direct = loadFor(e1rm, s.targetReps, s.targetRpe) - extra;
  const step = loadStep(r.kg);
  const cap = effortCap(p.exercise.pattern);
  const otherDay = last && r.date && last.date !== r.date;

  return (
    <section className="space-y-1.5">
      <h3 className="font-semibold">Carga sugerida: {f(s.kg)} kg</h3>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>
          <span className="font-medium">Referencia:</span> {r.date ? `${formatDateLong(r.date)}, ` : ""}
          {r.reps} reps con {f(r.kg)} kg{extra > 0 && ` de lastre + ${f(extra)} kg de peso corporal = ${f(mass)} kg`} a RPE {f(r.rpe)}.
          {otherDay && ` Es el último día con RPE registrado: el ${formatDateShort(last.date)} no lo tiene.`}
        </li>
        <li>
          RPE {f(r.rpe)} = {f(10 - clampRpe(r.rpe))} repeticiones en reserva: podías llegar a {f(refToFailure)}.
          {r.rpe < 5 && " Bajo RPE 5 la escala no describe repeticiones en reserva, así que se cuenta como 5."}
        </li>
        <li>
          <span className="font-medium">1RM estimado</span> (Epley): {f(mass)} × (1 + {f(refToFailure)} / 30) = {f(e1rm)} kg.
        </li>
        <li>
          <span className="font-medium">Para hoy:</span> {s.targetReps} reps a RPE {f(s.targetRpe)}
          {s.defaultTarget && " (el entrenador no puso RPE: se usa 8 por defecto)"}, o sea {f(targetToFailure)} repeticiones hasta el fallo.
        </li>
        <li>
          {f(e1rm)} ÷ (1 + {f(targetToFailure)} / 30){extra > 0 && ` − ${f(extra)} kg de peso corporal`} = {f(direct)} kg.
          {s.capped &&
            ` El RPE pedía un cambio mayor al permitido por sesión (hasta +${Math.round(cap.up * 100)}% en este ejercicio y −${Math.round(cap.down * 100)}%), así que se limita.`}{" "}
          Redondeado a {f(step)} kg: <span className="font-semibold">{f(s.kg)} kg</span>.
        </li>
      </ol>
      <p className="text-muted-foreground">
        Confianza {s.confidence}: {CONFIDENCE[s.confidence]}
      </p>
      {coachKg != null && coachKg !== s.kg && (
        <p>
          Tu entrenador indicó {f(coachKg)} kg. &quot;Usar&quot; cambia a {f(s.kg)} kg las series que te faltan; si no lo tocas, quedan los kilos del
          entrenador.
        </p>
      )}
      {coachKg === null && <p>Tu entrenador no puso kilos, así que esta carga ya viene en la tabla.</p>}
    </section>
  );
}

/**
 * Detalle de las líneas con fecha bajo un ejercicio (se abre manteniéndolas presionadas):
 * lo que registró la última vez, serie por serie, y de dónde sale la carga sugerida por RPE.
 * `coachKg`: kilos del entrenador en la sesión en curso; sin definir en la vista previa.
 */
export function LoadDetailDialog({
  open,
  onOpenChange,
  p,
  last,
  suggestion,
  coachKg,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  p: Prescription;
  last: LastTime | undefined;
  suggestion: Suggestion | undefined;
  coachKg?: number | null;
}) {
  const isTime = p.exercise.loadType === "TIME";
  const usedForSuggestion = suggestion && last ? suggestion.reference.date === last.date : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pr-8">{p.exercise.name}</DialogTitle>
          <DialogDescription>{suggestion ? "Tu último registro y cómo se calcula la carga sugerida." : "Tu último registro."}</DialogDescription>
        </DialogHeader>
        {last && <LastSection last={last} isTime={isTime} usedForSuggestion={usedForSuggestion} />}
        {suggestion && <SuggestionSection p={p} s={suggestion} last={last} coachKg={coachKg} />}
      </DialogContent>
    </Dialog>
  );
}
