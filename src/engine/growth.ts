import { MUSCLES } from '../lib/muscles';
import type { AppData, MuscleId } from '../lib/types';
import { addDays, DAY, dateKey, e1rm, fmtNum } from '../lib/utils';
import { eventsFromSessions } from './fatigue';
import { exposures, workingWeight } from './progression';
import { readinessScore } from './readiness';
import { personalTarget } from './planner';
import { trendReliable, weightTrend } from './stats';
import { confirmedRir } from './style';

/**
 * „Baue ich gerade Muskeln auf – und wo?“
 * Muskelwachstum lässt sich ohne Ultraschall/MRT nicht messen. Die App kombiniert drei Hinweise (Schätzung, keine Messung):
 * 1. Volumen: Ø fraktionale Sätze/Woche der letzten 3 Wochen gegenüber Erhaltungsdosis (~⅓ des Wachstumsvolumens,
 *    vgl. Bickel 2011, Spiering 2021) und Wachstumsbereich (≥ ~60 % deines persönlichen Wochenziels)
 * 2. Kraft: Trend der vergleichbaren Einheiten (gleiche Übung, gleicher Wdh.-Bereich, keine schwachen Tage) der letzten 6 Wochen –
 *    bei Trainierten der beste verfügbare Hinweis auf Fortschritt (Kraftzuwachs und Hypertrophie hängen zusammen, aber nicht 1:1)
 * 3. Körpergewicht: deutliches Defizit (< −0,3 %/Woche) bremst den Aufbau
 */
export type GrowthStatus = 'build' | 'likely' | 'maintain' | 'stall' | 'decline' | 'low' | 'none';

/**
 * Aufbau-Tempo (grobe Schätzung, keine Messung):
 * Tempo ≈ Höchsttempo deines Trainingsstands × Volumen-Faktor × Fortschritts-Faktor × Kalorien-Faktor
 * • Höchsttempo (Zunahme der Muskeldicke pro Monat unter guten Bedingungen): Anfänger ~4 %, Fortgeschrittene ~2,5 %,
 *   Erfahrene ~1,5 % – Größenordnung aus Studien mit 8–12 Wochen Training (Trainierte meist +3–7 % Muskeldicke)
 * • Volumen: abnehmender Grenznutzen (1 − e^(−Sätze/7)): 7 Sätze ≈ 63 %, 10 ≈ 76 %, 14 ≈ 86 %, 20 ≈ 94 %
 * • Fortschritt: Kraftverlauf der vergleichbaren Einheiten (0 % → 0,3; +2,5 % → 0,8; ≥ +3,5 % → 1,0); ohne Verlauf 0,6
 * • Kalorien: Defizit 0,5 · etwa gleiches Gewicht 0,75 · leichter Überschuss 1 · kein Gewichtsverlauf 0,85
 * Ganzer Körper: realistische Muskelzunahme pro Monat ~1,25 % (Anfänger), 0,75 % (Fortgeschrittene), 0,375 % (Erfahrene)
 * des Körpergewichts × dieselben Faktoren (Faustregeln nach Aragon/McDonald).
 */
export type GrowthLevel = 'none' | 'light' | 'medium' | 'strong';
export const LEVEL_LABEL: Record<GrowthLevel, string> = { none: 'kaum', light: 'leicht', medium: 'mittel', strong: 'stark' };
const MAX_MUSCLE_PCT = { beginner: 4, intermediate: 2.5, advanced: 1.5 } as const;
const MAX_LEAN_PCT_BW = { beginner: 1.25, intermediate: 0.75, advanced: 0.375 } as const;
const levelOf = (r: number): GrowthLevel => (r < 0.2 ? 'none' : r < 0.6 ? 'light' : r < 1.1 ? 'medium' : 'strong');

export interface MuscleGrowth {
  muscle: MuscleId;
  status: GrowthStatus;
  /** Ø fraktionale Sätze pro Woche (letzte 3 Wochen) */
  weekly: number;
  target: number;
  maintain: number;
  grow: number;
  /** Krafttrend in % pro 4 Wochen (null = noch zu wenig vergleichbare Einheiten) */
  trend: number | null;
  /** Übungen, aus denen der Trend stammt */
  trendFrom: string[];
  /** Gewichts-/Wdh.-Steigerung je Übung im vergleichbaren Abschnitt */
  progress: ExerciseProgress[];
  /** geschätztes Aufbau-Tempo: % Muskelgröße pro Monat (Spanne ±40 %) */
  rate: number;
  level: GrowthLevel;
  text: string;
}

export const GROWTH_LABEL: Record<GrowthStatus, string> = {
  build: 'Aufbau',
  likely: 'Wahrscheinlich Aufbau',
  maintain: 'Erhalt',
  stall: 'Stagnation',
  decline: 'Rückgang',
  low: 'Zu wenig Reiz',
  none: 'Keine Daten',
};

export const GROWTH_COLOR: Record<GrowthStatus, string> = {
  build: 'rgb(var(--rec-green))',
  likely: 'rgb(var(--rec-green) / 0.55)',
  maintain: 'rgb(var(--rec-yellow))',
  stall: 'rgb(var(--rec-yellow))',
  decline: 'rgb(var(--rec-orange))',
  low: 'rgb(var(--rec-red))',
  none: 'rgb(var(--rec-gray))',
};

/** Krafttrend eines Muskels (% pro 4 Wochen) aus vergleichbaren Einheiten seiner Übungen */
export interface ExerciseProgress {
  name: string;
  /** Arbeitsgewicht × Ø Wdh. am Anfang und am Ende des vergleichbaren Abschnitts */
  first: { weight: number; reps: number; date: string };
  last: { weight: number; reps: number; date: string };
  /** e1RM-Trend in % pro 4 Wochen */
  pct: number;
}

export function strengthTrend(data: AppData, m: MuscleId, now = Date.now(), days = 42): { pct: number; points: number; from: string[]; details: ExerciseProgress[] } | null {
  const from = addDays(dateKey(now), -days);
  const done = data.sessions.filter((s) => s.status === 'done' && s.date >= from && s.startedAt <= now);
  const exById = new Map(data.exercises.map((e) => [e.id, e]));
  const ids = new Set(done.flatMap((s) => s.exercises.filter((e) => !e.skipped && exById.get(e.exerciseId)?.primary === m).map((e) => e.exerciseId)));
  let tsum = 0,
    wsum = 0;
  const used: string[] = [];
  const details: ExerciseProgress[] = [];
  for (const id of ids) {
    const xs = exposures(id, done).reverse();
    let seg: { x: number; y: number; w: number; r: number; date: string }[] = [];
    let prevW: number | null = null;
    let prevRange = '';
    for (const e of xs) {
      const weak = e.warmup === 'hard' || e.declineReason === 'dayform' || (readinessScore(data.checkIns[e.date]) ?? 100) < 45;
      if (weak) continue;
      const w = workingWeight(e.sets);
      const range = `${e.repMin}-${e.repMax}`;
      // nach bewusster Gewichtskorrektur oder anderem Wdh.-Bereich neu sammeln (kein „Rückgang“)
      if (prevW != null && ((w > 0 && w < prevW * 0.95) || range !== prevRange)) seg = [];
      prevW = w;
      prevRange = range;
      const atW = e.sets.filter((x) => (x.weight ?? 0) === w);
      const reps = atW.map((x) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0));
      // Kraftschätzung inkl. nur bestätigter Reserve (unbestätigte Vorauswahl erzeugt keine Zusatzleistung)
      const ys = atW.map((x, i) => e1rm(w, reps[i], confirmedRir(x, e.targetRir))).filter((y) => y > 0);
      if (ys.length) seg.push({ x: e.t / DAY, y: ys.reduce((a, b) => a + b, 0) / ys.length, w, r: reps.reduce((a, b) => a + b, 0) / reps.length, date: e.date });
    }
    if (seg.length < 3 || seg[seg.length - 1].x - seg[0].x < 10) continue;
    const mx = seg.reduce((a, p) => a + p.x, 0) / seg.length;
    const my = seg.reduce((a, p) => a + p.y, 0) / seg.length;
    const den = seg.reduce((a, p) => a + (p.x - mx) ** 2, 0);
    if (!den || !my) continue;
    const slope = seg.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / den;
    const pct = ((slope * 28) / my) * 100;
    tsum += pct * seg.length;
    wsum += seg.length;
    used.push(exById.get(id)?.name ?? id);
    const a = seg[0],
      b = seg[seg.length - 1];
    details.push({ name: exById.get(id)?.name ?? id, first: { weight: a.w, reps: +a.r.toFixed(1), date: a.date }, last: { weight: b.w, reps: +b.r.toFixed(1), date: b.date }, pct: +pct.toFixed(1) });
  }
  return wsum ? { pct: tsum / wsum, points: wsum, from: used, details } : null;
}

export function muscleGrowth(
  data: AppData,
  now = Date.now(),
): { muscles: MuscleGrowth[]; weight: ReturnType<typeof weightTrend>; deficit: boolean; weeks: number; lean: { kg: number; max: number; level: GrowthLevel } } {
  const events = eventsFromSessions(
    data.sessions.filter((s) => s.status === 'done' && s.startedAt <= now),
    data.exercises,
  );
  const span = 21 * DAY;
  const done3 = data.sessions.filter((s) => s.status === 'done' && s.startedAt > now - span && s.startedAt <= now);
  const firstDone = data.sessions.filter((s) => s.status === 'done').map((s) => s.startedAt).sort((a, b) => a - b)[0];
  // Bei kurzer Historie nicht über 3 Wochen mitteln (sonst zählen leere Wochen vor Trackingbeginn mit)
  const weeks = firstDone ? Math.min(3, Math.max(1, (now - firstDone) / (7 * DAY))) : 3;
  const spw = Math.min(3, Math.max(1, Math.round(new Set(done3.map((s) => s.date)).size / weeks)));
  const wtRaw = weightTrend(data, 28, dateKey(now));
  // gleiche Datenqualität wie überall: erst ab 6 Messungen über 14 Tage fließt der Trend ein (sonst neutral)
  const wt = trendReliable(wtRaw) ? wtRaw : null;
  const deficit = !!wt && wt.pctPerWeek <= -0.3;
  const exp = data.profile.experience ?? 'advanced';
  const kcalF = deficit ? 0.5 : !wt ? 0.85 : wt.pctPerWeek < 0.05 ? 0.75 : 1;
  const out: MuscleGrowth[] = [];
  for (const meta of MUSCLES) {
    if (meta.indirectOnly) continue;
    const m = meta.id;
    const sets = events.filter((e) => e.muscle === m && e.t > now - span && e.t <= now).reduce((a, e) => a + e.sets, 0);
    const weekly = sets / weeks;
    const target = personalTarget(data, m, spw);
    const maintain = Math.max(2, target / 3);
    const grow = Math.max(4, target * 0.6);
    const tr = strengthTrend(data, m, now);
    const trend = tr ? +tr.pct.toFixed(1) : null;
    const vol = weeks < 1.5 ? `bisher ${fmtNum(sets)} Sätze` : `Ø ${fmtNum(weekly)} Sätze/Woche`;
    const since = weeks >= 3 ? 'Seit 3 Wochen' : `Seit Beginn der Aufzeichnung (${Math.max(1, Math.round((now - firstDone!) / DAY))} Tage)`;
    const trTxt = trend != null ? `Kraft ${trend >= 0 ? '+' : ''}${fmtNum(trend)} % in 4 Wochen` : 'Kraftverlauf noch zu kurz';
    let status: GrowthStatus;
    let text: string;
    if (!firstDone || (weekly < 0.25 && trend == null)) {
      status = firstDone ? 'low' : 'none';
      text = firstDone ? `${since} nicht trainiert – ohne Reiz baut der Muskel auf Dauer ab (Erhalt braucht ~${fmtNum(Math.round(maintain))} Sätze/Woche).` : 'Noch keine Trainings gespeichert.';
    } else if (trend != null && trend <= -3) {
      status = 'decline';
      text = `${trTxt} trotz ${vol} – eher Ermüdung oder zu wenig Erholung (Schlaf, Kalorien) als zu wenig Training.`;
    } else if (weekly < maintain) {
      status = 'low';
      text = `${vol} – unter der Erhaltungsdosis (~${fmtNum(Math.round(maintain))} pro Woche). Langfristig geht hier eher Muskel verloren.`;
    } else if (weekly >= grow) {
      if (trend != null && trend >= 1) {
        status = deficit ? 'likely' : 'build';
        text = `${vol} im Wachstumsbereich und ${trTxt} – ${deficit ? 'im Kaloriendefizit aber gebremst' : 'deutliches Zeichen für Aufbau'}.`;
      } else if (trend != null && trend < 1) {
        status = 'stall';
        text = `${vol} reicht für Aufbau, aber ${trTxt} – eher Erhalt. Mögliche Ursachen: Erholung, Kalorien, Übungsauswahl.`;
      } else {
        status = 'likely';
        text = `${vol} im Wachstumsbereich (ab ~${fmtNum(Math.round(grow))}) – ${trTxt}, Bestätigung über die Kraft folgt nach 3 vergleichbaren Einheiten.`;
      }
    } else if (trend != null && trend >= 2) {
      status = 'likely';
      text = `${vol} eher im Erhaltungsbereich, aber ${trTxt} – du reagierst gut auf wenig Volumen.`;
    } else {
      status = 'maintain';
      text = `${vol} – reicht zum Halten (ab ~${fmtNum(Math.round(maintain))}), für Aufbau eher ~${fmtNum(Math.round(grow))}+.${trend != null ? ` ${trTxt}.` : ''}`;
    }
    const volF = 1 - Math.exp(-weekly / 7);
    const progF = trend == null ? 0.6 : Math.max(0, Math.min(1.2, 0.3 + trend / 5));
    const rate = ['low', 'decline', 'none'].includes(status) ? 0 : +(MAX_MUSCLE_PCT[exp] * volF * progF * kcalF).toFixed(2);
    out.push({ muscle: m, status, weekly: +weekly.toFixed(1), target, maintain, grow, trend, trendFrom: tr?.from ?? [], progress: tr?.details ?? [], rate, level: levelOf(rate), text });
  }
  // Ganzer Körper: realistische Muskelzunahme pro Monat, gewichtet nach Muskelgröße (grob: Beine/Rücken/Brust zählen mehr)
  const SIZE: Partial<Record<MuscleId, number>> = { quads: 3, glutes: 2.5, hamstrings: 2, lats: 2, upperBack: 1.5, chest: 1.5, triceps: 1, biceps: 0.7, sideDelts: 0.6, rearDelts: 0.4, calves: 0.8, abs: 0.6 };
  const tot = out.reduce((a, x) => a + (SIZE[x.muscle] ?? 1), 0);
  const share = out.reduce((a, x) => a + (SIZE[x.muscle] ?? 1) * (x.rate / MAX_MUSCLE_PCT[exp]), 0) / tot;
  const bw = [...data.body].reverse().find((b) => b.weight)?.weight ?? data.profile.weight ?? 75;
  const max = (bw * MAX_LEAN_PCT_BW[exp]) / 100;
  const kg = +(max * share).toFixed(2);
  return { muscles: out, weight: wt, deficit, weeks, lean: { kg, max: +max.toFixed(2), level: share < 0.15 ? 'none' : share < 0.35 ? 'light' : share < 0.6 ? 'medium' : 'strong' } };
}
