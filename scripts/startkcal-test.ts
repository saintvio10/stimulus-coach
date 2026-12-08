// Startempfehlung Kalorien ohne ausreichenden Gewichtsverlauf
import { calorieAdvice, startingCalories } from '../src/engine/stats';
import { defaultData } from './profile-fixture';
import type { AppData } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const today = '2026-12-08';
const base = (): AppData => {
  const d = structuredClone(defaultData()) as AppData;
  d.profile = { ...d.profile, weight: 80, height: 182, age: 28, experience: 'intermediate' };
  d.body = [];
  d.sessions = [];
  d.settings.sessionsPerWeek = 3;
  return d;
};

const d = base();
ok(calorieAdvice(d, today).status === 'unknown', 'ohne Messungen: Trend-Empfehlung noch unbekannt');
const e0 = startingCalories(d, today);
ok(e0.basis === 'weight' && e0.rec >= 2700 && e0.rec <= 3100, `ohne Geschlecht grob aus Gewicht: Erhalt ${e0.maintenance}, Start ${e0.rec} kcal`);
d.profile.sex = 'm';
const e1 = startingCalories(d, today);
// Mifflin Mann: 10·80 + 6,25·182 − 5·28 + 5 = 1802,5; × 1,6 = 2884 → 2900; +10 % = 3190 → 3200 (auf 50 gerundet)
ok(e1.basis === 'mifflin' && e1.maintenance === 2900 && e1.rec === 3200, `Mann 80 kg/182 cm/28 J., 3×/Woche: Erhalt ${e1.maintenance}, Start ${e1.rec} kcal`);
d.profile.sex = 'f';
const e2 = startingCalories(d, today);
ok(e2.maintenance <= e1.maintenance - 250, `Frau gleiche Maße: Erhalt ${e2.maintenance} kcal (niedriger)`);
d.profile.sex = 'm';
d.profile.experience = 'advanced';
ok(startingCalories(d, today).rec < e1.rec, 'sehr erfahren: kleinerer Überschuss (+5 %)');
d.profile.experience = 'intermediate';
d.body = [{ id: 'b1', date: '2026-12-05', weight: 84 }, { id: 'b2', date: '2026-12-07', weight: 84.4 }];
ok(Math.abs(startingCalories(d, today).weight - 84.2) < 1e-9, 'nutzt den Schnitt der Messungen der letzten 14 Tage statt Profilgewicht');
// erst seit wenigen Tagen geloggt: 4 Trainings in 5 Tagen ≠ 1×/Woche
{
  const e = base();
  e.profile.sex = 'm';
  e.sessions = ['2026-11-26', '2026-11-27', '2026-11-29', '2026-11-30'].map((date, i) => ({ id: `s${i}`, date, status: 'done' })) as unknown as AppData['sessions'];
  const r = startingCalories(e, '2026-11-30');
  ok(r.perWeek === 4 && r.pal === 1.65, `neu geloggt (4 Einheiten in 5 Tagen) → ${r.perWeek}×/Woche, Faktor ${r.pal}`);
}
console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
