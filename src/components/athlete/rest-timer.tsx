"use client";

import { Timer, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatElapsed } from "@/components/athlete/session-clock";
import { playSound, setSoundEnabled, unlockSound, useSoundEnabled } from "@/lib/sound";

const PRESETS = [90, 120, 180];

function Countdown({ endsAt, onAdd, onStop }: { endsAt: number; onAdd: (sec: number) => void; onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, endsAt - now);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (left === 0) {
      navigator.vibrate?.([200, 100, 200]);
      playSound("rest");
      const t = setTimeout(onStop, 1500);
      return () => clearTimeout(t);
    }
  }, [left, onStop]);

  if (left === 0) {
    return <span className="flex-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">Descanso terminado</span>;
  }
  return (
    <>
      <span className="flex-1 text-sm">
        Descanso <span className="text-base font-semibold tabular-nums">{formatElapsed(left + 999)}</span>
      </span>
      <Button size="sm" variant="outline" className="h-9" onClick={() => onAdd(30)}>
        +30 s
      </Button>
      <Button size="sm" variant="secondary" className="h-9" onClick={onStop}>
        Saltar
      </Button>
    </>
  );
}

/** Barra de descanso fija sobre las pestañas: cuenta regresiva o, si está detenida, accesos para iniciarla. */
export function RestBar({
  endsAt,
  onStart,
  onAdd,
  onStop,
}: {
  endsAt: number | null;
  onStart: (sec: number) => void;
  onAdd: (sec: number) => void;
  onStop: () => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 px-4">
      <div className="mx-auto flex h-14 max-w-lg items-center gap-2 rounded-xl border bg-card/95 px-3 shadow-lg backdrop-blur">
        <Timer className={endsAt ? "size-5 text-emerald-600 dark:text-emerald-400" : "size-5 text-muted-foreground"} />
        {endsAt ? (
          // La clave reinicia el contador con la hora actual cada vez que cambia el fin.
          <Countdown key={endsAt} endsAt={endsAt} onAdd={onAdd} onStop={onStop} />
        ) : (
          <>
            <span className="flex-1 text-sm text-muted-foreground">Descanso</span>
            {PRESETS.map((s) => (
              <Button key={s} size="sm" variant="outline" className="h-9 tabular-nums" onClick={() => onStart(s)}>
                {formatElapsed(s * 1000)}
              </Button>
            ))}
          </>
        )}
        <SoundToggle />
      </div>
    </div>
  );
}

/** Activa o silencia los sonidos de la sesión (fin de bloque, de descanso y del cronómetro). */
function SoundToggle() {
  const on = useSoundEnabled();
  return (
    <Button
      size="icon"
      variant="ghost"
      className="size-9 shrink-0 text-muted-foreground"
      aria-label={on ? "Silenciar sonidos" : "Activar sonidos"}
      aria-pressed={on}
      onClick={() => {
        unlockSound();
        setSoundEnabled(!on);
        if (!on) playSound("block");
      }}
    >
      {on ? <Volume2 /> : <VolumeX />}
    </Button>
  );
}
