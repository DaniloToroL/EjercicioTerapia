import "server-only";
import { z } from "zod";
import { createExercise, updateExercise } from "@/actions/exercises";
import { addBlockType, moveBlockType, updateBlockType } from "@/actions/settings";
import { LoadType, MovementPattern } from "@/generated/prisma/enums";
import { getExerciseBaseMap, listExerciseBases, setExerciseBase } from "@/lib/exercise-bases";
import { prisma } from "@/lib/prisma";
import { type Ctx, ToolError, unwrap } from "@/lib/mcp/shared";

/** Minúsculas y sin tildes. */
function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// La biblioteca usa sobre todo nombres en inglés de gimnasio: cada término en español se busca también en inglés.
const SYNONYMS: [string, string[]][] = [
  ["peso muerto", ["deadlift", "rdl"]],
  ["press militar", ["overhead press", "military"]],
  ["press de banca", ["bench press"]],
  ["elevacion lateral", ["lateral raise"]],
  ["elevaciones laterales", ["lateral raise"]],
  ["sentadilla", ["squat"]],
  ["sentadillas", ["squat"]],
  ["zancada", ["lunge"]],
  ["estocada", ["lunge"]],
  ["dominada", ["pull up", "chin up"]],
  ["dominadas", ["pull up", "chin up"]],
  ["jalon", ["pull down"]],
  ["remo", ["row"]],
  ["banca", ["bench"]],
  ["salto", ["jump"]],
  ["saltos", ["jump"]],
  ["talones", ["calf"]],
  ["gemelos", ["calf", "calves"]],
  ["pantorrilla", ["calf", "calves"]],
  ["hombro", ["shoulder", "delts"]],
  ["hombros", ["shoulder", "delts"]],
  ["pecho", ["chest", "pectorals"]],
  ["espalda", ["back", "lats"]],
  ["gluteo", ["glute"]],
  ["gluteos", ["glute"]],
  ["isquiotibiales", ["hamstring"]],
  ["femoral", ["hamstring", "leg curl"]],
  ["cuadriceps", ["quad"]],
  ["nordico", ["nordic"]],
  ["biceps", ["biceps", "curl"]],
  ["triceps", ["triceps"]],
  ["abdominales", ["abs", "crunch"]],
  ["plancha", ["plank"]],
  ["cadera", ["hip"]],
  ["mancuerna", ["db", "dumbbell"]],
  ["mancuernas", ["db", "dumbbell"]],
  ["barra", ["bb", "barbell"]],
  ["polea", ["cable"]],
  ["maquina", ["machine"]],
  ["banda", ["band"]],
  ["unilateral", ["single", "split"]],
];

/** Grupos de búsqueda: cada palabra (o frase conocida) con sus equivalentes; todos los grupos deben aparecer. */
function searchGroups(text: string) {
  let rest = ` ${normalize(text).replace(/\s+/g, " ").trim()} `;
  const groups: string[][] = [];
  for (const [es, en] of SYNONYMS) {
    if (es.includes(" ") && rest.includes(` ${es} `)) {
      groups.push([es, ...en]);
      rest = rest.replace(` ${es} `, " ");
    }
  }
  for (const w of rest.split(" ").filter(Boolean).slice(0, 6)) {
    const syn = SYNONYMS.find(([es]) => es === w)?.[1] ?? [];
    groups.push([w, ...syn]);
  }
  return groups;
}

/** La frase buscada tal cual y traducida, para ordenar primero las coincidencias exactas. */
function phraseVariants(text: string) {
  const q = normalize(text).replace(/\s+/g, " ").trim();
  let translated = ` ${q} `;
  for (const [es, en] of SYNONYMS) translated = translated.replace(` ${es} `, ` ${en[0]} `);
  return [...new Set([q, translated.trim()])];
}

export function registerLibraryTools({ server, orgId, run }: Ctx) {
  server.registerTool(
    "listar_bloques",
    {
      title: "Listar tipos de bloque",
      description: "Tipos de bloque de sesión del centro. Su key se usa al cargar rutinas.",
      inputSchema: { incluirArchivados: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ incluirArchivados }) =>
      run(async () => {
        const types = await prisma.blockType.findMany({
          where: { orgId, ...(incluirArchivados ? {} : { archived: false }) },
          orderBy: { order: "asc" },
          select: { key: true, name: true, archived: true },
        });
        return types.map((t) => ({ key: t.key, nombre: t.name, archivado: t.archived || null }));
      }),
  );

  server.registerTool(
    "buscar_ejercicios",
    {
      title: "Buscar ejercicios",
      description:
        "Busca en la biblioteca de ejercicios (propios del centro, planilla y catálogo base) por nombre, músculo o equipamiento. Los nombres están casi todos en inglés de gimnasio (BB = barra, DB = mancuerna, KB = kettlebell); los términos comunes en español se traducen solos. Cada palabra debe aparecer.",
      inputSchema: {
        texto: z.string().trim().max(80).optional().describe('Ej.: "sentadilla", "lateral raise", "mancuerna"'),
        patron: z.enum(MovementPattern).optional(),
        limite: z.number().int().min(1).max(50).optional().describe("Por defecto 20"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ texto, patron, limite }) =>
      run(async () => {
        const groups = searchGroups(texto ?? "");
        const field = (w: string) => [
          { name: { contains: w, mode: "insensitive" as const } },
          { nameEn: { contains: w, mode: "insensitive" as const } },
          { targetMuscle: { contains: w, mode: "insensitive" as const } },
          { equipment: { has: w } },
        ];
        const candidates = await prisma.exercise.findMany({
          where: {
            archived: false,
            OR: [{ orgId }, { orgId: null }],
            AND: [...groups.map((g) => ({ OR: g.flatMap(field) })), patron ? { pattern: patron } : {}],
          },
          orderBy: [{ priority: "desc" }, { name: "asc" }],
          take: 200,
          select: { id: true, name: true, nameEn: true, pattern: true, loadType: true, equipment: true, targetMuscle: true, defaultBlockKey: true, unilateral: true, source: true, priority: true },
        });
        // Primero los que tienen la frase completa en el nombre, luego los propios y de la planilla, luego los nombres cortos.
        const phrases = groups.length > 1 ? phraseVariants(texto ?? "") : [];
        const hit = (e: (typeof candidates)[number]) => phrases.some((p) => normalize(`${e.name} ${e.nameEn ?? ""}`).includes(p));
        const exercises = candidates
          .map((e) => ({ e, hit: hit(e) }))
          .sort((a, b) => Number(b.hit) - Number(a.hit) || b.e.priority - a.e.priority || a.e.name.length - b.e.name.length)
          .slice(0, limite ?? 20)
          .map((x) => x.e);
        const baseOf = await getExerciseBaseMap(orgId, exercises.map((e) => e.id));
        return exercises.map((e) => ({
          id: e.id,
          nombre: e.name,
          ejercicioBase: baseOf.get(e.id)?.name ?? null,
          nombreEn: e.nameEn,
          patron: e.pattern,
          tipoCarga: e.loadType,
          equipamiento: e.equipment.length ? e.equipment : null,
          musculo: e.targetMuscle,
          bloqueSugerido: e.defaultBlockKey,
          unilateral: e.unilateral || null,
          origen: e.source,
        }));
      }),
  );

  server.registerTool(
    "crear_tipo_bloque",
    {
      title: "Crear tipo de bloque",
      description: "Agrega un tipo de bloque de sesión al centro (o reactiva uno archivado con el mismo nombre). Devuelve su key.",
      inputSchema: { nombre: z.string().trim().min(2).max(60) },
    },
    ({ nombre }) =>
      run(async () => {
        unwrap(await addBlockType(nombre));
        const t = await prisma.blockType.findFirst({ where: { orgId, name: nombre.trim(), archived: false }, orderBy: { order: "desc" }, select: { key: true, name: true } });
        return { key: t?.key, nombre: t?.name };
      }),
  );

  server.registerTool(
    "editar_tipo_bloque",
    {
      title: "Editar tipo de bloque",
      description: "Renombra, archiva o reactiva, o mueve un tipo de bloque en el orden del centro. Los bloques ya cargados en rutinas no cambian.",
      inputSchema: {
        key: z.string().describe("key de listar_bloques"),
        nombre: z.string().trim().min(2).max(60).optional(),
        archivado: z.boolean().optional(),
        mover: z.enum(["arriba", "abajo"]).optional(),
      },
    },
    ({ key, nombre, archivado, mover }) =>
      run(async () => {
        const t = await prisma.blockType.findUnique({ where: { orgId_key: { orgId, key } }, select: { id: true } });
        if (!t) throw new ToolError(`Tipo de bloque no encontrado: ${key}. Usa listar_bloques (incluirArchivados para ver los archivados).`);
        if (nombre !== undefined || archivado !== undefined) unwrap(await updateBlockType(t.id, { name: nombre, archived: archivado }));
        if (mover) unwrap(await moveBlockType(t.id, mover === "arriba" ? -1 : 1));
        return { key, guardado: true };
      }),
  );

  const exerciseFields = {
    nombre: z.string().trim().min(2).max(200),
    nombreEn: z.string().trim().max(200).nullable().optional(),
    patron: z.enum(MovementPattern),
    tipoCarga: z.enum(LoadType).describe("EXTERNAL kg, BODYWEIGHT peso corporal (+lastre), BAND banda, TIME segundos, DISTANCE metros, CONTACTS pliometría"),
    equipamiento: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    instrucciones: z.string().trim().max(4000).nullable().optional(),
    videoUrl: z.string().trim().url().max(500).nullable().optional().describe("Link de YouTube u otro sitio"),
    bloqueSugerido: z.string().nullable().optional().describe("key de listar_bloques"),
    unilateral: z.boolean().optional(),
  };

  server.registerTool(
    "crear_ejercicio_biblioteca",
    {
      title: "Crear ejercicio en la biblioteca",
      description: "Agrega un ejercicio propio del centro a la biblioteca (buscar antes con buscar_ejercicios para no duplicar).",
      inputSchema: exerciseFields,
    },
    (f) =>
      run(async () => {
        const data = unwrap(
          await createExercise({
            name: f.nombre,
            nameEn: f.nombreEn,
            pattern: f.patron,
            loadType: f.tipoCarga,
            equipment: f.equipamiento?.map((e) => e.toLowerCase()) ?? [],
            instructions: f.instrucciones,
            videoUrl: f.videoUrl,
            defaultBlockKey: f.bloqueSugerido,
            unilateral: f.unilateral ?? false,
          }),
        )!;
        return { ejercicioId: data.id, nombre: f.nombre, ejercicioBase: data.base ?? undefined };
      }),
  );

  server.registerTool(
    "agrupar_ejercicios",
    {
      title: "Agrupar ejercicios en un ejercicio base",
      description:
        'Asigna ejercicios a un ejercicio base del centro (ej. "Back squat" para "BB squat 3\" pausa"), independiente del nombre. El progreso los muestra juntos: el mejor 1RM del ejercicio base y una línea por variante. La biblioteca ya trae bases por defecto (ver listar_ejercicios_base) y los ejercicios nuevos del centro se asignan solos si su nombre calza; esto es para cambiarlas. Crea el ejercicio base si no existe; ejercicioBase null los deja sin base en el centro (también anula la base por defecto). Las cargas sugeridas por RPE siguen calculándose por ejercicio exacto.',
      inputSchema: {
        ejercicioBase: z.string().trim().min(2).max(80).nullable().describe('Nombre del ejercicio base, ej. "Sentadilla", "Press banca", "Dominada"'),
        ejercicioIds: z.array(z.string()).min(1).max(100),
      },
      annotations: { idempotentHint: true },
    },
    ({ ejercicioBase, ejercicioIds }) =>
      run(async () => {
        const ids = [...new Set(ejercicioIds)];
        const found = await prisma.exercise.findMany({ where: { id: { in: ids }, OR: [{ orgId }, { orgId: null }] }, select: { id: true } });
        const missing = ids.filter((id) => !found.some((f) => f.id === id));
        if (missing.length) throw new ToolError(`Ejercicios no encontrados: ${missing.join(", ")}`);
        await setExerciseBase(orgId, ids, ejercicioBase);
        if (!ejercicioBase) return { quitados: ids.length };
        const base = (await listExerciseBases(orgId)).find((b) => b.name.toLowerCase() === ejercicioBase.toLowerCase())!;
        return { ejercicioBase: base.name, variantes: base.variants.map((v) => ({ id: v.id, nombre: v.name, porDefecto: v.isDefault || undefined })) };
      }),
  );

  server.registerTool(
    "listar_ejercicios_base",
    {
      title: "Listar ejercicios base",
      description:
        "Ejercicios base vigentes en el centro con sus variantes: los que trae la biblioteca por defecto (porDefecto) y los agrupados con agrupar_ejercicios.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () =>
        (await listExerciseBases(orgId)).map((b) => ({
          ejercicioBase: b.name,
          variantes: b.variants.map((v) => ({ id: v.id, nombre: v.name, porDefecto: v.isDefault || undefined })),
        })),
      ),
  );

  server.registerTool(
    "editar_ejercicio_biblioteca",
    {
      title: "Editar ejercicio de la biblioteca",
      description:
        "Cambia un ejercicio propio del centro (nombre, video, instrucciones, tipo de carga...) o lo archiva. Solo se cambia lo que se envía; null borra el valor. Los del catálogo base no se pueden editar.",
      inputSchema: {
        ejercicioId: z.string(),
        ...exerciseFields,
        nombre: exerciseFields.nombre.optional(),
        patron: exerciseFields.patron.optional(),
        tipoCarga: exerciseFields.tipoCarga.optional(),
        archivado: z.boolean().optional().describe("true lo oculta de la biblioteca; las rutinas que lo usan no cambian"),
      },
      annotations: { idempotentHint: true },
    },
    ({ ejercicioId, archivado, ...f }) =>
      run(async () => {
        const e = await prisma.exercise.findFirst({ where: { id: ejercicioId, OR: [{ orgId }, { orgId: null }] } });
        if (!e) throw new ToolError(`Ejercicio no encontrado: ${ejercicioId}`);
        if (e.orgId !== orgId) throw new ToolError("Es del catálogo base, compartido por todos los centros: no se puede editar. Crea uno propio con crear_ejercicio_biblioteca.");
        unwrap(
          await updateExercise(ejercicioId, {
            name: f.nombre ?? e.name,
            nameEn: f.nombreEn !== undefined ? f.nombreEn : e.nameEn,
            pattern: f.patron ?? e.pattern,
            loadType: f.tipoCarga ?? e.loadType,
            equipment: f.equipamiento?.map((x) => x.toLowerCase()) ?? e.equipment,
            instructions: f.instrucciones !== undefined ? f.instrucciones : e.instructions,
            videoUrl: f.videoUrl !== undefined ? f.videoUrl : e.videoUrl,
            defaultBlockKey: f.bloqueSugerido !== undefined ? f.bloqueSugerido : e.defaultBlockKey,
            unilateral: f.unilateral ?? e.unilateral,
          }),
        );
        if (archivado !== undefined) await prisma.exercise.update({ where: { id: ejercicioId }, data: { archived: archivado } });
        return { ejercicioId, guardado: true };
      }),
  );
}
