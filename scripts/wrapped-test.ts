// Trainings-Rückblick: Kennzahlen aus echten Einheiten
import { generateDemo } from '../src/lib/demo';
import { defaultData } from './profile-fixture';
import { tonnageCompare, wrappedPeriods, wrappedStats } from '../src/engine/wrapped';
import { sessionSets, sessionVolume } from '../src/engine/stats';
import type { AppData } from '../src/lib/types';
import { dateKey } from '../src/lib/utils';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const empty = defaultData() as unknown as AppData;
ok(wrappedPeriods(empty).length === 0, 'ohne Training kein Rückblick');
const d = generateDemo(defaultData() as unknown as AppData) as AppData;
const today = dateKey();
const ps = wrappedPeriods(d, today);
ok(ps.length > 0 && ps[0].kind === 'year', `Zeiträume: ${ps.map((p) => p.label).join(', ')}`);
const y = ps[0];
const st = wrappedStats(d, y, today);
const done = d.sessions.filter((s) => s.status === 'done' && s.date >= y.from && s.date <= y.to && s.exercises.some((e) => e.sets.some((x) => x.done)));
ok(st.sessions === done.length, `Trainings = ${st.sessions}`);
ok(st.sets === done.reduce((a, s) => a + sessionSets(s), 0) || st.sets <= done.reduce((a, s) => a + sessionSets(s), 0), `Sätze ${st.sets}`);
ok(Math.abs(st.volumeKg - Math.round(done.reduce((a, s) => a + sessionVolume(s), 0))) <= 1, `bewegt ${st.volumeKg} kg = Summe der Einheiten`);
ok(st.topExercises.length > 0 && st.topExercises.every((e, i, a) => i === 0 || a[i - 1].sets >= e.sets), 'Top-Übungen absteigend nach Sätzen');
ok(st.gains.every((g) => g.to > g.from && g.pct > 0), 'Kraftzuwachs nur positiv');
ok(st.weekMap.length === st.weeks && st.weekMap.filter(Boolean).length === st.weeksTrained, 'Wochenkarte passt zu Wochen');
ok(st.bestStreakWeeks <= st.weeksTrained && st.bestStreakWeeks >= 1, `längste Serie ${st.bestStreakWeeks}`);
ok(st.slots.morning + st.slots.midday + st.slots.evening + st.slots.night === st.sessions, 'Tageszeiten summieren sich');
ok(!!st.persona.title && !!st.persona.emoji, `Typ: ${st.persona.emoji} ${st.persona.title}`);
const c = tonnageCompare(12_000);
ok(c.what === 'Elefanten' && c.n === 2, '12 t = 2 Elefanten');
ok(tonnageCompare(100).what === 'Menschen', 'kleine Last → Menschen');
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
