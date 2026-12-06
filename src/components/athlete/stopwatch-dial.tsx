"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatElapsed } from "@/components/athlete/session-clock";
import { cn } from "@/lib/utils";

const SIZE = 220;
const C = SIZE / 2;
const R = 96;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** Punto en la esfera: 0 s arriba, en sentido horario; una vuelta son 60 s. */
function point(sec: number, radius: number) {
  const a = ((sec / 60) * 360 - 90) * (Math.PI / 180);
  return { x: C + radius * Math.cos(a), y: C + radius * Math.sin(a) };
}

/** Pitido corto con Web Audio (en iOS solo suena si el contexto se creó con un toque). */
function beep(ctx: AudioContext | null) {
  if (!ctx) return;
  for (const delay of [0, 0.2]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.2, ctx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + delay);
    osc.stop(ctx.currentTime + delay + 0.16);
  }
}

/**
 * Cronómetro analógico para ejercicios por tiempo: la aguja da una vuelta cada 60 s, el objetivo se marca
 * en la esfera y el tiempo se lee en digital al centro. Al llegar al objetivo vibra y pita.
 */
export function StopwatchDial({
  target,
  setNumber,
  disabled,
  onSave,
}: {
  target: number | null;
  setNumber: number;
  disabled: boolean;
  onSave: (seconds: number) => void;
}) {
  const [startAt, setStartAt] = useState<number | null>(null);
  const [accumulated, setAccumulated] = useState(0);
  const [now, setNow] = useState(0);
  const reached = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const running = startAt != null;
  const elapsed = accumulated + (running ? Math.max(0, now - startAt) : 0);
  const sec = elapsed / 1000;
  const done = target != null && sec >= target;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      setNow(Date.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  useEffect(() => {
    if (running && done && !reached.current) {
      reached.current = true;
      navigator.vibrate?.([300, 100, 300]);
      beep(audio.current);
    }
  }, [running, done]);

  useEffect(() => () => void audio.current?.close(), []);

  function toggle() {
    if (running) {
      setAccumulated((a) => a + Date.now() - startAt);
      setStartAt(null);
      return;
    }
    if (!audio.current && typeof AudioContext !== "undefined") audio.current = new AudioContext();
    void audio.current?.resume();
    setNow(Date.now());
    setStartAt(Date.now());
  }

  function reset() {
    setStartAt(null);
    setAccumulated(0);
    reached.current = false;
  }

  function save() {
    onSave(Math.round(sec));
    reset();
  }

  const lap = sec % 60;
  const targetLap = target != null && target < 60 ? target : null;
  const tip = point(lap, R - 10);
  const tail = point(lap, R - 40);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          <circle cx={C} cy={C} r={R + 8} className="fill-muted/40" />
          {targetLap != null && (
            <circle
              cx={C}
              cy={C}
              r={R}
              fill="none"
              strokeWidth={6}
              className="stroke-emerald-500/25"
              strokeDasharray={`${(targetLap / 60) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              transform={`rotate(-90 ${C} ${C})`}
            />
          )}
          {elapsed > 0 && (
            <circle
              cx={C}
              cy={C}
              r={R}
              fill="none"
              strokeWidth={6}
              strokeLinecap="round"
              className={done ? "stroke-emerald-500" : "stroke-amber-500"}
              strokeDasharray={`${(lap / 60) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              transform={`rotate(-90 ${C} ${C})`}
            />
          )}
          {Array.from({ length: 60 }, (_, i) => {
            const major = i % 5 === 0;
            const a = point(i, R - 14);
            const b = point(i, R - (major ? 24 : 19));
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                strokeWidth={major ? 2 : 1}
                className={major ? "stroke-muted-foreground" : "stroke-muted-foreground/40"}
              />
            );
          })}
          {[0, 15, 30, 45].map((n) => {
            const p = point(n, R - 36);
            return (
              <text key={n} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground text-[10px]">
                {n}
              </text>
            );
          })}
          <line x1={tail.x} y1={tail.y} x2={tip.x} y2={tip.y} strokeWidth={3} strokeLinecap="round" className="stroke-foreground" />
          <circle cx={tip.x} cy={tip.y} r={4} className="fill-foreground" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cn("text-4xl font-semibold tabular-nums", done && "text-emerald-600 dark:text-emerald-400")}>{formatElapsed(elapsed)}</span>
          {target != null && <span className="text-xs text-muted-foreground">objetivo {formatElapsed(target * 1000)}</span>}
        </div>
      </div>

      <div className="flex w-full items-center justify-center gap-2">
        <Button variant="outline" size="icon-lg" className="size-11" onClick={reset} disabled={disabled || running || elapsed === 0} aria-label="Reiniciar cronómetro">
          <RotateCcw />
        </Button>
        <Button size="lg" className="h-11 min-w-32" onClick={toggle} disabled={disabled}>
          {running ? <Pause /> : <Play />}
          {running ? "Detener" : elapsed > 0 ? "Seguir" : "Iniciar"}
        </Button>
        {!running && elapsed > 0 && (
          <Button size="lg" className="h-11 bg-emerald-600 text-white hover:bg-emerald-700" onClick={save} disabled={disabled}>
            Guardar serie {setNumber}
          </Button>
        )}
      </div>
    </div>
  );
}
