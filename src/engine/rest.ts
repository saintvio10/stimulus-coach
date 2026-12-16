import { occurrences } from './occurrences';
import { doneOnly, memo2 } from './memo';
import type { Exercise, Session, SessionExercise, SetLog } from '../lib/types';
import { e1rm } from '../lib/utils';

const repsOf = (x: SetLog) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);

/**
 * Erwartete Wdh. bei Gewicht w aus einem früheren Satz (gewichtsbereinigt über die e1RM-Formel, ohne RIR).
 * So gilt „schwerer und dafür weniger Wdh.“ nicht als Leistungsabfall.
 */
export function expectedReps(ref: { weight: number | null; reps: number }, w: number | null): number {
  if (!ref.weight || !w || Math.abs(ref.weight - w) < 1e-9) return ref.reps;
  return Math.max(0, 30 * (e1rm(ref.weight, ref.reps) / w - 1));
}

/**
 * Pause nach einem Satz (autoreguliert, Modellregeln):
 * • Basis = geplante Übungspause (ggf. aus deinem Verlauf gelernt, siehe learnedRest)
 * • +30 s, wenn die Wdh. gegenüber dem 1. Satz um ≥ 3 gefallen sind – gewichtsbereinigt: nach einer Gewichtserhöhung
 *   zählt nur, was unter der Erwartung für das neue Gewicht liegt (längere Pausen erhalten die Wiederholungsleistung,
 *   Schoenfeld 2016, Singer 2024)
 * • +30 s nach UNGEPLANTEM Versagen (Ziel war ≥ 1 RIR): der Satz war härter als geplant, Versagen erhöht die akute
 *   Ermüdung der Folgesätze (Vieira 2022). Geplantes Versagen (Ziel MV, versagensorientierter Stil) verlängert NICHT
 *   automatisch – dort entscheidet der tatsächliche Wiederholungsabfall (oben) und die gelernte Pause.
 */
export function restAfterSet(
  se: SessionExercise,
  reps: number | null,
  rir: number | null,
  failure: boolean,
  opts: { compound?: boolean; weight?: number | null } = {},
): { sec: number; note: string | null } {
  let sec = se.restSec;
  const notes: string[] = [];
  const first = se.sets.find((x) => x.done && x.reps != null);
  if (first && reps != null) {
    const exp = expectedReps({ weight: first.weight, reps: repsOf(first) }, opts.weight ?? first.weight);
    if (exp - reps >= 3) {
      sec += 30;
      notes.push('Wdh. gefallen');
    }
  }
  const atFailure = failure || rir === 0;
  if (atFailure && se.targetRir > 0) {
    sec += 30;
    notes.push('ungeplantes Versagen');
  }
  return { sec, note: notes.length ? `+${sec - se.restSec}s (${notes.join(', ')})` : null };
}

/** Pause beim Wechsel zur nächsten Übung: mindestens 2 min und mindestens so lang wie die Pause der nächsten Übung */
export function transitionRest(currentRestSec: number, nextRestSec: number | undefined): number {
  return Math.max(120, currentRestSec, nextRestSec ?? 0);
}

export interface LearnedRest {
  sec: number;
  /** Änderung gegenüber der Standardpause */
  delta: number;
  reason: string | null;
}

/**
 * Individuelle Pause aus deinem Verlauf (Modellregel, vorsichtig):
 * Grundlage sind die letzten Einheiten der Übung mit ≥ 3 Sätzen am selben Gewicht und gemessenen Pausen.
 * • Wdh. fallen trotz eingehaltener Pause deutlich ab (≥ 3 Wdh. vom 1. zum schwächsten Folgesatz, in 2 der letzten 3 Einheiten) → +30 bis +45 s
 * • du pausierst regelmäßig kürzer und hältst die Wdh. (Ø ≤ 1) → deine kürzere Pause wird übernommen,
 *   aber nie unter 2 min (Mehrgelenk) bzw. 75 s (Isolation) – darunter leidet laut Studien eher das Volumen (Singer 2024)
 * Verlängern ab 2, Verkürzen erst ab 3 auswertbaren Einheiten; ein einzelner Ausreißer ändert nichts.
 */
export function learnedRest(ex: Exercise, sessions: Session[]): LearnedRest {
  // je Datenstand und Übung nur einmal (siehe memo.ts); Kopie zurückgeben
  // liest nur abgeschlossene Trainings → Schlüssel ist deren (beim Abhaken unveränderte) Liste
  const done = doneOnly(sessions);
  return { ...memo2('learnedRest', done, ex, '', () => learnedRestOf(ex, done)) };
}
function learnedRestOf(ex: Exercise, sessions: Session[]): LearnedRest {
  const base = ex.restSec;
  const obs: { gap: number; drop: number; maxDrop: number; planned: number }[] = [];
  // Vorkommen der Übung in erledigten Trainings, neueste zuerst (stabile Sortierung: wie zuvor Training für Training)
  const done = occurrences(sessions, ex.id)
    .filter(([s]) => s.status === 'done')
    .sort(([a], [b]) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
  let prev: Session | null = null;
  for (const [s, se] of done) {
    // wie zuvor: erst nach einem vollständig ausgewerteten Training abbrechen
    if (s !== prev && obs.length >= 4) break;
    prev = s;
    {
      if (se.skipped || se.excluded || se.superset) continue;
      const sets = se.sets.filter((x) => x.done && x.reps && x.doneAt);
      const w0 = sets[0]?.weight;
      const same = sets.filter((x) => x.weight === w0);
      if (same.length < 3) continue;
      const times = same.map((x) => x.doneAt!).sort((a, b) => a - b);
      const gaps = times.slice(1).map((t, i) => (t - times[i]) / 1000).filter((g) => g > 20 && g < 900);
      if (gaps.length < 2) continue;
      const med = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      // Pause ≈ Abstand zwischen zwei abgehakten Sätzen minus Satzdauer (~3 s/Wdh.)
      const gap = med - 3 * (repsOf(same[1]) || 10);
      const r = same.map(repsOf);
      const drop = r[0] - r.slice(1).reduce((a, b) => a + b, 0) / (r.length - 1);
      obs.push({ gap, drop, maxDrop: r[0] - Math.min(...r.slice(1)), planned: se.restSec });
    }
  }
  if (obs.length < 2) return { sec: base, delta: 0, reason: null };
  const avgDrop = obs.reduce((a, o) => a + o.drop, 0) / obs.length;
    const shorter = obs.filter((o) => o.gap <= o.planned - 20);
  // deutlicher Abfall (≥ 3 Wdh. vom 1. zum schwächsten Folgesatz) in mind. 2 der letzten Einheiten bei eingehaltener Pause
  const bigDrops = obs.slice(0, 3).filter((o) => o.maxDrop >= 3 && o.gap >= o.planned * 0.85).length;
  if (bigDrops >= 2) {
    const delta = Math.min(45, 15 * Math.max(2, Math.round(avgDrop)));
    const sec = Math.min(ex.compound ? 240 : 180, base + delta);
    if (sec > base) return { sec, delta: sec - base, reason: `Deine Wdh. fielen zuletzt mehrfach um ≥ 3 vom 1. Satz ab (Ø ${Math.round(avgDrop * 10) / 10}) – etwas längere Pause hält mehr Wdh. und damit mehr Volumen (Modellregel; Versagen allein ist kein Grund).` };
  }
  if (obs.length >= 3 && avgDrop <= 1 && shorter.length >= 3) {
    const floor = ex.compound ? 120 : 75;
    const med = [...shorter.map((o) => o.gap)].sort((a, b) => a - b)[Math.floor(shorter.length / 2)];
    const sec = Math.max(floor, Math.round(med / 15) * 15);
    if (sec < base) return { sec, delta: sec - base, reason: `Du pausierst hier meist kürzer und hältst die Wdh. trotzdem (Ø Abfall ${Math.round(avgDrop * 10) / 10}) – Pause an deinen Rhythmus angepasst (Modellregel).` };
  }
  return { sec: base, delta: 0, reason: null };
}
