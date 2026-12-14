import { comparableLoads } from './sessionStats';
import { confirmedRir } from './style';
import type { CheckIn, Exercise, Session, SessionExercise, Settings } from '../lib/types';
import { adviseExercise, exposures, repGoal } from './progression';
import { robustCapacity } from './capacity';
import { e1rm, fmtNum } from '../lib/utils';
import { setPR } from './prs';

export type VerdictTone = 'good' | 'light' | 'heavy' | 'mixed';

export interface Verdict {
  tone: VerdictTone;
  title: string;
  /** kurze Begründungen aus deinen Werten */
  points: string[];
  /** Empfehlung fürs nächste Mal (aus der normalen Progressionslogik, inkl. heutiger Einheit) */
  next: string;
}

const repsOf = (x: { reps: number | null; repsL?: number | null; repsR?: number | null }) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);

/**
 * Automatische Bewertung einer abgeschlossenen Übung anhand deiner Werte – du musst nichts einschätzen.
 * Grundlage: Wiederholungen im Verhältnis zum Zielbereich, Abstand zum Versagen (RIR), Vergleich mit dem letzten Mal.
 * Die Empfehlung fürs nächste Mal kommt aus derselben Progressionslogik wie der Plan (heutige Sätze mitgerechnet).
 */
export function exerciseVerdict(
  ex: Exercise,
  se: SessionExercise,
  session: Session,
  sessions: Session[],
  ctx: { settings: Settings; checkIns: Record<string, CheckIn> },
): Verdict | null {
  const done = se.sets.filter((x) => x.done && repsOf(x) > 0);
  if (!done.length) return null;
  const reps = done.map(repsOf);
  // nur bestätigte Angaben (eine nicht angetippte MV-Vorauswahl ist keine Angabe)
  const rirs = done.map((x) => confirmedRir(x, se.targetRir)).filter((x): x is number => x != null);
  const avgRir = rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null;
  const above = reps.filter((r) => r > se.repMax).length;
  const below = reps.filter((r) => r < se.repMin).length;
  const n = reps.length;
  const points: string[] = [];

  let tone: VerdictTone;
  let title: string;
  if (above > n / 2 || (avgRir != null && avgRir >= 3 && reps[0] >= se.repMin)) {
    tone = 'light';
    title = 'Gewicht war zu leicht';
    if (above) points.push(`${above} von ${n} Sätzen über dem Zielbereich (${se.repMin}–${se.repMax} Wdh.)`);
    if (avgRir != null && avgRir >= 3) points.push(`Ø ${fmtNum(avgRir, 1)} Wdh. Reserve – für starken Reiz näher ans Versagen (0–2)`);
  } else if (below > n / 2) {
    tone = 'heavy';
    title = 'Gewicht war zu schwer';
    points.push(`${below} von ${n} Sätzen unter ${se.repMin} Wdh.`);
  } else if (below || above) {
    tone = 'mixed';
    title = 'Gewicht passt weitgehend';
    if (below) points.push(`${below === 1 ? '1 Satz' : `${below} Sätze`} unter ${se.repMin} Wdh. – Ermüdung am Ende ist normal`);
    if (above) points.push(`${above === 1 ? '1 Satz' : `${above} Sätze`} über ${se.repMax} Wdh.`);
  } else {
    tone = 'good';
    title = 'Gewicht passt';
    points.push(`Alle Sätze im Zielbereich (${reps.join(' / ')} Wdh.)`);
  }
  if (avgRir != null && avgRir < 3 && tone !== 'light') points.push(`Ø ${fmtNum(avgRir, 1)} Wdh. Reserve – nah genug am Versagen`);

  // Vergleich mit dem letzten Mal
  const prior = sessions.filter((s) => s.id !== session.id);
  const last = exposures(ex.id, prior)[0];
  if (last) {
    const lw = last.sets.map((x) => x.weight ?? 0);
    const tw = done.map((x) => x.weight ?? 0);
    const sameW = lw.length && tw.every((w) => w === tw[0]) && lw.every((w) => w === tw[0]);
    if (sameW) {
      const k = Math.min(last.sets.length, n);
      const diff = reps.slice(0, k).reduce((a, r) => a + r, 0) - last.sets.slice(0, k).reduce((a, x) => a + repsOf(x), 0);
      points.push(diff > 0 ? `+${diff} Wdh. ggü. letztem Mal bei gleichem Gewicht – Fortschritt` : diff < 0 ? `${diff} Wdh. ggü. letztem Mal bei gleichem Gewicht` : 'Gleiche Wiederholungen wie letztes Mal');
    } else {
      // Leistung des besten Satzes aus Gewicht × geschafften Wdh. (ohne RIR – die Reserve ist geschätzt und oft vorausgefüllt)
      type S = { weight: number | null; reps: number | null; repsL?: number | null; repsR?: number | null };
      const bestOf = (sets: S[]) => sets.reduce<S | null>((b, x) => (!b || e1rm(x.weight ?? 0, repsOf(x)) > e1rm(b.weight ?? 0, repsOf(b)) ? x : b), null);
      const la = bestOf(last.sets);
      const to = bestOf(done);
      const a = la ? e1rm(la.weight ?? 0, repsOf(la)) : 0;
      const b = to ? e1rm(to.weight ?? 0, repsOf(to)) : 0;
      if (a > 0 && b > 0 && la && to) {
        const pct = ((b - a) / a) * 100;
        const day = new Date(last.t).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
        points.push(
          `Bester Satz ${fmtNum(to.weight ?? 0)} kg × ${repsOf(to)} vs. ${fmtNum(la.weight ?? 0)} kg × ${repsOf(la)} (${day}): ${Math.abs(pct) < 0.5 ? 'gleich stark' : `${pct > 0 ? '+' : '−'}${fmtNum(Math.abs(pct), 1)} % ${pct > 0 ? 'stärker' : 'schwächer'}`} (geschätzte Maximalkraft)`,
        );
      }
    }
  }

  // Empfehlung fürs nächste Mal: heutige Übung als abgeschlossen mitrechnen
  const tmp: Session = { ...session, status: 'done', endedAt: session.endedAt ?? Date.now(), exercises: [se] };
  const adv = adviseExercise(ex, [...prior, tmp], ctx, se.repMin, se.repMax, se.targetRir);
  const curW = done[done.length - 1].weight ?? 0;
  const next =
    adv.weight == null
      ? adv.text
      : adv.weight > curW
        ? `Nächstes Mal ${fmtNum(adv.weight)} kg, Ziel ${adv.repTarget}+ Wdh.`
        : adv.weight < curW
          ? `Nächstes Mal ${fmtNum(adv.weight)} kg – damit landest du wieder im Zielbereich`
          : `Nächstes Mal bei ${fmtNum(adv.weight)} kg bleiben und ${adv.repTarget} Wdh. anpeilen${tone === 'heavy' ? ' – klappt es wieder nicht, eine Stufe leichter' : ''}`;
  return { tone, title, points: points.slice(0, 4), next };
}

/** Vergleichssatz vom letzten Mal: derselbe Satz (k), sonst der letzte damals */
function lastSetFor(ex: Exercise, k: number, prior: Session[]) {
  const last = exposures(ex.id, prior)[0];
  if (!last) return null;
  const l = last.sets[k] ?? last.sets[last.sets.length - 1];
  return l ? { w: l.weight ?? 0, reps: repsOf(l), date: last.date, same: !!last.sets[k] } : null;
}

/**
 * „Letztes Mal geschlagen“: gleiches Gewicht → mehr Wdh.; anderes Gewicht → höhere Kraft (e1RM aus den tatsächlich
 * geschafften Wdh., ohne RIR – wie bei den Rekorden). Gibt die nötigen Wdh. bei Gewicht w zurück (null = unrealistisch).
 */
export function repsToBeat(last: { w: number; reps: number }, w: number, bodyweight = false): number | null {
  if (Math.abs(last.w - w) < 1e-9) return last.reps + 1;
  // Umrechnung über die Kraftschätzung nur bei vergleichbaren Gewichten – dieselbe Regel wie in der Trainingszusammenfassung
  // (Gewichte > 20 % auseinander bzw. Körpergewicht mit anderem Zusatzgewicht: nicht vergleichbar)
  if (w <= 0 || last.w <= 0 || !comparableLoads(w, last.w, bodyweight)) return null;
  const target = e1rm(last.w, last.reps);
  for (let r = 1; r <= 40; r++) if (e1rm(w, r) > target + 1e-9) return r;
  return null;
}
export const beatsLast = (last: { w: number; reps: number }, w: number, reps: number, bodyweight = false) => {
  const need = repsToBeat(last, w, bodyweight);
  return need != null && reps >= need;
};

export interface BeatInfo {
  /** Gewicht, für das das Ziel gilt */
  w: number;
  last: { w: number; reps: number; date: string; same: boolean };
  /** Wdh. bei diesem Gewicht, um das letzte Mal zu übertreffen */
  need: number | null;
  /** Gewicht mit dem letzten Mal vergleichbar (sonst keine Aussage „stärker als letztes Mal“) */
  comparable: boolean;
  /** Wdh. bei diesem Gewicht für einen Rekord (1 = schon das Gewicht ist ein Rekord) */
  pr: number | null;
}

/** Ziel VOR dem Satz: was schlägt das letzte Mal, was wäre ein Rekord? */
export function beatInfo(ex: Exercise, k: number, prior: Session[], history: Session[], session: Session, w: number): BeatInfo | null {
  const last = lastSetFor(ex, k, prior);
  if (!last) return null;
  if (ex.equipment !== 'bodyweight' && !(w > 0)) return null;
  const bw = ex.equipment === 'bodyweight';
  // nicht vergleichbares Gewicht: kein Ziel „stärker als letztes Mal“ – ein Gewichtsrekord bleibt aber möglich
  const comparable = Math.abs(last.w - w) < 1e-9 || comparableLoads(w, last.w, bw);
  const need = comparable ? repsToBeat(last, w, bw) : null;
  let pr: number | null = null;
  for (let r = 1; r <= 40; r++)
    if (setPR(history, session, ex, { id: '__probe', w, reps: r, rir: null })) {
      pr = r;
      break;
    }
  return { w, last, need: need != null && need <= 40 ? need : null, pr, comparable };
}

export interface SetFeedback {
  tone: 'great' | 'good' | 'ok' | 'low' | 'light';
  title: string;
  line: string;
  hint?: string;
  /** letztes Mal übertroffen → kleine Feier */
  beat?: boolean;
}

/**
 * Kurzes Feedback direkt nach einem Satz: Wiederholungen vs. Satzziel (gleiches Gewicht wie letztes Mal → 1 Wdh. mehr
 * als damals im selben Satz, sonst Richtwert der Empfehlung minus ~1 je Folgesatz), Zielbereich, Reserve und Vergleich.
 */
export function setFeedback(
  ex: Exercise,
  se: SessionExercise,
  k: number,
  done: { w: number; reps: number; rir: number | null },
  prior: Session[],
  repTarget: number,
): SetFeedback {
  const last = exposures(ex.id, prior)[0];
  const l = last?.sets[k];
  const lr = l ? repsOf(l) : null;
  const sameW = !!l && (l.weight ?? 0) === done.w;
  const capacity = robustCapacity(exposures(ex.id, prior).map((h) => ({ date: h.date, sets: h.sets, targetRir: h.targetRir })), { repMin: se.repMin, repMax: se.repMax }).C || undefined;
  const goal = repGoal({ k, w: done.w, repMin: se.repMin, repMax: se.repMax, targetRir: se.targetRir, today: se.sets, last: l && lr != null ? { w: l.weight ?? 0, r: lr, rir: confirmedRir(l, last.targetRir) } : null, capacity, repTarget });
  const r = done.reps;
  const parts = [`${r} Wdh.`, `Ziel ${goal}`];
  if (sameW && lr != null) parts.push(`letztes Mal ${lr}${r !== lr ? ` (${r > lr ? '+' : ''}${r - lr})` : ''}`);
  else if (l && comparableLoads(done.w, l.weight ?? 0, ex.equipment === 'bodyweight')) {
    // Leistung aus geschafften Wdh. (wie Rekorde und Verlauf) – nur bei vergleichbarem Gewicht (wie die Zusammenfassung)
    const a = e1rm(l.weight ?? 0, lr ?? 0);
    const b = e1rm(done.w, r);
    if (a > 0) parts.push(`Kraft ${b >= a ? '+' : ''}${fmtNum(((b - a) / a) * 100, 1)} %`);
  }
  let tone: SetFeedback['tone'];
  let title: string;
  if (r > se.repMax) (tone = 'light'), (title = 'Zu leicht – über dem Zielbereich');
  else if (r >= goal + 1) (tone = 'great'), (title = 'Stark! Ziel übertroffen');
  else if (r >= goal) (tone = 'good'), (title = 'Ziel erreicht');
  else if (r >= se.repMin) (tone = 'ok'), (title = 'Im Zielbereich');
  else (tone = 'low'), (title = 'Unter dem Zielbereich');
  // Letztes Mal geschlagen (gleicher Satz) → Belohnung, auch wenn der Satz über dem Zielbereich lag
  const ref = lastSetFor(ex, k, prior);
  const beat = !!ref && ref.reps > 0 && beatsLast(ref, done.w, r, ex.equipment === 'bodyweight');
  if (beat) (tone = 'great'), (title = r > se.repMax ? 'Stärker als letztes Mal – Gewicht kann hoch' : 'Stärker als letztes Mal!');
  let hint: string | undefined;
  if (done.rir != null && done.rir >= 3 && tone !== 'low') hint = `Noch ${done.rir} Wdh. im Tank – nächster Satz näher ans Versagen`;
  else if (tone === 'low' && k > 0) hint = 'Ermüdung in späteren Sätzen ist normal';
  else if (r > se.repMax) hint = 'Nächster Satz: Gewicht eine Stufe höher';
  return { tone, title, line: parts.join(' · '), hint, beat };
}
