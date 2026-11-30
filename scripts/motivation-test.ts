// Motivation: fehlertolerante Wochen-Serie (Joker) und „letztes Mal schlagen“
import { streakInfo, weekStreak } from '../src/engine/stats';
import { beatInfo, beatsLast, repsToBeat, setFeedback } from '../src/engine/verdict';
import { DEFAULT_EXERCISES as EXERCISES } from '../src/data/exercises';
import { addDays } from '../src/lib/utils';
import type { Session, SessionExercise } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};

// ── Wochen-Serie ── (Montage ab 2026-01-05)
const MON = '2026-01-05';
let n = 0;
const sess = (date: string, ex?: SessionExercise[]): Session =>
  ({ id: `s${n++}`, date, title: 'T', status: 'done', startedAt: Date.parse(date) + n, endedAt: Date.parse(date) + n + 3600e3, exercises: ex ?? [] }) as unknown as Session;
/** Wochenmuster: Zahl = Einheiten in dieser Woche */
const weeks = (pattern: number[]) => pattern.flatMap((k, i) => Array.from({ length: k }, (_, j) => sess(addDays(MON, i * 7 + j * 2))));
const todayAfter = (len: number, wd = 0) => addDays(MON, len * 7 + wd); // Montag der Woche nach dem Muster (+wd Tage)

let i = streakInfo(weeks([2, 2, 2]), 2, todayAfter(3));
ok(i.weeks === 3 && i.jokers === 1, `3 erfüllte Wochen → Serie 3, 1 Joker (ist ${i.weeks}/${i.jokers})`);
i = streakInfo(weeks([2, 2, 0, 2]), 2, todayAfter(4));
ok(i.weeks === 3 && i.jokers === 0 && i.lastSaved === addDays(MON, 14), `Woche ohne Training → Joker rettet, Serie läuft weiter (3, Joker 0; ist ${i.weeks}/${i.jokers})`);
i = streakInfo(weeks([2, 2, 1, 1, 2]), 2, todayAfter(5));
ok(i.weeks === 3 && i.jokers === 1, `Wochen unter dem Ziel (1/2) → Serie hält ohne Joker (3, Joker 1; ist ${i.weeks}/${i.jokers})`);
i = streakInfo(weeks([2, 2, 0, 0, 2]), 2, todayAfter(5));
ok(i.weeks === 1, `zwei Wochen verpasst ohne Joker → Serie beginnt neu (ist ${i.weeks})`);
i = streakInfo(weeks([2, 2, 2, 2, 0, 2]), 2, todayAfter(6));
ok(i.weeks === 5 && i.jokers === 1, `4 erfüllte Wochen → +1 Joker (2), eine Woche gerettet → 1 übrig (ist ${i.weeks}/${i.jokers})`);
i = streakInfo(weeks([2, 2, 2, 2, 2, 2, 2, 2, 2]), 2, todayAfter(9));
ok(i.jokers === 2, `Joker max. 2 (ist ${i.jokers})`);
i = streakInfo(weeks([2, 2, 1]), 2, todayAfter(2, 3));
ok(i.weeks === 2 && i.thisWeek === 1 && i.jokers === 1, `laufende Woche (1/2) zählt noch nicht und verbraucht keinen Joker (ist ${i.weeks}, ${i.thisWeek}, ${i.jokers})`);
i = streakInfo(weeks([2, 2, 2]), 2, todayAfter(2, 5));
ok(i.weeks === 3, `laufende Woche mit erreichtem Ziel zählt sofort (ist ${i.weeks})`);
i = streakInfo(weeks([0, 0, 1]), 1, todayAfter(3));
ok(i.weeks === 1, `leere Wochen vor dem ersten Training zählen nicht (ist ${i.weeks})`);
ok(weekStreak(weeks([1, 1, 1]), todayAfter(3)) === 3, 'weekStreak (Ziel 1) wie bisher bei durchgehendem Training');
i = streakInfo(weeks([3, 3, 3, 0, 0, 0, 1]), 1, todayAfter(7));
ok(i.best === 3 && i.weeks === 1, `beste Serie wird gemerkt (best ${i.best}, aktuell ${i.weeks})`);
ok(streakInfo([sess(addDays(MON, 20))], 1, addDays(MON, 10)).thisWeek === 0, 'Einheiten nach „heute“ zählen nicht (Rückblick)');

// ── Letztes Mal schlagen ──
ok(repsToBeat({ w: 80, reps: 10 }, 80) === 11, 'gleiches Gewicht: 1 Wdh. mehr');
ok(repsToBeat({ w: 80, reps: 10 }, 85) === 8, `schwereres Gewicht: weniger Wdh. reichen (85 kg × ${repsToBeat({ w: 80, reps: 10 }, 85)})`);
ok(repsToBeat({ w: 80, reps: 10 }, 75)! >= 12, `leichteres Gewicht: mehr Wdh. nötig (75 kg × ${repsToBeat({ w: 80, reps: 10 }, 75)})`);
ok(repsToBeat({ w: 0, reps: 12 }, 0) === 13, 'Körpergewicht: 1 Wdh. mehr');
ok(beatsLast({ w: 80, reps: 10 }, 80, 11) && !beatsLast({ w: 80, reps: 10 }, 80, 10), 'Gleichstand ist kein „geschlagen“');

const ex = EXERCISES.find((e) => e.equipment !== 'bodyweight' && !e.unilateral)!;
const mkSe = (sets: [number, number][], done = true): SessionExercise =>
  ({ uid: `u${n++}`, exerciseId: ex.id, repMin: 8, repMax: 12, targetRir: 2, restSec: 120, sets: sets.map(([w, r], k) => ({ id: `x${n}-${k}`, weight: w, reps: r, rir: 2, done })) }) as unknown as SessionExercise;
const earlier = [sess('2026-02-01', [mkSe([[80, 10], [80, 9], [80, 8]])]), sess('2026-01-20', [mkSe([[80, 11], [75, 12]])])];
const today = sess('2026-02-05', [mkSe([[80, 0], [80, 0], [80, 0], [80, 0]], false)]);
const hist = [...earlier, today];
let b = beatInfo(ex, 0, earlier, hist, today, 80)!;
ok(b.need === 11 && b.last.reps === 10, `Satz 1: zuletzt 80 × 10 → Ziel 11 (ist ${b.need})`);
ok(b.pr === 12, `Rekord erst ab 12 Wdh. (bisher bestes 80 × 11; ist ${b.pr})`);
b = beatInfo(ex, 3, earlier, hist, today, 80)!;
ok(b.last.reps === 8 && !b.last.same, 'Satz 4 (gab es damals nicht): Vergleich mit dem letzten Satz von damals');
b = beatInfo(ex, 0, earlier, hist, today, 82.5)!;
ok(b.pr === 1, 'mehr Gewicht als je zuvor → jeder Satz ist ein Rekord');
ok(beatInfo(ex, 0, [], hist, today, 80) === null, 'erstes Mal: kein Ziel');
const fb = setFeedback(ex, today.exercises[0], 0, { w: 80, reps: 11, rir: 2 }, earlier, 10);
ok(!!fb.beat && fb.title === 'Stärker als letztes Mal!', `Feedback nach dem Satz: „${fb.title}“`);
const fb2 = setFeedback(ex, today.exercises[0], 0, { w: 80, reps: 10, rir: 2 }, earlier, 10);
ok(!fb2.beat, `Gleichstand → keine Feier („${fb2.title}“)`);
const fb3 = setFeedback(ex, today.exercises[0], 0, { w: 80, reps: 14, rir: 2 }, earlier, 10);
ok(!!fb3.beat && /Gewicht/.test(fb3.hint ?? ''), `über dem Zielbereich: Feier + Hinweis „${fb3.hint}“`);

console.log(fails ? `\n${fails} Fehler` : '\nAlle Motivations-Tests bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
