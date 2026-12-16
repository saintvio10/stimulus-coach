import { memo, memo2, memoScope } from './memo';
import { JOINT_LABEL, painConflict } from './joints';
import { REGION_LABEL } from '../data/exercises';
import { MUSCLE, MUSCLE_IDS, priorityWeight, weeklyTarget, GROUP_LABEL, frequencyFactor, isTopPriority, prioText, allEqualPriority, topGroupsLabel, sessionCapOf } from '../lib/muscles';
import type { TripGear } from '../lib/types';
import type { AppData, Exercise, HomeFocusValue, MuscleId, ProgressionAdvice, Session } from '../lib/types';
import { focusLabel, focusMuscles } from './homeFocus';
import { DAY, HOUR, addDays, clamp, dateKey, diffDays, endOfWeek, fmtDate, fmtNum, parseKey, relDayLabel, startOfWeek, weekdayOf, minutesFor, fmtMin, homeFeasible } from '../lib/utils';
import { computeAllStates, eventsFromSessions, eventsInRange, extendEvents, F_GREEN, type MuscleState, type StimulusEvent, recoveryInfo } from './fatigue';
import { ACTIVITY_TYPES, activityLoad, activityMuscles, allEvents } from './activities';
import { activityCounts, tripHomeMode, tripOn, tripRange } from './trips';
import { adviseExercise, exposures, bestE1rm, maxedOut } from './progression';
import { readinessAdjust, readinessScore } from './readiness';
import { recentHard } from './srpe';
import { timeEstimator } from './timing';
import { exerciseStyle, styleTarget } from './style';
import { learnedRest } from './rest';

// ───────────────────────── Vorlagen (Masken) ─────────────────────────

export type TemplateId =
  | 'full'
  | 'fbA'
  | 'fbB'
  | 'fbC'
  | 'push'
  | 'pull'
  | 'legsPlus'
  | 'upper'
  | 'lowerPlus'
  | 'pushLegs'
  | 'pullLegs'
  | 'arms';

/** Kurzname für die Tages-Pills (passt in ~45 px) */
export const TEMPLATE_SHORT: Record<TemplateId, string> = {
  full: 'Ganzk.',
  fbA: 'Ganzk. A',
  fbB: 'Ganzk. B',
  fbC: 'Ganzk. C',
  push: 'Push',
  pull: 'Pull',
  legsPlus: 'Legs+',
  upper: 'Oberk.',
  lowerPlus: 'Unterk.+',
  pushLegs: 'Push+B',
  pullLegs: 'Pull+B',
  arms: 'Arme',
};

type Mask = Partial<Record<MuscleId, number>>;

const ALL: Mask = Object.fromEntries(MUSCLE_IDS.map((m) => [m, 1])) as Mask;

export const TEMPLATES: Record<TemplateId, { label: string; mask: Mask }> = {
  full: { label: 'Ganzkörper', mask: { ...ALL, frontDelts: 0.5, forearms: 0.3 } },
  fbA: {
    label: 'Ganzkörper A',
    mask: { chest: 1, triceps: 1, sideDelts: 1, quads: 1, calves: 0.8, biceps: 0.8, lats: 0.7, upperBack: 0.7, hamstrings: 0.7, rearDelts: 0.6, abs: 0.6, glutes: 0.6, frontDelts: 0.5 },
  },
  fbB: {
    label: 'Ganzkörper B',
    mask: { lats: 1, upperBack: 1, biceps: 1, rearDelts: 1, hamstrings: 1, glutes: 0.8, sideDelts: 0.9, abs: 0.8, triceps: 0.8, chest: 0.7, quads: 0.6, calves: 0.6 },
  },
  fbC: {
    label: 'Ganzkörper C (Arme & Schultern)',
    mask: { biceps: 1, triceps: 1, sideDelts: 1, rearDelts: 0.9, chest: 0.8, lats: 0.8, upperBack: 0.7, quads: 0.7, hamstrings: 0.7, calves: 0.8, abs: 0.8, glutes: 0.5 },
  },
  push: { label: 'Push', mask: { chest: 1, triceps: 1, sideDelts: 1, frontDelts: 0.5, abs: 0.6, calves: 0.5 } },
  pull: { label: 'Pull', mask: { lats: 1, upperBack: 1, biceps: 1, rearDelts: 1, forearms: 0.3, abs: 0.5 } },
  legsPlus: {
    label: 'Legs+ (Beine + Arme/Schulter)',
    mask: { quads: 1, hamstrings: 1, glutes: 1, calves: 1, abs: 1, sideDelts: 0.8, biceps: 0.6, triceps: 0.6 },
  },
  upper: { label: 'Oberkörper', mask: { chest: 1, lats: 1, upperBack: 1, sideDelts: 1, rearDelts: 0.9, biceps: 1, triceps: 1, frontDelts: 0.5 } },
  lowerPlus: {
    label: 'Unterkörper+ (mit Armen)',
    mask: { quads: 1, hamstrings: 1, glutes: 1, calves: 1, abs: 1, sideDelts: 0.7, biceps: 0.7, triceps: 0.7, rearDelts: 0.5 },
  },
  pushLegs: { label: 'Push + Beine', mask: { chest: 1, triceps: 1, sideDelts: 1, quads: 1, calves: 1, frontDelts: 0.5, abs: 0.5, glutes: 0.5 } },
  pullLegs: { label: 'Pull + Beinbeuger', mask: { lats: 1, upperBack: 1, biceps: 1, rearDelts: 1, hamstrings: 1, glutes: 1, abs: 0.8 } },
  arms: { label: 'Arme & Schultern', mask: { biceps: 1, triceps: 1, sideDelts: 1, rearDelts: 1, forearms: 0.3, abs: 0.4 } },
};

export interface Strategy {
  id: string;
  label: string;
  reason: string;
  templates: TemplateId[];
}

// ───────────────────────── Ergebnis-Typen ─────────────────────────

export interface PlannedExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
  targetRir: number;
  restSec: number;
  recWeight: number | null;
  advice: ProgressionAdvice;
  reason: string;
  setsReason: string;
  /** kurze Begründung „Warum diese Übung?“ */
  why: string;
  superset?: string;
  minutes: number;
}

export interface MuscleDecision {
  muscle: MuscleId;
  status: 'focus' | 'included' | 'skipped';
  sets: number;
  score: number;
  recovery: number;
  vol7: number;
  target: number;
  reason: string;
}

export interface PlannedSession {
  date: string;
  at: number;
  templateId: TemplateId;
  label: string;
  /** tatsächlicher Schwerpunkt, wenn der Name („Ganzkörper …“) nicht zum Inhalt passt, z. B. „Beine & Bauch“ */
  focus?: string;
  minutes: number;
  estMinutes: number;
  exercises: PlannedExercise[];
  decisions: MuscleDecision[];
  reasons: string[];
  tentative: boolean;
  readiness: number | null;
  value: number;
  rest: boolean;
  /** Training ohne Gym (unterwegs) */
  home?: HomeMode;
  /** Reise an diesem Tag (Name + Trainingsmöglichkeit) */
  trip?: { id: string; name: string; gear: TripGear };
  /** Grundabdeckung bei seltenem Termin: was nicht hineinpasst bzw. warum (für Vorschau und Tests) */
  coverageNote?: string;
  /** Grundabdeckung: abgedeckte bzw. fehlende Bewegungsgruppen */
  coverage?: { covered: string[]; missing: string[] };
}

export interface Plan {
  strategy: Strategy;
  sessions: PlannedSession[];
  trainedToday: boolean;
  notes: string[];
  horizonDays: string[];
  /** Tage mit Zeit, an denen bewusst pausiert wird */
  restDays: {
    date: string;
    reason: string;
    kind?: 'cap' | 'consecutive' | 'spacing' | 'sport';
    because?: 'today' | 'preferred';
    /** kein verfügbarer Tag im Planungsfenster ist mit deinen Limits vereinbar – ein anderer Tag kann nicht nachrücken */
    noAlternative?: boolean;
  }[];
  /** Einheiten pro 7 Tage, auf die die Wochenziele ausgelegt sind (gilt für alle Ansichten) */
  spw: number;
  /** Erklärung des Wochenziels */
  goalNote: string;
}

// ───────────────────────── Konstanten der Heuristik ─────────────────────────

/** Planungsfenster in Tagen (rollierende Woche) */
export const PLAN_DAYS = 7;
const WARMUP_MIN = 7;
const MAX_EXERCISES = 9;
const MAX_SETS_PER_EXERCISE = 4;
/** Bewegungsfamilien: zwei Übungen derselben Familie für denselben Muskel in einer Einheit sind redundant */
const FAMILY: Partial<Record<string, string>> = { row: 'row', cableRow: 'row', chestPress: 'press', inclinePress: 'press', lateralRaise: 'lateral' };
const familyOf = (ex: Exercise) => FAMILY[ex.pattern] ?? ex.pattern;
const GROUP_OF: Partial<Record<MuscleId, string>> = {
  biceps: 'biceps', triceps: 'triceps', chest: 'chest', lats: 'back', upperBack: 'back', sideDelts: 'shoulders', rearDelts: 'shoulders', quads: 'legs', hamstrings: 'legs', glutes: 'legs',
};
const MIN_SET_VALUE = 0.06;


// ───────────────────────── Muskel-Scoring ─────────────────────────

interface MuscleScore {
  score: number;
  rec: number;
  need: number;
  neglect: number;
  target: number;
  prio: number;
  daysSince: number | null;
}

function scoreMuscles(
  states: Record<MuscleId, MuscleState>,
  mask: Mask,
  data: AppData,
  at: number,
  sessionsPerWeek: number,
  carry?: Partial<Record<MuscleId, number>>,
): Record<MuscleId, MuscleScore> {
  const out = {} as Record<MuscleId, MuscleScore>;
  for (const m of MUSCLE_IDS) {
    const st = states[m];
    const target = personalTarget(data, m, sessionsPerWeek);
    const prio = priorityWeight(m, data.profile);
    const need7 = clamp(1 - (carry ? carry[m] ?? 0 : st.vol7) / target, 0, 1);
    const need14 = clamp(1 - st.vol14 / (2 * target), 0, 1);
    const need = 0.6 * need7 + 0.4 * need14;
    const daysSince = st.lastDirect == null ? null : (at - st.lastDirect) / DAY;
    let neglect = 0;
    if (!MUSCLE[m].indirectOnly) {
      if (daysSince == null) neglect = 0.4;
      else if (daysSince > 5) neglect = Math.min(0.6, (daysSince - 5) * 0.1);
    }
    const rec = clamp((5 - st.fatigueEff) / (5 - F_GREEN), 0, 1);
    const base = prio * Math.max(0.1, need + neglect);
    out[m] = { score: (mask[m] ?? 0) * base * rec, rec, need, neglect, target, prio, daysSince };
  }
  return out;
}

// ───────────────────────── Einheit bauen ─────────────────────────

interface BuildOpts {
  date: string;
  at: number;
  minutes: number;
  templateId: TemplateId;
  events: StimulusEvent[];
  data: AppData;
  sessionsPerWeek: number;
  tentative: boolean;
  nextDates: string[];
  /** Training ohne Gym: 'bw' = nur Körpergewicht, 'weights' = auch Hantel/Flaschen */
  home?: HomeMode;
  /** in diesem Plan bereits vorher eingeplante Übungen (für die Bereichs-Rotation) */
  prevPlanned?: { id: string; t: number }[];
  /** Planungstag (Standard: Geräte-Datum) */
  today?: string;
  /** Moment des Ansehens (Standard: `at`) – Tageswörter und Abstände in Begründungen beziehen sich darauf */
  viewAt?: number;
  /** Seltener Termin (einziger sicherer im 7-Tage-Fenster): erst Grundabdeckung Drücken/Ziehen/Quadrizeps/Beinbeuger */
  coverage?: boolean;
  /** Muskeln, die im 7-Tage-Fenster (inkl. später geplanter Einheiten) ihr Ziel schon mit 3 Sätzen je Übung erreichen → kein 4./5. Satz */
  noExtra?: Set<MuscleId>;
  /** nur Übungen für diese Zielmuskeln (Schwerpunkt beim Training ohne Gym) */
  focusMuscles?: MuscleId[];
}


export type HomeMode = 'bw' | 'weights';

/** Stabilitätszuschlag der Reihenfolge (für Simulationen veränderbar; im Profil abschaltbar) */
export const ORDER_TUNING = { stability: 0.04 };

export function buildSession(o: BuildOpts): PlannedSession {
  const { data, at, templateId } = o;
  const tpl = TEMPLATES[templateId];
  // „heute“ = Tag der Planung (nicht die Geräteuhr) – wichtig für Check-in, Beschwerden, Bereitschaft
  const isToday = o.date === (o.today ?? dateKey());
  const view = o.viewAt ?? at;
  const todayKey = o.today ?? dateKey(view);
  const states = computeAllStates(o.events, at, isToday ? data.checkIns : {});
  // Volumen, das beim nächsten festen Termin noch im 7-Tage-Fenster liegt – älteres zählt für „Ziel erreicht“ nicht
  // (sonst blockiert bei 1×/Woche die Einheit von vor 6 Tagen den heutigen Prioritätsmuskel, obwohl sie morgen herausfällt)
  const nextT = o.nextDates[0] ? parseKey(o.nextDates[0]).getTime() + 17 * HOUR : at + 7 * DAY;
  const windowStart = Math.max(at - 7 * DAY, nextT - 7 * DAY);
  const carry: Partial<Record<MuscleId, number>> = {};
  for (const e of eventsInRange(o.events, windowStart, at)) carry[e.muscle] = (carry[e.muscle] ?? 0) + e.sets;
  const scores = scoreMuscles(states, tpl.mask, data, at, o.sessionsPerWeek, carry);
  // Sporttermin in den nächsten 2 Tagen (z. B. Skifahren): stark beanspruchte Muskeln vorher schonen, damit sie frisch sind –
  // am Vortag kaum, zwei Tage vorher nur moderat (Muskelkater nach hartem Training klingt meist erst nach ~48 h ab)
  const preFor = (offset: 1 | 2) => {
    const day = addDays(o.date, offset);
    const acts = (data.activities ?? []).filter((a) => a.date === day && activityCounts(a, o.today ?? dateKey()));
    const load: Partial<Record<MuscleId, number>> = {};
    for (const a of acts) for (const [m, v] of Object.entries(activityMuscles(a)) as [MuscleId, number][]) load[m] = (load[m] ?? 0) + v;
    const muscles = (Object.entries(load) as [MuscleId, number][]).filter(([m, v]) => v >= (offset === 1 ? 1 : 2) && scores[m] && !MUSCLE[m].indirectOnly).map(([m]) => m);
    return { acts, muscles };
  };
  const pre1 = preFor(1);
  const pre2 = preFor(2);
  const upcoming = pre1.acts;
  const spared = pre1.muscles;
  for (const m of spared) scores[m] = { ...scores[m]!, score: scores[m]!.score * 0.3 };
  const eased = pre2.muscles.filter((m) => !spared.includes(m));
  for (const m of eased) scores[m] = { ...scores[m]!, score: scores[m]!.score * 0.6 };
  const readiness = isToday ? readinessScore(data.checkIns[o.date]) : null;
  const radj0 = readinessAdjust(readiness);
  // „Wie war's?“: letzte Einheit als sehr hart bewertet (≤ 48 h) → heute ca. 10 % weniger Volumen (sofern nicht schon mehr reduziert)
  const hard = isToday ? recentHard(data, at) : null;
  const radj =
    hard && radj0.volume > 0.9
      ? { ...radj0, volume: 0.9, note: `Letzte Einheit als „${hard.label}“ bewertet: heute etwas weniger Volumen (ca. −10 %) für mehr Erholung.` }
      : radj0;
  const short = o.minutes <= 50 && data.settings.autoSuperset;
  const budget = Math.max(15, (o.minutes - WARMUP_MIN) * radj.volume);

  // Beschwerden aus dem heutigen Check-in: Übungen, die das Gelenk stark belasten, heute ersetzen
  const pain = isToday ? data.checkIns[o.date]?.pain : undefined;
  const painSkipped: string[] = [];
  const upgraded: { from: Exercise; to: Exercise }[] = [];
  const usable = (e: Exercise) =>
    !e.locked &&
    !(e.pausedUntil && e.pausedUntil >= o.date) &&
    (o.home ? e.location === 'home' && (o.home === 'weights' ? homeFeasible(e, data.settings) : e.equipment === 'bodyweight') : e.location !== 'home');
  const candidates = data.exercises.filter((e) => {
    if (!usable(e)) return false;
    if (o.focusMuscles && !o.focusMuscles.includes(e.primary)) return false;
    if (painConflict(e, pain).length) return void painSkipped.push(e.name), false;
    // Feste Last ausgereizt (z. B. 2 Flaschen am oberen Ende) → schwerere Variante statt dieser Übung
    if (e.upgradeTo && maxedOut(e, data.sessions, data.settings)) {
      const up = data.exercises.find((x) => x.id === e.upgradeTo);
      if (up && usable(up) && !painConflict(up, pain).length) return void upgraded.push({ from: e, to: up }), false;
    }
    return true;
  });
  const history = new Set<string>();
  const recent = new Set<string>();
  for (const s of data.sessions) {
    if (s.status !== 'done') continue;
    for (const se of s.exercises) {
      if (se.skipped || !se.sets.some((x) => x.done)) continue;
      history.add(se.exerciseId);
      if (at - (s.endedAt ?? s.startedAt) < 36 * HOUR) recent.add(se.exerciseId);
    }
  }

  // Im Training per Wischen entfernte Übungen (nicht geschafft) → in den nächsten 10 Tagen bevorzugt nachholen,
  // solange die Übung seitdem nicht wieder gemacht wurde.
  const missed = new Map<string, { date: string; sets: number }>();
  for (const s of [...data.sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    if (at - s.startedAt > 10 * 24 * HOUR || s.startedAt > at) continue;
    for (const se of s.exercises) {
      if (se.missed && !se.sets.some((x) => x.done)) missed.set(se.exerciseId, { date: s.date, sets: se.missed });
      else if (se.sets.some((x) => x.done)) missed.delete(se.exerciseId);
    }
  }

  const sSets: Record<MuscleId, number> = Object.fromEntries(MUSCLE_IDS.map((m) => [m, 0])) as Record<MuscleId, number>;
  const sDirect: Record<MuscleId, number> = Object.fromEntries(MUSCLE_IDS.map((m) => [m, 0])) as Record<MuscleId, number>;

  /** Satz-Obergrenze pro Muskel und Einheit als harte Grenze für direkte Sätze (Zielmuskel und andere direkt belastete Muskeln) */
  // vor einem Sporttermin: Vortag keine direkten Sätze für die stark belasteten Muskeln, zwei Tage vorher höchstens 2
  const preCap: Partial<Record<MuscleId, number>> = {};
  for (const m of eased) preCap[m] = 2;
  for (const m of spared) preCap[m] = 0;
  const capOf = (m: MuscleId) => Math.min(sessionCapOf(m), preCap[m] ?? 99);
  const capRoom = (ex: Exercise) =>
    Math.min(...(Object.entries(ex.muscles) as [MuscleId, number][]).filter(([m, c]) => c >= 0.75 && !MUSCLE[m].indirectOnly).map(([m]) => capOf(m) - sDirect[m]), 99);
  const isFull = templateId === 'full';
  // Ganzkörper: Breite vor Tiefe – max. 3 Sätze je Übung, damit Brust, Rücken, Arme und Beine in eine Einheit passen (Modellregel)
  const maxSets = isFull ? 3 : MAX_SETS_PER_EXERCISE;
  const muscleValue = (m: MuscleId, s: number, sd: number) => {
    const sc = scores[m];
    if (s >= capOf(m)) return 0;
    // Ausdrücklich gewählter Schwerpunkt (ohne Gym): kein Auffüllen über das Wochenziel hinaus – die Zeit wird
    // nicht mit einem schon ausreichend trainierten Muskel gefüllt, nur weil er gewählt ist
    if (o.focusMuscles && Math.max(carry[m] ?? 0, states[m].vol7) + s >= sc.target) return 0;
    const overWeek = (carry[m] ?? 0) + s >= sc.target * 1.3 ? 0.3 : 1;
    // Breiten-Bonus: der erste DIREKTE Satz eines Muskels ist am wertvollsten (v. a. im Ganzkörpertraining).
    // Indirekte Sätze (z. B. Bizeps beim Rudern) verbrauchen den Bonus nicht – sonst bekäme Priorität 1 evtl. gar keine eigene Übung.
    const breadth = sd < 1 ? (isFull ? 1.4 : 0.2) : 0;
    return sc.score * (1 / (1 + s / (isFull ? 2 : 3))) * overWeek * (1 + breadth);
  };

  // Bereichs-Rotation: jeder Bereich eines Muskels (z. B. Bizeps: Brachialis via Hammer Curls) soll regelmäßig drankommen.
  // Moderate Variation über die Woche → mehr regionales Wachstum; dieselben Übungen kehren wöchentlich wieder (Progression bleibt messbar).
  // zuletzt trainierte Bereiche aus der Historie: je Datenstand einmal (Höchstwerte – Reihenfolge ohne Einfluss)
  const exOf = memo('exerciseById', data.exercises, '', () => new Map(data.exercises.map((x) => [x.id, x])));
  const noteRegionIn = (map: Map<string, number>, id: string, tt: number) => {
    const e = exOf.get(id);
    if (!e?.region) return;
    const k = `${e.primary}:${e.region}`;
    if ((map.get(k) ?? 0) < tt) map.set(k, tt);
  };
  const regionLast = new Map(
    memo2('regionLast', data.sessions, data.exercises, '', () => {
      const map = new Map<string, number>();
      for (const s of data.sessions) {
        if (s.status === 'done' || s.status === 'active')
          for (const se of s.exercises) if (se.sets.some((x) => x.done)) noteRegionIn(map, se.exerciseId, s.startedAt);
      }
      return map;
    }),
  );
  const noteRegion = (id: string, tt: number) => noteRegionIn(regionLast, id, tt);
  for (const p of o.prevPlanned ?? []) if (p.t < at) noteRegion(p.id, p.t);
  const regionsOf = new Map<MuscleId, Set<string>>();
  for (const e of candidates) if (e.region) regionsOf.set(e.primary, (regionsOf.get(e.primary) ?? new Set()).add(e.region));
  const regionDays = (m: MuscleId, r: string) => {
    const l = regionLast.get(`${m}:${r}`);
    return l == null ? 99 : (at - l) / DAY;
  };
  // Übungen mit aktuellem Fortschritt (e1RM zuletzt gestiegen) kehren bevorzugt wieder (keine Rotations-Abwertung) –
  // austauschbar bleiben sie trotzdem (Austauschen, Pausieren bei Beschwerden/Gerät, Sperren, Zeitbudget, Wochenschwerpunkt)
  const progressing = new Set<string>();
  for (const e of candidates) {
    const h = exposures(e.id, data.sessions);
    if (h.length >= 2 && bestE1rm(h[0].sets, h[0].targetRir) > bestE1rm(h[1].sets, h[1].targetRir) * 1.005) progressing.add(e.id);
  }
  /** Modellregel (Schwellen anpassbar): nur sanfter Ausgleich, wenn ein Bereich deutlich länger nicht dran war */
  const regionFactor = (ex: Exercise) => {
    const regs = ex.region ? regionsOf.get(ex.primary) : undefined;
    if (!ex.region || !regs || regs.size < 2) return 1;
    const mine = regionDays(ex.primary, ex.region);
    const others = [...regs].filter((r) => r !== ex.region).map((r) => regionDays(ex.primary, r));
    const stalestOther = Math.max(...others);
    if (mine >= 8 && mine >= stalestOther) return 1.1; // am längsten nicht trainierter Bereich
    if (mine < 3 && stalestOther >= 10 && !progressing.has(ex.id)) return 0.93; // gerade dran, anderer Bereich wartet lange
    return 1;
  };

  const exMult = (ex: Exercise) =>
    (1 + 0.06 * ex.stretch) * (ex.favorite ? 1.08 : 1) * (history.has(ex.id) ? 1.04 : 1) * (recent.has(ex.id) ? 0.85 : 1) * (missed.has(ex.id) ? 1.2 : 1) * regionFactor(ex);

  const valueOfSets = (ex: Exercise, k: number) => {
    const local = { ...sSets };
    const localD = { ...sDirect };
    let v = 0;
    for (let i = 0; i < k; i++) {
      for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) {
        v += c * muscleValue(m, local[m], localD[m]);
        v -= c * 0.25 * (1 - scores[m].rec);
        local[m] += c;
        if (c >= 0.75) localD[m] += 1;
      }
    }
    return v * exMult(ex);
  };

  interface Item {
    ex: Exercise;
    sets: number;
    /** Begründung für Zusatzsätze (4./5. Satz) */
    why4?: string;
  }
  // Zusatzsätze (4./5.) nur gezielt (Modellregel, s. Pelland 2025: mehr Wochensätze → mehr Wachstum, aber abnehmend;
  // kein belegtes Optimum pro Übung): Standard 3 Sätze; ein weiterer nur, wenn der Muskel zu deinen Top-2-Prioritäten zählt
  // (bis ~110 % Wochenziel) oder ihm im 7-Tage-Fenster sonst noch Sätze fehlen.
  const isTop2 = (m: MuscleId) => isTopPriority(MUSCLE[m].group, data.profile);
  const extraBlock = (m: MuscleId): string | null => {
    if (o.noExtra?.has(m)) return 'Wochenziel wird im 7-Tage-Fenster schon mit 3 Sätzen je Übung erreicht';
    const have = (carry[m] ?? 0) + sSets[m];
    const lim = scores[m].target * (isTop2(m) ? 1.1 : 1);
    return have >= lim ? `Wochenziel erreicht (${fmtNum(have)}/${fmtNum(scores[m].target)})` : null;
  };
  const items: Item[] = [];
  let used = 0;
  // Optimale Satzzahl: neue Übungen starten mit 3 Arbeitssätzen (2 nur im Zeitmodus),
  // weitere Sätze werden nur ergänzt, solange der Grenznutzen hoch genug ist.
  const startSets = short || o.minutes < 50 ? 2 : 3;
  // Zeit je Satz/Wechsel: Modell × persönlicher Tempo-Faktor, schrittweise ersetzt durch deine gemessenen Zeiten (engine/timing)
  const TE = timeEstimator(data);

  // ── Grundabdeckung bei seltenen Terminen (Modellregel): Ist heute der einzige sichere Termin im 7-Tage-Fenster,
  // bekommen Ziehen, Drücken, Quadrizeps und Beinbeuger zuerst je eine Übung mit 2 Sätzen – sofern der Muskel erholt ist,
  // sein Wochenziel noch offen ist und die Übung ins Zeitbudget passt. Danach verteilt die normale Bewertung
  // (Priorität × Bedarf pro Minute) die restliche Zeit, v. a. auf deine Prioritäten. Nichts wird über das Budget hinaus erzwungen.
  const covered: string[] = [];
  const missing: { label: string; why: string; min?: number }[] = [];
  // Sehr kurze Einheiten (< 45 min): Grundabdeckung nutzt höchstens ~60 % der Zeit, damit deine Top-Prioritäten nicht ganz fehlen
  const coverBudget = o.minutes < 45 ? budget * 0.6 : budget;
  if (o.coverage && !o.home) {
    const BASIC: { label: string; muscles: MuscleId[]; hit: (e: Exercise) => boolean }[] = [
      { label: 'Ziehen', muscles: ['lats', 'upperBack'], hit: (e) => (e.muscles.lats ?? 0) >= 0.75 || (e.muscles.upperBack ?? 0) >= 0.75 },
      { label: 'Drücken', muscles: ['chest'], hit: (e) => (e.muscles.chest ?? 0) >= 0.5 },
      { label: 'Quadrizeps', muscles: ['quads'], hit: (e) => (e.muscles.quads ?? 0) >= 0.75 },
      { label: 'Beinbeuger', muscles: ['hamstrings'], hit: (e) => (e.muscles.hamstrings ?? 0) >= 0.75 },
    ];
    const groupValue = (g: (typeof BASIC)[number]) => Math.max(...g.muscles.map((m) => scores[m].prio * Math.max(0.1, scores[m].need)));
    for (const g of [...BASIC].sort((a, b) => groupValue(b) - groupValue(a))) {
      if (items.some((i) => g.hit(i.ex))) {
        covered.push(g.label);
        continue;
      }
      const rec = Math.min(...g.muscles.map((m) => scores[m].rec));
      if (rec < 0.35) {
        missing.push({ label: g.label, why: 'noch ermüdet' });
        continue;
      }
      if (g.muscles.every((m) => (carry[m] ?? 0) >= scores[m].target)) {
        covered.push(g.label);
        continue;
      }
      const n = 2;
      let pick: { ex: Exercise; t: number; r: number } | null = null;
      let cheapest = Infinity;
      for (const ex of candidates) {
        if (!g.hit(ex) || items.some((i) => i.ex.id === ex.id || (i.ex.primary === ex.primary && familyOf(i.ex) === familyOf(ex)))) continue;
        if (capRoom(ex) < n) continue;
        const t = n * TE.perSet(ex, { short }) + TE.setup(ex);
        cheapest = Math.min(cheapest, t);
        if (used + t > coverBudget) continue;
        const r = valueOfSets(ex, n) / t;
        if (!pick || r > pick.r) pick = { ex, t, r };
      }
      if (!pick) {
        missing.push(cheapest === Infinity ? { label: g.label, why: 'keine passende Übung verfügbar (gesperrt/pausiert/Beschwerden)' } : { label: g.label, why: 'passt nicht ins Zeitbudget', min: Math.max(1, Math.ceil(used + cheapest - coverBudget)) });
        continue;
      }
      items.push({ ex: pick.ex, sets: n });
      used += pick.t;
      for (const [m, c] of Object.entries(pick.ex.muscles) as [MuscleId, number][]) {
        sSets[m] += n * c;
        if (c >= 0.75) sDirect[m] += n;
      }
      covered.push(g.label);
    }
  }

  for (let iter = 0; iter < 60; iter++) {
    let best: { ratio: number; apply: () => void } | null = null;
    for (const it of items) {
      // Max. 4 Sätze pro Übung. 5 nur bei Seitheben und Waden: kleine, wenig ermüdende Muskeln ohne sinnvolle andere Bewegung.
      // Bei allen anderen Muskeln kommt stattdessen eine ergänzende 2. Übung (andere Bewegung) dazu.
      const fiveOk = !it.ex.compound && !short && !isFull && (familyOf(it.ex) === 'lateral' || it.ex.pattern === 'calfRaise');
      if (it.sets >= (fiveOk ? maxSets + 1 : maxSets)) continue;
      if (it.sets >= 3 && extraBlock(it.ex.primary)) continue;
      if (capRoom(it.ex) < 1) continue;
      const t = TE.perSet(it.ex, { short });
      if (used + t > budget) continue;
      const v = valueOfSets(it.ex, 1);
      if (v < MIN_SET_VALUE) continue;
      const ratio = v / t;
      if (!best || ratio > best.ratio)
        best = {
          ratio,
          apply: () => {
            if (it.sets >= 3) {
              const m = it.ex.primary;
              it.why4 = isTop2(m)
                ? `${it.sets + 1}. Satz: ${MUSCLE[m].label} ist ${prioText(MUSCLE[m].group, data.profile)} und liegt im 7-Tage-Fenster bei ${fmtNum((carry[m] ?? 0) + sSets[m])}/${fmtNum(scores[m].target)} Sätzen.`
                : `${it.sets + 1}. Satz: ${MUSCLE[m].label} fehlen im 7-Tage-Fenster sonst noch Sätze (${fmtNum((carry[m] ?? 0) + sSets[m])}/${fmtNum(scores[m].target)}).`;
            }
            it.sets += 1;
            used += t;
            for (const [m, c] of Object.entries(it.ex.muscles) as [MuscleId, number][]) {
              sSets[m] += c;
              if (c >= 0.75) sDirect[m] += 1;
            }
          },
        };
    }
    if (items.length < MAX_EXERCISES) {
      for (const ex of candidates) {
        if (items.some((i) => i.ex.id === ex.id)) continue;
        const samePrimary = items.filter((i) => i.ex.primary === ex.primary);
        if (samePrimary.length >= 2) continue;
        if (samePrimary.length === 1 && samePrimary[0].sets < 3) continue;
        // keine fast identische Variante (z. B. Seitheben Kabel + Kurzhantel, zwei Ruder-Varianten)
        if (samePrimary.some((i) => familyOf(i.ex) === familyOf(ex))) continue;
        // nur so viele Startsätze, wie unter der Obergrenze pro Muskel noch Platz ist (mind. 2, sonst lohnt die Übung nicht)
        // Schwerpunkt-Modus: keine Übung, deren Zielmuskel sein Wochenziel schon erreicht hat (z. B. enge Liegestütze bei zu viel Trizeps)
        if (o.focusMuscles && Math.max(carry[ex.primary] ?? 0, states[ex.primary].vol7) >= scores[ex.primary].target) continue;
        let nNew = Math.min(startSets, capRoom(ex));
        // Ausdrücklich gewählter Schwerpunkt (ohne Gym): fehlen dem Muskel nur noch 1–2 Sätze zum Wochenziel,
        // plant die App genau so viele – statt gar nichts oder zu viel
        if (o.focusMuscles) {
          const rem = scores[ex.primary].target - Math.max(carry[ex.primary] ?? 0, states[ex.primary].vol7) - sSets[ex.primary];
          if (rem >= 0.5 && rem < nNew) nNew = Math.max(1, Math.round(rem));
        }
        if (nNew < (o.focusMuscles ? 1 : 2)) continue;
        const t = nNew * TE.perSet(ex, { short }) + TE.setup(ex);
        if (used + t > budget) continue;
        const v = valueOfSets(ex, nNew);
        if (v / nNew < MIN_SET_VALUE) continue;
        // Bevorzugt Abwechslung bei zweiter Übung für denselben Muskel (andere Dehnungsposition)
        const varietyBonus =
          samePrimary.length === 1 && (samePrimary[0].ex.region && ex.region && samePrimary[0].ex.region !== ex.region ? true : samePrimary[0].ex.stretch !== ex.stretch || samePrimary[0].ex.compound !== ex.compound)
            ? samePrimary[0].ex.region !== ex.region && ex.region
              ? 1.12
              : 1.08
            : 1;
        // Ganzkörper: erste Übung einer noch fehlenden Muskelgruppe bevorzugen (Abdeckung vor Tiefe; Beine ab 45 min) – Modellregel
        const grp = GROUP_OF[ex.primary];
        // Top-Prioritäten (z. B. Bizeps/Trizeps, falls so gewählt) bekommen eine eigene Übung bevorzugt, auch wenn Zugübungen sie schon indirekt treffen
        const top2 = (m: MuscleId) => isTopPriority(MUSCLE[m].group, data.profile);
        const COVER: Record<string, number> = { chest: 1.6, back: 1.6, legs: o.minutes >= 45 ? 1.6 : 1, biceps: top2('biceps') ? 1.9 : 1.4, triceps: top2('triceps') ? 1.9 : 1.4, shoulders: o.minutes >= 60 ? 1.2 : 1 };
        const coverage = isFull && grp && !items.some((i) => GROUP_OF[i.ex.primary] === grp) ? COVER[grp] ?? 1 : 1;
        const ratio = (v / t) * varietyBonus * coverage;
        if (!best || ratio > best.ratio)
          best = {
            ratio,
            apply: () => {
              items.push({ ex, sets: nNew });
              used += t;
              for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) {
                sSets[m] += nNew * c;
                if (c >= 0.75) sDirect[m] += nNew;
              }
            },
          };
      }
    }
    if (!best) break;
    best.apply();
  }

  // Progression & Feinjustierung
  const reasonsPre: string[] = [];
  if (eased.length)
    reasonsPre.push(
      `Übermorgen ${pre2.acts.map((x) => `${ACTIVITY_TYPES[x.type as keyof typeof ACTIVITY_TYPES]?.label ?? x.type}${x.planned ? ' (geplant)' : ''}`).join(', ')}: ${eased.map((m) => MUSCLE[m].short).join(', ')} heute nur moderat, damit du dort nicht mit müden Muskeln startest.`,
    );
  if (spared.length)
    reasonsPre.push(
      `Morgen ${upcoming.map((x) => `${ACTIVITY_TYPES[x.type as keyof typeof ACTIVITY_TYPES]?.label ?? x.type}${x.planned ? ' (geplant)' : ''}`).join(', ')}: ${spared.map((m) => MUSCLE[m].short).join(', ')} heute bewusst wenig, damit sie dafür frisch sind.`,
    );
  const planned: PlannedExercise[] = items.map((it) => {
    const st = states[it.ex.primary];
    const tgt = scores[it.ex.primary].target;
    // Trainingsstil der Übung (bestätigte RIR-Angaben, neuere stärker gewichtet) bestimmt das Ziel-RIR
    const style = styleTarget(it.ex, it.ex.targetRir, exerciseStyle(it.ex.id, data.sessions));
    const advice = adviseExercise(
      it.ex,
      data.sessions,
      {
        settings: data.settings,
        checkIns: data.checkIns,
        volumeRatio: tgt ? st.vol7 / tgt : undefined,
      },
      undefined,
      undefined,
      style.targetRir,
    );
    // Keine Doppel-Entlastung: wurde das Wochenvolumen dieses Muskels in den letzten 14 Tagen schon gesenkt,
    // entfällt der zusätzliche −1 Satz der Übungs-Entlastung (Gewicht/RIR-Anpassung bleibt).
    const va = data.volumeAdjust?.[it.ex.primary];
    const volCut = !!va?.changedOn && (va.change ?? 0) < 0 && diffDays(o.today ?? dateKey(at), va.changedOn) <= 14;
    const setDelta = volCut && advice.setDelta < 0 ? 0 : advice.setDelta;
    const sets = Math.max(2, it.sets + setDelta);
    const pm = it.ex.primary;
    const capTxt = sessionCapOf(pm);
    const setsReason = MUSCLE[pm].indirectOnly
      ? `${sets} Arbeitssätze: Mehrgelenksübung, deckt ${Object.keys(it.ex.muscles).length} Muskeln ab.`
      : `${sets} Arbeitssätze geplant. Begründung: ${MUSCLE[pm].label} steht bei ${fmtNum(st.vol7)}/${fmtNum(tgt)} Sätzen in 7 Tagen, heute plant die App ${fmtNum(sDirect[pm])} direkte Sätze dafür${sSets[pm] - sDirect[pm] >= 0.5 ? ` (+~${fmtNum(sSets[pm] - sDirect[pm])} indirekt aus anderen Übungen)` : ''}. Pro Einheit höchstens ~${capTxt} direkte Sätze für diesen Muskel – Modellregel, weil der Zusatznutzen pro Satz abnimmt (Pelland 2026); die genaue Grenze ist individuell.${sets >= 4 && it.why4 ? ` ${it.why4}` : sets <= 3 && it.sets <= 3 ? ' Standard 3 Sätze: ein 4. Satz nur bei Top-Priorität oder wenn dem Muskel sonst Wochensätze fehlen (Modellregel).' : ''}${setDelta < 0 ? ' −1 Satz wegen Stagnation/Ermüdung (Modellregel).' : volCut && advice.setDelta < 0 ? ' Kein zusätzlicher Satz weniger: das Wochenvolumen wurde kürzlich schon gesenkt.' : ''}`;
    const targetRir = style.targetRir + radj.rir + advice.rirDelta;
    const sc = scores[it.ex.primary];
    const parts: string[] = [];
    if (!MUSCLE[it.ex.primary].indirectOnly) {
      const pt = prioText(MUSCLE[it.ex.primary].group, data.profile);
      parts.push(`${MUSCLE[it.ex.primary].label}: ${pt ? `${pt}, ` : ''}7 Tage ${fmtNum(st.vol7)}/${fmtNum(sc.target)} Sätze, ${recoveryInfo(st, at, view).short}`);
    } else {
      parts.push(`Mehrgelenkig: trainiert ${Object.keys(it.ex.muscles).map((m) => MUSCLE[m as MuscleId].short).join(', ')}`);
    }
    if (it.ex.stretch === 2) parts.push('hohe Belastung in gedehnter Position');
    if (it.ex.compound && !MUSCLE[it.ex.primary].indirectOnly) parts.push('deckt mehrere Muskeln effizient ab');
    if (sc.neglect > 0.2) parts.push(`seit ${sc.daysSince == null ? 'langem' : Math.round(sc.daysSince) + ' Tagen'} kein direkter Reiz`);
    // Kurze, verständliche Begründung „Warum genau diese Übung?“
    const mates = items.filter((x) => x.ex.primary === it.ex.primary);
    const pos = mates.indexOf(it);
    const rankTxt = prioText(MUSCLE[pm].group, data.profile);
    const whyParts: string[] = [];
    if (MUSCLE[pm].indirectOnly) whyParts.push('Mehrgelenksübung, die mehrere Muskeln gleichzeitig trifft.');
    else if (pos === 1) {
      const other = mates[0].ex;
      const diff = other.compound !== it.ex.compound ? (it.ex.compound ? 'schwere Grundübung' : 'Isolation nach der Grundübung') : it.ex.stretch !== other.stretch ? (it.ex.stretch > other.stretch ? 'mehr Dehnung' : 'anderer Kraftverlauf') : 'anderer Winkel';
      whyParts.push(`2. Übung für ${MUSCLE[pm].label} (${rankTxt}): ergänzt ${other.name} – ${diff}. So kommt der Muskel heute auf ~${fmtNum(sSets[pm])} Sätze, ohne eine Übung zu überladen.`);
    } else if (it.ex.compound) {
      const sec = Object.entries(it.ex.muscles).filter(([m, c]) => m !== pm && (c ?? 0) >= 0.5).map(([m]) => MUSCLE[m as MuscleId].short);
      whyParts.push(`${MUSCLE[pm].label} (${rankTxt})${sec.length ? ` + nebenbei ${sec.join(', ')}` : ''} – viel Reiz pro Minute.`);
    } else whyParts.push(`Gezielt für ${MUSCLE[pm].label} (${rankTxt}, diese Woche ${fmtNum(st.vol7)}/${fmtNum(tgt)} Sätze).`);
    if (it.ex.benefit) whyParts.push(it.ex.benefit);
    if (regionFactor(it.ex) > 1 && it.ex.region) {
      const dd = regionDays(pm, it.ex.region);
      whyParts.push(`Rotation: ${REGION_LABEL[`${pm}:${it.ex.region}`] ?? it.ex.region} ${dd >= 99 ? 'kam zuletzt nicht dran' : `zuletzt vor ${Math.round(dd)} Tagen`} – Abwechslung über die Woche trifft alle Bereiche des Muskels.`);
    }
    const mi = missed.get(it.ex.id);
    if (mi) whyParts.push(`Nachholen: am ${fmtDate(mi.date)} im Training entfernt (${mi.sets} Sätze nicht gemacht).`);
    if (sc.neglect > 0.2) whyParts.push(`Seit ${sc.daysSince == null ? 'langem' : Math.round(sc.daysSince) + ' Tagen'} kein direkter Reiz – wird nachgeholt.`);
    else if (history.has(it.ex.id)) whyParts.push('Bekannte Übung – dein Fortschritt bleibt direkt vergleichbar.');
    if (advice.rangeNote) whyParts.push(advice.rangeNote);
    if (style.note) whyParts.push(style.note);
    return {
      why: whyParts.join(' '),
      exerciseId: it.ex.id,
      sets,
      repMin: it.ex.repMin,
      // gleicher Zielbereich wie in der Steigerungsregel (bei großem Gewichtssprung erweitert und begründet)
      repMax: advice.repMax ?? it.ex.repMax,
      targetRir,
      restSec: it.ex.restSec,
      recWeight: advice.weight,
      advice,
      reason: parts.join(' · '),
      setsReason,
      minutes: sets * TE.perSet(it.ex, { short }) + TE.setup(it.ex),
    };
  });

  // Reihenfolge
  const exById = new Map(data.exercises.map((e) => [e.id, e]));
  // Stabilität: Position der Übung in ihrer letzten Einheit (0 = vorn, 1 = hinten). Ein kleiner Zuschlag hält sie an
  // ähnlicher Stelle – nur bei fast gleichem Rang, Prioritäten bleiben vorn. So sind „letztes Mal“-Vergleiche fairer,
  // weil die Vorermüdung ähnlich ist.
  const lastPos = new Map<string, number>();
  for (const ses of [...data.sessions].filter((x) => x.status === 'done' && x.startedAt < at).sort((a, b) => b.startedAt - a.startedAt)) {
    const doneEx = ses.exercises.filter((e) => e.sets.some((x) => x.done));
    doneEx.forEach((e, i) => {
      if (!lastPos.has(e.exerciseId)) lastPos.set(e.exerciseId, doneEx.length > 1 ? i / (doneEx.length - 1) : 0.5);
    });
  }
  const STABILITY = data.settings.stableOrder === false ? 0 : ORDER_TUNING.stability;
  const orderKey = (p: PlannedExercise) => {
    const ex = exById.get(p.exerciseId)!;
    const pw = priorityWeight(ex.primary, data.profile);
    const last = ex.primary === 'abs' || ex.primary === 'calves' ? -2 : 0;
    const stay = -STABILITY * (lastPos.get(p.exerciseId) ?? 0.5);
    if (data.settings.orderMode === 'compound') return (ex.compound ? 2 : 0) + pw + last + stay;
    // Prioritäts-Modus: Prioritätsmuskeln zuerst; schwere Mehrgelenksübungen für Beine trotzdem früh,
    // um sie nicht im ermüdeten Zustand auszuführen.
    return pw + (ex.compound ? 0.12 : 0) + (ex.fatigue >= 3 ? 0.2 : 0) + last + stay;
  };
  planned.sort((a, b) => orderKey(b) - orderKey(a));
  if (data.settings.orderMode !== 'compound' && planned.length >= 3)
    reasonsPre.push(
      allEqualPriority(data.profile)
        ? 'Reihenfolge: alle Muskelgruppen sind dir gleich wichtig – Mehrgelenksübungen und schwere Beinübungen zuerst, solange du frisch bist; Isolation danach, Bauch/Waden zum Schluss.'
        : `Reihenfolge: deine Prioritäten zuerst (${topGroupsLabel(data.profile)}), solange du frisch bist; schwere Beinübungen vor kleinen Isolationsübungen, damit sie nicht ermüdet ausgeführt werden; Bauch/Waden zum Schluss.`,
    );

  // Supersätze im Zeitmodus
  if (short) {
    const pairs: [MuscleId, MuscleId, string][] = [
      ['biceps', 'triceps', 'A'],
      ['sideDelts', 'rearDelts', 'B'],
    ];
    for (const [a, b, label] of pairs) {
      const pa = planned.find((p) => !p.superset && exById.get(p.exerciseId)!.primary === a && !exById.get(p.exerciseId)!.compound);
      const pb = planned.find((p) => !p.superset && exById.get(p.exerciseId)!.primary === b && !exById.get(p.exerciseId)!.compound);
      if (pa && pb) {
        pa.superset = label;
        pb.superset = label;
        // nebeneinander anordnen
        planned.splice(planned.indexOf(pb), 1);
        planned.splice(planned.indexOf(pa) + 1, 0, pb);
      }
    }
  }

  // Ohne Check-in ist die Erholungsschätzung unsicherer → bei nicht sicher erholten Muskeln 1 Satz weniger (Modellregel)
  if (isToday && !data.checkIns[o.date]) {
    const cautious: string[] = [];
    for (const p of planned) {
      const ex = data.exercises.find((e) => e.id === p.exerciseId);
      if (!ex || MUSCLE[ex.primary].indirectOnly) continue;
      const st = states[ex.primary];
      if (st.lastAny != null && st.fatigueEff >= F_GREEN && p.sets > 2) {
        p.sets -= 1;
        p.minutes -= TE.perSet(ex, { short });
        cautious.push(`${ex.name} (${MUSCLE[ex.primary].short} ${recoveryInfo(st, at, view).short})`);
      }
    }
    if (cautious.length)
      reasonsPre.push(`Ohne Check-in vorsichtiger (größere Unsicherheit): je 1 Satz weniger bei ${cautious.join(', ')}. Mit Check-in ohne Muskelkater entfällt das – und die ersten Sätze entscheiden über Anpassungen.`);
  }
  for (const u of upgraded)
    if (planned.some((x) => x.exerciseId === u.to.id))
      reasonsPre.push(`${u.from.name} ist ausgereizt (alle Sätze am oberen Ende mit dem schwersten möglichen Gewicht) → jetzt „${u.to.name}“ mit eigenem Verlauf.`);
  if (painSkipped.length) reasonsPre.push(`Beschwerden (${(pain ?? []).map((j) => JOINT_LABEL[j]).join(', ')}): heute nicht eingeplant – ${[...new Set(painSkipped)].slice(0, 6).join(', ')}. Stattdessen schonendere Alternativen, wo es welche gibt.`);
  // Satzsummen je Muskel aus den endgültigen Übungen (Begründung = tatsächliche Planung)
  for (const m of MUSCLE_IDS) sSets[m] = 0;
  for (const p of planned) {
    const ex = data.exercises.find((e) => e.id === p.exerciseId);
    if (ex) for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) sSets[m] += c * p.sets;
  }

  // Entscheidungen je Muskel
  const decisions: MuscleDecision[] = [];
  const nextLabel = o.nextDates.length ? relDayLabel(o.nextDates[0], todayKey) : null;
  for (const m of MUSCLE_IDS) {
    if (MUSCLE[m].indirectOnly) continue;
    const st = states[m];
    const sc = scores[m];
    const sets = +sSets[m].toFixed(1);
    let status: MuscleDecision['status'] = 'skipped';
    let reason = '';
    if (sets >= 1) {
      status = sets >= 4 ? 'focus' : 'included';
      const bits = [`${fmtNum(sets)} Sätze geplant`, `7 Tage: ${fmtNum(st.vol7)}/${fmtNum(sc.target)}`, `${recoveryInfo(st, at, view).short} (${recoveryInfo(st, at, view).basis})`];
      if (sc.neglect > 0.2) bits.push('Ausgleich: länger kein direkter Reiz');
      reason = bits.join(' · ');
    } else if (o.focusMuscles && !o.focusMuscles.includes(m)) {
      reason = 'Heute nicht gewählt (Schwerpunkt beim Training ohne Gym) – wird an den nächsten Tagen eingeplant.';
    } else if (sc.rec < 0.35) {
      const act = (data.activities ?? []).filter((a) => activityCounts(a, o.today ?? dateKey()) && at - parseKey(a.date).getTime() < 48 * HOUR && at >= parseKey(a.date).getTime() && (activityMuscles(a)[m] ?? 0) >= 0.5);
      reason = `Noch ermüdet (${recoveryInfo(st, at, view).label}, Modellschätzung${act.length ? `, u. a. durch ${act.map((a) => ACTIVITY_TYPES[a.type as keyof typeof ACTIVITY_TYPES]?.label ?? a.type).join(', ')}` : st.lastAny ? `, letzter Reiz ${dateKey(at) > dateKey(view) ? `${Math.round((at - st.lastAny) / HOUR)} h vor dem Termin` : `vor ${Math.round((at - st.lastAny) / HOUR)} h`}` : ''}) – voraussichtlich bereit ${relDayLabel(dateKey(st.readyAt), todayKey).replace(/\.$/, '')}.`;
    } else if ((tpl.mask[m] ?? 0) === 0) {
      reason = `Nicht Teil von „${tpl.label}“${nextLabel ? ` – nächste Gelegenheit: ${nextLabel}` : ''}.`;
    } else if (o.focusMuscles && Math.max(carry[m] ?? 0, st.vol7) >= sc.target) {
      reason = `Wochenziel schon erreicht (${fmtNum(Math.max(carry[m] ?? 0, st.vol7))}/${fmtNum(sc.target)} Sätze in 7 Tagen) – weitere Sätze bringen diese Woche kaum zusätzlichen Reiz.`;
    } else if ((carry[m] ?? 0) >= sc.target) {
      reason = `Wochenziel bis zum nächsten Termin abgedeckt (${fmtNum(carry[m] ?? 0)}/${fmtNum(sc.target)} Sätze im 7-Tage-Fenster).`;
    } else if (budget - used >= 8) {
      // Es war noch Zeit übrig – dann war nicht die Zeit der Grund, sondern der geringe Zusatznutzen heute
      reason =
        sc.rec < 0.75
          ? `Noch nicht ganz erholt (${recoveryInfo(st, at, view).label}) – heute wenig Zusatznutzen${nextLabel ? `, nächste Gelegenheit: ${nextLabel}` : ''}.`
          : (carry[m] ?? 0) >= sc.target * 0.8
            ? `Wochenziel fast erreicht (${fmtNum(carry[m] ?? 0)}/${fmtNum(sc.target)} Sätze im 7-Tage-Fenster) – heute nicht nötig.`
            : `Heute geringer Zusatznutzen gegenüber den geplanten Muskeln${nextLabel ? ` – nächste Gelegenheit: ${nextLabel}` : ''}.`;
    } else {
      reason = 'Aus Zeitgründen nachrangig (geringerer Nutzen pro Minute).';
    }
    decisions.push({ muscle: m, status, sets, score: sc.score, recovery: st.recovery, vol7: st.vol7, target: sc.target, reason });
  }

  // Individuelle Pausen aus deinem Verlauf (learnedRest): länger, wenn die Wdh. trotz eingehaltener Pause stark fallen,
  // kürzer, wenn du regelmäßig kürzer pausierst und die Wdh. hältst. Versagen allein ist kein Grund (keine Doppelzählung
  // mit der Satzpause); freie Zeit macht eine Verlängerung nur möglich, sie ist nicht der Grund.
  const reasons: string[] = [...reasonsPre];
  let slack = budget - planned.reduce((a, p) => a + p.minutes, 0);
  for (const p of planned) {
    const ex = data.exercises.find((e) => e.id === p.exerciseId);
    if (!ex || p.superset) continue;
    const lr = learnedRest(ex, data.sessions);
    const extra = lr.sec - p.restSec;
    if (!extra || !lr.reason) continue;
    const cost = (p.sets * extra) / 60;
    if (extra > 0 && cost > slack) {
      reasons.push(`${ex.name}: längere Pausen wären sinnvoll (${lr.reason.split(' – ')[0]}), passen aber nicht ins Zeitbudget.`);
      continue;
    }
    const before = p.restSec;
    p.restSec = lr.sec;
    p.minutes += cost;
    slack -= cost;
    const txt = `Pause ${Math.floor(p.restSec / 60)}:${String(p.restSec % 60).padStart(2, '0')} statt ${Math.floor(before / 60)}:${String(before % 60).padStart(2, '0')} min: ${lr.reason}`;
    p.why = `${p.why} ${txt}`;
    reasons.push(`${ex.name}: ${txt}`);
  }
  const estMinutes = Math.round(WARMUP_MIN + planned.reduce((a, p) => a + p.minutes, 0));
  if (radj.note) reasons.push(radj.note);
  if (short) reasons.push('Zeitmodus: Arm- und Schulterisolation als Supersätze (Agonist/Antagonist), um Zeit zu sparen.');
  const value = Object.entries(sSets).reduce((a, [m, s]) => a + scores[m as MuscleId].score * Math.log1p(s / 2), 0);

  let coverageNote: string | undefined;
  if (o.coverage && !o.home) {
    const parts: string[] = [];
    if (covered.length) parts.push(`Grundabdeckung (einziger sicherer Termin in 7 Tagen): ${covered.join(', ')} zuerst eingeplant, danach deine Prioritäten.`);
    const noTime = missing.filter((x) => x.why === 'passt nicht ins Zeitbudget');
    if (noTime.length)
      parts.push(`Abstrich: ${noTime.map((x) => x.label).join(', ').replace(/, ([^,]*)$/, ' und $1')} ${noTime.length > 1 ? 'passen' : 'passt'} heute nicht in ${fmtMin(o.minutes)} (~${Math.max(...noTime.map((x) => x.min ?? 0))} min mehr nötig${o.minutes < 45 ? '; bei unter 45 min bekommt die Grundabdeckung nur ~60 % der Zeit, damit deine Prioritäten nicht ganz fehlen' : ''}) – kommt beim nächsten Termin zuerst dran.`);
    for (const x of missing.filter((y) => y.why !== 'passt nicht ins Zeitbudget')) parts.push(`${x.label}: ${x.why}.`);
    const top = (['biceps', 'triceps'] as const).filter((g) => isTopPriority(g, data.profile)) as MuscleId[];
    const armsIndirect = top.filter((m) => planned.every((p) => (data.exercises.find((e) => e.id === p.exerciseId)?.muscles[m] ?? 0) < 0.75));
    if (armsIndirect.length && covered.length) parts.push(`${armsIndirect.map((m) => MUSCLE[m].label).join(' und ')} heute nur indirekt – die Zeit reicht nach der Grundabdeckung nicht für eine eigene Übung.`);
    coverageNote = parts.join(' ');
    if (coverageNote) reasons.unshift(coverageNote);
  }

  return {
    date: o.date,
    at,
    templateId,
    label: tpl.label,
    minutes: o.minutes,
    estMinutes,
    exercises: planned,
    decisions,
    reasons,
    tentative: o.tentative,
    readiness,
    value,
    rest: planned.length === 0,
    home: o.home,
    coverageNote,
    coverage: o.coverage ? { covered, missing: missing.map((x) => x.label) } : undefined,
  };
}

/**
 * Schwerpunkt einer „Ganzkörper“-Einheit, wenn sie tatsächlich fast nur eine Körperregion trifft
 * (z. B. Oberkörper vom Vortag noch belastet → nur Beine & Bauch). Basis: Arbeitssätze nach Zielmuskel.
 */
export function sessionFocus(label: string, exercises: { exerciseId: string; sets: number }[], all: Exercise[]): string | undefined {
  if (!/Ganzkörper/.test(label)) return undefined;
  const map = new Map(all.map((e) => [e.id, e]));
  let legs = 0, abs = 0, arms = 0, upper = 0;
  for (const pe of exercises) {
    const m = map.get(pe.exerciseId)?.primary;
    if (!m) continue;
    if (m === 'abs') abs += pe.sets;
    else if (['quads', 'hamstrings', 'glutes', 'calves'].includes(m)) legs += pe.sets;
    else {
      upper += pe.sets;
      if (['biceps', 'triceps', 'sideDelts', 'rearDelts', 'forearms'].includes(m)) arms += pe.sets;
    }
  }
  const total = legs + abs + upper;
  if (total < 2) return undefined;
  let f: string | undefined;
  if ((legs + abs) / total >= 0.8) f = legs && abs ? 'Beine & Bauch' : legs ? 'Beine' : 'Bauch';
  else if (upper / total >= 0.85) f = arms / upper >= 0.7 ? 'Arme & Schultern' : 'Oberkörper';
  return f && !label.includes(f) ? f : undefined;
}

// ───────────────────────── Strategie ─────────────────────────

export function chooseStrategy(dates: string[], uncertain: boolean): Strategy {
  const n = dates.length;
  if (uncertain)
    return {
      id: 'full',
      label: 'Ganzkörper',
      reason: 'Nächster Termin unbekannt → heute möglichst viele wichtige Muskelgruppen abdecken.',
      templates: ['full'],
    };
  if (n <= 1)
    return {
      id: 'full',
      label: 'Ganzkörper',
      reason: n === 1 ? 'Nur eine Einheit in den nächsten Tagen → Ganzkörper, damit jeder Muskel einen Reiz erhält.' : 'Keine Einheit geplant.',
      templates: ['full'],
    };
  const gaps = dates.slice(1).map((d, i) => diffDays(d, dates[i]));
  const consecutive = gaps.filter((g) => g === 1).length;
  if (n === 2) {
    if (consecutive === 1)
      return {
        id: 'hybrid2',
        label: 'Hybrid: Push+Beine / Pull+Beinbeuger',
        reason: 'Zwei Tage hintereinander → Muskelgruppen so aufteilen, dass am zweiten Tag keine ermüdeten Muskeln erneut belastet werden.',
        templates: ['pushLegs', 'pullLegs', 'upper', 'lowerPlus'],
      };
    return {
      id: 'fbAB',
      label: 'Ganzkörper A/B',
      reason: 'Zwei Einheiten mit Pause dazwischen → zweimal Ganzkörper mit wechselnden Schwerpunkten (Frequenz 2× pro Muskel).',
      templates: ['fbA', 'fbB'],
    };
  }
  if (n === 3) {
    if (consecutive === 2)
      return {
        id: 'ppl',
        label: 'Push / Pull / Legs+',
        reason: 'Drei Tage am Stück → PPL+ minimiert Überschneidungen ermüdeter Muskeln; „+“ ergänzt Arme und seitliche Schulter.',
        templates: ['push', 'pull', 'legsPlus'],
      };
    if (consecutive === 1)
      return {
        id: 'ulHybrid',
        label: 'Oberkörper/Unterkörper-Hybrid',
        reason: 'Drei Einheiten, zwei davon direkt hintereinander → Ober-/Unterkörper an den Folgetagen, Ganzkörper am freien Tag.',
        templates: ['upper', 'lowerPlus', 'fbA', 'fbB'],
      };
    return {
      id: 'fbABC',
      label: 'Ganzkörper A/B/C',
      reason: 'Drei Einheiten mit Ruhetagen → Ganzkörper mit rotierenden Schwerpunkten, hohe Frequenz für Prioritätsmuskeln.',
      templates: ['fbA', 'fbB', 'fbC'],
    };
  }
  if (consecutive === 0)
    return {
      id: 'ulSpread',
      label: 'Oberkörper/Unterkörper im Wechsel',
      reason: `${n} Einheiten mit Ruhetagen dazwischen → Ober- und Unterkörper im Wechsel, ergänzt um Ganzkörper; jeder Muskel ~2× pro Woche.`,
      templates: ['upper', 'lowerPlus', 'fbA', 'fbB'],
    };
  return {
    id: 'flex',
    label: 'Flexibel (PPL+ / OK-UK)',
    reason: 'Viele verfügbare Tage → Auswahl der jeweils passendsten Einheit nach Erholung und Volumenbedarf.',
    templates: ['push', 'pull', 'legsPlus', 'upper', 'lowerPlus'],
  };
}

// ───────────────────────── Tage wählen ─────────────────────────

function pickSpread(cands: string[], fixed: string[], k: number): string[] {
  if (k <= 0 || !cands.length) return [];
  const combos: string[][] = [];
  const rec = (start: number, acc: string[]) => {
    if (acc.length === k) return void combos.push([...acc]);
    for (let i = start; i < cands.length; i++) rec(i + 1, [...acc, cands[i]]);
  };
  rec(0, []);
  if (!combos.length) return cands.slice(0, k);
  let best = combos[0],
    bestScore = -Infinity;
  for (const c of combos) {
    const all = [...fixed, ...c].sort();
    const gaps = all.slice(1).map((d, i) => diffDays(d, all[i]));
    const minGap = gaps.length ? Math.min(...gaps) : 7;
    // größter Mindestabstand, dann frühere Tage bevorzugen
    const score = minGap * 10 - diffDays(c[0], cands[0]) * 0.5;
    if (score > bestScore) (bestScore = score), (best = c);
  }
  return best;
}

export interface PlanOpts {
  forceToday?: boolean;
  minutesToday?: number;
  home?: HomeMode;
}

function buildPlanImpl(data: AppData, now = Date.now(), opts: PlanOpts = {}): Plan {
  const today = dateKey(now);
  const doneSessions = data.sessions.filter((s) => s.status === 'done');
  // Laufendes Training zählt als heutige Einheit: die Folgetage rechnen mit seinen erledigten + noch offenen Sätzen
  const activeToday = data.sessions.find((s) => s.status === 'active' && s.date === today);
  // Für Limits und Frequenz zählt ein laufendes Training heute schon als Trainingstag (Datum einmal, auch nach dem Abschluss)
  const countedSessions = activeToday && !doneSessions.some((s) => s.date === today) ? [...doneSessions, activeToday] : doneSessions;
  const trainedToday = doneSessions.some((s) => s.date === today) || !!activeToday;
  const start = trainedToday && !opts.forceToday ? addDays(today, 1) : today;
  // Planungsfenster: die nächsten PLAN_DAYS Tage – kurz genug, um verlässlich zu sein; danach rollierend neu
  const horizon = Array.from({ length: PLAN_DAYS }, (_, i) => addDays(start, i));
  const horizon2: string[] = [];
  const notes: string[] = [];

  const availOf = (d: string) =>
    data.availability[d] ?? (data.settings.preferredDays.includes(weekdayOf(d)) ? 'maybe' : 'no');

  let dates: string[] = [];
  let dates2: string[] = [];
  const tentativeSet = new Set<string>();
  const { uncertain, weekCap } = data.planOptions;
  const lastDone = doneSessions.map((s) => s.date).sort().pop();

  // Tage mit großem Sporttermin (z. B. Skitag, auch geplant): kein zusätzliches Studio-Training an diesem Tag
  const sportDays = new Map<string, string>();
  for (const a of data.activities ?? [])
    if (a.date >= today && activityCounts(a, today) && activityLoad(a) >= 4)
      sportDays.set(a.date, `${ACTIVITY_TYPES[a.type as keyof typeof ACTIVITY_TYPES]?.label ?? 'Sport'}${a.planned ? ' (geplant)' : ''}`);
  const pickWindow = (win: string[], prevFixed: string[]) => {
    let ds = win.filter((d) => data.availability[d] === 'yes' && !sportDays.has(d));
    const explicitMaybe = win.filter((d) => data.availability[d] === 'maybe' && !sportDays.has(d));
    // „Vielleicht“-Tage füllen bis zur erwarteten Frequenz auf (vorläufig).
    // Ist gar nichts markiert, schlägt die App Standardtage vor.
    const target = Math.max(1, Math.round((data.settings.sessionsPerWeek * win.length) / 7));
    const nothingMarked = !ds.length && !explicitMaybe.length;
    if (ds.length < target && (explicitMaybe.length || nothingMarked)) {
      const cands = explicitMaybe.length ? explicitMaybe.filter((d) => !ds.includes(d)) : win.filter((d) => !ds.includes(d) && availOf(d) === 'maybe' && !sportDays.has(d));
      const extra = pickSpread(cands, [...ds, ...prevFixed], target - ds.length);
      extra.forEach((d) => tentativeSet.add(d));
      ds = [...ds, ...extra].sort();
    }
    return ds;
  };

  const restDays: Plan['restDays'] = [];
  for (const [d, label] of sportDays)
    if (d < addDays(today, PLAN_DAYS * 2) && data.availability[d] !== 'no')
      restDays.push({ date: d, kind: 'sport', reason: `${label}: an diesem Tag kein Studio-Training – zählt für die Ruhetag-Regel wie ein Trainingstag, aber nicht als Trainingsvolumen.` });
  // ───── Limits (gelten in allen Planungsarten, auch „unsicher“) ─────
  // max. maxConsecutive Trainingstage am Stück (inkl. bereits absolvierter Tage und schwerer Aktivitäten),
  // max. maxSessionsPerWeek Trainingstage in jedem rollierenden 7-Tage-Fenster. Gezählt werden Tage, nicht Einheiten:
  // eine zweite Einheit am selben Tag (z. B. „Noch Zeit?“) verlängert weder die Kette noch das Wochenlimit.
  const maxCons = Math.max(1, data.settings.maxConsecutive || 3);
  const doneDates = new Set([...countedSessions.map((s) => s.date), ...(data.activities ?? []).filter((a) => activityLoad(a) >= 4 && activityCounts(a, today)).map((a) => a.date)]);
  const sessionDates = [...new Set(countedSessions.map((s) => s.date))];
  const cap = Math.max(1, data.settings.maxSessionsPerWeek || 4);
  /** größte Zahl an Trainingstagen (absolviert + geplant) in irgendeinem 7-Tage-Fenster, das einen geplanten Tag enthält */
  const worstWindow = (pick: string[]) => {
    const all = [...new Set([...sessionDates, ...pick])];
    let worst = { n: 0, from: '', to: '' };
    // Fenster, die am geplanten Tag enden, zuerst – liest sich in der Begründung natürlicher („Freitag bis heute“)
    for (const d of pick)
      for (let k = 6; k >= 0; k--) {
        const from = addDays(d, -k);
        const to = addDays(from, 6);
        const n = all.filter((x) => x >= from && x <= to).length;
        if (n > worst.n) worst = { n, from, to };
      }
    return worst;
  };
  /** längste Kette von Trainingstagen um d (absolviert + gewählt + d) */
  const runAt = (d: string, chosen: string[]) => {
    const set = new Set([...chosen, ...doneDates, d]);
    let run = 1;
    for (let k = 1; set.has(addDays(d, -k)); k++) run++;
    for (let k = 1; set.has(addDays(d, k)); k++) run++;
    return run;
  };

  if (opts.forceToday) {
    dates = [today];
  } else if (uncertain) {
    // Unsichere Woche: nur der nächste mögliche Tag – aber nur, wenn er in die Limits passt
    // wie im normalen Modus: an Tagen mit großem Sporttermin (z. B. Skitag) kein zusätzliches Studio-Training
    const cands = horizon.filter((d) => availOf(d) !== 'no' && !sportDays.has(d));
    const first = cands.find((d) => runAt(d, []) <= maxCons && worstWindow([d]).n <= cap);
    if (first) dates = [first];
    for (const d of cands) {
      if (d === first || (first && d > first)) break;
      const run = runAt(d, []);
      const ww = worstWindow([d]);
      const t = d === today ? 'Heute' : relDayLabel(d, today).split(',')[0];
      restDays.push({
        date: d,
        kind: run > maxCons ? 'consecutive' : 'cap',
        reason: `Ruhetag: ${t} wäre ${run > maxCons ? `der ${run}. Trainingstag in Folge (Limit ${maxCons})` : `der ${ww.n}. Trainingstag innerhalb von 7 Tagen (Limit ${cap})`} – absolvierte Einheiten zählen mit.${first ? ` Nächster möglicher Tag: ${relDayLabel(first, today).split(',')[0]}.` : ''}`,
        noAlternative: !first || undefined,
      });
    }
  } else {
    dates = pickWindow(horizon, lastDone ? [lastDone] : []);
    dates2 = [];
  }

  // ───── Sinnvolle Ruhetage ─────
  if (!opts.forceToday && !uncertain && dates.length >= 1) {
    const recentDone = Array.from({ length: 6 }, (_, i) => addDays(start, -(i + 1))).filter((d) => doneDates.has(d));
    const fixedTentative = new Set(dates.filter((d) => tentativeSet.has(d)));
    const preferSet = new Set((data.planOptions.preferDates ?? []).filter((d) => d >= today));
    const n = dates.length;
    // Ist keine Auswahl mit den Limits vereinbar, bleibt der Plan leer (Ruhetage mit Begründung) –
    // nie auf die ursprüngliche, limitverletzende Auswahl zurückfallen.
    let best: string[] = [];
    let bestScore = -Infinity;
    for (let mask = 1; mask < 1 << n; mask++) {
      const pick = dates.filter((_, i) => mask & (1 << i));
      // rollierendes 7-Tage-Fenster: absolvierte + geplante Einheiten zusammen
      if (worstWindow(pick).n > cap) continue;
      // längste Kette prüfen (inkl. Historie)
      const all = new Set([...pick, ...doneDates]);
      let ok = true;
      for (const d of pick) {
        let run = 1;
        for (let k = 1; k <= maxCons; k++) {
          if (all.has(addDays(d, -k))) run++;
          else break;
        }
        if (run > maxCons) ok = false;
      }
      if (!ok) continue;
      const seq = [...(recentDone.length ? [recentDone[0]] : []), ...pick].sort();
      const gaps = seq.slice(1).map((d, i) => diffDays(d, seq[i]));
      const minGap = gaps.length ? Math.min(...gaps) : 7;
      const consecutive = gaps.filter((g) => g === 1).length;
      // Sicherer Termin heute hat Vorrang vor späteren (unsichereren) Terminen; ausdrücklich bevorzugte Tage noch mehr
      const todaySure = pick.includes(today) && data.availability[today] === 'yes';
      const preferred = pick.filter((d) => preferSet.has(d)).length;
      // Eine eigens eingestellte Trainingszeit für einen Tag ist ein Zeichen, dass dort ernsthaft trainiert werden soll
      const customTime = pick.filter((d) => d !== today && data.planOptions.dayMinutes?.[d] != null).length;
      const score =
        pick.length * 100 +
        preferred * 150 +
        (todaySure ? 40 : pick.includes(today) ? 2 : 0) +
        customTime * 20 +
        minGap * 8 -
        consecutive * 3 -
        pick.filter((d) => fixedTentative.has(d)).length * 5;
      if (score > bestScore) (bestScore = score), (best = pick);
    }
    /** frühester Tag nach d, an dem eine Einheit mit beiden Limits vereinbar wäre (nur absolvierte + gewählte Tage zählen) */
    const nextAllowed = (d: string) => {
      for (let k = 1; k <= 14; k++) {
        const x = addDays(d, k);
        if (best.includes(x)) return x;
        if (runAt(x, best) <= maxCons && worstWindow([...best, x]).n <= cap) return x;
      }
      return null;
    };
    const noAlternative = !best.length && dates.length > 0;
    /** Tagesname mitten im Satz („bis heute“, „ab morgen“) */
    const relIn = (x: string) => {
      const t = relDayLabel(x, today).split(',')[0];
      return ['Heute', 'Morgen', 'Übermorgen', 'Gestern'].includes(t) ? t.toLowerCase() : t;
    };
    for (const d of dates) {
      if (best.includes(d) || (tentativeSet.has(d) && !noAlternative)) continue;
      const run = runAt(d, best);
      const ww = worstWindow([...best, d]);
      const overCap = ww.n > cap;
      const overRun = run > maxCons;
      const prefHit = best.filter((x) => preferSet.has(x));
      // „Heute hat Vorrang“ nur, wenn dieser Tag statt heute wirklich ins Limit gepasst hätte
      const todayWins = overCap && best.includes(today) && data.availability[today] === 'yes' && d > today && worstWindow([...best.filter((x) => x !== today), d]).n <= cap;
      const chosen = best.map((x) => relDayLabel(x, today).split(',')[0]).join(', ');
      const dayTxt = d === today ? 'Heute' : relDayLabel(d, today).split(',')[0];
      const parts = [
        overRun ? `der ${run}. Trainingstag in Folge (Limit ${maxCons})` : '',
        overCap ? `der ${ww.n}. Trainingstag innerhalb von 7 Tagen (${relIn(ww.from)} bis ${relIn(ww.to)}, Limit ${cap})` : '',
      ].filter(Boolean);
      const limitTxt = `${dayTxt} wäre ${parts.join(' und ')}`;
      const nx = overCap || overRun ? nextAllowed(d) : null;
      let reason: string;
      if (noAlternative && (overCap || overRun)) {
        reason = `Ruhetag: ${limitTxt} – absolvierte Einheiten zählen mit (Limits im Profil). Kein anderer verfügbarer Tag passt gerade in deine Limits, deshalb plant die App hier bewusst kein Training.${nx ? ` Deine Limits erlauben die nächste Einheit ab ${relIn(nx)}.` : ''}`;
      } else if (overCap) {
        // kompakt: erst das Limit, dann warum dieser Tag weicht, dann die geplanten Tage
        reason = `${limitTxt}. ${prefHit.length && !preferSet.has(d) ? `Du hast ${prefHit.map((x) => relDayLabel(x, today).split(',')[0]).join(', ')} bevorzugt${todayWins ? ', und heute hast du sicher Zeit' : ''}. ` : todayWins ? 'Heute hast du sicher Zeit – das hat Vorrang. ' : ''}Geplant: ${chosen}${!todayWins && !prefHit.length ? ' (gleichmäßige Abstände)' : ''}.`;
      } else if (overRun) {
        reason = `Ruhetag: ${limitTxt} – absolvierte mitgezählt, Limit im Profil. Die Wochenarbeit wird auf die übrigen Tage verteilt.`;
      } else reason = 'Ruhetag: Mit Pause dazwischen verteilen sich die Einheiten gleichmäßiger – mehr Abstand zwischen Belastungen derselben Muskeln.';
      restDays.push({
        date: d,
        kind: overRun && !overCap ? 'consecutive' : overCap ? 'cap' : 'spacing',
        because: overCap && !noAlternative ? (prefHit.length && !preferSet.has(d) ? 'preferred' : todayWins ? 'today' : undefined) : undefined,
        noAlternative: noAlternative || undefined,
        reason,
      });
    }
    if (noAlternative) notes.push('Kein verfügbarer Tag passt gerade in deine Limits (Tage am Stück / Einheiten pro 7 Tage) – Ruhetag statt Training.');
    dates = best;
  }

  // Wochenlimit ("Diese Woche nur 1×")
  if (!opts.forceToday && weekCap && weekCap.until >= start) {
    const from = startOfWeek(today);
    const done = new Set(countedSessions.filter((s) => s.date >= from && s.date <= weekCap.until).map((s) => s.date)).size;
    let remaining = Math.max(0, weekCap.count - done);
    const inWeek = dates.filter((d) => d <= weekCap.until);
    const prefer = [...inWeek].sort((a, b) => (tentativeSet.has(a) ? 1 : 0) - (tentativeSet.has(b) ? 1 : 0) || (a < b ? -1 : 1));
    const keep = new Set(prefer.slice(0, remaining));
    dates = dates.filter((d) => d > weekCap.until || keep.has(d));
    notes.push(`Wochenlimit aktiv: ${weekCap.count}× bis ${relDayLabel(weekCap.until, today)} (${done} bereits absolviert).`);
  }

  const strategy = chooseStrategy(dates, uncertain);
  const strategy2 = chooseStrategy(dates2, false);
  const allDates = [...dates, ...dates2];
  // Ziele an realistische Frequenz koppeln
  // Tatsächliche Trainingshäufigkeit: das Größere aus absolvierten Einheiten der letzten 7 Tage und geplanten Terminen
  // (sonst schrumpft das Ziel nach einer vollen Woche, sobald nur noch wenige Termine im Plan stehen)
  const recentCount = new Set(countedSessions.filter((s) => s.date > addDays(today, -7) && s.date <= today).map((s) => s.date)).size;
  // Gemeinsamer Bezugszeitraum: dasselbe rollierende 7-Tage-Fenster, in dem auch das geleistete Volumen gezählt wird.
  // Frequenz = größte Zahl an Einheiten (absolvierte + geplante) in einem 7-Tage-Fenster, das einen geplanten Termin enthält.
  // So senkt das bloße Abschließen einer geplanten Einheit das Ziel nicht (sie wandert von „geplant“ nach „absolviert“);
  // nur eine echte Änderung der Verfügbarkeit (Absage, weniger Termine) verändert es. Vorläufige Termine zählen halb.
  const doneDays = [...new Set(countedSessions.map((s) => s.date))].filter((x) => x > addDays(today, -7) && x <= today);
  const planW = (x: string) => (tentativeSet.has(x) ? 0.5 : 1);
  let windowCount = recentCount;
  let windowSure = recentCount;
  for (const d of dates)
    for (let k = 0; k < 7; k++) {
      const from = addDays(d, -k);
      const to = addDays(from, 6);
      const doneIn = doneDays.filter((x) => x >= from && x <= to).length;
      const planIn = dates.filter((x) => x >= from && x <= to && !doneDays.includes(x));
      const n = doneIn + planIn.reduce((a, x) => a + planW(x), 0);
      if (n > windowCount) (windowCount = n), (windowSure = doneIn + planIn.filter((x) => !tentativeSet.has(x)).length);
    }
  const spw = clamp(
    opts.forceToday ? Math.max(data.settings.sessionsPerWeek, windowCount) : windowCount || data.settings.sessionsPerWeek,
    1,
    3,
  );

  const runPass = (noExtraByDate?: Map<string, Set<MuscleId>>): PlannedSession[] => {
    // Historie (unveränderlich) + angehängte geplante Reize – siehe extendEvents: gleiche Reihenfolge wie zuvor, aber
    // die Historie wird nicht für jeden angehängten Reiz neu kopiert und ausgewertet
    const baseEvents = allEvents(data, now);
    const extra: StimulusEvent[] = [];
    if (activeToday) {
      const exById0 = new Map(data.exercises.map((e) => [e.id, e]));
      for (const se of activeToday.exercises) {
        const open = se.skipped ? 0 : se.sets.filter((x) => !x.done).length;
        const ex = exById0.get(se.exerciseId);
        if (!open || !ex) continue;
        for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][])
          extra.push({ t: now + HOUR, muscle: m, sets: c * open, fatigue: c * open, direct: c >= 0.75, load: 0, virtual: true });
      }
    }
    let events = extendEvents(baseEvents, extra);
    const exById = new Map(data.exercises.map((e) => [e.id, e]));
    const sessions: PlannedSession[] = [];
    const awaySet = new Set(data.awayDays ?? []);
    const prevPlanned: { id: string; t: number }[] = [];
    // Letztes echtes Training (≤ 3 Tage) zählt für die Split-Rotation mit, damit nicht dauernd derselbe Split kommt
    const lastReal = doneSessions[doneSessions.length - 1];
    const usedTemplates: TemplateId[] =
      lastReal && lastReal.split in TEMPLATES && diffDays(today, lastReal.date) <= 3 ? [lastReal.split as TemplateId] : [];

    // Vorrang: heute ausdrücklich gewählt > Tag als „ohne Gym“ markiert > Reise (Kurzhanteln/ohne Geräte) > Studio
    const homeOf = (d: string): HomeMode | undefined => (d === today && opts.home ? opts.home : awaySet.has(d) ? 'weights' : tripHomeMode(tripOn(data, d)));
    for (let i = 0; i < allDates.length; i++) {
      const d = allDates[i];
      const strat = i < dates.length ? strategy : strategy2;
      const at = d === today ? now : parseKey(d).getTime() + 17 * HOUR;
      const minutes = d === today ? opts.minutesToday ?? minutesFor(data, d) : minutesFor(data, d);
      let best: PlannedSession | null = null;
      let bestScore = -Infinity;
      // Nur ein fester Termin im Fenster (+ vorläufige)? Dann deckt der feste Tag breit ab –
      // vorläufige Tage werden für die Grundabdeckung nicht vorausgesetzt.
      const sureInWindow = dates.filter((x) => !tentativeSet.has(x));
      const onlySure = i < dates.length && !tentativeSet.has(d) && sureInWindow.length === 1 && dates.length > 1;
      // Seltener Termin: einziger sicherer im Fenster (mit oder ohne vorläufige) → Grundabdeckung zuerst
      const coverage = !uncertain && i < dates.length && !tentativeSet.has(d) && sureInWindow.length === 1;
      // Gewählter Schwerpunkt ohne Gym: alle Muskeln zulassen (sonst schließt z. B. „Push“ den gewählten Bizeps aus)
      const focusDay = !!(homeOf(d) && focusMuscles(data.planOptions.homeFocus?.[d]));
      const templates: TemplateId[] = coverage || focusDay ? ['full'] : strat.templates;
      for (const tid of templates) {
        const s = buildSession({
          date: d,
          at,
          minutes,
          templateId: tid,
          events,
          data,
          sessionsPerWeek: spw,
          tentative: tentativeSet.has(d),
          nextDates: allDates.slice(i + 1).filter((x) => !tentativeSet.has(x)),
          home: homeOf(d),
          focusMuscles: homeOf(d) ? focusMuscles(data.planOptions.homeFocus?.[d]) : undefined,
          prevPlanned,
          today,
          viewAt: now,
          coverage,
          noExtra: noExtraByDate?.get(d),
        });
        let sc = s.value;
        if (usedTemplates[usedTemplates.length - 1] === tid) sc *= 0.7;
        else if (usedTemplates.includes(tid)) sc *= 0.85;
        if (sc > bestScore) (bestScore = sc), (best = s);
      }
      if (!best) continue;
      // Begründung auf Einheitsebene
      const focus = best.decisions.filter((x) => x.status === 'focus').map((x) => MUSCLE[x.muscle].short);
      const skippedTired = best.decisions.filter((x) => x.status === 'skipped' && x.reason.startsWith('Noch ermüdet')).map((x) => MUSCLE[x.muscle].short);
      if (onlySure) best.reasons.unshift('Nur ein fester Termin – die „Vielleicht“-Tage werden nicht fest eingeplant. Darum heute Ganzkörper: erst Grundabdeckung, dann deine Prioritäten.');
      else if (strat.templates.length > 1) best.reasons.unshift(`„${best.label}“ gewählt: höchster erwarteter Nutzen unter den Optionen ${strat.templates.map((t) => TEMPLATES[t].label).join(', ')}.`);
      if (i >= dates.length) best.reasons.unshift(`Woche 2 (${strategy2.label}): wird bei jedem Training neu berechnet.`);
      if (focus.length) best.reasons.push(`Schwerpunkt: ${focus.join(', ')}.`);
      if (skippedTired.length) best.reasons.push(`Ausgelassen wegen Ermüdung: ${skippedTired.join(', ')}.`);
      const nSets = best.exercises.reduce((a, e) => a + e.sets, 0);
      if (nSets > 0 && nSets <= 5 && best.estMinutes < minutes * 0.6)
        best.reasons.unshift(`Kurze Einheit (${nSets} Sätze): Die meisten Muskeln haben ihr Wochenziel schon fast erreicht oder sind noch ermüdet. Mehr Sätze brächten heute wenig – ein Ruhetag wäre genauso in Ordnung.`);
      if (allDates.length === 1 && !uncertain && minutes < 90)
        best.reasons.push(`Nur 1 Einheit in den nächsten 7 Tagen: Mit ${minutes} min sind pro Muskel nur wenige Sätze möglich. Wenn es geht, plane 90–120 min ein (Profil → Standarddauer oder „Zeit heute“) – das bringt deutlich mehr Wochenvolumen.`);
      if (best.tentative) best.reasons.push('Vorläufig: Tag ist als „möglich“ markiert. Bestätige ihn im Kalender oder er wird automatisch neu verteilt.');
      // Name muss zum Inhalt passen: Schwerpunkt-Vorlage ohne den Schwerpunkt (z. B. wegen Beschwerden/Ermüdung) → neutral benennen
      if (['fbC', 'arms'].includes(best.templateId)) {
        const armEx = best.exercises.filter((p) => ['biceps', 'triceps'].includes(data.exercises.find((e) => e.id === p.exerciseId)?.primary ?? '')).length;
        if (armEx === 0) best.label = 'Ganzkörper (angepasst)';
      }
      const hfm = best.home ? focusMuscles(data.planOptions.homeFocus?.[d]) : undefined;
      if (best.home && hfm) {
        const fl = focusLabel(data.planOptions.homeFocus?.[d]);
        best.label = `Unterwegs · ${fl}`;
        best.focus = undefined;
        best.reasons.unshift(`Schwerpunkt heute: ${fl} – andere Muskeln holt der Plan an den nächsten Tagen nach.`);
      }
      if (best.home && !best.label.startsWith('Unterwegs')) {
        best.label = `Unterwegs · ${best.label.split(' (')[0]}`;
        if (awaySet.has(d)) best.reasons.unshift('Ohne Gym: nur Übungen mit Körpergewicht, deiner Hantel und Flaschen. Was du hier trainierst, rechnet der Plan für die folgenden Studio-Tage mit ein.');
      }
      const trip = tripOn(data, d);
      if (trip && !(d === today && opts.home) && !awaySet.has(d)) {
        best.trip = { id: trip.id, name: trip.name, gear: trip.gear };
        const where = `Reise „${trip.name}“ (${tripRange(trip)})`;
        if (trip.gear === 'otherGym')
          best.reasons.unshift(`${where}, anderes Studio: Geräteübungen wie gewohnt, die Gewichte sind nur ein Richtwert (andere Geräte). Diese Einheit zählt fürs Volumen, aber nicht für deine Gewichtsempfehlungen.`);
        else if (trip.gear === 'dumbbells') best.reasons.unshift(`${where}, nur Kurzhanteln: Übungen mit Kurzhanteln und Körpergewicht. Was hier fehlt, holt der Plan an den Studio-Tagen danach nach.`);
        else if (trip.gear === 'none') best.reasons.unshift(`${where}, ohne Geräte: nur Körpergewichtsübungen. Was hier fehlt, holt der Plan an den Studio-Tagen danach nach.`);
        else best.reasons.unshift(`${where}: normales Studio – Plan wie gewohnt.`);
      }
      sessions.push(best);
      for (const pe of best.exercises) prevPlanned.push({ id: pe.exerciseId, t: at });
      usedTemplates.push(best.templateId);
      // virtuelle Reize für die Simulation der folgenden Tage
      const vt = at + HOUR;
      for (const p of best.exercises) {
        const ex = exById.get(p.exerciseId);
        if (!ex) continue;
        for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) {
          extra.push({ t: vt, muscle: m, sets: c * p.sets, fatigue: c * p.sets, direct: c >= 0.75, load: 0, virtual: true });
        }
      }
      events = extendEvents(baseEvents, extra);
    }
    return sessions;
  };
  // 2. Durchgang: Zusatzsätze (4./5.) nur, wenn der Muskel im rollierenden 7-Tage-Fenster – mit ALLEN dort geplanten
  // Einheiten – sein Ziel mit 3 Sätzen je Übung noch nicht erreicht (Top-2-Prioritäten: ~110 %). Sonst wird neu geplant und
  // die freie Zeit geht an Muskeln mit offenem Bedarf oder die Einheit wird kürzer.
  // echte Reize je Muskel, nur im Zeitfenster der geplanten Tage (±7 Tage) – Reihenfolge wie in der Gesamtliste, daher
  // dieselben Summen; ältere Reize können in keinem der 7-Tage-Fenster liegen und werden daher nicht mehr durchsucht
  const realByMuscle = (plan: PlannedSession[]) => {
    // genau die Grenzen der Fenster unten: frühester Beginn (Tag − 6) bis spätestes Ende (Tag + 7 × 24 h)
    const lo = Math.min(...plan.map((ps) => parseKey(addDays(ps.date, -6)).getTime()));
    const hi = Math.max(...plan.map((ps) => parseKey(ps.date).getTime() + 7 * DAY));
    const map = new Map<MuscleId, StimulusEvent[]>();
    for (const e of allEvents(data, now)) {
      if (e.virtual || e.t < lo || e.t >= hi) continue;
      let l = map.get(e.muscle);
      if (!l) map.set(e.muscle, (l = []));
      l.push(e);
    }
    return map;
  };
  const extraCaps = (plan: PlannedSession[], actual = false, prev?: Map<string, Set<MuscleId>>) => {
    const real = realByMuscle(plan);
    const exM = new Map(data.exercises.map((e) => [e.id, e]));
    const top2 = (m: MuscleId) => isTopPriority(MUSCLE[m].group, data.profile);
    const baseOf = plan.map((ps) => {
      const out: Partial<Record<MuscleId, number>> = {};
      for (const pe of ps.exercises) {
        const ex = exM.get(pe.exerciseId);
        if (ex) for (const [m, c] of Object.entries(ex.muscles) as [MuscleId, number][]) out[m] = (out[m] ?? 0) + c * (actual ? pe.sets : Math.min(pe.sets, 3));
      }
      return out;
    });
    const map = new Map<string, Set<MuscleId>>();
    for (const ps of plan) {
      const set = new Set<MuscleId>(prev?.get(ps.date) ?? []);
      for (const m of MUSCLE_IDS) {
        if (MUSCLE[m].indirectOnly) continue;
        const lim = personalTarget(data, m, spw) * (top2(m) ? 1.1 : 1);
        let worst = 0;
        for (let k = 0; k < 7; k++) {
          const from = parseKey(addDays(ps.date, -k)).getTime();
          const to = from + 7 * DAY;
          let v = (real.get(m) ?? []).filter((e) => e.t >= from && e.t < to).reduce((a, e) => a + e.sets, 0);
          plan.forEach((p2, j) => {
            if (p2.at >= from && p2.at < to) v += baseOf[j][m] ?? 0;
          });
          worst = Math.max(worst, v);
        }
        // Grundplan: schon mit 3 Sätzen je Übung am Ziel. Prüfung mit allen Sätzen: auch ohne einen Zusatzsatz noch am Ziel.
        if (actual ? worst - 1 >= lim : worst >= lim) set.add(m);
      }
      if (set.size) map.set(ps.date, set);
    }
    return map;
  };
  const violates = (plan: PlannedSession[], c: Map<string, Set<MuscleId>>) =>
    plan.some((ps) => ps.exercises.some((pe) => pe.sets > 3 && c.get(ps.date)?.has(data.exercises.find((e) => e.id === pe.exerciseId)?.primary as MuscleId)));
  let sessions = runPass();
  let caps = extraCaps(sessions);
  if (violates(sessions, caps)) sessions = runPass(caps);
  // Weitere Durchgänge (max. 3): mehrere Zusatzsätze im selben Fenster zusammen zu viel? → dort ebenfalls sperren
  for (let round = 0; round < 3; round++) {
    const next = extraCaps(sessions, true, extraCaps(sessions, false, caps));
    if (!violates(sessions, next)) break;
    caps = next;
    sessions = runPass(caps);
  }

  if (!dates.length) notes.push(`Keine Trainingstage in den nächsten ${PLAN_DAYS} Tagen. Tippe oben an, wann du Zeit hast.`);

  const sure = dates.filter((d) => !tentativeSet.has(d)).length;
  const goalNote =
    `Wochenziele ausgelegt auf ${fmtNum(spw)} Einheit${spw === 1 ? '' : 'en'} pro 7 Tage. Bezugszeitraum ist dasselbe rollierende 7-Tage-Fenster wie beim geleisteten Volumen: absolvierte und geplante Einheiten darin zusammen (${recentCount} absolviert in den letzten 7 Tagen, ${dates.length ? `${sure} feste${dates.length > sure ? ` + ${dates.length - sure} vorläufige` : ''} im Plan` : 'keine im Plan'}; vorläufige zählen halb${windowSure !== windowCount ? `, sicher wären es ${windowSure}` : ''}). Eine abgeschlossene Einheit ändert das Ziel daher nicht – nur eine Änderung deiner Verfügbarkeit. ` +
    (spw < 3 ? `Bei ${fmtNum(spw)} Einheit${spw === 1 ? '' : 'en'} ist das Ziel niedriger (×${fmtNum(frequencyFactor(spw, data.settings), 2)}), weil pro Einheit nur begrenzt sinnvolles Volumen möglich ist – Startannahme, im Profil einstellbar. ` : '') +
    'Gezählt: direkte Sätze voll, indirekte mit 0,5 (Pelland 2026). Geplante Sätze sind eine Prognose.';
  for (const ps of sessions) if (!ps.rest) ps.focus = sessionFocus(ps.label, ps.exercises, data.exercises);
  return { strategy, sessions, trainedToday, notes, horizonDays: [...horizon, ...horizon2], restDays, spw, goalNote };
}

/** Plan für ein spontanes Training heute (auch wenn nicht eingeplant) */
function planTodayImpl(data: AppData, minutes?: number, now = Date.now()): PlannedSession | null {
  const plan = buildPlan(data, now);
  const today = dateKey(now);
  const m = minutes ?? minutesFor(data, today);
  if (plan.sessions[0]?.date === today && (minutes == null || plan.sessions[0].minutes === m)) return plan.sessions[0];
  // Heute einschieben: Strategie inkl. heute neu berechnen
  const withToday: AppData = { ...data, availability: { ...data.availability, [today]: 'yes' } };
  const p2 = buildPlan(withToday, now, { minutesToday: m });
  return p2.sessions.find((s) => s.date === today) ?? buildPlan(data, now, { forceToday: true, minutesToday: m }).sessions[0] ?? null;
}

/** Heutiges Training ohne Gym (unterwegs/zu Hause) – gleicher Coach, nur mit Körpergewicht- bzw. Hantel-/Flaschen-ack-Übungen */
export function planHome(data: AppData, minutes: number, mode: HomeMode, now = Date.now(), focus?: HomeFocusValue): PlannedSession | null {
  return planHomeWithNext(data, minutes, mode, now, focus).session;
}

/** Wie planHome, plus die nächste Einheit danach (rechnet schon mit diesem Training) */
function planHomeWithNextImpl(data: AppData, minutes: number, mode: HomeMode, now = Date.now(), focus?: HomeFocusValue): { session: PlannedSession | null; next: PlannedSession | null } {
  const today = dateKey(now);
  const withToday: AppData = {
    ...data,
    availability: { ...data.availability, [today]: 'yes' },
    planOptions: focus ? { ...data.planOptions, homeFocus: { ...(data.planOptions.homeFocus ?? {}), [today]: focus } } : data.planOptions,
  };
  const p = buildPlan(withToday, now, { forceToday: true, minutesToday: minutes, home: mode });
  const s = p.sessions.find((x) => x.date === today && !x.rest) ?? null;
  // Nächste Einheit: so planen, als wäre das heutige Training schon gemacht (gleiche Rechnung wie danach in der App)
  let next: PlannedSession | null = null;
  if (s) {
    const t = now + HOUR;
    const done: Session = {
      id: '__home_preview__', date: today, startedAt: now, endedAt: t, status: 'done', title: s.label, split: s.templateId, plannedMinutes: minutes, location: 'home',
      exercises: s.exercises.map((pe, k) => ({
        uid: `hp${k}`, exerciseId: pe.exerciseId, repMin: pe.repMin, repMax: pe.repMax, targetRir: pe.targetRir, restSec: pe.restSec, recWeight: pe.recWeight, skipped: false, note: '',
        sets: Array.from({ length: pe.sets }, (_, j) => ({ id: `hp${k}-${j}`, weight: pe.recWeight, reps: pe.advice.repTarget, rir: pe.targetRir, failure: false, done: true, doneAt: now + j * 60_000, note: '' })),
      })),
    };
    const after = buildPlan({ ...data, sessions: [...data.sessions, done] }, t);
    next = after.sessions.find((x) => x.date > today && !x.rest) ?? null;
  }
  if (!s) return { session: null, next };
  return { session: s.label.startsWith('Unterwegs') ? s : { ...s, label: `Unterwegs · ${s.label.split(' (')[0]}` }, next };
}

export function muscleLabelList(ms: MuscleId[]): string {
  return ms.map((m) => MUSCLE[m].short).join(', ');
}

export { GROUP_LABEL };
export const _internal = { endOfWeek };

/** Plan für eine bestimmte Vorlage heute (Schnellstart) – nutzt dieselbe Bewertungslogik */
export function planTemplate(data: AppData, templateId: TemplateId, minutes: number, now = Date.now()): PlannedSession {
  const events = allEvents(data, now);
  const s = buildSession({
    date: dateKey(now),
    at: now,
    minutes,
    templateId,
    events,
    data,
    sessionsPerWeek: data.settings.sessionsPerWeek,
    tentative: false,
    nextDates: [],
    today: dateKey(now),
  });
  s.reasons.unshift(`Schnellstart „${s.label}“: gewählte Muskelgruppen, gewichtet nach Bedarf, Erholung und Priorität.`);
  return s;
}

/**
 * Optimale Satzzahl für eine manuell hinzugefügte Übung: deckt den restlichen Wochenbedarf des Zielmuskels,
 * ohne die sinnvolle Obergrenze pro Einheit zu überschreiten (2–4 Sätze).
 */
function optimalSetsForImpl(data: AppData, ex: Exercise, sessionId?: string): { sets: number; reason: string } {
  const now = Date.now();
  const events = allEvents(data);
  const st = computeAllStates(events, now, data.checkIns)[ex.primary];
  const target = personalTarget(data, ex.primary, data.settings.sessionsPerWeek);
  // bereits in dieser Einheit eingeplante (noch offene) Sätze für den Zielmuskel
  const exMap = new Map(data.exercises.map((e) => [e.id, e]));
  const session = data.sessions.find((s) => s.id === sessionId);
  let planned = 0;
  let today = 0;
  for (const se of session?.exercises ?? []) {
    if (se.skipped) continue;
    const c = exMap.get(se.exerciseId)?.muscles[ex.primary] ?? 0;
    planned += c * se.sets.filter((x) => !x.done).length;
    today += c * se.sets.length;
  }
  const need = target - st.vol7 - planned;
  const room = sessionCapOf(ex.primary) - today;
  // Wochenziel schon erreicht oder Tagesgrenze voll → 1 Satz (du wolltest die Übung; mehr bringt kaum Zusatznutzen)
  const done = need <= 0.5 || room <= 0.5;
  const sets = done ? 1 : clamp(Math.round(Math.min(need, room)), 2, 4);
  const reason =
    done
      ? `1 Satz: ${MUSCLE[ex.primary].label} hat ${room <= 0.5 ? `heute schon ~${fmtNum(today)} Sätze (Grenze pro Einheit ~${sessionCapOf(ex.primary)})` : `das Wochenziel (${fmtNum(target)}) bereits erreicht`} – weitere Sätze bringen kaum Zusatznutzen. Mehr Sätze kannst du jederzeit hinzufügen.`
      : need <= 1
      ? `${sets} Sätze: ${MUSCLE[ex.primary].label} hat das Wochenziel (${fmtNum(target)}) fast erreicht – Minimum zum Erhalten des Reizes.`
      : `${sets} Sätze optimal: ${MUSCLE[ex.primary].label} braucht diese Woche noch ~${fmtNum(Math.max(0, need))} Sätze, heute sind bereits ${fmtNum(today)} eingeplant (Obergrenze ~${sessionCapOf(ex.primary)}).`;
  return { sets, reason };
}

/** Persönliches Wochenziel: Basisziel × gelernter Anpassungsfaktor */
export function personalTarget(data: AppData, m: MuscleId, sessionsPerWeek: number): number {
  const f = data.volumeAdjust?.[m]?.factor ?? 1;
  return Math.round(weeklyTarget(m, data.profile, sessionsPerWeek, data.settings) * f * 2) / 2;
}

/**
 * Empfohlene Dauer für eine geplante Einheit: Der Plan wird mit sehr viel Zeit berechnet – er endet von selbst, sobald
 * die passenden Muskeln ihr sinnvolles Pensum für diesen Tag haben (Obergrenzen pro Muskel und Einheit).
 * „full“ = alles Geplante (auf 15 min aufgerundet), „core“ = kürzeste Dauer mit ≥ 85 % der Sätze (das Wichtigste).
 */
function recommendMinutesImpl(data: AppData, date: string, now = Date.now()): { full: number; core: number; fullSets: number; coreSets: number } | null {
  const today = dateKey(now);
  const at = (m: number) => {
    const po = data.planOptions;
    const d: AppData = {
      ...data,
      planOptions: {
        ...po,
        todayMinutes: date === today ? { date, minutes: m } : po.todayMinutes?.date === date ? null : po.todayMinutes,
        dayMinutes: { ...(po.dayMinutes ?? {}), [date]: m },
      },
    };
    const p = buildPlan(d, now).sessions.find((x) => x.date === date && !x.rest);
    return p ? { est: p.estMinutes, sets: p.exercises.reduce((a, e) => a + e.sets, 0) } : null;
  };
  const max = at(data.settings.maxMinutes || 240);
  if (!max || !max.sets) return null;
  const full = Math.max(30, Math.ceil(max.est / 15) * 15);
  let core = full;
  let coreSets = max.sets;
  for (const m of [45, 60, 75, 90, 105, 120, 135, 150]) {
    if (m >= full) break;
    const r = at(m);
    if (r && r.sets >= 0.85 * max.sets) {
      core = m;
      coreSets = r.sets;
      break;
    }
  }
  return { full, core, fullSets: max.sets, coreSets };
}

// ── Einstiege: jeweils ein Berechnungslauf mit Zwischenspeicher (siehe memo.ts) – gleiche Ergebnisse, weniger Rechenaufwand ──
export function buildPlan(data: AppData, now = Date.now(), opts: PlanOpts = {}): Plan {
  return memoScope(() => buildPlanImpl(data, now, opts));
}
export function planToday(data: AppData, minutes?: number, now = Date.now()): PlannedSession | null {
  return memoScope(() => planTodayImpl(data, minutes, now));
}
export function planHomeWithNext(data: AppData, minutes: number, mode: HomeMode, now = Date.now(), focus?: HomeFocusValue): { session: PlannedSession | null; next: PlannedSession | null } {
  return memoScope(() => planHomeWithNextImpl(data, minutes, mode, now, focus));
}
export function optimalSetsFor(data: AppData, ex: Exercise, sessionId?: string): { sets: number; reason: string } {
  return memoScope(() => optimalSetsForImpl(data, ex, sessionId));
}
export function recommendMinutes(data: AppData, date: string, now = Date.now()): { full: number; core: number; fullSets: number; coreSets: number } | null {
  return memoScope(() => recommendMinutesImpl(data, date, now));
}
