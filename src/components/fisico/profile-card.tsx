"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveProfile } from "@/actions/fisico";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Profile } from "@/lib/fisico";
import { cn } from "@/lib/utils";

/** Estatura, sexo y fecha de nacimiento: los pide la fórmula de gasto en reposo (Mifflin-St Jeor). */
export function ProfileCard({ profile, missing, today }: { profile: Profile; missing: string[]; today: string }) {
  const router = useRouter();
  const incomplete = missing.some((m) => m !== "peso");
  const [open, setOpen] = useState(incomplete);
  const [height, setHeight] = useState(profile.heightCm ? String(profile.heightCm) : "");
  const [sex, setSex] = useState(profile.sex);
  const [birth, setBirth] = useState(profile.birthDate ?? "");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sex) return void toast.error("Indica el sexo");
    setPending(true);
    const res = await saveProfile({ heightCm: Number(height.replace(",", ".")), sex, birthDate: birth });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Datos guardados");
    setOpen(false);
    router.refresh();
  }

  if (!open)
    return (
      <button type="button" className="w-full text-left text-xs text-muted-foreground underline-offset-4 hover:underline" onClick={() => setOpen(true)}>
        Datos para el cálculo: {profile.heightCm} cm · {profile.sex === "MALE" ? "hombre" : "mujer"} · nacimiento {profile.birthDate}. Editar
      </button>
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tus datos</CardTitle>
        <CardDescription>Con estatura, sexo, edad y peso se estima lo que gastas en reposo. {missing.includes("peso") && "Registra también tu peso más abajo."}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="flex gap-2">
            <label className="grid flex-1 gap-1 text-sm">
              Estatura (cm)
              <Input inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="175" />
            </label>
            <label className="grid flex-1 gap-1 text-sm">
              Nacimiento
              <Input type="date" max={today} value={birth} onChange={(e) => setBirth(e.target.value)} />
            </label>
          </div>
          <div className="flex gap-2">
            {(
              [
                ["MALE", "Hombre"],
                ["FEMALE", "Mujer"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSex(key)}
                className={cn("flex-1 rounded-md border py-2 text-sm", sex === key ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
          <Button type="submit" className="w-full" disabled={pending || !height || !birth || !sex}>
            Guardar
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
