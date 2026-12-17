// Estimación del gasto energético. Son estimaciones con error conocido: el número diario es
// una referencia y el veredicto de déficit sale de la tendencia del peso (ver weightTrend).

export type Sex = "MALE" | "FEMALE";

/** Mifflin-St Jeor (1990): kcal/día en reposo. */
export function bmrMifflin(kg: number, cm: number, age: number, sex: Sex) {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === "MALE" ? 5 : -161);
}

export function ageAt(birthISO: string, dateISO: string) {
  const [by, bm, bd] = birthISO.split("-").map(Number);
  const [y, m, d] = dateISO.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/**
 * Caminar: costo neto ≈ 0,5 kcal por kg y km (ecuación de marcha del ACSM, 0,1 mL O₂/kg/m),
 * con un paso de ≈ 0,415 × estatura.
 */
export function stepsKcal(steps: number, kg: number, cm: number) {
  const km = (steps * 0.415 * cm) / 100 / 1000;
  return 0.5 * kg * km;
}

/**
 * Entrenamiento de fuerza (Compendio de Actividades Físicas 2024): 3,5 MET moderado,
 * 6 MET vigoroso (RPE de la sesión ≥ 7). Se cuenta lo que suma sobre el reposo: (MET − 1).
 */
export function trainingMet(sessionRpe: number | null) {
  return sessionRpe != null && sessionRpe >= 7 ? 6 : 3.5;
}
export function trainingKcal(minutes: number, kg: number, sessionRpe: number | null) {
  return metKcal(trainingMet(sessionRpe), minutes, kg);
}

/** kcal sobre el reposo de una actividad: (MET − 1) × kg × horas (1 MET ≈ 1 kcal/kg/h). */
export function metKcal(met: number, minutes: number, kg: number) {
  return (met - 1) * kg * (minutes / 60);
}

/** Efecto térmico de los alimentos: ≈ 10 % de lo ingerido. */
export const TEF = 0.1;

/** kcal por kg de cambio de peso (regla clásica; los primeros días incluyen agua y glucógeno). */
export const KCAL_PER_KG = 7700;

export type TrendPoint = { day: number; kg: number };

/**
 * Pendiente del peso por mínimos cuadrados (kg/día) y su error estándar.
 * Requiere al menos 3 pesajes distintos en el tiempo.
 */
export function weightSlope(points: TrendPoint[]) {
  const n = points.length;
  if (n < 3) return null;
  const mx = points.reduce((s, p) => s + p.day, 0) / n;
  const my = points.reduce((s, p) => s + p.kg, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.day - mx) ** 2;
    sxy += (p.day - mx) * (p.kg - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const sse = points.reduce((s, p) => s + (p.kg - (my + slope * (p.day - mx))) ** 2, 0);
  const se = Math.sqrt(sse / (n - 2) / sxx);
  return { slope, se };
}
