// Deportes fuera del programa. MET del Compendio de Actividades Físicas para Adultos 2024
// (Herrmann et al.); el código del Compendio queda anotado para revisarlo.
// stepsPerMin: estimación de pasos por minuto jugado para descontar los del reloj (editable al registrar).

export type ActivityLevel = { label: string; met: number; code: string };
export type ActivityKind = { label: string; levels: Record<string, ActivityLevel>; defaultMinutes: number; stepsPerMin: number };

export const ACTIVITIES: Record<string, ActivityKind> = {
  futbol: {
    label: "Fútbol",
    levels: {
      recreativo: { label: "Pichanga", met: 7, code: "15610" },
      competitivo: { label: "Partido competitivo", met: 9.5, code: "15605" },
    },
    defaultMinutes: 90,
    // Podómetro en partidos: ~80 pasos/min delanteros y defensas, ~99 volantes, ~11 arqueros.
    stepsPerMin: 80,
  },
};

export function activityInfo(kind: string, level: string) {
  const k = ACTIVITIES[kind];
  const l = k?.levels[level];
  return k && l ? { kind: k, level: l } : null;
}

export function activityLabel(kind: string, level: string) {
  const info = activityInfo(kind, level);
  return info ? `${info.kind.label} · ${info.level.label}` : kind;
}

export function estimateWatchSteps(kind: string, minutes: number) {
  return Math.round((ACTIVITIES[kind]?.stepsPerMin ?? 0) * minutes);
}
