import type { AppData, Exercise, Joint, MuscleId } from '../lib/types';
import { painConflict } from './joints';

/**
 * Passende Übungen für einen Muskel (für „Jetzt trainieren“ aus der Körperfigur): Zielmuskel direkt, nutzbar
 * (nicht gesperrt/pausiert, passender Ort), ohne Konflikt mit heutigen Beschwerden. Reihenfolge: zuletzt selbst
 * gemacht → Favorit → Dehnung unter Last (wirksamer für Muskelaufbau) → geringe Ermüdung.
 */
export function pickForMuscle(data: AppData, m: MuscleId, o: { today: string; home?: boolean; pain?: Joint[]; exclude?: string[]; limit?: number }): Exercise[] {
  const lastUse = new Map<string, number>();
  for (const s of data.sessions)
    if (s.status === 'done')
      for (const se of s.exercises) if (se.sets.some((x) => x.done)) lastUse.set(se.exerciseId, Math.max(lastUse.get(se.exerciseId) ?? 0, s.startedAt));
  const ok = (e: Exercise) =>
    (e.primary === m || (e.muscles[m] ?? 0) >= 1) &&
    !e.locked &&
    !(e.pausedUntil && e.pausedUntil >= o.today) &&
    (o.home ? e.location === 'home' : e.location !== 'home') &&
    !painConflict(e, o.pain).length &&
    !(o.exclude ?? []).includes(e.id);
  return data.exercises
    .filter(ok)
    .sort(
      (a, b) =>
        Number(b.primary === m) - Number(a.primary === m) ||
        (lastUse.get(b.id) ?? 0) - (lastUse.get(a.id) ?? 0) ||
        Number(b.favorite) - Number(a.favorite) ||
        b.stretch - a.stretch ||
        a.fatigue - b.fatigue,
    )
    .slice(0, o.limit ?? 2);
}

/** Letzte Übung, die diesen Muskel direkt trainiert hat (mit bestem Satz) */
export function lastForMuscle(data: AppData, m: MuscleId): { name: string; date: string; weight: number; reps: number } | null {
  const exMap = new Map(data.exercises.map((e) => [e.id, e]));
  const done = data.sessions.filter((s) => s.status === 'done').sort((a, b) => b.startedAt - a.startedAt);
  for (const s of done)
    for (const se of s.exercises) {
      const ex = exMap.get(se.exerciseId);
      if (!ex || (ex.muscles[m] ?? 0) < 1) continue;
      const sets = se.sets.filter((x) => x.done && x.reps);
      if (!sets.length) continue;
      const best = sets.reduce((a, x) => ((x.weight ?? 0) * (1 + (x.reps ?? 0) / 30) > (a.weight ?? 0) * (1 + (a.reps ?? 0) / 30) ? x : a), sets[0]);
      return { name: ex.name, date: s.date, weight: best.weight ?? 0, reps: best.reps ?? 0 };
    }
  return null;
}
