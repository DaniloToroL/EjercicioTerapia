import { JWT_BEARER_GRANT, verifyIdentityAssertion } from "@/lib/ema";
import { prisma } from "@/lib/prisma";
import { corsPreflight, getClient, issueTokens, jsonResponse, MCP_SCOPE, oauthError, safeEqualHex, sha256, verifyPkce } from "@/lib/oauth";

async function readParams(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await request.text());
}

function basicCredentials(request: Request) {
  const m = (request.headers.get("authorization") ?? "").match(/^Basic\s+(\S+)$/i);
  if (!m) return null;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const i = decoded.indexOf(":");
  if (i < 0) return null;
  return { id: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
}

function invalidClient() {
  return jsonResponse({ error: "invalid_client", error_description: "Cliente no válido" }, 401, { "WWW-Authenticate": 'Basic realm="oauth"' });
}

async function activeCoach(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { active: true, role: true } });
  return !!u?.active && (u.role === "OWNER" || u.role === "COACH");
}

/** Canje de código (con PKCE), renovación de tokens y conexión automática (aserción de identidad de Claude). */
export async function POST(request: Request) {
  const params = await readParams(request);
  const basic = basicCredentials(request);
  const clientId = basic?.id ?? params.get("client_id");
  const secret = basic?.secret ?? params.get("client_secret");
  if (!clientId) return invalidClient();
  const client = await getClient(clientId);
  if (!client) return invalidClient();
  if (client.secretHash && (!secret || !safeEqualHex(sha256(secret), client.secretHash))) return invalidClient();

  const grant = params.get("grant_type");

  if (grant === "authorization_code") {
    const code = params.get("code");
    const verifier = params.get("code_verifier");
    if (!code || !verifier) return oauthError("invalid_request", "Faltan code o code_verifier");
    const rec = await prisma.oAuthCode.findUnique({ where: { codeHash: sha256(code) } });
    if (!rec || rec.clientId !== client.id) return oauthError("invalid_grant", "Código no válido");
    // Un solo uso, también con dos canjes simultáneos.
    const used = await prisma.oAuthCode.updateMany({ where: { id: rec.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) return oauthError("invalid_grant", "El código ya se usó");
    if (rec.expiresAt.getTime() < Date.now()) return oauthError("invalid_grant", "El código venció");
    const redirectUri = params.get("redirect_uri");
    if (redirectUri && redirectUri !== rec.redirectUri) return oauthError("invalid_grant", "redirect_uri no coincide");
    if (!verifyPkce(verifier, rec.codeChallenge)) return oauthError("invalid_grant", "code_verifier no válido");
    if (!(await activeCoach(rec.userId))) return oauthError("invalid_grant", "La cuenta ya no tiene acceso");
    return jsonResponse(await issueTokens(client.id, rec.userId, rec.scope));
  }

  if (grant === "refresh_token") {
    const refresh = params.get("refresh_token");
    if (!refresh) return oauthError("invalid_request", "Falta refresh_token");
    const tok = await prisma.oAuthToken.findUnique({ where: { refreshHash: sha256(refresh) } });
    if (!tok || tok.clientId !== client.id || tok.revokedAt) return oauthError("invalid_grant", "Token de refresco no válido");
    if (!tok.refreshExpiresAt || tok.refreshExpiresAt.getTime() < Date.now()) return oauthError("invalid_grant", "Token de refresco vencido");
    // Rotación: el token de refresco se usa una sola vez y se reemplaza por uno nuevo.
    const revoked = await prisma.oAuthToken.updateMany({ where: { id: tok.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (revoked.count !== 1) return oauthError("invalid_grant", "Token de refresco ya usado");
    if (!(await activeCoach(tok.userId))) return oauthError("invalid_grant", "La cuenta ya no tiene acceso");
    return jsonResponse(await issueTokens(client.id, tok.userId, tok.scope || MCP_SCOPE));
  }

  if (grant === JWT_BEARER_GRANT) {
    const assertion = params.get("assertion");
    if (!assertion) return oauthError("invalid_request", "Falta assertion");
    const result = await verifyIdentityAssertion(assertion, client.id, params.get("resource"), request);
    if ("error" in result) return oauthError(result.error, result.description);
    // Sin token de refresco: cuando vence, Claude pide otro con una aserción nueva.
    return jsonResponse(await issueTokens(client.id, result.userId, MCP_SCOPE, { refresh: false }));
  }

  return oauthError("unsupported_grant_type", "grant_type no soportado");
}

export const OPTIONS = corsPreflight;
