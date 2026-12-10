import type { AppData, Exercise, Session } from '../lib/types';
import { DAY, addDays, dateKey, e1rm, parseKey, startOfWeek, fmtNum } from '../lib/utils';
import { intakeStats } from './meals';

export interface PR {
  exerciseId: string;
  kind: 'e1rm' | 'weight' | 'reps';
  value: number;
  weight: number;
  reps: number;
  date: string;
}

export function doneSessions(data: AppData): Session[] {
  return data.sessions.filter((s) => s.status === 'done').sort((a, b) => a.startedAt - b.startedAt);
}

/** Bestwerte pro Übung (geschätztes 1RM, Höchstgewicht) */
export function personalRecords(sessions: Session[]): Map<string, { e1rm: PR; weight: PR }> {
  const out = new Map<string, { e1rm: PR; weight: PR }>();
  for (const s of sessions) {
    if (s.status !== 'done') continue;
    for (const se of s.exercises) {
      for (const set of se.sets) {
        if (!set.done || !set.weight || !set.reps) continue;
        // Rekorde aus tatsächlicher Leistung (ohne RIR-Zuschlag)
        const est = e1rm(set.weight, set.reps);
        const cur = out.get(se.exerciseId);
        const mk = (kind: PR['kind'], value: number): PR => ({ exerciseId: se.exerciseId, kind, value, weight: set.weight!, reps: set.reps!, date: s.date });
        if (!cur) out.set(se.exerciseId, { e1rm: mk('e1rm', est), weight: mk('weight', set.weight) });
        else {
          if (est > cur.e1rm.value) cur.e1rm = mk('e1rm', est);
          if (set.weight > cur.weight.value || (set.weight === cur.weight.value && set.reps > cur.weight.reps)) cur.weight = mk('weight', set.weight);
        }
      }
    }
  }
  return out;
}

/** Neue Rekorde einer Einheit im Vergleich zur Historie davor */
export function detectPRs(session: Session, history: Session[], exercises: Exercise[]): string[] {
  const before = personalRecords(history.filter((s) => s.id !== session.id && s.status === 'done'));
  const name = new Map(exercises.map((e) => [e.id, e.name]));
  const out: string[] = [];
  for (const se of session.exercises) {
    const done = se.sets.filter((x) => x.done && x.weight && x.reps);
    if (!done.length) continue;
    const prev = before.get(se.exerciseId);
    const bestSet = done.reduce((b, x) => (e1rm(x.weight!, x.reps!) > e1rm(b.weight!, b.reps!) ? x : b));
    const est = e1rm(bestSet.weight!, bestSet.reps!);
    const maxW = Math.max(...done.map((x) => x.weight!));
    if (!prev) continue; // erstes Mal = kein Rekord
    if (maxW > prev.weight.value) out.push(`${name.get(se.exerciseId)}: neues Höchstgewicht ${fmtNum(maxW)} kg`);
    else if (est > prev.e1rm.value * 1.005) out.push(`${name.get(se.exerciseId)}: neues e1RM ${fmtNum(est)} kg (${fmtNum(bestSet.weight!)} × ${bestSet.reps})`);
  }
  return out;
}

export interface ExercisePoint {
  date: string;
  t: number;
  e1rm: number;
  topWeight: number;
  bestReps: number;
  totalReps: number;
  volume: number;
}

export function exerciseSeries(exerciseId: string, sessions: Session[]): ExercisePoint[] {
  const out: ExercisePoint[] = [];
  for (const s of sessions) {
    if (s.status !== 'done') continue;
    for (const se of s.exercises) {
      if (se.exerciseId !== exerciseId) continue;
      const done = se.sets.filter((x) => x.done && x.weight != null && x.weight > 0 && x.reps);
      if (!done.length) continue;
      const topWeight = Math.max(...done.map((x) => x.weight!));
      out.push({
        date: s.date,
        t: parseKey(s.date).getTime(),
        // Leistung aus geschafften Wdh. (wie bei den Rekorden) – keine Reserve-Zuschläge
        e1rm: +Math.max(...done.map((x) => e1rm(x.weight!, x.reps!))).toFixed(1),
        topWeight,
        bestReps: Math.max(...done.filter((x) => x.weight === topWeight).map((x) => x.reps!)),
        totalReps: done.reduce((a, x) => a + x.reps!, 0),
        volume: done.reduce((a, x) => a + x.weight! * x.reps!, 0),
      });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

export function sessionVolume(s: Session): number {
  return s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).reduce((b, x) => b + (x.weight ?? 0) * (x.reps ?? 0), 0), 0);
}

export function sessionSets(s: Session): number {
  return s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
}

/** Wochenserie: aufeinanderfolgende Kalenderwochen mit ≥ 1 Training (aktuelle Woche zählt, sobald trainiert) */
/** Joker-Regeln der Wochen-Serie */
export const STREAK_JOKER = { start: 1, every: 4, max: 2 } as const;

export interface StreakInfo {
  /** erfüllte Wochen der laufenden Serie (die aktuelle Woche zählt, sobald ihr Ziel erreicht ist) */
  weeks: number;
  /** verfügbare Joker – jeder rettet eine verpasste Woche */
  jokers: number;
  /** Wochenbeginn der zuletzt per Joker geretteten Woche (in der laufenden Serie) */
  lastSaved: string | null;
  /** erfüllte Wochen bis zum nächsten Joker (0, wenn schon das Maximum da ist) */
  toNextJoker: number;
  goal: number;
  /** Einheiten in der laufenden Woche (bis einschließlich `today`) */
  thisWeek: number;
  /** längste Serie überhaupt (erfüllte Wochen) */
  best: number;
}

/**
 * Fehlertolerante Wochen-Serie: Eine Woche zählt (+1), wenn das Wochenziel (Einheiten/Woche) erreicht ist.
 * Trainiert, aber unter dem Ziel → die Serie hält, wächst aber nicht. Gar nicht trainiert → ein Joker rettet die
 * Serie (zählt aber nicht mit).
 * Start mit 1 Joker, +1 je 4 erfüllte Wochen, max. 2. Ohne Joker beginnt die Serie von vorn.
 * Hintergrund: einzelne Ausfälle schaden dem Gewohnheitsaufbau kaum (Lally et al. 2010), ein Zurücksetzen auf null
 * nach einem Ausrutscher demotiviert dagegen stark („what-the-hell effect“).
 */
export function streakInfo(sessions: Session[], goal: number, today = dateKey()): StreakInfo {
  const g = Math.max(1, Math.round(goal || 1));
  const count = new Map<string, number>();
  for (const s of sessions) if (s.status === 'done' && s.date <= today) count.set(startOfWeek(s.date), (count.get(startOfWeek(s.date)) ?? 0) + 1);
  const cw = startOfWeek(today);
  const thisWeek = count.get(cw) ?? 0;
  let weeks = 0,
    jokers: number = STREAK_JOKER.start,
    since = 0,
    best = 0,
    lastSaved: string | null = null;
  const hit = () => {
    weeks++;
    since++;
    if (since >= STREAK_JOKER.every) {
      since = 0;
      if (jokers < STREAK_JOKER.max) jokers++;
    }
    best = Math.max(best, weeks);
  };
  const first = [...count.keys()].sort()[0];
  if (first)
    for (let w = first; w < cw; w = addDays(w, 7)) {
      const n = count.get(w) ?? 0;
      if (n >= g) hit();
      else if (n > 0) {
        // trainiert, aber unter dem Ziel: Serie hält (wächst nicht) – jedes Training zählt
      } else if (weeks > 0 && jokers > 0) {
        jokers--;
        lastSaved = w;
      } else {
        weeks = 0;
        since = 0;
        jokers = STREAK_JOKER.start;
        lastSaved = null;
      }
    }
  if (thisWeek >= g) hit();
  return { weeks, jokers, lastSaved, toNextJoker: jokers >= STREAK_JOKER.max ? 0 : STREAK_JOKER.every - since, goal: g, thisWeek, best };
}

/** Wochen-Serie (Anzahl erfüllter Wochen, siehe streakInfo) */
export function weekStreak(sessions: Session[], today = dateKey(), goal = 1): number {
  return streakInfo(sessions, goal, today).weeks;
}

export function avgDurationMin(sessions: Session[]): number | null {
  // nachgetragene Trainings haben nur eine geschätzte Dauer → nicht in den Durchschnitt
  const d = sessions.filter((s) => s.status === 'done' && s.endedAt && !s.backfill).map((s) => (s.endedAt! - s.startedAt) / 60000);
  if (!d.length) return null;
  return Math.round(d.reduce((a, b) => a + b, 0) / d.length);
}

export type RangeKey = '1W' | '1M' | '3M' | '6M' | '1J';
export const RANGE_DAYS: Record<RangeKey, number> = { '1W': 7, '1M': 30, '3M': 91, '6M': 182, '1J': 365 };

export function inRange(dateStr: string, range: RangeKey, today = dateKey()): boolean {
  const t = parseKey(dateStr).getTime();
  return t >= parseKey(today).getTime() - RANGE_DAYS[range] * DAY;
}

/** Wochenweise Aggregation */
export function weeklyBuckets(sessions: Session[], range: RangeKey, today = dateKey()) {
  const n = Math.max(1, Math.ceil(RANGE_DAYS[range] / 7));
  const out: { week: string; label: string; sessions: number; volume: number; sets: number }[] = [];
  const first = addDays(startOfWeek(today), -(n - 1) * 7);
  for (let i = 0; i < n; i++) {
    const w = addDays(first, i * 7);
    const d = parseKey(w);
    out.push({ week: w, label: `${d.getDate()}.${d.getMonth() + 1}.`, sessions: 0, volume: 0, sets: 0 });
  }
  for (const s of sessions) {
    if (s.status !== 'done') continue;
    const b = out.find((x) => x.week === startOfWeek(s.date));
    if (!b) continue;
    b.sessions++;
    b.volume += sessionVolume(s);
    b.sets += sessionSets(s);
  }
  return out;
}

/** Lineare Regression Gewicht ~ Zeit, kg pro Woche */
/**
 * Gewichtstrend als robuste Steigung (Theil-Sen: Median aller Paar-Steigungen) – einzelne Ausreißer
 * (Wasser, Salz, späte Mahlzeit) verschieben ihn kaum, anders als eine einfache Regression.
 * `since`: nur Messungen ab diesem Datum (z. B. nach einer Kalorienänderung).
 */
export function weightTrend(data: AppData, days = 21, today = dateKey(), since?: string) {
  const from = parseKey(today).getTime() - days * DAY;
  const pts = data.body
    .filter((b) => b.weight && parseKey(b.date).getTime() >= from && b.date <= today && (!since || b.date >= since))
    .map((b) => ({ x: parseKey(b.date).getTime() / DAY, y: b.weight! }))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 3) return null;
  const span = pts[pts.length - 1].x - pts[0].x;
  if (span < 10) return null;
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (pts[j].x - pts[i].x >= 1) slopes.push((pts[j].y - pts[i].y) / (pts[j].x - pts[i].x));
  if (!slopes.length) return null;
  slopes.sort((a, b) => a - b);
  const slopeDay = slopes.length % 2 ? slopes[(slopes.length - 1) / 2] : (slopes[slopes.length / 2 - 1] + slopes[slopes.length / 2]) / 2;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  return { perWeek: slopeDay * 7, pctPerWeek: ((slopeDay * 7) / my) * 100, mean: my, n: pts.length, span };
}

/**
 * Zielkorridor der Gewichtszunahme (% Körpergewicht/Woche) im Aufbau:
 * Einsteiger/Fortgeschrittene 0,25–0,5 %, Erfahrene am unteren Ende (Iraki et al. 2019: ~10–20 % Überschuss,
 * Erfahrene konservativer). Die Grenze für Erfahrene (0,1–0,3 %) ist eine Modellannahme der App.
 */
export function gainCorridor(exp: AppData['profile']['experience'] | undefined): [number, number] {
  return exp === 'advanced' ? [0.1, 0.3] : [0.25, 0.5];
}

/** Mindestabstand zwischen zwei Kalorienänderungen und Mindest-Datenbasis */
export const KCAL_MIN_DAYS = 14;
export const KCAL_MIN_POINTS = 6;

export function calorieAdvice(data: AppData, today = dateKey()) {
  const [lo, hi] = gainCorridor(data.profile.experience);
  const changed = data.settings.kcalChangedOn;
  const sinceChange = changed ? Math.round((parseKey(today).getTime() - parseKey(changed).getTime()) / DAY) : Infinity;
  // Nach einer Änderung nur Messungen danach werten (das Gewicht reagiert verzögert) und mind. 14 Tage abwarten
  const tr = weightTrend(data, 28, today, changed && sinceChange < 28 ? changed : undefined);
  const corridorTxt = `${fmtNum(lo, 2)}–${fmtNum(hi, 2)} %/Woche`;
  if (!tr || tr.n < KCAL_MIN_POINTS || tr.span < KCAL_MIN_DAYS || sinceChange < KCAL_MIN_DAYS)
    return {
      status: 'unknown' as const,
      title: sinceChange < KCAL_MIN_DAYS ? 'Neues Ziel wirkt noch' : 'Noch zu wenige Daten',
      text:
        sinceChange < KCAL_MIN_DAYS
          ? `Dein Kalorienziel wurde vor ${sinceChange} Tagen angepasst. Das Gewicht reagiert verzögert – die nächste Bewertung kommt frühestens nach ${KCAL_MIN_DAYS} Tagen mit neuen Messungen.`
          : `Für eine verlässliche Empfehlung braucht die App mind. ${KCAL_MIN_POINTS} Messungen über ≥ ${KCAL_MIN_DAYS} Tage (am besten morgens nüchtern, gern täglich). Einzelne Messungen schwanken um ±1 kg durch Wasser und Salz.`,
      delta: 0,
      trend: tr,
    };
  const pct = tr.pctPerWeek;
  const w = tr.mean;
  // Größe der Anpassung aus der Abweichung zur Korridormitte: 1 kg Körpermasse ≈ 7700 kcal (grobe Näherung), gerundet,
  // begrenzt auf 100–250 kcal pro Schritt – lieber in kleinen Schritten nachsteuern als pendeln
  const step = (devPct: number) => Math.round(Math.min(250, Math.max(100, ((Math.abs(devPct) / 100) * w * 7700) / 7)) / 50) * 50;
  const clampStep = (kcal: number) => Math.round(Math.min(250, Math.max(100, Math.abs(kcal))) / 50) * 50;
  const mid = (lo + hi) / 2;
  const targetMid = (data.settings.targets.kcalMin + data.settings.targets.kcalMax) / 2;
  // Tatsächliche Zufuhr im selben Zeitraum – nur vollständig erfasste Tage (ein einzelner Snack ist kein Ernährungstag)
  const from = changed && sinceChange < 28 ? changed : addDays(today, -28);
  const intake = intakeStats(data.nutrition ?? {}, from, addDays(today, -1));
  const enough = intake.complete >= 7 && intake.avgKcal != null;
  const trendTxt = `Trend ${tr.perWeek >= 0 ? '+' : ''}${fmtNum(tr.perWeek, 2)} kg/Woche (${fmtNum(pct, 2)} %, ${tr.n} Messungen über ${Math.round(tr.span)} Tage), Zielkorridor ${corridorTxt}.`;
  const status0 = pct < lo - 0.05 ? 'low' : pct > hi + 0.05 ? 'high' : 'ok';
  const base = { trend: tr, intake, basis: enough ? ('trend+intake' as const) : ('trend' as const) };
  if (enough) {
    const avg = intake.avgKcal!;
    // Energiebilanz: Bedarf ≈ Zufuhr − Gewichtsänderung × 7700 kcal/kg
    const tdee = Math.round((avg - (tr.perWeek * 7700) / 7) / 50) * 50;
    const want = tdee + ((mid / 100) * w * 7700) / 7;
    const gap = avg - targetMid;
    const intakeTxt = `Ø-Zufuhr ${fmtNum(avg, 0)} kcal aus ${intake.complete} vollständig erfassten Tagen${intake.partial ? ` (${intake.partial} unvollständige nicht gezählt)` : ''} → geschätzter Bedarf ≈ ${fmtNum(tdee, 0)} kcal.`;
    if (status0 === 'low' && gap < -150)
      return { ...base, status: 'adherence' as const, title: 'Ziel wird nicht erreicht', text: `${trendTxt} ${intakeTxt} Du isst im Schnitt ${fmtNum(-gap, 0)} kcal unter deinem Ziel – erst das bestehende Ziel erreichen, eine Erhöhung würde nichts ändern.`, delta: 0 };
    if (status0 === 'high' && gap > 150)
      return { ...base, status: 'adherence' as const, title: 'Über dem Ziel gegessen', text: `${trendTxt} ${intakeTxt} Du isst im Schnitt ${fmtNum(gap, 0)} kcal über deinem Ziel – erst das bestehende Ziel einhalten, bevor es gesenkt wird.`, delta: 0 };
    if (status0 === 'low') {
      const d = clampStep(Math.max(0, want - targetMid));
      return { ...base, status: 'low' as const, title: 'Zunahme zu langsam', text: `${trendTxt} ${intakeTxt} Für die Korridormitte bräuchtest du ≈ ${fmtNum(Math.round(want / 50) * 50, 0)} kcal. Empfehlung: +${d} kcal pro Tag, dann ${KCAL_MIN_DAYS} Tage beobachten.`, delta: d };
    }
    if (status0 === 'high') {
      const d = clampStep(Math.max(0, targetMid - want));
      return { ...base, status: 'high' as const, title: 'Zunahme recht schnell', text: `${trendTxt} ${intakeTxt} Darüber steigt vor allem der Fettanteil. Empfehlung: −${d} kcal pro Tag, dann ${KCAL_MIN_DAYS} Tage beobachten.`, delta: -d };
    }
    return { ...base, status: 'ok' as const, title: 'Im Zielkorridor', text: `${trendTxt} ${intakeTxt} Kalorien beibehalten.`, delta: 0 };
  }
  // Ernährungsdaten reichen nicht: nur Gewichtstrend, Unsicherheit offen benennen
  const unsure = ` Unsicher: Ernährung nur an ${intake.complete} von ${intake.days} Tagen vollständig erfasst${intake.partial ? ` (${intake.partial} teilweise)` : ''} – ob du dein Ziel tatsächlich isst, ist unklar. Die Empfehlung stützt sich nur auf den Gewichtstrend; markiere vollständige Tage (mind. 7), dann fließt deine echte Zufuhr ein.`;
  if (status0 === 'low') {
    const d = step(mid - pct);
    return { ...base, status: 'low' as const, title: 'Zunahme zu langsam', text: `${trendTxt} Empfehlung: +${d} kcal pro Tag, dann ${KCAL_MIN_DAYS} Tage beobachten.${unsure}`, delta: d };
  }
  if (status0 === 'high') {
    const d = step(pct - mid);
    return { ...base, status: 'high' as const, title: 'Zunahme recht schnell', text: `${trendTxt} Darüber steigt vor allem der Fettanteil. Empfehlung: −${d} kcal pro Tag, dann ${KCAL_MIN_DAYS} Tage beobachten.${unsure}`, delta: -d };
  }
  return { ...base, status: 'ok' as const, title: 'Im Zielkorridor', text: `${trendTxt} Kalorien beibehalten.${intake.complete < 7 ? ' (Ernährungsdaten unvollständig – Bewertung nur aus dem Gewicht.)' : ''}`, delta: 0 };
}

/**
 * Eine gemeinsame Bewertung des Gewichtstrends für alle Ansichten (Aufbau-Karte, Kalorien, Rückblick):
 * Datenqualität (vorläufig unter 6 Messungen / 14 Tagen) und Lage zum persönlichen Zielkorridor.
 */
/** Trend belastbar genug für Aussagen (Aufbau-Bewertung): ≥ 4 Messungen über ≥ 14 Tage. Kalorienänderungen verlangen strenger 6 Messungen. */
export const TREND_MIN_POINTS = 4;
export function trendReliable(tr: { n: number; span: number } | null): boolean {
  return !!tr && tr.n >= TREND_MIN_POINTS && tr.span >= KCAL_MIN_DAYS;
}

export function weightTrendVerdict(data: AppData, today = dateKey()) {
  const tr = weightTrend(data, 28, today);
  const [lo, hi] = gainCorridor(data.profile.experience);
  if (!tr) return { trend: null, prelim: true, zone: 'none' as const, text: `Trag dein Gewicht regelmäßig ein (am besten morgens) – ab ${TREND_MIN_POINTS} Messungen über ${KCAL_MIN_DAYS} Tage bewertet die App den Trend.` };
  const prelim = !trendReliable(tr);
  const pct = tr.pctPerWeek;
  const zone = pct <= -0.3 ? ('deficit' as const) : pct < 0.05 ? ('flat' as const) : pct < lo - 0.05 ? ('slow' as const) : pct > hi + 0.05 ? ('fast' as const) : ('corridor' as const);
  const head = `${pct >= 0 ? '+' : ''}${fmtNum(pct, 2)} % pro Woche`;
  const corr = `${fmtNum(lo, 2)}–${fmtNum(hi, 2)} %`;
  const text = prelim
    ? `${head} – vorläufig (${tr.n} Messungen über ${Math.round(tr.span)} Tage). Für eine Bewertung braucht es ≥ ${TREND_MIN_POINTS} Messungen über ≥ ${KCAL_MIN_DAYS} Tage; Wasser und Salz lassen einzelne Werte um ±1 kg schwanken.`
    : zone === 'deficit'
      ? `${head} – im Defizit wird Aufbau gebremst, Kraft und Muskeln eher gehalten.`
      : zone === 'flat'
        ? `${head} – etwa gleichbleibend: Aufbau ist möglich, aber langsamer als mit leichtem Überschuss.`
        : zone === 'slow'
          ? `${head} – leichte Zunahme, unter deinem Zielkorridor (${corr}).`
          : zone === 'fast'
            ? `${head} – schneller als dein Zielkorridor (${corr}): eher zu viel Überschuss, darüber steigt vor allem der Fettanteil.`
            : `${head} – im Zielkorridor (${corr}): gute Voraussetzung für Aufbau.`;
  return { trend: tr, prelim, zone, text };
}

/**
 * Startempfehlung für Kalorien, solange der Gewichtsverlauf noch nicht reicht.
 * Grundumsatz nach Mifflin-St Jeor (mit Geschlecht, Größe, Alter), sonst grob ~21 kcal/kg;
 * mal Aktivitätsfaktor aus den Trainingseinheiten der letzten 4 Wochen (1,45 + 0,05 je Einheit/Woche, max. 1,7);
 * plus Aufbau-Überschuss: +10 % (Einsteiger/Fortgeschrittene), +5 % (sehr erfahren – langsamere Zunahme sinnvoll).
 * Nach ~2 Wochen mit Messungen übernimmt die Empfehlung aus dem echten Gewichtstrend.
 */
export function startingCalories(data: AppData, today = dateKey()) {
  const from = addDays(today, -14);
  const ws = (data.body ?? []).filter((b) => b.weight && b.date >= from && b.date <= today).map((b) => b.weight!);
  const weight = ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : data.profile.weight;
  // Trainings pro Woche: nur über den Zeitraum, seit dem es Einträge gibt (wer erst seit 5 Tagen loggt, trainiert nicht 1×/Woche)
  const recent = (data.sessions ?? []).filter((x) => x.status === 'done' && x.date >= addDays(today, -28) && x.date <= today);
  const first = recent.reduce((m, x) => (x.date < m ? x.date : m), today);
  const spanDays = Math.max(7, Math.round((parseKey(today).getTime() - parseKey(first).getTime()) / DAY) + 1);
  const logged = recent.length ? Math.min(6, recent.length / (spanDays / 7)) : 0;
  const planned = data.settings.sessionsPerWeek ?? 3;
  const perWeek = spanDays >= 21 && recent.length ? logged : Math.max(logged, planned);
  const pal = Math.min(1.7, 1.45 + 0.05 * Math.min(5, perWeek));
  const { age, height, sex } = data.profile;
  const mifflin = sex && age > 0 && height > 0;
  const bmr = mifflin ? 10 * weight + 6.25 * height - 5 * age + (sex === 'm' ? 5 : -161) : 21 * weight;
  const maintenance = Math.round((bmr * pal) / 50) * 50;
  const surplusPct = data.profile.experience === 'advanced' ? 0.05 : 0.1;
  const rec = Math.round((maintenance * (1 + surplusPct)) / 50) * 50;
  return { weight, perWeek, pal, maintenance, surplusPct, rec, basis: mifflin ? ('mifflin' as const) : ('weight' as const) };
}

/**
 * Automatische Kalorienanpassung: dieselbe Regel wie die Empfehlung (Gewichtstrend vs. Aufbau-Korridor, ≥ 6 Messungen über
 * ≥ 14 Tage, frühestens 14 Tage nach der letzten Änderung, Schritte 100–250 kcal) – nur ohne Knopfdruck.
 * Nimmst du langsamer zu als geplant (der Bedarf steigt mit dem Gewicht), geht das Ziel hoch; zu schnell → runter.
 * Mit Beispieldaten nie (die sind nicht deine).
 */
export function autoCalorieChange(data: AppData, today = dateKey()): { delta: number; reason: string } | null {
  if (data.settings.kcalAuto === false) return null;
  if ((data.body ?? []).some((b) => b.demo)) return null;
  const a = calorieAdvice(data, today);
  if ((a.status !== 'low' && a.status !== 'high') || !a.delta) return null;
  return { delta: a.delta, reason: a.title };
}

export function applyCalorieChange(d: AppData, delta: number, reason: string, auto: boolean, today = dateKey()) {
  const from = Math.round((d.settings.targets.kcalMin + d.settings.targets.kcalMax) / 2);
  d.settings.targets.kcalMin += delta;
  d.settings.targets.kcalMax += delta;
  d.settings.kcalChangedOn = today;
  d.settings.kcalLog = [...(d.settings.kcalLog ?? []), { date: today, from, to: from + delta, reason, auto }].slice(-20);
}
