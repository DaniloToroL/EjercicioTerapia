"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FoodPanel } from "@/components/fisico/food-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { Meal } from "@/generated/prisma/enums";
import type { FoodEntry } from "@/lib/fisico";
import { MEALS, mealForHour } from "@/lib/meals";
import { formatNumber } from "@/lib/metrics";

/** Comidas del día: cada una con sus alimentos y el botón para agregar. */
export function FoodDiary({ date, entries }: { date: string; entries: FoodEntry[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ meal: Meal; entry?: FoodEntry } | null>(null);
  const close = () => setOpen(null);
  const done = () => {
    setOpen(null);
    router.refresh();
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Registro</CardTitle>
        <Button size="sm" onClick={() => setOpen({ meal: mealForHour(new Date().getHours()) })}>
          <Plus /> Agregar
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {MEALS.map((m) => {
          const list = entries.filter((e) => e.meal === m.key);
          const kcal = list.reduce((s, e) => s + e.kcal, 0);
          return (
            <section key={m.key}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">
                  {m.label}
                  {list.length > 0 && <span className="ml-2 font-normal text-muted-foreground tabular-nums">{formatNumber(kcal)} kcal</span>}
                </h3>
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Agregar a ${m.label}`} onClick={() => setOpen({ meal: m.key })}>
                  <Plus className="size-4" />
                </Button>
              </div>
              {list.length > 0 && (
                <ul className="divide-y text-sm">
                  {list.map((e) => (
                    <li key={e.id}>
                      <button type="button" className="flex w-full items-baseline gap-2 py-1.5 text-left" onClick={() => setOpen({ meal: e.meal, entry: e })}>
                        <span className="min-w-0 flex-1 truncate">
                          {e.name}
                          {e.brand && <span className="text-muted-foreground"> · {e.brand}</span>}
                        </span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">{formatNumber(e.grams, 1)} g</span>
                        <span className="w-16 shrink-0 text-right tabular-nums">{formatNumber(e.kcal)} kcal</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </CardContent>
      <Sheet open={!!open} onOpenChange={(o) => !o && close()}>
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined} className="gap-0 p-0 data-[side=bottom]:h-svh data-[side=bottom]:max-h-svh">
          <SheetTitle className="sr-only">Alimento</SheetTitle>
          {open && <FoodPanel key={open.entry?.id ?? open.meal} date={date} meal={open.meal} entry={open.entry} onClose={close} onDone={done} />}
        </SheetContent>
      </Sheet>
    </Card>
  );
}
