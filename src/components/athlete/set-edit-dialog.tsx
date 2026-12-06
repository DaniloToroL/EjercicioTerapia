"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type EditKey = "reps" | "seconds" | "loadKg";
export type EditField = { key: EditKey; label: string; step: number; value: string; decimal: boolean };

const parse = (v: string) => {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const show = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/** Modal para cambiar los valores de una serie (se abre con doble toque sobre un número). */
export function SetEditDialog({
  title,
  description,
  fields,
  focus,
  onCancel,
  onAccept,
}: {
  title: string;
  description: string;
  fields: EditField[];
  focus: EditKey;
  onCancel: () => void;
  onAccept: (values: Partial<Record<EditKey, string>>) => void;
}) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value])) as Record<EditKey, string>);

  function step(f: EditField, dir: 1 | -1) {
    const next = Math.max(0, (parse(values[f.key]) ?? 0) + dir * f.step);
    setValues((v) => ({ ...v, [f.key]: show(next) }));
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent showCloseButton={false} className="grid-cols-1 gap-5">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          id="set-edit"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onAccept(values);
          }}
        >
          {fields.map((f) => (
            <div key={f.key} className={cn("rounded-xl p-2", f.key === focus ? "bg-muted ring-2 ring-ring/40" : "bg-muted/50")}>
              <label htmlFor={`set-edit-${f.key}`} className="block text-center text-xs text-muted-foreground">
                {f.label}
              </label>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" className="size-12 shrink-0 text-lg" onClick={() => step(f, -1)} aria-label={`Restar ${show(f.step)}`}>
                  <Minus />
                </Button>
                <input
                  id={`set-edit-${f.key}`}
                  value={values[f.key]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  inputMode={f.decimal ? "decimal" : "numeric"}
                  placeholder="-"
                  className="h-12 w-0 min-w-0 flex-1 bg-transparent text-center text-3xl font-semibold tabular-nums outline-none"
                />
                <Button type="button" variant="secondary" className="size-12 shrink-0 text-lg" onClick={() => step(f, 1)} aria-label={`Sumar ${show(f.step)}`}>
                  <Plus />
                </Button>
              </div>
            </div>
          ))}
        </form>
        <DialogFooter className="flex-row">
          <Button type="button" variant="outline" className="h-11 flex-1" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" form="set-edit" className="h-11 flex-1">
            Aceptar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
