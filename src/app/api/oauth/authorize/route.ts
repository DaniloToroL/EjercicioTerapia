import { getCurrentUser, isCoach } from "@/lib/auth";
import { authorizationRedirect, deniedRedirect, validateAuthorize } from "@/lib/oauth";

function seeOther(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

/** Respuesta del formulario de consentimiento de /oauth/authorize. */
export async function POST(request: Request) {
  // El formulario solo se envía desde este mismo sitio.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && origin !== "null" && new URL(origin).host !== host) return new Response("Origen no permitido", { status: 403 });

  const form = await request.formData();
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : null;
  };
  const result = await validateAuthorize(get, request);
  if (!result.ok) return "redirect" in result ? seeOther(result.redirect) : new Response(result.fatal, { status: 400 });

  const user = await getCurrentUser();
  if (!user || !isCoach(user)) return new Response("Inicia sesión con una cuenta de entrenador", { status: 401 });
  if (get("decision") !== "allow") return seeOther(deniedRedirect(result.params));
  return seeOther(await authorizationRedirect(result.params, user.id, request));
}
