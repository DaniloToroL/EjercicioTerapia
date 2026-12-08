"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateLoader } from "@/actions/settings";
import { LOADERS, LoaderArt, type LoaderId } from "@/components/loader/loaders";
import { cn } from "@/lib/utils";

/** Las cinco animaciones en vivo; al tocar una queda para todo el centro. */
export function LoaderPicker({ current }: { current: LoaderId }) {
  const [value, setValue] = useState(current);
  const [pending, startTransition] = useTransition();

  function choose(id: LoaderId) {
    if (id === value) return;
    const prev = value;
    setValue(id);
    startTransition(async () => {
      const res = await updateLoader(id);
      if (!res.ok) {
        setValue(prev);
        toast.error(res.error);
      } else toast.success("Animación guardada");
    });
  }

  return (
    <div role="radiogroup" aria-label="Animación de carga" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {LOADERS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={value === l.id}
          disabled={pending}
          onClick={() => choose(l.id)}
          className={cn(
            "flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors hover:bg-muted/50 disabled:opacity-70",
            value === l.id && "border-primary ring-2 ring-primary",
          )}
        >
          <LoaderArt id={l.id} />
          <span className="text-sm font-medium">{l.name}</span>
          <span className="text-xs text-muted-foreground">{l.description}</span>
        </button>
      ))}
    </div>
  );
}
