// Mahlzeiten: Tagesziele, Aufteilung, Eiweiß pro Mahlzeit, Zuordnung, Aktivitätsverbrauch
import { MEAL_SPLITS, dayTargets, frequentFoods, mealSuggestions, groupByMeal, mealByTime, mealTargets, proteinPerMealMin, sumEntries } from '../src/engine/meals';
import type { FoodEntry, MealSplitId, NutritionDay } from '../src/lib/types';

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
ok(mealByTime(at(11, 15)) === 'breakfast' && mealByTime(at(11, 30)) === 'lunch', 'Frühstück bis 11:30, ab dann Mittag');
ok(mealByTime(at(7)) === 'breakfast' && mealByTime(at(12, 30)) === 'lunch' && mealByTime(at(16)) === 'snack' && mealByTime(at(19)) === 'dinner' && mealByTime(at(23)) === 'snack', 'Uhrzeit → Mahlzeit (7 Frühstück, 12:30 Mittag, 16 Snack, 19 Abend, 23 Snack)');

const e = (meal: FoodEntry['meal'], kcal: number, protein: number, extra: Partial<FoodEntry> = {}): FoodEntry => ({ id: Math.random().toString(36), name: 'x', kcal, protein, meal, ...extra });
const g = groupByMeal([e('breakfast', 400, 30, { carbs: 50, fat: 10 }), e('breakfast', 100, 5), e(undefined, 300, 20), e('dinner', 800, 50)]);
ok(g.breakfast.length === 2 && g.other.length === 1 && g.dinner.length === 1 && g.lunch.length === 0, 'Einträge nach Mahlzeit gruppiert, alte ohne Zuordnung unter „Ohne Mahlzeit“');
const sum = sumEntries(g.breakfast);
ok(sum.kcal === 500 && sum.protein === 35 && sum.carbs === 50 && sum.fat === 10, 'Summe je Mahlzeit inkl. fehlender KH/Fett-Werte');

// Häufig gegessen: der Riegel, der fast täglich als Snack kommt, steht bei den Snacks vorn
const nut: Record<string, NutritionDay> = {};
const day = (i: number) => `2026-12-${String(8 - i).padStart(2, '0')}`;
for (let i = 0; i < 7; i++) nut[day(i)] = { creatine: false, entries: [{ id: `r${i}`, name: 'ESN Designer Bar (ESN) · 45 g', kcal: 180, protein: 14, meal: 'snack' }, { id: `h${i}`, name: 'Haferflocken mit Milch', kcal: 450, protein: 18, meal: 'breakfast' }] };
nut[day(1)].entries.push({ id: 'x', name: 'Pizza', kcal: 900, protein: 35, meal: 'dinner' });
const fs = frequentFoods(nut, 'snack', day(0));
ok(fs[0].name.startsWith('ESN') && fs[0].count === 7 && fs[0].kcal === 180, `Snacks: zuerst ${fs[0].name} (${fs[0].count}×)`);
const fb = frequentFoods(nut, 'breakfast', day(0));
ok(fb[0].name === 'Haferflocken mit Milch' && fb.length === 3 && fb[2].name === 'Pizza', `Frühstück: zuerst ${fb[0].name}, seltenes zuletzt`);
ok(!('id' in fs[0]) && !('meal' in fs[0]), 'Vorschlag ohne alte ID/Mahlzeit – wird als neuer Eintrag gespeichert');

// Eiweiß-Ideen: eiweißdicht, oft gegessen zuerst; Pizza (wenig Eiweiß je kcal) nie

const ideas = mealSuggestions({ nutrition: nut, today: day(0), now: at(16), remaining: { kcal: 600, protein: 40 } });
ok(ideas.length === 3 && ideas[0].name.startsWith('ESN') && !ideas.some((x) => x.name === 'Pizza'), `Nachmittag, 600 kcal/40 g offen: ${ideas.map((x) => x.name).join(', ')}`);
ok(mealSuggestions({ nutrition: {}, today: day(0), now: at(16), remaining: { kcal: 600, protein: 40 } }).length === 3, 'ohne eigene Einträge → Standard-Vorschläge (Skyr, Shake …)');

console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
