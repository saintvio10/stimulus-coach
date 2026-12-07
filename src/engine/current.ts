import type { Session, SessionExercise } from '../lib/types';

/** Übung mit noch offenen Sätzen (nicht übersprungen) – optional ohne einen bestimmten Satz (der gerade abgehakt wird) */
export const isOpenEx = (e: SessionExercise, ignoreSetId?: string) => !e.skipped && e.sets.some((x) => !x.done && x.id !== ignoreSetId);

const lastDoneAt = (e: SessionExercise) => Math.max(0, ...e.sets.map((x) => (x.done ? x.doneAt ?? 0 : 0)));

/**
 * Übung, an der gerade gearbeitet wird – unabhängig von der Plan-Reihenfolge:
 * 1. zuletzt bewusst gewählte Übung (aufgeklappt, im Fokus angesteuert, „erst andere Übung“) oder
 * 2. die Übung mit dem zuletzt abgehakten Satz – je nachdem, was jünger ist –, solange dort noch Sätze offen sind;
 * sonst die erste offene Übung in Plan-Reihenfolge. So zeigt der Pausen-Timer die Übung, die man wirklich macht,
 * und eine besetzte, vorne liegende Übung kommt danach als Nächstes wieder dran.
 */
export function currentExercise(session: Session): SessionExercise | undefined {
  let best: SessionExercise | undefined;
  let bestT = 0;
  for (const e of session.exercises) {
    if (!isOpenEx(e)) continue;
    const t = Math.max(lastDoneAt(e), session.pickUid === e.uid ? session.pickAt ?? 0 : 0);
    if (t > bestT) {
      best = e;
      bestT = t;
    }
  }
  return best ?? session.exercises.find((e) => isOpenEx(e));
}

/**
 * Was nach Abschluss der Übung `uid` drankommt: die erste offene Übung in Plan-Reihenfolge (von vorne gesucht) –
 * eine vorher ausgelassene (z. B. besetzte) Übung kommt also direkt danach wieder, nicht erst ganz am Ende.
 * `ignoreSetId`: Satz, der gerade abgehakt wird (im Store noch offen).
 */
export function nextExerciseAfter(session: Session, uid: string, ignoreSetId?: string): SessionExercise | undefined {
  return session.exercises.find((e) => e.uid !== uid && isOpenEx(e, ignoreSetId));
}
