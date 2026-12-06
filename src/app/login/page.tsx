import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { safeCallbackUrl } from "@/lib/oauth";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const raw = (await searchParams).callbackUrl;
  // Solo se vuelve a la autorización de agentes; el resto va a la página de inicio según el rol.
  const callbackUrl = safeCallbackUrl(Array.isArray(raw) ? raw[0] : raw);
  const user = await getCurrentUser();
  if (user) redirect(callbackUrl ?? "/");
  return (
    <AuthShell title="Ingresar" description="Usa el email y la contraseña de tu cuenta.">
      <LoginForm callbackUrl={callbackUrl ?? undefined} />
    </AuthShell>
  );
}
