import type { Activity, FoodEntry, MealId, MealSplitId, Settings } from '../lib/types';
import { activityMinutes, type ActivityType } from './activities';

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
  protein: number;
  fat: number;
  carbs: number;
}

/** Tagesziele: kcal = Mitte des Zielkorridors; Fett 27 % (mind. 0,8 g/kg); Kohlenhydrate = Rest */
export function dayTargets(t: Settings['targets'], weight: number, extraKcal = 0): DayTargets {
  const kcal = Math.round((t.kcalMin + t.kcalMax) / 2 + extraKcal);
  const protein = t.protein;
  const fat = Math.round(Math.max(0.8 * weight, (0.27 * kcal) / 9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, fat, carbs };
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
  if (h >= 4 && h < 10.5) return 'breakfast';
  if (h >= 11 && h < 14.5) return 'lunch';
  if (h >= 17.5 && h < 21.5) return 'dinner';
  return 'snack';
}

/** Einträge nach Mahlzeit; alte Einträge ohne Zuordnung unter „other“ */
export function groupByMeal(entries: FoodEntry[]): Record<MealId | 'other', FoodEntry[]> {
  const out: Record<MealId | 'other', FoodEntry[]> = { breakfast: [], lunch: [], dinner: [], snack: [], other: [] };
  for (const e of entries) out[e.meal && e.meal in out ? e.meal : 'other'].push(e);
  return out;
}

export function sumEntries(entries: FoodEntry[]) {
  return entries.reduce((a, e) => ({ kcal: a.kcal + e.kcal, protein: a.protein + e.protein, carbs: a.carbs + (e.carbs ?? 0), fat: a.fat + (e.fat ?? 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

/**
 * Zusätzlich verbrannte kcal durch Aktivitäten (Ski, Wandern …) – MET-Werte aus dem Compendium of Physical Activities.
 * Netto über dem Ruheumsatz ((MET − 1) × kg × h), weil der Grundbedarf im Kalorienziel schon steckt.
 * Krafttraining zählt nicht extra: Es ist im Ziel enthalten (das Ziel stammt aus deinem tatsächlichen Gewichtsverlauf).
 * Skifahren mit ~30 % Liftzeit → effektiver MET niedriger als reine Abfahrt.
 */
const MET: Record<ActivityType, number> = { ski: 4.3, walk: 3.5, hike: 6, run: 9, bike: 7, swim: 6.5, climb: 7, ball: 7, other: 4 };
const INT_MET: Record<Activity['intensity'], number> = { light: 0.75, medium: 1, hard: 1.3 };

export function activityKcal(a: Activity, weight: number): number {
  const met = (MET[a.type as ActivityType] ?? MET.other) * (INT_MET[a.intensity] ?? 1);
  return Math.round(Math.max(0, met - 1) * weight * (activityMinutes(a) / 60));
}

/** Verbrannt an einem Tag: nur absolvierte Aktivitäten (vorgemerkte zählen erst am Tag selbst) */
export function burnedOn(activities: Activity[] | undefined, day: string, weight: number, today: string): number {
  return (activities ?? []).filter((a) => a.date === day && (!a.planned || day === today)).reduce((s, a) => s + activityKcal(a, weight), 0);
}
