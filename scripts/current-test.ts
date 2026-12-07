// „Was mache ich gerade?“: Pausen-Timer/Fokus folgen der wirklich gemachten Übung; besetzte Übung kommt danach wieder
import { currentExercise, nextExerciseAfter } from '../src/engine/current';
import type { Session, SessionExercise } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const mk = (uid: string, done: (number | null)[]): SessionExercise => ({
  uid,
  exerciseId: uid,
  sets: done.map((t, i) => ({ id: `${uid}${i}`, weight: 10, reps: 10, rir: 1, failure: false, done: t != null, doneAt: t ?? undefined, note: '' })),
  repMin: 8,
  repMax: 12,
  targetRir: 1,
  restSec: 90,
  recWeight: 10,
  skipped: false,
  note: '',
});
const sess = (ex: SessionExercise[], pick?: [string, number]): Session => ({
  id: 's',
  date: '2026-12-07',
  startedAt: 0,
  status: 'active',
  title: 't',
  split: '',
  plannedMinutes: 60,
  exercises: ex,
  ...(pick ? { pickUid: pick[0], pickAt: pick[1] } : {}),
});

// normaler Ablauf
let s = sess([mk('A', [1, 2, 3]), mk('B', [4, null, null]), mk('C', [null, null])]);
ok(currentExercise(s)?.uid === 'B', 'mitten in B → B ist dran');
ok(nextExerciseAfter(s, 'B')?.uid === 'C', 'nach B kommt C');

// B besetzt → C gemacht (ein Satz) → Timer zeigt C, nicht B
s = sess([mk('A', [1, 2, 3]), mk('B', [null, null]), mk('C', [10, null]), mk('D', [null])]);
ok(currentExercise(s)?.uid === 'C', 'B besetzt, C begonnen → C ist dran (nicht B)');
ok(nextExerciseAfter(s, 'C')?.uid === 'B', 'nach C kommt die besetzte B wieder – nicht D, nicht als letztes');
// letzter Satz von C wird gerade abgehakt
ok(nextExerciseAfter(s, 'C', 'C1')?.uid === 'B', 'beim letzten Satz von C: Wechsel zu B');

// bewusst gewählt (aufgeklappt/Fokus), noch kein Satz → diese Übung ist dran
s = sess([mk('A', [1, 2, 3]), mk('B', [null, null]), mk('C', [null, null])], ['C', 5]);
ok(currentExercise(s)?.uid === 'C', 'C gewählt (noch kein Satz) → Timer zeigt C');
// danach ein Satz in einer anderen Übung → die zählt
s = sess([mk('A', [1, 2, 3]), mk('B', [7, null]), mk('C', [null, null])], ['C', 5]);
ok(currentExercise(s)?.uid === 'B', 'Satz in B nach der Wahl von C → B ist dran');
// gewählte Übung schon fertig → zurück zur Reihenfolge
s = sess([mk('A', [1, 2]), mk('B', [null]), mk('C', [3, 4])], ['C', 5]);
ok(currentExercise(s)?.uid === 'B', 'gewählte Übung fertig → erste offene in Reihenfolge');
// alles fertig
s = sess([mk('A', [1]), mk('B', [2])]);
ok(currentExercise(s) == null && nextExerciseAfter(s, 'B') == null, 'alles erledigt → nichts mehr dran');
// übersprungen zählt nicht
const sk = mk('B', [null]);
sk.skipped = true;
s = sess([mk('A', [1]), sk, mk('C', [null])]);
ok(currentExercise(s)?.uid === 'C', 'übersprungene Übung wird ausgelassen');

console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
