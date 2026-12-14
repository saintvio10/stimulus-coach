import { confirmedRir } from './style';
import type { AppData, Exercise, MuscleId, Session, SetLog } from '../lib/types';
import { MUSCLE, MUSCLES, isReached } from '../lib/muscles';
import { addDays, dateKey, e1rm, fmtNum, startOfWeek, WEEKDAYS_LONG, weekdayOf } from '../lib/utils';
import { sessionSets, sessionVolume, streakInfo, weekStreak } from './stats';
import { activityMinutes } from './activities';

/** geschätzte reine Arbeitszeit pro Satz (s) – der Rest des Satzabstands ist Pause */
const WORK_SEC = 40;
/** Abstände über 15 min gelten als Unterbrechung, nicht als Pause */
const MAX_GAP = 15 * 60;

const repsOf = (x: SetLog) => (x.repsL != null && x.repsR != null ? x.repsL + x.repsR : x.reps ?? 0);
/**
 * Leistung eines Satzes für Vergleiche „heute vs. letztes Mal“: geschätzte Maximalkraft nur aus Gewicht × geschafften Wdh.
 * (ohne RIR – die Reserve-Angabe ist eine Schätzung und oft vorausgefüllt; sonst kann mehr Gewicht + mehr Wdh. „schwächer“ wirken)
 */
const perf = (w: number, reps: number) => e1rm(w, reps, null);
const bestE1 = (sets: SetLog[]) => sets.reduce((b, x) => (x.done && x.weight && x.reps ? Math.max(b, perf(x.weight, repsMin(x))) : b), 0);

/**
 * Grobe Kalorienschätzung fürs Krafttraining: MET × Körpergewicht × Stunden.
 * MET 5 liegt zwischen „Krafttraining, moderat“ (3,5) und „intensiv“ (6,0) im Compendium of Physical Activities –
 * nur ein Richtwert, Pausen und Intensität variieren stark.
 */
export const KCAL_MET = 5;
export const estimateKcal = (minutes: number, kg: number) => Math.round((KCAL_MET * kg * minutes) / 60 / 5) * 5;

/** Körpergewicht zum Datum (letzter Eintrag davor, sonst der erste danach, sonst 75 kg) */
export function bodyWeightAt(body: { date: string; weight?: number }[], date: string): { kg: number; measured: boolean } {
  const w = body.filter((b) => b.weight).sort((a, b) => a.date.localeCompare(b.date));
  const before = w.filter((b) => b.date <= date).pop();
  if (before) return { kg: before.weight!, measured: true };
  // nur spätere Messungen: als Näherung nutzen, aber als angenommen kennzeichnen (keine Scheingenauigkeit)
  return w[0] ? { kg: w[0].weight!, measured: false } : { kg: 75, measured: false };
}

const repsMin = (x: SetLog) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);

export interface ExerciseCompare {
  id: string;
  name: string;
  /** mit Zusatzgewicht (sonst Vergleich über Wiederholungen) */
  weighted: boolean;
  best: { weight: number; reps: number };
  prevBest: { weight: number; reps: number; date: string } | null;
  /** Kennzahl: e1RM (kg) bzw. Wiederholungen gesamt */
  value: number;
  prevValue: number | null;
  pct: number | null;
  /**
   * Bewertung: up/down/flat. Mehr Gewicht bei etwas weniger Wdh. ist normale Progression (Epley überschätzt hohe Wdh.) –
   * bis −5 % e1RM gilt das als Fortschritt („+2,5 kg“).
   */
  trend: 'up' | 'down' | 'flat' | 'new' | 'na' | 'later';
  /** Plätze, um die die Übung heute später kam als beim letzten Mal (negativ = früher) */
  positionDelta: number | null;
  /** Vergleichsbasis: bester Satz (ähnliches Gewicht), gleiches Gewicht in beiden Einheiten, oder nicht vergleichbar */
  basis: 'best' | 'sameWeight' | 'none';
  /** Vergleich am gleichen Gewicht (wenn die besten Sätze zu verschieden waren) */
  sameWeight: { weight: number; reps: number; prevReps: number } | null;
  /** Einschränkungen der Vergleichbarkeit (weniger Sätze, später in der Einheit, anderes Gewicht) – nie als Verschlechterung gewertet */
  notes: string[];
  /** Satz für Satz: heute Satz k vs. Satz k beim letzten Mal (siehe compareSet) */
  setDiffs: SetDiff[];
  /** stärker geworden: bester Satz besser ODER mindestens ein Satz besser als derselbe Satz beim letzten Mal */
  improved: boolean;
  /** Gewichtsplus ggü. letztem Mal (kg), wenn der Fortschritt übers Gewicht kam */
  weightUp: number | null;
  /** Verlauf der Kennzahl über die letzten Einheiten (alt → heute) */
  history: number[];
  /** dieselben Punkte mit Datum und bestem Satz (für das Verlaufsdiagramm) */
  historyPts: { date: string; value: number; best: { weight: number; reps: number } }[];
  /** seit der ersten Aufzeichnung */
  first: { date: string; pct: number } | null;
  /** alle Sätze heute und in der Vergleichseinheit (Gewicht × Wdh.) – zeigt, was genau verglichen wurde */
  sets: { weight: number; reps: number }[];
  prevSets: { weight: number; reps: number }[];
  /** Gesamtvolumen (kg × Wdh.) heute vs. Vergleichseinheit, in % */
  volumePct: number | null;
}

function bestSet(sets: SetLog[]) {
  let b: { weight: number; reps: number; e: number } | null = null;
  for (const x of sets) {
    if (!x.done || !x.weight || !repsMin(x)) continue;
    const e = perf(x.weight, repsMin(x));
    if (!b || e > b.e) b = { weight: x.weight, reps: repsMin(x), e };
  }
  return b;
}

export interface SetDiff {
  k: number;
  today: { weight: number; reps: number };
  last: { weight: number; reps: number } | null;
  /** Veränderung der geschätzten Kraft in % (null = nicht vergleichbar) */
  pct: number | null;
  /** Wdh.-Unterschied bei gleichem Gewicht */
  repDiff: number | null;
  /** 'later' = etwas schwächer, aber die Übung kam heute deutlich später (Vorermüdung) → nicht als Rückgang gewertet */
  verdict: 'better' | 'heavier' | 'same' | 'worse' | 'later' | 'na' | 'new';
  /** besser, obwohl die Übung heute deutlich später kam */
  despite?: boolean;
}

/**
 * Regel für den Vergleich zweier Sätze:
 * – gleiches Gewicht: jede Wdh. mehr ist besser, jede weniger schlechter;
 * – Gewicht bis 20 % anders: geschätzte Kraft nach Epley (Gewicht × (1 + Wdh./30)). Faustregel bei ~10 Wdh.:
 *   2,5 % weniger Gewicht ≈ 1 Wdh. mehr nötig. Mehr Gewicht mit etwas weniger Wdh. (bis −5 %) gilt als besser;
 * – mehr als 20 % Unterschied: nicht vergleichbar (Kraftschätzungen über weit entfernte Wdh.-Bereiche sind unzuverlässig).
 */
/**
 * Gemeinsame Regel für Vergleichbarkeit über verschiedene Gewichte (Satzvergleich, Übungszusammenfassung, „seit Beginn“):
 * Gewichte, die mehr als 20 % auseinanderliegen – egal in welche Richtung –, werden nicht über die Kraftschätzung verglichen
 * (Epley ist über große Wdh.-Unterschiede unzuverlässig; oft steckt ein Geräte- oder Variantenwechsel dahinter).
 */
export const COMPARABLE_JUMP = 0.2;
export const comparableWeights = (a: number, b: number) => a > 0 && b > 0 && Math.abs(a - b) <= COMPARABLE_JUMP * Math.max(a, b);
/**
 * Körpergewichtsübungen: das eingetragene Gewicht ist nur das Zusatzgewicht – die Last ist Körpergewicht + Zusatz.
 * Eine Kraftschätzung allein aus dem Zusatzgewicht wäre falsch (z. B. +5 → +10 kg ergäbe „+81 %“, real eher −4 %).
 * Daher nur gleiches Zusatzgewicht vergleichen (über Wdh.), verschiedene Zusatzgewichte gelten als nicht vergleichbar.
 */
export const comparableLoads = (a: number, b: number, bodyweight: boolean) => (bodyweight ? Math.abs(a - b) < 1e-9 : comparableWeights(a, b));

export function compareSet(today: { weight: number; reps: number }, last: { weight: number; reps: number } | null, bodyweight = false): Omit<SetDiff, 'k'> {
  if (!last) return { today, last, pct: null, repDiff: null, verdict: 'new' };
  const w = today.weight,
    lw = last.weight;
  if (Math.abs(w - lw) < 1e-9) {
    const repDiff = today.reps - last.reps;
    const pct = w > 0 ? (perf(w, today.reps) / perf(w, last.reps) - 1) * 100 : (today.reps / Math.max(1, last.reps) - 1) * 100;
    return { today, last, pct, repDiff, verdict: repDiff > 0 ? 'better' : repDiff < 0 ? 'worse' : 'same' };
  }
  if (!comparableLoads(w, lw, bodyweight)) return { today, last, pct: null, repDiff: null, verdict: 'na' };
  const pct = (perf(w, today.reps) / perf(lw, last.reps) - 1) * 100;
  const heavier = w > lw;
  // „besser/stärker“ nur bei höherer geschätzter Kraft – dieselbe Regel wie der Live-Hinweis vor dem Satz.
  // Mehr Gewicht mit etwas weniger Wdh. (bis −5 %) ist normale Progression nach einer Steigerung: eigenes Urteil „mehr Gewicht“.
  const verdict = pct >= 0.5 ? 'better' : heavier && pct > -5 ? 'heavier' : pct <= -0.5 ? 'worse' : 'same';
  return { today, last, pct, repDiff: null, verdict };
}

/** Je Übung: heute vs. letztes Mal (bester Satz, e1RM bzw. Wdh.), Verlauf und Fortschritt seit Beginn */
export function exerciseComparison(session: Session, history: Session[], exercises: Exercise[]): ExerciseCompare[] {
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const before = history.filter((s) => s.status === 'done' && s.id !== session.id && s.startedAt < session.startedAt).sort((a, b) => a.startedAt - b.startedAt);
  const out: ExerciseCompare[] = [];
  const seen = new Set<string>();
  for (const se of session.exercises) {
    if (seen.has(se.exerciseId)) continue;
    const doneSets = session.exercises.filter((e) => e.exerciseId === se.exerciseId).flatMap((e) => e.sets.filter((x) => x.done));
    if (!doneSets.length) continue;
    seen.add(se.exerciseId);
    const metric = (sets: SetLog[]) => {
      const b = bestSet(sets);
      if (b) return { weighted: true, value: b.e, best: { weight: b.weight, reps: b.reps } };
      // ohne Zusatzgewicht: bester Satz (Wdh.) – unabhängig davon, wie viele Sätze heute in die Zeit gepasst haben
      const reps = sets.filter((x) => x.done).map(repsMin);
      const top = Math.max(0, ...reps);
      return top ? { weighted: false, value: top, best: { weight: 0, reps: top } } : null;
    };
    const cur = metric(doneSets);
    if (!cur) continue;
    const isBw = exMap.get(se.exerciseId)?.equipment === 'bodyweight';
    const past = before
      .map((s) => ({ s, m: metric(s.exercises.filter((e) => e.exerciseId === se.exerciseId).flatMap((e) => e.sets.filter((x) => x.done))) }))
      .filter((x): x is { s: Session; m: NonNullable<typeof cur> } => !!x.m && x.m.weighted === cur.weighted);
    const last = past[past.length - 1];
    // „seit Beginn“ nur über eine durchgehend vergleichbare Kette (kein Sprung > 20 % zwischen zwei Einheiten, z. B. Gerätewechsel)
    const chain = [...past.map((x) => x.m), cur];
    let ci = chain.length - 1;
    while (ci > 0 && (!cur.weighted || comparableLoads(chain[ci].best.weight, chain[ci - 1].best.weight, isBw))) ci--;
    const firstP = ci < past.length ? past[ci] : undefined;
    const lastSets = last ? last.s.exercises.filter((e) => e.exerciseId === se.exerciseId).flatMap((e) => e.sets.filter((x) => x.done)) : [];
    const simple = (xs: SetLog[]) => xs.map((x) => ({ weight: x.weight ?? 0, reps: repsMin(x) }));
    const vol = (xs: SetLog[]) => xs.reduce((a, x) => a + (x.weight ?? 0) * repsMin(x), 0);
    let pct = last ? (cur.value / last.m.value - 1) * 100 : null;
    const dw = last && cur.weighted ? cur.best.weight - last.m.best.weight : 0;
    const weightUp = dw > 0 && pct != null && pct > -5 ? dw : null;
    // Faire Basis: Kraftschätzungen aus sehr unterschiedlichen Gewichten/Wdh.-Bereichen sind unzuverlässig (besonders bei
    // kleinen Muskeln). Liegen die besten Sätze > 20 % auseinander – leichter ODER schwerer, gleiche Regel wie beim
    // Satzvergleich –, wird am gleichen Gewicht verglichen; gibt es keins, gilt die Übung als „nicht direkt vergleichbar“.
    let basis: ExerciseCompare['basis'] = 'best';
    let sameWeight: ExerciseCompare['sameWeight'] = null;
    if (last && cur.weighted && !comparableLoads(cur.best.weight, last.m.best.weight, isBw)) {
      const top = (xs: SetLog[]) => {
        const m = new Map<number, number>();
        for (const x of xs) if (x.done && x.weight && repsMin(x)) m.set(x.weight, Math.max(m.get(x.weight) ?? 0, repsMin(x)));
        return m;
      };
      const a = top(doneSets);
      const b = top(lastSets);
      const common = [...a.keys()].filter((w) => b.has(w)).sort((x, y) => y - x);
      if (common.length) {
        const w = common[0];
        basis = 'sameWeight';
        sameWeight = { weight: w, reps: a.get(w)!, prevReps: b.get(w)! };
        pct = (perf(w, a.get(w)!) / perf(w, b.get(w)!) - 1) * 100;
      } else {
        basis = 'none';
        pct = null;
      }
    }
    const notes: string[] = [];
    let positionDelta: number | null = null;
    if (last) {
      if (basis === 'none')
        notes.push(
          isBw
            ? `anderes Zusatzgewicht als zuletzt (${fmtNum(cur.best.weight)} statt ${fmtNum(last.m.best.weight)} kg) – ohne Körpergewicht nicht direkt vergleichbar`
            : `${dw > 0 ? 'deutlich schwerer' : 'deutlich leichter'} als zuletzt (${fmtNum(cur.best.weight)} statt ${fmtNum(last.m.best.weight)} kg) – nicht direkt vergleichbar${dw > 0 ? ' (anderes Gerät oder andere Variante?)' : ''}`,
        );
      if (basis === 'sameWeight') notes.push(isBw ? `verglichen beim gleichen Zusatzgewicht (${fmtNum(sameWeight!.weight)} kg)` : `verglichen am gleichen Gewicht (${fmtNum(sameWeight!.weight)} kg), weil die schwersten Sätze zu verschieden waren`);
      const nToday = doneSets.length;
      const nLast = lastSets.length;
      if (nToday < nLast) notes.push(`${nToday} statt ${nLast} Sätze – zählt nicht als schwächer (Vergleich über den besten Satz)`);
      const pos = (s: Session) => s.exercises.filter((e) => e.sets.some((x) => x.done)).findIndex((e) => e.exerciseId === se.exerciseId);
      const pNow = pos(session);
      const pLast = pos(last.s);
      if (pNow >= 0 && pLast >= 0) positionDelta = pNow - pLast;
      if (positionDelta != null && positionDelta >= 2) notes.push(`heute als ${pNow + 1}. statt ${pLast + 1}. Übung – mehr Vorermüdung`);
    }
    const simpleSets = (xs: SetLog[]) => xs.map((x) => ({ weight: x.weight ?? 0, reps: repsMin(x) }));
    const lastSimple = simpleSets(lastSets);
    // Deutlich später in der Einheit (≥ 2 Plätze): kleiner Rückgang (< 10 %) ist typische Vorermüdung (Reihenfolge-Effekt,
    // z. B. Simão et al. 2012) → grau statt rot; besser trotz späterer Position → besonders gelobt. Keine Umrechnung der Werte.
    const later = (positionDelta ?? 0) >= 2;
    const FATIGUE_TOLERANCE = -10;
    const setDiffs: SetDiff[] = last
      ? simpleSets(doneSets).map((t, k) => {
          const d = compareSet(t, lastSimple[k] ?? null, isBw);
          if (later && d.verdict === 'worse' && (d.pct ?? -100) > FATIGUE_TOLERANCE) return { k, ...d, verdict: 'later' as const };
          if (later && d.verdict === 'better') return { k, ...d, despite: true };
          return { k, ...d };
        })
      : [];
    const rawTrend: ExerciseCompare['trend'] =
      !last ? 'new' : basis === 'none' ? 'na' : (basis === 'best' && weightUp) || (pct ?? 0) >= 0.5 ? 'up' : (pct ?? 0) <= -0.5 ? 'down' : 'flat';
    const trend: ExerciseCompare['trend'] = rawTrend === 'down' && later && (pct ?? -100) > FATIGUE_TOLERANCE ? 'later' : rawTrend;
    if (trend === 'later') notes.push(`etwas schwächer (${fmtNum(pct ?? 0, 1)} %), aber deutlich später in der Einheit – zählt nicht als Rückgang`);
    else if (later && (rawTrend === 'up' || setDiffs.some((d) => d.verdict === 'better'))) notes.push('besser trotz späterer Position in der Einheit – besonders stark 💪');
    out.push({
      id: se.exerciseId,
      name: exMap.get(se.exerciseId)?.name ?? se.exerciseId,
      weighted: cur.weighted,
      best: cur.best,
      prevBest: last ? { ...last.m.best, date: last.s.date } : null,
      value: cur.value,
      prevValue: last ? last.m.value : null,
      pct,
      trend,
      weightUp: basis === 'best' ? weightUp : null,
      history: [...past.slice(-7).map((x) => x.m.value), cur.value],
      historyPts: [...past.slice(-7).map((x) => ({ date: x.s.date, value: x.m.value, best: x.m.best })), { date: session.date, value: cur.value, best: cur.best }],
      first: firstP && ci <= past.length - 2 ? { date: firstP.s.date, pct: (cur.value / firstP.m.value - 1) * 100 } : null,
      sets: simple(doneSets),
      prevSets: simple(lastSets),
      // Volumen nur bei gleicher Satzzahl vergleichen (weniger Sätze aus Zeitgründen ≠ schwächer)
      volumePct: last && vol(lastSets) > 0 && doneSets.length === lastSets.length ? (vol(doneSets) / vol(lastSets) - 1) * 100 : null,
      basis,
      sameWeight,
      notes,
      positionDelta,
      setDiffs,
      improved: trend === 'up' || setDiffs.some((d) => d.verdict === 'better'),
    });
  }
  return out;
}

export interface SessionStats {
  durationMin: number;
  sets: number;
  plannedSets: number | null;
  reps: number;
  volume: number;
  exercises: number;
  /** Ø Abstand zwischen zwei Sätzen (s) – inkl. Satz */
  avgGapSec: number | null;
  /** geschätzte Pausenzeit gesamt (min) */
  restMin: number | null;
  /** geschätzte Arbeitszeit unter Spannung (min) */
  workMin: number;
  longestGapSec: number | null;
  avgRir: number | null;
  failureSets: number;
  muscles: { muscle: MuscleId; sets: number }[];
  prev: { date: string; volumePct: number | null; sets: number; durationMin: number | null } | null;
  bestGain: { name: string; pct: number } | null;
  improved: number;
}

export function sessionStats(session: Session, history: Session[], exercises: Exercise[], now = Date.now()): SessionStats {
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const done = session.exercises.flatMap((e) => e.sets.filter((x) => x.done));
  const times = done.map((x) => x.doneAt).filter((t): t is number => t != null).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const g = (times[i] - times[i - 1]) / 1000;
    if (g > 5 && g < MAX_GAP) gaps.push(g);
  }
  // nur bestätigte RIR-Angaben (nicht angetippte MV-Vorauswahl = keine Angabe)
  const confirmed = session.exercises.flatMap((e) => e.sets.filter((x) => x.done).map((x) => confirmedRir(x, e.targetRir)));
  const rirs = confirmed.filter((r): r is number => r != null);
  const musc = new Map<MuscleId, number>();
  for (const se of session.exercises) {
    const ex = exMap.get(se.exerciseId);
    const n = se.sets.filter((x) => x.done).length;
    if (!ex || !n) continue;
    for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) {
      if (MUSCLE[m].indirectOnly && c < 1) continue;
      musc.set(m, (musc.get(m) ?? 0) + c * n);
    }
  }
  const before = history.filter((s) => s.status === 'done' && s.id !== session.id && s.startedAt < session.startedAt).sort((a, b) => b.startedAt - a.startedAt);
  const prevSame = before.find((s) => s.split === session.split);
  const vol = sessionVolume(session);
  // bester Fortschritt je Übung (e1RM ggü. dem letzten Mal)
  let bestGain: SessionStats['bestGain'] = null;
  let improved = 0;
  for (const se of session.exercises) {
    const cur = bestE1(se.sets);
    if (!cur) continue;
    const last = before.find((s) => s.exercises.some((e) => e.exerciseId === se.exerciseId && e.sets.some((x) => x.done)));
    const prevBest = last ? Math.max(...last.exercises.filter((e) => e.exerciseId === se.exerciseId).map((e) => bestE1(e.sets))) : 0;
    if (!prevBest) continue;
    const pct = (cur / prevBest - 1) * 100;
    if (pct > 0.5) improved++;
    if (pct > 0.5 && (!bestGain || pct > bestGain.pct)) bestGain = { name: exMap.get(se.exerciseId)?.name ?? se.exerciseId, pct };
  }
  const sets = done.length;
  return {
    durationMin: Math.max(1, Math.round(((session.endedAt ?? now) - session.startedAt) / 60000)),
    sets,
    plannedSets: session.plannedSets ?? null,
    reps: done.reduce((a, x) => a + repsOf(x), 0),
    volume: vol,
    exercises: session.exercises.filter((e) => e.sets.some((x) => x.done)).length,
    avgGapSec: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
    restMin: gaps.length ? gaps.reduce((a, g) => a + Math.max(0, g - WORK_SEC), 0) / 60 : null,
    workMin: (sets * WORK_SEC) / 60,
    longestGapSec: gaps.length ? Math.max(...gaps) : null,
    avgRir: rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null,
    failureSets: confirmed.filter((r) => r === 0).length,
    muscles: [...musc.entries()].map(([muscle, s]) => ({ muscle, sets: s })).filter((x) => x.sets >= 1).sort((a, b) => b.sets - a.sets),
    prev: prevSame
      ? {
          date: prevSame.date,
          volumePct: sessionVolume(prevSame) > 0 ? (vol / sessionVolume(prevSame) - 1) * 100 : null,
          sets: sessionSets(prevSame),
          durationMin: prevSame.endedAt ? Math.round((prevSame.endedAt - prevSame.startedAt) / 60000) : null,
        }
      : null,
    bestGain,
    improved,
  };
}

/** Einheiten in der aktuellen Kalenderwoche */
export function sessionsThisWeek(sessions: Session[], today = dateKey()) {
  const w = startOfWeek(today);
  return sessions.filter((s) => s.status === 'done' && s.date >= w && s.date <= addDays(w, 6)).length;
}

export interface OverallStats {
  sessions: number;
  hours: number;
  volume: number;
  sets: number;
  reps: number;
  avgMin: number | null;
  avgGapSec: number | null;
  avgRestPerSession: number | null;
  prs: number;
  streak: number;
  longestStreak: number;
  perWeek: number;
  favExercise: { name: string; sets: number } | null;
  favDay: string | null;
  avgStart: string | null;
  heaviest: { name: string; weight: number; reps: number } | null;
  topGains: { name: string; from: number; to: number; pct: number }[];
  muscles: { muscle: MuscleId; perWeek: number }[];
  activities: { count: number; minutes: number; km: number; steps: number };
}

export function overallStats(data: AppData, days: number | null, today = dateKey()): OverallStats {
  const from = days ? addDays(today, -days + 1) : '0000-00-00';
  const all = data.sessions.filter((s) => s.status === 'done').sort((a, b) => a.startedAt - b.startedAt);
  const ss = all.filter((s) => s.date >= from);
  const exMap = new Map(data.exercises.map((e) => [e.id, e]));
  const stats = ss.map((s) => sessionStats(s, all, data.exercises));
  const withGap = stats.filter((x) => x.avgGapSec != null);
  const setsBy = new Map<string, number>();
  const dayCount = new Map<number, number>();
  let heaviest: OverallStats['heaviest'] = null;
  const series = new Map<string, number[]>();
  for (const s of ss) {
    dayCount.set(weekdayOf(s.date), (dayCount.get(weekdayOf(s.date)) ?? 0) + 1);
    for (const se of s.exercises) {
      const d = se.sets.filter((x) => x.done);
      if (!d.length) continue;
      setsBy.set(se.exerciseId, (setsBy.get(se.exerciseId) ?? 0) + d.length);
      const b = bestE1(d);
      if (b) series.set(se.exerciseId, [...(series.get(se.exerciseId) ?? []), b]);
      for (const x of d)
        if (x.weight && x.reps && (!heaviest || x.weight > heaviest.weight)) heaviest = { name: exMap.get(se.exerciseId)?.name ?? se.exerciseId, weight: x.weight, reps: x.reps };
    }
  }
  const fav = [...setsBy.entries()].sort((a, b) => b[1] - a[1])[0];
  const favD = [...dayCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const starts = ss.map((s) => {
    const d = new Date(s.startedAt);
    return d.getHours() * 60 + d.getMinutes();
  });
  const avgStartMin = starts.length ? Math.round(starts.reduce((a, b) => a + b, 0) / starts.length) : null;
  // Zeitraum ab dem ersten Training im Fenster (sonst verfälschen leere Wochen vor Trackingbeginn den Schnitt)
  const sinceFirst = ss.length ? (Date.parse(today) - Date.parse(ss[0].date)) / 86_400_000 + 1 : 7;
  const spanDays = Math.max(7, Math.min(days ?? Infinity, sinceFirst));
  const weeks = Math.max(1, spanDays / 7);
  const musc = new Map<MuscleId, number>();
  for (const st of stats) for (const m of st.muscles) musc.set(m.muscle, (musc.get(m.muscle) ?? 0) + m.sets);
  // nur absolvierte Aktivitäten (geplante zählen erst nach Bestätigung)
  const acts = (data.activities ?? []).filter((a) => !a.planned && a.date >= from);
  return {
    sessions: ss.length,
    hours: stats.reduce((a, x) => a + x.durationMin, 0) / 60,
    volume: stats.reduce((a, x) => a + x.volume, 0),
    sets: stats.reduce((a, x) => a + x.sets, 0),
    reps: stats.reduce((a, x) => a + x.reps, 0),
    avgMin: stats.length ? Math.round(stats.reduce((a, x) => a + x.durationMin, 0) / stats.length) : null,
    avgGapSec: withGap.length ? withGap.reduce((a, x) => a + x.avgGapSec!, 0) / withGap.length : null,
    avgRestPerSession: withGap.length ? withGap.reduce((a, x) => a + (x.restMin ?? 0), 0) / withGap.length : null,
    prs: ss.reduce((a, s) => a + (s.prs?.length ?? 0), 0),
    streak: weekStreak(all, today, data.settings.sessionsPerWeek),
    longestStreak: streakInfo(all, data.settings.sessionsPerWeek, today).best,
    perWeek: ss.length / weeks,
    favExercise: fav ? { name: exMap.get(fav[0])?.name ?? fav[0], sets: fav[1] } : null,
    favDay: favD ? WEEKDAYS_LONG[favD[0]] : null,
    avgStart: avgStartMin != null ? `${String(Math.floor(avgStartMin / 60)).padStart(2, '0')}:${String(avgStartMin % 60).padStart(2, '0')}` : null,
    heaviest,
    topGains: [...series.entries()]
      .filter(([, v]) => v.length >= 3)
      .map(([id, v]) => ({ name: exMap.get(id)?.name ?? id, from: v[0], to: v[v.length - 1], pct: (v[v.length - 1] / v[0] - 1) * 100 }))
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 5),
    muscles: [...musc.entries()]
      .filter(([m]) => !MUSCLE[m].indirectOnly)
      .map(([muscle, s]) => ({ muscle, perWeek: s / weeks }))
      .sort((a, b) => b.perWeek - a.perWeek),
    activities: {
      count: acts.length,
      minutes: acts.reduce((a, x) => a + activityMinutes(x), 0),
      km: acts.reduce((a, x) => a + (x.km ?? 0), 0),
      steps: acts.reduce((a, x) => a + (x.steps ?? 0), 0),
    },
  };
}

export const fmtMinSec = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// ───────────────────────── Wochenrückblick ─────────────────────────

export interface WeekReview {
  start: string;
  end: string;
  complete: boolean;
  sessions: number;
  prevSessions: number;
  minutes: number;
  sets: number;
  prevSets: number;
  volume: number;
  prevVolume: number;
  reps: number;
  prs: string[];
  gains: { name: string; pct: number }[];
  muscles: { muscle: MuscleId; sets: number; target: number; prev: number }[];
  avgRir: number | null;
  avgGapSec: number | null;
  activities: number;
  activityMin: number;
  weight: { avg: number; prevAvg: number | null } | null;
  streak: number;
  score: number;
  headline: string;
  focus: string[];
}

export const weekSets = (data: AppData, start: string) => {
  const end = addDays(start, 6);
  const ss = data.sessions.filter((s) => s.status === 'done' && s.date >= start && s.date <= end);
  const exMap = new Map(data.exercises.map((e) => [e.id, e]));
  const m = new Map<MuscleId, number>();
  for (const s of ss)
    for (const se of s.exercises) {
      const ex = exMap.get(se.exerciseId);
      const n = se.sets.filter((x) => x.done).length;
      if (!ex || !n) continue;
      for (const [mm, c] of Object.entries(ex.muscles) as [MuscleId, number][]) m.set(mm, (m.get(mm) ?? 0) + c * n);
    }
  return { ss, m };
};

export function weekReview(data: AppData, start: string, targetOf: (m: MuscleId) => number, today = dateKey(), freq = data.settings.sessionsPerWeek): WeekReview {
  const end = addDays(start, 6);
  const prevStart = addDays(start, -7);
  const all = data.sessions.filter((s) => s.status === 'done').sort((a, b) => a.startedAt - b.startedAt);
  const cur = weekSets(data, start);
  const prev = weekSets(data, prevStart);
  const st = cur.ss.map((s) => sessionStats(s, all, data.exercises));
  const prevSt = prev.ss.map((s) => sessionStats(s, all, data.exercises));
  const gainsMap = new Map<string, number>();
  for (const x of st) if (x.bestGain) gainsMap.set(x.bestGain.name, Math.max(gainsMap.get(x.bestGain.name) ?? 0, x.bestGain.pct));
  const rirs = cur.ss.flatMap((s) => s.exercises.flatMap((e) => e.sets.filter((x) => x.done).map((x) => confirmedRir(x, e.targetRir)))).filter((r): r is number => r != null);
  const gaps = st.filter((x) => x.avgGapSec != null);
  const muscles = MUSCLES.filter((m) => !m.indirectOnly).map((m) => ({ muscle: m.id, sets: cur.m.get(m.id) ?? 0, target: targetOf(m.id), prev: prev.m.get(m.id) ?? 0 }));
  const reached = muscles.filter((m) => isReached(m.sets, m.target)).length;
  const acts = (data.activities ?? []).filter((a) => !a.planned && a.date >= start && a.date <= end);
  const wAvg = (from: string, to: string) => {
    const w = data.body.filter((b) => b.weight && b.date >= from && b.date <= to).map((b) => b.weight!);
    return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null;
  };
  const wa = wAvg(start, end);
  const sets = st.reduce((a, x) => a + x.sets, 0);
  const prs = cur.ss.flatMap((s) => s.prs ?? []);
  // Wochen-Score 0–100: Volumen-Zielerreichung (60 %), Konstanz (25 %), Intensität (15 %)
  const volScore = muscles.reduce((a, m) => a + Math.min(1, m.target ? m.sets / m.target : 1), 0) / Math.max(1, muscles.length);
  const consScore = Math.min(1, cur.ss.length / Math.max(1, freq));
  const avgRir = rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null;
  const intScore = avgRir == null ? 0.7 : avgRir <= 2 ? 1 : avgRir <= 3 ? 0.7 : 0.4;
  const score = Math.round(100 * (0.6 * volScore + 0.25 * consScore + 0.15 * intScore));
  const under = muscles
    .filter((m) => m.sets < m.target * 0.75)
    .sort((a, b) => a.sets / Math.max(1, a.target) - b.sets / Math.max(1, b.target))
    .slice(0, 3);
  const focus: string[] = [];
  if (under.length) focus.push(`Mehr Volumen für ${under.map((m) => MUSCLE[m.muscle].short).join(', ')} – der Plan priorisiert das automatisch.`);
  if (avgRir != null && avgRir > 2.5) focus.push(`Ø ${fmtNum(avgRir, 1)} RIR: Sätze 1–2 Wdh. näher ans Versagen bringen.`);
  if (cur.ss.length < data.settings.sessionsPerWeek) focus.push(`${cur.ss.length}/${data.settings.sessionsPerWeek} Einheiten – trag deine freien Tage früh ein, dann verteilt der Plan besser.`);
  if (!focus.length) focus.push('Alles im Soll – genauso weitermachen und Gewichte steigern, wo die App es vorschlägt.');
  const headline =
    cur.ss.length === 0
      ? 'Keine Einheit diese Woche'
      : score >= 85
        ? 'Starke Woche 💪'
        : score >= 65
          ? 'Solide Woche'
          : 'Ausbaufähige Woche';
  return {
    start,
    end,
    complete: end < today,
    sessions: cur.ss.length,
    prevSessions: prev.ss.length,
    minutes: st.reduce((a, x) => a + x.durationMin, 0),
    sets,
    prevSets: prevSt.reduce((a, x) => a + x.sets, 0),
    volume: st.reduce((a, x) => a + x.volume, 0),
    prevVolume: prevSt.reduce((a, x) => a + x.volume, 0),
    reps: st.reduce((a, x) => a + x.reps, 0),
    prs,
    gains: [...gainsMap.entries()].map(([name, pct]) => ({ name, pct })).sort((a, b) => b.pct - a.pct).slice(0, 4),
    muscles,
    avgRir,
    avgGapSec: gaps.length ? gaps.reduce((a, x) => a + x.avgGapSec!, 0) / gaps.length : null,
    activities: acts.length,
    activityMin: acts.reduce((a, x) => a + activityMinutes(x), 0),
    weight: wa != null ? { avg: wa, prevAvg: wAvg(prevStart, addDays(start, -1)) } : null,
    streak: weekStreak(all, end < today ? end : today, data.settings.sessionsPerWeek),
    score: cur.ss.length ? score : 0,
    headline,
    focus,
  };
}
