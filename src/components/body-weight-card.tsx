"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Line, LineChart, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { removeBodyWeight, saveBodyWeight } from "@/actions/body-weight";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { formatDateShort } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";

type Point = { date: string; kg: number };

const config = { kg: { label: "Peso (kg)", color: "var(--chart-2)" } } satisfies ChartConfig;

/** Peso corporal con su historial: se suma al lastre en dominadas, fondos, etc. */
export function BodyWeightCard({ athleteId, current, history, today }: { athleteId?: string; current: number | null; history: Point[]; today: string }) {
  const router = useRouter();
  const [kg, setKg] = useState("");
  const [date, setDate] = useState(today);
  const [pending, setPending] = useState(false);
  const last = history.at(-1);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(kg.replace(",", "."));
    if (!value) return;
    setPending(true);
    const res = await saveBodyWeight({ athleteId, kg: value, date });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Peso guardado");
    setKg("");
    setDate(today);
    router.refresh();
  }

  async function onDelete(d: string) {
    const res = await removeBodyWeight({ athleteId, date: d });
    if (!res.ok) return void toast.error(res.error);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Peso corporal</CardTitle>
        <CardDescription>
          En dominadas, fondos y similares el 1RM estimado es peso corporal + lastre, y la fuerza se muestra también relativa a tu peso.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{current ? `${formatNumber(current, 1)} kg` : "Sin registrar"}</span>
          {last && <span className="text-sm text-muted-foreground">al {formatDateShort(last.date)}</span>}
        </div>

        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <Input
            aria-label="Peso en kg"
            inputMode="decimal"
            placeholder={current ? formatNumber(current, 1) : "kg"}
            value={kg}
            onChange={(e) => setKg(e.target.value)}
            className="w-20"
          />
          <Input aria-label="Fecha" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} className="min-w-0 flex-1" />
          <Button type="submit" disabled={pending || !kg}>
            Guardar
          </Button>
        </form>

        {history.length >= 2 && (
          <ChartContainer config={config} className="aspect-auto h-32 w-full">
            <LineChart data={history.map((h) => ({ ...h, label: formatDateShort(h.date) }))} margin={{ left: 0, right: 12, top: 12, bottom: 4 }}>
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis tickLine={false} axisLine={false} width={36} domain={["dataMin - 1", "dataMax + 1"]} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Line isAnimationActive={false} dataKey="kg" type="monotone" stroke="var(--color-kg)" strokeWidth={2} dot />
            </LineChart>
          </ChartContainer>
        )}

        {history.length > 0 && (
          <ul className="divide-y text-sm">
            {[...history]
              .reverse()
              .slice(0, 3)
              .map((h) => (
                <li key={h.date} className="flex items-center justify-between py-1.5">
                  <span className="text-muted-foreground">{formatDateShort(h.date)}</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{formatNumber(h.kg, 1)} kg</span>
                    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Borrar el peso del ${formatDateShort(h.date)}`} onClick={() => onDelete(h.date)}>
                      <X className="size-4" />
                    </Button>
                  </span>
                </li>
              ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
