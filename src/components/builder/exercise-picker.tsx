"use client";

import { Check, Plus, Video } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createExercise, searchExercises, type LibraryExercise } from "@/actions/exercises";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { LoadType, MovementPattern } from "@/generated/prisma/enums";
import { LOAD_TYPE_LABELS, PATTERN_LABELS } from "@/lib/constants";
import { detectVideoProvider } from "@/lib/video";

export function useExerciseSearch(query: string, filters: Parameters<typeof searchExercises>[0] = {}, enabled = true) {
  const [results, setResults] = useState<LibraryExercise[]>([]);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(filters);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await searchExercises({ ...JSON.parse(key), q: query });
        if (!cancelled) setResults(r);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, key, enabled]);
  return { results, loading };
}

const QUICK_LOAD_TYPES: LoadType[] = ["EXTERNAL", "BODYWEIGHT", "TIME", "CONTACTS", "BAND"];

/** Alta rápida de un ejercicio de la biblioteca sin salir del buscador: nombre, video y tipo de carga. */
function QuickCreate({ initialName, onCreated, onCancel }: { initialName: string; onCreated: (ex: LibraryExercise) => void; onCancel: () => void }) {
  const [name, setName] = useState(initialName);
  const [videoUrl, setVideoUrl] = useState("");
  const [loadType, setLoadType] = useState<LoadType>("EXTERNAL");
  const [pattern, setPattern] = useState<MovementPattern>("OTHER");
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createExercise({ name, videoUrl: videoUrl || null, loadType, pattern, equipment: [] });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`«${name.trim()}» quedó en tu biblioteca`);
      onCreated({
        id: res.data!.id,
        name: name.trim(),
        nameEn: null,
        pattern,
        loadType,
        equipment: [],
        videoProvider: videoUrl ? detectVideoProvider(videoUrl) : "NONE",
        videoUrl: videoUrl || null,
        source: "custom",
        defaultBlockKey: null,
      });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t p-3">
      <p className="text-sm font-medium">Nuevo ejercicio</p>
      <div className="space-y-1">
        <Label htmlFor="qc-name">Nombre</Label>
        <Input id="qc-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="space-y-1">
        <Label htmlFor="qc-video">Video (YouTube, Instagram o link), opcional</Label>
        <Input id="qc-video" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://youtube.com/..." inputMode="url" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label>Se mide en</Label>
          <Select value={loadType} onValueChange={(v) => setLoadType(v as LoadType)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUICK_LOAD_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {LOAD_TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Patrón</Label>
          <Select value={pattern} onValueChange={(v) => setPattern(v as MovementPattern)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PATTERN_LABELS) as MovementPattern[]).map((p) => (
                <SelectItem key={p} value={p}>
                  {PATTERN_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || name.trim().length < 2}>
          {pending ? "Creando..." : "Crear y agregar"}
        </Button>
      </div>
    </form>
  );
}

/**
 * Buscador de ejercicios en un diálogo: la alternativa a arrastrar desde la biblioteca.
 * Con `multiple`, queda abierto para agregar varios seguidos; si no existe, se crea ahí mismo.
 */
export function ExercisePicker({
  open,
  onOpenChange,
  onPick,
  title = "Agregar ejercicio",
  multiple = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPick: (exercise: LibraryExercise) => void;
  title?: string;
  multiple?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const { results, loading } = useExerciseSearch(query, { take: 40 }, open);
  const own = results.filter((r) => r.source !== "exercises-dataset");
  const dataset = results.filter((r) => r.source === "exercises-dataset");
  const exact = results.some((r) => r.name.toLowerCase() === query.trim().toLowerCase());

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) {
      setQuery("");
      setAdded([]);
      setCreating(false);
    }
  }

  function pick(ex: LibraryExercise) {
    onPick(ex);
    if (multiple) {
      setAdded((a) => [...a, ex.name]);
      setQuery("");
      setCreating(false);
    } else close(false);
  }

  function item(ex: LibraryExercise) {
    return (
      <CommandItem key={ex.id} value={ex.id} onSelect={() => pick(ex)} className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate">{ex.name}</span>
          {ex.nameEn && ex.nameEn !== ex.name && <span className="block truncate text-xs text-muted-foreground">{ex.nameEn}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {ex.videoProvider !== "NONE" && <Video className="size-3.5 text-muted-foreground" />}
          <Badge variant="outline" className="text-[10px]">
            {PATTERN_LABELS[ex.pattern]}
          </Badge>
        </span>
      </CommandItem>
    );
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={close}
      className="top-[10%]"
      title={title}
      description={multiple ? "Toca varios seguidos; cierra con Listo" : "Busca por nombre, equipamiento o músculo"}
    >
      {multiple && <p className="truncate px-3 pt-3 text-sm font-semibold">{title}</p>}
      <Command shouldFilter={false} className="min-w-0">
        <CommandInput
          placeholder="Buscar ejercicio..."
          value={query}
          onValueChange={(v) => {
            setQuery(v);
            setCreating(false);
          }}
        />
        {creating ? (
          <QuickCreate initialName={query.trim()} onCreated={pick} onCancel={() => setCreating(false)} />
        ) : (
          <CommandList className="max-h-[min(55vh,calc(90vh-12rem))]">
            <CommandEmpty>{loading ? "Buscando..." : "Sin resultados"}</CommandEmpty>
            {own.length > 0 && <CommandGroup heading="Mi biblioteca">{own.map(item)}</CommandGroup>}
            {dataset.length > 0 && <CommandGroup heading="Catálogo base">{dataset.map(item)}</CommandGroup>}
            {query.trim().length >= 2 && !exact && !loading && (
              <CommandGroup heading="¿No está?">
                <CommandItem value="__crear__" onSelect={() => setCreating(true)}>
                  <Plus className="size-4" /> Crear «{query.trim()}» con su video
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        )}
      </Command>
      {multiple && (
        <div className="flex min-w-0 items-center justify-between gap-2 border-t px-3 py-2">
          <p className="min-w-0 truncate text-xs text-muted-foreground" title={added.join(", ")}>
            {added.length === 0 ? (
              "Aún no agregas ejercicios"
            ) : (
              <>
                <Check className="mr-1 inline size-3.5 text-emerald-600" />
                {added.length} agregado{added.length > 1 ? "s" : ""}: {added.join(", ")}
              </>
            )}
          </p>
          <Button size="sm" onClick={() => close(false)}>
            Listo
          </Button>
        </div>
      )}
    </CommandDialog>
  );
}
