import type { AppData, Session } from '../lib/types';

/**
 * Session-RPE (Foster et al. 2001): eine Bewertung der GESAMTEN Einheit ca. 10–30 min nach dem Training auf der
 * CR-10-Skala. Trainingslast = RPE × Dauer (min) in „AU“ – ein gut validiertes Maß der inneren Belastung, auch im
 * Krafttraining (Day et al. 2004; Sweet et al. 2004). Die 5 Stufen sind auf CR-10-Werte abgebildet.
 */
export const RPE_SCALE = [
  { value: 3, emoji: '😌', label: 'Leicht' },
  { value: 5, emoji: '🙂', label: 'Mittel' },
  { value: 7, emoji: '😤', label: 'Hart' },
  { value: 9, emoji: '🥵', label: 'Sehr hart' },
  { value: 10, emoji: '💀', label: 'Maximal' },
] as const;

export const rpeLabel = (v: number | undefined) => (v == null ? null : [...RPE_SCALE].reverse().find((x) => v >= x.value) ?? RPE_SCALE[0]);

export function sessionMinutes(s: Session): number {
  return Math.max(1, Math.round(((s.endedAt ?? s.startedAt) - s.startedAt) / 60000));
}

/** Trainingslast der Einheit (AU) – null ohne Bewertung */
export function sessionLoad(s: Session): number | null {
  return s.rpe == null ? null : Math.round(s.rpe * sessionMinutes(s));
}

/**
 * Letzte Einheit sehr hart bewertet (≥ 9 „Sehr hart“) und innerhalb von 48 h vor `at` beendet → heute etwas weniger
 * Volumen. Bewusst vorsichtig: Ein einzelner Wert ist kein Übertraining, aber eine sehr hohe empfundene Belastung
 * spricht für etwas mehr Erholung (Ermüdung ist eine wichtige Quelle der sRPE).
 */
export function recentHard(data: Pick<AppData, 'sessions'>, at: number): { session: Session; label: string } | null {
  const last = data.sessions
    .filter((s) => s.status === 'done' && (s.endedAt ?? s.startedAt) <= at)
    .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))[0];
  if (!last || last.rpe == null || last.rpe < 9) return null;
  if (at - (last.endedAt ?? last.startedAt) > 48 * 3600e3) return null;
  return { session: last, label: rpeLabel(last.rpe)!.label };
}
