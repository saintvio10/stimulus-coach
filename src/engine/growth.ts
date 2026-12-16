import { MUSCLES } from '../lib/muscles';
import type { AppData, MuscleId } from '../lib/types';
import { DAY, dateKey, fmtNum } from '../lib/utils';
import { eventsFromSessions } from './fatigue';
import { personalTarget } from './planner';
import { trendReliable, weightTrend } from './stats';
import { muscleStrength, STRENGTH_DAYS } from './strength';

/**
 * „Baue ich gerade Muskeln auf – und wo?“
 * Muskelwachstum lässt sich ohne Ultraschall/MRT nicht messen. Die App kombiniert drei Hinweise (Schätzung, keine Messung):
 * 1. Volumen: Ø fraktionale Sätze/Woche der letzten 3 Wochen gegenüber Erhaltungsdosis (~⅓ des Wachstumsvolumens,
 *    vgl. Bickel 2011, Spiering 2021) und Wachstumsbereich (≥ ~60 % deines persönlichen Wochenziels)
 * 2. Kraft: Trend des besten Satzes in vergleichbaren Einheiten (gleiche Kennzahl wie die Lernfunktion, src/engine/strength.ts) –
 *    bei Trainierten der beste verfügbare Hinweis auf Fortschritt (Kraftzuwachs und Hypertrophie hängen zusammen, aber nicht 1:1)
 * 3. Körpergewicht: deutliches Defizit (< −0,3 %/Woche) bremst den Aufbau
 */
export type GrowthStatus = 'build' | 'likely' | 'maintain' | 'stall' | 'decline' | 'low' | 'none';

/**
 * Bewusst KEINE Muskelmasse in kg/Monat: Eine solche Zahl wäre aus festen Annahmen zusammengesetzt und nicht individuell validiert.
 * Stattdessen getrennte, begründbare Signale: Trainingsreiz (Volumen), Kraft (bester Satz), Leistung über alle Sätze,
 * Körpergewicht und Datenqualität.
 */
export interface GrowthSignals {
  /** Trainingsreiz: Muskeln im Aufbau-, Erhaltungs- und Unter-Erhalt-Bereich */
  stimulus: { grow: number; maintain: number; low: number };
  /** Kraft (bester Satz): steigt ≥ +1 %, stabil, sinkt ≤ −3 % (je 4 Wochen) */
  strength: { up: number; flat: number; down: number };
  /** Leistung über alle Sätze, gleiche Schwellen */
  multi: { up: number; flat: number; down: number };
  withTrend: number;
  muscles: number;
  /** vergleichbare Einheiten insgesamt */
  points: number;
  historyDays: number;
  quality: 'low' | 'medium' | 'good';
}

export interface MuscleGrowth {
  muscle: MuscleId;
  status: GrowthStatus;
  /** Ø fraktionale Sätze pro Woche (letzte 3 Wochen) */
  weekly: number;
  target: number;
  maintain: number;
  grow: number;
  /** Kraft: Trend des besten Satzes in % pro 4 Wochen (null = noch zu wenig vergleichbare Einheiten) */
  trend: number | null;
  /** Leistung über alle Sätze am Arbeitsgewicht in % pro 4 Wochen */
  multi: number | null;
  /** vergleichbare Einheiten, die in den Trend eingehen */
  points: number;
  /** Übungen, aus denen der Trend stammt */
  trendFrom: string[];
  /** Gewichts-/Wdh.-Steigerung je Übung im vergleichbaren Abschnitt */
  progress: ExerciseProgress[];
  text: string;
}

export const GROWTH_LABEL: Record<GrowthStatus, string> = {
  build: 'Aufbau',
  likely: 'Wahrscheinlich Aufbau',
  maintain: 'Erhalt',
  stall: 'Stagnation',
  decline: 'Leistung sinkt',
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

/** Verlauf je Übung im vergleichbaren Abschnitt */
export interface ExerciseProgress {
  name: string;
  /** Arbeitsgewicht × Wdh. im besten Satz (und Ø aller Sätze) am Anfang und am Ende */
  first: { weight: number; reps: number; avgReps: number; date: string };
  last: { weight: number; reps: number; avgReps: number; date: string };
  /** Kraft (bester Satz): e1RM-Trend in % pro 4 Wochen */
  pct: number;
  /** über alle Sätze: Ø-e1RM-Trend in % pro 4 Wochen */
  multiPct: number;
}

/** Kraftentwicklung eines Muskels – Wrapper um die gemeinsame Kennzahl (bester Satz) */
export function strengthTrend(data: AppData, m: MuscleId, now = Date.now(), days = STRENGTH_DAYS): { pct: number; multi: number; points: number; from: string[]; details: ExerciseProgress[] } | null {
  const st = muscleStrength(data, m, now, days);
  if (st.best == null || st.multi == null) return null;
  const details = st.details.map((d) => {
    const a = d.points[0],
      b = d.points[d.points.length - 1];
    return {
      name: d.name,
      first: { weight: a.w, reps: a.bestReps, avgReps: +a.reps.toFixed(1), date: a.date },
      last: { weight: b.w, reps: b.bestReps, avgReps: +b.reps.toFixed(1), date: b.date },
      pct: d.bestPct,
      multiPct: d.multiPct,
    };
  });
  return { pct: st.best, multi: st.multi, points: st.points, from: st.from, details };
}

export function muscleGrowth(
  data: AppData,
  now = Date.now(),
): { muscles: MuscleGrowth[]; weight: ReturnType<typeof weightTrend>; deficit: boolean; weeks: number; signals: GrowthSignals } {
  const span = 21 * DAY;
  // Gezählt werden nur Reize der letzten 21 Tage (Zeitpunkt = Ende bzw. Beginn des Trainings): nur Trainings, deren
  // Zeitpunkt im Fenster liegen kann, liefern Reize – dieselben Reize in derselben Reihenfolge wie aus der ganzen Historie
  const events = eventsFromSessions(
    data.sessions.filter((s) => s.status === 'done' && s.startedAt <= now && (s.endedAt ?? s.startedAt) > now - span),
    data.exercises,
  );
  // je Muskel in einem Durchlauf summiert (gleiche Summanden je Muskel in gleicher Reihenfolge wie zuvor)
  const setsIn = new Map<string, number>();
  for (const e of events) if (e.t > now - span && e.t <= now) setsIn.set(e.muscle, (setsIn.get(e.muscle) ?? 0) + e.sets);
  const done3 = data.sessions.filter((s) => s.status === 'done' && s.startedAt > now - span && s.startedAt <= now);
  const firstDone = data.sessions.filter((s) => s.status === 'done').map((s) => s.startedAt).sort((a, b) => a - b)[0];
  // Bei kurzer Historie nicht über 3 Wochen mitteln (sonst zählen leere Wochen vor Trackingbeginn mit)
  const weeks = firstDone ? Math.min(3, Math.max(1, (now - firstDone) / (7 * DAY))) : 3;
  const spw = Math.min(3, Math.max(1, Math.round(new Set(done3.map((s) => s.date)).size / weeks)));
  const wtRaw = weightTrend(data, 28, dateKey(now));
  // gleiche Datenqualität wie überall: erst ab 6 Messungen über 14 Tage fließt der Trend ein (sonst neutral)
  const wt = trendReliable(wtRaw) ? wtRaw : null;
  const deficit = !!wt && wt.pctPerWeek <= -0.3;
  const out: MuscleGrowth[] = [];
  for (const meta of MUSCLES) {
    if (meta.indirectOnly) continue;
    const m = meta.id;
    const sets = setsIn.get(m) ?? 0;
    const weekly = sets / weeks;
    const target = personalTarget(data, m, spw);
    const maintain = Math.max(2, target / 3);
    const grow = Math.max(4, target * 0.6);
    const tr = strengthTrend(data, m, now);
    const trend = tr ? +tr.pct.toFixed(1) : null;
    const multi = tr ? +tr.multi.toFixed(1) : null;
    const vol = weeks < 1.5 ? `bisher ${fmtNum(sets)} Sätze` : `Ø ${fmtNum(weekly)} Sätze/Woche`;
    const since = weeks >= 3 ? 'Seit 3 Wochen' : `Seit Beginn der Aufzeichnung (${Math.max(1, Math.round((now - firstDone!) / DAY))} Tage)`;
    const trTxt = trend != null ? `Kraft (bester Satz) ${trend >= 0 ? '+' : ''}${fmtNum(trend, 0)} % in 4 Wochen` : 'Kraftverlauf noch zu kurz';
    let status: GrowthStatus;
    let text: string;
    if (!firstDone || (weekly < 0.25 && trend == null)) {
      status = firstDone ? 'low' : 'none';
      text = firstDone ? `${since} nicht trainiert – ohne Reiz baut der Muskel auf Dauer ab (Erhalt braucht ~${fmtNum(Math.round(maintain))} Sätze/Woche).` : 'Noch keine Trainings gespeichert.';
    } else if (trend != null && trend <= -3) {
      status = 'decline';
      text = `${trTxt} trotz ${vol} – Leistungsrückgang, Ursache unklar (häufig Ermüdung, Schlaf, Kalorien oder Pausen). Das ist kein Nachweis für Muskelverlust.`;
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
    // Folgesätze fallen deutlich stärker ab, obwohl der beste Satz hält: eigene Aussage statt eines „Rückgangs“
    if (trend != null && multi != null && trend > -3 && multi <= -5 && multi < trend - 4)
      text += ` Über alle Sätze ${fmtNum(multi)} %: Die Folgesätze fallen stärker ab als zuvor – eher Pausenlänge oder Ermüdung, kein Kraftverlust.`;
    out.push({ muscle: m, status, weekly: +weekly.toFixed(1), target, maintain, grow, trend, multi, points: tr?.points ?? 0, trendFrom: tr?.from ?? [], progress: tr?.details ?? [], text });
  }
  const withTr = out.filter((x) => x.trend != null);
  const cls = (v: number | null) => (v == null ? null : v >= 1 ? 'up' : v <= -3 ? 'down' : 'flat');
  const count = (k: 'trend' | 'multi') => ({
    up: withTr.filter((x) => cls(x[k]) === 'up').length,
    flat: withTr.filter((x) => cls(x[k]) === 'flat').length,
    down: withTr.filter((x) => cls(x[k]) === 'down').length,
  });
  const active = out.filter((x) => x.status !== 'none');
  const points = out.reduce((a, x) => a + x.points, 0);
  const historyDays = firstDone ? Math.max(0, (now - firstDone) / DAY) : 0;
  const signals: GrowthSignals = {
    stimulus: { grow: active.filter((x) => x.weekly >= x.grow).length, maintain: active.filter((x) => x.weekly >= x.maintain && x.weekly < x.grow).length, low: active.filter((x) => x.weekly < x.maintain).length },
    strength: count('trend'),
    multi: count('multi'),
    withTrend: withTr.length,
    muscles: active.length,
    points,
    historyDays,
    quality: historyDays < 21 || withTr.length < 2 ? 'low' : withTr.length < Math.max(4, active.length / 2) || points < 12 ? 'medium' : 'good',
  };
  return { muscles: out, weight: wt, deficit, weeks, signals };
}
