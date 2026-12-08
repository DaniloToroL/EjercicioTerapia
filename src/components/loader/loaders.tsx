import "./loader.css";
import { LOADERS, type LoaderId } from "@/lib/loaders";
import { cn } from "@/lib/utils";

export { DEFAULT_LOADER, LOADERS, type LoaderId, loaderId } from "@/lib/loaders";

/** El dibujo animado de cada opción. */
export function LoaderArt({ id, className }: { id: LoaderId; className?: string }) {
  const svg = { viewBox: "0 0 120 80", "aria-hidden": true, className: cn("ld", `ld-${id}`, className) } as const;
  switch (id) {
    case "barra":
      return (
        <svg {...svg}>
          <ellipse className="shadow" cx="60" cy="74" rx="36" ry="3" fill="currentColor" />
          <g className="lift">
            <rect x="10" y="36" width="100" height="4" rx="2" fill="currentColor" />
            <rect x="20" y="22" width="9" height="32" rx="2" fill="var(--ld-accent)" />
            <rect x="30" y="27" width="5" height="22" rx="1.5" fill="currentColor" />
            <rect x="91" y="22" width="9" height="32" rx="2" fill="var(--ld-accent)" />
            <rect x="85" y="27" width="5" height="22" rx="1.5" fill="currentColor" />
          </g>
        </svg>
      );
    case "discos":
      return (
        <svg {...svg}>
          <rect x="4" y="38" width="112" height="4" rx="2" fill="currentColor" />
          <rect x="40" y="33" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="76" y="33" width="4" height="14" rx="1" fill="currentColor" />
          <rect className="plate l" x="31" y="22" width="8" height="36" rx="2" fill="var(--ld-accent)" />
          <rect className="plate p2 l" x="23" y="26" width="7" height="28" rx="2" fill="currentColor" />
          <rect className="plate p3 l" x="16" y="30" width="6" height="20" rx="1.5" fill="currentColor" opacity="0.7" />
          <rect className="plate r" x="81" y="22" width="8" height="36" rx="2" fill="var(--ld-accent)" />
          <rect className="plate p2 r" x="90" y="26" width="7" height="28" rx="2" fill="currentColor" />
          <rect className="plate p3 r" x="98" y="30" width="6" height="20" rx="1.5" fill="currentColor" opacity="0.7" />
        </svg>
      );
    case "pulso": {
      const d = "M4 44 H32 L38 38 L44 44 H52 L59 12 L67 70 L74 44 H82 L88 36 L94 44 H116";
      const line = { d, pathLength: 100, fill: "none", strokeWidth: 4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
      return (
        <svg {...svg}>
          <path className="base" stroke="currentColor" {...line} />
          <path className="beat" {...line} />
        </svg>
      );
    }
    case "pesa":
      return (
        <svg {...svg}>
          <path className="trail" d="M19 38 A52 52 0 0 0 101 38" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <g className="swing">
            <line x1="60" y1="6" x2="60" y2="36" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
            <path d="M51 47 C51 33 69 33 69 47" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
            <circle cx="60" cy="58" r="14" fill="var(--ld-accent)" />
            <rect x="52" y="67" width="16" height="5" rx="2" fill="var(--ld-accent)" />
            <circle cx="55" cy="53" r="3" fill="#fff" opacity="0.35" />
          </g>
          <circle cx="60" cy="6" r="3" fill="currentColor" />
        </svg>
      );
    case "crono":
      return (
        <svg {...svg}>
          <rect x="54" y="7" width="12" height="5" rx="2" fill="currentColor" />
          <rect x="58" y="11" width="4" height="6" fill="currentColor" />
          <rect x="80" y="14" width="7" height="4" rx="1.5" transform="rotate(45 83.5 16)" fill="currentColor" />
          <circle cx="60" cy="44" r="27" fill="none" stroke="currentColor" strokeWidth="5" opacity="0.15" />
          <circle className="arc" cx="60" cy="44" r="27" pathLength={100} fill="none" strokeWidth="5" transform="rotate(-90 60 44)" />
          <line className="hand" x1="60" y1="44" x2="60" y2="24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <circle cx="60" cy="44" r="3.5" fill="currentColor" />
        </svg>
      );
  }
}

/** Pantalla de carga: dibuja las cinco y el CSS muestra la elegida por el centro (data-loader del layout). */
export function AppLoader() {
  return (
    <div role="status" className="app-loader flex min-h-[55svh] flex-col items-center justify-center gap-3">
      {LOADERS.map((l) => (
        <div key={l.id} className="loader-art" data-v={l.id}>
          <LoaderArt id={l.id} />
        </div>
      ))}
      <span className="text-xs text-muted-foreground">Cargando…</span>
    </div>
  );
}
