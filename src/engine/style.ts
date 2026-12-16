import { occurrences } from './occurrences';
import { doneOnly, memo } from './memo';
import type { Exercise, Session, SetLog } from '../lib/types';

/**
 * Automatische Erkennung des Trainingsstils (Nähe zum Muskelversagen) – je Übung, neuere Einheiten zählen stärker.
 *
 * Grundlage sind nur BESTÄTIGTE RIR-Angaben: aktiv gewählter RIR, MV-Taste oder Versagen-Markierung.
 * Ein unverändert übernommener, vorausgefüllter Wert ist „unbekannt“ – nicht „Versagen“ und nicht „Reserve“.
 * Ältere Einträge ohne Kennzeichnung: Wert ≠ vorausgefülltem Ziel-RIR = vom Nutzer geändert = bestätigt.
 *
 * Wissenschaftlicher Rahmen: Training bis zum Versagen und knapp davor (0–2 RIR) bringen bei gleichem Volumen
 * ähnlichen Muskelaufbau (Refalo 2023; 2026 Within-Participant-Studie Beinstrecker); der Reiz steigt mit der Nähe zum
 * Versagen, flacht aber ab (Robinson 2024). Daher wird Versagenstraining NICHT bestraft – die App passt nur an,
 * was sich dadurch ändert (Ermüdung, Wiederholungsabfall zwischen Sätzen, Sicherheit bei freien Grundübungen).
 * Schwellen (Halbwertszeit, Anteile) sind Modellannahmen der App.
 */
export type StyleLabel = 'failure' | 'close' | 'reserve' | 'unknown';

export interface ExerciseStyle {
  label: StyleLabel;
  /** gewichteter Anteil bestätigter Sätze bei RIR 0 / Versagen */
  failureShare: number | null;
  /** gewichteter mittlerer bestätigter RIR */
  typicalRir: number | null;
  /** effektive Zahl bestätigter Sätze (gewichtet) */
  n: number;
  /** Anteil bestätigter Sätze an allen Sätzen (Datenqualität) */
  confirmedShare: number;
}

/** RIR dieses Satzes vom Nutzer bestätigt? (siehe oben) */
export function rirConfirmed(x: SetLog, targetRir: number): boolean {
  // MV aus der Vorauswahl (nicht angetippt, rirSet === false) ist keine Bestätigung
  if (x.failure) return x.rirSet !== false;
  if (x.rirSet === true) return true;
  if (x.rirSet === false) return false;
  return x.rir != null && x.rir !== targetRir;
}

/** Bestätigter RIR (0 bei Versagen) oder null, wenn unbekannt */
export function confirmedRir(x: SetLog, targetRir: number): number | null {
  if (!rirConfirmed(x, targetRir)) return null;
  if (x.failure) return 0;
  return x.rir;
}

/** Halbwertszeit in Einheiten der Übung (neuere Einheiten zählen stärker) */
const HALF_LIFE = 4;
const MIN_N = 3;

export function exerciseStyle(exerciseId: string, sessions: Session[], maxExposures = 12): ExerciseStyle {
  // je Datenstand und Übung nur einmal (unveränderliche Daten bzw. Berechnungslauf, siehe memo.ts); Kopie zurückgeben
  // liest nur abgeschlossene Trainings → Schlüssel ist deren (beim Abhaken unveränderte) Liste
  const done = doneOnly(sessions);
  return { ...memo('exerciseStyle', done, `${exerciseId}|${maxExposures}`, () => styleOf(exerciseId, done, maxExposures), 512) };
}
function styleOf(exerciseId: string, sessions: Session[], maxExposures: number): ExerciseStyle {
  const exps: { t: number; sets: SetLog[]; targetRir: number }[] = [];
  for (const [s, se] of occurrences(sessions, exerciseId)) {
    if (s.status !== 'done') continue;
    if (!se.skipped && !se.excluded) exps.push({ t: s.endedAt ?? s.startedAt, sets: se.sets.filter((x) => x.done && (x.reps ?? 0) > 0), targetRir: se.targetRir });
  }
  exps.sort((a, b) => b.t - a.t);
  let wsum = 0,
    fsum = 0,
    rsum = 0,
    all = 0,
    conf = 0;
  exps.slice(0, maxExposures).forEach((e, i) => {
    const w = 0.5 ** (i / HALF_LIFE);
    for (const x of e.sets) {
      all++;
      const r = confirmedRir(x, e.targetRir);
      if (r == null) continue;
      conf++;
      wsum += w;
      fsum += w * (r <= 0 ? 1 : 0);
      rsum += w * Math.min(r, 5);
    }
  });
  if (wsum < MIN_N) return { label: 'unknown', failureShare: wsum ? fsum / wsum : null, typicalRir: wsum ? rsum / wsum : null, n: wsum, confirmedShare: all ? conf / all : 0 };
  const failureShare = fsum / wsum;
  const typicalRir = rsum / wsum;
  const label: StyleLabel = failureShare >= 0.6 ? 'failure' : typicalRir <= 1.3 ? 'close' : 'reserve';
  return { label, failureShare, typicalRir, n: wsum, confirmedShare: all ? conf / all : 0 };
}

/** Übungen, bei denen Training bis zum Muskelversagen technisch unkritisch ist (geführte Last, Isolation) */
export function failureSafe(ex: Exercise): boolean {
  if (ex.equipment === 'machine' || ex.equipment === 'cable') return true;
  if (ex.equipment === 'barbell') return false;
  // freie Gewichte/Körpergewicht: nur Isolation mit geringer systemischer Ermüdung
  return !ex.compound && ex.fatigue <= 1;
}

export interface StyleTarget {
  targetRir: number;
  note: string | null;
}

/**
 * Ziel-RIR je Übung aus Standard und erkanntem Stil:
 * • Versagen-orientiert + unkritische Übung → Ziel MV (0 RIR) – gleich wirksam, die App rechnet ehrlich damit
 * • Versagen-orientiert + freie Grundübung → Ziel bleibt (mind. 1 RIR) als Sicherheitsempfehlung, ohne Abwertung
 * • sonst unverändert (Standard: Isolation 1, Mehrgelenk 2)
 */
export function styleTarget(ex: Exercise, base: number, st: ExerciseStyle): StyleTarget {
  if (st.label === 'failure' || (st.label === 'close' && (st.typicalRir ?? 2) <= 0.6)) {
    if (failureSafe(ex)) return { targetRir: 0, note: 'Du trainierst diese Übung meist bis zum Muskelversagen – Ziel daher MV. Das ist für Muskelaufbau ähnlich wirksam wie knapp davor; die App plant die etwas höhere Ermüdung ein.' };
    return { targetRir: Math.max(1, Math.min(base, 1)), note: 'Du gehst hier oft bis zum Versagen. Bei freien Grundübungen lieber ~1 Wdh. Reserve lassen (Technik, Verletzungsrisiko) – der Wachstumsreiz bleibt praktisch gleich.' };
  }
  return { targetRir: base, note: null };
}

/** Wurde Versagen bei dieser Übung bewusst geplant (Ziel MV oder versagensorientierter Stil)? */
export function plannedFailure(targetRir: number, st?: ExerciseStyle): boolean {
  return targetRir <= 0 || st?.label === 'failure';
}

/**
 * Leistung eines Satzes für Vergleiche über die Zeit (e1RM):
 * RIR fließt nur ein, wenn er bestätigt ist – ein vorausgefüllter Wert verfälscht sonst die Schätzung.
 */
export function perfRir(x: SetLog, targetRir: number): number | null {
  return confirmedRir(x, targetRir);
}
