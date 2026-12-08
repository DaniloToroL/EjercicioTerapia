// Animaciones de carga que puede elegir el centro (los dibujos están en components/loader).
export const LOADERS = [
  { id: "barra", name: "Barra", description: "Sube y baja, como un press." },
  { id: "discos", name: "Discos", description: "Se cargan los discos en la barra." },
  { id: "pulso", name: "Pulso", description: "Línea de electrocardiograma." },
  { id: "pesa", name: "Pesa rusa", description: "Swing de lado a lado." },
  { id: "crono", name: "Cronómetro", description: "La aguja gira y llena el anillo." },
] as const;

export type LoaderId = (typeof LOADERS)[number]["id"];
export const DEFAULT_LOADER: LoaderId = "barra";

export function loaderId(value: string | null | undefined): LoaderId {
  return LOADERS.some((l) => l.id === value) ? (value as LoaderId) : DEFAULT_LOADER;
}
