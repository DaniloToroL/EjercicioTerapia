import "server-only";
import basicos from "@/lib/nutrition/usda-basicos.json";

export type FoodPortion = { label: string; g: number };

/** Alimento con sus valores por 100 g. */
export type FoodItem = {
  ref: string | null; // "usda:<fdcId>", "off:<código>" o null (a mano)
  name: string;
  brand: string | null;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  portions: FoodPortion[];
  /** Las calorías no cuadran con los macros: dato probablemente mal cargado en la fuente. */
  dubious?: boolean;
};

type Basic = { id: string; name: string; kcal: number; protein: number; carbs: number; fat: number; portions: FoodPortion[] };
const BASICS = basicos as Basic[];

export function normalize(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function basicToItem(b: Basic): FoodItem {
  return { ref: b.id, name: b.name, brand: null, kcal: b.kcal, protein: b.protein, carbs: b.carbs, fat: b.fat, portions: b.portions };
}

export function basicByRef(ref: string) {
  const b = BASICS.find((x) => x.id === ref);
  return b ? basicToItem(b) : null;
}

/** Alimentos básicos (USDA, ya traducidos): todas las palabras deben aparecer, sin importar tildes. */
export function searchBasic(q: string, limit = 12): FoodItem[] {
  const words = normalize(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return BASICS.map((b) => ({ b, n: normalize(b.name) }))
    .filter(({ n }) => words.every((w) => n.includes(w)))
    .sort((a, b) => Number(!a.n.startsWith(words[0])) - Number(!b.n.startsWith(words[0])) || a.n.length - b.n.length)
    .slice(0, limit)
    .map(({ b }) => basicToItem(b));
}

// ---------- Open Food Facts (productos de marca, ODbL) ----------

const OFF_UA = "EntrenamientoApp/1.0";
const OFF_FIELDS = "code,product_name,product_name_es,brands,nutriments,serving_quantity,serving_size,quantity";

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_es?: string;
  brands?: string | string[];
  nutriments?: Record<string, number | string | undefined>;
  serving_quantity?: number | string;
  serving_size?: string;
  quantity?: string;
};

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Calorías que no calzan con 4·P + 4·C + 9·G por más de 35 %, o imposibles (> 900 kcal/100 g). */
export function isDubious(kcal: number, p: number | null, c: number | null, f: number | null) {
  if (kcal > 900) return true;
  if (p == null || c == null || f == null) return false;
  const fromMacros = 4 * p + 4 * c + 9 * f;
  return Math.abs(fromMacros - kcal) / Math.max(kcal, 50) > 0.35;
}

function offToItem(p: OffProduct): FoodItem | null {
  const n = p.nutriments ?? {};
  const kj = num(n["energy-kj_100g"]) ?? num(n["energy_100g"]);
  const kcal = num(n["energy-kcal_100g"]) ?? (kj != null ? kj / 4.184 : null);
  const name = (p.product_name_es || p.product_name || "").trim();
  if (kcal == null || !name || !p.code) return null;
  const brandRaw = Array.isArray(p.brands) ? p.brands[0] : p.brands?.split(",")[0];
  const brand = brandRaw ? brandRaw.replace(/^[a-z]{2}:/, "").trim() : null;
  const protein = num(n["proteins_100g"]);
  const carbs = num(n["carbohydrates_100g"]);
  const fat = num(n["fat_100g"]);
  const portions: FoodPortion[] = [];
  const serving = num(p.serving_quantity);
  if (serving && serving > 0 && serving < 2000) portions.push({ label: `1 porción${p.serving_size ? ` (${p.serving_size})` : ""}`, g: serving });
  const pkg = p.quantity?.match(/^\s*(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\s*$/i);
  if (pkg) {
    const g = Number(pkg[1].replace(",", "."));
    if (g > 0 && g < 5000 && g !== serving) portions.push({ label: `Envase (${p.quantity!.trim()})`, g });
  }
  return {
    ref: `off:${p.code}`,
    name,
    brand: brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : null,
    kcal: round1(kcal),
    protein: protein != null ? round1(protein) : null,
    carbs: carbs != null ? round1(carbs) : null,
    fat: fat != null ? round1(fat) : null,
    portions,
    dubious: isDubious(kcal, protein, carbs, fat),
  };
}

// Caché en memoria: evita repetir búsquedas mientras se escribe y respeta los límites de la API pública.
const cache = new Map<string, { at: number; items: FoodItem[] }>();
const CACHE_MS = 24 * 3600 * 1000;
function cached(key: string) {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < CACHE_MS ? hit.items : null;
}
function remember(key: string, items: FoodItem[]) {
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), items });
}

// Variantes con que aparecen los productos chilenos en Open Food Facts.
const SYNONYMS = [["yogur", "yogurt", "yoghurt"], ["manjar", "dulce de leche"], ["quesillo", "queso fresco"]];

/** Consulta para Open Food Facts: sin caracteres de sintaxis de búsqueda y con sinónimos (OR). */
function offQuery(q: string) {
  const words = q
    .replace(/[^\p{L}\p{N}%.\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(and|or|not)$/i.test(w));
  return words
    .map((w) => {
      const group = SYNONYMS.find((g) => g.includes(normalize(w)));
      return group ? `(${group.map((x) => (x.includes(" ") ? `"${x}"` : x)).join(" OR ")})` : w;
    })
    .join(" ");
}

export async function searchOFF(q: string, limit = 15): Promise<FoodItem[]> {
  const query = offQuery(q.trim());
  if (query.length < 3) return [];
  const key = `q:${normalize(query)}`;
  const hit = cached(key);
  if (hit) return hit;
  const url = new URL("https://search.openfoodfacts.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("page_size", "30");
  url.searchParams.set("langs", "es");
  url.searchParams.set("fields", OFF_FIELDS);
  const res = await fetch(url, { headers: { "User-Agent": OFF_UA }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!res.ok) throw new Error(`Open Food Facts respondió ${res.status}`);
  const data = (await res.json()) as { hits?: OffProduct[] };
  const items = (data.hits ?? []).map(offToItem).filter((x): x is FoodItem => !!x).slice(0, limit);
  remember(key, items);
  return items;
}

/** Producto por código de barras. null si Open Food Facts no lo tiene o no trae calorías. */
export async function getOffProduct(code: string): Promise<FoodItem | null> {
  const clean = code.replace(/\D/g, "");
  if (clean.length < 6 || clean.length > 14) return null;
  const key = `c:${clean}`;
  const hit = cached(key);
  if (hit) return hit[0] ?? null;
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=${OFF_FIELDS}`, {
    headers: { "User-Agent": OFF_UA },
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts respondió ${res.status}`);
  const data = (await res.json()) as { status?: number; product?: OffProduct };
  const item = data.status === 1 && data.product ? offToItem({ ...data.product, code: data.product.code ?? clean }) : null;
  remember(key, item ? [item] : []);
  return item;
}
