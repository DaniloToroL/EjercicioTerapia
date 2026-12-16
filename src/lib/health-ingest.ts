import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordBodyWeight } from "@/lib/body-weight";
import { addDaysISO, fromISODate, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

// Atajos manda números como texto con coma decimal según el idioma ("76,4") y campos vacíos si no hay datos.
const num = z.preprocess(
  (v) => (v === "" || v == null ? undefined : typeof v === "string" ? Number(v.trim().replace(",", ".")) : v),
  z.number().finite().optional(),
);
// Acepta "2026-12-15" o una fecha ISO con hora ("2026-12-15T08:10:00-03:00"): se toma el día escrito.
const day = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? v.trim()) || undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida: usa AAAA-MM-DD").optional(),
);
const bodySchema = z.object({
  pasos: num,
  fecha: day,
  peso: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.union([z.number(), z.string()]).optional()),
  pesoFecha: day,
  pesoUnidad: z.string().optional(),
});

/**
 * Peso en kg a partir de lo que manda el Atajo: número o texto ("76,4", "76.4 kg", "168 lb", "76400 g").
 * La unidad sale de pesoUnidad, del texto o, si no viene, se asume kg (o gramos si el número solo calza como gramos).
 * Exportada para probarla.
 */
export function parseWeight(raw: number | string, unit?: string): { kg: number } | { error: string } {
  const text = String(raw).trim();
  const m = typeof raw === "number" ? null : text.match(/(\d+(?:[.,]\d+)?)\s*([a-zA-Z]*)/);
  const value = typeof raw === "number" ? raw : m ? Number(m[1].replace(",", ".")) : NaN;
  const u = (unit?.trim() || m?.[2] || "").toLowerCase();
  let kg = value;
  if (/^(lb|libra|pound)/.test(u)) kg = value * 0.45359237;
  else if (/^st/.test(u)) kg = value * 6.35029318;
  else if (/^(g|gr|gramo)/.test(u) || (!u && value >= 20000 && value <= 400000)) kg = value / 1000;
  else if (!u && Number.isInteger(value) && value > 400) {
    // Coma decimal perdida: con el iPhone en inglés y región Chile, Atajos lee "78,6" como 786
    // (o "78,59999999999999" como 78599999999999999). Se repone la coma tras 2 o 3 dígitos si solo una opción es un peso posible.
    const digits = String(value);
    const options = /^\d+$/.test(digits) ? [2, 3].map((n) => Number(`${digits.slice(0, n)}.${digits.slice(n)}`)).filter((v) => v >= 20 && v <= 400) : [];
    if (options.length === 1) kg = options[0];
  }
  kg = Math.round(kg * 10) / 10;
  if (!Number.isFinite(kg) || kg < 20 || kg > 400) {
    return { error: `Peso fuera de rango: llegó ${JSON.stringify(raw)}${unit ? ` con unidad ${JSON.stringify(unit)}` : ""}. Envía el Valor de la muestra de peso, en kg.` };
  }
  return { kg };
}

const USAGE = 'Envía JSON con "pasos" y/o "peso" (y "pesoFecha": "AAAA-MM-DD")';

/**
 * Datos de Apple Salud enviados por el Atajo de iOS (Salud no tiene API web).
 * POST con Authorization: Bearer <token del atleta> y cuerpo JSON:
 *   pasos       pasos del día (el último envío del día reemplaza al anterior)
 *   fecha       día de los pasos, por defecto hoy; hasta 30 días atrás
 *   peso        último peso registrado en Salud (por ejemplo, desde la balanza vía Huawei Health)
 *   pesoFecha   día de ese pesaje, hasta 1 año atrás; si falta, se rechaza el peso para no fechar mal un pesaje antiguo
 *   pesoUnidad  "kg" (por defecto), "lb", "g" o "st"; también sirve si viene en el texto del peso ("76,4 kg")
 */
export async function ingestHealth(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return Response.json({ error: "Falta el token" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { healthToken: token }, select: { id: true, active: true } });
  if (!user || !user.active) return Response.json({ error: "Token inválido" }, { status: 401 });

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: USAGE }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { pasos, fecha, peso, pesoFecha, pesoUnidad } = parsed.data;
  if (pasos == null && peso == null) return Response.json({ error: USAGE }, { status: 400 });

  const today = todayISO();
  const out: { ok: true; pasos?: { fecha: string; pasos: number }; peso?: { fecha: string; kg: number } } = { ok: true };

  if (pasos != null) {
    const date = fecha ?? today;
    if (pasos < 0 || pasos > 150000) return Response.json({ error: "Pasos fuera de rango" }, { status: 400 });
    // Se aceptan los últimos 30 días, por si el Atajo no corrió algún día.
    if (date > today || date < addDaysISO(today, -30)) return Response.json({ error: "Fecha de los pasos fuera de rango" }, { status: 400 });
    const steps = Math.round(pasos);
    await prisma.dailySteps.upsert({
      where: { athleteId_date: { athleteId: user.id, date: fromISODate(date) } },
      create: { athleteId: user.id, date: fromISODate(date), steps, source: "atajo" },
      update: { steps, source: "atajo" },
    });
    out.pasos = { fecha: date, pasos: steps };
  }

  if (peso != null) {
    if (!pesoFecha) return Response.json({ error: 'Falta "pesoFecha" (AAAA-MM-DD) del pesaje' }, { status: 400 });
    if (pesoFecha > today || pesoFecha < addDaysISO(today, -365)) return Response.json({ error: `Fecha del peso fuera de rango: ${pesoFecha}` }, { status: 400 });
    const w = parseWeight(peso, pesoUnidad);
    if ("error" in w) return Response.json({ error: w.error }, { status: 400 });
    const { kg } = w;
    await recordBodyWeight(user.id, kg, pesoFecha);
    out.peso = { fecha: pesoFecha, kg };
    revalidatePath("/atleta/progreso");
    revalidatePath(`/coach/atletas/${user.id}`);
  }

  revalidatePath("/atleta/fisico");
  return Response.json(out);
}
