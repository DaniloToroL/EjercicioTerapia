import type { Metadata } from "next";
import { BodyWeightCard } from "@/components/body-weight-card";
import { ActivitiesCard } from "@/components/fisico/activities-card";
import { DateSwitcher, pickDate } from "@/components/fisico/date-switcher";
import { DayBalanceCard, TrendCard, trendOffset } from "@/components/fisico/energy-cards";
import { FoodSummaryCard } from "@/components/fisico/food-summary";
import { ProfileCard } from "@/components/fisico/profile-card";
import { StepsCard } from "@/components/fisico/steps-card";
import { requireUser } from "@/lib/auth";
import { getBodyWeightHistory } from "@/lib/body-weight";
import { todayISO } from "@/lib/dates";
import { getDay, getProfile, getTrend, missingProfile } from "@/lib/fisico";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Físico" };

export default async function AthletePhysique({ searchParams }: PageProps<"/atleta/fisico">) {
  const user = await requireUser();
  const today = todayISO();
  const date = pickDate((await searchParams).fecha, today);

  const [day, trend, profile, history, tokenRow] = await Promise.all([
    getDay(user.id, date),
    getTrend(user.id),
    getProfile(user.id),
    getBodyWeightHistory(user.id),
    prisma.user.findUnique({ where: { id: user.id }, select: { healthToken: true } }),
  ]);
  const missing = missingProfile(profile, day.weightKg);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Físico</h1>
        <DateSwitcher basePath="/atleta/fisico" date={date} today={today} />
      </div>

      <ProfileCard profile={profile} missing={missing} today={today} />
      <DayBalanceCard day={day} offset={trendOffset(trend)} />
      <FoodSummaryCard date={date} today={today} intake={day.intake} goal={day.goal} />
      <StepsCard
        date={date}
        steps={day.steps}
        source={day.stepsSource}
        stepsKcal={day.expenditure?.steps ?? null}
        deducted={day.stepsDeducted}
        healthToken={tokenRow?.healthToken ?? null}
      />
      <ActivitiesCard date={date} activities={day.activities} weightKg={day.weightKg} />
      <TrendCard trend={trend} />
      <BodyWeightCard current={history.at(-1)?.kg ?? profile.bodyWeightKg} history={history} today={today} />
    </div>
  );
}
