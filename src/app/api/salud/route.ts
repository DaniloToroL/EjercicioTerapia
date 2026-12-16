import { ingestHealth } from "@/lib/health-ingest";

/** Pasos y peso desde el Atajo de iOS. Detalle del formato en src/lib/health-ingest.ts. */
export function POST(request: Request) {
  return ingestHealth(request);
}
