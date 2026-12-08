import type { AppData, FoodEntry, FoodItem } from './types';

/**
 * Lebensmittel-Datenbank: eigene Einträge („Meine Lebensmittel“) + Open Food Facts (frei, ohne Schlüssel) für Barcodes
 * und die Suche. Alle Werte je 100 g; ein Tagebuch-Eintrag rechnet sie auf die gegessene Menge um.
 */

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Nährwerte für eine Menge in Gramm */
export function portion(f: Pick<FoodItem, 'kcal100' | 'protein100' | 'carbs100' | 'fat100'>, grams: number) {
  const k = grams / 100;
  return {
    kcal: Math.round(f.kcal100 * k),
    protein: r1(f.protein100 * k),
    carbs: f.carbs100 != null ? r1(f.carbs100 * k) : undefined,
    fat: f.fat100 != null ? r1(f.fat100 * k) : undefined,
  };
}

/** Tagebuch-Eintrag aus einem Lebensmittel + Menge */
export function entryFrom(f: FoodItem, grams: number, source: FoodEntry['source']): Omit<FoodEntry, 'id'> {
  const p = portion(f, grams);
  return { name: `${f.name}${f.brand ? ` (${f.brand})` : ''} · ${fmtG(grams)}`, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, grams, source, foodId: f.id };
}

export const fmtG = (g: number) => `${Math.round(g)} g`;

/** Open-Food-Facts-Produkt → Lebensmittel (null, wenn keine Kalorienangabe) */
export function fromOff(p: OffProduct, code?: string): Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> | null {
  const n = p.nutriments ?? {};
  const kcal = num(n['energy-kcal_100g']) ?? (num(n['energy_100g']) != null ? num(n['energy_100g'])! / 4.184 : undefined);
  if (kcal == null) return null;
  const name = (p.product_name_de || p.product_name || '').trim() || 'Unbekanntes Produkt';
  const brand = (p.brands || '').split(',')[0]?.trim() || undefined;
  const serving = num(p.serving_quantity);
  return {
    name,
    brand,
    barcode: code ?? p.code,
    kcal100: Math.round(kcal),
    protein100: r1(num(n['proteins_100g']) ?? 0),
    carbs100: num(n['carbohydrates_100g']) != null ? r1(num(n['carbohydrates_100g'])!) : undefined,
    fat100: num(n['fat_100g']) != null ? r1(num(n['fat_100g'])!) : undefined,
    servingG: serving && serving > 0 && serving < 2000 ? r1(serving) : undefined,
    image: offImage(p),
    source: 'off',
  };
}

/** Packungsfoto (klein) – nur https-Links von Open Food Facts */
function offImage(p: OffProduct): string | undefined {
  const u = p.image_front_small_url || p.image_front_thumb_url || p.image_small_url;
  return u && /^https:\/\/[a-z0-9.-]*openfoodfacts\.(org|net)\//.test(u) ? u : undefined;
}

export interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_de?: string;
  brands?: string;
  serving_quantity?: number | string;
  image_front_small_url?: string;
  image_front_thumb_url?: string;
  image_small_url?: string;
  nutriments?: Record<string, number | string | undefined>;
}

const num = (v: unknown): number | undefined => {
  const x = typeof v === 'string' ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(x) ? x : undefined;
};

const OFF = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_de,brands,nutriments,serving_quantity,image_front_small_url,image_front_thumb_url,image_small_url';

/** Produkt per Barcode (EAN) – null, wenn unbekannt */
export async function offByBarcode(code: string, fetcher: typeof fetch = fetch): Promise<Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> | null> {
  const res = await fetcher(`${OFF}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
  if (!res.ok) return null;
  const j = (await res.json()) as { status?: number; product?: OffProduct };
  if (j.status === 0 || !j.product) return null;
  return fromOff(j.product, code);
}

/** Freitext-Suche (z. B. „Snickers“) – nur Produkte mit Kalorienangabe */
export async function offSearch(q: string, fetcher: typeof fetch = fetch): Promise<Omit<FoodItem, 'id' | 'uses' | 'lastUsed'>[]> {
  const url = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&fields=${FIELDS}`;
  const res = await fetcher(url);
  if (!res.ok) return [];
  const j = (await res.json()) as { products?: OffProduct[] };
  return (j.products ?? []).map((p) => fromOff(p)).filter((x): x is NonNullable<typeof x> => !!x);
}

/** eigene Lebensmittel zur Suche: Name/Marke enthält alle Wörter; zuletzt/oft genutzte zuerst */
export function searchMine(foods: FoodItem[] | undefined, q: string): FoodItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return (foods ?? [])
    .filter((f) => words.every((w) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(w)))
    .sort((a, b) => b.uses - a.uses || b.lastUsed - a.lastUsed);
}

/** Lebensmittel speichern oder vorhandenes (gleicher Barcode bzw. Name+Marke) aktualisieren; gibt die ID zurück */
export function upsertFood(d: Pick<AppData, 'foods'>, f: Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> & { id?: string }, newId: () => string, now = Date.now()): string {
  d.foods ??= [];
  const key = (x: { name: string; brand?: string }) => `${x.name.toLowerCase()}|${(x.brand ?? '').toLowerCase()}`;
  const cur = d.foods.find((x) => (f.id && x.id === f.id) || (f.barcode && x.barcode === f.barcode) || (!f.barcode && !x.barcode && key(x) === key(f)));
  if (cur) {
    // eigenes Foto nicht durch fehlendes Bild überschreiben
    Object.assign(cur, { ...f, image: f.image ?? cur.image, id: cur.id, uses: cur.uses + 1, lastUsed: now });
    return cur.id;
  }
  const id = newId();
  d.foods.push({ ...f, id, uses: 1, lastUsed: now });
  return id;
}
