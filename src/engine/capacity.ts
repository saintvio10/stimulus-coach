import type { Exercise, SetLog, Settings } from '../lib/types';
import { e1rm, nextWeight, prevWeight, weightSteps } from '../lib/utils';
import { confirmedRir } from './style';

/**
 * Leistungsmodell für Gewichts- und Wiederholungsempfehlungen.
 *
 * Belegt (Studien):
 * • Muskelaufbau ist über einen breiten Lastbereich ähnlich, solange Sätze nah ans Muskelversagen gehen
 *   (Schoenfeld 2017, Lopez 2021). Es gibt also keinen „magischen“ Wiederholungsbereich – der Bereich einer Übung ist ein
 *   praktischer Korridor (Technik, Gewichtsstufen, Ermüdung), kein biologisches Optimum.
 * • Mehr Wiederholungen bei gleichem Gewicht sind ein ebenso brauchbarer Progressionsweg wie mehr Gewicht (Plotkin 2022).
 * • Wie viele Wdh. bei einem bestimmten Anteil des Maximums möglich sind, schwankt deutlich zwischen Übungen und Personen
 *   (Nuzzo 2024) – deshalb rechnet das Modell nur in der Nähe der eigenen, tatsächlich geschafften Leistung, nicht mit
 *   fremden Tabellen.
 * • Tagesform schwankt: Maximalkraft-Tests haben typischerweise ~4 % Variationskoeffizient (Grgic 2020).
 * • RIR-Schätzungen liegen im Mittel etwa 1 Wdh. daneben (meist Unterschätzung der Reserve), näher am Versagen genauer
 *   (Halperin 2022).
 *
 * Modellannahmen der App (praxisorientiert, nicht als exakte Schwellen belegt):
 * • Leistung eines Satzes = Gewicht × (1 + (Wdh. + RIR)/30) (Epley). Nur für den Vergleich nahe beieinander liegender
 *   Gewichte gedacht; bei sehr hohen Wdh. wird die Schätzung ungenauer.
 * • Unbestätigter (vorausgefüllter) RIR → es wird angenommen, dass der Ziel-RIR eingehalten wurde.
 * • Wiederholungsabfall von Satz zu Satz ≈ 8 % der Wdh. des 1. Satzes (mind. 1) bei üblicher Pause und 0–2 RIR.
 */

/** angenommene Reserve eines Satzes: bestätigt → Wert, sonst Ziel-RIR (wie vorgegeben) */
export function assumedRir(s: SetLog, targetRir: number): number {
  return confirmedRir(s, targetRir) ?? targetRir;
}

const repsOf = (s: SetLog) => (s.repsL != null && s.repsR != null ? Math.min(s.repsL, s.repsR) : s.reps ?? 0);

/** Leistungsfähigkeit (e1RM) eines Satzes inkl. Reserve */
export function setCapacity(s: SetLog, targetRir: number): number {
  const w = s.weight ?? 0;
  const r = repsOf(s);
  if (w <= 0 || r <= 0) return 0;
  return e1rm(w, r, assumedRir(s, targetRir));
}

/**
 * Beste Satzleistung einer Einheit – meist der 1. Satz (frisch). Sätze weit außerhalb des Zielbereichs (z. B. 5 Wdh. bei
 * Ziel 12–20) werden nur genutzt, wenn es keine passenderen gibt: Die Umrechnung über weit entfernte Wdh.-Zahlen ist
 * unzuverlässig (Nuzzo 2024: Wdh. je %1RM hängen stark von Übung und Person ab).
 */
export function exposureCapacity(sets: SetLog[], targetRir: number, range?: { repMin: number; repMax: number }): number {
  const near = range ? sets.filter((s) => repsOf(s) >= range.repMin - 3 && repsOf(s) <= range.repMax + 8) : sets;
  return (near.length ? near : sets).reduce((m, s) => Math.max(m, setCapacity(s, targetRir)), 0);
}

/** erwartete Wdh. bei Gewicht w mit Reserve rir, aus einer Leistungsfähigkeit C */
export function predictReps(C: number, w: number, rir: number): number {
  if (w <= 0 || C <= 0) return 0;
  return 30 * (C / w - 1) - Math.min(rir, 4);
}

/** nötige Leistungsfähigkeit, um mit Gewicht w noch reps Wdh. bei rir Reserve zu schaffen */
export function capacityFor(w: number, reps: number, rir: number): number {
  return w * (1 + (reps + Math.min(rir, 4)) / 30);
}

/** erwarteter Wiederholungsabfall pro Folgesatz (Modellannahme, s. o.) */
export function setDrop(firstReps: number): number {
  return Math.max(1, firstReps * 0.08);
}

/** erwartete Wdh. im Satz k (0 = erster), ausgehend vom 1. Satz */
export function expectedSetReps(firstReps: number, k: number): number {
  return Math.max(1, firstReps - setDrop(firstReps) * k);
}

export interface CapacityExposure {
  date: string;
  sets: SetLog[];
  targetRir: number;
}

/**
 * Robuste aktuelle Leistungsfähigkeit:
 * max(letzte Einheit, 97 % der besten der beiden vorherigen innerhalb von 6 Wochen).
 * So zieht ein einzelner schwächerer Tag (normale Schwankung ~4 %) die Empfehlung nicht nach unten,
 * eine echte, wiederholte Verschlechterung aber schon (dann sind auch die Vorgänger niedriger oder älter als 6 Wochen).
 */
export function robustCapacity(hist: CapacityExposure[], range?: { repMin: number; repMax: number }): { C: number; last: number; carried: boolean } {
  if (!hist.length) return { C: 0, last: 0, carried: false };
  const last = exposureCapacity(hist[0].sets, hist[0].targetRir, range);
  const t0 = Date.parse(hist[0].date);
  const prev = hist
    .slice(1, 3)
    .filter((h) => t0 - Date.parse(h.date) <= 42 * 86_400_000)
    .map((h) => exposureCapacity(h.sets, h.targetRir, range));
  const carry = prev.length ? 0.97 * Math.max(...prev) : 0;
  return { C: Math.max(last, carry), last, carried: carry > last };
}

/** Gewichtsstufen in der Nähe (aufsteigend) – aus Liste oder Schrittweite */
export function ladder(w: number, ex: Exercise, s: Settings, span = 6): number[] {
  const { list } = weightSteps(ex, s);
  if (list?.length) return list;
  const out = new Set<number>([w]);
  let up = w;
  let dn = w;
  for (let i = 0; i < span; i++) {
    up = nextWeight(up, ex, s);
    out.add(up);
    const d = prevWeight(dn, ex, s);
    if (d < dn) out.add((dn = d));
  }
  return [...out].filter((x) => x > 0).sort((a, b) => a - b);
}

/** schwerstes Gewicht der Liste, mit dem der 1. Satz voraussichtlich mindestens minReps bei rir Reserve schafft */
export function heaviestFor(C: number, weights: number[], minReps: number, rir: number): number | null {
  const ok = weights.filter((w) => predictReps(C, w, rir) >= minReps - 1e-9);
  return ok.length ? Math.max(...ok) : null;
}
