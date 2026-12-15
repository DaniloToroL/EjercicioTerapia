import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DayEnergy, Trend } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";
import { cn } from "@/lib/utils";

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatNumber(Math.abs(n))}`;

/** Ajuste por tendencia: diferencia media entre el gasto observado y el de las fórmulas. */
export function trendOffset(trend: Trend) {
  return trend.observedTdee != null && trend.formulaTdee != null ? trend.observedTdee - trend.formulaTdee : null;
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-2", muted && "text-muted-foreground")}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/** Consumido vs gasto estimado del día. */
export function DayBalanceCard({ day, isToday, offset }: { day: DayEnergy; isToday: boolean; offset: number | null }) {
  const e = day.expenditure;
  const total = e ? e.total + (offset ?? 0) : null;
  const balance = total != null && day.intake.entries > 0 ? day.intake.kcal - total : null;
  const perKg = day.weightKg ? day.intake.protein / day.weightKg : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Balance del día</CardTitle>
        <CardDescription>
          Estimación (±10–15 %). Si estás en déficit lo confirma la tendencia del peso, abajo.
          {isToday && " El día aún no termina."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 text-center">
          <div>
            <div className="text-xl font-semibold tabular-nums">{formatNumber(day.intake.kcal)}</div>
            <div className="text-xs text-muted-foreground">consumido</div>
          </div>
          <div>
            <div className="text-xl font-semibold tabular-nums">{total != null ? formatNumber(total) : "–"}</div>
            <div className="text-xs text-muted-foreground">gasto estimado</div>
          </div>
          <div>
            <div className={cn("text-xl font-semibold tabular-nums", balance != null && (balance < 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"))}>
              {balance != null ? signed(balance) : "–"}
            </div>
            <div className="text-xs text-muted-foreground">{balance == null ? "balance" : balance < 0 ? "déficit" : "superávit"}</div>
          </div>
        </div>

        {day.intake.entries > 0 && (
          <p className="text-center text-sm text-muted-foreground">
            Proteína {formatNumber(day.intake.protein)} g{perKg ? ` (${formatNumber(perKg, 1)} g/kg)` : ""} · Carbos {formatNumber(day.intake.carbs)} g · Grasa{" "}
            {formatNumber(day.intake.fat)} g
          </p>
        )}

        {e && (
          <div className="space-y-1 border-t pt-3 text-sm">
            <Row label="Reposo (Mifflin-St Jeor)" value={`${formatNumber(e.bmr)} kcal`} />
            <Row label={`Pasos${day.steps != null ? ` (${formatNumber(day.steps)})` : " (sin registrar)"}`} value={`${formatNumber(e.steps)} kcal`} />
            {day.workouts.map((w, i) => (
              <Row key={i} label={`${w.name} · ${w.minutes} min${w.rpe != null ? ` · RPE ${formatNumber(w.rpe, 1)}` : ""}`} value={`${formatNumber(w.kcal)} kcal`} />
            ))}
            {!day.workouts.length && <Row label="Entrenamiento" value="0 kcal" muted />}
            <Row label="Digestión (10 % de lo comido)" value={`${formatNumber(e.tef)} kcal`} />
            {offset != null && <Row label="Ajuste por tu tendencia" value={`${signed(offset)} kcal`} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const VERDICT = {
  deficit: { label: "Déficit", className: "text-emerald-600 dark:text-emerald-400" },
  mantencion: { label: "Sin cambio claro", className: "" },
  superavit: { label: "Superávit", className: "text-amber-600 dark:text-amber-400" },
} as const;

/** Lo que de verdad pasó en 4 semanas: el peso manda; cruzado con lo comido da el gasto real. */
export function TrendCard({ trend }: { trend: Trend }) {
  const v = trend.verdict ? VERDICT[trend.verdict] : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tendencia · 4 semanas</CardTitle>
        <CardDescription>El veredicto sale del cambio de peso; las calorías registradas y las fórmulas tienen más error.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className={cn("text-xl font-semibold", v?.className)}>{v?.label ?? "Faltan datos"}</span>
          {trend.kgPerWeek != null && (
            <span className="text-muted-foreground tabular-nums">
              {trend.kgPerWeek > 0 ? "+" : ""}
              {formatNumber(trend.kgPerWeek, 2)} kg/sem ({trend.pctPerWeek! > 0 ? "+" : ""}
              {formatNumber(trend.pctPerWeek!, 2)} %)
            </span>
          )}
        </div>
        <div className="space-y-1">
          <Row label="Pesajes" value={String(trend.weighIns)} muted />
          <Row label="Días con comida registrada" value={trend.periodDays ? `${trend.loggedDays} de ${trend.periodDays}` : "0"} muted />
          {trend.avgIntake != null && <Row label="Consumo medio" value={`${formatNumber(trend.avgIntake)} kcal/día`} />}
          {trend.observedTdee != null && <Row label="Gasto real (por tendencia)" value={`${formatNumber(trend.observedTdee)} kcal/día`} />}
          {trend.formulaTdee != null && <Row label="Gasto por fórmulas" value={`${formatNumber(trend.formulaTdee)} kcal/día`} muted />}
        </div>
        {trend.reasons.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            {trend.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Últimos días con algún dato (para el entrenador). */
export function RecentDaysTable({ trend, days = 14 }: { trend: Trend; days?: number }) {
  const offset = trendOffset(trend);
  const rows = trend.days
    .slice(-days)
    .reverse()
    .filter((d) => d.intake.entries || d.steps != null || d.workouts.length);
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">Sin comida ni pasos registrados en las últimas 2 semanas.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-1.5 text-left font-medium">Día</th>
            <th className="py-1.5 text-right font-medium">Consumido</th>
            <th className="py-1.5 text-right font-medium">Proteína</th>
            <th className="py-1.5 text-right font-medium">Pasos</th>
            <th className="py-1.5 text-right font-medium">Gasto est.</th>
            <th className="py-1.5 text-right font-medium">Balance</th>
          </tr>
        </thead>
        <tbody className="divide-y tabular-nums">
          {rows.map((d) => {
            const total = d.expenditure ? d.expenditure.total + (offset ?? 0) : null;
            return (
              <tr key={d.date}>
                <td className="py-1.5">{d.date.slice(5).split("-").reverse().join("/")}</td>
                <td className="py-1.5 text-right">{d.intake.entries ? formatNumber(d.intake.kcal) : "–"}</td>
                <td className="py-1.5 text-right">{d.intake.entries ? `${formatNumber(d.intake.protein)} g` : "–"}</td>
                <td className="py-1.5 text-right">{d.steps != null ? formatNumber(d.steps) : "–"}</td>
                <td className="py-1.5 text-right">{total != null ? formatNumber(total) : "–"}</td>
                <td className="py-1.5 text-right">{total != null && d.intake.entries ? signed(d.intake.kcal - total) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
