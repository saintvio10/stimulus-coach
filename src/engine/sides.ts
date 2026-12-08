import type { Session, SetLog } from '../lib/types';

/**
 * Links-rechts-Auswertung einseitiger Übungen.
 * Gewertet werden nur Sätze, deren Seiten wirklich getrennt gemessen wurden:
 *   • neu: sides === 'split' (Eingabe mit gelöstem 🔗)
 *   • ältere Sätze ohne Kennzeichnung nur, wenn links ≠ rechts (dann war es sicher getrennt)
 * Gemeinsam eingetragene Sätze (🔗, gleiche Werte) werden nie als gemessene Seiten dargestellt.
 * Die Auswertung ändert keine Daten – Satzanzahl, Volumen und Progression (schwächere Seite) bleiben wie sie sind.
 */
export function sideMeasured(x: SetLog): boolean {
  if (!x.done || x.repsL == null || x.repsR == null) return false;
  if (x.sides === 'split') return true;
  if (x.sides === 'linked') return false;
  return x.repsL !== x.repsR;
}

export interface SidePoint {
  date: string;
  /** Gewicht der gemessenen Sätze (gleich für beide Seiten – Hantel/Seil je Hand) */
  weights: number[];
  L: number[];
  R: number[];
  sumL: number;
  sumR: number;
  /** (rechts − links) / stärkere Seite in %: positiv = rechts mehr Wdh. */
  diffPct: number;
}

export type SideVerdict = 'none' | 'prelim' | 'balanced' | 'tendency' | 'imbalance';

export interface SideAnalysis {
  points: SidePoint[];
  verdict: SideVerdict;
  weaker?: 'L' | 'R';
  /** mittlere Differenz der gewerteten Einheiten (%; positiv = rechts stärker) */
  avgPct: number;
  /** Einheiten, in denen dieselbe Seite deutlich schwächer war */
  consistent: number;
  /** gewertete Einheiten (höchstens die letzten 6) */
  n: number;
  /** gemeinsam eingetragene Sätze (nicht gewertet) */
  linkedSets: number;
  text: string;
}

const SIDE = { L: 'Links', R: 'Rechts' } as const;
/** ab dieser Differenz zählt eine Einheit als „Seite schwächer“ */
const SESSION_DIFF = 5;
const WINDOW = 6;

export function sideBalance(exerciseId: string, sessions: Session[]): SideAnalysis {
  const points: SidePoint[] = [];
  let linkedSets = 0;
  const done = sessions.filter((s) => s.status === 'done').sort((a, b) => a.startedAt - b.startedAt);
  for (const s of done) {
    const sets: SetLog[] = [];
    for (const se of s.exercises) {
      // nur vergleichbare Einheiten: nicht übersprungen, nicht als „anderes Gerät/Eingabefehler“ ausgeschlossen
      if (se.exerciseId !== exerciseId || se.skipped || se.excluded) continue;
      for (const x of se.sets) {
        if (!x.done || x.repsL == null || x.repsR == null) continue;
        if (sideMeasured(x)) sets.push(x);
        else linkedSets++;
      }
    }
    if (!sets.length) continue;
    const L = sets.map((x) => x.repsL!);
    const R = sets.map((x) => x.repsR!);
    const sumL = L.reduce((a, b) => a + b, 0);
    const sumR = R.reduce((a, b) => a + b, 0);
    const max = Math.max(sumL, sumR, 1);
    points.push({ date: s.date, weights: sets.map((x) => x.weight ?? 0), L, R, sumL, sumR, diffPct: Math.round(((sumR - sumL) / max) * 1000) / 10 });
  }
  const recent = points.slice(-WINDOW);
  const n = recent.length;
  if (!n)
    return {
      points,
      verdict: 'none',
      avgPct: 0,
      consistent: 0,
      n: 0,
      linkedSets,
      text: linkedSets
        ? 'Bisher nur gemeinsam eingetragen (🔗). Löse beim Eintragen 🔗, um die Seiten einzeln zu messen – dann zeigt die App hier den Vergleich.'
        : 'Noch keine getrennt gemessenen Sätze.',
    };
  const avgPct = Math.round((recent.reduce((a, p) => a + p.diffPct, 0) / n) * 10) / 10;
  const weaker: 'L' | 'R' = avgPct > 0 ? 'L' : 'R';
  const consistent = recent.filter((p) => (weaker === 'L' ? p.diffPct >= SESSION_DIFF : p.diffPct <= -SESSION_DIFF)).length;
  const abs = Math.abs(avgPct);
  const who = SIDE[weaker];
  if (n < 3)
    return {
      points,
      verdict: 'prelim',
      weaker: abs >= SESSION_DIFF ? weaker : undefined,
      avgPct,
      consistent,
      n,
      linkedSets,
      text: `Erst ${n} ${n === 1 ? 'Einheit' : 'Einheiten'} getrennt gemessen${abs >= SESSION_DIFF ? ` (${who} bisher ${Math.round(abs)} % weniger Wdh.)` : ''} – für eine Bewertung braucht es mindestens 3. Einzelne schwächere Sätze sind normal.`,
    };
  // dauerhaft erst, wenn dieselbe Seite in ≥ 3 von 4 Einheiten klar schwächer ist und der Schnitt ≥ 8 % beträgt
  if (consistent >= Math.ceil(n * 0.75) && abs >= 8)
    return {
      points,
      verdict: 'imbalance',
      weaker,
      avgPct,
      consistent,
      n,
      linkedSets,
      text: `${who} in ${consistent} von ${n} Einheiten schwächer, im Schnitt ${Math.round(abs)} % weniger Wdh. Tipp: mit der schwächeren Seite beginnen und die stärkere nicht mehr Wdh. machen lassen als die schwächere – die Progression richtet sich ohnehin nach der schwächeren Seite.`,
    };
  if (consistent >= Math.ceil(n / 2) && abs >= SESSION_DIFF)
    return {
      points,
      verdict: 'tendency',
      weaker,
      avgPct,
      consistent,
      n,
      linkedSets,
      text: `Leichte Tendenz: ${who} in ${consistent} von ${n} Einheiten etwas schwächer (Ø ${Math.round(abs)} %). Noch kein klares Ungleichgewicht – weiter beobachten.`,
    };
  return { points, verdict: 'balanced', avgPct, consistent, n, linkedSets, text: `Ausgeglichen: in den letzten ${n} Einheiten im Schnitt ${Math.round(abs)} % Unterschied – normale Schwankung.` };
}
