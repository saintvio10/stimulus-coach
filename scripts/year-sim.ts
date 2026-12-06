// 12-Monats-Simulation mit vielen Nutzerprofilen und mehreren Zufalls-Seeds.
// Aufruf: npx tsx scripts/year-sim.ts [--seeds 5] [--out datei.json] [--profile name]
//
// Der „Körper“ ist ein eigenes, von der App unabhängiges Modell (Modellannahmen, keine Studienwerte):
//  • wahre Maximalkraft je Übung, Ermüdung zwischen Sätzen abhängig von Pause und Versagen
//  • Muskelwachstum je Einheit aus effektiven Sätzen (Nähe zum Versagen), abnehmender Ertrag pro Einheit
//    (nahezu linear bis ~6, deutlich flacher ab ~11 fraktionalen Sätzen – angelehnt an Remmert 2025, Preprint),
//    weniger Wachstum bei hoher Restermüdung und bei chronischer Überlastung (individuelle Belastungsgrenze)
//  • Körpergewicht aus Energiebilanz + Wasser-Rauschen der Waage
// Die App sieht – wie im echten Leben – nur die protokollierten Sätze, Check-ins und Gewichte.
import { migrate } from '../src/lib/store';
import { buildPlan, ORDER_TUNING, type PlannedSession } from '../src/engine/planner';
import { liveAdjust } from '../src/engine/liveAdjust';
import { restAfterSet } from '../src/engine/rest';
import { setPR } from '../src/engine/prs';
import { calibrateTime, computeVolumeAdjust } from '../src/engine/adapt';
import { calorieAdvice } from '../src/engine/stats';
import { CAP_TUNING, MUSCLES } from '../src/lib/muscles';
import type { AppData, Exercise, MuscleId, PriorityGroup, Session, SetLog } from '../src/lib/types';
import { addDays, snapWeight, uid, weekdayOf } from '../src/lib/utils';
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
// A/B: Stabilitätszuschlag der Übungsreihenfolge abschalten
if (env.SIM_NOSTAB === '1') ORDER_TUNING.stability = 0;
// A/B: Obergrenze pro Muskel und Einheit lockern (z. B. 1.5)
if (env.SIM_CAPMULT) CAP_TUNING.mult = Number(env.SIM_CAPMULT);
// Körpermodell: 'session' (Standard: Zuwachs pro Einheit sättigt ab ~6 Sätzen) oder 'weekly' (nur Wochenvolumen zählt,
// mit abnehmendem Nutzen; Verteilung auf Einheiten egal – wie Boutagy & McKean 2026 nahelegen)
const BODY = env.SIM_BODY === 'weekly' ? 'weekly' : 'session';

type Style = 'honest' | 'failure' | 'prefill' | 'mixed';
interface Profile {
  name: string;
  exp: 'beginner' | 'intermediate' | 'advanced';
  /** Wochentage mit Zeit (0 = So) */
  days: number[];
  /** Wahrscheinlichkeit, dass ein Tag mit Zeit wirklich klappt */
  reliability: number;
  sessionsPerWeek: number;
  maxPerWeek: number;
  maxCons: number;
  minutes: number;
  style: Style;
  priorities?: PriorityGroup[];
  /** gleiche Priorität für alle (nur ab neuer Version möglich) */
  equalPrio?: boolean;
  /** Prioritäten ab Monat 6 ändern */
  prioChange?: PriorityGroup[];
  uncertain?: boolean;
  /** individuelle Belastungsgrenze: wöchentliche direkte Sätze je Muskel, ab denen Überlastung beginnt */
  mrv: number;
  /** Wiegen pro Woche */
  weighIns: number;
  kcalStart: number;
  /** wahrer Erhaltungsbedarf in kcal je kg */
  tdeePerKg: number;
}

const PROFILES: Profile[] = [
  { name: 'Einsteiger 3×', exp: 'beginner', days: [1, 3, 5], reliability: 0.9, sessionsPerWeek: 3, maxPerWeek: 3, maxCons: 2, minutes: 60, style: 'honest', equalPrio: true, mrv: 16, weighIns: 4, kcalStart: 2600, tdeePerKg: 33 },
  { name: 'Fortgeschr. 2× Arme', exp: 'intermediate', days: [3, 6], reliability: 0.9, sessionsPerWeek: 2, maxPerWeek: 3, maxCons: 3, minutes: 90, style: 'honest', priorities: ['biceps', 'triceps', 'sideDelts', 'chest', 'back', 'rearDelts', 'legs', 'absCalves'], mrv: 20, weighIns: 5, kcalStart: 2800, tdeePerKg: 34 },
  { name: 'Erfahren 4× (max 2 am Stück)', exp: 'advanced', days: [1, 2, 3, 4, 5, 6], reliability: 0.85, sessionsPerWeek: 4, maxPerWeek: 4, maxCons: 2, minutes: 75, style: 'honest', equalPrio: true, mrv: 22, weighIns: 7, kcalStart: 3000, tdeePerKg: 35 },
  { name: '1× pro Woche, 45 min', exp: 'intermediate', days: [6], reliability: 0.9, sessionsPerWeek: 1, maxPerWeek: 2, maxCons: 3, minutes: 45, style: 'honest', equalPrio: true, mrv: 18, weighIns: 2, kcalStart: 2500, tdeePerKg: 32 },
  { name: 'Unregelmäßig (unsicher)', exp: 'intermediate', days: [0, 1, 2, 3, 4, 5, 6], reliability: 0.35, sessionsPerWeek: 3, maxPerWeek: 3, maxCons: 2, minutes: 60, style: 'honest', uncertain: true, equalPrio: true, mrv: 18, weighIns: 3, kcalStart: 2700, tdeePerKg: 33 },
  { name: 'Versagens-Trainierer', exp: 'advanced', days: [1, 3, 5, 6], reliability: 0.9, sessionsPerWeek: 3, maxPerWeek: 4, maxCons: 3, minutes: 75, style: 'failure', equalPrio: true, mrv: 18, weighIns: 5, kcalStart: 3000, tdeePerKg: 34 },
  { name: 'RIR nie angepasst', exp: 'intermediate', days: [2, 4, 6], reliability: 0.9, sessionsPerWeek: 3, maxPerWeek: 3, maxCons: 3, minutes: 60, style: 'prefill', equalPrio: true, mrv: 18, weighIns: 3, kcalStart: 2700, tdeePerKg: 33 },
  { name: 'Wenig Zeit 30 min 3×', exp: 'intermediate', days: [1, 3, 5], reliability: 0.85, sessionsPerWeek: 3, maxPerWeek: 3, maxCons: 2, minutes: 30, style: 'mixed', equalPrio: true, mrv: 18, weighIns: 4, kcalStart: 2600, tdeePerKg: 33 },
  { name: 'Prioritätswechsel (Beine ab M6)', exp: 'intermediate', days: [1, 3, 5], reliability: 0.9, sessionsPerWeek: 3, maxPerWeek: 3, maxCons: 3, minutes: 60, style: 'honest', priorities: ['chest', 'back', 'sideDelts', 'biceps', 'triceps', 'rearDelts', 'legs', 'absCalves'], prioChange: ['legs', 'absCalves', 'back', 'chest', 'sideDelts', 'biceps', 'triceps', 'rearDelts'], mrv: 18, weighIns: 4, kcalStart: 2700, tdeePerKg: 33 },
  { name: 'Geringe Belastbarkeit', exp: 'intermediate', days: [1, 2, 4, 5], reliability: 0.9, sessionsPerWeek: 4, maxPerWeek: 4, maxCons: 2, minutes: 75, style: 'honest', equalPrio: true, mrv: 11, weighIns: 4, kcalStart: 2700, tdeePerKg: 33 },
];

const args = (globalThis as unknown as { process: { argv: string[] } }).process.argv.slice(2);
const argOf = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const SEEDS = Number(argOf('--seeds') ?? 5);
const ONLY = argOf('--profile');
const OUT = argOf('--out');
const START = '2027-01-04'; // Montag
const DAYS = 364;
const at = (day: string, h: number, m = 0) => Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+01:00`);

// Simulierte Uhr: alle Date.now()/new Date() der App laufen mit der Simulationszeit
let NOW = Date.parse('2027-01-04T08:00:00+01:00');
const RealDate = Date;
class SimDate extends RealDate {
  constructor(...a: unknown[]) {
    if (a.length) super(...(a as [number]));
    else super(NOW);
  }
  static now() {
    return NOW;
  }
}
(globalThis as unknown as { Date: DateConstructor }).Date = SimDate as unknown as DateConstructor;

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const gauss = () => {
  let s = 0;
  for (let i = 0; i < 6; i++) s += rnd();
  return (s - 3) / Math.sqrt(0.5);
};

const EXP_RATE = { beginner: 0.16, intermediate: 0.09, advanced: 0.05 }; // % Muskelzuwachs je „Stimulus-Einheit“
const STR_RATE = { beginner: 0.009, intermediate: 0.005, advanced: 0.003 };

/** Wachstumswirkung eines Satzes nach wahrem RIR (Modell: bis RIR 2 nahezu gleich, danach abnehmend – vgl. Robinson 2024) */
const prox = (rir: number) => (rir <= 1 ? 1 : rir <= 2 ? 0.95 : rir <= 3 ? 0.85 : rir <= 4 ? 0.72 : 0.5);
/** abnehmender Ertrag pro Einheit und Muskel (fraktionale Sätze → Stimulus) */
const perSession = (f: number) => (f <= 6 ? f : f <= 11 ? 6 + (f - 6) * 0.5 : 8.5 + (f - 11) * 0.1);

interface Result {
  profile: string;
  seed: number;
  sessions: number;
  setsPerWeek: number;
  consViolations: number;
  capViolations: number;
  avgFill: number;
  overruns: number;
  hypertrophy: number;
  hypertrophyPrio: number;
  strength: number;
  deloads: number;
  volFactor: number;
  avgRestSet: number;
  restExtensions: number;
  prs: number;
  repPrs: number;
  e1rmPrs: number;
  failurePenalties: number;
  kcalChanges: number;
  kcalFlips: number;
  gainRate: number;
  overloadWeeks: number;
  incOffers: number;
  exercisesUsed: number;
  /** Kraftzuwachs der meistgenutzten Übung je Muskel (Mittel über Muskeln) */
  strengthMain: number;
  /** Kraftzuwachs gewichtet nach Zahl der Einheiten je Übung */
  strengthW: number;
  directSetsMean: number;
  neglectedWeeks: number;
}

function simulate(P: Profile, s0: number): Result {
  seed = 1000 * s0 + 7;
  const d: AppData = migrate({});
  d.sessions = [];
  d.body = [];
  d.profile = { ...d.profile, name: 'Sim', experience: P.exp, weight: 75 };
  if (P.priorities) d.profile.priorities = [...P.priorities];
  const prof = d.profile as AppData['profile'] & { priorityTies?: PriorityGroup[] };
  const STRICT = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SIM_STRICT === '1';
  if (P.equalPrio && !STRICT && 'priorityTies' in d.profile) prof.priorityTies = d.profile.priorities.slice(1);
  // Diagnose: strenge Standard-Reihenfolge der alten Version (Bizeps, Trizeps, … zuerst)
  if (STRICT) prof.priorityTies = [];
  if (P.priorities && 'priorityTies' in d.profile) prof.priorityTies = [];
  Object.assign(d.settings, { sessionsPerWeek: P.sessionsPerWeek, maxSessionsPerWeek: P.maxPerWeek, maxConsecutive: P.maxCons, defaultMinutes: P.minutes, autoMinutes: false, preferredDays: P.days, onboarded: true });
  // A/B: keine Kürzung des Wochenziels bei 1–2 Einheiten pro Woche
  if (env.SIM_FF === '1') Object.assign(d.settings, { freqFactor1: 1, freqFactor2: 1 });
  d.settings.targets = { ...d.settings.targets, kcalMin: P.kcalStart - 100, kcalMax: P.kcalStart + 100 };
  d.planOptions.uncertain = !!P.uncertain;
  d.exercises = d.exercises.map((e) => (e.id === 'reverse-butterfly' ? { ...e, locked: false } : e));
  const exMap = new Map(d.exercises.map((e) => [e.id, e]));

  // wahre Kraft (1RM) je Übung, individuell gestreut
  const truth = new Map<string, number>();
  const BASE: Record<string, number> = { 'preacher-curl': 30, 'hammer-curl': 18, 'bayesian-curl': 12, 'db-curl': 16, 'overhead-ext': 35, pushdown: 35, 'dip-machine': 70, 'incline-press': 70, 'chest-press': 85, butterfly: 60, 'lat-pulldown': 75, 'lat-pulldown-bar': 70, 'chest-supported-row': 65, 'cable-row': 65, 'cable-lateral': 9, 'db-lateral': 11, 'reverse-cable-fly': 12, 'shoulder-press': 50, 'leg-press': 180, 'seated-leg-curl': 45, 'leg-extension': 60, 'calf-raise': 90, 'cable-crunch': 45, 'ab-machine': 55, rdl: 90, 'reverse-butterfly': 40 };
  const lvl = P.exp === 'beginner' ? 0.6 : P.exp === 'intermediate' ? 0.85 : 1.05;
  for (const e of d.exercises) truth.set(e.id, (BASE[e.id] ?? 25) * lvl * (1 + 0.1 * gauss()));
  const truth0 = new Map(truth);
  const size: Partial<Record<MuscleId, number>> = {};
  for (const m of MUSCLES) size[m.id] = 100;
  const load: { t: number; m: MuscleId; sets: number }[] = [];
  const stimHist: { t: number; m: MuscleId; f: number }[] = [];
  const bodyFat = (m: MuscleId, t: number) => load.filter((x) => x.m === m && x.t < t && t - x.t < 7 * 86400_000).reduce((a, x) => a + x.sets * Math.exp(-(t - x.t) / (40 * 3600_000)), 0);
  const weekly = (m: MuscleId, t: number) => load.filter((x) => x.m === m && x.t < t && t - x.t < 7 * 86400_000).reduce((a, x) => a + x.sets, 0);

  let weight = 75;
  const r: Result = { profile: P.name, seed: s0, sessions: 0, setsPerWeek: 0, consViolations: 0, capViolations: 0, avgFill: 0, overruns: 0, hypertrophy: 0, hypertrophyPrio: 0, strength: 0, deloads: 0, volFactor: 1, avgRestSet: 0, restExtensions: 0, prs: 0, repPrs: 0, e1rmPrs: 0, failurePenalties: 0, kcalChanges: 0, kcalFlips: 0, gainRate: 0, overloadWeeks: 0, incOffers: 0, exercisesUsed: 0, strengthMain: 0, strengthW: 0, directSetsMean: 0, neglectedWeeks: 0 };
  let fillSum = 0;
  let restSum = 0;
  let restN = 0;
  let totalSets = 0;
  let lastDelta = 0;
  const weights: { day: number; w: number }[] = [];
  const volDown: string[] = [];
  let volUp = 0;
  const volBlocked: string[] = [];

  const exReps = (x: SetLog) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);

  function train(day: string, p: PlannedSession) {
    const t0 = at(day, 17, 30);
    NOW = t0;
    const form = 1 + 0.03 * gauss();
    const ses: Session = { id: uid(), date: day, startedAt: t0, status: 'active', title: p.label, split: p.templateId, plannedMinutes: p.minutes, estMinutes: p.estMinutes, plannedSets: p.exercises.reduce((a, e) => a + e.sets, 0), location: p.home ? 'home' : undefined, exercises: [] };
    ses.exercises = p.exercises.map((pe) => ({
      uid: uid(), exerciseId: pe.exerciseId, repMin: pe.repMin, repMax: pe.repMax, targetRir: pe.targetRir, restSec: pe.restSec, recWeight: pe.recWeight, skipped: false, note: '', adviceType: pe.advice.type, lastWeight: pe.advice.lastWeight,
      sets: Array.from({ length: pe.sets }, () => ({ id: uid(), weight: pe.recWeight, reps: pe.advice.repTarget, rir: pe.targetRir, failure: false, done: false, note: '' }) as SetLog),
    }));
    d.sessions.push(ses);
    let t = t0;
    const stimBy: Partial<Record<MuscleId, number>> = {};
    // Vorermüdung innerhalb der Einheit (Reihenfolge-Effekt, Modell): frühere Übungen mit denselben Muskeln senken die
    // Leistungsfähigkeit (bis −25 %), dazu leichte allgemeine Ermüdung je vorheriger Übung (bis −6 %).
    // Grundlage: Studien zur Übungsreihenfolge (z. B. Simão et al. 2012) – später ausgeführte Übungen schaffen weniger Wdh.
    const sessSets: Partial<Record<MuscleId, number>> = {};
    let exBefore = 0;
    const orderFat = env.SIM_NOORDERFAT !== '1';
    for (const se of ses.exercises) {
      const ex = exMap.get(se.exerciseId)!;
      const pe = p.exercises.find((x) => x.exerciseId === se.exerciseId)!;
      if (pe.advice.type === 'deload') r.deloads++;
      if (pe.advice.type === 'increase') r.incOffers++;
      const T = truth.get(ex.id)!;
      const bw = ex.equipment === 'bodyweight';
      let w = se.recWeight ?? (bw ? 0 : snapWeight(T / (1 + (pe.advice.repTarget + se.targetRir) / 30), ex, d.settings));
      se.sets.forEach((x) => (x.weight = w));
      // Restermüdung des Muskels (Körpermodell)
      const pre = bodyFat(ex.primary, t);
      const chronic = Math.max(0, weekly(ex.primary, t) - P.mrv);
      const cs = (Object.entries(ex.muscles) as [MuscleId, number][]).filter(([, c]) => c >= 0.5);
      const preSame = cs.reduce((a, [m, c]) => a + c * (sessSets[m] ?? 0), 0) / Math.max(1, cs.reduce((a, [, c]) => a + c, 0));
      const preMult = orderFat ? 1 - Math.min(0.25, 0.025 * preSame) - Math.min(0.06, 0.01 * exBefore) : 1;
      const fat = (1 - Math.min(0.15, 0.01 * pre) - Math.min(0.1, 0.01 * chronic)) * preMult;
      let carry = 0; // Ermüdung aus vorherigen Sätzen dieser Übung
      const realRirs: number[] = []; // wahre Nähe zum Versagen je Satz (Körpermodell)
      let prevRest = 999;
      let prevFail = false;
      for (let k = 0; k < se.sets.length; k++) {
        const st = se.sets[k];
        const wk = st.weight ?? w;
        // Leistungsabfall zwischen Sätzen: stärker nach Versagen und bei kurzer Pause (Modell)
        if (k > 0) carry += (prevFail ? 0.045 : 0.03) * Math.min(1.6, Math.max(0.6, 150 / Math.max(45, prevRest)));
        const capR = bw ? Math.max(1, Math.round(12 * fat * form * (1 - carry))) : 30 * ((T * fat * form * (1 - carry)) / Math.max(1, wk) - 1);
        const isoSafe = !ex.compound || ex.equipment === 'machine' || ex.equipment === 'cable';
        let trueRir: number;
        if (P.style === 'failure') trueRir = isoSafe ? 0 : 1;
        else if (P.style === 'prefill') trueRir = Math.max(0, Math.round(1.5 + 1.2 * gauss()));
        else if (P.style === 'mixed') trueRir = Math.max(0, Math.round(se.targetRir + 0.9 * gauss()));
        else trueRir = Math.max(0, Math.round(se.targetRir + 0.6 * gauss()));
        const reps = Math.max(1, Math.min(40, Math.floor(capR - trueRir)));
        const realRir = Math.max(0, Math.min(6, capR - reps));
        realRirs.push(realRir);
        st.reps = reps;
        // Protokoll: ehrlich (geschätzt, ±1), Versagen = MV-Taste, vorausgefüllt = unverändert
        if (P.style === 'prefill') st.rir = se.targetRir;
        else if (P.style === 'failure') {
          st.rir = Math.round(realRir) <= 0 ? 0 : Math.round(realRir);
          (st as SetLog & { rirSet?: boolean }).rirSet = true;
        } else {
          st.rir = Math.max(0, Math.min(5, Math.round(realRir + 0.7 * gauss())));
          (st as SetLog & { rirSet?: boolean }).rirSet = true;
        }
        st.done = true;
        const uniF = ex.unilateral || ex.pattern === 'bayesian' ? 2 : 1;
        t += Math.max(ex.compound ? 45 : 35, reps * 3) * uniF * 1000;
        st.doneAt = t;
        NOW = t;
        const pr = setPR(d.sessions, ses, ex, { id: st.id, w: wk, reps, rir: st.rir });
        if (pr) {
          r.prs++;
          if (pr.kind === 'reps' || pr.kind === 'bw') r.repPrs++;
          if (pr.kind === 'e1rm') r.e1rmPrs++;
        }
        const rest = restAfterSet(se, reps, st.rir, false, { compound: ex.compound, weight: wk });
        // Diagnose: alte Regel „+30 s nach RIR 0“ zusätzlich nachbilden
        if ((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SIM_OLDREST === '1' && st.rir === 0 && !rest.note?.includes('Versagen')) rest.sec += 30;
        if (rest.sec > se.restSec) r.restExtensions++;
        if (k < se.sets.length - 1) {
          restSum += rest.sec;
          restN++;
          t += rest.sec * 1000;
        }
        prevRest = rest.sec;
        prevFail = realRir < 0.5;
        // Wachstumsreiz (Körper)
        for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) stimBy[m] = (stimBy[m] ?? 0) + c * prox(realRir);
        const la = liveAdjust(se, ex, d.settings);
        if (la) {
          // „Strafe“ für geplantes Versagen: Gewicht runter, obwohl Wdh. im Zielbereich lagen
          if (la.dir === 'down' && (st.rir ?? 1) === 0 && reps >= se.repMin) r.failurePenalties++;
          if (rnd() < 0.8) for (const y of se.sets) if (!y.done) y.weight = la.to;
          se.liveDismissed = la.afterSetId;
        }
      }
      t += (ex.compound ? 2 : 1) * 60_000;
      const n = se.sets.filter((x) => x.done).length;
      for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) if (c >= 0.5) sessSets[m] = (sessSets[m] ?? 0) + c * n;
      exBefore++;
      totalSets += n;
      for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) if (c >= 0.5) load.push({ t, m, sets: c * n });
      // Kraft: wächst mit harten Sätzen, gebremst durch Ermüdung/Überlastung
      // „harte“ Sätze = tatsächlich nahe am Versagen (wahrer RIR ≤ 3,5 inkl. Ermüdung aus Vorsätzen).
      // Frühere Fassung maß an der frischen Maximalkraft und wertete ermüdete, aber harte Folgesätze fälschlich als leicht.
      const hard = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SIM_OLDHARD === '1'
        ? se.sets.filter((x) => x.done && Math.max(0, 30 * (T / Math.max(1, x.weight ?? 1) - 1) - exReps(x)) <= 3.5).length
        : realRirs.filter((r) => r <= 3.5).length;
      const gain = STR_RATE[P.exp] * (Math.min(hard, 4) / 4) * (fat > 0.92 ? 1 : 0.6);
      truth.set(ex.id, T * (1 + gain));
      for (const o of d.exercises) if (o.id !== ex.id && o.primary === ex.primary) truth.set(o.id, truth.get(o.id)! * (1 + gain * 0.4));
    }
    // Muskelwachstum dieser Einheit
    for (const [m, f] of Object.entries(stimBy) as [MuscleId, number][]) {
      if (MUSCLES.find((x) => x.id === m)?.indirectOnly) continue;
      const fatigueMult = 1 - Math.min(0.3, 0.03 * bodyFat(m, t0)) - Math.min(0.4, 0.04 * Math.max(0, weekly(m, t0) - P.mrv));
      const ceiling = 1 / (1 + (size[m]! - 100) / 15);
      let dose: number;
      if (BODY === 'weekly') {
        // Beitrag dieser Einheit = Fläche unter einer abnehmenden Grenznutzen-Kurve des 7-Tage-Volumens
        const K = 12;
        const w0 = stimHist.filter((x) => x.m === m && x.t < t0 && t0 - x.t < 7 * 86400_000).reduce((a, x) => a + x.f, 0);
        dose = K * Math.log((1 + (w0 + f) / K) / (1 + w0 / K));
        stimHist.push({ t: t0, m, f });
      } else dose = perSession(f);
      size[m] = size[m]! * (1 + (EXP_RATE[P.exp] / 100) * dose * Math.max(0.3, fatigueMult) * ceiling);
    }
    ses.status = 'done';
    ses.endedAt = t;
    ses.exercises.forEach((e) => (e.sets = e.sets.filter((x) => x.done)));
    const cal = calibrateTime(ses, d.settings.timeFactor || 1, d.settings.timeSamples || 0, t);
    if (cal.ratio != null) (d.settings.timeFactor = cal.factor), (d.settings.timeSamples = cal.samples);
    const va = computeVolumeAdjust(d, t);
    for (const [m, v] of Object.entries(va.map)) {
      const prevF = d.volumeAdjust[m as MuscleId]?.factor ?? 1;
      if (v && v.factor < prevF) volDown.push(v.reason.slice(0, 60));
      if (v && v.factor > prevF) volUp++;
      if (v && v.updatedOn === day && /nicht wegen/.test(v.reason)) volBlocked.push(v.reason.slice(0, 160));
    }
    d.volumeAdjust = va.map;
    const real = (t - t0) / 60_000 + 7;
    fillSum += p.estMinutes / p.minutes;
    if (real > p.minutes + 10) r.overruns++;
    r.sessions++;
  }

  for (let i = 0; i < DAYS; i++) {
    const day = addDays(START, i);
    const wd = weekdayOf(day);
    if (P.prioChange && i === 182) {
      d.profile.priorities = [...P.prioChange];
    }
    // Wochenplanung am Montag: Verfügbarkeit der nächsten 7 Tage
    if (wd === 1) {
      for (let k = 0; k < 7; k++) {
        const x = addDays(day, k);
        const has = P.days.includes(weekdayOf(x));
        d.availability[x] = P.uncertain ? (has ? (rnd() < 0.5 ? 'maybe' : 'no') : 'no') : has ? (rnd() < P.reliability ? 'yes' : 'no') : 'no';
      }
    }
    // unsicher: kurzfristige Zusage am selben Tag
    if (P.uncertain && d.availability[day] === 'maybe') d.availability[day] = rnd() < P.reliability * 1.6 ? 'yes' : 'no';
    // Körpergewicht & Waage
    const intake = (d.settings.targets.kcalMin + d.settings.targets.kcalMax) / 2 + 150 * gauss();
    const tdee = P.tdeePerKg * weight;
    weight += (intake - tdee) / 7700;
    if (rnd() < P.weighIns / 7) {
      const reading = Math.round((weight + 0.45 * gauss()) * 10) / 10;
      d.body.push({ id: uid(), date: day, weight: reading });
      weights.push({ day: i, w: weight });
    }
    // Kalorien-Hinweis 1× pro Woche prüfen; Nutzer übernimmt den Vorschlag
    if (wd === 0) {
      NOW = at(day, 20);
      const adv = calorieAdvice(d);
      const delta = (adv as { delta: number }).delta;
      if (delta) {
        d.settings.targets.kcalMin += delta;
        d.settings.targets.kcalMax += delta;
        r.kcalChanges++;
        if (lastDelta && Math.sign(delta) !== Math.sign(lastDelta)) r.kcalFlips++;
        lastDelta = delta;
        const nd = d.settings as typeof d.settings & { kcalChangedOn?: string };
        nd.kcalChangedOn = day;
      }
      // Wochenbilanz
      for (const m of MUSCLES) {
        if (m.indirectOnly) continue;
        const wk = weekly(m.id, at(day, 23));
        if (wk > P.mrv) r.overloadWeeks++;
        if (wk < 2) r.neglectedWeeks++;
      }
    }
    NOW = at(day, 8);
    const plan = buildPlan(d, at(day, 8));
    const p = plan.sessions.find((s) => s.date === day && !s.rest);
    if (p && d.availability[day] !== 'no') train(day, p);
  }

  // Regelprüfung über das Jahr
  const dates = [...new Set(d.sessions.map((s) => s.date))].sort();
  for (const x of dates) {
    const n = dates.filter((y) => y >= x && y <= addDays(x, 6)).length;
    if (n > P.maxPerWeek) r.capViolations++;
    let run = 1;
    for (let k = 1; dates.includes(addDays(x, -k)); k++) run++;
    if (run > P.maxCons) r.consViolations++;
  }
  const ms = MUSCLES.filter((m) => !m.indirectOnly);
  r.hypertrophy = +(ms.reduce((a, m) => a + (size[m.id]! - 100), 0) / ms.length).toFixed(2);
  const top = (P.prioChange ?? P.priorities)?.[0];
  const topMs = top ? ms.filter((m) => m.group === top) : ms;
  r.hypertrophyPrio = +(topMs.reduce((a, m) => a + (size[m.id]! - 100), 0) / topMs.length).toFixed(2);
  const used = [...new Set(d.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId)))];
  r.exercisesUsed = used.length;
  const expo = new Map<string, number>();
  for (const s1 of d.sessions) for (const e of s1.exercises) if (e.sets.some((x) => x.done)) expo.set(e.exerciseId, (expo.get(e.exerciseId) ?? 0) + 1);
  const gainOf = (id: string) => truth.get(id)! / truth0.get(id)! - 1;
  const mains = ms.map((m) => [...expo.entries()].filter(([id]) => exMap.get(id)?.primary === m.id).sort((a, b) => b[1] - a[1])[0]?.[0]).filter((x): x is string => !!x);
  r.strengthMain = +((mains.reduce((a, id) => a + gainOf(id), 0) / Math.max(1, mains.length)) * 100).toFixed(1);
  const tot = [...expo.values()].reduce((a, b) => a + b, 0);
  if ((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SIM_DUMP) console.log('EXPO ' + JSON.stringify(Object.fromEntries([...expo.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => [id, `${n}x ${(gainOf(id) * 100).toFixed(0)}%`]))));
  r.strengthW = +(([...expo.entries()].reduce((a, [id, n]) => a + gainOf(id) * n, 0) / Math.max(1, tot)) * 100).toFixed(1);
  r.strength = +((used.reduce((a, id) => a + truth.get(id)! / truth0.get(id)! - 1, 0) / Math.max(1, used.length)) * 100).toFixed(1);
  r.setsPerWeek = +(totalSets / (DAYS / 7)).toFixed(1);
  r.avgFill = +(fillSum / Math.max(1, r.sessions)).toFixed(2);
  r.avgRestSet = Math.round(restSum / Math.max(1, restN));
  const f = ms.map((m) => d.volumeAdjust[m.id]?.factor ?? 1);
  r.volFactor = +(f.reduce((a, b) => a + b, 0) / f.length).toFixed(2);
  const lastW = weights.filter((x) => x.day >= DAYS - 84);
  if (lastW.length > 2) r.gainRate = +((((lastW[lastW.length - 1].w - lastW[0].w) / ((lastW[lastW.length - 1].day - lastW[0].day) / 7)) / lastW[0].w) * 100).toFixed(2);
  r.directSetsMean = +(ms.reduce((a, m) => a + weekly(m.id, at(addDays(START, DAYS - 1), 23)), 0) / ms.length).toFixed(1);
  if ((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SIM_DIAG) console.log(JSON.stringify({ seed: s0, volUp, volDown: volDown.length, downReasons: [...new Set(volDown)].slice(0, 4), blocked: volBlocked.length, blockedEx: volBlocked.slice(0, 3) }));
  return r;
}

const all: Result[] = [];
for (const P of PROFILES) {
  if (ONLY && !P.name.includes(ONLY)) continue;
  for (let s = 1; s <= SEEDS; s++) all.push(simulate(P, s));
}
const keys: (keyof Result)[] = ['sessions', 'setsPerWeek', 'consViolations', 'capViolations', 'avgFill', 'overruns', 'hypertrophy', 'hypertrophyPrio', 'strength', 'deloads', 'volFactor', 'avgRestSet', 'restExtensions', 'prs', 'repPrs', 'e1rmPrs', 'failurePenalties', 'kcalChanges', 'kcalFlips', 'gainRate', 'overloadWeeks', 'neglectedWeeks', 'incOffers', 'exercisesUsed', 'strengthMain', 'strengthW'];
const summary: Record<string, Record<string, number>> = {};
for (const P of PROFILES) {
  const rs = all.filter((x) => x.profile === P.name);
  if (!rs.length) continue;
  summary[P.name] = Object.fromEntries(keys.map((k) => [k, +(rs.reduce((a, x) => a + (x[k] as number), 0) / rs.length).toFixed(2)]));
}
console.log(`Simulation 12 Monate · ${SEEDS} Seeds je Profil`);
console.table(summary);
if (OUT) {
  const fs = (await import('node:fs' as string)) as { writeFileSync: (p: string, s: string) => void };
  fs.writeFileSync(OUT, JSON.stringify({ summary, all }, null, 1));
}
