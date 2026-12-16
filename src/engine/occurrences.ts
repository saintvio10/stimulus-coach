import type { Session, SessionExercise } from '../lib/types';
import { canMemo, memo } from './memo';

/**
 * Alle Vorkommen einer Übung in einer Trainingsliste – in derselben Reihenfolge wie ein Durchlauf über alle Trainings
 * (Training für Training, darin Übung für Übung). Im Berechnungslauf wird die Liste einmal je Trainingsliste aufgeteilt
 * (statt für jede Übung erneut alle Trainings zu durchsuchen); Ergebnisse sind dadurch identisch zum Einzeldurchlauf.
 */
export function occurrences(sessions: Session[], exerciseId: string): [Session, SessionExercise][] {
  if (!canMemo(sessions)) {
    const out: [Session, SessionExercise][] = [];
    for (const s of sessions) for (const se of s.exercises) if (se.exerciseId === exerciseId) out.push([s, se]);
    return out;
  }
  const idx = memo('occurrences', sessions, '', () => {
    const map = new Map<string, [Session, SessionExercise][]>();
    for (const s of sessions)
      for (const se of s.exercises) {
        let l = map.get(se.exerciseId);
        if (!l) map.set(se.exerciseId, (l = []));
        l.push([s, se]);
      }
    return map;
  });
  return idx.get(exerciseId) ?? [];
}
