import type { Exercise, Session } from '../lib/types';
import { e1rm, fmtNum } from '../lib/utils';
import { doneOnly, memo } from './memo';
import { occurrences } from './occurrences';

export interface SetPR {
  kind: 'weight' | 'reps' | 'e1rm' | 'bw';
  title: string;
  sub: string;
}

interface Cand {
  id: string;
  w: number;
  reps: number;
  rir: number | null;
}

/**
 * Rekorde beruhen nur auf TATSÄCHLICHER Leistung (Gewicht × geschaffte Wdh.). Geschätzte Reserve (RIR) fließt nicht ein –
 * eine Schätzung ist kein Rekord. Wiederholungsrekord gilt bei jedem Gewicht: mehr Wdh. als je zuvor bei diesem oder
 * einem schwereren Gewicht.
 */
interface Base {
  any: boolean;
  maxW: number;
  /** [Gewicht, beste Wdh.] aus der Historie */
  reps: [number, number][];
  maxE: number;
  bwReps: number;
}

/** Bisherige Bestwerte einer Übung (nur abgeschlossene Einheiten außer der aktuellen) */
function baseline(history: Session[], sessionId: string, exId: string): Base {
  // je Datenstand, Training und Übung nur einmal (Höchstwerte: Reihenfolge der Durchsicht ohne Einfluss)
  // liest nur abgeschlossene Trainings → Schlüssel ist deren (beim Abhaken unveränderte) Liste
  const done = doneOnly(history);
  return memo('prBaseline', done, `${sessionId}|${exId}`, () => baselineOf(done, sessionId, exId), 512);
}
function baselineOf(history: Session[], sessionId: string, exId: string): Base {
  const b: Base = { any: false, maxW: 0, reps: [], maxE: 0, bwReps: 0 };
  const at = new Map<number, number>();
  for (const [s, se] of occurrences(history, exId)) {
    if (s.id === sessionId || s.status !== 'done') continue;
    if (!se.excluded)
        for (const x of se.sets)
          if (x.done && x.reps) {
            b.any = true;
            const r = x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps;
            if (!x.weight) b.bwReps = Math.max(b.bwReps, r);
            else {
              b.maxW = Math.max(b.maxW, x.weight);
              at.set(x.weight, Math.max(at.get(x.weight) ?? 0, r));
              b.maxE = Math.max(b.maxE, e1rm(x.weight, r));
            }
          }
  }
  b.reps = [...at.entries()];
  return b;
}

type Run = { maxW: number; reps: Map<number, number>; maxE: number; bwReps: number };

/** beste Wdh. bei Gewicht ≥ w (Historie + frühere Sätze dieser Einheit) */
function bestRepsAtOrAbove(b: Base, run: Run, w: number): number {
  let best = 0;
  for (const [x, r] of b.reps) if (x >= w - 1e-9) best = Math.max(best, r);
  for (const [x, r] of run.reps) if (x >= w - 1e-9) best = Math.max(best, r);
  return best;
}

/** Prüft einen Satz gegen alle bisherigen Bestwerte (inkl. früherer Sätze dieser Einheit) */
function judge(b: Base, run: Run, c: Cand, ex: Exercise): SetPR | null {
  if (!b.any) return null; // erstes Mal = noch kein Rekord
  if (c.w <= 0) {
    if (ex.equipment !== 'bodyweight') return null;
    const best = Math.max(b.bwReps, run.bwReps);
    return c.reps > best && best > 0 ? { kind: 'bw', title: 'Neuer Rekord!', sub: `${c.reps} Wdh. – mehr als je zuvor (bisher ${best})` } : null;
  }
  const bestW = Math.max(b.maxW, run.maxW);
  if (c.w > bestW && bestW > 0) return { kind: 'weight', title: 'Neues Höchstgewicht!', sub: `${fmtNum(c.w)} kg × ${c.reps} – bisher max. ${fmtNum(bestW)} kg` };
  const prevReps = bestRepsAtOrAbove(b, run, c.w);
  if (prevReps > 0 && c.reps > prevReps) {
    const same = [...b.reps, ...run.reps].some(([x]) => Math.abs(x - c.w) < 1e-9);
    return { kind: 'reps', title: 'Wiederholungsrekord!', sub: `${fmtNum(c.w)} kg × ${c.reps} – mehr Wdh. als je zuvor ${same ? 'bei diesem Gewicht' : 'bei diesem oder höherem Gewicht'} (bisher ${prevReps})` };
  }
  // Kein eigener „Kraftrekord“ (e1RM): Er kann nie eintreten – wer bei Gewicht w nicht mehr Wdh. schafft als je zuvor bei
  // ≥ w, hat rechnerisch auch keine höhere e1RM; jeder Satz mit höherer e1RM ist schon Gewichts- oder Wdh.-Rekord (Audit K7).
  return null;
}

const runOf = (): Run => ({ maxW: 0, reps: new Map(), maxE: 0, bwReps: 0 });
const add = (run: Run, c: Cand) => {
  if (c.w > 0) {
    run.maxW = Math.max(run.maxW, c.w);
    run.reps.set(c.w, Math.max(run.reps.get(c.w) ?? 0, c.reps));
    run.maxE = Math.max(run.maxE, e1rm(c.w, c.reps));
  } else run.bwReps = Math.max(run.bwReps, c.reps);
};

const doneSetsOf = (session: Session, exId: string): Cand[] =>
  session.exercises
    .filter((e) => e.exerciseId === exId)
    .flatMap((e) =>
      e.sets
        .filter((x) => x.done && x.reps)
        .map((x) => ({ id: x.id, w: x.weight ?? 0, reps: x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps!, rir: x.failure ? 0 : x.rir, t: x.doneAt ?? 0 })),
    )
    .sort((a, b) => a.t - b.t);

/** Ist dieser gerade abgeschlossene Satz ein Rekord? (vor dem Speichern aufrufen) */
export function setPR(history: Session[], session: Session, ex: Exercise, cand: Cand): SetPR | null {
  const b = baseline(history, session.id, ex.id);
  const run = runOf();
  for (const c of doneSetsOf(session, ex.id)) if (c.id !== cand.id) add(run, c);
  return judge(b, run, cand, ex);
}

/** Welche Sätze dieser Einheit waren Rekorde? (für das 🏆 am Satz) */
export function prSetIds(history: Session[], session: Session, ex: Exercise): Set<string> {
  const b = baseline(history, session.id, ex.id);
  const run = runOf();
  const out = new Set<string>();
  for (const c of doneSetsOf(session, ex.id)) {
    if (judge(b, run, c, ex)) out.add(c.id);
    add(run, c);
  }
  return out;
}
