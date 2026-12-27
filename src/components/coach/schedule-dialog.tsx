"use client";

import { Clock, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setTrainingSlots } from "@/actions/athletes";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WEEKDAYS } from "@/lib/constants";
import { formatSlots, type TrainingSlot } from "@/lib/training-slots";
import { cn } from "@/lib/utils";

/**
 * Horario fijo del atleta: una hora por día. Se usa en la agenda del entrenador.
 * `programDays`: días en que su programa tiene sesiones, para sugerir cuáles completar.
 */
export function ScheduleDialog({ athleteId, name, slots, programDays }: { athleteId: string; name: string; slots: TrainingSlot[]; programDays: number[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [times, setTimes] = useState<string[]>(() => WEEKDAYS.map((_, d) => slots.find((s) => s.weekday === d)?.time ?? ""));

  async function save() {
    const next = times.flatMap((time, weekday) => (time ? [{ weekday, time }] : []));
    setPending(true);
    const res = await setTrainingSlots(athleteId, next);
    setPending(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(next.length ? "Horario guardado" : "Horario borrado");
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setTimes(WEEKDAYS.map((_, d) => slots.find((s) => s.weekday === d)?.time ?? ""));
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Clock /> {slots.length ? formatSlots(slots) : "Definir horario"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Horario de {name.split(" ")[0]}</DialogTitle>
          <DialogDescription>
            A qué hora entrena cada día. Sus sesiones aparecen a esa hora en la Agenda.
            {programDays.length > 0 && " Los días marcados tienen sesión en su programa."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {WEEKDAYS.map((day, d) => (
            <div key={day} className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2">
              <span className={cn("text-sm", programDays.includes(d) ? "font-semibold" : "text-muted-foreground")}>
                {day}
                {programDays.includes(d) && <span className="ml-1 inline-block size-1.5 rounded-full bg-primary align-middle" />}
              </span>
              <Input
                type="time"
                step={900}
                value={times[d]}
                aria-label={`Hora del ${day.toLowerCase()}`}
                onChange={(e) => setTimes((t) => t.map((v, i) => (i === d ? e.target.value : v)))}
              />
              {times[d] ? (
                <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${day.toLowerCase()}`} onClick={() => setTimes((t) => t.map((v, i) => (i === d ? "" : v)))}>
                  <X />
                </Button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
        <Button onClick={save} disabled={pending}>
          {pending ? "Guardando..." : "Guardar horario"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
