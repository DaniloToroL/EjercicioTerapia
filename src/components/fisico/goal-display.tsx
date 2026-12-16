import { WEEKDAYS_SHORT } from "@/lib/constants";
import { formatNumber } from "@/lib/metrics";
import type { GoalPlan } from "@/lib/nutrition-goals";

/** Barra de avance hacia una meta; pasada la meta queda llena. */
export function GoalBar({ value, goal }: { value: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={value}>
      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Lo que falta o lo que se pasó, en palabras neutras. */
export function goalGap(value: number, goal: number, unit: string) {
  const diff = Math.round(goal - value);
  if (diff === 0) return "En la meta";
  return diff > 0 ? `Faltan ${formatNumber(diff)} ${unit}` : `${formatNumber(-diff)} ${unit} sobre la meta`;
}

const g = (n: number | null) => (n != null ? formatNumber(n) : "–");

/** Metas de la semana en una tabla. */
export function GoalWeekTable({ plan }: { plan: GoalPlan }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-xs text-muted-foreground">
        <tr className="border-b">
          <th className="py-1.5 text-left font-medium">Día</th>
          <th className="py-1.5 text-right font-medium">kcal</th>
          <th className="py-1.5 text-right font-medium">Proteína</th>
          <th className="py-1.5 text-right font-medium">Carbos</th>
          <th className="py-1.5 text-right font-medium">Grasa</th>
        </tr>
      </thead>
      <tbody className="divide-y tabular-nums">
        {plan.days.map((d, i) => (
          <tr key={i}>
            <td className="py-1.5">{WEEKDAYS_SHORT[i]}</td>
            <td className="py-1.5 text-right">{d ? formatNumber(d.kcal) : "–"}</td>
            <td className="py-1.5 text-right">{g(d?.protein ?? null)}</td>
            <td className="py-1.5 text-right">{g(d?.carbs ?? null)}</td>
            <td className="py-1.5 text-right">{g(d?.fat ?? null)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
