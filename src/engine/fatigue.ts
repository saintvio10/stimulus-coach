import { MUSCLE, MUSCLE_IDS, type RecoveryColor } from '../lib/muscles';
import type { CheckIn, Exercise, MuscleId, Session } from '../lib/types';
import { DAY, HOUR, clamp, dateKey } from '../lib/utils';
import { confirmedRir } from './style';
import { canMemo, markImmutable, memo, memo2 } from './memo';

/** Ein Trainingsreiz für einen Muskel (aus einem oder mehreren Sätzen) */
export interface StimulusEvent {
  t: number;
  muscle: MuscleId;
  /** fraktionale effektive Sätze */
  sets: number;
  /** Ermüdungsgewicht (Versagen/RIR 0 = höher) */
  fatigue: number;
  direct: boolean;
  /** Volumenlast kg × Wdh. × Beitrag */
  load: number;
  virtual?: boolean;
}

/** Effektivität eines Satzes in Abhängigkeit vom Abstand zum Versagen (praktische Heuristik) */
export function setEffectiveness(rir: number | null): number {
  if (rir == null) return 1;
  if (rir <= 4) return 1;
  if (rir <= 6) return 0.5;
  return 0.25;
}

export function setFatigueWeight(rir: number | null, failure: boolean): number {
  if (failure) return 1.25;
  if (rir === 0) return 1.15;
  return 1;
}

export const DIRECT_THRESHOLD = 0.75;

export function sessionTime(s: Session): number {
  return s.endedAt ?? s.startedAt;
}

export function eventsFromSessions(sessions: Session[], exercises: Exercise[]): StimulusEvent[] {
  // innerhalb eines Berechnungslaufs nur einmal je Trainingsliste (Ergebnis unveränderlich, siehe memo.ts)
  return memo2('events', sessions, exercises, '', () => buildEvents(sessions, exercises));
}

function buildEvents(sessions: Session[], exercises: Exercise[]): StimulusEvent[] {
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const out: StimulusEvent[] = [];
  for (const s of sessions) {
    const t = sessionTime(s);
    for (const se of s.exercises) {
      if (se.skipped) continue;
      const ex = exMap.get(se.exerciseId);
      if (!ex) continue;
      for (const set of se.sets) {
        if (!set.done) continue;
        // nur bestätigte Angaben (nicht angetippte Vorauswahl = unbekannt → neutrale Annahme)
        const cr = confirmedRir(set, se.targetRir);
        const eff = setEffectiveness(cr);
        const fw = setFatigueWeight(cr, cr === 0 && set.failure);
        for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) {
          if (!c) continue;
          out.push({
            t,
            muscle: m,
            sets: c * eff,
            fatigue: c * eff * fw,
            direct: c >= DIRECT_THRESHOLD,
            load: (set.weight ?? 0) * (set.reps ?? 0) * c,
          });
        }
      }
    }
  }
  return out;
}

export interface MuscleState {
  muscle: MuscleId;
  /** geschätzte akute Ermüdung (abklingende Satzsumme) */
  fatigue: number;
  /** inkl. Muskelkater-Aufschlag */
  fatigueEff: number;
  vol7: number;
  vol14: number;
  direct7: number;
  indirect7: number;
  direct14: number;
  indirect14: number;
  load7: number;
  lastDirect: number | null;
  lastAny: number | null;
  lastSets: number;
  recovery: number; // 0–100 (Schätzung)
  color: RecoveryColor;
  readyAt: number; // Zeitpunkt, ab dem voraussichtlich grün
  soreness: number;
}

export const F_GREEN = 1.5;
export const F_RED = 5;

export function sorenessFor(m: MuscleId, at: number, checkIns: Record<string, CheckIn>): number {
  // Muskelkater der letzten 2 Tage, abnehmend gewichtet
  let best = 0;
  for (let d = 0; d <= 1; d++) {
    const key = dateKey(at - d * DAY);
    const s = checkIns[key]?.soreness?.[m] ?? 0;
    best = Math.max(best, s * (d === 0 ? 1 : 0.5));
  }
  return best;
}

/** Beginn (lokale Mitternacht) des 7- bzw. 14-Tage-Fensters, das am Tag von `at` endet */
export function volumeCutoffs(at: number): { from7: number; from14: number } {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  const from7 = new Date(d);
  from7.setDate(d.getDate() - 6);
  const from14 = new Date(d);
  from14.setDate(d.getDate() - 13);
  return { from7: from7.getTime(), from14: from14.getTime() };
}

/**
 * Ereignisse eines Muskels in der ursprünglichen Reihenfolge (gleiche Summanden in gleicher Reihenfolge wie beim Durchlauf
 * aller Ereignisse → bitgleiche Ergebnisse). Im Berechnungslauf einmal je Ereignisliste für alle Muskeln aufgeteilt.
 */
export function muscleEvents(events: StimulusEvent[], m: MuscleId): StimulusEvent[] {
  if (!canMemo(events)) return events.filter((e) => e.muscle === m);
  const idx = memo('byMuscle', events, '', () => {
    const map = new Map<MuscleId, StimulusEvent[]>();
    for (const e of events) {
      let l = map.get(e.muscle);
      if (!l) map.set(e.muscle, (l = []));
      l.push(e);
    }
    for (const l of map.values()) markImmutable(l);
    return map;
  });
  return idx.get(m) ?? [];
}

/**
 * Ereignisliste = Historie (unveränderlich, zwischengespeichert ausgewertet) + angehängte geplante Reize (Wochenplanung).
 * Der Planer hängt pro geplantem Tag Reize an; statt jedes Mal die ganze Historie neu auszuwerten, wird der Historienteil
 * je Muskel und Zeitpunkt einmal berechnet und die angehängten Reize in derselben Reihenfolge weiter aufaddiert – dieselben
 * Rechenschritte in derselben Reihenfolge wie beim Durchlauf über die ganze Liste, daher bitgleiche Ergebnisse.
 */
const extended = new WeakMap<StimulusEvent[], { base: StimulusEvent[]; extra: StimulusEvent[] }>();
export function extendEvents(base: StimulusEvent[], extra: StimulusEvent[]): StimulusEvent[] {
  const inner = extended.get(base);
  const root = inner ? inner.base : base;
  const all = inner ? [...inner.extra, ...extra] : [...extra];
  const arr = base.concat(extra);
  extended.set(arr, { base: root, extra: all });
  return arr;
}
const partsOf = (events: StimulusEvent[]) => extended.get(events) ?? { base: events, extra: [] as StimulusEvent[] };

/** Ereignisse mit lo < t ≤ hi in der ursprünglichen Reihenfolge (Historie über einen Zeitindex, angehängte direkt) */
export function eventsInRange(events: StimulusEvent[], lo: number, hi: number): StimulusEvent[] {
  const { base, extra } = partsOf(events);
  const inRange = (e: StimulusEvent) => e.t > lo && e.t <= hi;
  let head: StimulusEvent[];
  if (!canMemo(base)) head = base.filter(inRange);
  else {
    const idx = memo('byTime', base, '', () => {
      const pos = base.map((_, i) => i).sort((a, b) => base[a].t - base[b].t || a - b);
      return { pos, ts: pos.map((i) => base[i].t) };
    });
    // erste Position mit t > lo, letzte mit t ≤ hi (binäre Suche), dann zurück in die ursprüngliche Reihenfolge
    let a = 0;
    let b = idx.ts.length;
    while (a < b) {
      const c = (a + b) >> 1;
      if (idx.ts[c] > lo) b = c;
      else a = c + 1;
    }
    const sel: number[] = [];
    for (let k = a; k < idx.ts.length && idx.ts[k] <= hi; k++) sel.push(idx.pos[k]);
    sel.sort((x, y) => x - y);
    head = sel.map((i) => base[i]);
  }
  const tail = extra.filter(inRange);
  return tail.length ? head.concat(tail) : head;
}

function decayed(events: StimulusEvent[], m: MuscleId, at: number): number {
  const tau = MUSCLE[m].tau * HOUR;
  let f = 0;
  for (const e of events) {
    if (e.muscle !== m || e.t > at) continue;
    f += e.fatigue * Math.exp(-(at - e.t) / tau);
  }
  return f;
}

export function computeMuscleState(
  m: MuscleId,
  allEv: StimulusEvent[],
  at: number,
  checkIns: Record<string, CheckIn> = {},
): MuscleState {
  // im Berechnungslauf: gleicher Muskel, gleiche Ereignisse, gleicher Zeitpunkt → gleiches Ergebnis (Kopie zurückgeben)
  if (canMemo(allEv) && canMemo(checkIns)) return { ...memo2('muscleState', allEv, checkIns, `${m}|${at}`, () => stateFromParts(m, allEv, at, checkIns)) };
  return stateFromParts(m, allEv, at, checkIns);
}

interface Acc {
  vol7: number;
  vol14: number;
  direct7: number;
  indirect7: number;
  direct14: number;
  indirect14: number;
  load7: number;
  lastDirect: number | null;
  lastAny: number | null;
  /** abklingende Ermüdung (Summe in Ereignisreihenfolge) */
  f: number;
}
/** dieselben Schritte wie zuvor je Ereignis (Volumen-Fenster, letzte Belastung, abklingende Ermüdung) */
function accumulate(acc: Acc, list: StimulusEvent[], m: MuscleId, at: number, from7: number, from14: number, tau: number) {
  for (const e of list) {
    if (e.muscle !== m || e.t > at) continue;
    if (e.t >= from7) {
      acc.vol7 += e.sets;
      acc.load7 += e.load;
      if (e.direct) acc.direct7 += e.sets;
      else acc.indirect7 += e.sets;
    }
    if (e.t >= from14) {
      acc.vol14 += e.sets;
      if (e.direct) acc.direct14 += e.sets;
      else acc.indirect14 += e.sets;
    }
    if (e.direct && (acc.lastDirect == null || e.t > acc.lastDirect)) acc.lastDirect = e.t;
    if (acc.lastAny == null || e.t > acc.lastAny) acc.lastAny = e.t;
    acc.f += e.fatigue * Math.exp(-(at - e.t) / tau);
  }
}
function stateFromParts(m: MuscleId, allEv: StimulusEvent[], at: number, checkIns: Record<string, CheckIn>): MuscleState {
  const { base, extra } = partsOf(allEv);
  const { from7, from14 } = volumeCutoffs(at);
  const tau = MUSCLE[m].tau * HOUR;
  const baseList = muscleEvents(base, m);
  const fresh = (): Acc => ({ vol7: 0, vol14: 0, direct7: 0, indirect7: 0, direct14: 0, indirect14: 0, load7: 0, lastDirect: null, lastAny: null, f: 0 });
  // Historienteil je Muskel und Zeitpunkt nur einmal (unveränderliche Historie bzw. innerhalb eines Berechnungslaufs)
  const head = canMemo(base)
    ? memo('stateHead', base, `${m}|${at}`, () => {
        const a = fresh();
        accumulate(a, baseList, m, at, from7, from14, tau);
        return a;
      })
    : (() => {
        const a = fresh();
        accumulate(a, baseList, m, at, from7, from14, tau);
        return a;
      })();
  const acc: Acc = { ...head };
  if (extra.length) accumulate(acc, extra, m, at, from7, from14, tau);
  // Sätze der letzten Belastung: Summe in Ereignisreihenfolge (Historie, dann angehängte Reize)
  let lastSets = 0;
  if (acc.lastAny != null) {
    const t = acc.lastAny;
    const groups = canMemo(base)
      ? memo('setsAtTime', baseList, '', () => {
          const g = new Map<number, number[]>();
          baseList.forEach((e, i) => {
            const l = g.get(e.t);
            if (l) l.push(i);
            else g.set(e.t, [i]);
          });
          return g;
        })
      : null;
    if (groups) for (const i of groups.get(t) ?? []) lastSets += baseList[i].sets;
    else for (const e of baseList) if (e.t === t) lastSets += e.sets;
    for (const e of extra) if (e.muscle === m && e.t === t) lastSets += e.sets;
  }
  return finishState(m, acc, lastSets, at, checkIns);
}

/** Abschluss: Muskelkater, Erholung, Farbe und Zeitpunkt „wieder erholt“ – unverändert */
function finishState(m: MuscleId, acc: Acc, lastSets: number, at: number, checkIns: Record<string, CheckIn>): MuscleState {
  const { vol7, vol14, direct7, indirect7, direct14, indirect14, load7, lastDirect, lastAny } = acc;
  const fatigue = acc.f;
  const soreness = sorenessFor(m, at, checkIns);
  const fatigueEff = fatigue + soreness * 1.2;
  const recovery = Math.round(100 * clamp((F_RED + 0.5 - fatigueEff) / (F_RED + 0.5 - 1.0), 0, 1));

  // Eine Regel für Farbe UND geschätzten Zeitpunkt (vorher konnte ein Muskel gelb sein, aber „jetzt erholt“ heißen):
  // „noch nicht erholt“ = Ermüdung ≥ Grün-Schwelle ODER in den ersten 24 h nach einer nennenswerten Belastung (≥ 0,8).
  // „Erholt“ heißt hier „wieder normal trainierbar“, nicht „jede Anpassung abgeschlossen“ – Zeitpunkte sind Schätzungen.
  const hoursSince = lastAny == null ? Infinity : (at - lastAny) / HOUR;
  const notReady = (f: number, h: number) => f >= F_GREEN || (h < 24 && f >= 0.8);
  let color: RecoveryColor;
  if (lastAny == null || hoursSince > 10 * 24) color = 'gray';
  else if (fatigueEff >= F_RED) color = 'red';
  else if (fatigueEff >= 3) color = 'orange';
  else if (notReady(fatigueEff, hoursSince)) color = 'yellow';
  else color = 'green';

  // Projektion: ab wann gilt der Muskel nach derselben Regel als erholt?
  let readyAt = at;
  if (notReady(fatigueEff, hoursSince)) {
    const tau = MUSCLE[m].tau;
    for (let h = 1; h <= 24 * 8; h++) {
      const f = fatigue * Math.exp(-h / tau) + soreness * 1.2 * Math.exp(-h / 24);
      readyAt = at + h * HOUR;
      if (!notReady(f, hoursSince + h)) break;
    }
  }

  return {
    muscle: m,
    fatigue,
    fatigueEff,
    vol7,
    vol14,
    direct7,
    indirect7,
    direct14,
    indirect14,
    load7,
    lastDirect,
    lastAny,
    lastSets,
    recovery,
    color,
    readyAt,
    soreness,
  };
}

export function computeAllStates(
  events: StimulusEvent[],
  at: number,
  checkIns: Record<string, CheckIn> = {},
): Record<MuscleId, MuscleState> {
  return Object.fromEntries(MUSCLE_IDS.map((m) => [m, computeMuscleState(m, events, at, checkIns)])) as Record<
    MuscleId,
    MuscleState
  >;
}

/** Wöchentliche Satzzahlen (fraktional) der letzten n Wochen für einen Muskel */
export function weeklySeries(events: StimulusEvent[], m: MuscleId, weeks: number, now = Date.now()) {
  // Blöcke à 7 Kalendertage, rückwärts ab heute – der letzte Balken ist genau das 7-Tage-Volumen der App
  const out: { label: string; direct: number; indirect: number }[] = [];
  const { from7 } = volumeCutoffs(now);
  for (let w = weeks - 1; w >= 0; w--) {
    const startD = new Date(from7);
    startD.setDate(startD.getDate() - 7 * w);
    const endD = new Date(startD);
    endD.setDate(endD.getDate() + 7);
    const start = startD.getTime();
    const end = Math.min(endD.getTime(), now + 1);
    let direct = 0,
      indirect = 0;
    for (const e of events) {
      if (e.muscle !== m || e.t < start || e.t >= end) continue;
      if (e.direct) direct += e.sets;
      else indirect += e.sets;
    }
    out.push({ label: `${startD.getDate()}.${startD.getMonth() + 1}.`, direct: +direct.toFixed(1), indirect: +indirect.toFixed(1) });
  }
  return out;
}

/**
 * Verständliche Erholungs-Kategorie statt Scheingenauigkeit in Prozent.
 * Das Modell (exponentieller Abbau je Muskel + gemeldeter Muskelkater) ist eine Annahme der App –
 * Studien validieren keine konkrete Prozentberechnung. Daher: Kategorie + Begründung + Hinweis auf Unsicherheit.
 */
export type RecoveryLevel = 'idle' | 'recovered' | 'partial' | 'loaded' | 'fresh';

const dayStart = (t: number) => {
  const x = new Date(t);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
};

/**
 * „Morgen ~18 Uhr“ – Zeitpunkt der geschätzten Erholung, auf die volle Stunde gerundet (das „~“ zeigt: Schätzung, keine Messung).
 * `at` = Bewertungszeitpunkt (z. B. geplanter Termin), `view` = Moment des Ansehens: „Heute/Morgen/Übermorgen“ zählen ab `view`.
 */
export function recoveryWhen(readyAt: number, at = Date.now(), view = at): string {
  if (readyAt - at <= 0.5 * HOUR) return 'jetzt';
  const d = new Date(Math.round(readyAt / HOUR) * HOUR);
  const dayDiff = Math.round((dayStart(d.getTime()) - dayStart(view)) / (24 * HOUR));
  const day = dayDiff === 0 ? 'Heute' : dayDiff === 1 ? 'Morgen' : dayDiff === 2 ? 'Übermorgen' : ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][d.getDay()];
  return `${day} ~${d.getHours()} Uhr`;
}

/** verbleibende Stunden bis zur geschätzten Erholung (aufgerundet, aus derselben Schätzung wie der Zeitpunkt) */
export function recoveryHours(readyAt: number, at = Date.now()): number {
  return Math.max(0, Math.ceil((readyAt - at) / HOUR));
}

/**
 * Erholung eines Muskels zum Zeitpunkt `at`. `view` = Moment des Ansehens (Standard: `at`).
 * Liegt `at` an einem späteren Tag als `view` (künftiger Plantag), beziehen sich Tageswörter auf `view`,
 * Abstände werden „vor dem Termin“ angegeben und „Noch X Std.“ entfällt – sonst läse man sie als „ab jetzt“.
 */
export function recoveryInfo(st: MuscleState, at = Date.now(), view = at): { label: string; short: string; advice: string; basis: string; level: RecoveryLevel; readyAt: number } {
  const future = dayStart(at) > dayStart(view);
  const h = st.lastAny == null ? null : (at - st.lastAny) / HOUR;
  const ago = h == null ? null : h < 48 ? `${Math.max(1, Math.round(h))} h` : `${Math.round(h / 24)} Tagen`;
  const when = ago == null ? null : future ? `${ago.replace('Tagen', 'Tage')} vor dem Termin` : `vor ${ago}`;
  const parts: string[] = [];
  if (when) parts.push(`letzte Belastung ${when}`);
  if (st.lastSets > 0) parts.push(`${Math.round(st.lastSets * 10) / 10} Sätze`);
  if (st.soreness > 0) parts.push(`Muskelkater gemeldet (${st.soreness}/3)`);
  const basis = parts.length ? parts.join(' · ') : 'keine Belastung in den letzten Wochen';
  const readyAt = st.readyAt;
  const pending = readyAt - at > 0.5 * HOUR;
  const w = recoveryWhen(readyAt, at, view);
  const rest = `Noch ${recoveryHours(readyAt, at)} Std.`;
  // Angabe als geschätzter Zeitpunkt + Reststunden („Morgen ~18 Uhr erholt · noch 32 Std.“)
  if (st.color === 'gray') return { label: 'Erholt', short: 'erholt', advice: 'Länger nicht belastet – normal trainierbar.', basis, level: 'idle', readyAt };
  if (!pending) return { label: 'Erholt', short: 'erholt', advice: 'Normal trainierbar.', basis, level: 'recovered', readyAt };
  const label = `${w} erholt`;
  const short = future ? label : `${w} erholt · ${rest}`;
  if (st.fatigueEff >= F_RED) return { label, short, advice: 'Frisch belastet – heute eher pausieren oder nur wenig Volumen.', basis, level: 'fresh', readyAt };
  if (st.fatigueEff >= 3) return { label, short, advice: 'Noch belastet – heute weniger Sätze.', basis, level: 'loaded', readyAt };
  return { label, short, advice: 'Weitgehend erholt – normal trainierbar, auf Tagesform achten.', basis, level: 'partial', readyAt };
}

export const RECOVERY_MODEL_NOTE =
  'Zeitpunkt = Schätzung der App (auf die volle Stunde gerundet, Reststunden aus derselben Schätzung): Ermüdung klingt pro Muskel exponentiell ab, gemeldeter Muskelkater und Bereitschaft verschieben sie. Die genauen Werte sind nicht durch Studien validiert – dein Gefühl und die ersten Sätze haben Vorrang.';
