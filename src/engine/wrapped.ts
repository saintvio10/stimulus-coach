import type { AppData, Exercise, MuscleId, Session } from '../lib/types';
import { MUSCLE } from '../lib/muscles';
import { addDays, dateKey, e1rm, MONTHS, parseKey, startOfWeek } from '../lib/utils';

/** Zeitraum für den Rückblick (Jahr oder Monat) */
export interface WrappedPeriod {
  key: string;
  kind: 'year' | 'month';
  label: string;
  /** für Überschriften: „dein Jahr 2026“ / „dein November“ */
  title: string;
  from: string;
  to: string;
}

export type DaySlot = 'morning' | 'midday' | 'evening' | 'night';
export const SLOT_LABEL: Record<DaySlot, string> = { morning: 'Morgens', midday: 'Mittags', evening: 'Abends', night: 'Nachts' };

export interface WrappedStats {
  period: WrappedPeriod;
  sessions: number;
  minutes: number;
  sets: number;
  reps: number;
  volumeKg: number;
  activeDays: number;
  /** Kalenderwochen im Zeitraum (bis heute) und davon mit Training */
  weeks: number;
  weeksTrained: number;
  bestStreakWeeks: number;
  /** je Kalenderwoche (ab der ersten Trainingswoche): trainiert? */
  weekMap: boolean[];
  favWeekday: { day: number; count: number } | null;
  slots: Record<DaySlot, number>;
  topSlot: DaySlot | null;
  topExercises: { id: string; name: string; sets: number; volume: number; ex?: Exercise }[];
  topMuscles: { id: MuscleId; label: string; sets: number }[];
  gains: { id: string; name: string; from: number; to: number; pct: number }[];
  prs: number;
  heaviest: { name: string; weight: number; reps: number } | null;
  longest: { date: string; minutes: number } | null;
  persona: { emoji: string; title: string; text: string };
  firstDate: string | null;
}

const doneIn = (data: AppData, p: WrappedPeriod) =>
  data.sessions.filter((s) => s.status === 'done' && s.date >= p.from && s.date <= p.to && s.exercises.some((e) => e.sets.some((x) => x.done))).sort((a, b) => a.startedAt - b.startedAt);

/** Zeiträume mit mindestens einem Training: aktuelles Jahr, Vorjahr, aktueller und letzter Monat */
export function wrappedPeriods(data: AppData, today = dateKey()): WrappedPeriod[] {
  const t = parseKey(today);
  const y = t.getFullYear();
  const m = t.getMonth();
  const pad = (n: number) => String(n).padStart(2, '0');
  const monthP = (yy: number, mm: number): WrappedPeriod => {
    const last = new Date(yy, mm + 1, 0).getDate();
    return { key: `${yy}-${pad(mm + 1)}`, kind: 'month', label: MONTHS[mm], title: `dein ${MONTHS[mm]}`, from: `${yy}-${pad(mm + 1)}-01`, to: `${yy}-${pad(mm + 1)}-${pad(last)}` };
  };
  const yearP = (yy: number): WrappedPeriod => ({ key: String(yy), kind: 'year', label: `Jahr ${yy}`, title: `dein Jahr ${yy}`, from: `${yy}-01-01`, to: `${yy}-12-31` });
  const cands = [yearP(y), monthP(y, m), m === 0 ? monthP(y - 1, 11) : monthP(y, m - 1), yearP(y - 1)];
  return cands.filter((p) => doneIn(data, p).length > 0);
}

const slotOf = (ts: number): DaySlot => {
  const h = new Date(ts).getHours();
  return h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 16 ? 'midday' : h >= 16 && h < 22 ? 'evening' : 'night';
};

/** Alles für den Rückblick eines Zeitraums – nur echte, abgeschlossene Trainings (keine Beispieldaten) */
export function wrappedStats(data: AppData, period: WrappedPeriod, today = dateKey()): WrappedStats {
  const list = doneIn(data, period);
  const exById = new Map(data.exercises.map((e) => [e.id, e]));
  let minutes = 0,
    sets = 0,
    reps = 0,
    volumeKg = 0,
    prs = 0;
  const days = new Set<string>();
  const wd = new Array(7).fill(0);
  const slots: Record<DaySlot, number> = { morning: 0, midday: 0, evening: 0, night: 0 };
  const exAgg = new Map<string, { sets: number; volume: number }>();
  const mAgg = new Map<MuscleId, number>();
  let heaviest: WrappedStats['heaviest'] = null;
  let longest: WrappedStats['longest'] = null;
  for (const s of list) {
    days.add(s.date);
    wd[parseKey(s.date).getDay()]++;
    slots[slotOf(s.startedAt)]++;
    const lastDone = Math.max(0, ...s.exercises.flatMap((e) => e.sets.map((x) => (x.done ? x.doneAt ?? 0 : 0))));
    const end = s.endedAt ?? (lastDone || s.startedAt);
    const min = Math.max(0, Math.min(240, (end - s.startedAt) / 60000));
    minutes += min;
    if (!longest || min > longest.minutes) longest = { date: s.date, minutes: Math.round(min) };
    for (const se of s.exercises) {
      if (se.skipped) continue;
      const ex = exById.get(se.exerciseId);
      const done = se.sets.filter((x) => x.done && (x.reps ?? 0) > 0);
      if (!done.length) continue;
      const a = exAgg.get(se.exerciseId) ?? { sets: 0, volume: 0 };
      for (const x of done) {
        const r = x.reps ?? 0;
        const w = x.weight ?? 0;
        const mult = 1; // wie in den übrigen Statistiken (Gewicht × Wdh. je Satz)
        sets++;
        reps += r * mult;
        volumeKg += w * r * mult;
        a.sets++;
        a.volume += w * r * mult;
        if (w > 0 && (!heaviest || w > heaviest.weight || (w === heaviest.weight && r > heaviest.reps))) heaviest = { name: ex?.name ?? se.exerciseId, weight: w, reps: r };
      }
      exAgg.set(se.exerciseId, a);
      if (ex) mAgg.set(ex.primary, (mAgg.get(ex.primary) ?? 0) + done.length);
    }
  }
  // Wochen
  const firstWeek = startOfWeek(period.from);
  const lastDay = period.to < today ? period.to : today;
  const trainedWeeks = new Set(list.map((s) => startOfWeek(s.date)));
  let weeks = 0,
    best = 0,
    run = 0;
  const weekMap: boolean[] = [];
  // ab der ersten trainierten Woche zählen (der Rückblick beginnt, wenn du angefangen hast)
  const startW = list.length ? startOfWeek(list[0].date) : firstWeek;
  const thisWeek = startOfWeek(today);
  for (let w = startW; w <= lastDay; w = addDays(w, 7)) {
    // laufende Woche ohne Training zählt (noch) nicht als verpasst
    if (w === thisWeek && !trainedWeeks.has(w)) continue;
    weeks++;
    weekMap.push(trainedWeeks.has(w));
    if (trainedWeeks.has(w)) best = Math.max(best, ++run);
    else run = 0;
  }
  // Rekorde: wie beim Abschluss einer Einheit (neues Höchstgewicht oder e1RM +0,5 % gegenüber allem davor)
  {
    const all = data.sessions.filter((s) => s.status === 'done').sort((a, b) => a.startedAt - b.startedAt);
    const rec = new Map<string, { w: number; e: number }>();
    const inP = new Set(list.map((s) => s.id));
    for (const s of all) {
      for (const se of s.exercises) {
        const done = se.sets.filter((x) => x.done && (x.weight ?? 0) > 0 && (x.reps ?? 0) > 0);
        if (!done.length) continue;
        const w = Math.max(...done.map((x) => x.weight!));
        const e = Math.max(...done.map((x) => e1rm(x.weight!, x.reps!)));
        const prev = rec.get(se.exerciseId);
        if (prev && inP.has(s.id) && (w > prev.w || e > prev.e * 1.005)) prs++;
        rec.set(se.exerciseId, { w: Math.max(w, prev?.w ?? 0), e: Math.max(e, prev?.e ?? 0) });
      }
    }
  }
  const favIdx = wd.reduce((bi, v, i) => (v > wd[bi] ? i : bi), 0);
  const topSlot = list.length ? (Object.entries(slots).sort((a, b) => b[1] - a[1])[0][0] as DaySlot) : null;
  const topExercises = [...exAgg.entries()]
    .map(([id, v]) => ({ id, name: exById.get(id)?.name ?? id, ex: exById.get(id), ...v }))
    .sort((a, b) => b.sets - a.sets || b.volume - a.volume)
    .slice(0, 5);
  const topMuscles = [...mAgg.entries()]
    .filter(([m]) => MUSCLE[m])
    .map(([id, n]) => ({ id, label: MUSCLE[id].label, sets: n }))
    .sort((a, b) => b.sets - a.sets)
    .slice(0, 5);
  // Kraftzuwachs: bestes e1RM der ersten Einheit vs. bestes e1RM im Zeitraum (nur reine Leistung, ohne RIR)
  const gains: WrappedStats['gains'] = [];
  for (const id of exAgg.keys()) {
    const pts = list
      .map((s) => {
        const sets = s.exercises.filter((e) => e.exerciseId === id && !e.skipped).flatMap((e) => e.sets.filter((x) => x.done && (x.weight ?? 0) > 0 && (x.reps ?? 0) > 0));
        return sets.length ? Math.max(...sets.map((x) => e1rm(x.weight!, Math.min(x.repsL ?? x.reps!, x.repsR ?? x.reps!)))) : null;
      })
      .filter((v): v is number => v != null);
    if (pts.length < 2) continue;
    const from = pts[0];
    const to = Math.max(...pts.slice(1));
    const pct = ((to - from) / from) * 100;
    if (pct >= 1) gains.push({ id, name: exById.get(id)?.name ?? id, from: Math.round(from * 10) / 10, to: Math.round(to * 10) / 10, pct: Math.round(pct * 10) / 10 });
  }
  gains.sort((a, b) => b.pct - a.pct);

  const base: Omit<WrappedStats, 'persona'> = {
    period,
    sessions: list.length,
    minutes: Math.round(minutes),
    sets,
    reps,
    volumeKg: Math.round(volumeKg),
    activeDays: days.size,
    weeks,
    weeksTrained: trainedWeeks.size,
    bestStreakWeeks: best,
    weekMap,
    favWeekday: list.length ? { day: favIdx, count: wd[favIdx] } : null,
    slots,
    topSlot,
    topExercises,
    topMuscles,
    gains: gains.slice(0, 3),
    prs,
    heaviest,
    longest,
    firstDate: list[0]?.date ?? null,
  };
  return { ...base, persona: personaOf(base) };
}

/** Trainingstyp – das Auffälligste am Zeitraum, augenzwinkernd formuliert */
export function personaOf(s: Omit<WrappedStats, 'persona'>): WrappedStats['persona'] {
  const n = Math.max(1, s.sessions);
  const share = (k: DaySlot) => s.slots[k] / n;
  const setsPer = s.sets / n;
  const consistency = s.weeks ? s.weeksTrained / s.weeks : 0;
  const topGain = s.gains[0]?.pct ?? 0;
  if (s.sessions >= 4 && share('morning') >= 0.6) return { emoji: '🌅', title: 'Der Frühaufsteher', text: 'Während andere noch schlafen, ist dein Training schon erledigt.' };
  if (s.sessions >= 4 && share('night') >= 0.5) return { emoji: '🦉', title: 'Die Nachteule', text: 'Leere Halle, volle Konzentration – du trainierst, wenn andere schlafen.' };
  if (topGain >= 10) return { emoji: '⚡', title: 'Das Kraftpaket', text: `+${Math.round(topGain)} % bei ${s.gains[0].name} – deine Kurven zeigen steil nach oben.` };
  if (s.weeks >= 4 && consistency >= 0.85) return { emoji: '🧱', title: 'Die Konstante', text: `In ${s.weeksTrained} von ${s.weeks} Wochen trainiert. Genau so entsteht Fortschritt.` };
  if (setsPer >= 22) return { emoji: '🏭', title: 'Die Volumen-Maschine', text: `Im Schnitt ${Math.round(setsPer)} Sätze pro Einheit – du lässt nichts liegen.` };
  if (s.prs >= 5) return { emoji: '🏆', title: 'Der Rekordjäger', text: `${s.prs} Rekorde – du suchst die Grenze und verschiebst sie.` };
  if (s.sessions <= 6) return { emoji: '🚀', title: 'Der Durchstarter', text: 'Der Anfang ist gemacht – und der ist der schwerste Teil.' };
  return { emoji: '💪', title: 'Der Dranbleiber', text: 'Einheit für Einheit, Satz für Satz. Unspektakulär? Nein – genau das wirkt.' };
}

/** anschaulicher Vergleich für die bewegte Last */
export function tonnageCompare(kg: number): { n: number; what: string; emoji: string } {
  const opts = [
    { per: 150_000, what: 'Blauwale', emoji: '🐋' },
    { per: 6_000, what: 'Elefanten', emoji: '🐘' },
    { per: 1_500, what: 'Autos', emoji: '🚗' },
    { per: 450, what: 'Konzertflügel', emoji: '🎹' },
    { per: 80, what: 'Menschen', emoji: '🧍' },
  ];
  const o = opts.find((x) => kg / x.per >= 2) ?? opts[opts.length - 1];
  return { n: Math.round((kg / o.per) * 10) / 10, what: o.what, emoji: o.emoji };
}

export const isWrappedSeason = (today = dateKey()) => {
  const m = parseKey(today).getMonth();
  return m === 11 || m === 0;
};
export type { Session };
