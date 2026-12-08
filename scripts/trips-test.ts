// Reisen & geplante Sporttermine: Planung passt Übungen an, erklärt es; Geplantes zählt nicht als absolviert
import { generateDemo } from '../src/lib/demo';
import { defaultData } from './profile-fixture';
import { buildPlan } from '../src/engine/planner';
import { allEvents } from '../src/engine/activities';
import { computeAllStates } from '../src/engine/fatigue';
import { overallStats } from '../src/engine/sessionStats';
import { activityCounts, pendingConfirm, tripOn } from '../src/engine/trips';
import { addDays, dateKey } from '../src/lib/utils';
import type { AppData, Trip } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const now = Date.now();
const today = dateKey(now);
const base = () => {
  const d = generateDemo(defaultData() as unknown as AppData) as AppData;
  // die nächsten 14 Tage: Zeit (außer heute), damit es feste Trainingstage gibt
  for (let i = 1; i <= 14; i++) d.availability[addDays(today, i)] = 'yes';
  return d;
};
const exById = (d: AppData) => new Map(d.exercises.map((e) => [e.id, e]));
const firstFuture = (d: AppData) => buildPlan(d, now).sessions.find((s) => !s.rest && s.date > today)!;

// 1) Reise ohne Geräte → nur Körpergewicht, mit Begründung
{
  const d = base();
  const day = firstFuture(d).date;
  const trip: Trip = { id: 't1', name: 'Mallorca', from: day, to: addDays(day, 6), gear: 'none' };
  d.trips = [trip];
  ok(tripOn(d, day)?.id === 't1' && !tripOn(d, addDays(day, 7)), 'Reisezeitraum erkannt (inkl. Grenzen)');
  const ses = buildPlan(d, now).sessions.filter((s) => !s.rest && s.date >= day && s.date <= trip.to);
  const m = exById(d);
  ok(ses.length > 0 && ses.every((s) => s.home === 'bw' && s.exercises.every((p) => m.get(p.exerciseId)?.equipment === 'bodyweight')), `ohne Geräte: ${ses.length} Einheiten nur mit Körpergewicht`);
  ok(ses.every((s) => s.reasons.some((r) => r.includes('Reise „Mallorca“') && r.includes('ohne Geräte'))), `Begründung: „${ses[0]?.reasons.find((r) => r.includes('Reise'))?.slice(0, 80)}…“`);
  // Studio-Tag danach wieder normal
  const after = buildPlan(d, now).sessions.find((s) => !s.rest && s.date > trip.to);
  ok(!after || (!after.home && !after.trip), 'nach der Reise wieder Studio');
}
// 2) Kurzhanteln → Heimtraining mit Hanteln
{
  const d = base();
  const day = firstFuture(d).date;
  d.trips = [{ id: 't2', name: 'Hotel', from: day, to: day, gear: 'dumbbells' }];
  const s = buildPlan(d, now).sessions.find((x) => x.date === day && !x.rest)!;
  ok(s.home === 'weights' && s.label.startsWith('Unterwegs'), `Kurzhanteln: ${s.label}`);
}
// 3) anderes Studio → Geräteübungen, gekennzeichnet (Gewichte nur Richtwert)
{
  const d = base();
  const day = firstFuture(d).date;
  d.trips = [{ id: 't3', name: 'Dienstreise', from: day, to: day, gear: 'otherGym' }];
  const s = buildPlan(d, now).sessions.find((x) => x.date === day && !x.rest)!;
  const m = exById(d);
  ok(!s.home && s.trip?.gear === 'otherGym' && s.exercises.some((p) => m.get(p.exerciseId)?.location !== 'home'), 'anderes Studio: Geräteübungen');
  ok(s.reasons.some((r) => r.includes('anderes Studio') && r.includes('nicht für deine Gewichtsempfehlungen')), 'Begründung: zählt nicht für Gewichtsempfehlung');
}
// 4) Verfügbarkeit bleibt maßgeblich; einzelner „ohne Gym“-Tag geht der Reise vor
{
  const d = base();
  const day = firstFuture(d).date;
  d.trips = [{ id: 't4', name: 'Reise', from: day, to: addDays(day, 3), gear: 'none' }];
  d.availability[day] = 'no';
  ok(!buildPlan(d, now).sessions.some((x) => x.date === day && !x.rest), '„Keine Zeit“ an einem Reisetag → kein Training');
  d.availability[day] = 'yes';
  d.awayDays = [day];
  const s = buildPlan(d, now).sessions.find((x) => x.date === day && !x.rest)!;
  ok(s.home === 'weights', 'Tag „ohne Gym“ (Hantel & Flaschen) geht der Reise (ohne Geräte) vor');
}
// 5) geplanter Skitag: Vortag schont die Beine, mit Erklärung
{
  const d = base();
  const legsOf = (s: { decisions: { muscle: string; sets: number }[] }) => s.decisions.filter((q) => ['quads', 'glutes'].includes(q.muscle)).reduce((a, q) => a + q.sets, 0);
  const legDay = buildPlan(d, now).sessions.find((s) => !s.rest && s.date > today && legsOf(s) >= 4)!;
  ok(!!legDay, `Tag mit Beintraining gefunden (${legDay?.date}: ${legDay ? legsOf(legDay) : 0} Sätze Quads+Gesäß)`);
  const day = legDay.date;
  d.activities = [...(d.activities ?? []), { id: 'ski', date: addDays(day, 1), type: 'ski', minutes: 300, intensity: 'medium', planned: true }];
  const plan = buildPlan(d, now);
  const s = plan.sessions.find((y) => y.date === day && !y.rest)!;
  ok(!!s && legsOf(s) < legsOf(legDay), `Vortag Skifahren: Quads+Gesäß ${legsOf(legDay)} → ${s ? legsOf(s) : '–'} Sätze (${s?.label})`);
  ok(!!s && s.reasons.some((r) => r.startsWith('Morgen Skifahren (geplant)')), `Begründung: „${s?.reasons.find((r) => r.startsWith('Morgen'))?.slice(0, 90) ?? '–'}“`);
  ok(!!s && s.decisions.filter((q) => !['quads', 'glutes', 'hamstrings', 'calves', 'abs'].includes(q.muscle)).reduce((a, q) => a + q.sets, 0) > 0, 'Oberkörper wird trotzdem trainiert');
  const ski = addDays(day, 1);
  ok(!plan.sessions.some((y) => y.date === ski && !y.rest) && plan.restDays.some((r) => r.date === ski && r.kind === 'sport'), 'Skitag selbst: kein Studio-Training, als Sporttag erklärt');
}
// 5b) mehrtägig (Skifahren an zwei Tagen hintereinander): an beiden Tagen kein Studio, Vortag schont die Beine
{
  const d = base();
  const day = addDays(today, 6);
  d.activities = [
    { id: 'ski1', date: day, type: 'ski', minutes: 240, intensity: 'medium', planned: true },
    { id: 'ski2', date: addDays(day, 1), type: 'ski', minutes: 240, intensity: 'medium', planned: true },
  ];
  const plan = buildPlan(d, now);
  ok(![day, addDays(day, 1)].some((x) => plan.sessions.some((y) => y.date === x && !y.rest)), 'beide Skitage ohne Studio-Training');
  ok([day, addDays(day, 1)].every((x) => plan.restDays.some((r) => r.date === x && r.kind === 'sport')), 'beide als „Skifahren (geplant)“ erklärt');
  const pre = plan.sessions.find((y) => y.date === addDays(day, -1) && !y.rest);
  ok(!pre || pre.decisions.filter((q) => q.muscle === 'quads').every((q) => q.sets <= 1), `Vortag: höchstens 1 Satz Quads (${pre ? pre.label : 'kein Training'})`);
}
// 5c) Skitag ohne bekannte Dauer: typische Dauer angenommen; zwei Tage vorher Beine nur moderat
{
  const d = base();
  const quads = (x: AppData, day: string) => buildPlan(x, now).sessions.find((y) => y.date === day && !y.rest)?.decisions.find((q) => q.muscle === 'quads')?.sets ?? 0;
  const legDay = buildPlan(d, now).sessions.find((s) => !s.rest && s.date > today && (s.decisions.find((q) => q.muscle === 'quads')?.sets ?? 0) >= 3)!;
  const before = quads(d, legDay.date);
  d.activities = [{ id: 'skiOpen', date: addDays(legDay.date, 2), type: 'ski', intensity: 'medium', planned: true }];
  const s = buildPlan(d, now).sessions.find((y) => y.date === legDay.date && !y.rest);
  const after = s?.decisions.find((q) => q.muscle === 'quads')?.sets ?? 0;
  ok(after < before, `zwei Tage vor dem Skitag (Dauer offen): Quads ${before} → ${after} Sätze`);
  ok(!s || after === 0 || s.reasons.some((r) => r.startsWith('Übermorgen Skifahren (geplant)')), `Begründung: „${s?.reasons.find((r) => r.startsWith('Übermorgen'))?.slice(0, 80) ?? '–'}“`);
  ok(buildPlan(d, now).restDays.some((r) => r.date === addDays(legDay.date, 2) && r.kind === 'sport'), 'Skitag ohne Dauer zählt trotzdem als Sporttag');
}
// 5d) Tag danach: die eingetragene Dauer bestimmt die Erholung der Beine
{
  const st = (mins: number | undefined) => {
    const d = base();
    d.activities = [{ id: 'y', date: addDays(today, -1), type: 'ski', minutes: mins, intensity: 'medium' }];
    return computeAllStates(allEvents(d, now), now).quads;
  };
  const short = st(120), long = st(360);
  ok(long.fatigueEff > short.fatigueEff && long.readyAt > short.readyAt, `gestern 2 h vs. 6 h Ski: Quads erholt ${new Date(short.readyAt).toISOString().slice(5, 13)} vs. ${new Date(long.readyAt).toISOString().slice(5, 13)}`);
  const unknown = st(undefined);
  ok(Math.abs(unknown.fatigueEff - st(300).fatigueEff) < 1e-9, 'ohne Dauer: typische 5 h angenommen');
}
// 6) Geplantes zählt nicht als absolviert
{
  const d = base();
  const sessionsBefore = d.sessions.length;
  d.activities = [
    { id: 'p-past', date: addDays(today, -2), type: 'ski', minutes: 240, intensity: 'hard', planned: true },
    { id: 'p-future', date: addDays(today, 3), type: 'ski', minutes: 240, intensity: 'hard', planned: true },
    { id: 'real', date: addDays(today, -1), type: 'walk', minutes: 60, intensity: 'light' },
  ];
  ok(!activityCounts(d.activities[0], today) && activityCounts(d.activities[1], today) && activityCounts(d.activities[2], today), 'unbestätigt vergangen zählt nicht, kommender Termin zählt für die Planung');
  const ev = allEvents(d, now);
  ok(!ev.some((e) => e.t < now && e.fatigue > 0 && Math.abs(e.t - (Date.parse(addDays(today, -2)) + 15 * 3600e3)) < 13 * 3600e3 && e.muscle === 'quads' && e.sets === 0 && e.fatigue > 2), 'vergangener ungeplanter Skitag erzeugt keine Ermüdung');
  ok(ev.every((e) => e.sets === 0 || e.load !== undefined) && ev.filter((e) => e.sets > 0).length === allEvents({ ...d, activities: [] }, now).filter((e) => e.sets > 0).length, 'Termine erzeugen nie Trainingsvolumen');
  ok(overallStats(d, 30, today).activities.count === 1, 'Statistik zählt nur die absolvierte Aktivität');
  ok(d.sessions.length === sessionsBefore, 'keine Trainings erzeugt');
  ok(pendingConfirm(d, today).map((a) => a.id).join() === 'p-past', 'Bestätigung wird nur für den vergangenen Termin abgefragt');
  // bestätigt → zählt
  d.activities[0] = { ...d.activities[0], planned: undefined };
  ok(activityCounts(d.activities[0], today) && overallStats(d, 30, today).activities.count === 2, 'nach Bestätigung zählt er');
}
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
