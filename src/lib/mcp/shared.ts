import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ActionResult } from "@/actions/auth";
import type { Prisma } from "@/generated/prisma/client";
import { MesocycleGoal } from "@/generated/prisma/enums";
import { runAsAgent } from "@/lib/auth";
import { SESSION_COLOR_ORDER } from "@/lib/constants";
import { parseReps } from "@/lib/metrics";
import { baseUrl, type McpUser } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";

export class ToolError extends Error {}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data ?? { ok: true }, (_k, v) => (v === null ? undefined : v), 1) }] };
}

function fail(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/**
 * Ejecuta la herramienta como el entrenador del token (las acciones del servidor lo reconocen) y convierte
 * los errores esperados en una respuesta de error para el agente.
 */
export function makeRun(user: McpUser) {
  return (fn: () => Promise<unknown>) =>
    runAsAgent(user, async () => {
      try {
        return ok(await fn());
      } catch (e) {
        if (e instanceof ToolError) return fail(e.message);
        console.error("[mcp]", e);
        return fail("Error interno al ejecutar la herramienta.");
      }
    });
}

/** Resultado de una acción del servidor: sus datos, o un error para el agente. */
export function unwrap<T>(res: ActionResult<T>): T | undefined {
  if (!res.ok) throw new ToolError(res.error);
  return res.data;
}

export type Ctx = {
  server: McpServer;
  user: McpUser;
  orgId: string;
  run: ReturnType<typeof makeRun>;
  /** Atleta del centro (o el propio entrenador, que también puede tener programa). */
  athlete: (id: string) => Promise<{ id: string; name: string }>;
  ownProgram: (id: string) => Promise<{ id: string; name: string; athleteId: string | null; active: boolean; isTemplate: boolean }>;
};

export function programUrl(id: string) {
  return `${baseUrl()}/coach/programas/${id}`;
}

export function prescriptionText(p: { sets: number; repsText: string | null; loadKg: number | null; rpeTarget: number | null }) {
  return [`${p.sets}x${p.repsText ?? "?"}`, p.loadKg != null ? `${p.loadKg} kg` : null, p.rpeTarget != null ? `RPE ${p.rpeTarget}` : null].filter(Boolean).join(" ");
}

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD");

// ---------- Contenido de rutina ----------

export const COLORS = ["blue", "green", "red", "black", "violet", "slate"] as const;

export const itemSchema = z.object({
  ejercicioId: z.string().describe("id que entrega buscar_ejercicios"),
  series: z.number().int().min(1).max(20),
  reps: z.string().trim().max(40).optional().describe('Como lo escribe el entrenador: "5", "6 a 8", "30\\"", "20 m"'),
  kg: z.number().min(0).max(1000).optional().describe("Carga en kg; con peso corporal es el lastre. Omitir para que la app la calcule por RPE"),
  rpe: z.number().min(1).max(10).optional().describe("RPE objetivo"),
  porcentaje1RM: z.number().min(1).max(120).optional(),
  tempo: z.string().trim().max(20).optional(),
  descansoSeg: z.number().int().min(0).max(1800).optional(),
  grupo: z.string().trim().max(3).optional().describe("Superserie: A, B, C"),
  notas: z.string().trim().max(500).optional(),
});

export const blockSchema = z.object({
  tipo: z.string().describe("key de listar_bloques, p. ej. primario"),
  titulo: z.string().trim().max(80).optional().describe("Por defecto, el nombre del tipo de bloque"),
  ejercicios: z.array(itemSchema).max(30),
});

export const sessionSchema = z.object({
  dia: z.number().int().min(0).max(6).describe("0 = lunes ... 6 = domingo"),
  nombre: z.string().trim().min(1).max(80),
  color: z.enum(COLORS).optional(),
  notas: z.string().trim().max(1000).optional(),
  bloques: z.array(blockSchema).max(12),
});

export const weekSchema = z.object({
  nombre: z.string().trim().max(80).optional().describe('Por defecto "Semana N"'),
  objetivo: z.string().trim().max(300).optional(),
  repetir: z.number().int().min(1).max(12).optional().describe("Crea esta semana N veces seguidas (por defecto 1)"),
  sesiones: z.array(sessionSchema).max(7),
});

export const mesoSchema = z.object({
  nombre: z.string().trim().min(1).max(80),
  objetivo: z.enum(MesocycleGoal).optional().describe("Por defecto CUSTOM"),
  notas: z.string().trim().max(1000).optional(),
  semanas: z.array(weekSchema).min(1).max(26),
});

export type ItemInput = z.infer<typeof itemSchema>;
export type BlockInput = z.infer<typeof blockSchema>;
export type SessionInput = z.infer<typeof sessionSchema>;
export type MesoInput = z.infer<typeof mesoSchema>;

type BlockTypeRow = { id: string; key: string; name: string };

/** Verifica que existan los ejercicios y tipos de bloque usados; devuelve los tipos por key. */
export async function checkRefs(orgId: string, exerciseIds: string[], blockKeys: string[]) {
  const ids = [...new Set(exerciseIds)];
  const exercises = await prisma.exercise.findMany({
    where: { id: { in: ids }, archived: false, OR: [{ orgId }, { orgId: null }] },
    select: { id: true },
  });
  const found = new Set(exercises.map((e) => e.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) throw new ToolError(`Ejercicios no encontrados: ${missing.join(", ")}. Usa buscar_ejercicios para obtener los ids.`);
  const types = new Map<string, BlockTypeRow>(
    (await prisma.blockType.findMany({ where: { orgId, archived: false }, select: { id: true, key: true, name: true } })).map((t) => [t.key, t]),
  );
  const bad = [...new Set(blockKeys)].filter((k) => !types.has(k));
  if (bad.length) throw new ToolError(`Tipos de bloque desconocidos: ${bad.join(", ")}. Válidos: ${[...types.keys()].join(", ")}.`);
  return types;
}

export function itemData(it: ItemInput, order: number) {
  return {
    order,
    exerciseId: it.ejercicioId,
    group: it.grupo || null,
    sets: it.series,
    repsText: it.reps || null,
    ...parseReps(it.reps),
    loadKg: it.kg ?? null,
    loadPct: it.porcentaje1RM ?? null,
    rpeTarget: it.rpe ?? null,
    tempo: it.tempo || null,
    restSec: it.descansoSeg ?? null,
    notes: it.notas || null,
  };
}

export function blockData(b: BlockInput, order: number, types: Map<string, BlockTypeRow>) {
  const type = types.get(b.tipo)!;
  return {
    order,
    blockTypeId: type.id,
    title: b.titulo || type.name,
    items: { create: b.ejercicios.map((it, i) => itemData(it, i)) },
  } satisfies Prisma.SessionBlockUncheckedCreateWithoutSessionInput;
}

export function sessionData(s: SessionInput, order: number, types: Map<string, BlockTypeRow>) {
  return {
    order,
    weekday: s.dia,
    name: s.nombre,
    color: s.color ?? SESSION_COLOR_ORDER[order % SESSION_COLOR_ORDER.length],
    notes: s.notas ?? null,
    blocks: { create: s.bloques.map((b, i) => blockData(b, i, types)) },
  } satisfies Prisma.TrainingSessionCreateWithoutMicrocycleInput;
}

export const sessionRefs = (sessions: SessionInput[]) => ({
  exerciseIds: sessions.flatMap((s) => s.bloques.flatMap((b) => b.ejercicios.map((e) => e.ejercicioId))),
  blockKeys: sessions.flatMap((s) => s.bloques.map((b) => b.tipo)),
});
