"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatDateShort } from "@/lib/dates";
import { formatNumber } from "@/lib/metrics";
import type { ProgressData } from "@/lib/queries";

const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "oklch(0.6 0.12 200)", "oklch(0.5 0.05 60)", "oklch(0.7 0.15 330)"];

type Exercise = ProgressData["exercises"][number];
type Point = Exercise["points"][number];

const rel = (v: number | null, bw: number | null) => (v && bw ? Math.round((v / bw) * 100) / 100 : null);
const hasLoad = (e: Exercise) => e.points.some((p) => p.e1rm != null || p.maxKg > 0);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-muted-foreground">{label} </span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

/**
 * Progreso por ejercicio base: una línea de 1RM estimado por variante (tempo, pausa, mancuernas...), porque
 * mezclarlas en una sola línea haría ver como baja de fuerza cada día de variante más liviana.
 */
export function ExerciseProgressCard({ data }: { data: ProgressData }) {
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  // Los levantamientos principales (mayor 1RM estimado) primero.
  const groups = data.groups
    .map((g) => ({ ...g, loaded: g.variants.map((v) => byId.get(v.id)!).filter((e) => e && hasLoad(e)) }))
    .filter((g) => g.loaded.length)
    .sort((a, b) => (b.best1RM ?? b.bestKg ?? 0) - (a.best1RM ?? a.bestKg ?? 0));
  const [key, setKey] = useState(groups[0]?.key ?? "");
  const [relative, setRelative] = useState(false);
  const group = groups.find((g) => g.key === key) ?? groups[0];
  const variants = group?.loaded ?? [];
  const single = variants.length === 1;
  const showRelative = relative && !!group?.bestRelative;
  const unit = showRelative ? "x peso corporal" : "kg";

  let config: ChartConfig;
  let rows: Record<string, string | number | null>[];
  if (single) {
    config = {
      e1rm: { label: `1RM estimado (${unit})`, color: "var(--chart-1)" },
      maxKg: { label: `Carga máxima (${unit})`, color: "var(--chart-2)" },
    };
    rows = variants[0].points.map((p) => ({
      label: formatDateShort(p.date),
      e1rm: showRelative ? rel(p.e1rm, p.bodyWeightKg) : p.e1rm,
      maxKg: showRelative ? rel(p.maxKg, p.bodyWeightKg) : p.maxKg,
    }));
  } else {
    config = Object.fromEntries(variants.map((v, i) => [`v${i}`, { label: v.name, color: PALETTE[i % PALETTE.length] }]));
    const byDate = new Map<string, Record<string, string | number | null>>();
    variants.forEach((v, i) =>
      v.points.forEach((p: Point) => {
        const row = byDate.get(p.date) ?? { date: p.date, label: formatDateShort(p.date) };
        row[`v${i}`] = showRelative ? rel(p.e1rm, p.bodyWeightKg) : p.e1rm;
        byDate.set(p.date, row);
      }),
    );
    rows = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>Progreso por ejercicio</CardTitle>
          <CardDescription>
            1RM estimado con Epley ajustado por RPE{single ? ", y carga máxima por sesión" : ", una línea por variante"}.
            {group?.withBodyWeight && " En ejercicios con peso corporal incluye el peso de cada fecha más el lastre."}
          </CardDescription>
        </div>
        {groups.length > 0 && (
          <Select value={group?.key ?? ""} onValueChange={setKey}>
            <SelectTrigger className="w-full sm:w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groups.map((g) => (
                <SelectItem key={g.key} value={g.key}>
                  {g.name}
                  {g.loaded.length > 1 && <span className="text-muted-foreground"> · {g.loaded.length} variantes</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </CardHeader>
      <CardContent>
        {group ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <Stat
                label="Mejor 1RM estimado"
                value={group.best1RM ? `${formatNumber(group.best1RM, 1)} kg${group.bestVariant ? ` (${group.bestVariant})` : ""}` : "sin datos"}
              />
              {group.bestRelative && <Stat label="Relativo al peso corporal" value={`${formatNumber(group.bestRelative, 2)}x`} />}
              {single && <Stat label="Carga máxima" value={group.bestKg ? `${formatNumber(group.bestKg, 1)} kg` : "sin datos"} />}
              <Stat label="Sesiones" value={String(group.sessions)} />
              {group.bestRelative && (
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={showRelative ? "rel" : "kg"}
                  onValueChange={(v) => v && setRelative(v === "rel")}
                  className="ml-auto"
                >
                  <ToggleGroupItem value="kg">kg</ToggleGroupItem>
                  <ToggleGroupItem value="rel">x peso corporal</ToggleGroupItem>
                </ToggleGroup>
              )}
            </div>
            <ChartContainer config={config} className="aspect-auto h-64 w-full">
              <LineChart data={rows} margin={{ left: 0, right: 12, top: 12, bottom: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={40} domain={["auto", "auto"]} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent className="flex-wrap" />} />
                {single ? (
                  <>
                    <Line isAnimationActive={false} dataKey="e1rm" type="monotone" stroke="var(--color-e1rm)" strokeWidth={2} dot connectNulls />
                    <Line isAnimationActive={false} dataKey="maxKg" type="monotone" stroke="var(--color-maxKg)" strokeWidth={2} strokeDasharray="4 4" dot />
                  </>
                ) : (
                  variants.map((_, i) => (
                    <Line key={i} isAnimationActive={false} dataKey={`v${i}`} type="monotone" stroke={`var(--color-v${i})`} strokeWidth={2} dot connectNulls />
                  ))
                )}
              </LineChart>
            </ChartContainer>
            {!single && (
              <ul className="mt-3 divide-y text-sm">
                {variants.map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate">{v.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {v.best1RM ? `${formatNumber(v.best1RM, 1)} kg` : v.bestKg ? `máx ${formatNumber(v.bestKg, 1)} kg` : "sin 1RM"} · {v.sessions} ses.
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Aún no hay series registradas con carga.</p>
        )}
      </CardContent>
    </Card>
  );
}
