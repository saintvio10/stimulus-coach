// Endscreen-Statistik: Kalorien und Vergleich je Übung zum letzten Mal
import { bodyWeightAt, compareSet, estimateKcal, exerciseComparison } from '../src/engine/sessionStats';
import { defaultData } from './profile-fixture';
import type { Session, SetLog } from '../src/lib/types';
const d = defaultData();
let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const t0 = Date.parse('2026-11-01T17:00:00+01:00');
const se = (id: string, sets: [number, number, number?][], extra: Partial<SetLog> = {}) => ({
  uid: 'u' + Math.random(), exerciseId: id, repMin: 8, repMax: 12, targetRir: 1, restSec: 120, recWeight: null, skipped: false, note: '',
  sets: sets.map(([w, r, rir], k) => ({ id: 's' + k + Math.random(), weight: w, reps: r, rir: rir ?? 1, failure: false, done: true, doneAt: t0 + k * 1e5, note: '', ...extra }) as SetLog),
});
const sess = (id: string, day: number, exs: ReturnType<typeof se>[], status: Session['status'] = 'done'): Session => ({
  id, date: `2026-11-${String(day).padStart(2, '0')}`, startedAt: t0 + (day - 1) * 864e5, endedAt: t0 + (day - 1) * 864e5 + 3.6e6, status, title: 't', split: 'full', plannedMinutes: 60, exercises: exs,
});
const h = [
  sess('a', 3, [se('preacher-curl', [[20, 10], [20, 9]]), se('pushup', [[0, 15], [0, 12]])]),
  sess('b', 10, [se('preacher-curl', [[22.5, 9], [22.5, 8]]), se('pushup', [[0, 16], [0, 14]])]),
  sess('c', 17, [se('preacher-curl', [[22.5, 11], [22.5, 10]])]),
];
const today = sess('now', 24, [se('preacher-curl', [[25, 9], [25, 8]]), se('pushup', [[0, 18], [0, 15]]), se('lat-pulldown', [[60, 10]])], 'active');
const all = [...h, today];
const c = exerciseComparison(today, all, d.exercises);
const curl = c.find((x) => x.id === 'preacher-curl')!;
console.log(curl);
ok(curl.prevBest?.weight === 22.5 && curl.prevBest.reps === 11 && curl.prevBest.date === '2026-11-17', 'letztes Mal = bester Satz der letzten Einheit mit dieser Übung (22,5 × 11)');
ok(curl.best.weight === 25 && curl.best.reps === 9, 'heute bester Satz 25 × 9');
ok(curl.pct != null && curl.pct > 0, `25×9 > 22,5×11 im e1RM → Fortschritt (${curl.pct?.toFixed(1)} %)`);
ok(curl.history.length === 4 && curl.history[3] === curl.value, 'Verlauf: 3 alte Einheiten + heute');
ok(curl.first?.date === '2026-11-03' && curl.first.pct > 10, `seit Beginn +${curl.first?.pct.toFixed(0)} %`);
const pu = c.find((x) => x.id === 'pushup')!;
ok(!pu.weighted && pu.value === 18 && pu.prevValue === 16, 'Körpergewicht: Vergleich über den besten Satz (18 vs 16) – unabhängig von der Satzzahl');
// Satz-für-Satz-Regel
ok(compareSet({ weight: 50, reps: 11 }, { weight: 50, reps: 10 }).verdict === 'better' && compareSet({ weight: 50, reps: 11 }, { weight: 50, reps: 10 }).repDiff === 1, 'gleiches Gewicht, 1 Wdh. mehr → besser (+1 Wdh.)');
ok(compareSet({ weight: 47.5, reps: 13 }, { weight: 50, reps: 10 }).verdict === 'better', '5 % weniger Gewicht, 3 Wdh. mehr → besser (Epley)');
ok(compareSet({ weight: 47.5, reps: 12 }, { weight: 50, reps: 10 }).verdict === 'same', '5 % weniger Gewicht, 2 Wdh. mehr → etwa gleich');
ok(compareSet({ weight: 52.5, reps: 9 }, { weight: 50, reps: 10 }).verdict === 'better', 'mehr Gewicht, 1 Wdh. weniger → besser (normale Steigerung)');
ok(compareSet({ weight: 35, reps: 15 }, { weight: 50, reps: 8 }).verdict === 'na', '30 % weniger Gewicht → nicht vergleichbar');
ok(compareSet({ weight: 50, reps: 10 }, null).verdict === 'new', 'Satz gab es letztes Mal nicht → neu');
{
  // nur 2 statt 3 Sätze, bester Satz gleich, aber Satz 2 besser → trotzdem „stärker“
  const hh = [sess('p1', 10, [se('preacher-curl', [[22.5, 10], [22.5, 8], [22.5, 7]])])];
  const tt = sess('n', 24, [se('preacher-curl', [[22.5, 10], [22.5, 9]])], 'active');
  const kk = exerciseComparison(tt, [...hh, tt], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(kk.trend === 'flat' && kk.improved && kk.setDiffs[1].verdict === 'better', `2 statt 3 Sätze, Satz 2 besser (+1 Wdh.) → grün markiert (improved)`);
}
{
  // Beispiel: 10 kg – letztes Mal 10 und 9 Wdh., heute 11 und 10 → beide Sätze besser
  const hh = [sess('q1', 10, [se('preacher-curl', [[10, 10], [10, 9]])])];
  const tt = sess('q', 24, [se('preacher-curl', [[10, 11], [10, 10]])], 'active');
  const kk = exerciseComparison(tt, [...hh, tt], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(kk.setDiffs.every((x) => x.verdict === 'better' && x.repDiff === 1), 'jeder Satz +1 Wdh. → jeder Satz „besser“');
}
// Reihenfolge: deutlich später in der Einheit
{
  const fill = [se('lat-pulldown', [[60, 10]]), se('pushup', [[0, 15]])];
  const hh = [sess('r1', 10, [se('preacher-curl', [[22.5, 10], [22.5, 9]]), ...fill])]; // letztes Mal als 1. Übung
  const small = sess('r2', 24, [...fill, se('preacher-curl', [[22.5, 9], [22.5, 8]])], 'active'); // heute als 3. Übung, −1 Wdh.
  const k1 = exerciseComparison(small, [...hh, small], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k1.positionDelta === 2 && k1.trend === 'later' && k1.setDiffs.every((x) => x.verdict === 'later'), `2 Plätze später, −1 Wdh. → grau „später in der Einheit“ statt rot (${k1.trend})`);
  const big = sess('r3', 24, [...fill, se('preacher-curl', [[22.5, 5], [22.5, 4]])], 'active'); // deutlicher Einbruch
  const k2 = exerciseComparison(big, [...hh, big], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k2.trend === 'down' && k2.setDiffs[0].verdict === 'worse', `deutlicher Einbruch (> 10 %) bleibt rot, auch wenn später (${k2.trend})`);
  const good = sess('r4', 24, [...fill, se('preacher-curl', [[22.5, 11], [22.5, 9]])], 'active');
  const k3 = exerciseComparison(good, [...hh, good], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k3.trend === 'up' && k3.setDiffs[0].despite === true && k3.notes.some((n) => /trotz/.test(n)), 'besser trotz späterer Position → 💪-Hinweis');
  const same = sess('r5', 24, [se('preacher-curl', [[22.5, 9], [22.5, 8]]), ...fill], 'active'); // gleiche Position, −1 Wdh.
  const k4 = exerciseComparison(same, [...hh, same], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k4.trend === 'down', 'gleiche Position, weniger Wdh. → weiterhin rot');
}
// Weniger Sätze (z. B. Gym schließt) ≠ schwächer
{
  const t1 = sess('now1', 24, [se('pushup', [[0, 16]]), se('preacher-curl', [[22.5, 9]])], 'active');
  const c1 = exerciseComparison(t1, [...h, t1], d.exercises);
  const p1 = c1.find((x) => x.id === 'pushup')!;
  ok(p1.trend === 'flat' && p1.notes.some((n) => /1 statt 2 Sätze/.test(n)), `1 statt 2 Sätze bei gleichem besten Satz → gleich, mit Hinweis (${p1.trend}; ${p1.notes.join(' | ')})`);
  const k1 = c1.find((x) => x.id === 'preacher-curl')!;
  ok(k1.volumePct == null, 'Volumen-% nur bei gleicher Satzzahl');
}
// Deutlich leichteres Gewicht ohne gemeinsames Gewicht → nicht vergleichbar statt „schwächer“
{
  const t2 = sess('now2', 24, [se('preacher-curl', [[15, 12], [15, 11]])], 'active');
  const k2 = exerciseComparison(t2, [...h, t2], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k2.trend === 'na' && k2.pct == null && k2.basis === 'none', `15 kg statt 22,5 kg, kein gleiches Gewicht → „anderes Gewicht“ (${k2.trend})`);
}
// Leichter, aber ein gleiches Gewicht in beiden Einheiten → Vergleich am gleichen Gewicht
{
  const t3 = sess('now3', 24, [se('preacher-curl', [[15, 14], [22.5, 10]])], 'active');
  const h3 = [...h.slice(0, 2), sess('b2', 10, [se('preacher-curl', [[30, 6], [22.5, 9]])])];
  const k3 = exerciseComparison(t3, [...h3, t3], d.exercises).find((x) => x.id === 'preacher-curl')!;
  ok(k3.basis === 'sameWeight' && k3.sameWeight?.weight === 22.5 && k3.trend === 'up', `bestes Gewicht 30 → 22,5: Vergleich bei 22,5 kg (10 vs 9 Wdh.) → stärker (${k3.trend})`);
}
ok(pu.prevBest?.date === '2026-11-10', 'Körpergewicht: letzte Einheit mit der Übung, nicht die letzte Einheit überhaupt');
const lat = c.find((x) => x.id === 'lat-pulldown')!;
ok(lat.pct == null && lat.prevBest == null && lat.first == null, 'neue Übung: kein Vergleich, „Startwert“');
// L/R getrennt: schwächere Seite zählt
const lr = sess('lr', 25, [se('preacher-curl', [[25, 0]], { repsL: 10, repsR: 8, reps: 10 })], 'active');
const c2 = exerciseComparison(lr, [...h, lr], d.exercises)[0];
ok(c2.best.reps === 8, 'L/R getrennt: schwächere Seite zählt (8)');
// nicht abgeschlossene Einheiten zählen nicht
const ab = { ...sess('x', 20, [se('preacher-curl', [[40, 12]])]), status: 'active' as const };
const c3 = exerciseComparison(today, [...all, ab], d.exercises).find((x) => x.id === 'preacher-curl')!;
ok(c3.prevBest?.date === '2026-11-17', 'abgebrochene/aktive Einheiten zählen nicht als „letztes Mal“');
// mehr Gewicht, weniger Wdh. = normale Steigerung
ok(curl.trend === 'up', 'e1RM gestiegen → up');
const hv = sess('hv', 26, [se('preacher-curl', [[25, 6]])], 'active');
const c4 = exerciseComparison(hv, [...h, hv], d.exercises)[0];
console.log('  25×6 nach 22,5×11:', c4.pct?.toFixed(1), '%', c4.trend, c4.weightUp);
ok(c4.trend === 'up' && c4.weightUp === 2.5 && (c4.pct ?? 0) < 0, '+2,5 kg mit weniger Wdh. → als Fortschritt (+2,5 kg), nicht rot');
const hv2 = sess('hv2', 26, [se('preacher-curl', [[25, 4]])], 'active');
const c5 = exerciseComparison(hv2, [...h, hv2], d.exercises)[0];
ok(c5.trend === 'down' && c5.weightUp == null, `+2,5 kg aber Wdh. eingebrochen (${c5.pct?.toFixed(0)} %) → Rückgang`);
const lo = sess('lo', 26, [se('preacher-curl', [[22.5, 9]])], 'active');
ok(exerciseComparison(lo, [...h, lo], d.exercises)[0].trend === 'down', 'gleiches Gewicht, weniger Wdh. → Rückgang');
const eq = sess('eq', 26, [se('preacher-curl', [[22.5, 11]])], 'active');
ok(exerciseComparison(eq, [...h, eq], d.exercises)[0].trend === 'flat', 'gleich → gehalten');
ok(lat.trend === 'new', 'neue Übung → new');
// Punkt 19 (Testbericht): Beinbeuger mit mehr Gewicht/mehr Wdh. darf nicht „schwächer“ sein – auch wenn letztes Mal RIR 2 (vorausgefüllt) und heute RIR 0 eingetragen ist
{
  const lc = (date: string, sets: [number, number, number][], st: Session['status'] = 'done') => sess(date.slice(8) === '26' ? 'l26' : 'l' + date, Number(date.slice(8)), [{ ...se('seated-leg-curl', sets.map(([w, r, rir]) => [w, r, rir])) }], st);
  const prev = lc('2026-11-26', [[30, 12, 2], [35, 8, 2], [35, 8, 2]]);
  const now = lc('2026-11-28', [[35, 9, 0], [35, 9, 0], [35, 8, 0]], 'active');
  const c = exerciseComparison(now, [prev, now], d.exercises)[0];
  console.log('  Beinbeuger:', c.best, 'vs', c.prevBest, '→', c.pct?.toFixed(1), '%', c.trend, '| Sätze', JSON.stringify(c.sets), 'vs', JSON.stringify(c.prevSets), 'Volumen', c.volumePct?.toFixed(1));
  ok(c.trend === 'up' && (c.pct ?? 0) > 0, 'Beinbeuger 35×9 (RIR 0) nach 35×8 (RIR 2): Fortschritt statt „−2 %“');
  ok(c.prevBest?.date === '2026-11-26' && c.prevSets.length === 3 && c.sets.length === 3, 'Vergleichseinheit und alle Sätze sichtbar');
  // eindeutiger Vergleich: gleiche Übung, gleiche Satzanzahl, jeder Satz mehr Gewicht UND mehr Wdh.
  const a = lc('2026-11-20', [[30, 8, 1], [30, 8, 1], [30, 7, 1]]);
  const b = lc('2026-11-27', [[35, 9, 1], [35, 9, 1], [35, 8, 1]], 'active');
  const cb = exerciseComparison(b, [a, b], d.exercises)[0];
  ok(cb.trend === 'up' && (cb.pct ?? 0) > 10 && (cb.volumePct ?? 0) > 0, `eindeutig besser: +${cb.pct?.toFixed(1)} % Leistung, Volumen +${cb.volumePct?.toFixed(0)} %, Vorzeichen positiv`);
  const bDone = { ...b, status: 'done' as const };
  const aLater = { ...a, id: 'later', status: 'active' as const, startedAt: b.startedAt + 1 };
  const cr = exerciseComparison(aLater, [bDone, aLater], d.exercises)[0];
  ok(cr.trend === 'down' && (cr.pct ?? 0) < 0, `umgekehrt (schlechter): ${cr.pct?.toFixed(1)} % → Rückgang`);
}
// Kalorien
ok(estimateKcal(60, 80) === 400, '60 min × 80 kg × MET 5 = 400 kcal');
ok(estimateKcal(47, 78) === 305, '47 min × 78 kg → 305 kcal (auf 5 gerundet)');
const body = [{ date: '2026-10-01', weight: 80 }, { date: '2026-11-20', weight: 82 }, { date: '2026-11-30', weight: 83 }];
ok(bodyWeightAt(body, '2026-11-24').kg === 82, 'Körpergewicht: letzter Eintrag vor dem Trainingstag');
ok(bodyWeightAt(body, '2026-09-01').kg === 80, 'vor dem ersten Eintrag: erster Eintrag');
ok(!bodyWeightAt([], '2026-11-24').measured && bodyWeightAt([], '2026-11-24').kg === 75, 'ohne Eintrag: 75 kg angenommen');
console.log(fails ? `\n${fails} FEHLER` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
