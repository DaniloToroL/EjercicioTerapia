import { prisma } from "@/lib/prisma";

/** Ejercicio base de cada ejercicio en el centro: exerciseId -> { id, name }. */
export async function getExerciseBaseMap(orgId: string, exerciseIds?: string[]) {
  const rows = await prisma.exerciseBaseMember.findMany({
    where: { orgId, ...(exerciseIds ? { exerciseId: { in: exerciseIds } } : {}) },
    select: { exerciseId: true, base: { select: { id: true, name: true } } },
  });
  return new Map(rows.map((r) => [r.exerciseId, r.base]));
}

export async function listExerciseBases(orgId: string) {
  return prisma.exerciseBase.findMany({
    where: { orgId },
    orderBy: { name: "asc" },
    select: { id: true, name: true, members: { select: { exercise: { select: { id: true, name: true } } } } },
  });
}

/**
 * Asigna los ejercicios a un ejercicio base del centro (lo crea si no existe; el nombre se compara
 * sin distinguir mayúsculas). Con name null los quita de su ejercicio base. Los ejercicios base que
 * quedan sin variantes se borran.
 */
export async function setExerciseBase(orgId: string, exerciseIds: string[], name: string | null) {
  return prisma.$transaction(async (tx) => {
    let baseId: string | null = null;
    if (name) {
      const existing = await tx.exerciseBase.findFirst({ where: { orgId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
      baseId = existing?.id ?? (await tx.exerciseBase.create({ data: { orgId, name }, select: { id: true } })).id;
      for (const exerciseId of exerciseIds) {
        await tx.exerciseBaseMember.upsert({
          where: { orgId_exerciseId: { orgId, exerciseId } },
          create: { orgId, exerciseId, baseId },
          update: { baseId },
        });
      }
    } else {
      await tx.exerciseBaseMember.deleteMany({ where: { orgId, exerciseId: { in: exerciseIds } } });
    }
    await tx.exerciseBase.deleteMany({ where: { orgId, members: { none: {} } } });
    return baseId;
  });
}
