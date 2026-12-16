import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DateSwitcher, pickDate } from "@/components/fisico/date-switcher";
import { FoodDiary } from "@/components/fisico/food-diary";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { getDay, getFoodEntries } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";

export const metadata: Metadata = { title: "Comida" };

function Stat({ value, unit, label, sub }: { value: string; unit: string; label: string; sub?: string }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums">
        {value}
        <span className="ml-0.5 text-xs font-normal text-muted-foreground">{unit}</span>
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {sub && <div className="text-xs text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

/** Comida del día: totales arriba y el registro por comida. */
export default async function AthleteFood({ searchParams }: PageProps<"/atleta/fisico/comida">) {
  const user = await requireUser();
  const today = todayISO();
  const date = pickDate((await searchParams).fecha, today);
  const [day, entries] = await Promise.all([getDay(user.id, date), getFoodEntries(user.id, date)]);
  const { intake } = day;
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
        <CardContent className="grid grid-cols-4 text-center">
          <Stat value={formatNumber(intake.kcal)} unit="" label="kcal" />
          <Stat value={formatNumber(intake.protein)} unit="g" label="proteína" sub={perKg ? `${formatNumber(perKg, 1)} g/kg` : undefined} />
          <Stat value={formatNumber(intake.carbs)} unit="g" label="carbos" />
          <Stat value={formatNumber(intake.fat)} unit="g" label="grasa" />
        </CardContent>
      </Card>

      <FoodDiary date={date} entries={entries} />
    </div>
  );
}
