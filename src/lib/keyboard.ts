/**
 * Teclado del teléfono. En iOS, si un campo enfocado desaparece (un diálogo que se cierra) el teclado
 * queda abierto sobre la página, y si se cierra mientras se abre un diálogo, el diálogo queda corrido
 * hacia arriba. Estas funciones cierran el teclado antes de esos cambios.
 */

const NON_TEXT_INPUTS = new Set(["button", "checkbox", "radio", "submit", "reset", "file", "range", "color", "hidden", "image"]);

function isTextField(el: Element | null): el is HTMLElement {
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type);
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** Cierra el teclado si hay un campo de texto enfocado. */
export function closeKeyboard() {
  const el = document.activeElement;
  if (isTextField(el)) el.blur();
}

/**
 * Para onOpenAutoFocus de un diálogo: en pantallas táctiles se enfoca el diálogo y no su primer campo,
 * así abrirlo no abre el teclado. Con mouse y teclado se mantiene el foco en el primer campo.
 */
export function focusContainerOnTouch(e: Event) {
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  e.preventDefault();
  if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus({ preventScroll: true });
}
