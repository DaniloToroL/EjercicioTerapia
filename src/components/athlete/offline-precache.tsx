"use client";

import { useEffect } from "react";

const LAST_KEY = "entrenamiento:offline-precache";
/** Cada cuánto se vuelven a descargar las sesiones, para recoger cambios del entrenador. */
const EVERY_MS = 20 * 60 * 1000;

/**
 * Pide al service worker (public/sw.js) que guarde en el teléfono las pestañas y las sesiones de los
 * próximos días, para verlas sin señal. Corre con señal, al abrir la app y al volver a ella.
 */
export function OfflinePrecache() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let busy = false;

    async function run() {
      if (busy || !navigator.onLine || document.visibilityState !== "visible") return;
      if (Date.now() - Number(localStorage.getItem(LAST_KEY) ?? 0) < EVERY_MS) return;
      busy = true;
      try {
        const reg = await navigator.serviceWorker.ready;
        const res = await fetch("/api/offline", { cache: "no-store" });
        if (!res.ok) return;
        const { urls } = (await res.json()) as { urls: string[] };
        reg.active?.postMessage({ type: "precache", urls });
        localStorage.setItem(LAST_KEY, String(Date.now()));
      } catch {
        // sin señal: se intenta de nuevo al volver la conexión
      } finally {
        busy = false;
      }
    }

    // Después de que la pantalla actual terminó de cargar.
    const first = setTimeout(run, 3000);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearTimeout(first);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, []);
  return null;
}

/** Borra las pantallas guardadas (al cerrar sesión, para que no queden en un teléfono compartido). */
export async function clearOfflineCopies() {
  localStorage.removeItem(LAST_KEY);
  if (typeof caches === "undefined") return;
  const keys = await caches.keys().catch(() => [] as string[]);
  await Promise.all(keys.filter((k) => k.startsWith("entrenamiento")).map((k) => caches.delete(k).catch(() => false)));
}
