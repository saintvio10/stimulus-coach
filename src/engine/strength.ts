import type { AppData, MuscleId, Session } from '../lib/types';
import { addDays, dateKey, DAY, e1rm } from '../lib/utils';
import { exposures, workingWeight } from './progression';
import { readinessScore } from './readiness';
import { confirmedRir } from './style';

/**
 * Eine gemeinsame Kraftkennzahl für alle Auswertungen (Muskelanalyse, Lernfunktion, Fortschritt).
 *
 * Datensatz („vergleichbare Einheiten“), überall gleich:
 * • gleiche Übung, gleicher Wiederholungsbereich, nur Sätze am Arbeitsgewicht
 * • RIR fließt nur ein, wenn er bestätigt wurde (unbestätigte Vorauswahl = Zielwert, keine Zusatzleistung)
 * • schwache Tage (schweres Aufwärmen, Tagesform, Bereitschaft < 45) zählen nicht
 * • nach bewusster Gewichtskorrektur (> 5 % leichter) oder anderem Wdh.-Bereich wird neu gesammelt
 * • Zeitfenster: STRENGTH_DAYS (6 Wochen); Trend erst ab 3 Einheiten über ≥ 10 Tage je Übung
 *
 * Zwei getrennt benannte Kennzahlen:
 * • „bester Satz“ (Kraft): e1RM des besten Satzes am Arbeitsgewicht – die eigentliche Kraftkennzahl
 * • „über alle Sätze“ (Satzleistung): Ø e1RM aller Sätze am Arbeitsgewicht – hängt stark von Pausen und Ermüdung ab
 * Beide sind Leistungsmaße, keine Messung von Muskelmasse.
 */
export const STRENGTH_DAYS = 42;

export interface StrengthPoint {
  x: number;
  date: string;
  w: number;
  best: number;
  avg: number;
  /** Wdh. im besten Satz */
  bestReps: number;
  /** Ø Wdh. am Arbeitsgewicht */
  reps: number;
}

export interface ExerciseStrength {
  id: string;
  name: string;
  points: StrengthPoint[];
  /** bester Satz: e1RM-Trend in % pro 4 Wochen */
  bestPct: number;
  /** über alle Sätze: Ø-e1RM-Trend in % pro 4 Wochen */
  multiPct: number;
}

export interface MuscleStrength {
  /** bester Satz, % pro 4 Wochen (nach Anzahl Einheiten gewichtet); null = noch zu wenig vergleichbare Einheiten */
  best: number | null;
  /** über alle Sätze, % pro 4 Wochen */
  multi: number | null;
  /** Anzahl vergleichbarer Einheiten, die in den Trend eingehen */
  points: number;
  from: string[];
  details: ExerciseStrength[];
  /** wie oft wegen Gewichtskorrektur/Bereichswechsel neu gesammelt wurde */
  resets: number;
  /** Einheiten mit diesen Übungen im Zeitfenster (auch nicht vergleichbare) */
  count: number;
}

export const repsOf = (x: { reps?: number | null; repsL?: number | null; repsR?: number | null }) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);

/** vergleichbare Einheiten einer Übung (älteste zuerst); `resets` = wie oft wegen Gewichtskorrektur/Bereichswechsel neu gesammelt wurde */
export function comparablePoints(data: AppData, id: string, sessions: Session[]): { seg: StrengthPoint[]; resets: number; count: number } {
  const xs = exposures(id, sessions).reverse();
  // Körpergewichtsübungen: e1RM aus dem Zusatzgewicht allein wäre keine Kraftkennzahl (Körpergewicht fehlt) → nicht einrechnen,
  // ihr Fortschritt läuft über Wdh. und Zusatzgewicht (Satzvergleich, Rekorde). Keine erfundenen Werte.
  if (data.exercises.find((e) => e.id === id)?.equipment === 'bodyweight') return { seg: [], resets: 0, count: xs.length };
  let seg: StrengthPoint[] = [];
  let prevW: number | null = null;
  let prevRange = '';
  let resets = 0;
  for (const e of xs) {
    const weak = e.warmup === 'hard' || e.declineReason === 'dayform' || (readinessScore(data.checkIns[e.date]) ?? 100) < 45;
    if (weak) continue;
    const w = workingWeight(e.sets);
    const range = `${e.repMin}-${e.repMax}`;
    if (prevW != null && ((w > 0 && w < prevW * 0.95) || range !== prevRange)) {
      if (seg.length) resets++;
      seg = [];
    }
    prevW = w;
    prevRange = range;
    const atW = e.sets.filter((x) => (x.weight ?? 0) === w);
    const reps = atW.map(repsOf);
    const ys = atW.map((x, i) => e1rm(w, reps[i], confirmedRir(x, e.targetRir)));
    const ok = ys.map((y, i) => ({ y, r: reps[i] })).filter((p) => p.y > 0);
    if (!ok.length) continue;
    const top = ok.reduce((a, b) => (b.y > a.y ? b : a));
    seg.push({
      x: e.t / DAY,
      date: e.date,
      w,
      best: top.y,
      avg: ok.reduce((a, p) => a + p.y, 0) / ok.length,
      bestReps: top.r,
      reps: ok.reduce((a, p) => a + p.r, 0) / ok.length,
    });
  }
  return { seg, resets, count: xs.length };
}

/** lineare Regression y ~ Tage, hochgerechnet auf 4 Wochen, relativ zum Mittelwert (in %) */
export function trendPct(pts: { x: number; y: number }[]): number | null {
  if (pts.length < 2) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const den = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (!den || !my) return null;
  const slope = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / den;
  return ((slope * 28) / my) * 100;
}

/** Kraftentwicklung eines Zielmuskels aus allen seinen Übungen – dieselbe Kennzahl für jede Ansicht */
export function muscleStrength(data: AppData, m: MuscleId, now = Date.now(), days = STRENGTH_DAYS): MuscleStrength {
  const from = addDays(dateKey(now), -days);
  const done = data.sessions.filter((s) => s.status === 'done' && s.date >= from && s.startedAt <= now);
  const exById = new Map(data.exercises.map((e) => [e.id, e]));
  const ids = new Set(done.flatMap((s) => s.exercises.filter((e) => !e.skipped && exById.get(e.exerciseId)?.primary === m).map((e) => e.exerciseId)));
  let bsum = 0,
    msum = 0,
    wsum = 0,
    resets = 0,
    count = 0;
  const details: ExerciseStrength[] = [];
  for (const id of ids) {
    const r = comparablePoints(data, id, done);
    resets += r.resets;
    count += r.count;
    const seg = r.seg;
    if (seg.length < 3 || seg[seg.length - 1].x - seg[0].x < 10) continue;
    const bp = trendPct(seg.map((p) => ({ x: p.x, y: p.best })));
    const mp = trendPct(seg.map((p) => ({ x: p.x, y: p.avg })));
    if (bp == null || mp == null) continue;
    bsum += bp * seg.length;
    msum += mp * seg.length;
    wsum += seg.length;
    details.push({ id, name: exById.get(id)?.name ?? id, points: seg, bestPct: +bp.toFixed(1), multiPct: +mp.toFixed(1) });
  }
  if (!wsum) return { best: null, multi: null, points: 0, from: [], details: [], resets, count };
  return { best: bsum / wsum, multi: msum / wsum, points: wsum, from: details.map((d) => d.name), details, resets, count };
}
