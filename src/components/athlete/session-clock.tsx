"use client";

import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** "4:05" o, desde una hora, "1:04:05". */
export function formatElapsed(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * Reloj de la sesión en la cabecera. Muestra el tiempo total desde la primera serie; al tocarlo cambia al
 * tiempo del bloque en curso, y al tocarlo otra vez vuelve al total.
 */
export function SessionClock({
  sessionStart,
  blockStart,
  blockTitle,
  finishedMin,
}: {
  sessionStart: number | null;
  blockStart: number | null;
  blockTitle: string | null;
  finishedMin: number | null;
}) {
  const [mode, setMode] = useState<"total" | "block">("total");
  const [now, setNow] = useState(() => Date.now());
  const finished = finishedMin != null;

  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [finished]);

  if (finished) {
    return (
      <span className="flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs font-semibold tabular-nums">
        <Clock className="size-3.5 text-muted-foreground" />
        {finishedMin} min
      </span>
    );
  }

  const start = mode === "total" ? sessionStart : blockStart;
  const running = start != null;
  const label = mode === "total" ? "Total" : "Bloque";
  return (
    <button
      type="button"
      onClick={() => setMode((m) => (m === "total" ? "block" : "total"))}
      aria-label={
        mode === "total"
          ? "Tiempo total de la sesión. Toca para ver el del bloque."
          : `Tiempo del bloque${blockTitle ? ` ${blockTitle}` : ""}. Toca para ver el total.`
      }
      className="flex h-7 shrink-0 touch-manipulation items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs transition-colors active:bg-muted/60"
    >
      <Clock className={cn("size-3.5", running ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")} />
      <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      {/* La hora del servidor y la del teléfono difieren en segundos: el primer render del cliente manda. */}
      <span className="font-semibold tabular-nums" suppressHydrationWarning>
        {formatElapsed(running ? now - start : 0)}
      </span>
    </button>
  );
}
