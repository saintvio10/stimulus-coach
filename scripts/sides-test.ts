// Links-rechts-Auswertung: nur getrennt gemessene Sätze, kein Urteil aus einem schwachen Satz, Daten unverändert
import { sideBalance, sideMeasured } from '../src/engine/sides';
import { sessionSets, sessionVolume, exerciseSeries } from '../src/engine/stats';
import { defaultData } from './profile-fixture';
import type { AppData, Session, SetLog } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const d = defaultData() as unknown as AppData;
const ex = d.exercises.find((e) => e.unilateral)!;
ok(!!ex, `einseitige Übung: ${ex?.name}`);
let n = 0;
const ses = (date: string, sets: [number, number, SetLog['sides']?][], extra: Partial<Session['exercises'][number]> = {}): Session => ({
  id: `s${++n}`, date, startedAt: Date.parse(`${date}T17:00:00Z`), endedAt: Date.parse(`${date}T18:00:00Z`), status: 'done', title: 't', split: '', plannedMinutes: 60,
  exercises: [{ uid: `u${n}`, exerciseId: ex.id, repMin: 8, repMax: 12, targetRir: 1, restSec: 90, recWeight: 20, skipped: false, note: '', ...extra,
    sets: sets.map(([l, r, sides], i) => ({ id: `x${n}${i}`, weight: 20, reps: Math.min(l, r), repsL: l, repsR: r, sides, rir: 1, failure: false, done: true, note: '' })) }],
});

// gemeinsam eingetragen (🔗) wird nie als gemessene Seite dargestellt
const linked = [ses('2026-11-01', [[10, 10, 'linked'], [9, 9, 'linked']]), ses('2026-11-04', [[10, 10], [9, 9]])];
const a0 = sideBalance(ex.id, linked);
ok(a0.verdict === 'none' && a0.points.length === 0 && a0.linkedSets === 4, `nur verknüpft → keine Seitenwerte (${a0.linkedSets} Sätze ignoriert)`);
ok(!sideMeasured(linked[1].exercises[0].sets[0]) && sideMeasured({ ...linked[1].exercises[0].sets[0], repsL: 10, repsR: 9 }), 'ältere Sätze: nur ungleiche Werte gelten als getrennt gemessen');
ok(sideMeasured({ ...linked[0].exercises[0].sets[0], sides: 'split' }), 'neu getrennt eingetragen (auch gleich) gilt als gemessen');

// ein einzelner schwächerer Satz → kein Ungleichgewicht
const one = [ses('2026-11-07', [[10, 10, 'split'], [7, 9, 'split'], [9, 9, 'split']])];
const a1 = sideBalance(ex.id, one);
ok(a1.verdict === 'prelim', `1 Einheit mit einem schwächeren Satz → „vorläufig“ (${a1.text.slice(0, 60)}…)`);

// drei Einheiten, eine ausreißend → höchstens Tendenz, kein dauerhaftes Ungleichgewicht
const mixed = [ses('2026-11-10', [[10, 10, 'split'], [9, 9, 'split']]), ses('2026-11-13', [[8, 10, 'split'], [7, 9, 'split']]), ses('2026-11-16', [[10, 10, 'split'], [9, 10, 'split']])];
const a2 = sideBalance(ex.id, mixed);
ok(a2.verdict === 'balanced' || a2.verdict === 'tendency', `1 Ausreißer in 3 Einheiten → ${a2.verdict}`);

// beständig links schwächer über 4 Einheiten → Ungleichgewicht links
const weakL = ['2026-11-20', '2026-11-23', '2026-11-26', '2026-11-29'].map((dt) => ses(dt, [[9, 10, 'split'], [8, 9, 'split'], [7, 8, 'split']]));
const a3 = sideBalance(ex.id, weakL);
ok(a3.verdict === 'imbalance' && a3.weaker === 'L' && a3.n === 4, `4× links schwächer → Ungleichgewicht links (Ø ${Math.abs(a3.avgPct)} %)`);
ok(a3.points[0].sumL === 24 && a3.points[0].sumR === 27, 'Summen je Seite stimmen (24 vs. 27 Wdh.)');

// nicht vergleichbar (anderes Gerät/Studio) wird ausgelassen
const excl = [...weakL.slice(0, 2), ses('2026-12-01', [[5, 12, 'split']], { excluded: true })];
ok(sideBalance(ex.id, excl).points.length === 2, 'als „anderes Gerät“ ausgeschlossene Einheit zählt nicht');

// Auswertung verändert nichts: Sätze, Volumen, Progression (schwächere Seite)
const before = JSON.stringify(weakL);
sideBalance(ex.id, weakL);
ok(JSON.stringify(weakL) === before, 'Daten bleiben unverändert');
ok(sessionSets(weakL[0]) === 3 && sessionVolume(weakL[0]) === 20 * (9 + 8 + 7), `Satzanzahl 3, Volumen aus der schwächeren Seite (${sessionVolume(weakL[0])} kg)`);
ok(exerciseSeries(ex.id, weakL)[0].bestReps === 9, 'Progression nutzt weiter die schwächere Seite (bestes 9 Wdh.)');
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
