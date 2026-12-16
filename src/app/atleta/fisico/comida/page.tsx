import { ArrowLeft, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DateSwitcher, pickDate } from "@/components/fisico/date-switcher";
import { FoodDiary } from "@/components/fisico/food-diary";
import { GoalBar, goalGap } from "@/components/fisico/goal-display";
import { GoalsDialog } from "@/components/fisico/goals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { formatDateShort, todayISO } from "@/lib/dates";
import { getDay, getFoodEntries } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";
import { getGoalPlans, planAt } from "@/lib/nutrition-goals";

export const metadata: Metadata = { title: "Comida" };

function Stat({ value, goal, unit, label, sub }: { value: number; goal?: number | null; unit: string; label: string; sub?: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-lg font-semibold tabular-nums">
        {formatNumber(value)}
        <span className="ml-0.5 text-xs font-normal text-muted-foreground">{unit}</span>
      </div>
      {goal != null && <GoalBar value={value} goal={goal} />}
      <div className="text-xs text-muted-foreground">{label}</div>
      {goal != null && (
        <div className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          de {formatNumber(goal)}
          {unit}
        </div>
      )}
      {sub && <div className="text-xs text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

/** Comida del día: totales arriba y el registro por comida. */
export default async function AthleteFood({ searchParams }: PageProps<"/atleta/fisico/comida">) {
  const user = await requireUser();
  const today = todayISO();
  const date = pickDate((await searchParams).fecha, today);
  const [day, entries, plans] = await Promise.all([getDay(user.id, date), getFoodEntries(user.id, date), getGoalPlans(user.id)]);
  const { intake, goal } = day;
  const plan = planAt(plans, date);
  const perKg = day.weightKg && intake.entries ? intake.protein / day.weightKg : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" aria-label="Volver a Físico">
            <Link href={date === today ? "/atleta/fisico" : `/atleta/fisico?fecha=${date}`}>
              <ArrowLeft />
            </Link>
          </Button>
          <h1 className="text-xl font-semibold">Comida</h1>
        </div>
        <DateSwitcher basePath="/atleta/fisico/comida" date={date} today={today} />
      </div>

      <Card>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            <Stat value={intake.kcal} goal={goal?.kcal} unit="" label="kcal" />
            <Stat value={intake.protein} goal={goal?.protein} unit=" g" label="proteína" sub={perKg ? `${formatNumber(perKg, 1)} g/kg` : undefined} />
            <Stat value={intake.carbs} goal={goal?.carbs} unit=" g" label="carbos" />
            <Stat value={intake.fat} goal={goal?.fat} unit=" g" label="grasa" />
          </div>
          <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              {goal ? goalGap(intake.kcal, goal.kcal, "kcal") : plan ? "Sin meta este día" : "Sin metas"}
              {plan && ` · desde ${formatDateShort(plan.startDate)}${plan.note ? `, ${plan.note}` : ""}`}
            </span>
            <GoalsDialog plan={plan} today={today}>
              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs">
                <Target className="size-3.5" /> {plan ? "Metas" : "Definir metas"}
              </Button>
            </GoalsDialog>
          </div>
        </CardContent>
      </Card>

      <FoodDiary date={date} entries={entries} />
    </div>
  );
}
