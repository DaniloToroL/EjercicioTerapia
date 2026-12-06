import "server-only";
import { createRemoteJWKSet, decodeJwt, errors, jwtVerify, type JWTPayload } from "jose";
import { baseUrl, resourceMatches } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";

/**
 * Conexión automática de agentes (Enterprise Managed Auth de Claude): Claude firma una aserción de
 * identidad (ID-JAG) y la canjea en el endpoint de token con el grant jwt-bearer (RFC 7523).
 * Validación según https://claude.com/docs/connectors/building/enterprise-managed-auth
 */

export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const CLOCK_SKEW_S = 60;

type Failure = { error: "invalid_grant" | "invalid_target" | "access_denied"; description: string };

// Llaves por emisor: la URL del JWKS sale de su documento de descubrimiento y se relee cada hora.
const keySets = new Map<string, { jwks: ReturnType<typeof createRemoteJWKSet>; at: number }>();

async function issuerKeys(iss: string) {
  const cached = keySets.get(iss);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.jwks;
  const res = await fetch(`${iss}/.well-known/openid-configuration`, { redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`descubrimiento del emisor: HTTP ${res.status}`);
  const doc = (await res.json()) as { issuer?: unknown; jwks_uri?: unknown };
  if (doc.issuer !== iss) throw new Error("el issuer del documento no coincide");
  if (typeof doc.jwks_uri !== "string" || !doc.jwks_uri.startsWith("https://")) throw new Error("jwks_uri no válido");
  const jwks = createRemoteJWKSet(new URL(doc.jwks_uri), { timeoutDuration: 5000 });
  keySets.set(iss, { jwks, at: Date.now() });
  return jwks;
}

/** Valida la aserción y devuelve el entrenador al que corresponde. */
export async function verifyIdentityAssertion(
  assertion: string,
  clientId: string,
  resource: string | null,
  request: Request,
): Promise<{ userId: string } | Failure> {
  const fail = (description: string, error: Failure["error"] = "invalid_grant"): Failure => ({ error, description });

  // 0 y 1. Emisor registrado por exactamente un centro (URL completa) y, si viene, su tenant.
  let unverified: JWTPayload & { aud_tenant?: unknown };
  try {
    unverified = decodeJwt(assertion);
  } catch {
    return fail("La aserción no es un JWT");
  }
  const iss = unverified.iss;
  if (typeof iss !== "string" || !iss.startsWith("https://")) return fail("Falta iss o no es https");
  const orgs = await prisma.organization.findMany({ where: { emaIssuers: { has: iss }, active: true }, select: { id: true } });
  const tenant = typeof unverified.aud_tenant === "string" ? unverified.aud_tenant : null;
  const matches = tenant ? orgs.filter((o) => o.id === tenant) : orgs;
  if (matches.length !== 1) return fail(`El emisor ${iss} no está registrado en ningún centro (Configuración, Conexión automática desde Claude)`);
  const orgId = matches[0].id;

  // 2 a 8. Llaves del emisor, firma ES256/RS256, typ, audiencia, tiempos.
  let payload: JWTPayload & { client_id?: unknown; email?: unknown };
  try {
    const result = await jwtVerify(assertion, await issuerKeys(iss), {
      issuer: iss,
      audience: baseUrl(request),
      algorithms: ["ES256", "RS256"],
      typ: "oauth-id-jag+jwt",
      clockTolerance: CLOCK_SKEW_S,
      requiredClaims: ["sub", "jti", "exp", "iat"],
    });
    payload = result.payload;
  } catch (e) {
    if (e instanceof errors.JOSEError) return fail(`Aserción no válida: ${e.message}`);
    console.error("[ema]", e);
    return fail("No se pudieron obtener las llaves del emisor");
  }
  if (Array.isArray(payload.aud) && payload.aud.length !== 1) return fail("aud debe tener un solo valor");
  if (payload.client_id !== clientId) return fail("client_id de la aserción no coincide con el del pedido");
  const now = Math.floor(Date.now() / 1000);
  if (payload.iat! > now + CLOCK_SKEW_S) return fail("iat está en el futuro");

  // 9. Cada jti se acepta una sola vez por emisor.
  const jti = String(payload.jti);
  try {
    await prisma.oAuthAssertion.create({ data: { issuer: iss, jti, expiresAt: new Date((payload.exp! + CLOCK_SKEW_S) * 1000) } });
  } catch {
    return fail("La aserción ya se usó");
  }

  // 10. Recurso: este servidor MCP.
  if (resource && !resourceMatches(resource, request)) return fail("resource no corresponde a este servidor", "invalid_target");

  // Usuario: por email completo, sin distinguir mayúsculas, dentro del centro que registró el emisor.
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  if (!email) return fail("La aserción no trae email", "access_denied");
  const user = await prisma.user.findFirst({
    where: { orgId, email: { equals: email, mode: "insensitive" } },
    select: { id: true, active: true, role: true },
  });
  if (!user || !user.active) return fail(`${email} no tiene una cuenta activa en este centro`, "access_denied");
  if (user.role !== "OWNER" && user.role !== "COACH") return fail(`${email} no es entrenador`, "access_denied");
  return { userId: user.id };
}
