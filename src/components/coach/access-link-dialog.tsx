"use client";

import { Link2 } from "lucide-react";
import { AccessLinkCard } from "@/components/coach/access-link-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** El link de acceso del atleta, en un diálogo para no ocupar la ficha. */
export function AccessLinkDialog(props: React.ComponentProps<typeof AccessLinkCard>) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Link2 /> Link de acceso
        </Button>
      </DialogTrigger>
      <DialogContent className="border-0 bg-transparent p-0 shadow-none sm:max-w-xl">
        <DialogTitle className="sr-only">Link de acceso de {props.name}</DialogTitle>
        <AccessLinkCard {...props} />
      </DialogContent>
    </Dialog>
  );
}
