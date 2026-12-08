import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SessionPreview } from "@/components/athlete/session-preview";
import { getSessionView } from "@/lib/athlete-view";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Vista previa" };

export default async function SessionPreviewPage({ params }: PageProps<"/atleta/sesion/[id]/ver">) {
  const user = await requireUser();
  const { id } = await params;
  const view = await getSessionView(id, user.id, user.orgId);
  if (!view) notFound();
  return <SessionPreview view={view} />;
}
