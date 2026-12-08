"use client";

import { Check, CheckCheck, ChevronDown, ChevronLeft, Gauge, History, Info, Play, Plus, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { finishWorkout, reopenWorkout, resetWorkout } from "@/actions/workouts";
import { RestBar } from "@/components/athlete/rest-timer";
import { SessionClock } from "@/components/athlete/session-clock";
import { type EditField, type EditKey, SetEditDialog } from "@/components/athlete/set-edit-dialog";
import { StopwatchDial } from "@/components/athlete/stopwatch-dial";
import { WellnessForm } from "@/components/athlete/wellness-form";
import { VideoPlayer } from "@/components/video-player";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import type { SessionView } from "@/lib/athlete-view";
import { WELLNESS_LEVEL_LABELS, WELLNESS_LEVEL_STYLES, sessionColor } from "@/lib/constants";
import { formatDateCompact, formatDateShort } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";
import { clearSession, pendingForSession, saveExerciseRpe, saveSet, subscribePending } from "@/lib/offline-queue";
import { playSound, unlockSound } from "@/lib/sound";
import { cn } from "@/lib/utils";

type Prescription = SessionView["session"]["blocks"][number]["items"][number];
type LastTime = SessionView["lastByExercise"][string];
type Suggestion = SessionView["suggestions"][string];
type SetState = { reps: string; loadKg: string; seconds: string; done: boolean; queued?: boolean };
/** Lo que indicó el entrenador para cada serie; sirve para mostrar si el atleta hizo más o menos. */
type Baseline = { reps: string; loadKg: string; seconds: string };

const OFFLINE_MSG = "Sin señal: quedó guardado en el teléfono y se enviará al volver la conexión.";
const RPE_OPTIONS = [6, 7, 8, 9, 10];
const DOUBLE_TAP_MS = 350;
const key = (rxId: string, n: number) => `${rxId}:${n}`;
const restKey = (sessionId: string) => `descanso:${sessionId}`;
const str = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));
const num = (v: string) => {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Hora actual. Fuera del componente porque depende del reloj; solo se usa en eventos. */
function clock() {
  return Date.now();
}

function roundTo(value: number, step = 2.5) {
  return Math.round(value / step) * step;
}

/** Carga indicada por el entrenador; si la dio en % del 1RM se calcula con el mejor 1RM estimado. */
function prescribedKg(p: Prescription, best1RM: number | undefined) {
  if (p.loadKg != null) return p.loadKg;
  if (p.loadPct && best1RM) return roundTo((p.loadPct / 100) * best1RM);
  return null;
}

/** Con columna de kilos: carga externa, o peso corporal con lastre indicado o sugerido. */
function hasKgFor(p: Prescription, suggestion: Suggestion | undefined) {
  const t = p.exercise.loadType;
  return t === "EXTERNAL" || (t === "BODYWEIGHT" && (p.loadKg != null || !!suggestion));
}

/** El RPE se pide donde importa: con objetivo del entrenador o con carga externa. */
function needsRpe(p: Prescription) {
  return p.rpeTarget != null || p.exercise.loadType === "EXTERNAL";
}

/** Descanso que se inicia solo al marcar una serie: el indicado o, con carga externa, 2 minutos. */
function defaultRest(p: Prescription) {
  return p.restSec ?? (p.exercise.loadType === "EXTERNAL" ? 120 : null);
}

/** De dónde sale la carga sugerida: "19 nov: 8x75 a RPE 9; para 6 reps a RPE 8". */
function suggestionDetail(s: Suggestion) {
  const r = s.reference;
  const from = `${r.date ? `${formatDateShort(r.date)}: ` : ""}${r.reps}x${formatNumber(r.kg, 1)} a RPE ${formatNumber(r.rpe, 1)}`;
  const to = `para ${s.targetReps} reps a RPE ${formatNumber(s.targetRpe, 1)}${s.defaultTarget ? " (por defecto)" : ""}`;
  const notes = [s.capped && "ajuste limitado", s.confidence === "baja" && "estimación aproximada"].filter(Boolean).join(", ");
  return `${from}; ${to}${notes ? ` (${notes})` : ""}`;
}

/** Datos que no están en la tabla (tempo, descanso, % del 1RM). */
function extras(p: Prescription) {
  const parts: string[] = [];
  if (p.loadKg == null && p.loadPct) parts.push(`${p.loadPct}% 1RM`);
  if (p.tempo) parts.push(`tempo ${p.tempo}`);
  if (p.restSec) parts.push(`descanso ${p.restSec >= 60 ? `${Math.floor(p.restSec / 60)}:${String(p.restSec % 60).padStart(2, "0")} min` : `${p.restSec} s`}`);
  return parts.join(", ");
}

function lastText(last: LastTime | undefined, isTime: boolean) {
  if (!last) return null;
  const sets = last.sets
    .slice(0, 6)
    .map((s) => `${isTime ? `${s.seconds ?? 0}s` : (s.reps ?? 0)}${s.loadKg != null ? `x${formatNumber(s.loadKg, 1)}` : ""}`);
  return `${formatDateShort(last.date)}: ${sets.join(", ")}${last.rpe != null ? `, RPE ${formatNumber(last.rpe, 1)}` : ""}`;
}

/** Resumen de una fila cerrada: "3×5 · 105 kg". Si ya está hecho, con lo que se registró. */
function summaryText(p: Prescription, first: SetState | undefined, count: number, complete: boolean, hasKg: boolean) {
  const t = p.exercise.loadType;
  const unit = t === "TIME" ? " s" : t === "DISTANCE" ? " m" : "";
  const amount = t === "TIME" ? first?.seconds : first?.reps;
  const reps = complete && amount ? `${amount}${unit}` : p.repsText || (amount ? `${amount}${unit}` : "-");
  const kg = hasKg && first?.loadKg ? ` · ${first.loadKg} kg` : "";
  return `${count}×${reps}${kg}`;
}

/** Estado al final de cada fila: hecho, avance o pendiente. */
function Status({ done, count }: { done: number; count: number }) {
  if (done >= count) {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  }
  if (done > 0) return <span className="min-w-5 shrink-0 text-right text-xs font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">{done}/{count}</span>;
  return <span className="size-5 shrink-0 rounded-full border-2 border-muted-foreground/40" />;
}

/** Número de una serie. Doble toque abre el modal para cambiarlo; marca la diferencia con lo indicado. */
function TapValue({
  value,
  baseline,
  suffix = "",
  onEdit,
  disabled,
  label,
}: {
  value: string;
  baseline: string;
  suffix?: string;
  onEdit: () => void;
  disabled: boolean;
  label: string;
}) {
  const lastTap = useRef(0);
  const v = num(value);
  const b = num(baseline);
  const delta = v != null && b != null && v !== b ? v - b : null;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${label}: ${value || "sin dato"}. Doble toque para cambiar.`}
      onClick={(e) => {
        // Con teclado (detail 0) se abre directo; con el dedo o el mouse, al segundo toque seguido.
        if (e.detail === 0 || e.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
          lastTap.current = 0;
          onEdit();
        } else lastTap.current = e.timeStamp;
      }}
      className="relative h-9 w-full touch-manipulation rounded-md text-center text-base tabular-nums select-none enabled:active:bg-muted disabled:cursor-default"
    >
      {value ? `${value}${suffix}` : "-"}
      {delta != null && (
        <span
          className={cn(
            "pointer-events-none absolute top-0 right-1 text-[10px] font-semibold tabular-nums",
            delta > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400",
          )}
        >
          {delta > 0 ? "+" : "−"}
          {formatNumber(Math.abs(delta), 1)}
        </span>
      )}
    </button>
  );
}

function SetCheck({ s, n, onToggle, disabled }: { s: SetState; n: number; onToggle: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={s.done}
      aria-label={s.done ? `Serie ${n} hecha` : `Marcar serie ${n} como hecha`}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors",
        s.done ? (s.queued ? "border-amber-500 bg-amber-500 text-white" : "border-emerald-600 bg-emerald-600 text-white") : "border-muted-foreground/50 enabled:hover:bg-muted",
      )}
    >
      <Check className={cn("size-4", !s.done && "opacity-30")} />
    </button>
  );
}

/** Escala 1 a 10 en una sola fila (RPE de la sesión). Tocar el valor elegido lo borra. */
function RpeScale({ value, onChange, large }: { value: number | null; onChange: (v: number | null) => void; large?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 overflow-hidden rounded-md border" role="radiogroup" aria-label="RPE">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`RPE ${n}`}
          onClick={() => onChange(value === n ? null : n)}
          className={cn(
            "relative flex-1 border-l tabular-nums transition-colors first:border-l-0",
            large ? "h-11 text-base font-semibold" : "h-8 text-sm",
            value === n ? "bg-primary text-primary-foreground" : "hover:bg-muted",
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** RPE de un ejercicio: 6 a 10 en botones separados; el objetivo lleva un punto. */
function RpePills({ value, target, onChange, disabled }: { value: number | null; target: number | null; onChange: (v: number | null) => void; disabled: boolean }) {
  const options = [...new Set([...RPE_OPTIONS, ...(value != null ? [value] : [])])].sort((a, b) => a - b);
  return (
    <div className="flex min-w-0 flex-1 gap-1.5" role="radiogroup" aria-label="RPE">
      {options.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`RPE ${formatNumber(n, 1)}${target === n ? " (objetivo)" : ""}`}
          disabled={disabled}
          onClick={() => onChange(value === n ? null : n)}
          className={cn(
            "relative h-9 flex-1 rounded-md border text-sm tabular-nums transition-colors disabled:cursor-default",
            value === n ? "border-primary bg-primary font-semibold text-primary-foreground" : "enabled:hover:bg-muted",
            target === n && value !== n && "border-foreground/50",
          )}
        >
          {formatNumber(n, 1)}
          {target === n && value !== n && <span className="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />}
        </button>
      ))}
    </div>
  );
}

/** Ejercicio cerrado: una línea con nombre, resumen y estado al final. */
function ExerciseRow({ p, summary, done, count, onOpen }: { p: Prescription; summary: string; done: number; count: number; onOpen: () => void }) {
  const complete = done >= count;
  return (
    <button type="button" onClick={onOpen} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left transition-colors active:bg-muted/50">
      <span className={cn("min-w-0 flex-1 truncate text-sm", complete && "text-muted-foreground")}>
        {p.group && <span className="mr-1.5 rounded bg-muted px-1 text-xs font-semibold">{p.group}</span>}
        {p.exercise.name}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{summary}</span>
      <Status done={done} count={count} />
    </button>
  );
}

/** Ejercicio abierto: series en filas compactas (o cronómetro si es por tiempo) y RPE. */
function ExerciseItem({
  p,
  sets,
  baseline,
  count,
  hasKg,
  rpe,
  last,
  suggestion,
  disabled,
  onCollapse,
  onEdit,
  onToggle,
  onMarkAll,
  onAddSet,
  onRpe,
  onUseSuggestion,
  onSaveTimed,
}: {
  p: Prescription;
  sets: Record<string, SetState>;
  baseline: Baseline;
  count: number;
  hasKg: boolean;
  rpe: number | null;
  last: LastTime | undefined;
  suggestion: Suggestion | undefined;
  disabled: boolean;
  onCollapse: () => void;
  onEdit: (n: number, focus: EditKey) => void;
  onToggle: (n: number) => void;
  onMarkAll: () => void;
  onAddSet: () => void;
  onRpe: (v: number | null) => void;
  onUseSuggestion: () => void;
  onSaveTimed: (seconds: number) => void;
}) {
  const [showVideo, setShowVideo] = useState(false);
  const ex = p.exercise;
  const isTime = ex.loadType === "TIME";
  const rows = Array.from({ length: count }, (_, i) => i + 1);
  const done = rows.filter((n) => sets[key(p.id, n)]?.done).length;
  const allDone = done >= count;
  const nextSet = rows.find((n) => !sets[key(p.id, n)]?.done) ?? count + 1;
  const sub = [p.repsText && `${p.sets}×${p.repsText}`, p.rpeTarget != null && `RPE ${formatNumber(p.rpeTarget, 1)}`, extras(p)].filter(Boolean).join(" · ");
  const history = lastText(last, isTime);
  const missingRpe = allDone && needsRpe(p) && rpe == null && !disabled;
  // Carga sugerida por RPE: si el entrenador no puso kg ya viene cargada en la tabla; si puso otra, se puede usar.
  const coachKg = num(baseline.loadKg);
  const pendingDiffers = rows.some((n) => {
    const s = sets[key(p.id, n)];
    return s && !s.done && num(s.loadKg) !== suggestion?.kg;
  });
  const repsLabel = ex.loadType === "DISTANCE" ? "Metros" : "Reps";
  const cols = hasKg ? "grid-cols-[1.75rem_1fr_1fr_2.5rem]" : "grid-cols-[1.75rem_1fr_2.5rem]";

  return (
    <div className="space-y-2.5 bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onCollapse} aria-expanded="true" className="min-w-0 flex-1 text-left">
          <p className="leading-snug font-semibold">
            {p.group && <span className="mr-1.5 rounded bg-muted px-1 text-xs font-semibold">{p.group}</span>}
            {ex.name}
          </p>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </button>
        {ex.videoProvider !== "NONE" && (
          <Button variant={showVideo ? "secondary" : "ghost"} size="icon" onClick={() => setShowVideo((v) => !v)} aria-label={showVideo ? "Ocultar video" : "Ver video"}>
            <Play />
          </Button>
        )}
        <button
          type="button"
          onClick={onMarkAll}
          disabled={disabled || allDone}
          aria-label={allDone ? "Ejercicio completo" : "Marcar todas las series como hechas"}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold tabular-nums transition-colors",
            allDone ? "border-emerald-600 bg-emerald-600 text-white" : "enabled:hover:bg-muted",
          )}
        >
          <CheckCheck className="size-3.5" />
          {done}/{count}
        </button>
      </div>

      {p.notes && <p className="text-xs text-amber-800 dark:text-amber-300">{p.notes}</p>}
      {suggestion && hasKg && (
        <div className="flex items-start gap-2 rounded-md bg-muted/60 px-2 py-1.5 text-xs">
          <Gauge className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p>
              <span className="font-semibold">Según tu RPE: {formatNumber(suggestion.kg, 1)} kg</span>
              {p.loadKg != null && coachKg !== suggestion.kg && <span className="text-muted-foreground"> (entrenador: {formatNumber(p.loadKg, 1)} kg)</span>}
            </p>
            <p className="text-muted-foreground">{suggestionDetail(suggestion)}</p>
          </div>
          {!disabled && pendingDiffers && (
            <Button variant="outline" size="xs" onClick={onUseSuggestion}>
              Usar
            </Button>
          )}
        </div>
      )}
      {showVideo && <VideoPlayer provider={ex.videoProvider} url={ex.videoUrl} title={ex.name} autoLoad />}

      {isTime ? (
        <div className="space-y-3 pt-1">
          <StopwatchDial target={num(baseline.seconds)} setNumber={nextSet} disabled={disabled} onSave={onSaveTimed} />
          <div className="flex flex-wrap justify-center gap-1.5">
            {rows.map((n) => {
              const s = sets[key(p.id, n)];
              if (!s) return null;
              return (
                <div key={n} className={cn("flex h-10 items-center gap-1 rounded-full border pr-1 pl-3", s.done && "border-emerald-600/40 bg-emerald-500/10")}>
                  <span className="text-xs text-muted-foreground">{n}</span>
                  <div className="w-14">
                    <TapValue value={s.seconds} baseline={baseline.seconds} suffix=" s" onEdit={() => onEdit(n, "seconds")} disabled={disabled} label={`Serie ${n}, segundos`} />
                  </div>
                  <SetCheck s={s} n={n} onToggle={() => onToggle(n)} disabled={disabled} />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <div className={cn("grid items-center gap-1 text-xs text-muted-foreground", cols)}>
            <span className="pl-2">#</span>
            <span className="text-center">{repsLabel}</span>
            {hasKg && <span className="text-center">{ex.loadType === "BODYWEIGHT" ? "Lastre kg" : "Kg"}</span>}
            <span />
          </div>
          {rows.map((n) => {
            const s = sets[key(p.id, n)];
            if (!s) return null;
            return (
              <div key={n} className={cn("grid items-center gap-1 rounded-md transition-colors", cols, s.done ? "bg-emerald-500/10" : "bg-muted/50")}>
                <span className="pl-2 text-sm text-muted-foreground tabular-nums">{n}</span>
                <TapValue value={s.reps} baseline={baseline.reps} onEdit={() => onEdit(n, "reps")} disabled={disabled} label={`Serie ${n}, ${repsLabel.toLowerCase()}`} />
                {hasKg && <TapValue value={s.loadKg} baseline={baseline.loadKg} onEdit={() => onEdit(n, "loadKg")} disabled={disabled} label={`Serie ${n}, kilos`} />}
                <div className="flex justify-end pr-1">
                  <SetCheck s={s} n={n} onToggle={() => onToggle(n)} disabled={disabled} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(needsRpe(p) || rpe != null) && (
        <div className="flex items-center gap-2 pt-1">
          <span className={cn("w-10 shrink-0 text-xs leading-tight", missingRpe ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
            RPE
            {p.rpeTarget != null && <span className="block font-normal">obj. {formatNumber(p.rpeTarget, 1)}</span>}
          </span>
          <RpePills value={rpe} target={p.rpeTarget} onChange={onRpe} disabled={disabled} />
        </div>
      )}
      {missingRpe && <p className="text-xs text-amber-700 dark:text-amber-300">Marca el RPE para pasar al siguiente ejercicio.</p>}

      {(history || !disabled) && (
        <div className="flex items-center justify-between gap-3">
          {!disabled ? (
            <button type="button" onClick={onAddSet} className="flex h-8 shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <Plus className="size-3.5" /> Serie
            </button>
          ) : (
            <span />
          )}
          {history && (
            <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <History className="size-3 shrink-0" />
              <span className="truncate">{history}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Fecha local (AAAA-MM-DD) de una hora en milisegundos. */
function localISODate(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildInitial(view: SessionView) {
  const state: Record<string, SetState> = {};
  const counts: Record<string, number> = {};
  const baselines: Record<string, Baseline> = {};
  const rpe: Record<string, number | null> = {};
  const blockStarts: Record<string, number> = {};
  let sessionStart: number | null = null;
  const logged = new Map((view.workout?.sets ?? []).map((s) => [key(s.prescriptionId, s.setNumber), s]));
  let openId: string | null = null;
  for (const b of view.session.blocks) {
    for (const p of b.items) {
      const mine = (view.workout?.sets ?? []).filter((s) => s.prescriptionId === p.id);
      const count = Math.max(p.sets, 0, ...mine.map((s) => s.setNumber));
      counts[p.id] = count;
      const isTime = p.exercise.loadType === "TIME";
      const target = str(p.repsMax ?? p.repsMin);
      // Sin carga del entrenador, se usa la calculada por RPE.
      const kg = prescribedKg(p, view.best1RM[p.exercise.id]) ?? view.suggestions[p.id]?.kg ?? null;
      const base: Baseline = { reps: isTime ? "" : target, seconds: isTime ? target : "", loadKg: str(kg) };
      baselines[p.id] = base;
      rpe[p.id] = view.workout?.exerciseRpe[p.id] ?? null;
      let done = 0;
      for (let n = 1; n <= count; n++) {
        const l = logged.get(key(p.id, n));
        state[key(p.id, n)] = l ? { reps: str(l.reps), loadKg: str(l.loadKg), seconds: str(l.seconds), done: l.done } : { ...base, done: false };
        if (l?.done) done++;
      }
      if (done < count && !openId) openId = p.id;
      // El bloque empezó con su primera serie hecha.
      for (const s of mine) {
        const at = Date.parse(s.at);
        if (s.done && (!blockStarts[b.id] || at < blockStarts[b.id])) blockStarts[b.id] = at;
        if (s.done && (sessionStart == null || at < sessionStart)) sessionStart = at;
      }
    }
  }
  return {
    state,
    counts,
    baselines,
    rpe,
    blockStarts,
    openId: view.workout?.completedAt ? null : openId,
    // El reloj parte con la primera serie hecha, no con el check-in.
    sessionStart,
  };
}

export function SessionRunner({ view }: { view: SessionView }) {
  const router = useRouter();
  const initial = useMemo(() => buildInitial(view), [view]);
  const [sets, setSets] = useState(initial.state);
  const [counts, setCounts] = useState(initial.counts);
  const [rpe, setRpe] = useState(initial.rpe);
  const [openId, setOpenId] = useState(initial.openId);
  const [blockStarts, setBlockStarts] = useState(initial.blockStarts);
  const [sessionStart, setSessionStart] = useState(initial.sessionStart);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setSets(initial.state);
    setCounts(initial.counts);
    setRpe(initial.rpe);
    setOpenId(initial.openId);
    setBlockStarts(initial.blockStarts);
    setSessionStart(initial.sessionStart);
    setExpanded({});
  }
  const [skipCheckin, setSkipCheckin] = useState(false);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ rxId: string; n: number; focus: EditKey } | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [sessionRpe, setSessionRpe] = useState<number | null>(view.workout?.sessionRpe ?? null);
  const [finishing, setFinishing] = useState(false);
  const completed = !!view.workout?.completedAt;
  // El check-in se pide antes de empezar; con series ya registradas no se vuelve a pedir.
  const needsCheckin = !view.checkin && !view.workout && !skipCheckin;
  const sessionId = view.session.id;

  const items = useMemo(() => view.session.blocks.flatMap((b) => b.items.map((p) => ({ p, blockId: b.id }))), [view]);
  const byId = useMemo(() => new Map(items.map((x) => [x.p.id, x])), [items]);

  // Registros que quedaron en la cola offline de este teléfono.
  useEffect(() => {
    const pending = pendingForSession(sessionId);
    if (!pending.sets.length && !pending.rpes.length) return;
    // localStorage solo existe en el navegador: se lee al montar y se superpone al estado del servidor.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSets((prev) => {
      const next = { ...prev };
      for (const s of pending.sets) {
        next[key(s.prescriptionId, s.setNumber)] = { reps: str(s.reps), loadKg: str(s.loadKg), seconds: str(s.seconds), done: s.done, queued: true };
      }
      return next;
    });
    setRpe((prev) => ({ ...prev, ...Object.fromEntries(pending.rpes.map((r) => [r.prescriptionId, r.rpe])) }));
  }, [sessionId]);

  // El navegador solo permite sonido después de un toque (y lo suspende al pasar a segundo plano): cada toque lo reactiva.
  useEffect(() => {
    document.addEventListener("pointerdown", unlockSound);
    return () => document.removeEventListener("pointerdown", unlockSound);
  }, []);

  // Un descanso en curso sigue al volver a abrir la app.
  useEffect(() => {
    const stored = Number(localStorage.getItem(restKey(sessionId)) ?? 0);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stored > Date.now()) setRestEnd(stored);
  }, [sessionId]);

  // Cuando la cola se vacía (volvió la señal), las series dejan de mostrarse como pendientes.
  useEffect(
    () =>
      subscribePending((count) => {
        if (count === 0) setSets((prev) => Object.fromEntries(Object.entries(prev).map(([k, s]) => [k, s.queued ? { ...s, queued: false } : s])));
      }),
    [],
  );

  // Al pasar al siguiente ejercicio se lleva a la vista (no al cargar la página).
  const firstOpen = useRef(true);
  useEffect(() => {
    if (firstOpen.current) {
      firstOpen.current = false;
      return;
    }
    if (openId) document.getElementById(`ej-${openId}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [openId]);

  const setRest = useCallback(
    (endsAt: number | null) => {
      setRestEnd(endsAt);
      try {
        if (endsAt) localStorage.setItem(restKey(sessionId), String(endsAt));
        else localStorage.removeItem(restKey(sessionId));
      } catch {
        // Sin almacenamiento (modo privado): el descanso solo vive en pantalla.
      }
    },
    [sessionId],
  );
  const stopRest = useCallback(() => setRest(null), [setRest]);

  const persist = useCallback(
    async (rxId: string, n: number, s: SetState) => {
      const res = await saveSet({
        sessionId,
        prescriptionId: rxId,
        setNumber: n,
        reps: num(s.reps) != null ? Math.round(num(s.reps)!) : null,
        loadKg: num(s.loadKg),
        seconds: num(s.seconds) != null ? Math.round(num(s.seconds)!) : null,
        done: s.done,
      });
      if (res.error) toast.error(res.error);
      setSets((prev) => ({ ...prev, [key(rxId, n)]: { ...prev[key(rxId, n)], queued: !res.saved && !res.error } }));
      if (!res.saved && !res.error) toast.info(OFFLINE_MSG, { id: "offline" });
    },
    [sessionId],
  );

  const countOf = (rxId: string) => counts[rxId] ?? byId.get(rxId)?.p.sets ?? 0;
  function doneOf(rxId: string, s: Record<string, SetState> = sets) {
    let d = 0;
    for (let n = 1; n <= countOf(rxId); n++) if (s[key(rxId, n)]?.done) d++;
    return d;
  }
  const isComplete = (rxId: string, s: Record<string, SetState> = sets) => doneOf(rxId, s) >= countOf(rxId);

  /** Siguiente ejercicio sin terminar, en orden y dando la vuelta al principio. */
  function nextIncomplete(afterId: string, s: Record<string, SetState>) {
    const i = items.findIndex((x) => x.p.id === afterId);
    return [...items.slice(i + 1), ...items.slice(0, i)].find((x) => !isComplete(x.p.id, s))?.p.id ?? null;
  }

  // El reloj de la sesión y el del bloque parten con la primera serie hecha.
  function markStarted(rxId: string) {
    const t = clock();
    const blockId = byId.get(rxId)?.blockId;
    setSessionStart((s) => s ?? t);
    if (blockId) setBlockStarts((b) => (b[blockId] ? b : { ...b, [blockId]: t }));
  }

  /** Tras marcar series: descanso automático y, si el ejercicio quedó completo (con su RPE), abre el siguiente. */
  function afterDone(p: Prescription, next: Record<string, SetState>) {
    markStarted(p.id);
    const rest = defaultRest(p);
    if (rest && !items.every((x) => isComplete(x.p.id, next))) setRest(clock() + rest * 1000);
    if (!isComplete(p.id, sets) && isComplete(p.id, next)) {
      const blockId = byId.get(p.id)?.blockId;
      const blockItems = items.filter((x) => x.blockId === blockId);
      if (blockItems.every((x) => isComplete(x.p.id, next))) playSound("block");
      if (blockId) {
        setExpanded((e) => {
          const copy = { ...e };
          delete copy[blockId];
          return copy;
        });
      }
      if (!(needsRpe(p) && rpe[p.id] == null) && openId === p.id) setOpenId(nextIncomplete(p.id, next));
    }
  }

  function toggle(p: Prescription, n: number) {
    const current = { ...sets[key(p.id, n)], done: !sets[key(p.id, n)].done };
    const next = { ...sets, [key(p.id, n)]: current };
    setSets(next);
    persist(p.id, n, current);
    if (current.done) afterDone(p, next);
  }

  // Todas las series pendientes del ejercicio, tal como están (lo indicado o lo que se editó).
  function markAll(p: Prescription) {
    const updates: [number, SetState][] = [];
    for (let n = 1; n <= countOf(p.id); n++) {
      const s = sets[key(p.id, n)];
      if (s && !s.done) updates.push([n, { ...s, done: true }]);
    }
    if (!updates.length) return;
    const next = { ...sets, ...Object.fromEntries(updates.map(([n, s]) => [key(p.id, n), s])) };
    setSets(next);
    updates.forEach(([n, s]) => persist(p.id, n, s));
    afterDone(p, next);
  }

  // Serie por tiempo desde el cronómetro: va a la primera pendiente o agrega una.
  function saveTimed(p: Prescription, seconds: number) {
    const count = countOf(p.id);
    let n = 1;
    while (n <= count && sets[key(p.id, n)]?.done) n++;
    const base = sets[key(p.id, n)] ?? sets[key(p.id, n - 1)] ?? { ...initial.baselines[p.id], done: false };
    const current = { ...base, seconds: String(seconds), done: true };
    if (n > count) setCounts((c) => ({ ...c, [p.id]: n }));
    const next = { ...sets, [key(p.id, n)]: current };
    setSets(next);
    persist(p.id, n, current);
    afterDone(p, next);
  }

  function addSet(p: Prescription) {
    const n = countOf(p.id) + 1;
    const prev = sets[key(p.id, n - 1)] ?? initial.baselines[p.id];
    setCounts((c) => ({ ...c, [p.id]: n }));
    setSets((s) => ({ ...s, [key(p.id, n)]: { reps: prev.reps, loadKg: prev.loadKg, seconds: prev.seconds, done: false } }));
  }

  // Pone la carga sugerida en las series que faltan.
  function applySuggestion(p: Prescription) {
    const s = view.suggestions[p.id];
    if (!s) return;
    setSets((prev) => {
      const next = { ...prev };
      for (let n = 1; n <= countOf(p.id); n++) {
        const cur = next[key(p.id, n)];
        if (cur && !cur.done) next[key(p.id, n)] = { ...cur, loadKg: str(s.kg) };
      }
      return next;
    });
  }

  async function changeRpe(p: Prescription, value: number | null) {
    const before = rpe[p.id];
    setRpe((prev) => ({ ...prev, [p.id]: value }));
    // Con las series hechas, el RPE cierra el ejercicio: se abre el siguiente tras un momento (por si fue un toque errado).
    if (before == null && value != null && isComplete(p.id) && openId === p.id) {
      const next = nextIncomplete(p.id, sets);
      setTimeout(() => setOpenId((id) => (id === p.id ? next : id)), 700);
    }
    const res = await saveExerciseRpe({ sessionId, prescriptionId: p.id, rpe: value });
    if (res.error) toast.error(res.error);
    else if (!res.saved) toast.info(OFFLINE_MSG, { id: "offline" });
  }

  function acceptEdit(values: Partial<Record<EditKey, string>>) {
    if (!editing) return;
    const { rxId, n } = editing;
    const current = { ...sets[key(rxId, n)], ...values };
    setSets((prev) => ({ ...prev, [key(rxId, n)]: current }));
    // Una serie ya hecha se guarda al tiro; una pendiente, al marcarla.
    if (current.done) persist(rxId, n, current);
    setEditing(null);
  }

  const totalSets = Object.values(counts).reduce((s, n) => s + n, 0);
  const doneSets = Object.values(sets).filter((s) => s.done).length;
  const exerciseDone = items.filter((x) => isComplete(x.p.id)).length;
  const [openedAt] = useState(() => Date.now());
  const defaultMinutes = sessionStart ? Math.min(600, Math.max(1, Math.round((openedAt - sessionStart) / 60000))) : null;
  // Una sesión que quedó abierta desde otro día (o hace horas) probablemente se empezó sin querer.
  const staleSince = !completed && sessionStart != null && openedAt - sessionStart > 6 * 3600 * 1000 ? localISODate(sessionStart) : null;
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  async function reset() {
    setResetting(true);
    try {
      const res = await resetWorkout(sessionId);
      if (!res.ok) toast.error(res.error);
      else {
        clearSession(sessionId);
        setRest(null);
        setConfirmReset(false);
        router.refresh();
      }
    } catch {
      toast.error("Sin conexión: intenta de nuevo cuando tengas señal.");
    }
    setResetting(false);
  }

  // Bloque del reloj: el del ejercicio abierto o, si no hay, el último que empezó.
  const clockBlockId =
    (openId && byId.get(openId)?.blockId) || Object.entries(blockStarts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const clockBlock = view.session.blocks.find((b) => b.id === clockBlockId);

  async function finish(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sessionRpe) {
      toast.error("Indica el RPE de la sesión");
      return;
    }
    const f = new FormData(e.currentTarget);
    setFinishing(true);
    try {
      const duration = num(String(f.get("duration") ?? ""));
      const res = await finishWorkout({
        sessionId,
        sessionRpe,
        durationMin: duration ? Math.round(duration) : null,
        comment: String(f.get("comment") ?? "") || null,
      });
      if (!res.ok) toast.error(res.error);
      else {
        setRest(null);
        toast.success("Sesión registrada");
        router.push("/atleta");
      }
    } catch {
      toast.error("Sin conexión. Las series están guardadas; cierra la sesión cuando tengas señal.");
    }
    setFinishing(false);
  }

  async function reopen() {
    const res = await reopenWorkout(sessionId);
    if (!res.ok) toast.error(res.error);
    else router.refresh();
  }

  const c = sessionColor(view.session.color);
  const checkin = view.checkin;
  const lowWellness = checkin && (checkin.result.level === "warning" || checkin.result.level === "bad");

  // Modal de edición de una serie (doble toque sobre un número).
  let editDialog: React.ReactNode = null;
  const editP = editing ? byId.get(editing.rxId)?.p : undefined;
  if (editing && editP && sets[key(editP.id, editing.n)]) {
    const s = sets[key(editP.id, editing.n)];
    const base = initial.baselines[editP.id];
    const lt = editP.exercise.loadType;
    const fields: EditField[] =
      lt === "TIME"
        ? [{ key: "seconds", label: "Segundos", step: 5, value: s.seconds, decimal: false }]
        : [{ key: "reps", label: lt === "DISTANCE" ? "Metros" : "Repeticiones", step: lt === "DISTANCE" ? 10 : 1, value: s.reps, decimal: false }];
    if (lt !== "TIME" && hasKgFor(editP, view.suggestions[editP.id])) {
      fields.push({ key: "loadKg", label: lt === "BODYWEIGHT" ? "Lastre (kg)" : "Kilos", step: 2.5, value: s.loadKg, decimal: true });
    }
    const indicated = [lt === "TIME" ? base.seconds && `${base.seconds} s` : base.reps && `${base.reps} reps`, base.loadKg && `${base.loadKg} kg`]
      .filter(Boolean)
      .join(" con ");
    editDialog = (
      <SetEditDialog
        key={`${editing.rxId}:${editing.n}`}
        title={editP.exercise.name}
        description={`Serie ${editing.n}${indicated ? `. Indicado: ${indicated}.` : ""}`}
        fields={fields}
        focus={editing.focus}
        onCancel={() => setEditing(null)}
        onAccept={acceptEdit}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 -mt-4 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 shrink-0"
            aria-label="Volver"
            // Vuelve a donde se abrió (Hoy o Calendario); si se entró directo, a Hoy.
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/atleta"))}
          >
            <ChevronLeft className="size-5" />
          </Button>
          <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} />
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{view.session.name}</h1>
          {!needsCheckin && (
            <SessionClock
              sessionStart={sessionStart}
              blockStart={clockBlockId ? (blockStarts[clockBlockId] ?? null) : null}
              blockTitle={clockBlock?.title ?? null}
              finishedMin={completed ? (view.workout?.durationMin ?? 0) : null}
            />
          )}
        </div>
        {!needsCheckin && (
          <div className="mt-2 flex items-center gap-2">
            <Progress value={totalSets ? (doneSets / totalSets) * 100 : 0} className="h-1 flex-1" />
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {exerciseDone} de {items.length} ejercicios
            </span>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">
          {view.date ? `${formatDateCompact(view.date)}, ` : ""}
          {view.microcycleName}
        </p>
        {view.session.notes && (
          <button
            type="button"
            onClick={() => setNotesOpen((o) => !o)}
            aria-expanded={notesOpen}
            className="flex w-full items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-left text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span className={cn("min-w-0 flex-1", !notesOpen && "line-clamp-1")}>{view.session.notes}</span>
            <ChevronDown className={cn("mt-0.5 size-3.5 shrink-0 transition-transform", notesOpen && "rotate-180")} />
          </button>
        )}
      </div>

      {needsCheckin ? (
        <>
          <WellnessForm sessionId={sessionId} thresholds={view.thresholds} onDone={() => router.refresh()} />
          <Button variant="link" className="w-full" onClick={() => setSkipCheckin(true)}>
            Ver la sesión sin hacer el check-in
          </Button>
        </>
      ) : (
        <>
          {checkin && (
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", WELLNESS_LEVEL_STYLES[checkin.result.level])}>
                  Regeneración {checkin.total}
                </span>
                <span className="truncate text-muted-foreground">{WELLNESS_LEVEL_LABELS[checkin.result.level]}</span>
              </div>
              {lowWellness && <p className="text-xs text-amber-800 dark:text-amber-300">{checkin.result.message}</p>}
            </div>
          )}

          {staleSince && (
            <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
              <p className="min-w-0 flex-1" suppressHydrationWarning>
                Esta sesión quedó abierta desde el {formatDateCompact(staleSince)}. ¿La empiezas de nuevo?
              </p>
              <Button size="sm" variant="outline" onClick={() => setConfirmReset(true)}>
                Reiniciar
              </Button>
            </div>
          )}

          {completed ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
              <div>
                <p className="font-semibold text-emerald-700 dark:text-emerald-400">Sesión completada</p>
                <p className="text-muted-foreground">
                  RPE {view.workout?.sessionRpe != null ? formatNumber(view.workout.sessionRpe, 1) : "-"}, {view.workout?.durationMin ?? "-"} min
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={reopen}>
                Editar registro
              </Button>
            </div>
          ) : (
            doneSets === 0 && (
              <p className="text-xs text-muted-foreground">Toca ✓ en cada serie que hiciste tal como está. Si hiciste otra cosa, toca dos veces el número y cámbialo.</p>
            )
          )}

          {view.session.blocks
            .filter((b) => b.items.length > 0)
            .map((b) => {
              const done = b.items.filter((p) => isComplete(p.id)).length;
              const blockDone = done === b.items.length;
              // Un bloque terminado se pliega, salvo que tenga el ejercicio abierto (falta su RPE) o se haya abierto a mano.
              const isOpen = expanded[b.id] ?? (!blockDone || b.items.some((p) => p.id === openId));
              return (
                <section key={b.id} className="overflow-hidden rounded-xl border bg-card">
                  <h2>
                    <button
                      type="button"
                      onClick={() => setExpanded((e) => ({ ...e, [b.id]: !isOpen }))}
                      aria-expanded={isOpen}
                      className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left"
                    >
                      <span className={cn("shrink-0 text-xs font-bold tracking-wide uppercase", c.text)}>{b.title}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                        {!isOpen && `${b.items.length} ${b.items.length === 1 ? "ejercicio" : "ejercicios"}`}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {done}/{b.items.length}
                      </span>
                      {blockDone ? (
                        <Status done={1} count={1} />
                      ) : (
                        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                      )}
                    </button>
                  </h2>
                  {isOpen && (
                    <div className="divide-y border-t">
                      {b.items.map((p) => {
                        const count = countOf(p.id);
                        const suggestion = view.suggestions[p.id];
                        const hasKg = hasKgFor(p, suggestion);
                        if (p.id !== openId) {
                          const exDone = doneOf(p.id);
                          return (
                            <ExerciseRow
                              key={p.id}
                              p={p}
                              summary={summaryText(p, sets[key(p.id, 1)], count, exDone >= count, hasKg)}
                              done={exDone}
                              count={count}
                              onOpen={() => setOpenId(p.id)}
                            />
                          );
                        }
                        return (
                          <div key={p.id} id={`ej-${p.id}`} className="scroll-mt-32">
                            <ExerciseItem
                              p={p}
                              sets={sets}
                              baseline={initial.baselines[p.id]}
                              count={count}
                              hasKg={hasKg}
                              rpe={rpe[p.id] ?? null}
                              last={view.lastByExercise[p.exercise.id]}
                              suggestion={suggestion}
                              disabled={completed}
                              onCollapse={() => setOpenId(null)}
                              onEdit={(n, focus) => setEditing({ rxId: p.id, n, focus })}
                              onToggle={(n) => toggle(p, n)}
                              onMarkAll={() => markAll(p)}
                              onAddSet={() => addSet(p)}
                              onRpe={(v) => changeRpe(p, v)}
                              onUseSuggestion={() => applySuggestion(p)}
                              onSaveTimed={(sec) => saveTimed(p, sec)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}

          {!completed && (
            <section className="space-y-3 rounded-xl border bg-card p-3">
              <div>
                <h2 className="font-semibold">Terminar sesión</h2>
                <p className="text-xs text-muted-foreground">RPE de la sesión completa: 1 muy fácil, 10 máximo esfuerzo.</p>
              </div>
              <form onSubmit={finish} className="space-y-3">
                <RpeScale value={sessionRpe} onChange={setSessionRpe} large />
                <div className="flex items-center gap-3">
                  <label htmlFor="duration" className="shrink-0 text-sm">
                    Duración (min)
                  </label>
                  <Input id="duration" name="duration" inputMode="numeric" defaultValue={defaultMinutes ?? ""} placeholder="Automática" />
                </div>
                <Textarea name="comment" rows={2} placeholder="Comentario para tu entrenador (opcional)" defaultValue={view.workout?.comment ?? ""} />
                <Button type="submit" className="h-11 w-full" disabled={finishing}>
                  {finishing ? "Guardando..." : "Terminar y guardar"}
                </Button>
              </form>
              {view.workout && (
                <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setConfirmReset(true)}>
                  <RotateCcw />
                  Reiniciar sesión
                </Button>
              )}
            </section>
          )}

          {!completed && (
            <>
              <div className="h-16" aria-hidden="true" />
              <RestBar endsAt={restEnd} onStart={(sec) => setRest(clock() + sec * 1000)} onAdd={(sec) => setRest((restEnd ?? clock()) + sec * 1000)} onStop={stopRest} />
            </>
          )}
        </>
      )}

      {editDialog}
      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Reiniciar la sesión?</AlertDialogTitle>
            <AlertDialogDescription>Se borran las series y RPE que marcaste en esta sesión y el reloj vuelve a cero.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={resetting}
              onClick={(e) => {
                e.preventDefault();
                void reset();
              }}
            >
              Reiniciar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
