import { JWT_BEARER_GRANT } from "@/lib/ema";
import { baseUrl, corsPreflight, jsonResponse, MCP_SCOPE } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/** Metadatos del servidor de autorización (RFC 8414). */
export function GET(request: Request) {
  const base = baseUrl(request);
  return jsonResponse({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    scopes_supported: [MCP_SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token", JWT_BEARER_GRANT],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
}

export const OPTIONS = corsPreflight;
