import { randomBytes } from "crypto";
import { z } from "zod";
import { JWT_BEARER_GRANT } from "@/lib/ema";
import { prisma } from "@/lib/prisma";
import { corsPreflight, jsonResponse, oauthError, registrationAllowed, sha256, validRedirectUri } from "@/lib/oauth";

const schema = z.object({
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
  client_name: z.string().trim().max(100).optional(),
  token_endpoint_auth_method: z.enum(["none", "client_secret_post", "client_secret_basic"]).optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

/** Registro dinámico de clientes (RFC 7591): cada agente se registra solo antes de pedir autorización. */
export async function POST(request: Request) {
  if (!registrationAllowed(request)) return oauthError("invalid_client_metadata", "Demasiados registros, intenta más tarde", 429);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return oauthError("invalid_client_metadata", "El cuerpo debe ser JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return oauthError("invalid_client_metadata", parsed.error.issues[0].message);
  const d = parsed.data;
  const bad = d.redirect_uris.find((u) => !validRedirectUri(u));
  if (bad) return oauthError("invalid_redirect_uri", `redirect_uri no permitida: ${bad}`);
  const grants = ["authorization_code", "refresh_token", JWT_BEARER_GRANT];
  if (d.grant_types?.some((g) => !grants.includes(g))) {
    return oauthError("invalid_client_metadata", `Solo se aceptan ${grants.join(", ")}`);
  }
  if (d.response_types?.some((r) => r !== "code")) return oauthError("invalid_client_metadata", "Solo se acepta response_type code");

  const authMethod = d.token_endpoint_auth_method ?? "none";
  const secret = authMethod === "none" ? null : randomBytes(32).toString("base64url");
  const client = await prisma.oAuthClient.create({
    data: { name: d.client_name || "Agente sin nombre", redirectUris: d.redirect_uris, authMethod, secretHash: secret ? sha256(secret) : null },
  });
  return jsonResponse(
    {
      client_id: client.id,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: authMethod,
      grant_types: d.grant_types ?? ["authorization_code", "refresh_token"],
      response_types: ["code"],
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    },
    201,
  );
}

export const OPTIONS = corsPreflight;
