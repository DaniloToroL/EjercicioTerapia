"use client";

import "./loader.css";
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const ARTS = ["discos", "crono", "pulso"] as const;
type ArtId = (typeof ARTS)[number];

/** Frases clásicas de gimnasio que van saliendo mientras carga (19: así no quedan pegadas al mismo dibujo). */
const PHRASES = [
  "No pain, no gain.",
  "Light weight, baby!",
  "Yeah buddy!",
  "Una más. Siempre queda una más.",
  "Nunca te saltes el día de pierna.",
  "Entrena duro o vete a casa.",
  "El hierro nunca miente.",
  "Sin excusas.",
  "La disciplina le gana a la motivación.",
  "Lo que no te mata te hace más fuerte.",
  "Primero la técnica, después el peso.",
  "Come, entrena, duerme, repite.",
  "El descanso también es entrenamiento.",
  "No cuentes las reps: haz que cuenten.",
  "Hoy no se falla.",
  "La constancia le gana al talento.",
  "Lunes: día internacional de pecho.",
  "Tu único rival eres tú.",
  "Mente fuerte, cuerpo fuerte.",
];

/** Cada cuánto cambian el dibujo y la frase. */
const TICK_MS = 2600;

/** Lo mínimo que se ve la pantalla de carga, para alcanzar a leer la frase. */
const MIN_MS = 1000;

/*
 * Estado compartido de la pantalla de carga. Si la página llega antes de MIN_MS, LoaderGate deja la
 * pantalla un rato más encima del contenido (ya cargado), con el mismo dibujo y frase.
 */
type LoaderState = { tick: number; since: number; holding: boolean };
const IDLE: LoaderState = { tick: 0, since: 0, holding: false };
let state = IDLE;
let shown = 0;
let ticker: ReturnType<typeof setInterval> | undefined;
let release: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function update(next: Partial<LoaderState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
function useLoaderState() {
  return useSyncExternalStore(subscribe, () => state, () => IDLE);
}

function loaderShown() {
  if (shown++ > 0) return;
  clearTimeout(release);
  // Si venía de una espera mínima, sigue con el mismo dibujo y frase; si no, parte en uno al azar.
  if (state.holding) update({ holding: false });
  else update({ tick: Math.floor(Math.random() * ARTS.length * PHRASES.length), since: performance.now() });
  ticker ??= setInterval(() => update({ tick: state.tick + 1 }), TICK_MS);
}
function loaderHidden() {
  if (--shown > 0) return;
  const left = state.since + MIN_MS - performance.now();
  if (left > 0) {
    update({ holding: true });
    release = setTimeout(stopLoader, left);
  } else stopLoader();
}
function stopLoader() {
  clearInterval(ticker);
  ticker = undefined;
  update({ holding: false });
}

/** Cada dibujo animado. */
function LoaderArt({ id, className }: { id: ArtId; className?: string }) {
  const svg = { viewBox: "0 0 120 80", "aria-hidden": true, className: cn("ld", `ld-${id}`, className) } as const;
  switch (id) {
    case "discos":
      return (
        <svg {...svg}>
          <rect x="4" y="38" width="112" height="4" rx="2" fill="currentColor" />
          <rect x="40" y="33" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="76" y="33" width="4" height="14" rx="1" fill="currentColor" />
          <rect className="plate l" x="31" y="22" width="8" height="36" rx="2" fill="var(--ld-accent)" />
          <rect className="plate p2 l" x="23" y="26" width="7" height="28" rx="2" fill="currentColor" />
          <rect className="plate p3 l" x="16" y="30" width="6" height="20" rx="1.5" fill="currentColor" opacity="0.7" />
          <rect className="plate r" x="81" y="22" width="8" height="36" rx="2" fill="var(--ld-accent)" />
          <rect className="plate p2 r" x="90" y="26" width="7" height="28" rx="2" fill="currentColor" />
          <rect className="plate p3 r" x="98" y="30" width="6" height="20" rx="1.5" fill="currentColor" opacity="0.7" />
        </svg>
      );
    case "pulso": {
      const d = "M4 44 H32 L38 38 L44 44 H52 L59 12 L67 70 L74 44 H82 L88 36 L94 44 H116";
      const line = { d, pathLength: 100, fill: "none", strokeWidth: 4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
      return (
        <svg {...svg}>
          <path className="base" stroke="currentColor" {...line} />
          <path className="beat" {...line} />
        </svg>
      );
    }
    case "crono":
      return (
        <svg {...svg}>
          <rect x="54" y="7" width="12" height="5" rx="2" fill="currentColor" />
          <rect x="58" y="11" width="4" height="6" fill="currentColor" />
          <rect x="80" y="14" width="7" height="4" rx="1.5" transform="rotate(45 83.5 16)" fill="currentColor" />
          <circle cx="60" cy="44" r="27" fill="none" stroke="currentColor" strokeWidth="5" opacity="0.15" />
          <circle className="arc" cx="60" cy="44" r="27" pathLength={100} fill="none" strokeWidth="5" transform="rotate(-90 60 44)" />
          <line className="hand" x1="60" y1="44" x2="60" y2="24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <circle cx="60" cy="44" r="3.5" fill="currentColor" />
        </svg>
      );
  }
}

/** El dibujo y la frase. Sin `enter`, la primera vez aparece sin transición (sigue a una pantalla que ya estaba). */
function LoaderView({ tick, since, enter = true }: { tick: number; since: number; enter?: boolean }) {
  const [firstTick] = useState(tick);
  const animate = enter || tick !== firstTick;
  const art = ARTS[tick % ARTS.length];
  const phrase = PHRASES[tick % PHRASES.length];
  // La animación sigue donde iba desde `since`, en vez de partir de cero cada vez que se monta.
  const sync = useCallback(
    (el: HTMLDivElement | null) => {
      el?.style.setProperty("--ld-t", `${Math.min(0, since - performance.now())}ms`);
    },
    [since],
  );

  return (
    <div role="status" className="flex min-h-[55svh] flex-col items-center justify-center gap-4 px-6">
      <span className="sr-only">Cargando</span>
      <div key={art} ref={sync} aria-hidden="true" className={cn(animate && "animate-in duration-300 fade-in-0 zoom-in-95")}>
        <LoaderArt id={art} />
      </div>
      <p
        key={phrase}
        aria-hidden="true"
        className={cn(
          "min-h-10 max-w-64 text-center text-sm font-medium text-muted-foreground",
          animate && "animate-in duration-500 fade-in-0 slide-in-from-bottom-1",
        )}
      >
        {phrase}
      </p>
    </div>
  );
}

/** Pantalla de carga (loading.tsx): alterna discos, cronómetro y pulso con una frase de gimnasio que va cambiando. */
export function AppLoader() {
  const { tick, since } = useLoaderState();
  // Antes de pintar, así el dibujo al azar no salta.
  useLayoutEffect(() => {
    loaderShown();
    return loaderHidden;
  }, []);
  return <LoaderView tick={tick} since={since} />;
}

/** Envuelve el contenido del layout: si la página cargó muy rápido, mantiene la pantalla de carga hasta MIN_MS. */
export function LoaderGate({ children }: { children: React.ReactNode }) {
  const { tick, since, holding } = useLoaderState();
  return (
    <div className="relative">
      <div className={cn(holding && "invisible")}>{children}</div>
      {holding && (
        <div className="absolute inset-x-0 top-0">
          <LoaderView tick={tick} since={since} enter={false} />
        </div>
      )}
    </div>
  );
}
