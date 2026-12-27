"use client";

import { Video } from "lucide-react";
import { useState } from "react";
import type { VideoProvider } from "@/generated/prisma/enums";
import { VideoPlayer } from "@/components/video-player";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Nombre del ejercicio; si tiene video, en azul y al tocarlo se abre el video (como los links de la planilla). */
export function ExerciseVideoButton({
  name,
  provider,
  url,
  instructions,
  className,
}: {
  name: string;
  provider: VideoProvider;
  url: string | null;
  instructions?: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const hasVideo = provider !== "NONE" && !!url;
  if (!hasVideo) return <span className={className}>{name}</span>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn("text-left text-blue-700 hover:underline dark:text-blue-400", className)} title={`Ver video: ${name}`}>
        <Video className="mr-1 inline size-3.5 align-[-2px]" />
        {name}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
          </DialogHeader>
          <VideoPlayer provider={provider} url={url} title={name} autoLoad />
          {instructions && <p className="text-sm text-muted-foreground">{instructions}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
