import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@/lib/mcp/server";
import { CORS_HEADERS, corsPreflight, MCP_SCOPE, resourceMetadataUrl, userFromBearer } from "@/lib/oauth";

/**
 * Servidor MCP (Streamable HTTP, sin estado): cada request crea su servidor con el usuario del token.
 * Sin token válido responde 401 con la dirección de los metadatos OAuth, y el agente inicia la autorización.
 */
export async function POST(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    const challenge =
      auth.error === "forbidden"
        ? `Bearer error="insufficient_scope", scope="${MCP_SCOPE}", resource_metadata="${resourceMetadataUrl(request)}"`
        : `Bearer${auth.error === "invalid" ? ' error="invalid_token",' : ""} resource_metadata="${resourceMetadataUrl(request)}"`;
    return Response.json(
      { error: auth.error === "forbidden" ? "Solo cuentas de entrenador" : "No autorizado" },
      { status: auth.error === "forbidden" ? 403 : 401, headers: { ...CORS_HEADERS, "WWW-Authenticate": challenge } },
    );
  }

  const server = createMcpServer(auth.user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Sin sesiones ni flujo de eventos: solo POST. */
function notAllowed() {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Método no permitido" }, id: null },
    { status: 405, headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS" } },
  );
}

export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = corsPreflight;
