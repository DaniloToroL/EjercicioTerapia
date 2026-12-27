import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app-nav";
import { AccessLinkDialog } from "@/components/coach/access-link-dialog";
import { ScheduleDialog } from "@/components/coach/schedule-dialog";
import { WeekSheet } from "@/components/coach/week-sheet";
import { AssignProgramDialog, NewProgramDialog } from "@/components/coach/program-dialogs";
import { BodyWeightCard } from "@/components/body-weight-card";
import { RecentDaysTable, TrendCard } from "@/components/fisico/energy-cards";
import { GoalWeekTable } from "@/components/fisico/goal-display";
import { GoalsDialog } from "@/components/fisico/goals";
import { ProgressCharts } from "@/components/progress-charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAthleteOptions } from "@/lib/athletes";
import { requireCoach } from "@/lib/auth";
import { sessionColor, WEEKDAYS_SHORT, WELLNESS_LEVEL_STYLES } from "@/lib/constants";
import { formatDateLong, formatDateShort, mondayOf, toISODate, todayISO } from "@/lib/dates";
import { getUpcomingLoadSuggestions } from "@/lib/load-suggestions";
import { getProfile, getTrend, missingProfile } from "@/lib/fisico";
import { getGoalPlans, planAt } from "@/lib/nutrition-goals";
import { evaluateWellness, formatNumber, sessionLoad } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";
import { getProgress, getWellnessThresholds } from "@/lib/queries";
import { SESSION_STATUS } from "@/lib/session-status";
import { cn } from "@/lib/utils";
import { getAthleteSummary, getWeekSheet } from "@/lib/week-sheet";
import { AthleteActions } from "./athlete-actions";

export const metadata: Metadata = { title: "Atleta" };

export default async function AthletePage({ params, searchParams }: PageProps<"/coach/atletas/[id]">) {
  const coach = await requireCoach();
  const { id } = await params;
  const sp = await searchParams;
  const athlete = await prisma.user.findFirst({
    where: { id, orgId: coach.orgId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      bodyWeightKg: true,
      notes: true,
      passwordHash: true,
      consentAt: true,
      accessMode: true,
      accessToken: true,
    },
  });
  if (!athlete) notFound();

  const [programs, templates, athletes, progress, workouts, thresholds, upcoming, trend, physiqueProfile, goalPlans] = await Promise.all([
    prisma.program.findMany({
      where: { athleteId: id, isTemplate: false },
      orderBy: [{ active: "desc" }, { startDate: "desc" }],
      select: { id: true, name: true, active: true, startDate: true, mesocycles: { select: { _count: { select: { microcycles: true } } } } },
    }),
    prisma.program.findMany({ where: { orgId: coach.orgId, isTemplate: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getAthleteOptions(coach.orgId, coach.id),
    getProgress(id, coach.orgId),
    prisma.workoutLog.findMany({
      where: { athleteId: id },
      orderBy: { date: "desc" },
      take: 15,
      include: {
        session: { select: { name: true } },
        exerciseLogs: { select: { prescriptionId: true, rpe: true } },
        sets: {
          orderBy: [{ prescription: { block: { order: "asc" } } }, { prescription: { order: "asc" } }, { setNumber: "asc" }],
          include: {
            prescription: {
              select: {
                id: true,
                repsText: true,
                repsMin: true,
                repsMax: true,
                loadKg: true,
                rpeTarget: true,
                sets: true,
                exercise: { select: { name: true, loadType: true } },
              },
            },
          },
        },
      },
    }),
    getWellnessThresholds(coach.orgId),
    getUpcomingLoadSuggestions(id),
    getTrend(id),
    getProfile(id),
    getGoalPlans(id),
  ]);
  const today = todayISO();
  const weekStart = mondayOf(typeof sp.semana === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.semana) ? sp.semana : today);
  const [sheet, summary] = await Promise.all([getWeekSheet(id, coach.orgId, weekStart, today), getAthleteSummary(id, today)]);
  const goalPlan = planAt(goalPlans, today);
  const physiqueMissing = missingProfile(physiqueProfile, physiqueProfile.bodyWeightKg);
  const checkins = await prisma.wellnessCheckin.findMany({ where: { athleteId: id }, select: { sessionId: true, total: true } });
  const checkinBySession = new Map(checkins.map((c) => [c.sessionId, c.total]));
  const isSelf = athlete.id === coach.id;

  return (
    <div className="space-y-6 p-4 md:p-8">
      <PageHeader
        title={athlete.name}
        description={
          <>
            {athlete.email ?? "Sin email"}
            {athlete.bodyWeightKg ? `, ${formatNumber(athlete.bodyWeightKg, 1)} kg` : ""}
            {athlete.role === "ATHLETE" && (athlete.accessMode === "OPEN" ? ", link abierto" : !athlete.passwordHash && ", aún no crea su contraseña")}
            {!athlete.active && ", acceso desactivado"}
          </>
        }
        actions={
          <>
            <ScheduleDialog athleteId={athlete.id} name={athlete.name} slots={summary.slots} programDays={summary.programDays} />
            {athlete.role === "ATHLETE" && (
              <AccessLinkDialog
                athleteId={athlete.id}
                name={athlete.name}
                accessPath={athlete.accessToken ? `/r/${athlete.accessToken}` : null}
                mode={athlete.accessMode}
                hasEmail={!!athlete.email}
              />
            )}
            <AthleteActions athlete={athlete} isSelf={isSelf} />
          </>
        }
      />
      {athlete.notes && <p className="rounded-md border bg-muted/40 p-3 text-sm whitespace-pre-line">{athlete.notes}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Próxima sesión</CardDescription>
            {summary.next ? (
              <CardTitle className="flex items-center gap-2 text-base">
                <span className={cn("size-2.5 shrink-0 rounded-full", sessionColor(summary.next.color).dot)} />
                <span className="truncate">{summary.next.name}</span>
              </CardTitle>
            ) : (
              <CardTitle className="text-base font-normal text-muted-foreground">Nada programado</CardTitle>
            )}
          </CardHeader>
          {summary.next && (
            <CardContent className="space-y-2 text-sm">
              <p>
                {summary.next.date === today ? "Hoy" : formatDateLong(summary.next.date)}
                {summary.next.time && <span className="font-medium tabular-nums">, {summary.next.time}</span>}
                <span className="text-muted-foreground"> · {summary.next.exercises} ejercicios</span>
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link href={`/coach/programas/${summary.next.programId}?semana=${summary.next.microcycleId}`}>Ver o editar</Link>
              </Button>
            </CardContent>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Esta semana</CardDescription>
            <CardTitle className="text-base">
              {summary.thisWeek.filter((w) => w.status === "done").length} de {summary.thisWeek.length} sesiones hechas
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {summary.thisWeek.length === 0 && <span className="text-sm text-muted-foreground">Sin sesiones esta semana.</span>}
            {summary.thisWeek.map((w) => (
              <span
                key={w.id}
                title={`${w.name}: ${SESSION_STATUS[w.status].label}`}
                className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs", SESSION_STATUS[w.status].chip)}
              >
                <span className={cn("size-2 rounded-full", SESSION_STATUS[w.status].dot)} />
                {WEEKDAYS_SHORT[w.weekday]} {formatDateShort(w.date)}
              </span>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Última sesión</CardDescription>
            {summary.last ? (
              <CardTitle className="truncate text-base">{summary.last.name}</CardTitle>
            ) : (
              <CardTitle className="text-base font-normal text-muted-foreground">Aún no registra sesiones</CardTitle>
            )}
          </CardHeader>
          {summary.last && (
            <CardContent className="space-y-1.5 text-sm">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{formatDateLong(summary.last.date)}</span>
                {!summary.last.completed && <Badge variant="outline">Sin cerrar</Badge>}
                {summary.last.sessionRpe != null && <span className="text-muted-foreground">RPE {formatNumber(summary.last.sessionRpe, 1)}</span>}
                {summary.last.durationMin != null && <span className="text-muted-foreground">{summary.last.durationMin} min</span>}
                {summary.last.wellnessTotal != null && (
                  <Badge className={cn(WELLNESS_LEVEL_STYLES[evaluateWellness(summary.last.wellnessTotal, thresholds).level])}>
                    Regeneración {summary.last.wellnessTotal}
                  </Badge>
                )}
              </p>
              {summary.last.comment && <p className="line-clamp-2 text-muted-foreground">&quot;{summary.last.comment}&quot;</p>}
            </CardContent>
          )}
        </Card>
      </div>

      <Tabs defaultValue="week">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="week">Semana</TabsTrigger>
          <TabsTrigger value="sessions">Historial</TabsTrigger>
          <TabsTrigger value="progress">Progreso</TabsTrigger>
          <TabsTrigger value="physique">Físico</TabsTrigger>
          <TabsTrigger value="loads">Cargas por RPE</TabsTrigger>
          <TabsTrigger value="programs">Programas ({programs.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="week" className="pt-2">
          <WeekSheet sheet={sheet} athleteId={athlete.id} today={today} />
        </TabsContent>

        <TabsContent value="progress" className="space-y-4 pt-2">
          <ProgressCharts data={progress} />
        </TabsContent>

        <TabsContent value="physique" className="grid gap-4 pt-2 lg:grid-cols-2">
          <div className="space-y-4">
            <TrendCard trend={trend} />
            {physiqueMissing.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Para estimar el gasto falta: {physiqueMissing.join(", ")}. El atleta lo completa en su pestaña Físico.
              </p>
            )}
            <BodyWeightCard athleteId={athlete.id} current={progress.bodyWeight.current} history={progress.bodyWeight.history} today={today} />
          </div>
          <div className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div className="space-y-1.5">
                  <CardTitle>Metas de nutrición</CardTitle>
                  <CardDescription>
                    {goalPlan ? `Desde ${formatDateLong(goalPlan.startDate)}${goalPlan.note ? `, ${goalPlan.note}` : ""}.` : "Sin metas. Las ve el atleta en su comida del día."}
                  </CardDescription>
                </div>
                <GoalsDialog athleteId={athlete.id} plan={goalPlan} today={today}>
                  <Button variant="outline" size="sm">
                    {goalPlan ? "Editar" : "Definir"}
                  </Button>
                </GoalsDialog>
              </CardHeader>
              {goalPlan && (
                <CardContent>
                  <GoalWeekTable plan={goalPlan} />
                </CardContent>
              )}
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Últimos 14 días</CardTitle>
                <CardDescription>Lo registra el atleta en su pestaña Físico. Gasto y balance son estimaciones.</CardDescription>
              </CardHeader>
              <CardContent>
                <RecentDaysTable trend={trend} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="loads" className="space-y-3 pt-2">
          <p className="text-sm text-muted-foreground">
            Carga calculada con el último RPE registrado de cada ejercicio, para las reps y el RPE objetivo de la próxima sesión (sin RPE objetivo se usa 8).
            Si el ejercicio no tiene kg indicados, el atleta ve esta carga en su sesión. Método y fuentes en docs/autorregulacion-rpe.md.
          </p>
          {upcoming.length === 0 && <p className="py-8 text-center text-muted-foreground">Sin sesiones próximas.</p>}
          {upcoming.map((s) => (
            <Card key={s.sessionId}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {s.name}
                  <span className="font-normal text-muted-foreground">
                    {formatDateLong(s.date)}, {s.microcycleName}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {s.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin ejercicios con carga.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Ejercicio</TableHead>
                          <TableHead>Planificado</TableHead>
                          <TableHead>Último registro</TableHead>
                          <TableHead className="text-right">Sugerido</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {s.items.map((i) => {
                          const sg = i.suggestion;
                          const diff = sg && i.loadKg != null ? sg.kg - i.loadKg : null;
                          return (
                            <TableRow key={i.id}>
                              <TableCell className="font-medium">
                                {i.exercise}
                                <span className="block text-xs font-normal text-muted-foreground">{i.block}</span>
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground tabular-nums">
                                {i.sets} x {i.repsText ?? "-"}
                                {i.loadKg != null ? ` x ${formatNumber(i.loadKg, 1)} kg` : ", sin kg"}
                                {i.rpeTarget != null && `, RPE ${formatNumber(i.rpeTarget, 1)}`}
                              </TableCell>
                              <TableCell className="text-sm tabular-nums">
                                {sg ? (
                                  <>
                                    {sg.reference.reps}x{formatNumber(sg.reference.kg, 1)} a RPE {formatNumber(sg.reference.rpe, 1)}
                                    {sg.reference.date && <span className="text-muted-foreground"> ({formatDateShort(sg.reference.date)})</span>}
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">{i.loadType === "BODYWEIGHT" ? "Falta peso corporal o RPE" : "Sin RPE registrado"}</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {sg ? (
                                  <>
                                    <span className="font-semibold">{formatNumber(sg.kg, 1)} kg</span>
                                    {diff != null && diff !== 0 && (
                                      <span className={cn("block text-xs", diff > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                                        {diff > 0 ? "+" : "−"}
                                        {formatNumber(Math.abs(diff), 1)} vs plan
                                      </span>
                                    )}
                                    {sg.confidence === "baja" && <span className="block text-xs text-muted-foreground">aproximado</span>}
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="sessions" className="space-y-3 pt-2">
          {workouts.length === 0 && <p className="py-8 text-center text-muted-foreground">Sin sesiones registradas.</p>}
          {workouts.map((w) => {
            const total = checkinBySession.get(w.sessionId);
            const level = total != null ? evaluateWellness(total, thresholds) : null;
            const byRx = new Map<string, typeof w.sets>();
            w.sets.forEach((s) => byRx.set(s.prescription.id, [...(byRx.get(s.prescription.id) ?? []), s]));
            return (
              <Card key={w.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {w.session.name}
                    <span className="font-normal text-muted-foreground">{formatDateLong(toISODate(w.date))}</span>
                    {!w.completedAt && <Badge variant="outline">En curso</Badge>}
                  </CardTitle>
                  <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
                    {w.sessionRpe != null && <span>RPE sesión {formatNumber(w.sessionRpe, 1)}</span>}
                    {w.durationMin != null && <span>{w.durationMin} min</span>}
                    {sessionLoad(w.sessionRpe, w.durationMin) != null && <span>Carga interna {sessionLoad(w.sessionRpe, w.durationMin)}</span>}
                    {level && total != null && <Badge className={cn(WELLNESS_LEVEL_STYLES[level.level])}>Regeneración {total}</Badge>}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {w.comment && <p className="rounded-md bg-muted/50 p-2 text-sm">&quot;{w.comment}&quot;</p>}
                  {byRx.size > 0 && (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Ejercicio</TableHead>
                            <TableHead>Planificado</TableHead>
                            <TableHead>Realizado</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {[...byRx.values()].map((sets) => {
                            const p = sets[0].prescription;
                            const legacy = sets.filter((s) => s.rpe != null).map((s) => s.rpe!);
                            const rpe = w.exerciseLogs.find((e) => e.prescriptionId === p.id)?.rpe ?? (legacy.length ? Math.max(...legacy) : null);
                            const over = rpe != null && p.rpeTarget != null && rpe >= p.rpeTarget + 1.5;
                            const isTime = p.exercise.loadType === "TIME";
                            // Más o menos que lo planificado: verde si hizo más, ámbar si hizo menos.
                            const tone = (value: number | null, low: number | null, high: number | null) =>
                              value == null || low == null ? "" : value < low ? "text-amber-700 dark:text-amber-400" : high != null && value > high ? "text-emerald-700 dark:text-emerald-400" : "";
                            return (
                              <TableRow key={p.id}>
                                <TableCell className="font-medium">{p.exercise.name}</TableCell>
                                <TableCell className="text-sm text-muted-foreground tabular-nums">
                                  {p.sets} x {p.repsText ?? "-"}
                                  {p.loadKg != null && ` x ${formatNumber(p.loadKg, 1)} kg`}
                                  {p.rpeTarget != null && `, RPE ${formatNumber(p.rpeTarget, 1)}`}
                                </TableCell>
                                <TableCell className="text-sm tabular-nums">
                                  {sets.filter((s) => s.done).length === 0 && <span className="text-muted-foreground">Sin series</span>}
                                  {sets
                                    .filter((s) => s.done)
                                    .map((s, i) => (
                                      <span key={s.id}>
                                        {i > 0 && ", "}
                                        <span className={isTime ? "" : tone(s.reps, p.repsMin, p.repsMax)}>{isTime ? `${s.seconds ?? 0}s` : (s.reps ?? 0)}</span>
                                        {s.loadKg != null && <span className={tone(s.loadKg, p.loadKg, p.loadKg)}>x{formatNumber(s.loadKg, 1)}</span>}
                                      </span>
                                    ))}
                                  {rpe != null && <span className={cn(over && "font-semibold text-amber-700 dark:text-amber-400")}>, RPE {formatNumber(rpe, 1)}</span>}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </TabsContent>

        <TabsContent value="programs" className="space-y-4 pt-2">
          <div className="flex flex-wrap gap-2">
            <NewProgramDialog athletes={athletes} defaultAthleteId={athlete.id} />
            {templates.map((t) => (
              <AssignProgramDialog
                key={t.id}
                sourceId={t.id}
                sourceName={t.name}
                athletes={athletes}
                defaultAthleteId={athlete.id}
                trigger={<Button variant="outline">Asignar plantilla: {t.name}</Button>}
              />
            ))}
          </div>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Programa</TableHead>
                  <TableHead>Inicio</TableHead>
                  <TableHead>Semanas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {programs.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="py-8 text-center text-muted-foreground">
                      Sin programas. Crea uno nuevo o asigna una plantilla.
                    </TableCell>
                  </TableRow>
                )}
                {programs.map((p) => (
                  <TableRow key={p.id} className={p.active ? "" : "opacity-50"}>
                    <TableCell>
                      <Link href={`/coach/programas/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      {!p.active && <Badge variant="outline" className="ml-2">Archivado</Badge>}
                    </TableCell>
                    <TableCell>{p.startDate ? formatDateShort(toISODate(p.startDate)) : "Sin fecha"}</TableCell>
                    <TableCell>{p.mesocycles.reduce((s, m) => s + m._count.microcycles, 0)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
