import { ChevronRight, Utensils } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DayEnergy } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";

/** Macros del día en una línea. */
export function MacroLine({ intake }: { intake: DayEnergy["intake"] }) {
  return (
    <span className="tabular-nums">
      P {formatNumber(intake.protein)} g · C {formatNumber(intake.carbs)} g · G {formatNumber(intake.fat)} g
    </span>
  );
}

/** Resumen de la comida del día; al tocarlo abre la vista de comida. */
export function FoodSummaryCard({ date, today, intake }: { date: string; today: string; intake: DayEnergy["intake"] }) {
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
          {intake.entries > 0 ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tabular-nums">
                {formatNumber(intake.kcal)} <span className="text-sm font-normal text-muted-foreground">kcal</span>
              </span>
              <span className="text-sm text-muted-foreground">
                <MacroLine intake={intake} />
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Sin registros. Toca para agregar.</p>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
