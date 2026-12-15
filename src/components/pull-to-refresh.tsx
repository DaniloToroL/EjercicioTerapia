"use client";

import { ArrowDown, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";

// Recorrido del indicador (px) para recargar y tope; el dedo recorre el doble.
const THRESHOLD = 64;
const MAX = 96;
const MIN_SPIN_MS = 500;

/** Un elemento con scroll propio que no está arriba del todo: el gesto es suyo, no de la página. */
function scrolledAncestor(el: Element | null) {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.scrollTop > 0) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === "auto" || oy === "scroll") return true;
    }
  }
  return false;
}

/**
 * Deslizar hacia abajo desde arriba de la página la recarga (router.refresh: datos nuevos del servidor
 * sin perder lo que el usuario tiene a medio escribir). Solo con pantalla táctil; en una app instalada
 * el sistema no ofrece este gesto.
 */
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, startTransition] = useTransition();
  const startedAt = useRef(0);
  const gesture = useRef<{ x: number; y: number; active: boolean; decided: boolean } | null>(null);
  const pullRef = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.overscrollBehaviorY;
    // Sin el rebote ni la recarga nativa del navegador: el gesto lo maneja este componente.
    root.style.overscrollBehaviorY = "none";

    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };

    const onStart = (e: TouchEvent) => {
      gesture.current = null;
      if (busy.current || e.touches.length !== 1 || window.scrollY > 0) return;
      const target = e.target as Element | null;
      if (target?.closest("[role=dialog], [data-no-pull-refresh]") || scrolledAncestor(target)) return;
      const t = e.touches[0];
      gesture.current = { x: t.clientX, y: t.clientY, active: false, decided: false };
    };

    const onMove = (e: TouchEvent) => {
      const g = gesture.current;
      if (!g || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (!g.decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        g.decided = true;
        g.active = dy > 0 && Math.abs(dy) > Math.abs(dx) && window.scrollY <= 0;
        if (!g.active) {
          gesture.current = null;
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      set(Math.min(MAX, Math.max(0, dy * 0.5)));
    };

    const onEnd = () => {
      const g = gesture.current;
      gesture.current = null;
      if (!g?.active) return;
      if (pullRef.current >= THRESHOLD) {
        busy.current = true;
        startedAt.current = Date.now();
        set(THRESHOLD);
        setRefreshing(true);
        startTransition(() => router.refresh());
      } else {
        set(0);
      }
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      root.style.overscrollBehaviorY = prev;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  // Al terminar la recarga (con un giro mínimo para que se note), el indicador vuelve a esconderse.
  useEffect(() => {
    if (!refreshing || pending) return;
    const wait = Math.max(0, MIN_SPIN_MS - (Date.now() - startedAt.current));
    const id = window.setTimeout(() => {
      setRefreshing(false);
      pullRef.current = 0;
      setPull(0);
      busy.current = false;
    }, wait);
    return () => window.clearTimeout(id);
  }, [refreshing, pending]);

  const progress = Math.min(1, pull / THRESHOLD);
  const dragging = pull > 0 && !refreshing;

  return (
    <div
      aria-hidden={!refreshing}
      role="status"
      aria-label={refreshing ? "Recargando" : undefined}
      className={cn(
        "pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 flex justify-center",
        !dragging && "transition-transform duration-200 ease-out",
      )}
      style={{ transform: `translateY(${pull - 44}px)`, opacity: pull > 0 ? 1 : 0 }}
    >
      <div className="flex size-9 items-center justify-center rounded-full border bg-background shadow-md">
        {refreshing ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <ArrowDown
            className={cn("size-4 transition-transform duration-150", progress >= 1 ? "rotate-180 text-primary" : "text-muted-foreground")}
            style={{ opacity: 0.4 + progress * 0.6 }}
          />
        )}
      </div>
    </div>
  );
}
