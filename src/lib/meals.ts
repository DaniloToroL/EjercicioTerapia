import type { Meal } from "@/generated/prisma/enums";

export const MEALS: { key: Meal; label: string }[] = [
  { key: "BREAKFAST", label: "Desayuno" },
  { key: "LUNCH", label: "Almuerzo" },
  { key: "ONCE", label: "Once" },
  { key: "DINNER", label: "Cena" },
  { key: "SNACK", label: "Colación" },
];

/** Comida sugerida según la hora (Chile). */
export function mealForHour(h: number): Meal {
  if (h < 11) return "BREAKFAST";
  if (h < 16) return "LUNCH";
  if (h < 19) return "ONCE";
  return "DINNER";
}
