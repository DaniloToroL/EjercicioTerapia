import { prisma } from "@/lib/prisma";

// Ejercicio base: agrupa variantes de un mismo ejercicio (tempo, pausa, lastre, implemento) en el progreso.
// 1) La biblioteca global trae una base por defecto (Exercise.defaultBase, de prisma/data/ejercicios-base.json).
// 2) Cada centro la cambia o la quita con ExerciseBaseMember (baseId null = sin base en ese centro).
// 3) Los ejercicios nuevos del centro se asignan solos si su nombre, sin modificadores, calza con uno ya agrupado.

export type BaseRef = { name: string; isDefault: boolean };

/** Ejercicio base vigente de cada ejercicio en el centro: exerciseId -> { name, isDefault }. */
export async function getExerciseBaseMap(orgId: string, exerciseIds?: string[]) {
  const idFilter = exerciseIds ? { id: { in: exerciseIds } } : {};
  const [members, defaults] = await Promise.all([
    prisma.exerciseBaseMember.findMany({
      where: { orgId, ...(exerciseIds ? { exerciseId: { in: exerciseIds } } : {}) },
      select: { exerciseId: true, base: { select: { name: true } } },
    }),
    prisma.exercise.findMany({ where: { orgId: null, defaultBase: { not: null }, ...idFilter }, select: { id: true, defaultBase: true } }),
  ]);
  const map = new Map<string, BaseRef>();
  for (const d of defaults) map.set(d.id, { name: d.defaultBase!, isDefault: true });
  for (const m of members) {
    if (m.base) map.set(m.exerciseId, { name: m.base.name, isDefault: false });
    else map.delete(m.exerciseId);
  }
  return map;
}

/** Ejercicios base vigentes en el centro (propios y por defecto), con sus variantes. */
export async function listExerciseBases(orgId: string) {
  const map = await getExerciseBaseMap(orgId);
  const exercises = await prisma.exercise.findMany({ where: { id: { in: [...map.keys()] } }, select: { id: true, name: true } });
  const groups = new Map<string, { name: string; variants: { id: string; name: string; isDefault: boolean }[] }>();
  for (const e of exercises) {
    const base = map.get(e.id)!;
    const key = base.name.toLowerCase();
    const g = groups.get(key) ?? { name: base.name, variants: [] };
    g.variants.push({ id: e.id, name: e.name, isDefault: base.isDefault });
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Nombres de ejercicio base para sugerir en el formulario. */
export async function listBaseNames(orgId: string) {
  return (await listExerciseBases(orgId)).map((b) => b.name);
}

/**
 * Asigna los ejercicios a un ejercicio base del centro (lo crea si no existe; el nombre se compara
 * sin distinguir mayúsculas). Con name null los deja sin base: si traían una por defecto, queda anulada
 * en el centro. Los ejercicios base que quedan sin variantes se borran.
 */
export async function setExerciseBase(orgId: string, exerciseIds: string[], name: string | null) {
  return prisma.$transaction(async (tx) => {
    let baseId: string | null = null;
    if (name) {
      const existing = await tx.exerciseBase.findFirst({ where: { orgId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
      baseId = existing?.id ?? (await tx.exerciseBase.create({ data: { orgId, name }, select: { id: true } })).id;
    }
    const withDefault = name
      ? new Set<string>()
      : new Set((await tx.exercise.findMany({ where: { id: { in: exerciseIds }, defaultBase: { not: null } }, select: { id: true } })).map((e) => e.id));
    for (const exerciseId of exerciseIds) {
      if (baseId || withDefault.has(exerciseId)) {
        await tx.exerciseBaseMember.upsert({
          where: { orgId_exerciseId: { orgId, exerciseId } },
          create: { orgId, exerciseId, baseId },
          update: { baseId },
        });
      } else {
        await tx.exerciseBaseMember.deleteMany({ where: { orgId, exerciseId } });
      }
    }
    await tx.exerciseBase.deleteMany({ where: { orgId, members: { none: {} } } });
    return baseId;
  });
}

// ---------- Asignación automática por nombre ----------

const STRIP = [
  /\([^)]*\)/g, // (3" pausa), (grábate), (baja lento)
  /\btempo\b.*$/i, // tempo 3" bajada 2" abajo 1 subida
  /\d+\s*(?:"|”|''|seg(?:undos)?\b|s\b)\s*(?:de\s+)?[a-záéíóúñ]+/gi, // 3" pausa, 2" bajada
  /\b(?:con|sin)\s+(?:pausa|banda|polea|cable|barra|mancuernas?|kettlebell|kb)\b/gi,
  /(?:^|\s)(?:lastrad[oa]s?|explosiv[oa]s?|exc[eé]ntric[oa]s?|pausa|banded|weighted|paused)(?=\s|$)/gi,
];
const EQUIPMENT = new Set(["bb", "db", "kb", "barbell", "dumbbell", "dumbbells", "kettlebell", "cable", "polea", "barra", "mancuerna", "mancuernas", "2"]);
const STOP = new Set(["de", "con", "en", "a", "al", "el", "la", "los", "las", "y", "with", "the"]);

/** Clave del movimiento: el nombre sin pausas, tempo, lastre ni implemento, como conjunto de palabras. */
export function movementKey(name: string) {
  let s = name;
  for (const re of STRIP) s = s.replace(re, " ");
  const words = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9/°]+/)
    .filter((w) => w && !EQUIPMENT.has(w) && !STOP.has(w));
  return [...new Set(words)].sort().join(" ");
}

/**
 * Base que le corresponde a un nombre nuevo según lo ya agrupado en el centro (incluidas las bases por
 * defecto). null si no calza con nada o si calza con dos bases distintas.
 */
export async function inferBaseName(orgId: string, name: string) {
  const key = movementKey(name);
  if (!key) return null;
  const map = await getExerciseBaseMap(orgId);
  const exercises = await prisma.exercise.findMany({ where: { id: { in: [...map.keys()] } }, select: { id: true, name: true } });
  const found = new Map<string, string>();
  for (const e of exercises) {
    const base = map.get(e.id)!.name;
    if (movementKey(e.name) === key || movementKey(base) === key) found.set(base.toLowerCase(), base);
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

/** Al crear un ejercicio propio: si su nombre calza con un ejercicio base, lo agrupa ahí. */
export async function autoAssignBase(orgId: string, exerciseId: string, name: string) {
  const base = await inferBaseName(orgId, name);
  if (base) await setExerciseBase(orgId, [exerciseId], base);
  return base;
}
