// Interaktivität: Session-RPE (Last, Sync, Planung), Wochen-Aufgaben, „Jetzt trainieren“-Auswahl, Muskel-Kurzinfo
import { defaultData } from './profile-fixture';
import { generateDemo } from '../src/lib/demo';
import { RPE_SCALE, recentHard, rpeLabel, sessionLoad } from '../src/engine/srpe';
import { weeklyQuests } from '../src/engine/quests';
import { lastForMuscle, pickForMuscle } from '../src/engine/muscleQuick';
import { painConflict } from '../src/engine/joints';
import { buildPlan, personalTarget, recommendMinutes } from '../src/engine/planner';
import { syncMerge } from '../src/lib/merge';
import { migrate } from '../src/lib/store';
import { rirConfirmed } from '../src/engine/style';
import { dateKey } from '../src/lib/utils';
import type { AppData, MuscleId, Session } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const data = generateDemo(defaultData() as unknown as AppData) as AppData;
const done = data.sessions.filter((s) => s.status === 'done').sort((a, b) => b.startedAt - a.startedAt);
const last = done[0];

// ── Session-RPE ──
ok(RPE_SCALE.length === 5 && RPE_SCALE.every((x, i) => i === 0 || x.value > RPE_SCALE[i - 1].value), '5 Stufen, aufsteigend (CR-10)');
const rated: Session = { ...last, rpe: 7, startedAt: 0, endedAt: 60 * 60000 };
ok(sessionLoad(rated) === 420, `Trainingslast = RPE × Minuten (7 × 60 = ${sessionLoad(rated)})`);
ok(sessionLoad({ ...last, rpe: undefined }) === null, 'ohne Bewertung keine Last');
ok(rpeLabel(9)?.label === 'Sehr hart' && rpeLabel(10)?.label === 'Maximal' && rpeLabel(3)?.label === 'Leicht', 'Beschriftung je Stufe');
const end = last.endedAt ?? last.startedAt;
const hardData = { sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, rpe: 9 } : s)) };
ok(!!recentHard(hardData, end + 20 * 3600e3), '„Sehr hart“ vor 20 h → zählt');
ok(!recentHard(hardData, end + 50 * 3600e3), '… nach 50 h nicht mehr');
ok(!recentHard({ sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, rpe: 7 } : s)) }, end + 20 * 3600e3), '„Hart“ → keine Reduktion');

// Planung: am Tag nach einer „Sehr hart“-Einheit weniger Zeitbudget (≈ −10 %), mit Begründung
const next = end + 24 * 3600e3;
const day = dateKey(new Date(next));
const base = { ...data, availability: { ...data.availability, [day]: 'yes' as const } };
const p0 = buildPlan(base, next).sessions.find((p) => p.date === day && !p.rest);
const p1 = buildPlan({ ...base, sessions: hardData.sessions }, next).sessions.find((p) => p.date === day && !p.rest);
if (p0 && p1) {
  const sets = (p: typeof p0) => p.exercises.reduce((a, e) => a + e.sets, 0);
  ok(p1.reasons.some((r) => /Sehr hart/.test(r)), 'Plan nennt die Bewertung als Grund');
  ok(sets(p1) <= sets(p0), `nach „Sehr hart“ nicht mehr Sätze (${sets(p0)} → ${sets(p1)})`);
} else console.log('  (kein Trainingstag am Folgetag – Planprüfung übersprungen)');

// Sync: die zuletzt abgegebene Bewertung gewinnt, auch wenn das andere Gerät später aktiv war
const a = { ...data, sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, rpe: 5, rpeAt: 1000 } : s)) };
const b = { ...data, sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, rpe: 9, rpeAt: 2000, endedAt: (s.endedAt ?? s.startedAt) - 1 } : s)) };
ok(syncMerge(a, b).sessions.find((s) => s.id === last.id)?.rpe === 9, 'Sync: neuere Bewertung gewinnt');
ok(syncMerge(b, a).sessions.find((s) => s.id === last.id)?.rpe === 9, 'Sync: Reihenfolge egal');
const c = { ...data, sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, rpe: undefined, rpeAt: undefined } : s)) };
ok(syncMerge(c, a).sessions.find((s) => s.id === last.id)?.rpe === 5, 'Sync: Bewertung geht nicht verloren');

// ── Wochen-Aufgaben ──
const tgt = (m: MuscleId) => personalTarget(data, m, data.settings.sessionsPerWeek);
const today = last.date;
const q = weeklyQuests(data, tgt, today);
ok(q.length === 4 && new Set(q.map((x) => x.id)).size === 4, '4 Aufgaben');
ok(q.every((x) => x.progress >= 0 && x.progress <= x.target && x.done === (x.progress >= x.target)), 'Fortschritt im Rahmen, erledigt = Ziel erreicht');
const qEmpty = weeklyQuests({ ...data, sessions: [] }, tgt, today);
ok(qEmpty.every((x) => !x.done && x.progress === 0), 'ohne Training nichts erledigt');
const qs = q.find((x) => x.id === 'sessions')!;
const weekCount = data.sessions.filter((s) => s.status === 'done' && s.date <= today && s.date >= dateKey(new Date(Date.parse(today) - ((new Date(today).getDay() + 6) % 7) * 864e5))).length;
ok(qs.progress === Math.min(weekCount, qs.target), `Einheiten diese Woche gezählt (${qs.progress})`);
const withPr = { ...data, sessions: data.sessions.map((s) => (s.id === last.id ? { ...s, prs: ['x'] } : s)) };
ok(weeklyQuests(withPr, tgt, today).find((x) => x.id === 'pr')!.done, 'Rekord in dieser Woche → Aufgabe erledigt');
ok(!weeklyQuests(withPr, tgt, dateKey(new Date(Date.parse(today) + 8 * 864e5))).find((x) => x.id === 'pr')!.done, 'neue Woche → Aufgaben beginnen von vorn');

// ── Jetzt trainieren ──
const picks = pickForMuscle(data, 'chest', { today: dateKey() });
ok(picks.length > 0 && picks.every((e) => e.primary === 'chest' || (e.muscles.chest ?? 0) >= 1), `Brust: passende Übungen (${picks.map((p) => p.id).join(', ')})`);
ok(picks.every((e) => e.location !== 'home'), 'im Gym keine Heim-Übungen');
const home = pickForMuscle(data, 'chest', { today: dateKey(), home: true });
ok(home.every((e) => e.location === 'home'), 'unterwegs nur Heim-Übungen');
const painPicks = pickForMuscle(data, 'chest', { today: dateKey(), pain: ['shoulder'] });
ok(painPicks.every((e) => !painConflict(e, ['shoulder']).length), 'Beschwerden werden beachtet');
ok(!pickForMuscle(data, 'chest', { today: dateKey(), exclude: picks.map((p) => p.id) }).some((e) => picks.includes(e)), 'bereits im Training → nicht doppelt');
const lf = lastForMuscle(data, 'quads');
ok(!!lf && lf.reps > 0, `letzte Übung für Quads: ${lf?.name} ${lf?.weight} × ${lf?.reps}`);
ok(lastForMuscle({ ...data, sessions: [] }, 'quads') === null, 'ohne Training: keine letzte Übung');

// ── MV-Vorauswahl ──
const setx = (o: object) => ({ id: 'x', weight: 10, reps: 10, rir: 0, failure: false, done: true, note: '', ...o }) as never;
ok(!rirConfirmed(setx({ failure: true, rirSet: false }), 1), 'MV aus der Vorauswahl (nicht angetippt) zählt nicht als bestätigt');
ok(rirConfirmed(setx({ failure: true, rirSet: true }), 1), 'aktiv gewähltes MV zählt');
ok(rirConfirmed(setx({ failure: true }), 1), 'ältere MV-Einträge (ohne Angabe) zählen weiter');
ok(migrate(JSON.parse(JSON.stringify({ ...data, settings: { ...data.settings, defaultMv: undefined } }))).settings.defaultMv !== false, 'Standard: MV vorausgewählt (auch für bestehende Profile)');
const ex2 = migrate({ ...data, exercises: data.exercises.map((e) => (e.id === 'pushdown' || e.id === 'hammer-curl' ? { ...e, unilateral: undefined } : e)) }).exercises;
ok(['pushdown', 'hammer-curl'].every((id) => ex2.find((e) => e.id === id)?.unilateral === true && ex2.find((e) => e.id === id)?.linkSides !== false), 'Trizepsdrücken am Kabel & Hammer Curls: pro Hand, verknüpft');

// ── Empfohlene Dauer ──
{
  const t0 = Date.now();
  const nextP = buildPlan(data, t0).sessions.find((q) => !q.rest);
  if (nextP) {
    const r = recommendMinutes(data, nextP.date, t0)!;
    ok(!!r && r.full % 15 === 0 && r.core <= r.full && r.coreSets >= 0.85 * r.fullSets, `Empfehlung ${nextP.date}: ${r?.full} min (${r?.fullSets} Sätze), kompakt ${r?.core} min (${r?.coreSets})`);
    const po = { ...data.planOptions, dayMinutes: { ...(data.planOptions.dayMinutes ?? {}), [nextP.date]: r.full } };
    const atRec = buildPlan({ ...data, planOptions: po }, t0).sessions.find((q) => q.date === nextP.date && !q.rest)!;
    ok(atRec.exercises.reduce((a, e) => a + e.sets, 0) === r.fullSets && atRec.estMinutes <= r.full, `mit der Empfehlung passt alles hinein (${atRec.estMinutes} ≤ ${r.full} min)`);
  }
}

// ── Dauer „Empfohlen“ als Standard ──
{
  const t0 = Date.now();
  const da = { ...data, settings: { ...data.settings, autoMinutes: true } };
  const pa = buildPlan(da, t0).sessions.find((q) => !q.rest);
  if (pa) {
    const r = recommendMinutes(da, pa.date, t0)!;
    ok(pa.exercises.reduce((a, e) => a + e.sets, 0) === r.fullSets, `automatisch: geplante Einheit enthält alles Empfohlene (${r.fullSets} Sätze, ~${pa.estMinutes} min)`);
    const fixed = { ...da, planOptions: { ...da.planOptions, dayMinutes: { ...(da.planOptions.dayMinutes ?? {}), [pa.date]: 45 } } };
    const pf = buildPlan(fixed, t0).sessions.find((q) => q.date === pa.date && !q.rest)!;
    ok(pf.estMinutes <= 50 && pf.exercises.reduce((a, e) => a + e.sets, 0) < r.fullSets, `fest gewählte 45 min gehen vor (~${pf.estMinutes} min)`);
  }
  ok(migrate(JSON.parse(JSON.stringify({ ...data, settings: { ...data.settings, autoMinutes: undefined } }))).settings.autoMinutes === true, 'bestehende Profile: Dauer standardmäßig „Empfohlen“');
}

// ── Leere abgeschlossene Trainings ──
const emptyS = { ...last, id: 'leer', exercises: [] } as Session;
const skippedS = { ...last, id: 'skip', startedAt: last.startedAt + 7e6, exercises: [{ ...last.exercises[0], uid: 'u1', skipped: true, sets: [] }] } as Session;
const m = migrate({ ...data, sessions: [...data.sessions, emptyS, skippedS] });
ok(!m.sessions.some((x) => x.id === 'leer') && !!m.deleted?.leer, 'leere Einheit wird beim Laden entfernt (mit Löschmarkierung)');
ok(m.sessions.some((x) => x.id === 'skip'), 'Einheit mit übersprungener Übung bleibt (Nachholen)');
ok(m.sessions.filter((x) => x.status === 'done').length === data.sessions.filter((x) => x.status === 'done').length + 1, 'alle echten Trainings bleiben erhalten');

console.log(fails ? `\n${fails} Fehler` : '\nAlle Interaktions-Tests bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
