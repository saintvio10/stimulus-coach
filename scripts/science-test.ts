// Regressionstests für die wissenschaftliche Überarbeitung (Punkte 2, 5–13, 19)
import { defaultData, migrate } from '../src/lib/store';
import { buildPlan } from '../src/engine/planner';
import { exerciseStyle, styleTarget, rirConfirmed } from '../src/engine/style';
import { restAfterSet } from '../src/engine/rest';
import { setPR } from '../src/engine/prs';
import { calorieAdvice } from '../src/engine/stats';
import { computeMuscleState, eventsFromSessions } from '../src/engine/fatigue';
import { groupRank, weeklyTarget, MUSCLES, prioText, type PrioInput } from '../src/lib/muscles';
import { adviseExercise } from '../src/engine/progression';
import type { AppData, Session, SessionExercise, SetLog } from '../src/lib/types';
import { addDays } from '../src/lib/utils';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const at = (day: string, h = 17) => Date.parse(`${day}T${String(h).padStart(2, '0')}:00:00+01:00`);
const set = (w: number, reps: number, rir: number | null, o: Partial<SetLog> = {}): SetLog => ({ id: Math.random().toString(36).slice(2), weight: w, reps, rir, failure: false, done: true, note: '', ...o });
const sesOf = (day: string, exId: string, sets: SetLog[], targetRir = 1, extra: Partial<SessionExercise> = {}): Session => ({
  id: `${day}-${exId}`,
  date: day,
  startedAt: at(day),
  endedAt: at(day) + 3600_000,
  status: 'done',
  title: 'T',
  split: 'full',
  plannedMinutes: 60,
  exercises: [{ uid: `${day}-${exId}-u`, exerciseId: exId, repMin: 8, repMax: 12, targetRir, restSec: 120, recWeight: null, skipped: false, note: '', sets, ...extra }],
});

// ── P2: neutrale Standardwerte & Prioritäten
{
  const d = defaultData();
  ok(d.profile.name === '' && d.profile.gym === '' && d.body.length === 0, 'Neues Profil: kein Name, kein Studio, kein Körpergewicht-Eintrag');
  ok(MUSCLES.filter((m) => m.group).every((m) => groupRank(m.group, d.profile) === groupRank('biceps', d.profile)), 'Neues Profil: alle Muskelgruppen gleich wichtig');
  ok(prioText('biceps', d.profile) === '', 'Bei Gleichstand keine „Priorität 1“-Texte');
  const strict: PrioInput = { priorities: d.profile.priorities, priorityTies: [] };
  const tot = (p: PrioInput) => MUSCLES.filter((m) => !m.indirectOnly).reduce((a, m) => a + weeklyTarget(m.id, p, 3), 0);
  ok(Math.abs(tot(strict) - tot(d.profile)) <= 2, `Gesamtvolumen bei Gleichstand ≈ strenger Reihenfolge (${tot(d.profile)} vs ${tot(strict)})`);
  const legacy = migrate({ profile: { ...d.profile, name: 'X', priorities: ['biceps', 'triceps', 'sideDelts', 'chest', 'back', 'rearDelts', 'legs', 'absCalves'], priorityTies: undefined } } as Partial<AppData>);
  ok((legacy.profile.priorityTies ?? []).length === 0 && groupRank('biceps', legacy.profile) === 0 && groupRank('absCalves', legacy.profile) === 7, 'Bestehendes Profil behält strenge Reihenfolge (keine Änderung durch das Update)');
  ok(migrate({ profile: { ...d.profile, name: '' } } as Partial<AppData>).profile.name === '', 'Leerer Name bleibt leer (kein fest eingebauter Name)');
  const keep = migrate({ settings: { ...d.settings, targets: { ...d.settings.targets, kcalMin: 2800, kcalMax: 3000, protein: 150 } } } as Partial<AppData>);
  ok(keep.settings.targets.kcalMin === 2800 && keep.settings.targets.protein === 150, 'Gespeicherte persönliche Ziele bleiben beim Update erhalten');
}

// ── P19/P11: Trainingsstil
{
  const machine = defaultData().exercises.find((e) => e.id === 'leg-extension')!;
  const rdl = defaultData().exercises.find((e) => e.id === 'rdl')!;
  const days = ['2027-01-04', '2027-01-08', '2027-01-12', '2027-01-16'];
  const prefilled = days.map((d) => sesOf(d, machine.id, [set(50, 12, 1, { rirSet: false }), set(50, 11, 1, { rirSet: false })]));
  ok(exerciseStyle(machine.id, prefilled).label === 'unknown', 'Vorausgefüllter, unveränderter RIR = unbekannt (nicht Versagen)');
  const mv = days.map((d) => sesOf(d, machine.id, [set(50, 12, 0, { rirSet: true }), set(50, 10, 0, { rirSet: true })]));
  const st = exerciseStyle(machine.id, mv);
  ok(st.label === 'failure', 'Bestätigtes MV in jeder Einheit → Stil „bis Versagen“');
  ok(styleTarget(machine, 1, st).targetRir === 0, 'Maschine + Versagensstil → Ziel MV');
  const mvR = days.map((d) => sesOf(d, rdl.id, [set(80, 10, 0, { rirSet: true }), set(80, 9, 0, { rirSet: true })]));
  ok(styleTarget(rdl, rdl.targetRir, exerciseStyle(rdl.id, mvR)).targetRir >= 1, 'Freie Grundübung (RDL) + Versagensstil → Ziel bleibt ≥ 1 RIR (Sicherheit)');
  ok(rirConfirmed(set(50, 10, 3), 1) && !rirConfirmed(set(50, 10, 1), 1), 'Alte Einträge: RIR ≠ Ziel = bestätigt, RIR = Ziel = unbekannt');
  // ältere Einheiten zählen weniger: früher immer MV, zuletzt 4× RIR 2
  const shift = [...days.map((d) => sesOf(addDays(d, -60), machine.id, [set(50, 12, 0, { rirSet: true }), set(50, 10, 0, { rirSet: true })])), ...days.map((d) => sesOf(d, machine.id, [set(50, 12, 2, { rirSet: true }), set(50, 11, 2, { rirSet: true })]))];
  ok(exerciseStyle(machine.id, shift).label !== 'failure', 'Neuere Einheiten zählen stärker (Stilwechsel wird erkannt)');
  // Progression: 14 Wdh. bei 10–12 → steigern, auch mit MV
  const d = defaultData();
  const curl = d.exercises.find((e) => e.id === 'preacher-curl')!;
  const adv = adviseExercise(curl, [sesOf('2027-01-04', curl.id, [set(40, 14, 0, { rirSet: true }), set(40, 12, 0, { rirSet: true }), set(40, 11, 0, { rirSet: true })])], { settings: d.settings, checkIns: {} }, undefined, undefined, 0);
  ok(adv.type === 'increase', `40 kg × 14/12/11 bei Bereich 8–12 (MV) → Steigerung (${adv.type})`);
}

// ── P7: Pausen
{
  const se = (sets: SetLog[], targetRir = 1): SessionExercise => ({ uid: 'u', exerciseId: 'x', repMin: 8, repMax: 12, targetRir, restSec: 120, recWeight: 20, skipped: false, note: '', sets });
  ok(restAfterSet(se([set(20, 12, 1)]), 8, 1, false, { weight: 25 }).sec === 120, 'Schwerer und dafür weniger Wdh. (20×12 → 25×8) verlängert die Pause nicht');
  ok(restAfterSet(se([set(20, 12, 1)]), 8, 1, false, { weight: 20 }).sec === 150, 'Gleiches Gewicht, −4 Wdh. → +30 s');
  ok(restAfterSet(se([set(20, 12, 0)], 0), 11, 0, false, { weight: 20, compound: true }).sec === 120, 'Geplantes Versagen (Ziel MV) → keine automatische Verlängerung');
  ok(restAfterSet(se([set(20, 12, 1)], 1), 11, 0, true, { weight: 20, compound: false }).sec === 150, 'Ungeplantes Versagen (Ziel 1 RIR) → +30 s');
  ok(restAfterSet(se([set(60, 10, 2)], 2), 9, 0, true, { weight: 60, compound: true }).sec === 150, 'Ungeplantes Versagen bei Mehrgelenksübung → +30 s');
}

// ── P9: Rekorde
{
  const d = defaultData();
  const curl = d.exercises.find((e) => e.id === 'preacher-curl')!;
  const hist = [sesOf('2027-01-04', curl.id, [set(25, 10, 1), set(20, 14, 1)])];
  const cur: Session = { ...sesOf('2027-01-08', curl.id, []), id: 'cur', status: 'active' };
  ok(setPR(hist, cur, curl, { id: 'n', w: 20, reps: 15, rir: 1 })?.kind === 'reps', 'Wiederholungsrekord bei leichterem Gewicht (20 kg × 15 nach 14)');
  ok(setPR(hist, cur, curl, { id: 'n', w: 25, reps: 10, rir: 4 }) == null, 'Gleiche Leistung mit höherem RIR ist kein Rekord (Schätzung ≠ Leistung)');
  ok(setPR(hist, cur, curl, { id: 'n', w: 22.5, reps: 12, rir: 1 })?.kind === 'reps', 'Neues Gewicht zwischen bekannten Stufen: mehr Wdh. als bei allen schwereren → Rekord');
}

// ── P13: Kalorien
{
  const d = defaultData();
  d.profile.experience = 'intermediate';
  const today = '2027-03-01';
  d.body = [0, 5, 10, 15].map((k) => ({ id: `b${k}`, date: addDays(today, -20 + k), weight: 75 }));
  ok(calorieAdvice(d, today).status === 'unknown', 'Nur 4 Messungen → noch keine Empfehlung');
  d.body = Array.from({ length: 10 }, (_, k) => ({ id: `c${k}`, date: addDays(today, -27 + k * 3), weight: 75 + (k % 2 ? 0.4 : -0.4) }));
  const flat = calorieAdvice(d, today);
  ok(flat.status === 'low' && flat.delta >= 100 && flat.delta <= 250, `Gleichbleibendes Gewicht (Fortgeschritten, Korridor 0,25–0,5 %) → +${flat.delta} kcal`);
  d.settings.kcalChangedOn = addDays(today, -6);
  ok(calorieAdvice(d, today).status === 'unknown', 'Innerhalb von 14 Tagen nach einer Anpassung keine neue Empfehlung');
  d.settings.kcalChangedOn = undefined;
  d.profile.experience = 'advanced';
  d.body = Array.from({ length: 10 }, (_, k) => ({ id: `e${k}`, date: addDays(today, -27 + k * 3), weight: 75 + k * 0.03 * 3 }));
  ok(calorieAdvice(d, today).status === 'ok', 'Erfahren, ~0,25 %/Woche → im Korridor');
  // Ausreißer: eine falsche Messung (+3 kg) kippt den Trend nicht
  d.body[9] = { ...d.body[9], weight: 79 };
  ok(calorieAdvice(d, today).status === 'ok', 'Einzelner Ausreißer (+3 kg) kippt die Empfehlung nicht (robuster Trend)');
}

// ── P5: Limits auch im unsicheren Modus
{
  const d = defaultData();
  d.settings.maxConsecutive = 2;
  d.settings.onboarded = true;
  d.planOptions.uncertain = true;
  const today = '2027-03-03';
  d.sessions = [sesOf('2027-03-01', 'preacher-curl', [set(20, 10, 1)]), sesOf('2027-03-02', 'pushdown', [set(30, 10, 1)])];
  for (let k = 0; k < 7; k++) d.availability[addDays(today, k)] = 'maybe';
  const p = buildPlan(d, at(today, 8));
  ok(!p.sessions.some((s) => s.date === today && !s.rest), 'Unsicher + 2 Tage am Stück trainiert (Limit 2) → heute keine Einheit');
  ok(p.sessions.some((s) => s.date === addDays(today, 1)), 'Nächster möglicher Tag (morgen) wird geplant');
  ok(p.restDays.some((r) => r.date === today && /Limit 2/.test(r.reason)), 'Ruhetag heute mit Begründung');
}

// ── P8: Farbe und Zeitpunkt aus derselben Regel
{
  const d = defaultData();
  let bad = 0;
  for (let k = 0; k < 40; k++) {
    const sets = Array.from({ length: 1 + (k % 6) }, () => set(20, 10, k % 3));
    const s = sesOf('2027-03-01', 'preacher-curl', sets);
    const ev = eventsFromSessions([s], d.exercises);
    const now = at('2027-03-01', 18) + k * 3 * 3600_000;
    const st = computeMuscleState('biceps', ev, now);
    const pending = st.readyAt - now > 0.5 * 3600_000;
    if ((st.color === 'green' || st.color === 'gray') === pending) bad++;
  }
  ok(bad === 0, `Erholungsfarbe und „erholt ab“ widersprechen sich nie (${bad} Widersprüche in 40 Fällen)`);
}

// ── Übungsanleitungen: alte Standardtexte werden aktualisiert, eigene bleiben
{
  const d = defaultData();
  const own = ['Mein eigener Hinweis'];
  const old = ['Achseln fest an die Polsterkante, Oberarm bleibt auf dem Polster.', 'Unten fast vollständig strecken – die gedehnte Position ist hier der wertvollste Teil.', 'Kontrolliert 2–3 s absenken, ohne unten abzulegen.'];
  d.exercises = d.exercises.map((e) => (e.id === 'preacher-curl' ? { ...e, cues: old } : e.id === 'pushdown' ? { ...e, cues: own } : e));
  const m = migrate(JSON.parse(JSON.stringify(d)));
  ok(m.exercises.find((e) => e.id === 'preacher-curl')!.cues.length === 4 && m.exercises.find((e) => e.id === 'preacher-curl')!.cues[0].startsWith('Sitz so einstellen'), 'Alter Standardtext (Preacher Curls) → neue Schritt-für-Schritt-Anleitung');
  ok(m.exercises.find((e) => e.id === 'pushdown')!.cues[0] === own[0], 'Selbst bearbeitete Anleitung bleibt unverändert');
}

console.log(fails ? `${fails} Fehler` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
