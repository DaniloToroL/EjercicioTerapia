/** Estado de una sesión programada, con los colores que usan la agenda y la ficha del atleta. */
export type SessionStatus = "done" | "in-progress" | "missed" | "pending";

export const SESSION_STATUS: Record<SessionStatus, { label: string; chip: string; dot: string }> = {
  done: { label: "Hecha", chip: "bg-emerald-50 border-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800", dot: "bg-emerald-500" },
  "in-progress": { label: "En curso", chip: "bg-amber-50 border-amber-300 dark:bg-amber-950/40 dark:border-amber-800", dot: "bg-amber-500" },
  missed: { label: "No registrada", chip: "bg-rose-50 border-rose-200 opacity-75 dark:bg-rose-950/30 dark:border-rose-900", dot: "bg-rose-400" },
  pending: { label: "Por hacer", chip: "bg-card border-border", dot: "bg-muted-foreground/30" },
};

export function sessionStatus(log: { completedAt: Date | null } | undefined | null, date: string, today: string): SessionStatus {
  return log?.completedAt ? "done" : log ? "in-progress" : date < today ? "missed" : "pending";
}
