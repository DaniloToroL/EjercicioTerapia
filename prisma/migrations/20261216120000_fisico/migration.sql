-- Pestaña Físico: registro de comida, pasos diarios y datos para estimar el gasto (estatura, sexo).
CREATE TYPE "Sex" AS ENUM ('MALE', 'FEMALE');
CREATE TYPE "Meal" AS ENUM ('BREAKFAST', 'LUNCH', 'ONCE', 'DINNER', 'SNACK');

ALTER TABLE "User" ADD COLUMN "heightCm" DOUBLE PRECISION,
ADD COLUMN "sex" "Sex",
ADD COLUMN "healthToken" TEXT;

CREATE UNIQUE INDEX "User_healthToken_key" ON "User"("healthToken");

CREATE TABLE "FoodLog" (
    "id" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "meal" "Meal" NOT NULL,
    "foodRef" TEXT,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "grams" DOUBLE PRECISION NOT NULL,
    "kcal100" DOUBLE PRECISION NOT NULL,
    "protein100" DOUBLE PRECISION,
    "carbs100" DOUBLE PRECISION,
    "fat100" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FoodLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FoodLog_athleteId_date_idx" ON "FoodLog"("athleteId", "date");

CREATE TABLE "DailySteps" (
    "athleteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "steps" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailySteps_pkey" PRIMARY KEY ("athleteId","date")
);

ALTER TABLE "FoodLog" ADD CONSTRAINT "FoodLog_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DailySteps" ADD CONSTRAINT "DailySteps_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
