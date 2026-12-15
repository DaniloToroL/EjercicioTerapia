-- Historial de peso corporal: para sumar el peso corporal al lastre en el 1RM estimado y mostrar la fuerza relativa.
CREATE TABLE "BodyWeightEntry" (
    "id" TEXT NOT NULL,
    "athleteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kg" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BodyWeightEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BodyWeightEntry_athleteId_date_key" ON "BodyWeightEntry"("athleteId", "date");

ALTER TABLE "BodyWeightEntry" ADD CONSTRAINT "BodyWeightEntry_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- El peso que ya estaba cargado pasa a ser el primer registro del historial.
INSERT INTO "BodyWeightEntry" ("id", "athleteId", "date", "kg")
SELECT 'bw_' || "id", "id", "updatedAt"::date, "bodyWeightKg" FROM "User" WHERE "bodyWeightKg" IS NOT NULL;
