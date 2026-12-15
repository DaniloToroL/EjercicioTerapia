-- Ejercicio base por centro: agrupa variantes de un mismo ejercicio para el progreso.
CREATE TABLE "ExerciseBase" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExerciseBase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExerciseBaseMember" (
    "orgId" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,

    CONSTRAINT "ExerciseBaseMember_pkey" PRIMARY KEY ("orgId","exerciseId")
);

CREATE UNIQUE INDEX "ExerciseBase_orgId_name_key" ON "ExerciseBase"("orgId", "name");
CREATE INDEX "ExerciseBaseMember_baseId_idx" ON "ExerciseBaseMember"("baseId");

ALTER TABLE "ExerciseBase" ADD CONSTRAINT "ExerciseBase_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExerciseBaseMember" ADD CONSTRAINT "ExerciseBaseMember_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "ExerciseBase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExerciseBaseMember" ADD CONSTRAINT "ExerciseBaseMember_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;
