-- AlterTable
ALTER TABLE "Exercise" ADD COLUMN     "defaultBase" TEXT;

-- AlterTable
ALTER TABLE "ExerciseBaseMember" ALTER COLUMN "baseId" DROP NOT NULL;

