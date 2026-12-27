import { Check, ChevronLeft, ChevronRight, Clock, Pencil } from "lucide-react";
import Link from "next/link";
import { ExerciseVideoButton } from "@/components/exercise-video-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  sessionColor,
  WEEKDAYS,
  WELLNESS_ITEMS,
  WELLNESS_LEVEL_STYLES,
} from "@/lib/constants";
import { addDaysISO, formatDateShort, mondayOf } from "@/lib/dates";
import { formatNumber, formatVolume, sessionLoad } from "@/lib/metrics";
import { SESSION_STATUS } from "@/lib/session-status";
import { cn } from "@/lib/utils";
import type { WeekSheet as WeekSheetData } from "@/lib/week-sheet";

type Session = WeekSheetData["sessions"][number];
type Item = Session["blocks"][number]["items"][number];

const n = (v: number | null | undefined, d = 1) =>
  v == null ? "" : formatNumber(v, d);

/** Lo que hizo, agrupando series iguales: "3 × 10 reps · 35 kg", "2 × 6 reps · 80 kg | 4 reps · 85 kg". */
function doneText(item: Item) {
  const t = item.exercise.loadType;
  const withKg = t === "EXTERNAL" || t === "BODYWEIGHT";
  const label = (s: Item["done"][number]) =>
    t === "TIME"
      ? `${s.seconds ?? 0} s`
      : `${s.reps ?? 0} ${t === "CONTACTS" ? "contactos" : "reps"}${withKg && s.loadKg != null ? ` · ${n(s.loadKg)} kg` : ""}`;
  const groups: { text: string; count: number }[] = [];
  for (const s of item.done) {
    const text = label(s);
    const last = groups.at(-1);
    if (last?.text === text) last.count++;
    else groups.push({ text, count: 1 });
  }
  return groups
    .map((g) => (g.count > 1 ? `${g.count} × ${g.text}` : g.text))
    .join(" | ");
}

function ItemRows({
  item,
  sessionStatus,
}: {
  item: Item;
  sessionStatus: Session["status"];
}) {
  const showKg =
    item.exercise.loadType === "EXTERNAL" ||
    item.exercise.loadType === "BODYWEIGHT";
  const fewer = item.done.length > 0 && item.done.length < item.sets;
  const over =
    item.rpe != null &&
    item.rpeTarget != null &&
    item.rpe >= item.rpeTarget + 1.5;
  const skipped =
    item.done.length === 0 &&
    (sessionStatus === "done" || sessionStatus === "in-progress");
  return (
    <>
      <tr className="border-t align-top">
        <td className="py-1 pr-1">
          {item.group && (
            <span className="mr-1 rounded bg-muted px-1 text-[10px] font-semibold">
              {item.group}
            </span>
          )}
          <ExerciseVideoButton
            name={item.exercise.name}
            provider={item.exercise.videoProvider}
            url={item.exercise.videoUrl}
            instructions={item.exercise.instructions}
            className="text-xs font-medium leading-tight"
          />
          {item.notes && (
            <span className="block text-[11px] leading-tight text-muted-foreground">
              {item.notes}
            </span>
          )}
        </td>
        <td className="py-1 text-center tabular-nums">{item.sets}</td>
        <td className="py-1 text-center tabular-nums">{item.repsText ?? ""}</td>
        <td className="py-1 text-center tabular-nums">
          {showKg ? n(item.loadKg) : ""}
        </td>
        <td className="py-1 text-center tabular-nums">{n(item.rpeTarget)}</td>
      </tr>
      {(item.done.length > 0 || skipped) && (
        <tr>
          <td colSpan={5} className="pb-1">
            {skipped ? (
              <span className="text-[11px] text-muted-foreground">
                Sin series registradas
              </span>
            ) : (
              <span
                className={cn(
                  "flex items-start gap-1 text-[11px] leading-tight tabular-nums",
                  fewer
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400",
                )}
              >
                <Check className="mt-px size-3 shrink-0" />
                <span>
                  Hizo {doneText(item)}
                  {item.rpe != null && (
                    <span
                      className={cn(
                        over &&
                          "font-semibold text-amber-700 dark:text-amber-400",
                      )}
                    >
                      {" "}
                      · RPE {n(item.rpe)}
                    </span>
                  )}
                </span>
              </span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function SessionColumn({ s }: { s: Session }) {
  const c = sessionColor(s.color);
  const status = SESSION_STATUS[s.status];
  return (
    <div className="w-[21rem] shrink-0 space-y-2">
      <div className={cn("rounded-lg px-3 py-2", c.header)}>
        <p className="truncate font-bold tracking-wide uppercase">{s.name}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-sm opacity-90">
          <span>
            {WEEKDAYS[s.weekday]} {formatDateShort(s.date)}
          </span>
          {s.time && (
            <span className="flex items-center gap-1 tabular-nums">
              <Clock className="size-3.5" /> {s.time}
            </span>
          )}
        </p>
      </div>
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-2 py-1.5 text-xs",
          status.chip,
        )}
      >
        <span className="flex items-center gap-1.5 font-medium">
          <span className={cn("size-2 rounded-full", status.dot)} />
          {status.label}
        </span>
        {s.log?.sessionRpe != null && (
          <span>RPE sesión {n(s.log.sessionRpe)}</span>
        )}
        {s.log?.durationMin != null && <span>{s.log.durationMin} min</span>}
        {sessionLoad(s.log?.sessionRpe, s.log?.durationMin) != null && (
          <span>
            Carga {sessionLoad(s.log?.sessionRpe, s.log?.durationMin)}
          </span>
        )}
        {s.doneTotal.tonnage > 0 && (
          <span>Vol. {formatVolume(s.doneTotal)}</span>
        )}
      </div>

      {s.checkin ? (
        <div className="rounded-md border bg-card p-2 text-xs">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold">Regeneración</span>
            <Badge className={cn(WELLNESS_LEVEL_STYLES[s.checkin.level.level])}>
              {s.checkin.total} / 42
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-x-3">
            {WELLNESS_ITEMS.map((w) => (
              <span
                key={w.key}
                className="flex justify-between gap-2 text-muted-foreground"
              >
                {w.label}{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {s.checkin![w.key]}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : (
        s.status !== "pending" && (
          <p className="rounded-md border border-dashed px-2 py-1.5 text-xs text-muted-foreground">
            Sin check-in de regeneración
          </p>
        )
      )}
      {s.log?.comment && (
        <p className="rounded-md bg-muted/60 px-2 py-1.5 text-xs">
          &quot;{s.log.comment}&quot;
        </p>
      )}
      {s.notes && (
        <p className="rounded-md bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">
          {s.notes}
        </p>
      )}

      {s.blocks.map((b) => (
        <div key={b.id} className="overflow-hidden rounded-md border bg-card">
          <p
            className={cn(
              "px-2 py-1 text-xs font-bold tracking-wide uppercase",
              c.soft,
              c.text,
            )}
          >
            {b.title}
          </p>
          {b.items.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              Sin ejercicios
            </p>
          ) : (
            <table className="w-full table-fixed text-xs">
              <colgroup>
                <col />
                <col className="w-8" />
                <col className="w-12" />
                <col className="w-11" />
                <col className="w-9" />
              </colgroup>
              <thead>
                <tr className="text-[10px] tracking-wide text-muted-foreground uppercase">
                  <th className="px-0 py-0.5 text-left font-medium">
                    Ejercicio
                  </th>
                  <th className="py-0.5 font-medium">Ser</th>
                  <th className="py-0.5 font-medium">Reps</th>
                  <th className="py-0.5 font-medium">Kg</th>
                  <th className="py-0.5 font-medium" title="RPE objetivo">
                    RPE
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td:first-child]:pl-2 [&_th:first-child]:pl-2">
                {b.items.map((item) => (
                  <ItemRows
                    key={item.id}
                    item={item}
                    sessionStatus={s.status}
                  />
                ))}
              </tbody>
            </table>
          )}
          {b.items.length > 0 && (
            <p className="flex justify-between border-t bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground tabular-nums">
              <span>Volumen plan {formatVolume(b.planned)}</span>
              {(b.done.tonnage > 0 ||
                b.done.reps > 0 ||
                b.done.seconds > 0 ||
                b.done.contacts > 0) && (
                <span className="text-foreground">
                  hecho {formatVolume(b.done)}
                </span>
              )}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Semana del atleta estilo planilla: un día por columna con lo planificado y lo que hizo. */
export function WeekSheet({
  sheet,
  athleteId,
  today,
}: {
  sheet: WeekSheetData;
  athleteId: string;
  today: string;
}) {
  const base = `/coach/atletas/${athleteId}`;
  const isCurrent = sheet.weekStart === mondayOf(today);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          asChild
          aria-label="Semana anterior"
        >
          <Link
            href={`${base}?semana=${addDaysISO(sheet.weekStart, -7)}`}
            scroll={false}
          >
            <ChevronLeft />
          </Link>
        </Button>
        <div className="min-w-44 text-center">
          <p className="text-sm font-semibold tabular-nums">
            {formatDateShort(sheet.weekStart)} al{" "}
            {formatDateShort(addDaysISO(sheet.weekStart, 6))}
          </p>
          {sheet.microcycleName && (
            <p className="text-xs text-muted-foreground">
              {sheet.mesocycleName} · {sheet.microcycleName}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="icon"
          asChild
          aria-label="Semana siguiente"
        >
          <Link
            href={`${base}?semana=${addDaysISO(sheet.weekStart, 7)}`}
            scroll={false}
          >
            <ChevronRight />
          </Link>
        </Button>
        {!isCurrent && (
          <Button variant="ghost" asChild>
            <Link href={base} scroll={false}>
              Esta semana
            </Link>
          </Button>
        )}
        {sheet.programId && sheet.microcycleId && (
          <Button variant="outline" className="ml-auto" asChild>
            <Link
              href={`/coach/programas/${sheet.programId}?semana=${sheet.microcycleId}`}
            >
              <Pencil /> Editar esta semana
            </Link>
          </Button>
        )}
      </div>
      {sheet.microcycleObjective && (
        <p className="text-sm text-muted-foreground">
          Objetivo: {sheet.microcycleObjective}
        </p>
      )}
      {sheet.sessions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Sin sesiones programadas esta semana.
          </CardContent>
        </Card>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {sheet.sessions.map((s) => (
            <SessionColumn key={s.id} s={s} />
          ))}
        </div>
      )}
    </div>
  );
}
