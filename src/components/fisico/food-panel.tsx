"use client";

import { AlertTriangle, ArrowLeft, Barcode, Camera, Loader2, PencilLine, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { addFood, deleteFood, lookupBarcode, searchFoodsLocal, searchFoodsOff, updateFoodGrams } from "@/actions/fisico";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Meal } from "@/generated/prisma/enums";
import type { FoodEntry } from "@/lib/fisico";
import { MEALS } from "@/lib/meals";
import { formatNumber } from "@/lib/metrics";
import type { FoodItem } from "@/lib/nutrition/foods";
import { cn } from "@/lib/utils";

type Item = FoodItem & { lastGrams?: number };

const toNum = (s: string) => {
  const n = Number(s.replace(",", ".").trim());
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};
const str = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

function Macros({ p, c, f, className }: { p: number | null; c: number | null; f: number | null; className?: string }) {
  if (p == null && c == null && f == null) return null;
  const v = (n: number | null) => (n == null ? "–" : formatNumber(n, 1));
  return <span className={cn("text-muted-foreground", className)}>P {v(p)} · C {v(c)} · G {v(f)}</span>;
}

function MealPicker({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {MEALS.map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => onChange(m.key)}
          className={cn("rounded-full border px-3 py-1 text-sm", value === m.key ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** Encabezado de pantalla completa (respeta la muesca del iPhone). */
function PanelHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  return (
    <div className="flex items-center gap-1 border-b px-2 pt-[env(safe-area-inset-top)]">
      {onBack ? (
        <Button variant="ghost" size="icon" aria-label="Volver" onClick={onBack}>
          <ArrowLeft />
        </Button>
      ) : (
        <span className="w-2" />
      )}
      <h2 className="h-12 flex-1 truncate text-base leading-[3rem] font-semibold">{title}</h2>
      <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

// ---------- Elegir cantidad (y valores, si se ingresa a mano o hay que corregir) ----------

function AmountView({
  item,
  date,
  initialMeal,
  entry,
  manual,
  onBack,
  onClose,
  onDone,
}: {
  item: Item;
  date: string;
  initialMeal: Meal;
  entry?: FoodEntry;
  manual?: boolean;
  onBack?: () => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [grams, setGrams] = useState(str(entry?.grams ?? item.lastGrams ?? item.portions[0]?.g ?? 100));
  const [meal, setMeal] = useState<Meal>(entry?.meal ?? initialMeal);
  const [editValues, setEditValues] = useState(!!manual);
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.brand ?? "");
  const [kcal, setKcal] = useState(manual ? "" : str(item.kcal));
  const [protein, setProtein] = useState(str(item.protein));
  const [carbs, setCarbs] = useState(str(item.carbs));
  const [fat, setFat] = useState(str(item.fat));
  const [pending, setPending] = useState(false);

  const g = toNum(grams);
  const k100 = toNum(kcal);
  const total = (v: number | null) => (g != null && v != null ? (v * g) / 100 : null);

  async function save() {
    if (g == null || g <= 0) return void toast.error("Indica los gramos");
    setPending(true);
    const res = entry
      ? await updateFoodGrams({ id: entry.id, grams: g, meal })
      : await addFood({
          date,
          meal,
          ref: editValues && item.ref?.startsWith("usda:") ? null : item.ref,
          name: name.trim(),
          brand: brand.trim() || null,
          grams: g,
          kcal: k100 ?? -1,
          protein: toNum(protein),
          carbs: toNum(carbs),
          fat: toNum(fat),
        });
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(entry ? "Actualizado" : "Agregado");
    onDone();
  }

  async function remove() {
    if (!entry) return;
    setPending(true);
    const res = await deleteFood(entry.id);
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    onDone();
  }

  const source = item.ref?.startsWith("usda:") ? "USDA" : item.ref?.startsWith("off:") ? "Open Food Facts" : "Ingresado a mano";

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title={entry ? "Editar" : manual ? "Alimento a mano" : "Cantidad"} onBack={onBack} onClose={onClose} />
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {editValues && !entry ? (
          <div className="grid gap-2">
            <Input aria-label="Nombre" placeholder="Nombre (ej. Marraqueta)" value={name} onChange={(e) => setName(e.target.value)} />
            <Input aria-label="Marca" placeholder="Marca (opcional)" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
        ) : (
          <div>
            <p className="font-medium">{item.name}</p>
            <p className="text-sm text-muted-foreground">
              {[item.brand, source].filter(Boolean).join(" · ")}
            </p>
          </div>
        )}

        {item.dubious && !editValues && (
          <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Las calorías no calzan con las proteínas, carbohidratos y grasas cargados en Open Food Facts. Revisa la etiqueta y corrige los valores.
            </span>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="food-grams">
            Gramos (o ml)
          </label>
          <div className="flex items-center gap-2">
            <Input id="food-grams" inputMode="decimal" autoFocus={!manual} value={grams} onChange={(e) => setGrams(e.target.value)} className="w-28 text-lg" />
            {total(k100) != null && (
              <span className="text-lg font-semibold tabular-nums">{formatNumber(total(k100)!, 0)} kcal</span>
            )}
          </div>
          <Macros p={total(toNum(protein))} c={total(toNum(carbs))} f={total(toNum(fat))} className="text-sm" />
          {(item.portions.length > 0 || item.lastGrams) && !entry && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {item.lastGrams != null && (
                <button type="button" className="rounded-full border px-3 py-1 text-sm" onClick={() => setGrams(str(item.lastGrams))}>
                  Última vez · {formatNumber(item.lastGrams, 1)} g
                </button>
              )}
              {item.portions.map((p) => (
                <button key={p.label} type="button" className="rounded-full border px-3 py-1 text-sm" onClick={() => setGrams(str(p.g))}>
                  {p.label} · {formatNumber(p.g, 1)} g
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium">Comida</span>
          <MealPicker value={meal} onChange={setMeal} />
        </div>

        {!entry && (
          <div className="space-y-2">
            {!editValues ? (
              <button type="button" className="flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={() => setEditValues(true)}>
                <PencilLine className="size-4" /> Corregir valores por 100 g
              </button>
            ) : (
              <>
                <span className="text-sm font-medium">Valores por 100 g (de la etiqueta)</span>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    ["kcal", kcal, setKcal],
                    ["Proteína g", protein, setProtein],
                    ["Carbos g", carbs, setCarbs],
                    ["Grasa g", fat, setFat],
                  ].map(([label, value, set]) => (
                    <label key={label as string} className="grid gap-1 text-xs text-muted-foreground">
                      {label as string}
                      <Input inputMode="decimal" value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} />
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {entry && (
          <Button variant="outline" size="icon" aria-label="Borrar" disabled={pending} onClick={remove}>
            <Trash2 />
          </Button>
        )}
        <Button className="flex-1" size="lg" disabled={pending || g == null || k100 == null || (!entry && !name.trim())} onClick={save}>
          {pending && <Loader2 className="animate-spin" />}
          {entry ? "Guardar" : "Agregar"}
        </Button>
      </div>
    </div>
  );
}

// ---------- Escáner de código de barras (solo donde el navegador trae BarcodeDetector) ----------

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;
const getDetector = () => (typeof window !== "undefined" ? (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector : undefined);

function CameraScanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop) return;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const detector = new (getDetector()!)({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
        const tick = async () => {
          if (stop) return;
          try {
            const codes = await detector.detect(video);
            if (codes[0]?.rawValue) return onCode(codes[0].rawValue);
          } catch {
            // cuadro sin código: se reintenta
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch {
        setError("No se pudo abrir la cámara. Escribe el número del código.");
      }
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  return <video ref={videoRef} muted playsInline className="aspect-video w-full rounded-md bg-black object-cover" />;
}

function BarcodeBox({ onFound, onManual }: { onFound: (item: Item) => void; onManual: () => void }) {
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(false);
  const [pending, setPending] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const canScan = !!getDetector();

  async function lookup(value: string) {
    setCamera(false);
    setCode(value);
    setPending(true);
    setNotFound(false);
    const res = await lookupBarcode(value);
    setPending(false);
    if (!res.ok) return void toast.error(res.error);
    if (res.data?.item) onFound(res.data.item);
    else setNotFound(true);
  }

  return (
    <div className="space-y-2 rounded-md border p-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) lookup(code.trim());
        }}
      >
        <Input inputMode="numeric" placeholder="Número bajo el código de barras" value={code} onChange={(e) => setCode(e.target.value)} className="min-w-0 flex-1" />
        <Button type="submit" variant="secondary" disabled={pending || !code.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : "Buscar"}
        </Button>
        {canScan && (
          <Button type="button" variant="outline" size="icon" aria-label="Escanear con la cámara" onClick={() => setCamera((c) => !c)}>
            <Camera />
          </Button>
        )}
      </form>
      {camera && <CameraScanner onCode={lookup} />}
      {notFound && (
        <p className="text-sm text-muted-foreground">
          No está en Open Food Facts.{" "}
          <button type="button" className="underline underline-offset-4" onClick={onManual}>
            Agrégalo a mano
          </button>{" "}
          con los valores de la etiqueta.
        </p>
      )}
    </div>
  );
}

// ---------- Búsqueda ----------

function ResultRow({ item, onPick }: { item: Item; onPick: (i: Item) => void }) {
  return (
    <li>
      <button type="button" className="flex w-full items-start gap-3 px-1 py-2.5 text-left" onClick={() => onPick(item)}>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{item.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {item.brand && `${item.brand} · `}
            <Macros p={item.protein} c={item.carbs} f={item.fat} />
          </span>
        </span>
        <span className="shrink-0 text-right text-sm tabular-nums">
          {formatNumber(item.kcal, 0)} kcal
          <span className="block text-xs text-muted-foreground">{item.dubious ? "revisar" : "por 100 g"}</span>
        </span>
      </button>
    </li>
  );
}

function Section({ title, items, onPick }: { title: string; items: Item[]; onPick: (i: Item) => void }) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="pt-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <ul className="divide-y">
        {items.map((i) => (
          <ResultRow key={`${i.ref}|${i.name}`} item={i} onPick={onPick} />
        ))}
      </ul>
    </section>
  );
}

const MANUAL: Item = { ref: null, name: "", brand: null, kcal: 0, protein: null, carbs: null, fat: null, portions: [] };

function SearchView({ onPick, onManual, onClose }: { onPick: (i: Item) => void; onManual: () => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [local, setLocal] = useState<{ q: string; recents: Item[]; basics: Item[] } | null>(null);
  const [off, setOff] = useState<Record<string, { items: Item[]; error?: string }>>({});
  const [barcode, setBarcode] = useState(false);
  const query = q.trim();

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = await searchFoodsLocal(query);
      if (alive) setLocal({ q: query, ...r });
    }, query ? 150 : 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  useEffect(() => {
    if (query.length < 3 || off[query]) return;
    let alive = true;
    const t = setTimeout(async () => {
      const res = await searchFoodsOff(query);
      if (alive) setOff((o) => ({ ...o, [query]: res.ok ? { items: res.data?.items ?? [] } : { items: [], error: res.error } }));
    }, 700);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, off]);

  const offResult = off[query];
  const offLoading = query.length >= 3 && !offResult;

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Agregar alimento" onClose={onClose} />
      <div className="space-y-2 border-b p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus placeholder="Buscar (ej. arroz, pollo, yogur soprole)" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
        </div>
        <div className="flex gap-2">
          <Button type="button" variant={barcode ? "secondary" : "outline"} size="sm" onClick={() => setBarcode((b) => !b)}>
            <Barcode /> Código de barras
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onManual}>
            <PencilLine /> A mano
          </Button>
        </div>
        {barcode && <BarcodeBox onFound={onPick} onManual={onManual} />}
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {local && (
          <>
            <Section title={query ? "Ya usados" : "Recientes"} items={local.recents} onPick={onPick} />
            <Section title="Alimentos básicos" items={local.basics} onPick={onPick} />
          </>
        )}
        {query.length >= 3 && (
          <section>
            <h3 className="flex items-center gap-2 pt-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Productos de marca {offLoading && <Loader2 className="size-3 animate-spin" />}
            </h3>
            {offResult?.error && <p className="py-2 text-sm text-muted-foreground">{offResult.error}</p>}
            {offResult && !offResult.error && !offResult.items.length && <p className="py-2 text-sm text-muted-foreground">Sin resultados.</p>}
            <ul className="divide-y">
              {offResult?.items.map((i) => (
                <ResultRow key={i.ref} item={i} onPick={onPick} />
              ))}
            </ul>
          </section>
        )}
        {local && !query && !local.recents.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">Busca un alimento por nombre o por código de barras.</p>
        )}
        <p className="pt-6 text-xs text-muted-foreground">
          Básicos: USDA FoodData Central. Productos de marca: Open Food Facts (ODbL), datos cargados por usuarios: revisa la etiqueta si algo no calza.
        </p>
      </div>
    </div>
  );
}

/** Pantalla completa para agregar o editar un alimento. */
export function FoodPanel({ date, meal, entry, onClose, onDone }: { date: string; meal: Meal; entry?: FoodEntry; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<{ item: Item; manual?: boolean } | null>(
    entry
      ? {
          item: {
            ref: entry.ref,
            name: entry.name,
            brand: entry.brand,
            kcal: entry.per100.kcal,
            protein: entry.per100.protein,
            carbs: entry.per100.carbs,
            fat: entry.per100.fat,
            portions: [],
          },
        }
      : null,
  );
  if (picked)
    return (
      <AmountView
        item={picked.item}
        manual={picked.manual}
        date={date}
        initialMeal={meal}
        entry={entry}
        onBack={entry ? undefined : () => setPicked(null)}
        onClose={onClose}
        onDone={onDone}
      />
    );
  return <SearchView onPick={(item) => setPicked({ item })} onManual={() => setPicked({ item: MANUAL, manual: true })} onClose={onClose} />;
}
