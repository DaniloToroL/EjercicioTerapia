"use client";

import { Plus, Trash2, Trophy, Watch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { addActivity, removeActivity } from "@/actions/fisico";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ACTIVITIES, activityInfo, estimateWatchSteps } from "@/lib/activities";
import { metKcal } from "@/lib/energy";
import type { DayActivity } from "@/lib/fisico";
import { formatNumber } from "@/lib/metrics";

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <Button key={o.key} type="button" size="sm" role="radio" aria-checked={value === o.key} variant={value === o.key ? "default" : "outline"} onClick={() => onChange(o.key)}>
          {o.label}
        </Button>
      ))}
    </div>
  );
}

/**
 * Registrar un deporte. Al guardar pregunta si se jugó con reloj: si contó pasos, esos pasos ya
 * están en el MET del deporte y se descuentan de los del día.
 */
function ActivityDialog({ open, onOpenChange, date, weightKg }: { open: boolean; onOpenChange: (o: boolean) => void; date: string; weightKg: number | null }) {
  const router = useRouter();
  const kinds = Object.keys(ACTIVITIES);
  const [kind, setKind] = useState(kinds[0]);
  const [level, setLevel] = useState(Object.keys(ACTIVITIES[kinds[0]].levels)[0]);
  const [minutes, setMinutes] = useState(String(ACTIVITIES[kinds[0]].defaultMinutes));
  const [step, setStep] = useState<"form" | "watch" | "steps">("form");
  const [watchSteps, setWatchSteps] = useState("");
  const [pending, setPending] = useState(false);

  const info = ACTIVITIES[kind];
  const mins = Number(minutes.replace(/\D/g, "")) || 0;
  const validMinutes = mins >= 5 && mins <= 300;
  const kcal = weightKg && validMinutes ? Math.round(metKcal(info.levels[level].met, mins, weightKg)) : null;

  function pickKind(k: string) {
    setKind(k);
    setLevel(Object.keys(ACTIVITIES[k].levels)[0]);
    setMinutes(String(ACTIVITIES[k].defaultMinutes));
  }

  async function save(withWatch: boolean) {
    const steps = withWatch ? Number(watchSteps.replace(/\D/g, "")) : null;
    setPending(true);
    const res = await addActivity({ date, kind, level, minutes: mins, withWatch, watchSteps: steps });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {step === "form" && (
          <>
            <DialogHeader>
              <DialogTitle>Agregar deporte</DialogTitle>
              <DialogDescription>Lo que haces fuera de tu programa.</DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (validMinutes) setStep("watch");
              }}
            >
              {kinds.length > 1 && <Choice label="Deporte" value={kind} onChange={pickKind} options={kinds.map((k) => ({ key: k, label: ACTIVITIES[k].label }))} />}
              <div className="space-y-2">
                <Label>{info.label}</Label>
                <Choice label="Intensidad" value={level} onChange={setLevel} options={Object.entries(info.levels).map(([k, l]) => ({ key: k, label: l.label }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="activity-minutes">Minutos jugados</Label>
                <Input id="activity-minutes" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                {kcal != null && <p className="text-xs text-muted-foreground">≈ {formatNumber(kcal)} kcal sobre el reposo</p>}
              </div>
              <DialogFooter>
                <Button type="submit" disabled={!validMinutes}>
                  Guardar
                </Button>
              </DialogFooter>
            </form>
          </>
        )}

        {step === "watch" && (
          <>
            <DialogHeader>
              <DialogTitle>¿Jugaste con el reloj puesto?</DialogTitle>
              <DialogDescription>Si contó pasos durante el partido, se descuentan de tus pasos del día para no sumarlos dos veces.</DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={() => save(false)}>
                No, sin reloj
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() => {
                  setWatchSteps(String(estimateWatchSteps(kind, mins)));
                  setStep("steps");
                }}
              >
                <Watch /> Sí, con reloj
              </Button>
            </DialogFooter>
          </>
        )}

        {step === "steps" && (
          <>
            <DialogHeader>
              <DialogTitle>Pasos durante el partido</DialogTitle>
              <DialogDescription>
                Estimado: {formatNumber(info.stepsPerMin)} por minuto. Si tu reloj registró el partido como entrenamiento, pon los pasos que marcó.
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save(true);
              }}
            >
              <Input inputMode="numeric" aria-label="Pasos durante el partido" autoFocus value={watchSteps} onChange={(e) => setWatchSteps(e.target.value)} />
              <DialogFooter className="gap-2">
                <Button type="button" variant="ghost" disabled={pending} onClick={() => setStep("watch")}>
                  Volver
                </Button>
                <Button type="submit" disabled={pending || !watchSteps.replace(/\D/g, "")}>
                  Guardar
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Deportes del día fuera del programa (p. ej., fútbol). */
export function ActivitiesCard({ date, activities, weightKg }: { date: string; activities: DayActivity[]; weightKg: number | null }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  async function remove(a: DayActivity) {
    if (!confirm(`¿Borrar ${a.label} (${a.minutes} min)?`)) return;
    const res = await removeActivity(a.id);
    if (!res.ok) return void toast.error(res.error);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Trophy className="size-4" /> Deporte
        </CardTitle>
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <Plus /> Agregar
        </Button>
      </CardHeader>
      <CardContent>
        {activities.length ? (
          <ul className="divide-y text-sm">
            {activities.map((a) => {
              const info = activityInfo(a.kind, a.level);
              return (
              <li key={a.id} className="flex items-center gap-2 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div>
                    {info?.kind.label ?? a.label} · {a.minutes} min
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {info ? `${info.level.label} · ` : ""}
                    {a.watchSteps != null ? `con reloj, −${formatNumber(a.watchSteps)} pasos` : "sin reloj"}
                  </div>
                </div>
                <span className="tabular-nums">{weightKg ? `${formatNumber(a.kcal)} kcal` : ""}</span>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Borrar ${a.label}`} onClick={() => remove(a)}>
                  <Trash2 className="size-4" />
                </Button>
              </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Sin deporte este día.</p>
        )}
      </CardContent>
      {adding && <ActivityDialog open={adding} onOpenChange={setAdding} date={date} weightKg={weightKg} />}
    </Card>
  );
}
