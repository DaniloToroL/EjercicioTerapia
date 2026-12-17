"use client";

import { Copy, Footprints, Pencil, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { regenerateHealthToken, saveSteps } from "@/actions/fisico";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  const url = `${window.location.origin}/api/salud`;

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
        Apple Salud no se puede leer desde una web. Un Atajo de iOS lee tus pasos y tu último peso y los envía a la app. El token solo permite enviar esos datos; no da
        acceso a tu cuenta.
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
            Para el peso, agrega otro <b>Buscar muestras de salud</b>: Tipo <b>Peso</b>, Ordenar por <b>Fecha de inicio</b>, Orden <b>Más reciente primero</b>, Límite{" "}
            <b>1</b>. Si usas una balanza con Huawei Health u otra app, actívale en esa app el envío del peso a Apple Salud.
          </li>
          <li>
            Agrega <b>Obtener contenido de URL</b> con la URL de arriba. En <b>Mostrar más</b>: Método <b>POST</b>; Encabezado <b>Authorization</b> con el valor de arriba;
            Cuerpo <b>JSON</b> con:
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                <b>pasos</b> (Número) = <b>Estadísticas</b>
              </li>
              <li>
                <b>peso</b> (Número) = las muestras del paso 4; tócalas y elige <b>Valor</b>
              </li>
              <li>
                <b>pesoFecha</b> (Texto) = las mismas muestras; tócalas, elige <b>Fecha de inicio</b> y formato personalizado <b>yyyy-MM-dd</b>
              </li>
            </ul>
          </li>
          <li>
            Ejecútalo una vez y compara con la app Salud. Si los pasos te dan el doble (iPhone + Apple Watch), en el paso 2 agrega el filtro <b>Fuente</b> = tu Apple Watch. El
            peso queda en el día en que te pesaste, no en el día en que corre el Atajo.
          </li>
        </ol>
      )}
    </div>
  );
}

/** Modal para anotar o corregir los pasos del día. */
function StepsDialog({ open, onOpenChange, date, steps }: { open: boolean; onOpenChange: (o: boolean) => void; date: string; steps: number | null }) {
  const router = useRouter();
  const [value, setValue] = useState(steps != null ? String(steps) : "");
  const [pending, setPending] = useState(false);

  async function save(next: number | null) {
    setPending(true);
    const res = await saveSteps({ date, steps: next });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    onOpenChange(false);
    router.refresh();
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const digits = value.replace(/\D/g, "");
    if (!digits) return;
    void save(Number(digits));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pasos del día</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <Input inputMode="numeric" aria-label="Pasos" autoFocus placeholder="Ej.: 8500" value={value} onChange={(e) => setValue(e.target.value)} />
          <DialogFooter className="gap-2">
            {steps != null && (
              <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => save(null)}>
                Borrar
              </Button>
            )}
            <Button type="submit" disabled={pending || !value.replace(/\D/g, "")}>
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Pasos del día: desde el Atajo del iPhone o a mano (doble tap al número o el lápiz). */
export function StepsCard({
  date,
  steps,
  source,
  stepsKcal,
  deducted = 0,
  healthToken,
}: {
  date: string;
  steps: number | null;
  source: string | null;
  stepsKcal: number | null;
  /** Pasos que se descuentan porque el reloj los contó durante un deporte. */
  deducted?: number;
  healthToken: string | null;
}) {
  const [setup, setSetup] = useState(false);
  const [editing, setEditing] = useState(false);
  const lastTap = useRef(0);

  // dblclick no es fiable en Safari de iOS: se detectan dos toques seguidos.
  function onTap() {
    const now = Date.now();
    if (now - lastTap.current < 350) {
      lastTap.current = 0;
      setEditing(true);
    } else lastTap.current = now;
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
        <div className="flex items-center gap-2">
          <button type="button" onClick={onTap} className="flex min-w-0 flex-1 touch-manipulation items-baseline gap-2 text-left select-none" aria-label="Doble toque para editar los pasos">
            <span className="text-2xl font-semibold tabular-nums">{steps != null ? formatNumber(steps) : "–"}</span>
            <span className="truncate text-sm text-muted-foreground">
              {steps != null ? (
                <>
                  {source === "atajo" ? "desde el iPhone" : "a mano"}
                  {stepsKcal ? ` · ≈ ${formatNumber(stepsKcal)} kcal` : ""}
                </>
              ) : (
                "sin registrar"
              )}
            </span>
          </button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Editar pasos" onClick={() => setEditing(true)}>
            <Pencil className="size-4" />
          </Button>
        </div>
        {deducted > 0 && <p className="text-xs text-muted-foreground">{formatNumber(deducted)} de estos pasos se cuentan en el deporte, no aquí.</p>}
        {setup && <IphoneSetup token={healthToken} />}
      </CardContent>
      {editing && <StepsDialog open={editing} onOpenChange={setEditing} date={date} steps={steps} />}
    </Card>
  );
}
