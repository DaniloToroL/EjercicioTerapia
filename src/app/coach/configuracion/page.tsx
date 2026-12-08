import type { Metadata } from "next";
import { PageHeader } from "@/components/app-nav";
import { LoaderPicker } from "@/components/loader/loader-picker";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireCoach } from "@/lib/auth";
import { APP_TIMEZONE } from "@/lib/dates";
import { loaderId } from "@/lib/loaders";
import { parseThresholds } from "@/lib/metrics";
import { mcpUrl } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";
import { AgentsList, BlockTypesForm, EmaIssuersForm, OrgNameForm, ThresholdsForm, type ConnectedAgent } from "./settings-forms";

export const metadata: Metadata = { title: "Configuración" };

const dateTime = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: APP_TIMEZONE });

export default async function SettingsPage() {
  const coach = await requireCoach();
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: coach.orgId },
    include: { blockTypes: { orderBy: { order: "asc" }, select: { id: true, name: true, archived: true } } },
  });
  const tokens = await prisma.oAuthToken.findMany({
    where: {
      userId: coach.id,
      revokedAt: null,
      // Con refresco mientras este no venza; los de conexión automática (sin refresco) mientras valga el acceso.
      OR: [{ refreshExpiresAt: { gt: new Date() } }, { refreshExpiresAt: null, accessExpiresAt: { gt: new Date() } }],
    },
    orderBy: { createdAt: "desc" },
    select: { clientId: true, lastUsedAt: true, createdAt: true, client: { select: { name: true } } },
  });
  // Un agente puede tener varios tokens vigentes (una autorización por dispositivo): se muestra el último uso.
  const agents = new Map<string, ConnectedAgent>();
  const lastUse = new Map<string, Date>();
  for (const t of tokens) {
    const at = t.lastUsedAt ?? t.createdAt;
    const prev = lastUse.get(t.clientId);
    if (prev && prev >= at) continue;
    lastUse.set(t.clientId, at);
    agents.set(t.clientId, { clientId: t.clientId, name: t.client.name, lastUsed: t.lastUsedAt ? dateTime.format(t.lastUsedAt) : null });
  }

  return (
    <div className="max-w-3xl space-y-6 p-4 md:p-8">
      <PageHeader title="Configuración" />
      <Card>
        <CardHeader>
          <CardTitle>Centro o equipo</CardTitle>
        </CardHeader>
        <CardContent>
          <OrgNameForm name={org.name} canEdit={coach.role === "OWNER"} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Umbrales de regeneración</CardTitle>
          <CardDescription>
            El check-in suma seis ítems de 1 a 7 (total 6 a 42, más bajo es mejor). Cada tramo define el mensaje que ve el atleta antes de entrenar. Los tramos
            regular y deficiente generan una alerta en tu tablero.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ThresholdsForm initial={parseThresholds(org.wellnessThresholds)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Animación de carga</CardTitle>
          <CardDescription>Se ve mientras carga una pantalla, en la app del atleta y en este panel. Toca la que quieras usar.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoaderPicker current={loaderId(org.loader)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Tipos de bloque</CardTitle>
          <CardDescription>
            Aparecen al agregar bloques en el constructor. Los días nuevos se crean con Construcción de movimiento, Calentamiento, Pliometría, Primario,
            Secundario y Variabilidad.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BlockTypesForm types={org.blockTypes} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Agentes (MCP)</CardTitle>
          <CardDescription>
            Conecta un agente de IA (Claude, ChatGPT, Cursor) para que vea atletas y registros y cargue programas. Agrega la dirección como conector
            personalizado; el agente te pedirá autorizar con tu cuenta.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AgentsList mcpUrl={mcpUrl()} agents={[...agents.values()]} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Conexión automática desde Claude</CardTitle>
          <CardDescription>
            Con la conexión automática de Claude para organizaciones (Enterprise Managed Auth), los entrenadores de este centro quedan conectados sin
            iniciar sesión: Claude firma su identidad y la app los reconoce por su email. Pega aquí la Issuer URL que muestra Claude al activarla. Para
            cortarla, borra la URL y guarda.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmaIssuersForm issuers={org.emaIssuers} tenantId={org.id} canEdit={coach.role === "OWNER"} />
        </CardContent>
      </Card>
    </div>
  );
}
