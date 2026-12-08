import type { FoodEntry, FoodItem, MealId, MealSplitId, NutritionDay, Settings } from '../lib/types';
import { addDays } from '../lib/utils';

/**
 * Mahlzeiten: Tagesziele (kcal, Eiweiß, Fett, Kohlenhydrate) auf Frühstück, Mittag, Abend und Snacks verteilen.
 *
 * Was die Studien sagen:
 * - Kalorien: Wie sich die Kalorien über den Tag verteilen, ist für Muskelaufbau und Körperfett nachrangig, solange die
 *   Tagesmenge stimmt (Schoenfeld et al. 2015, Meta-Analyse Mahlzeitenfrequenz; Ruddick-Collins et al. 2022: großes
 *   Frühstück vs. großes Abendessen ohne Unterschied im Gewicht, aber weniger Hunger mit großem Frühstück).
 *   → Die Aufteilung ist Geschmackssache; Voreinstellungen decken die üblichen Muster ab.
 * - Eiweiß: Hier zählt die Verteilung. Mindestens ~0,4 g/kg pro Mahlzeit auf ≥ 3–4 Mahlzeiten (Schoenfeld & Aragon 2018),
 *   gleichmäßig verteilt besser als fast alles abends (Mamerow et al. 2014; Areta et al. 2013: 4 × 20 g > 2 × 40 g > 8 × 10 g).
 *   Größere Portionen sind kein Verlust (Trommelen et al. 2023: 100 g wirken nur länger) – gleichmäßig bleibt der einfache Weg.
 *   Eine eiweißreiche Mahlzeit vor dem Schlafen (z. B. Quark, 30–40 g) unterstützt die Proteinsynthese über Nacht (Snijders et al. 2015).
 * - Fett: 20–35 % der Kalorien (Helms et al. 2014: 15–30 % im Wettkampf-Kontext), nicht unter ~0,6–0,8 g/kg (Hormone).
 * - Kohlenhydrate: der Rest – liefern die Energie fürs Training.
 */

export type { MealId, MealSplitId };

export const MEALS: { id: MealId; label: string; emoji: string }[] = [
  { id: 'breakfast', label: 'Frühstück', emoji: '☕' },
  { id: 'lunch', label: 'Mittagessen', emoji: '🍝' },
  { id: 'dinner', label: 'Abendessen', emoji: '🥗' },
  { id: 'snack', label: 'Snacks', emoji: '🍎' },
];

/** Anteile [Frühstück, Mittag, Abend, Snacks] – kcal und Eiweiß getrennt (Eiweiß gleichmäßiger auf die Hauptmahlzeiten) */
export const MEAL_SPLITS: Record<MealSplitId, { label: string; text: string; kcal: [number, number, number, number]; protein: [number, number, number, number] }> = {
  balanced: { label: 'Ausgewogen', text: '25 / 35 / 30 / 10 % – der Klassiker, passt zu den meisten Tagen.', kcal: [0.25, 0.35, 0.3, 0.1], protein: [0.27, 0.27, 0.28, 0.18] },
  bigBreakfast: { label: 'Großes Frühstück', text: '35 / 30 / 25 / 10 % – macht über den Tag satter, abends weniger.', kcal: [0.35, 0.3, 0.25, 0.1], protein: [0.3, 0.26, 0.26, 0.18] },
  bigDinner: { label: 'Großes Abendessen', text: '20 / 30 / 40 / 10 % – wenn du abends trainierst oder gern spät isst.', kcal: [0.2, 0.3, 0.4, 0.1], protein: [0.25, 0.27, 0.3, 0.18] },
  noBreakfast: { label: 'Ohne Frühstück', text: '0 / 45 / 45 / 10 % – Intervallfasten; Eiweiß dann auf weniger, größere Portionen.', kcal: [0, 0.45, 0.45, 0.1], protein: [0, 0.38, 0.38, 0.24] },
};

export const mealSplitOf = (s: Pick<Settings, 'mealSplit'>): MealSplitId => (s.mealSplit && s.mealSplit in MEAL_SPLITS ? s.mealSplit : 'balanced');

export interface DayTargets {
  kcal: number;
  /** Zielkorridor – alles darin ist „im Zielbereich“ */
  kcalMin: number;
  kcalMax: number;
  protein: number;
  fat: number;
  carbs: number;
}

/** Tagesziele: kcal = Mitte des Zielkorridors; Fett 27 % (mind. 0,8 g/kg); Kohlenhydrate = Rest */
export function dayTargets(t: Settings['targets'], weight: number): DayTargets {
  const kcal = Math.round((t.kcalMin + t.kcalMax) / 2);
  const protein = t.protein;
  const fat = Math.round(Math.max(0.8 * weight, (0.27 * kcal) / 9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, kcalMin: Math.round(Math.min(t.kcalMin, t.kcalMax)), kcalMax: Math.round(Math.max(t.kcalMin, t.kcalMax)), protein, fat, carbs };
}

export interface MealTarget {
  id: MealId;
  kcal: number;
  protein: number;
}

export function mealTargets(day: DayTargets, split: MealSplitId): MealTarget[] {
  const sp = MEAL_SPLITS[split];
  return MEALS.map((m, i) => ({ id: m.id, kcal: Math.round((day.kcal * sp.kcal[i]) / 10) * 10, protein: Math.round(day.protein * sp.protein[i]) }));
}

/** Mindestmenge Eiweiß pro Hauptmahlzeit (0,4 g/kg) – darunter bleibt die Muskelproteinsynthese unter ihrem Möglichen */
export const proteinPerMealMin = (weight: number) => Math.round(0.4 * weight);

/** Mahlzeit nach Uhrzeit – für Einträge ohne gewählte Mahlzeit */
export function mealByTime(d = new Date()): MealId {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 4 && h < 11.5) return 'breakfast';
  if (h >= 11.5 && h < 14.5) return 'lunch';
  if (h >= 17.5 && h < 21.5) return 'dinner';
  return 'snack';
}

/** Einträge nach Mahlzeit; alte Einträge ohne Zuordnung unter „other“ */
export function groupByMeal(entries: FoodEntry[]): Record<MealId | 'other', FoodEntry[]> {
  const out: Record<MealId | 'other', FoodEntry[]> = { breakfast: [], lunch: [], dinner: [], snack: [], other: [] };
  for (const e of entries) out[e.meal && e.meal in out ? e.meal : 'other'].push(e);
  return out;
}

export interface EntrySum {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  count: number;
  /** Anzahl Einträge, bei denen der Wert unbekannt ist (fehlt) – die Summe ist dann eine Untergrenze */
  unknown: { protein: number; carbs: number; fat: number };
}

/** Summe; fehlende Werte zählen nicht als 0, sondern werden als unbekannt gezählt */
export function sumEntries(entries: FoodEntry[]): EntrySum {
  const out: EntrySum = { kcal: 0, protein: 0, carbs: 0, fat: 0, count: entries.length, unknown: { protein: 0, carbs: 0, fat: 0 } };
  for (const e of entries) {
    out.kcal += e.kcal;
    for (const k of ['protein', 'carbs', 'fat'] as const) {
      const v = e[k];
      if (v == null || !Number.isFinite(v)) out.unknown[k]++;
      else out[k] += v;
    }
  }
  return out;
}

/** Ist ein Makro für diese Summe vollständig bekannt? */
export const macroKnown = (s: EntrySum, k: 'protein' | 'carbs' | 'fat') => s.unknown[k] === 0;

/**
 * Tage mit Ernährungsdaten in einem Zeitraum: vollständig (vom Nutzer bestätigt), teilweise (Einträge, nicht bestätigt), leer.
 * Durchschnitte nur aus vollständigen Tagen – ein einzelner Snack ist kein Ernährungstag.
 */
export function intakeStats(nutrition: Record<string, NutritionDay>, from: string, to: string) {
  let complete = 0;
  let partial = 0;
  let days = 0;
  let kcal = 0;
  let protein = 0;
  let proteinDays = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days++;
    const n = nutrition[d];
    if (!n?.entries.length) continue;
    if (!n.complete) {
      partial++;
      continue;
    }
    complete++;
    const sm = sumEntries(n.entries);
    kcal += sm.kcal;
    if (macroKnown(sm, 'protein')) {
      protein += sm.protein;
      proteinDays++;
    }
  }
  return { days, complete, partial, avgKcal: complete ? kcal / complete : null, avgProtein: proteinDays ? protein / proteinDays : null, proteinDays };
}

/**
 * Häufig gegessen: gleiche Einträge (Name) der letzten 60 Tage zählen; was zu dieser Mahlzeit gegessen wurde, zählt doppelt, was zu anderen Mahlzeiten gehört halb,
 * zuletzt Gegessenes leicht bevorzugt. So steht der Riegel, den du fast jeden Nachmittag isst, bei den Snacks ganz vorn.
 */
export function frequentFoods(nutrition: Record<string, NutritionDay>, meal: MealId | undefined, today: string, limit = 8): (Omit<FoodEntry, 'id' | 'meal'> & { count: number })[] {
  const map = new Map<string, { e: FoodEntry; count: number; score: number; last: string }>();
  for (let i = 0; i <= 60; i++) {
    const day = addDays(today, -i);
    for (const e of nutrition[day]?.entries ?? []) {
      const k = e.name.trim().toLowerCase();
      const w = (!meal || !e.meal ? 1 : e.meal === meal ? 2 : 0.5) * (1 - i / 120);
      const cur = map.get(k);
      if (cur) {
        cur.count++;
        cur.score += w;
      } else map.set(k, { e, count: 1, score: w, last: day });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.score - a.score || (a.last < b.last ? 1 : -1))
    .slice(0, limit)
    .map(({ e, count }) => {
      const { id: _id, meal: _meal, ...rest } = e;
      return { ...rest, count };
    });
}

/** Standard-Vorschläge, solange es noch wenig eigene Einträge gibt */
export const QUICK_FOODS: Omit<FoodEntry, 'id'>[] = [
  { name: 'Proteinshake (30 g Whey)', kcal: 120, protein: 24, carbs: 3, fat: 1.5, grams: 30 },
  { name: 'Skyr 500 g', kcal: 315, protein: 55, carbs: 20, fat: 1, grams: 500 },
  { name: '3 Eier', kcal: 230, protein: 19, carbs: 1, fat: 15, grams: 150 },
  { name: 'Hähnchenbrust 200 g', kcal: 330, protein: 62, carbs: 0, fat: 7, grams: 200 },
];

export interface FoodPrefs {
  /** Stichwörter, die bevorzugt werden (z. B. „skyr“, „hähnchen“) */
  like: string[];
  /** Stichwörter, die nie vorgeschlagen werden (z. B. „fisch“, „laktose“) */
  exclude: string[];
}

export interface Suggestion extends Omit<FoodEntry, 'id' | 'meal'> {
  count: number;
  score: number;
  why: string;
}

/**
 * Essensvorschläge für den Rest des Tages: berücksichtigen verbleibende kcal UND Eiweiß gemeinsam, die Tageszeit
 * (was du zu dieser Mahlzeit sonst isst), wie oft du etwas isst, Rezepte und deine Vorlieben/Ausschlüsse.
 */
export function mealSuggestions(o: {
  nutrition: Record<string, NutritionDay>;
  foods?: FoodItem[];
  today: string;
  now?: Date;
  remaining: { kcal: number; protein: number };
  prefs?: FoodPrefs;
  limit?: number;
}): Suggestion[] {
  const { remaining } = o;
  if (remaining.kcal < 80) return [];
  const meal = mealByTime(o.now ?? new Date());
  const norm = (x: string) => x.toLowerCase();
  const excl = (o.prefs?.exclude ?? []).map(norm).filter(Boolean);
  const like = (o.prefs?.like ?? []).map(norm).filter(Boolean);
  // Gewohnheit: zu welcher Mahlzeit wird etwas meist gegessen?
  const habit = new Map<string, Partial<Record<MealId, number>>>();
  for (let i = 0; i <= 60; i++)
    for (const e of o.nutrition[addDays(o.today, -i)]?.entries ?? []) {
      if (!e.meal) continue;
      const h = habit.get(norm(e.name)) ?? {};
      h[e.meal] = (h[e.meal] ?? 0) + 1;
      habit.set(norm(e.name), h);
    }
  const recipes = (o.foods ?? [])
    .filter((f) => f.recipe && f.servingG)
    .map((f) => {
      const k = f.servingG! / 100;
      return { name: `${f.name} · 1 Portion`, kcal: Math.round(f.kcal100 * k), protein: +(f.protein100 * k).toFixed(1), carbs: f.carbs100 != null ? +(f.carbs100 * k).toFixed(1) : undefined, fat: f.fat100 != null ? +(f.fat100 * k).toFixed(1) : undefined, grams: f.servingG, foodId: f.id, source: 'recipe' as const, count: f.uses };
    });
  const cand = [...frequentFoods(o.nutrition, meal, o.today, 40), ...recipes, ...QUICK_FOODS.map((q) => ({ ...q, count: 0 }))];
  const seen = new Set<string>();
  const ideal = Math.max(150, remaining.kcal * (meal === 'dinner' ? 0.8 : meal === 'snack' ? 0.3 : 0.5));
  const out: Suggestion[] = [];
  for (const c of cand) {
    const key = norm(c.name);
    if (seen.has(key) || c.kcal <= 0) continue;
    seen.add(key);
    if (excl.some((x) => key.includes(x))) continue;
    if (c.kcal > remaining.kcal + 100) continue; // sprengt den Rest
    const p = c.protein ?? 0;
    const proteinShare = remaining.protein >= 10 ? Math.min(p, remaining.protein) / remaining.protein : 0.5;
    const kcalFit = Math.max(0.2, 1 - Math.abs(c.kcal - ideal) / ideal);
    const h = habit.get(key);
    const total = h ? Object.values(h).reduce((a, b) => a + (b ?? 0), 0) : 0;
    const timeFit = !h || !total ? 1 : (h[meal] ?? 0) / total >= 0.5 ? 1.5 : 0.6;
    const freq = 1 + Math.min(c.count, 6) / 12;
    const liked = like.some((x) => key.includes(x)) ? 2.5 : 1;
    const score = (0.6 * proteinShare + 0.4 * kcalFit) * timeFit * freq * liked;
    const why = [
      remaining.protein >= 10 && c.protein != null ? `deckt ${Math.round(Math.min(p, remaining.protein))} von ${Math.round(remaining.protein)} g Eiweiß` : null,
      `${c.kcal} von ${Math.round(remaining.kcal)} kcal`,
      timeFit > 1 ? 'isst du oft um diese Zeit' : null,
      liked > 1 ? 'Vorliebe' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const { count, ...rest } = c as typeof c & { count: number };
    out.push({ ...(rest as Omit<FoodEntry, 'id' | 'meal'>), count, score, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, o.limit ?? 3);
}

/** Lage der gegessenen kcal zum Zielkorridor: darunter, im Zielbereich (inkl. Grenzen), darüber */
export function kcalStatus(eaten: number, t: Pick<DayTargets, 'kcalMin' | 'kcalMax'>): { state: 'below' | 'in' | 'above'; toMin: number; toMax: number } {
  const state = eaten < t.kcalMin ? 'below' : eaten > t.kcalMax ? 'above' : 'in';
  return { state, toMin: t.kcalMin - eaten, toMax: t.kcalMax - eaten };
}

/** Zahl aus einem Eingabefeld; leer = unbekannt (undefined), „0“ bleibt 0 */
export function optNum(x: string): number | undefined {
  const t = x.trim().replace(',', '.');
  if (!t) return undefined;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** Menge ändern: alle bekannten Werte proportional mitrechnen, unbekannte bleiben unbekannt */
export function scaleEntry<T extends { kcal: number; protein?: number; carbs?: number; fat?: number }>(e: T, fromG: number, toG: number): T {
  const k = toG / fromG;
  const r1 = (v?: number) => (v == null ? undefined : Math.round(v * k * 10) / 10);
  return { ...e, kcal: Math.round(e.kcal * k), protein: r1(e.protein), carbs: r1(e.carbs), fat: r1(e.fat) };
}
