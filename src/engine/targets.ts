import { MUSCLES } from '../lib/muscles';
export { TARGET_REACHED, isReached } from '../lib/muscles';
import type { AppData, MuscleId, WeekTargetSnapshot } from '../lib/types';
import { addDays, clamp, dateKey, startOfWeek } from '../lib/utils';
import { personalTarget } from './planner';

/**
 * Eine Stelle für Wochenziele und „erreicht“ – alle Ansichten (Heute, Muskelanalyse, Wochenrückblick, Aufgaben, Profil)
 * nutzen dieselbe Berechnung und dieselbe Schwelle.
 *
 * • Wirksames Ziel = Basisziel (Muskel, Priorität) × Frequenzfaktor (Einheiten pro 7 Tage laut Plan) × gelernte Anpassung
 * • Erreicht ab TARGET_REACHED (90 %) des Ziels
 * • Laufende Ansichten zählen die letzten 7 Tage (rollierend), der Wochenrückblick die Kalenderwoche Mo–So
 */
/** wirksame Ziele aller (direkt trainierbaren) Muskeln bei `spw` Einheiten pro 7 Tage */
export function currentTargets(data: AppData, spw: number): Partial<Record<MuscleId, number>> {
  return Object.fromEntries(MUSCLES.filter((m) => !m.indirectOnly).map((m) => [m.id, personalTarget(data, m.id, spw)]));
}

export type WeekTargetSource = 'live' | 'saved' | 'history';

/**
 * Ziele für eine Kalenderwoche:
 * • laufende Woche: aktuelle Ziele (ändern sich mit deiner Verfügbarkeit)
 * • abgeschlossene Woche: die während der Woche festgehaltenen Ziele
 * • ältere Wochen ohne Aufzeichnung: aus der tatsächlichen Trainingshäufigkeit dieser Woche – unabhängig von heutigen Terminen
 */
export function weekTargets(data: AppData, start: string, liveSpw: number, today = dateKey()): { targetOf: (m: MuscleId) => number; spw: number; source: WeekTargetSource } {
  const end = addDays(start, 6);
  if (today >= start && today <= end) {
    const t = currentTargets(data, liveSpw);
    return { targetOf: (m) => t[m] ?? personalTarget(data, m, liveSpw), spw: liveSpw, source: 'live' };
  }
  const saved = data.weekTargets?.[start];
  if (saved) return { targetOf: (m) => saved.targets[m] ?? personalTarget(data, m, saved.spw), spw: saved.spw, source: 'saved' };
  const days = new Set(data.sessions.filter((s) => s.status === 'done' && s.date >= start && s.date <= end).map((s) => s.date)).size;
  const spw = clamp(days, 1, 3);
  return { targetOf: (m) => personalTarget(data, m, spw), spw, source: 'history' };
}

/** Schnappschuss der laufenden Woche – nur wenn sich etwas geändert hat (null = nichts zu speichern) */
export function weekSnapshot(data: AppData, liveSpw: number, today = dateKey()): { start: string; snap: WeekTargetSnapshot } | null {
  const start = startOfWeek(today);
  const snap: WeekTargetSnapshot = { spw: liveSpw, targets: currentTargets(data, liveSpw) };
  const prev = data.weekTargets?.[start];
  if (prev && prev.spw === snap.spw && JSON.stringify(prev.targets) === JSON.stringify(snap.targets)) return null;
  return { start, snap };
}
