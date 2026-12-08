// Ernährung: fehlende Makros, vollständige Tage, Zielkorridor, Empfehlung mit Zufuhr, Suche/Fehler, Bearbeiten, Rezepte, Vorschläge
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
import { dayTargets, intakeStats, kcalStatus, mealSuggestions, optNum, scaleEntry, sumEntries } from '../src/engine/meals';
import { calorieAdvice } from '../src/engine/stats';
import { _resetSearchState, offSearch, recipeItem, searchBasics } from '../src/lib/foods';
import { defaultData } from './profile-fixture';
import type { AppData, FoodEntry, NutritionDay } from '../src/lib/types';
import { addDays } from '../src/lib/utils';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const E = (kcal: number, extra: Partial<FoodEntry> = {}): FoodEntry => ({ id: Math.random().toString(36).slice(2), name: 'x', kcal, ...extra });

(async () => {
  console.log('— 1. Fehlende Nährwerte');
  const s1 = sumEntries([E(400, { protein: 30, carbs: 50, fat: 10 }), E(250, { protein: 20 }), E(100, { protein: 0, carbs: 0, fat: 0 })]);
  ok(s1.carbs === 50 && s1.unknown.carbs === 1 && s1.fat === 10 && s1.unknown.fat === 1, `KH/Fett fehlen bei 1 Eintrag → Summe ${s1.carbs} g ist Untergrenze („≥“), nicht vollständig`);
  ok(s1.unknown.protein === 0 && s1.protein === 50, 'Eintrag mit echten 0 g zählt als bekannt (0 ≠ unbekannt)');
  const s2 = sumEntries([E(300), E(200)]);
  ok(s2.unknown.carbs === 2 && s2.count === 2, 'nur kcal bekannt → KH „?“ (alle unbekannt) statt „0 g“');
  ok(optNum('') === undefined && optNum('0') === 0 && optNum('12,5') === 12.5 && optNum('abc') === undefined, 'Eingabe: leer = unbekannt, „0“ = 0, Komma erlaubt');

  console.log('— 2. Vollständig erfasste Tage');
  const nut: Record<string, NutritionDay> = {
    '2026-12-01': { creatine: false, complete: true, entries: [E(2900, { protein: 150 })] },
    '2026-12-02': { creatine: false, complete: true, entries: [E(3100, { protein: 160 })] },
    '2026-12-03': { creatine: false, entries: [E(180, { protein: 14 })] }, // nur ein Snack, nicht bestätigt
    '2026-12-05': { creatine: false, complete: true, entries: [E(2700)] }, // Eiweiß unbekannt
  };
  const st = intakeStats(nut, '2026-12-01', '2026-12-07');
  ok(st.complete === 3 && st.partial === 1 && st.days === 7, `7 Tage: ${st.complete} vollständig, ${st.partial} teilweise, 3 ohne Einträge`);
  ok(st.avgKcal === (2900 + 3100 + 2700) / 3, `Ø ${st.avgKcal} kcal nur aus vollständigen Tagen – der Snack-Tag (180 kcal) zieht nicht runter`);
  ok(st.avgProtein === 155 && st.proteinDays === 2, 'Ø Eiweiß nur aus Tagen, an denen Eiweiß bekannt ist (2 Tage)');

  console.log('— 4. Zielkorridor');
  const t = dayTargets({ kcalMin: 2800, kcalMax: 3000, protein: 150, creatine: 5, sleepMin: 7, sleepMax: 9 }, 75);
  ok(kcalStatus(2950, t).state === 'in', '2.950 kcal bei 2.800–3.000 → „Im Zielbereich“ (nicht „zu viel“)');
  ok(kcalStatus(2800, t).state === 'in' && kcalStatus(3000, t).state === 'in', 'Grenzen 2.800 und 3.000 gehören dazu');
  ok(kcalStatus(2799, t).state === 'below' && kcalStatus(3001, t).state === 'above' && kcalStatus(3001, t).toMax === -1, '2.799 darunter, 3.001 darüber (+1)');

  console.log('— 3. Kalorienempfehlung mit tatsächlicher Zufuhr');
  const today = '2026-12-08';
  const mk = (kgPerWeek: number, intake: number | null, completeDays: number) => {
    const d = structuredClone(defaultData()) as AppData;
    d.profile.experience = 'intermediate';
    d.settings.targets.kcalMin = 2800;
    d.settings.targets.kcalMax = 3000;
    d.settings.kcalChangedOn = undefined;
    d.body = Array.from({ length: 21 }, (_, i) => ({ id: `b${i}`, date: addDays(today, -20 + i), weight: +(75 + (kgPerWeek / 7) * i).toFixed(2) }));
    d.nutrition = {};
    for (let i = 1; i <= completeDays && intake != null; i++) d.nutrition[addDays(today, -i)] = { creatine: false, complete: true, entries: [E(intake, { protein: 150 })] };
    d.nutrition[addDays(today, -15)] = { creatine: false, entries: [E(300)] };
    return d;
  };
  const a1 = calorieAdvice(mk(0, 2450, 10), today);
  ok(a1.status === 'adherence' && a1.delta === 0, `stagniert, isst aber nur Ø 2.450 statt 2.900 → „${a1.title}“, keine Erhöhung`);
  const a2 = calorieAdvice(mk(0, 2900, 10), today);
  ok(a2.status === 'low' && a2.delta >= 100 && /geschätzter Bedarf ≈ 2.900/.test(a2.text) && a2.basis === 'trend+intake', `stagniert bei Ø 2.900 → +${a2.delta} kcal, Begründung mit Bedarf ≈ 2.900`);
  const a3 = calorieAdvice(mk(0, null, 0), today);
  ok(a3.status === 'low' && a3.basis === 'trend' && /Unsicher/.test(a3.text) && /0 von/.test(a3.text), 'ohne vollständige Tage: Empfehlung nur aus Trend + Unsicherheit erklärt');
  const a4 = mk(0, 2900, 10);
  a4.settings.kcalChangedOn = addDays(today, -5);
  ok(calorieAdvice(a4, today).status === 'unknown', '14-Tage-Wartezeit nach einer Änderung bleibt');
  const a5 = mk(0, 2900, 10);
  a5.body = a5.body.slice(-4);
  ok(calorieAdvice(a5, today).status === 'unknown', 'Mindestdatenbasis (6 Messungen/14 Tage) bleibt');

  console.log('— 5. Lebensmittelsuche');
  ok(searchBasics('skyr').length === 1 && searchBasics('skyr')[0].kcal100 === 63, '„Skyr“ hat immer einen Treffer (Grundnahrungsmittel, offline)');
  const fake = (status: number, body: unknown) => (async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })) as unknown as typeof fetch;
  let now = 1_000_000;
  _resetSearchState();
  const r429 = await offSearch('skyr', fake(429, {}), now);
  ok(r429.status === 'rate', 'HTTP 429 (Limit) → „bitte warten“, nicht „Nichts gefunden“');
  now += 7000;
  const r503 = await offSearch('skyr', fake(503, {}), now);
  ok(r503.status === 'http' && 'httpStatus' in r503 && r503.httpStatus === 503, 'HTTP 503 → Fehlermeldung mit Status');
  now += 7000;
  const off = await offSearch('skyr', (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch, now);
  ok(off.status === 'offline', 'Verbindungsausfall → „keine Verbindung“');
  now += 7000;
  const empty = await offSearch('xyzunbekannt', fake(200, { products: [], count: 0 }), now);
  ok(empty.status === 'empty' && empty.withoutKcal === 0, 'echte leere Trefferliste → „keine Treffer“');
  now += 7000;
  const noK = await offSearch('nurkj', fake(200, { products: [{ product_name: 'A', nutriments: {} }], count: 1 }), now);
  ok(noK.status === 'empty' && noK.withoutKcal === 1, 'Treffer ohne Kalorienangabe → wird so benannt');
  now += 7000;
  const good = await offSearch('Skyr', fake(200, { products: [{ product_name: 'Skyr Natur', nutriments: { 'energy-kcal_100g': 63, proteins_100g: 11 } }], count: 120 }), now);
  ok(good.status === 'ok' && good.items.length === 1 && good.total === 120, 'Treffer: 1 von 120 angezeigt');
  const again = await offSearch('skyr ', fake(500, {}), now + 1000);
  ok(again.status === 'ok' && again.cached === true, 'gleiche Suche → aus dem Cache, keine neue Anfrage');
  const tooSoon = await offSearch('quark', fake(200, { products: [] }), now + 2000);
  ok(tooSoon.status === 'rate' && tooSoon.waitS === 4, 'neue Suche nach 2 s → Begrenzung (6 s Abstand), Wartezeit genannt');

  console.log('— 6. Bearbeiten');
  const sc = scaleEntry({ kcal: 180, protein: 14, carbs: undefined, fat: 6 }, 45, 90);
  ok(sc.kcal === 360 && sc.protein === 28 && sc.fat === 12 && sc.carbs === undefined, 'Menge 45 → 90 g: alles verdoppelt, unbekannte KH bleiben unbekannt');

  console.log('— 7. Rezepte');
  const rec = recipeItem({ name: 'Chili', totalG: 2000, servings: 4, ingredients: [
    { name: 'Rinderhack', grams: 500, kcal: 1270, protein: 85, carbs: 0, fat: 100 },
    { name: 'Kidneybohnen', grams: 500, kcal: 450, protein: 30, carbs: 60, fat: 2 },
    { name: 'Tomaten', grams: 800, kcal: 160, protein: 8, carbs: 24, fat: 1 },
  ] });
  ok(rec.servingG === 500 && rec.kcal100 === 94 && rec.protein100 === 6.2, `Chili 2 kg / 4 Portionen → 1 Portion 500 g ≈ ${Math.round(rec.kcal100 * 5)} kcal, ${Math.round(rec.protein100 * 5)} g Eiweiß`);
  const rec2 = recipeItem({ name: 'X', totalG: 300, servings: 2, ingredients: [{ name: 'a', grams: 100, kcal: 100, protein: 5 }, { name: 'b', grams: 200, kcal: 200, protein: 10, carbs: 30, fat: 5 }] });
  ok(rec2.carbs100 === undefined && rec2.fat100 === undefined && rec2.protein100 === 5, 'eine Zutat ohne KH/Fett → Rezept-KH/Fett unbekannt (nicht zu niedrig)');

  console.log('— 8. Vorschläge');
  const hist: Record<string, NutritionDay> = {};
  for (let i = 1; i <= 7; i++)
    hist[addDays(today, -i)] = { creatine: false, entries: [
      E(180, { name: 'Proteinriegel', protein: 14, meal: 'snack' }),
      E(700, { name: 'Pasta Bolognese', protein: 35, meal: 'dinner' }),
      E(330, { name: 'Thunfischsalat', protein: 40, meal: 'dinner' }),
    ] };
  const at = (h: number) => new Date(2026, 11, 8, h);
  const sug = mealSuggestions({ nutrition: hist, today, now: at(19), remaining: { kcal: 500, protein: 40 } });
  ok(!sug.some((x) => x.name === 'Pasta Bolognese'), 'Pasta (700 kcal) sprengt 500 kcal Rest → nicht vorgeschlagen');
  ok(sug[0].name === 'Thunfischsalat', `abends 500 kcal / 40 g offen → zuerst ${sug[0].name} (${sug[0].why})`);
  const sugEx = mealSuggestions({ nutrition: hist, today, now: at(19), remaining: { kcal: 500, protein: 40 }, prefs: { like: [], exclude: ['thunfisch'] } });
  ok(!sugEx.some((x) => /thunfisch/i.test(x.name)), 'Ausschluss „thunfisch“ wird beachtet');
  const sugLike = mealSuggestions({ nutrition: hist, today, now: at(19), remaining: { kcal: 500, protein: 40 }, prefs: { like: ['skyr'], exclude: [] } });
  ok(sugLike[0].name.startsWith('Skyr'), `Vorliebe „skyr“ → zuerst ${sugLike[0].name}`);
  ok(mealSuggestions({ nutrition: hist, today, now: at(19), remaining: { kcal: 50, protein: 40 } }).length === 0, 'kaum kcal übrig → keine Vorschläge');

  console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
  if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
})();
