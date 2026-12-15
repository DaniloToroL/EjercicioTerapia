import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addDaysISO, fromISODate, todayISO } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

/**
 * Pasos del día desde el Atajo de iOS (Apple Salud no tiene API web).
 * POST /api/salud/pasos   Authorization: Bearer <token del atleta>
 * Cuerpo JSON: { "pasos": 8421 }  o  { "pasos": 8421, "fecha": "2026-12-15" }
 * El último envío del día reemplaza al anterior.
 */
const bodySchema = z.object({
  pasos: z.coerce.number().min(0).max(150000),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return Response.json({ error: "Falta el token" }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { healthToken: token }, select: { id: true, active: true } });
  if (!user || !user.active) return Response.json({ error: "Token inválido" }, { status: 401 });

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Envía JSON: { \"pasos\": 1234 }" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "Envía JSON: { \"pasos\": 1234 }" }, { status: 400 });
  const today = todayISO();
  const date = parsed.data.fecha ?? today;
  // Se aceptan los últimos 30 días, por si el Atajo no corrió algún día.
  if (date > today || date < addDaysISO(today, -30)) return Response.json({ error: "Fecha fuera de rango" }, { status: 400 });
  const steps = Math.round(parsed.data.pasos);

  await prisma.dailySteps.upsert({
    where: { athleteId_date: { athleteId: user.id, date: fromISODate(date) } },
    create: { athleteId: user.id, date: fromISODate(date), steps, source: "atajo" },
    update: { steps, source: "atajo" },
  });
  revalidatePath("/atleta/fisico");
  return Response.json({ ok: true, fecha: date, pasos: steps });
}
