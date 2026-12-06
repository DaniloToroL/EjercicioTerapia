import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

/**
 * OAuth 2.1 para el servidor MCP: el agente se registra solo (RFC 7591), el entrenador autoriza
 * en /oauth/authorize con código y PKCE S256, y el agente usa el token en /api/mcp.
 */

export const MCP_SCOPE = "rutinas";
export const CODE_TTL_MS = 10 * 60 * 1000;
export const ACCESS_TTL_S = 60 * 60;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** URL pública de la app (NEXTAUTH_URL), o la del request si no está definida. */
export function baseUrl(request?: Request) {
  const env = process.env.NEXTAUTH_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}

export function mcpUrl(request?: Request) {
  return `${baseUrl(request)}/api/mcp`;
}

export function resourceMetadataUrl(request?: Request) {
  return `${baseUrl(request)}/.well-known/oauth-protected-resource/api/mcp`;
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(prefix: string) {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

/** PKCE S256: base64url(sha256(verifier)) debe ser igual al challenge. */
export function verifyPkce(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const computed = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "ws:", "wss:", "ftp:"]);

/**
 * Redirecciones permitidas: https, http solo a localhost (apps de escritorio y CLI) y esquemas
 * propios de apps (cursor://, vscode://).
 */
export function validRedirectUri(uri: string) {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return !BLOCKED_SCHEMES.has(u.protocol);
}

/** Cabeceras CORS: los endpoints OAuth y MCP usan tokens, no cookies, así que se abren a cualquier origen. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export function corsPreflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS_HEADERS, "Cache-Control": "no-store", ...headers } });
}

export function oauthError(error: string, description: string, status = 400) {
  return jsonResponse({ error, error_description: description }, status);
}

/**
 * Emite un token de acceso para un cliente y usuario, con token de refresco salvo que se pida lo
 * contrario (la conexión automática no lleva refresco: Claude pide otro token cuando vence).
 */
export async function issueTokens(clientId: string, userId: string, scope: string, { refresh = true } = {}) {
  await cleanupExpired();
  const access = randomToken("et_at");
  const refreshToken = refresh ? randomToken("et_rt") : null;
  const now = Date.now();
  await prisma.oAuthToken.create({
    data: {
      accessHash: sha256(access),
      refreshHash: refreshToken ? sha256(refreshToken) : null,
      clientId,
      userId,
      scope,
      accessExpiresAt: new Date(now + ACCESS_TTL_S * 1000),
      refreshExpiresAt: refreshToken ? new Date(now + REFRESH_TTL_MS) : null,
    },
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, ...(refreshToken ? { refresh_token: refreshToken } : {}), scope };
}

/** Borra códigos, tokens y aserciones vencidos hace más de un día. */
async function cleanupExpired() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await prisma.oAuthCode.deleteMany({ where: { expiresAt: { lt: dayAgo } } });
  await prisma.oAuthToken.deleteMany({
    where: { OR: [{ refreshExpiresAt: { lt: dayAgo } }, { refreshExpiresAt: null, accessExpiresAt: { lt: dayAgo } }] },
  });
  await prisma.oAuthAssertion.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}

// ---------- Clientes ----------

/**
 * Hosts cuyos documentos de metadatos de cliente (CIMD) se aceptan: el client_id es la URL del
 * documento. Se limita a hosts conocidos para no hacer pedidos a cualquier dirección.
 */
const CIMD_HOSTS = (process.env.OAUTH_CIMD_HOSTS ?? "claude.ai").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
const CIMD_TTL_MS = 60 * 60 * 1000;
const cimdFetched = new Map<string, number>();

export function isCimdClientId(clientId: string) {
  try {
    const u = new URL(clientId);
    return u.protocol === "https:" && u.pathname.length > 1 && !u.hash && !u.username && CIMD_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const cimdSchema = z.object({
  client_id: z.string(),
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(20),
  token_endpoint_auth_method: z.string().optional(),
});

/** Descarga el documento del cliente y lo guarda como cliente registrado. */
async function loadCimdClient(clientId: string) {
  const res = await fetch(clientId, { redirect: "error", signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 64 * 1024) throw new Error("documento demasiado grande");
  const doc = cimdSchema.parse(JSON.parse(text));
  if (doc.client_id !== clientId) throw new Error("client_id del documento no coincide con su URL");
  if ((doc.token_endpoint_auth_method ?? "none") !== "none") throw new Error("solo clientes públicos");
  const redirectUris = doc.redirect_uris.filter(validRedirectUri);
  const data = { name: doc.client_name || new URL(clientId).hostname, redirectUris, authMethod: "none", secretHash: null };
  const client = await prisma.oAuthClient.upsert({ where: { id: clientId }, create: { id: clientId, ...data }, update: data });
  cimdFetched.set(clientId, Date.now());
  return client;
}

/** Cliente por client_id: registrado por DCR, o un documento de metadatos (CIMD) de un host aceptado. */
export async function getClient(clientId: string) {
  if (!isCimdClientId(clientId)) return prisma.oAuthClient.findUnique({ where: { id: clientId } });
  const cached = cimdFetched.get(clientId);
  if (cached && Date.now() - cached < CIMD_TTL_MS) {
    const client = await prisma.oAuthClient.findUnique({ where: { id: clientId } });
    if (client) return client;
  }
  try {
    return await loadCimdClient(clientId);
  } catch (e) {
    console.error("[oauth] documento de cliente", clientId, e instanceof Error ? e.message : e);
    // Si el host no responde, se usa la copia guardada.
    return prisma.oAuthClient.findUnique({ where: { id: clientId } });
  }
}

/** Indicador de recurso (RFC 8707): debe ser este servidor MCP, sin importar barra final, mayúsculas del host o puerto por defecto. */
export function resourceMatches(resource: string, request?: Request) {
  const norm = (value: string) => {
    try {
      const u = new URL(value);
      return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
    } catch {
      return null;
    }
  };
  const r = norm(resource);
  return r != null && (r === norm(mcpUrl(request)) || r === norm(baseUrl(request)));
}

export type McpUser = { id: string; name: string; orgId: string; role: "OWNER" | "COACH" };

/**
 * Usuario dueño del token Bearer del request. Solo entrenadores (OWNER o COACH) activos de un
 * centro activo. Devuelve el motivo si no corresponde.
 */
export async function userFromBearer(request: Request): Promise<{ user: McpUser } | { error: "missing" | "invalid" | "forbidden" }> {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return { error: "missing" };
  const token = await prisma.oAuthToken.findUnique({
    where: { accessHash: sha256(match[1]) },
    select: {
      id: true,
      revokedAt: true,
      accessExpiresAt: true,
      lastUsedAt: true,
      user: { select: { id: true, name: true, orgId: true, role: true, active: true, isSuperadmin: true, org: { select: { active: true } } } },
    },
  });
  if (!token || token.revokedAt || token.accessExpiresAt.getTime() < Date.now()) return { error: "invalid" };
  const u = token.user;
  if (!u.active || (!u.org.active && !u.isSuperadmin)) return { error: "invalid" };
  if (u.role !== "OWNER" && u.role !== "COACH") return { error: "forbidden" };
  // Último uso, a lo más una escritura cada 5 minutos.
  if (!token.lastUsedAt || Date.now() - token.lastUsedAt.getTime() > 5 * 60 * 1000) {
    await prisma.oAuthToken.update({ where: { id: token.id }, data: { lastUsedAt: new Date() } });
  }
  return { user: { id: u.id, name: u.name, orgId: u.orgId, role: u.role } };
}

// Límite simple de registros de clientes por IP (en memoria: un solo servidor).
const registrations = new Map<string, { count: number; first: number }>();

export function registrationAllowed(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const entry = registrations.get(ip);
  const now = Date.now();
  if (!entry || now - entry.first > 60 * 60 * 1000) {
    registrations.set(ip, { count: 1, first: now });
    return true;
  }
  entry.count++;
  return entry.count <= 30;
}

export type AuthorizeParams = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scope: string;
};

/**
 * Valida un pedido de autorización. Si el cliente o la redirección no son válidos no se puede
 * volver al agente y se muestra el error (fatal). Los demás errores se devuelven al agente.
 */
export async function validateAuthorize(
  get: (key: string) => string | null | undefined,
  request?: Request,
): Promise<{ ok: true; params: AuthorizeParams } | { ok: false; fatal: string } | { ok: false; redirect: string }> {
  const clientId = get("client_id");
  if (!clientId) return { ok: false, fatal: "Falta client_id." };
  const client = await getClient(clientId);
  if (!client) return { ok: false, fatal: "El agente no está registrado. Vuelve a conectarlo desde el agente." };
  const requested = get("redirect_uri");
  const redirectUri = requested ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { ok: false, fatal: "La dirección de retorno del agente no coincide con la registrada." };

  const state = get("state") ?? null;
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (state) u.searchParams.set("state", state);
    return { ok: false as const, redirect: u.toString() };
  };
  if (get("response_type") !== "code") return back("unsupported_response_type", "Solo response_type=code");
  const codeChallenge = get("code_challenge");
  if (!codeChallenge || get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9\-_]{43}$/.test(codeChallenge)) {
    return back("invalid_request", "Se requiere PKCE con code_challenge_method=S256");
  }
  const resource = get("resource");
  if (resource && !resourceMatches(resource, request)) {
    return back("invalid_target", "resource no corresponde a este servidor");
  }
  return { ok: true, params: { clientId: client.id, clientName: client.name, redirectUri, state, codeChallenge, scope: MCP_SCOPE } };
}

/** Crea el código de autorización y devuelve la URL de retorno al agente. */
export async function authorizationRedirect(p: AuthorizeParams, userId: string, request?: Request) {
  const code = randomToken("et_code");
  await cleanupExpired();
  await prisma.oAuthCode.create({
    data: {
      codeHash: sha256(code),
      clientId: p.clientId,
      userId,
      redirectUri: p.redirectUri,
      codeChallenge: p.codeChallenge,
      scope: p.scope,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });
  const u = new URL(p.redirectUri);
  u.searchParams.set("code", code);
  if (p.state) u.searchParams.set("state", p.state);
  u.searchParams.set("iss", baseUrl(request));
  return u.toString();
}

export function deniedRedirect(p: AuthorizeParams) {
  const u = new URL(p.redirectUri);
  u.searchParams.set("error", "access_denied");
  if (p.state) u.searchParams.set("state", p.state);
  return u.toString();
}

/** callbackUrl del login: solo la página de autorización de este sitio. */
export function safeCallbackUrl(value: string | null | undefined) {
  if (!value || !value.startsWith("/oauth/authorize")) return null;
  if (value.startsWith("//") || value.includes("\\")) return null;
  return value;
}
