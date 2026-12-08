// Eine Kennzahl, ein Wert: Verlauf = Rekorde (geschaffte Wdh.); unbestätigtes MV erzeugt weder Leistung noch Zusatzermüdung
import { defaultData } from './profile-fixture';
import { eventsFromSessions } from '../src/engine/fatigue';
import { exerciseSeries, personalRecords, weightTrendVerdict } from '../src/engine/stats';
import { confirmedRir, exerciseStyle } from '../src/engine/style';
import type { AppData, Session, SetLog } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const d = defaultData() as unknown as AppData;
const ex = d.exercises.find((e) => e.primary === 'triceps')!;
const mk = (id: string, date: string, sets: Partial<SetLog>[]): Session => ({
  id, date, startedAt: Date.parse(`${date}T17:00:00Z`), endedAt: Date.parse(`${date}T18:00:00Z`), status: 'done', title: 't', split: '', plannedMinutes: 60,
  exercises: [{ uid: id + 'u', exerciseId: ex.id, repMin: 8, repMax: 12, targetRir: 1, restSec: 90, recWeight: 25, skipped: false, note: '',
    sets: sets.map((s, i) => ({ id: `${id}${i}`, weight: 25, reps: 10, rir: 1, failure: false, done: true, note: '', ...s })) }],
});
// Preacher-Fall: 25 × 11 mit unbestätigter Reserve 1, später 25 × 12 geschafft
const sessions = [mk('a', '2026-11-26', [{ reps: 11, rir: 1, rirSet: false }]), mk('b', '2026-12-07', [{ reps: 12, rir: 0, failure: true, rirSet: true }])];
const ser = exerciseSeries(ex.id, sessions);
ok(ser[1].e1rm > ser[0].e1rm, `Verlauf zeigt die echte Steigerung (${ser[0].e1rm} → ${ser[1].e1rm} kg)`);
const pr = personalRecords(sessions).get(ex.id)!;
ok(Math.abs(pr.e1rm.value - ser[1].e1rm) < 0.06, `Verlauf und Rekord gleich (${ser[1].e1rm} / ${pr.e1rm.value.toFixed(1)} kg)`);
// unbestätigtes MV: weder Stil noch Ermüdung
const pre: SetLog = { id: 'x', weight: 25, reps: 10, rir: 0, failure: true, rirSet: false, done: true, note: '' };
ok(confirmedRir(pre, 1) === null, 'unbestätigtes MV → RIR unbekannt');
const s1 = mk('c', '2026-12-07', [{ rir: 0, failure: true, rirSet: false }]);
const ev = eventsFromSessions([s1], d.exercises).find((e) => e.muscle === ex.primary)!;
const c = ex.muscles[ex.primary]!;
ok(Math.abs(ev.fatigue - c) < 1e-9, `Ermüdung neutral (${ev.fatigue.toFixed(2)} statt ${(c * 1.25).toFixed(2)})`);
const s2 = mk('d', '2026-12-07', [{ rir: 0, failure: true, rirSet: true }]);
const ev2 = eventsFromSessions([s2], d.exercises).find((e) => e.muscle === ex.primary)!;
ok(Math.abs(ev2.fatigue - c * 1.25) < 1e-9, 'bestätigtes MV zählt weiter als Versagen');
ok(exerciseStyle(ex.id, [s1, s1, s1]).label === 'unknown', 'Stilerkennung: unbekannt');
// Gewichtstrend: 8 Messungen über 12 Tage → vorläufig, keine positive Überschuss-Bewertung
const w = defaultData() as unknown as AppData;
w.body = Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, date: `2026-11-${String(26 + Math.floor(i * 12 / 7)).padStart(2, '0')}`.replace('2026-11-3', '2026-12-0').replace('2026-12-00', '2026-11-30'), weight: 74 + i * 0.15 }));
w.body = w.body.map((b, i) => ({ ...b, date: new Date(Date.parse('2026-11-26') + Math.round((i * 12) / 7) * 864e5).toISOString().slice(0, 10) }));
const v = weightTrendVerdict(w, '2026-12-08');
ok(v.prelim && v.text.includes('vorläufig') && !v.text.includes('gute Voraussetzung'), `kurze Historie → „${v.text.slice(0, 70)}…“`);
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
