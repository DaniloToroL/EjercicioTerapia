import { ingestHealth } from "@/lib/health-ingest";

/** Ruta original de los pasos; los Atajos ya configurados la siguen usando. Acepta lo mismo que /api/salud. */
export function POST(request: Request) {
  return ingestHealth(request);
}
