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

export type OffSearchResult =
  | { status: 'ok'; items: Omit<FoodItem, 'id' | 'uses' | 'lastUsed'>[]; total: number; withoutKcal: number; cached?: boolean }
  | { status: 'empty'; items: []; total: number; withoutKcal: number; cached?: boolean }
  | { status: 'rate'; items: []; waitS: number }
  | { status: 'http'; items: []; httpStatus: number }
  | { status: 'offline' | 'timeout'; items: [] };

/**
 * Open-Food-Facts-Volltextsuche – nur auf ausdrücklichen Wunsch (Enter/Knopf), nicht bei jedem Tastendruck:
 * Die Such-API erlaubt nur ~10 Anfragen pro Minute; vorher wurden Teilwörter („sky“, „skyr“) automatisch gesucht,
 * das Limit (HTTP 429) oder eine Überlastung (503) griff, und jeder HTTP-Fehler erschien als „Nichts gefunden“.
 * Jetzt: Cache (24 h), mind. 6 s Abstand zwischen Anfragen, 12 s Zeitlimit und getrennte Fehlerarten.
 */
const SEARCH_GAP_MS = 6000;
const CACHE_KEY = 'stimulus-off-search-cache';
const CACHE_MS = 24 * 3600 * 1000;
let lastSearchAt = 0;
type CacheEntry = { at: number; items: Omit<FoodItem, 'id' | 'uses' | 'lastUsed'>[]; total: number; withoutKcal: number };
const memCache = new Map<string, CacheEntry>();
function cacheGet(q: string, now: number): CacheEntry | null {
  let e = memCache.get(q);
  if (!e) {
    try {
      e = (JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, CacheEntry>)[q];
    } catch {
      /* ignore */
    }
  }
  return e && now - e.at < CACHE_MS ? e : null;
}
function cacheSet(q: string, e: CacheEntry) {
  memCache.set(q, e);
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, CacheEntry>;
    all[q] = e;
    const keys = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
    for (const k of keys.slice(40)) delete all[k];
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}
/** nur für Tests */
export function _resetSearchState() {
  lastSearchAt = 0;
  memCache.clear();
}

export async function offSearch(q: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<OffSearchResult> {
  const key = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const hit = cacheGet(key, now);
  if (hit) return { status: hit.items.length ? 'ok' : 'empty', items: hit.items as never, total: hit.total, withoutKcal: hit.withoutKcal, cached: true };
  const wait = lastSearchAt + SEARCH_GAP_MS - now;
  if (wait > 0) return { status: 'rate', items: [], waitS: Math.ceil(wait / 1000) };
  lastSearchAt = now;
  const url = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(key)}&search_simple=1&action=process&json=1&page_size=24&sort_by=unique_scans_n&lc=de&fields=${FIELDS}`;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 12000) : null;
  let res: Response;
  try {
    res = await fetcher(url, ctl ? { signal: ctl.signal } : undefined);
  } catch (e) {
    return { status: (e as Error)?.name === 'AbortError' ? 'timeout' : 'offline', items: [] };
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 429) return { status: 'rate', items: [], waitS: 60 };
  if (!res.ok) return { status: 'http', items: [], httpStatus: res.status };
  let j: { products?: OffProduct[]; count?: number };
  try {
    j = await res.json();
  } catch {
    return { status: 'http', items: [], httpStatus: res.status };
  }
  const products = j.products ?? [];
  const items = products.map((p) => fromOff(p)).filter((x): x is NonNullable<typeof x> => !!x);
  const entry = { at: now, items, total: j.count ?? products.length, withoutKcal: products.length - items.length };
  cacheSet(key, entry);
  return items.length ? { status: 'ok', items, total: entry.total, withoutKcal: entry.withoutKcal } : { status: 'empty', items: [], total: entry.total, withoutKcal: entry.withoutKcal };
}

/**
 * Grundnahrungsmittel – immer verfügbar (auch offline), Richtwerte je 100 g aus gängigen Nährwerttabellen (BLS/USDA, gerundet).
 * Markenprodukte weichen ab; dafür Barcode scannen.
 */
const B = (id: string, name: string, kcal100: number, protein100: number, carbs100: number, fat100: number, servingG?: number): FoodItem => ({ id: `basic-${id}`, name, kcal100, protein100, carbs100, fat100, servingG, source: 'basic', uses: 0, lastUsed: 0 });
export const BASIC_FOODS: FoodItem[] = [
  B('skyr', 'Skyr natur', 63, 11, 4, 0.2, 150),
  B('magerquark', 'Magerquark', 67, 12, 4, 0.3, 250),
  B('huettenkaese', 'Hüttenkäse', 98, 12, 3, 4.3, 200),
  B('griech-joghurt', 'Griechischer Joghurt 10 %', 122, 4.5, 4, 10, 150),
  B('joghurt', 'Naturjoghurt 1,5 %', 47, 3.4, 4.5, 1.5, 150),
  B('milch', 'Milch 1,5 %', 47, 3.4, 4.9, 1.5, 250),
  B('whey', 'Whey-Proteinpulver', 380, 75, 7, 5, 30),
  B('ei', 'Ei', 155, 13, 1, 11, 60),
  B('haferflocken', 'Haferflocken', 372, 13.5, 58.7, 7, 60),
  B('vollkornbrot', 'Vollkornbrot', 216, 7, 40, 1.5, 50),
  B('toast', 'Toastbrot', 260, 8, 48, 3.5, 25),
  B('reis-gekocht', 'Reis, gekocht', 130, 2.7, 28, 0.3, 200),
  B('reis-roh', 'Reis, roh', 349, 7, 77, 0.6, 80),
  B('nudeln-gekocht', 'Nudeln, gekocht', 150, 5.5, 30, 0.9, 250),
  B('nudeln-roh', 'Nudeln, roh', 355, 12.5, 70, 1.5, 100),
  B('kartoffeln', 'Kartoffeln, gekocht', 72, 2, 15, 0.1, 250),
  B('linsen', 'Linsen, gekocht', 116, 9, 20, 0.4, 200),
  B('haehnchen-roh', 'Hähnchenbrust, roh', 110, 23, 0, 1.5, 200),
  B('haehnchen', 'Hähnchenbrust, gebraten', 165, 31, 0, 3.6, 150),
  B('rinderhack', 'Rinderhack 20 % Fett', 254, 17, 0, 20, 125),
  B('lachs', 'Lachs, roh', 208, 20, 0, 13, 125),
  B('thunfisch', 'Thunfisch im eigenen Saft', 116, 26, 0, 1, 130),
  B('gouda', 'Gouda 45 % i. Tr.', 360, 24, 0, 29, 30),
  B('mozzarella', 'Mozzarella', 254, 18, 1, 19, 125),
  B('banane', 'Banane', 93, 1.2, 20, 0.2, 120),
  B('apfel', 'Apfel', 54, 0.3, 12, 0.2, 150),
  B('brokkoli', 'Brokkoli, gegart', 34, 3, 3, 0.2, 200),
  B('avocado', 'Avocado', 160, 2, 2, 15, 80),
  B('mandeln', 'Mandeln', 600, 21, 6, 53, 30),
  B('erdnussbutter', 'Erdnussbutter', 600, 25, 15, 50, 20),
  B('olivenoel', 'Olivenöl', 884, 0, 0, 100, 10),
  B('butter', 'Butter', 741, 0.7, 0.6, 83, 10),
];

/** Grundnahrungsmittel zur Suche (alle Wörter müssen vorkommen) */
export function searchBasics(q: string): FoodItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return BASIC_FOODS.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)));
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

/** Rezept → Lebensmittel je 100 g (Basis: fertiges Gesamtgewicht) mit Portionsgröße; fehlt bei einer Zutat KH/Fett, bleibt der Wert unbekannt */
export function recipeItem(r: { name: string; ingredients: NonNullable<FoodItem['recipe']>['ingredients']; totalG: number; servings: number }): Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> {
  let kcal = 0;
  let protein = 0;
  let carbs: number | undefined = 0;
  let fat: number | undefined = 0;
  for (const i of r.ingredients) {
    kcal += i.kcal;
    protein += i.protein ?? 0;
    carbs = carbs == null || i.carbs == null ? undefined : carbs + i.carbs;
    fat = fat == null || i.fat == null ? undefined : fat + i.fat;
  }
  const totalG = Math.max(1, r.totalG);
  const servings = Math.max(1, Math.round(r.servings));
  const k = 100 / totalG;
  return {
    name: r.name.trim(),
    kcal100: Math.round(kcal * k),
    protein100: r1(protein * k),
    carbs100: carbs != null ? r1(carbs * k) : undefined,
    fat100: fat != null ? r1(fat * k) : undefined,
    servingG: Math.round(totalG / servings),
    source: 'recipe',
    recipe: { ingredients: r.ingredients, totalG: Math.round(totalG), servings },
  };
}
