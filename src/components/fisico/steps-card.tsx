"use client";

import { Copy, Footprints, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { regenerateHealthToken, saveSteps } from "@/actions/fisico";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/metrics";

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{value}</code>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          aria-label={`Copiar ${label}`}
          onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copiado"))}
        >
          <Copy className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function IphoneSetup({ token: initial }: { token: string | null }) {
  const [token, setToken] = useState(initial);
  const [pending, setPending] = useState(false);
  const url = `${window.location.origin}/api/salud/pasos`;

  async function generate() {
    if (token && !confirm("El Atajo que ya tengas configurado dejará de funcionar. ¿Generar un token nuevo?")) return;
    setPending(true);
    const res = await regenerateHealthToken();
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setToken(res.data!.token);
  }

  return (
    <div className="space-y-3 rounded-md border p-3 text-sm">
      <p>
        Apple Salud no se puede leer desde una web. Un Atajo de iOS lee tus pasos y los envía a la app. El token solo permite enviar pasos; no da acceso a tu cuenta.
      </p>
      {token ? (
        <div className="space-y-2">
          <CopyRow label="URL" value={url} />
          <CopyRow label="Encabezado Authorization" value={`Bearer ${token}`} />
        </div>
      ) : null}
      <Button type="button" variant={token ? "outline" : "default"} size="sm" disabled={pending} onClick={generate}>
        {token ? "Generar token nuevo" : "Generar token"}
      </Button>
      {token && (
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            Abre <b>Atajos</b> → <b>Automatización</b> → <b>+</b> → <b>Hora del día</b>: elige una hora de la noche en que aún uses el teléfono (p. ej. 22:00), <b>Diariamente</b>, y{" "}
            <b>Ejecutar inmediatamente</b>. Con el iPhone bloqueado, iOS no deja leer Salud.
          </li>
          <li>
            Agrega <b>Buscar muestras de salud</b>: Tipo <b>Pasos</b>, Fecha de inicio <b>es hoy</b>, Agrupar por <b>Día</b>.
          </li>
          <li>
            Agrega <b>Calcular estadísticas</b>: <b>Suma</b> de las muestras de salud.
          </li>
          <li>
            Agrega <b>Obtener contenido de URL</b> con la URL de arriba. En <b>Mostrar más</b>: Método <b>POST</b>; Encabezado <b>Authorization</b> con el valor de arriba; Cuerpo{" "}
            <b>JSON</b> con el campo <b>pasos</b> (tipo Número) = <b>Estadísticas</b>.
          </li>
          <li>
            Ejecútalo una vez y compara con la app Salud. Si te da el doble (iPhone + Apple Watch), en el paso 2 agrega el filtro <b>Fuente</b> = tu Apple Watch.
          </li>
        </ol>
      )}
    </div>
  );
}

/** Pasos del día: desde el Atajo del iPhone o a mano. */
export function StepsCard({ date, steps, source, stepsKcal, healthToken }: { date: string; steps: number | null; source: string | null; stepsKcal: number | null; healthToken: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [setup, setSetup] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(value.replace(/\D/g, ""));
    if (!value.trim()) return;
    setPending(true);
    const res = await saveSteps({ date, steps: n });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    setValue("");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Footprints className="size-4" /> Pasos
        </CardTitle>
        <Button variant="ghost" size="sm" onClick={() => setSetup((s) => !s)}>
          <Smartphone /> {healthToken ? "iPhone" : "Conectar iPhone"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{steps != null ? formatNumber(steps) : "–"}</span>
          {steps != null && (
            <span className="text-sm text-muted-foreground">
              {source === "atajo" ? "desde el iPhone" : "a mano"}
              {stepsKcal ? ` · ≈ ${formatNumber(stepsKcal)} kcal` : ""}
            </span>
          )}
        </div>
        <form onSubmit={onSubmit} className="flex gap-2">
          <Input inputMode="numeric" aria-label="Pasos" placeholder={steps != null ? "Corregir pasos" : "Pasos del día"} value={value} onChange={(e) => setValue(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" variant="secondary" disabled={pending || !value.trim()}>
            Guardar
          </Button>
        </form>
        {setup && <IphoneSetup token={healthToken} />}
      </CardContent>
    </Card>
  );
}
