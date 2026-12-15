import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BodyWeightCard } from "@/components/body-weight-card";
import { DayBalanceCard, TrendCard, trendOffset } from "@/components/fisico/energy-cards";
import { FoodDiary } from "@/components/fisico/food-diary";
import { ProfileCard } from "@/components/fisico/profile-card";
import { StepsCard } from "@/components/fisico/steps-card";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { getBodyWeightHistory } from "@/lib/body-weight";
import { addDaysISO, formatDateCompact, todayISO } from "@/lib/dates";
import { getDay, getFoodEntries, getProfile, getTrend, missingProfile } from "@/lib/fisico";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Físico" };

export default async function AthletePhysique({ searchParams }: PageProps<"/atleta/fisico">) {
  const user = await requireUser();
  const today = todayISO();
  const raw = (await searchParams).fecha;
  const date = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today ? raw : today;

  const [day, entries, trend, profile, history, tokenRow] = await Promise.all([
    getDay(user.id, date),
    getFoodEntries(user.id, date),
    getTrend(user.id),
    getProfile(user.id),
    getBodyWeightHistory(user.id),
    prisma.user.findUnique({ where: { id: user.id }, select: { healthToken: true } }),
  ]);
  const missing = missingProfile(profile, day.weightKg);
  const isToday = date === today;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Físico</h1>
        <div className="flex items-center">
          <Button asChild variant="ghost" size="icon" aria-label="Día anterior">
            <Link href={`/atleta/fisico?fecha=${addDaysISO(date, -1)}`}>
              <ChevronLeft />
            </Link>
          </Button>
          <Link href="/atleta/fisico" className="min-w-24 text-center text-sm font-medium">
            {isToday ? "Hoy" : formatDateCompact(date)}
          </Link>
          {isToday ? (
            <Button variant="ghost" size="icon" disabled aria-label="Día siguiente">
              <ChevronRight />
            </Button>
          ) : (
            <Button asChild variant="ghost" size="icon" aria-label="Día siguiente">
              <Link href={`/atleta/fisico?fecha=${addDaysISO(date, 1)}`}>
                <ChevronRight />
              </Link>
            </Button>
          )}
        </div>
      </div>

      <ProfileCard profile={profile} missing={missing} today={today} />
      <DayBalanceCard day={day} isToday={isToday} offset={trendOffset(trend)} />
      <FoodDiary date={date} entries={entries} />
      <StepsCard date={date} steps={day.steps} source={day.stepsSource} stepsKcal={day.expenditure?.steps ?? null} healthToken={tokenRow?.healthToken ?? null} />
      <TrendCard trend={trend} />
      <BodyWeightCard current={history.at(-1)?.kg ?? profile.bodyWeightKg} history={history} today={today} />
    </div>
  );
}
