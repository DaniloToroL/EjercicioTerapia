-- Deportes y actividades fuera del programa (p. ej., fútbol).
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "met" DOUBLE PRECISION NOT NULL,
    "watchSteps" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ActivityLog_athleteId_date_idx" ON "ActivityLog"("athleteId", "date");

ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
