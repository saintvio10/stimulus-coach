// Automatische Kalorienanpassung aus dem Gewichtstrend
import { applyCalorieChange, autoCalorieChange } from '../src/engine/stats';
import { defaultData } from './profile-fixture';
import type { AppData } from '../src/lib/types';
import { addDays } from '../src/lib/utils';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const today = '2026-12-08';
const make = (perDay: number): AppData => {
  const d = structuredClone(defaultData()) as AppData;
  d.profile.experience = 'intermediate'; // Korridor 0,25–0,5 %/Woche
  d.settings.targets.kcalMin = 2800;
  d.settings.targets.kcalMax = 3000;
  d.settings.kcalChangedOn = undefined;
  d.settings.kcalLog = undefined;
  d.body = Array.from({ length: 21 }, (_, i) => ({ id: `b${i}`, date: addDays(today, -20 + i), weight: +(75 + perDay * i).toFixed(2) }));
  return d;
};

// stagniert (0 kg/Woche) → hoch
const flat = make(0);
const c1 = autoCalorieChange(flat, today);
ok(!!c1 && c1.delta >= 100 && c1.delta <= 250, `Gewicht stagniert → automatisch +${c1?.delta} kcal (${c1?.reason})`);
applyCalorieChange(flat, c1!.delta, c1!.reason, true, today);
ok(flat.settings.targets.kcalMin === 2800 + c1!.delta && flat.settings.kcalChangedOn === today && flat.settings.kcalLog?.[0].auto === true && flat.settings.kcalLog[0].from === 2900, 'Ziel verschoben, Datum und Protokoll gesetzt');
ok(autoCalorieChange(flat, addDays(today, 5)) === null, 'innerhalb von 14 Tagen keine zweite Änderung');

// zu schnell (+1 kg/Woche) → runter
const fast = make(1 / 7);
const c2 = autoCalorieChange(fast, today);
ok(!!c2 && c2.delta < 0, `Zunahme zu schnell → automatisch ${c2?.delta} kcal`);

// im Korridor (~0,35 %/Woche) → nichts
const good = make((75 * 0.0035) / 7);
ok(autoCalorieChange(good, today) === null, 'Zunahme im Korridor → keine Änderung');

// ausgeschaltet / Beispieldaten / zu wenige Messungen → nichts
const off = make(0);
off.settings.kcalAuto = false;
ok(autoCalorieChange(off, today) === null, 'automatisch aus → keine Änderung');
const demo = make(0);
demo.body[0].demo = true;
ok(autoCalorieChange(demo, today) === null, 'mit Beispieldaten → keine Änderung');
const few = make(0);
few.body = few.body.slice(-4);
ok(autoCalorieChange(few, today) === null, 'nur 4 Messungen → keine Änderung (Startwert bleibt)');

console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
