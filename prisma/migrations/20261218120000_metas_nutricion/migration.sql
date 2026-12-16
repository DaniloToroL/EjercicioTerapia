-- Metas de nutrición por atleta y día de la semana.
CREATE TABLE "NutritionGoal" (
    "id" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NutritionGoal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NutritionGoal_athleteId_startDate_key" ON "NutritionGoal"("athleteId", "startDate");

ALTER TABLE "NutritionGoal" ADD CONSTRAINT "NutritionGoal_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NutritionGoalDay" (
    "goalId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "kcal" INTEGER NOT NULL,
    "protein" INTEGER,
    "carbs" INTEGER,
    "fat" INTEGER,

    CONSTRAINT "NutritionGoalDay_pkey" PRIMARY KEY ("goalId","weekday")
);

ALTER TABLE "NutritionGoalDay" ADD CONSTRAINT "NutritionGoalDay_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "NutritionGoal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
