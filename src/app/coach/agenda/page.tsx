import { Check, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getAgendaWeek, type AgendaEntry } from "@/lib/agenda";
import { requireCoach } from "@/lib/auth";
import { sessionColor, WEEKDAYS_SHORT } from "@/lib/constants";
import { addDaysISO, formatDateShort, mondayOf, todayISO } from "@/lib/dates";
import { SESSION_STATUS as STATUS, type SessionStatus } from "@/lib/session-status";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Agenda" };


const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const hourOf = (time: string) => Number(time.slice(0, 2));

function Chip({ e, weekStart }: { e: AgendaEntry; weekStart: string }) {
  const c = sessionColor(e.color);
  return (
    <Link
      href={`/coach/atletas/${e.athleteId}?semana=${weekStart}`}
      className={cn("block rounded-md border px-2 py-1 text-xs transition-shadow hover:shadow-md", STATUS[e.status].chip)}
      title={`${e.athleteName}: ${e.sessionName} (${STATUS[e.status].label})`}
    >
      <span className="flex items-center gap-1 font-semibold">
        <span className={cn("size-2 shrink-0 rounded-full", c.dot)} />
        {e.time && <span className="text-muted-foreground tabular-nums">{e.time}</span>}
        <span className="truncate text-foreground">{e.athleteName.split(" ")[0]}</span>
        {e.status === "done" && <Check className="ml-auto size-3.5 shrink-0 text-emerald-600" />}
      </span>
      <span className="block truncate text-muted-foreground">{e.sessionName}</span>
    </Link>
  );
}

export default async function AgendaPage({ searchParams }: PageProps<"/coach/agenda">) {
  const coach = await requireCoach();
  const sp = await searchParams;
  const today = todayISO();
  const requested = typeof sp.semana === "string" && ISO_RE.test(sp.semana) ? sp.semana : today;
  const weekStart = mondayOf(requested);
  const week = await getAgendaWeek(coach.orgId, coach.id, weekStart, today);

  const all = week.days.flatMap((d) => d.entries);
  const timed = all.filter((e) => e.time);
  const untimed = week.days.some((d) => d.entries.some((e) => !e.time));
  const hours = timed.map((e) => hourOf(e.time!));
  const first = Math.min(7, ...hours);
  const last = Math.max(20, ...hours);
  const rows = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const done = all.filter((e) => e.status === "done").length;

  return (
    <div className="space-y-4 p-4 md:p-8">
      <PageHeader
        title="Agenda"
        description="Quién entrena cada día y a qué hora. La hora sale del horario de cada atleta (botón Horario en su ficha)."
        actions={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" asChild aria-label="Semana anterior">
              <Link href={`?semana=${addDaysISO(weekStart, -7)}`}>
                <ChevronLeft />
              </Link>
            </Button>
            <span className="min-w-36 text-center text-sm font-medium tabular-nums">
              {formatDateShort(weekStart)} al {formatDateShort(addDaysISO(weekStart, 6))}
            </span>
            <Button variant="outline" size="icon" asChild aria-label="Semana siguiente">
              <Link href={`?semana=${addDaysISO(weekStart, 7)}`}>
                <ChevronRight />
              </Link>
            </Button>
            {weekStart !== mondayOf(today) && (
              <Button variant="ghost" asChild>
                <Link href="/coach/agenda">Hoy</Link>
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          {all.length} sesiones esta semana, {done} hechas
        </span>
        {(Object.keys(STATUS) as SessionStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={cn("inline-block size-3 rounded-sm border", STATUS[s].chip)} /> {STATUS[s].label}
          </span>
        ))}
      </div>

      {all.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">No hay sesiones programadas esta semana.</CardContent>
        </Card>
      ) : (
        <Card className="overflow-x-auto py-0">
          <div className="grid min-w-[56rem] grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
            <div className="sticky top-0 border-b bg-muted/40" />
            {week.days.map((d) => (
              <div key={d.date} className={cn("border-b border-l px-2 py-2 text-center text-sm", d.date === today ? "bg-primary text-primary-foreground" : "bg-muted/40")}>
                <span className="font-semibold">{WEEKDAYS_SHORT[d.weekday]}</span> <span className="tabular-nums">{formatDateShort(d.date)}</span>
              </div>
            ))}

            {untimed && (
              <>
                <div className="border-b px-1 py-2 text-right text-[11px] leading-tight text-muted-foreground">Sin hora</div>
                {week.days.map((d) => (
                  <div key={d.date} className={cn("space-y-1 border-b border-l p-1", d.date === today && "bg-primary/5")}>
                    {d.entries
                      .filter((e) => !e.time)
                      .map((e) => (
                        <Chip key={`${e.athleteId}:${e.sessionId}`} e={e} weekStart={weekStart} />
                      ))}
                  </div>
                ))}
              </>
            )}

            {rows.map((h) => (
              <div key={h} className="contents">
                <div className="border-b px-1 pt-1 text-right text-xs text-muted-foreground tabular-nums">{String(h).padStart(2, "0")}:00</div>
                {week.days.map((d) => (
                  <div key={d.date} className={cn("min-h-12 space-y-1 border-b border-l p-1", d.date === today && "bg-primary/5")}>
                    {d.entries
                      .filter((e) => e.time && hourOf(e.time) === h)
                      .map((e) => (
                        <Chip key={`${e.athleteId}:${e.sessionId}`} e={e} weekStart={weekStart} />
                      ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Card>
      )}

      {week.withoutSlots.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Clock className="size-4" /> Sin horario definido:
          {week.withoutSlots.map((a, i) => (
            <span key={a.id}>
              <Link href={`/coach/atletas/${a.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                {a.name}
              </Link>
              {i < week.withoutSlots.length - 1 && ","}
            </span>
          ))}
          . Sus sesiones quedan en la fila &quot;Sin hora&quot;.
        </p>
      )}
    </div>
  );
}
