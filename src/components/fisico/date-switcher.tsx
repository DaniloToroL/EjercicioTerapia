import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { addDaysISO, formatDateCompact } from "@/lib/dates";

/** Cambia de día en una vista de Físico (?fecha=); no deja pasar de hoy. */
export function DateSwitcher({ basePath, date, today }: { basePath: string; date: string; today: string }) {
  const isToday = date === today;
  const href = (d: string) => (d === today ? basePath : `${basePath}?fecha=${d}`);
  return (
    <div className="flex items-center">
      <Button asChild variant="ghost" size="icon" aria-label="Día anterior">
        <Link href={href(addDaysISO(date, -1))}>
          <ChevronLeft />
        </Link>
      </Button>
      <Link href={basePath} className="min-w-24 text-center text-sm font-medium">
        {isToday ? "Hoy" : formatDateCompact(date)}
      </Link>
      {isToday ? (
        <Button variant="ghost" size="icon" disabled aria-label="Día siguiente">
          <ChevronRight />
        </Button>
      ) : (
        <Button asChild variant="ghost" size="icon" aria-label="Día siguiente">
          <Link href={href(addDaysISO(date, 1))}>
            <ChevronRight />
          </Link>
        </Button>
      )}
    </div>
  );
}

/** Fecha válida de ?fecha= (no futura), o hoy. */
export function pickDate(raw: string | string[] | undefined, today: string) {
  return typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today ? raw : today;
}
