import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { getCurrentUser, isCoach } from "@/lib/auth";
import { validateAuthorize } from "@/lib/oauth";

export const metadata: Metadata = { title: "Conectar agente" };

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

/** Pantalla de consentimiento: el entrenador autoriza a un agente a usar el servidor MCP. */
export default async function AuthorizePage({ searchParams }: PageProps<"/oauth/authorize">) {
  const sp = await searchParams;
  const result = await validateAuthorize((k) => first(sp[k]));
  if (!result.ok && "fatal" in result) {
    return (
      <AuthShell title="No se puede conectar" description={result.fatal}>
        <p className="text-sm text-muted-foreground">Cierra esta ventana y vuelve a intentarlo desde el agente.</p>
      </AuthShell>
    );
  }
  if (!result.ok) redirect(result.redirect);

  const user = await getCurrentUser();
  if (!user) {
    const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (v == null ? [] : [[k, first(v) ?? ""]])));
    redirect(`/login?callbackUrl=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);
  }
  if (!isCoach(user)) {
    return (
      <AuthShell title="Solo entrenadores" description="Los agentes se conectan con una cuenta de entrenador.">
        <p className="text-sm text-muted-foreground">Tu cuenta es de atleta. Pídele a tu entrenador que conecte el agente.</p>
      </AuthShell>
    );
  }

  const p = result.params;
  const target = new URL(p.redirectUri);
  return (
    <AuthShell title="Conectar agente" description={`${p.clientName} quiere acceder a tu centro como ${user.name}.`}>
      <div className="space-y-4 text-sm">
        <div>
          <p className="font-medium">Podrá:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Ver atletas, ejercicios, programas y registros de entrenamiento</li>
            <li>Crear programas y agregarles semanas</li>
            <li>Archivar o reactivar programas</li>
          </ul>
        </div>
        <p className="text-muted-foreground">
          Volverá a <span className="font-mono text-foreground">{target.protocol === "https:" || target.protocol === "http:" ? target.host : target.protocol}</span>. Puedes
          desconectarlo en Configuración.
        </p>
        <form method="post" action="/api/oauth/authorize" className="flex gap-2">
          <input type="hidden" name="client_id" value={p.clientId} />
          <input type="hidden" name="redirect_uri" value={p.redirectUri} />
          <input type="hidden" name="response_type" value="code" />
          <input type="hidden" name="code_challenge" value={p.codeChallenge} />
          <input type="hidden" name="code_challenge_method" value="S256" />
          {p.state && <input type="hidden" name="state" value={p.state} />}
          <Button type="submit" name="decision" value="deny" variant="outline" className="flex-1">
            Cancelar
          </Button>
          <Button type="submit" name="decision" value="allow" className="flex-1">
            Autorizar
          </Button>
        </form>
      </div>
    </AuthShell>
  );
}
