"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { assignExerciseBase } from "@/actions/exercises";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Ejercicio base del centro (ej. "Sentadilla"): las variantes con el mismo ejercicio base se ven juntas en el
 * progreso. Se guarda aparte del resto del formulario porque vale también para la biblioteca global.
 */
export function ExerciseBaseField({ exerciseId, value, options }: { exerciseId: string; value: string | null; options: string[] }) {
  const router = useRouter();
  const listId = useId();
  const [name, setName] = useState(value ?? "");
  const [saved, setSaved] = useState(value ?? "");
  const [pending, setPending] = useState(false);
  const dirty = name.trim() !== saved;

  async function save() {
    setPending(true);
    const res = await assignExerciseBase(exerciseId, name.trim() || null);
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setSaved(name.trim());
    toast.success(name.trim() ? `Agrupado en ${name.trim()}` : "Quitado del ejercicio base");
    router.refresh();
  }

  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <Label htmlFor={`${listId}-input`}>Ejercicio base</Label>
      <div className="flex gap-2">
        <Input
          id={`${listId}-input`}
          list={listId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            // Está dentro del formulario del ejercicio: Enter guarda solo el ejercicio base.
            if (e.key === "Enter") {
              e.preventDefault();
              if (dirty && !pending) save();
            }
          }}
          placeholder="Ej.: Sentadilla, Press banca, Dominada"
          autoComplete="off"
        />
        <Button type="button" variant="outline" disabled={pending || !dirty} onClick={save}>
          Guardar
        </Button>
      </div>
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      <p className="text-xs text-muted-foreground">
        Las variantes (tempo, pausa, mancuernas...) con el mismo ejercicio base se ven juntas en el progreso, sin importar cómo se llamen.
      </p>
    </div>
  );
}
