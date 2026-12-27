import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { offlineUrls } from "@/lib/offline-urls";

/** Lista de pantallas para guardar en el teléfono (ver src/components/athlete/offline-precache.tsx). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ urls: [] }, { status: 401 });
  return NextResponse.json({ urls: await offlineUrls(user.id) }, { headers: { "Cache-Control": "no-store" } });
}
