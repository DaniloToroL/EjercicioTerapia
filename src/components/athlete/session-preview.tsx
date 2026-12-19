"use client";

import { ChevronLeft, Eye, Gauge, History, Info, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoadDetailDialog } from "@/components/athlete/load-detail-dialog";
import { PRESSABLE, type LastTime, type Prescription, type Suggestion, extras, hasKgFor, lastText, openSessionLabel, prescribedKg, suggestionDetail } from "@/components/athlete/session-format";
import { VideoPlayer } from "@/components/video-player";
import { Button } from "@/components/ui/button";
import { useLongPress } from "@/hooks/use-long-press";
import type { SessionView } from "@/lib/athlete-view";
import { sessionColor } from "@/lib/constants";
import { formatDateCompact } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";
import { cn } from "@/lib/utils";

function PreviewItem({ p, kg, suggestion, last }: { p: Prescription; kg: number | null; suggestion: Suggestion | undefined; last: LastTime | undefined }) {
  const [showVideo, setShowVideo] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const press = useLongPress(() => setShowDetail(true));
  const ex = p.exercise;
  const t = ex.loadType;
  const unit = t === "TIME" ? " s" : t === "DISTANCE" ? " m" : "";
  const target = p.repsMax ?? p.repsMin;
  const reps = p.repsText || (target != null ? `${target}${unit}` : "-");
  const hasKg = hasKgFor(p, suggestion);
  const fromSuggestion = p.loadKg == null && !p.loadPct && suggestion != null;
  const sub = [p.rpeTarget != null && `RPE ${formatNumber(p.rpeTarget, 1)}`, extras(p)].filter(Boolean).join(" · ");
  const history = lastText(last, t === "TIME");

  return (
    <li className="space-y-1.5 px-3 py-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug font-medium">
            {p.group && <span className="mr-1.5 rounded bg-muted px-1 text-xs font-semibold">{p.group}</span>}
            {ex.name}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">
              {p.sets}×{reps}
              {hasKg && kg != null && ` · ${formatNumber(kg, 1)} kg`}
            </span>
            {sub && ` · ${sub}`}
          </p>
        </div>
        {ex.videoProvider !== "NONE" && (
          <Button variant={showVideo ? "secondary" : "ghost"} size="icon-sm" onClick={() => setShowVideo((v) => !v)} aria-label={showVideo ? "Ocultar video" : "Ver video"}>
            <Play />
          </Button>
        )}
      </div>
      {p.notes && <p className="text-xs text-amber-800 dark:text-amber-300">{p.notes}</p>}
      {suggestion && hasKg && (
        <button
          type="button"
          {...press}
          aria-haspopup="dialog"
          title="Mantén presionado para ver el detalle"
          className={cn("flex items-start gap-1.5 text-left text-xs text-muted-foreground", PRESSABLE)}
        >
          <Gauge className="mt-0.5 size-3 shrink-0" />
          <span>
            {fromSuggestion ? "Carga según tu RPE" : `Según tu RPE: ${formatNumber(suggestion.kg, 1)} kg`} ({suggestionDetail(suggestion)})
          </span>
        </button>
      )}
      {history && (
        <button
          type="button"
          {...press}
          aria-haspopup="dialog"
          title="Mantén presionado para ver el detalle"
          className={cn("flex max-w-full items-center gap-1.5 text-xs text-muted-foreground", PRESSABLE)}
        >
          <History className="size-3 shrink-0" />
          <span className="truncate">{history}</span>
        </button>
      )}
      {showVideo && <VideoPlayer provider={ex.videoProvider} url={ex.videoUrl} title={ex.name} autoLoad />}
      <LoadDetailDialog open={showDetail} onOpenChange={setShowDetail} p={p} last={last} suggestion={hasKg ? suggestion : undefined} />

    </li>
  );
}

/** La rutina de una sesión para mirarla antes de empezar: sin check-in, sin reloj y sin registrar nada. */
export function SessionPreview({ view }: { view: SessionView }) {
  const router = useRouter();
  const c = sessionColor(view.session.color);
  const status = view.workout?.completedAt ? "done" : view.workout ? "in-progress" : "pending";
  const href = `/atleta/sesion/${view.session.id}`;
  const blocks = view.session.blocks.filter((b) => b.items.length > 0);
  const total = blocks.reduce((n, b) => n + b.items.length, 0);

  return (
    <div className="space-y-3">
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 -mt-4 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 shrink-0"
            aria-label="Volver"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/atleta"))}
          >
            <ChevronLeft className="size-5" />
          </Button>
          <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} />
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{view.session.name}</h1>
          <Button asChild size="sm" variant={status === "done" ? "outline" : "default"}>
            <Link href={href}>{status === "done" ? "Registro" : status === "in-progress" ? "Continuar" : "Empezar"}</Link>
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Eye className="size-3.5" />
          Vista previa{view.date ? `, ${formatDateCompact(view.date)}` : ""}, {view.microcycleName}. {total} ejercicios.
        </p>
        {view.session.notes && (
          <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 whitespace-pre-line">{view.session.notes}</span>
          </p>
        )}
      </div>

      {blocks.map((b) => (
        <section key={b.id} className="overflow-hidden rounded-xl border bg-card">
          <h2 className="flex min-h-10 items-center gap-2 border-b px-3 py-2">
            <span className={cn("text-xs font-bold tracking-wide uppercase", c.text)}>{b.title}</span>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">{b.items.length}</span>
          </h2>
          <ul className="divide-y">
            {b.items.map((p) => {
              const suggestion = view.suggestions[p.id];
              const kg = prescribedKg(p, view.best1RM[p.exercise.id]) ?? suggestion?.kg ?? null;
              return <PreviewItem key={p.id} p={p} kg={kg} suggestion={suggestion} last={view.lastByExercise[p.exercise.id]} />;
            })}
          </ul>
        </section>
      ))}

      <Button asChild className="h-11 w-full" variant={status === "done" ? "outline" : "default"}>
        <Link href={href}>{openSessionLabel(status)}</Link>
      </Button>
    </div>
  );
}
