import { baseUrl, corsPreflight, jsonResponse, MCP_SCOPE, mcpUrl } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** Metadatos del recurso protegido (RFC 9728): dice a los agentes dónde autorizarse para usar /api/mcp. */
export function GET(request: Request) {
  return jsonResponse({
    resource: mcpUrl(request),
    authorization_servers: [baseUrl(request)],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Entrenamiento: rutinas",
  });
}

export const OPTIONS = corsPreflight;
