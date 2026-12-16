import { ChevronRight, Utensils } from "lucide-react";
import Link from "next/link";
import { GoalBar } from "@/components/fisico/goal-display";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DayEnergy } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";
import type { DayGoal } from "@/lib/nutrition-goals";

const of = (v: number, goal: number | null | undefined) => (goal != null ? `${formatNumber(v)}/${formatNumber(goal)}` : formatNumber(v));

/** Macros del día en una línea, con la meta si hay. */
export function MacroLine({ intake, goal }: { intake: DayEnergy["intake"]; goal?: DayGoal | null }) {
  return (
    <span className="tabular-nums">
      P {of(intake.protein, goal?.protein)} g · C {of(intake.carbs, goal?.carbs)} g · G {of(intake.fat, goal?.fat)} g
    </span>
  );
}

/** Resumen de la comida del día; al tocarlo abre la vista de comida. */
export function FoodSummaryCard({ date, today, intake, goal }: { date: string; today: string; intake: DayEnergy["intake"]; goal: DayGoal | null }) {
  const href = date === today ? "/atleta/fisico/comida" : `/atleta/fisico/comida?fecha=${date}`;
  return (
    <Link href={href} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      <Card className="transition-colors hover:bg-muted/40">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Utensils className="size-4" /> Comida
          </CardTitle>
          <ChevronRight className="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          {intake.entries > 0 || goal ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-2xl font-semibold tabular-nums">
                  {formatNumber(intake.kcal)}
                  <span className="text-sm font-normal text-muted-foreground">{goal ? ` / ${formatNumber(goal.kcal)}` : ""} kcal</span>
                </span>
                <span className="text-sm text-muted-foreground">
                  <MacroLine intake={intake} goal={goal} />
                </span>
              </div>
              {goal && <GoalBar value={intake.kcal} goal={goal.kcal} />}
              {intake.entries === 0 && <p className="text-sm text-muted-foreground">Sin registros. Toca para agregar.</p>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Sin registros. Toca para agregar.</p>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
