// Automatische Dauer mit persönlicher Obergrenze
import { generateDemo } from '../src/lib/demo';
import { defaultData } from './profile-fixture';
import { buildPlan, recommendMinutes } from '../src/engine/planner';
import type { AppData } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const d = generateDemo(defaultData() as unknown as AppData) as AppData;
d.settings.autoMinutes = true;
const free = buildPlan(d, Date.now()).sessions.filter((s) => !s.rest);
const maxFree = Math.max(...free.map((s) => s.estMinutes));
for (const cap of [60, 90]) {
  d.settings.maxMinutes = cap;
  const ss = buildPlan(d, Date.now()).sessions.filter((s) => !s.rest);
  const worst = Math.max(...ss.map((s) => s.estMinutes));
  ok(worst <= cap + 3, `Obergrenze ${cap} min: längste Einheit ${worst} min (ohne Grenze ${maxFree} min)`);
  const rec = recommendMinutes(d, ss[0].date);
  ok(!rec || rec.full <= cap + 15, `Empfehlung respektiert die Grenze (${rec?.full} min)`);
}
d.settings.maxMinutes = 60;
d.planOptions.dayMinutes = { [buildPlan(d, Date.now()).sessions.find((s) => !s.rest)!.date]: 120 };
const fixed = buildPlan(d, Date.now()).sessions.find((s) => !s.rest)!;
ok(fixed.estMinutes > 63, `fest gewählte 120 min gehen vor (${fixed.estMinutes} min)`);
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
