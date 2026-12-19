"use client";

import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef } from "react";

const LONG_PRESS_MS = 500;
/** Si el dedo se mueve más que esto, es scroll y no un "mantener presionado". */
const MOVE_TOLERANCE_PX = 10;

/**
 * Mantener presionado: llama a `onLongPress` tras medio segundo sin mover el dedo. Un toque corto no hace nada.
 * Con teclado (Enter o espacio sobre el botón) también se activa, para que no dependa de un gesto.
 * El elemento necesita `select-none [-webkit-touch-callout:none]` para que iOS no seleccione el texto.
 */
export function useLongPress(onLongPress: () => void, ms = LONG_PRESS_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const callback = useRef(onLongPress);
  useEffect(() => {
    callback.current = onLongPress;
  });

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cancel();
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        start.current = null;
        navigator.vibrate?.(10);
        callback.current();
      }, ms);
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    // detail 0: lo activó el teclado, no un toque.
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) callback.current();
    },
  };
}
