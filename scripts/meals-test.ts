// Mahlzeiten: Tagesziele, Aufteilung, Eiweiß pro Mahlzeit, Zuordnung, Aktivitätsverbrauch
import { MEAL_SPLITS, activityKcal, burnedOn, dayTargets, groupByMeal, mealByTime, mealTargets, proteinPerMealMin, sumEntries } from '../src/engine/meals';
import type { Activity, FoodEntry, MealSplitId } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};

const targets = { kcalMin: 2900, kcalMax: 3100, protein: 160, creatine: 5, sleepMin: 7, sleepMax: 9 };
const t = dayTargets(targets, 80);
ok(t.kcal === 3000, `Tagesziel = Mitte des Korridors: ${t.kcal} kcal`);
ok(t.fat === 90 && t.fat * 9 / t.kcal > 0.25 && t.fat * 9 / t.kcal < 0.3, `Fett ${t.fat} g (${Math.round((t.fat * 900) / t.kcal)} % der kcal)`);
ok(Math.abs(t.protein * 4 + t.fat * 9 + t.carbs * 4 - t.kcal) <= 4, `Makros ergeben das Ziel: ${t.protein} g E · ${t.carbs} g KH · ${t.fat} g F`);
const low = dayTargets({ ...targets, kcalMin: 1500, kcalMax: 1500 }, 100);
ok(low.fat === 80, `Fett nie unter 0,8 g/kg (100 kg, 1500 kcal → ${low.fat} g)`);

for (const id of Object.keys(MEAL_SPLITS) as MealSplitId[]) {
  const sp = MEAL_SPLITS[id];
  const sk = sp.kcal.reduce((a, b) => a + b, 0), spr = sp.protein.reduce((a, b) => a + b, 0);
  const mt = mealTargets(t, id);
  const kSum = mt.reduce((a, m) => a + m.kcal, 0);
  const minMain = Math.min(...mt.slice(0, 3).filter((m) => m.kcal > 0).map((m) => m.protein));
  ok(Math.abs(sk - 1) < 1e-9 && Math.abs(spr - 1) < 1e-9 && Math.abs(kSum - t.kcal) <= 20, `${sp.label}: Anteile = 100 %, Summe ${kSum} kcal`);
  ok(minMain >= proteinPerMealMin(80), `${sp.label}: jede Hauptmahlzeit ≥ 0,4 g/kg Eiweiß (min. ${minMain} g ≥ ${proteinPerMealMin(80)} g)`);
}
const bal = mealTargets(t, 'balanced');
ok(bal.map((m) => m.kcal).join('/') === '750/1050/900/300', `ausgewogen bei 3000 kcal: ${bal.map((m) => m.kcal).join(' / ')} kcal`);
ok(mealTargets(t, 'noBreakfast')[0].kcal === 0, 'ohne Frühstück → Frühstück 0 kcal');

const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
ok(mealByTime(at(7)) === 'breakfast' && mealByTime(at(12, 30)) === 'lunch' && mealByTime(at(16)) === 'snack' && mealByTime(at(19)) === 'dinner' && mealByTime(at(23)) === 'snack', 'Uhrzeit → Mahlzeit (7 Frühstück, 12:30 Mittag, 16 Snack, 19 Abend, 23 Snack)');

const e = (meal: FoodEntry['meal'], kcal: number, protein: number, extra: Partial<FoodEntry> = {}): FoodEntry => ({ id: Math.random().toString(36), name: 'x', kcal, protein, meal, ...extra });
const g = groupByMeal([e('breakfast', 400, 30, { carbs: 50, fat: 10 }), e('breakfast', 100, 5), e(undefined, 300, 20), e('dinner', 800, 50)]);
ok(g.breakfast.length === 2 && g.other.length === 1 && g.dinner.length === 1 && g.lunch.length === 0, 'Einträge nach Mahlzeit gruppiert, alte ohne Zuordnung unter „Ohne Mahlzeit“');
const sum = sumEntries(g.breakfast);
ok(sum.kcal === 500 && sum.protein === 35 && sum.carbs === 50 && sum.fat === 10, 'Summe je Mahlzeit inkl. fehlender KH/Fett-Werte');

const ski: Activity = { id: 'a', date: '2026-12-17', type: 'ski', minutes: 300, intensity: 'medium' };
const k = activityKcal(ski, 80);
ok(k > 1000 && k < 1600, `5 h Ski (80 kg) ≈ ${k} kcal zusätzlich`);
ok(burnedOn([ski], '2026-12-17', 80, '2026-12-18') === k, 'absolvierter Skitag zählt');
ok(burnedOn([{ ...ski, planned: true }], '2026-12-17', 80, '2026-12-10') === 0, 'vorgemerkter Skitag zählt vorher noch nicht');
ok(burnedOn([{ ...ski, planned: true }], '2026-12-17', 80, '2026-12-17') === k, 'vorgemerkter Skitag zählt am Tag selbst');
ok(dayTargets(targets, 80, k).kcal === 3000 + k, `Skitag: Ziel steigt auf ${dayTargets(targets, 80, k).kcal} kcal`);

console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
