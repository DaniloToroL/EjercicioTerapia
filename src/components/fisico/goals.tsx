"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { removeNutritionGoals, saveNutritionGoals } from "@/actions/nutrition-goals";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/constants";
import type { DayGoal, GoalPlan } from "@/lib/nutrition-goals";

type Row = { kcal: string; protein: string; carbs: string; fat: string };
const FIELDS = ["kcal", "protein", "carbs", "fat"] as const;
const toRow = (d: DayGoal | null): Row => ({
  kcal: d ? String(d.kcal) : "",
  protein: d?.protein != null ? String(d.protein) : "",
  carbs: d?.carbs != null ? String(d.carbs) : "",
  fat: d?.fat != null ? String(d.fat) : "",
});
const num = (s: string) => (s.replace(/\D/g, "") ? Number(s.replace(/\D/g, "")) : null);

/** Modal para definir las metas de calorías y macros por día de la semana. */
export function GoalsDialog({ athleteId, plan, today, children }: { athleteId?: string; plan: GoalPlan | null; today: string; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState(plan?.startDate ?? today);
  const [note, setNote] = useState(plan?.note ?? "");
  const [rows, setRows] = useState<Row[]>(() => (plan?.days ?? Array(7).fill(null)).map(toRow));
  const [pending, setPending] = useState(false);

  function reset(o: boolean) {
    if (o) {
      setStartDate(plan?.startDate ?? today);
      setNote(plan?.note ?? "");
      setRows((plan?.days ?? Array(7).fill(null)).map(toRow));
    }
    setOpen(o);
  }

  const set = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const days: (DayGoal | null)[] = [];
    for (const [i, r] of rows.entries()) {
      const kcal = num(r.kcal);
      const [protein, carbs, fat] = [num(r.protein), num(r.carbs), num(r.fat)];
      if (kcal == null && (protein != null || carbs != null || fat != null)) return void toast.error(`Faltan las kcal del ${WEEKDAYS[i].toLowerCase()}`);
      days.push(kcal == null ? null : { kcal, protein, carbs, fat });
    }
    setPending(true);
    const res = await saveNutritionGoals({ athleteId, startDate, days, note: note.trim() || null });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setOpen(false);
    router.refresh();
  }

  async function remove() {
    if (!plan) return;
    setPending(true);
    const res = await removeNutritionGoals({ athleteId, startDate: plan.startDate });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Metas de nutrición</DialogTitle>
          <DialogDescription>Por día de la semana. Proteína, carbohidratos y grasa en gramos; deja vacío lo que no tenga meta.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-[2.25rem_repeat(4,minmax(0,1fr))] items-center gap-1.5 text-xs">
            <span />
            <span className="text-center text-muted-foreground">kcal</span>
            <span className="text-center text-muted-foreground">Prot.</span>
            <span className="text-center text-muted-foreground">Carb.</span>
            <span className="text-center text-muted-foreground">Grasa</span>
            {rows.map((r, i) => (
              <div key={i} className="contents">
                <span className="font-medium">{WEEKDAYS_SHORT[i]}</span>
                {FIELDS.map((k) => (
                  <Input
                    key={k}
                    inputMode="numeric"
                    aria-label={`${WEEKDAYS[i]} ${k}`}
                    className="h-8 px-1.5 text-center tabular-nums"
                    value={r[k]}
                    onChange={(e) => set(i, k, e.target.value)}
                  />
                ))}
              </div>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setRows((rs) => rs.map(() => ({ ...rs[0] })))}>
            Copiar el lunes a todos los días
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="goal-start">Desde</Label>
              <Input id="goal-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="goal-note">Nota</Label>
              <Input id="goal-note" placeholder="Ej.: pauta nutricionista" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          {plan && startDate !== plan.startDate && (
            <p className="text-xs text-muted-foreground">Las metas actuales siguen valiendo para los días anteriores a esta fecha.</p>
          )}
          <DialogFooter className="gap-2">
            {plan && startDate === plan.startDate && (
              <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={remove}>
                Borrar metas
              </Button>
            )}
            <Button type="submit" disabled={pending}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
