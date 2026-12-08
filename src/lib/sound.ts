"use client";

import { useSyncExternalStore } from "react";

// Sonidos de la sesión (fin de bloque, de descanso y del cronómetro), generados con Web Audio: sin archivos.
// En iPhone el audio solo se habilita después de un toque, por eso unlockSound se llama en cada toque.

const KEY = "entrenamiento:sonido";
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

export function soundEnabled() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // sin almacenamiento: vale solo mientras la pantalla esté abierta
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Preferencia de sonido; en el servidor se asume activado. */
export function useSoundEnabled() {
  return useSyncExternalStore(subscribe, soundEnabled, () => true);
}

/** Crea o reactiva el audio dentro de un toque del usuario (requisito de iOS y Chrome). */
export function unlockSound() {
  if (typeof AudioContext === "undefined") return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

const PATTERNS = {
  // Dos pitidos: se llegó al tiempo del ejercicio.
  timer: [
    [880, 0],
    [880, 0.2],
  ],
  // Tres pitidos: terminó el descanso.
  rest: [
    [660, 0],
    [660, 0.25],
    [990, 0.5],
  ],
  // Acorde ascendente: bloque terminado.
  block: [
    [523, 0],
    [659, 0.12],
    [784, 0.24],
    [1047, 0.36],
  ],
} satisfies Record<string, [number, number][]>;

export type SoundKind = keyof typeof PATTERNS;

export function playSound(kind: SoundKind) {
  if (!soundEnabled() || !ctx) return;
  if (ctx.state === "suspended") void ctx.resume();
  const now = ctx.currentTime;
  for (const [freq, delay] of PATTERNS[kind]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, now + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + 0.2);
  }
}
