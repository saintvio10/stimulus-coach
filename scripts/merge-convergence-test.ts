// Befund N2: Zusammenführen zweier Gerätestände muss unabhängig von der Reihenfolge dasselbe ergeben (sonst überschreiben
// sich zwei Geräte gegenseitig, ohne je gleich zu werden) und darf nichts Erledigtes verlieren. Zufällige Bearbeitungen
// derselben Einheit auf zwei Geräten, fester Startwert → reproduzierbar.
import { syncMerge } from '../src/lib/merge';
import { defaultData } from '../src/lib/store';
import { stampFields } from '../src/lib/fields';
import type { AppData, Session, SessionExercise, SetLog } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
let seed = 20261215;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const T0 = Date.parse('2026-12-15T17:00:00Z');
const set = (id: string): SetLog => ({ id, weight: 40, reps: 10, rir: 1, failure: false, done: false, note: '' });
const ex = (uid: string, exerciseId: string): SessionExercise => ({ uid, exerciseId, repMin: 8, repMax: 12, targetRir: 1, restSec: 120, recWeight: 40, skipped: false, note: '', sets: [set(uid + '-1'), set(uid + '-2'), set(uid + '-3')] });
const base = (): Session => ({ id: 'S', date: '2026-12-15', startedAt: T0, status: 'active', title: 'T', split: 'custom', plannedMinutes: 60, exercises: [ex('a', 'chest-press'), ex('b', 'lat-pulldown')], modifiedAt: T0 });

/** eine zufällige Bearbeitung auf einem Gerät (mit Zeitstempeln wie in der App) */
function edit(d: AppData, t: number, tag: string) {
  const s = d.sessions[0];
  const e = pick(s.exercises);
  const x = pick(e.sets);
  if (!x) {
    e.sets.push(set(`${e.uid}-${tag}${t}`));
    e.modifiedAt = s.modifiedAt = d.updatedAt = t;
    return;
  }
  // gewichtet: Abhaken häufig, damit Korrigieren, Zurücknehmen und Löschen erledigter Sätze oft vorkommen
  const k = pick([0, 0, 0, 1, 2, 2, 3, 4, 4, 5, 6, 7]);
  if (k === 0) { x.done = true; x.doneAt = t; x.editedAt = t; x.reps = 8 + Math.floor(rnd() * 5); }
  else if (k === 1 && x.done) { x.reps = (x.reps ?? 0) + 1; x.editedAt = t; }
  else if (k === 2 && x.done) { undos++; x.done = false; x.doneAt = undefined; x.editedAt = t; }
  else if (k === 3) e.sets.push(set(`${e.uid}-${tag}${t}`));
  else if (k === 4) { if (x.done) (deletions++, (d.deleted = { ...(d.deleted ?? {}), [x.id]: t })); e.sets = e.sets.filter((y) => y !== x); }
  else if (k === 5) s.exercises.push(ex(`${tag}${t}`, 'cable-lateral'));
  else if (k === 6) e.note = `${tag}-${t}`;
  else { x.weight = 40 + Math.floor(rnd() * 10); }
  e.modifiedAt = t;
  s.modifiedAt = t;
  d.updatedAt = t;
}
const doneIds = (d: AppData) => new Set(d.sessions.flatMap((s) => s.exercises.flatMap((e) => e.sets.filter((x) => x.done).map((x) => x.id))));
const json = (d: AppData) => JSON.stringify(d.sessions);

let asym = 0;
let lost = 0;
let resurrected = 0;
let idem = 0;
let deletions = 0;
let undos = 0;
const RUNS = 400;
for (let r = 0; r < RUNS; r++) {
  const root = defaultData();
  root.sessions = [base()];
  root.updatedAt = T0;
  const A = structuredClone(root);
  const B = structuredClone(root);
  let t = T0;
  for (let i = 0; i < 14; i++) edit(rnd() < 0.5 ? A : B, (t += 1000 + Math.floor(rnd() * 3) * 0), rnd() < 0.5 ? 'A' : 'B');
  const ab = syncMerge(A, B);
  const ba = syncMerge(B, A);
  if (json(ab) !== json(ba)) asym++;
  // erledigte Sätze, die keines der Geräte danach gelöscht oder zurückgenommen hat, bleiben
  const tomb = { ...(A.deleted ?? {}), ...(B.deleted ?? {}) };
  const undone = new Set([...A.sessions, ...B.sessions].flatMap((s) => s.exercises.flatMap((e) => e.sets.filter((x) => !x.done && x.editedAt).map((x) => x.id))));
  const kept = doneIds(ab);
  for (const id of new Set([...doneIds(A), ...doneIds(B)])) if (!kept.has(id) && !(id in tomb) && !undone.has(id)) lost++;
  for (const id of kept) if (id in tomb && !(doneIds(A).has(id) && doneIds(B).has(id))) {
    // gelöscht und nicht danach erneut erledigt
    const sx = [...A.sessions, ...B.sessions].flatMap((s) => s.exercises.flatMap((e) => e.sets)).filter((x) => x.id === id && x.done);
    if (sx.every((x) => Math.max(x.doneAt ?? 0, x.editedAt ?? 0) <= tomb[id])) resurrected++;
  }
  // nochmal zusammenführen ändert nichts mehr (Geräte bleiben gleich)
  if (json(syncMerge(ab, A)) !== json(ab) || json(syncMerge(B, ab)) !== json(ab)) idem++;
}
console.log(`  darin: ${deletions} Löschungen erledigter Sätze, ${undos} zurückgenommene Haken`);
// Ältere Daten ohne Änderungszeitpunkte (Training/Übung) – Gleichstände: Ergebnis trotzdem unabhängig von der Reihenfolge
let legacyAsym = 0;
const strip = (d: AppData) => {
  for (const s of d.sessions) {
    delete s.modifiedAt;
    for (const e of s.exercises) delete e.modifiedAt;
  }
  return d;
};
for (let r = 0; r < RUNS; r++) {
  const root = defaultData();
  root.sessions = [base()];
  root.updatedAt = T0;
  const A = structuredClone(root);
  const B = structuredClone(root);
  let t = T0;
  for (let i = 0; i < 8; i++) edit(rnd() < 0.5 ? A : B, (t += 1000), rnd() < 0.5 ? 'A' : 'B');
  strip(A);
  strip(B);
  if (rnd() < 0.5) A.updatedAt = B.updatedAt; // auch gleicher Gesamtstand-Zeitpunkt
  if (json(syncMerge(A, B)) !== json(syncMerge(B, A))) legacyAsym++;
}
ok(legacyAsym === 0, `${RUNS} Folgen mit älteren Daten ohne Änderungszeitpunkte: Ergebnis unabhängig von der Reihenfolge (${legacyAsym} Abweichungen)`);
// Einstellungen, Profil, Verfügbarkeit, „ohne Gym“, Übungsbibliothek (Befund N3): zufällige Änderungen mit Zeitpunkten
// wie in der App (stampFields), teils ohne (ältere Daten) – Ergebnis reihenfolgeunabhängig, erneutes Abgleichen ändert nichts
let fAsym = 0;
let fIdem = 0;
const jf = (d: AppData) => JSON.stringify({ s: { ...d.settings, supabase: null }, p: d.profile, a: d.availability, w: d.awayDays, e: d.exercises, o: d.planOptions });
function fedit(d: AppData, t: number) {
  const prev = structuredClone(d);
  const k = Math.floor(rnd() * 7);
  const day = `2026-12-${String(10 + Math.floor(rnd() * 5)).padStart(2, '0')}`;
  if (k === 0) d.settings.defaultMinutes = pick([45, 60, 75, 90]);
  else if (k === 1) d.settings.sessionsPerWeek = pick([2, 3, 4]);
  else if (k === 2) d.profile.weight = pick([75, 80, 85]);
  else if (k === 3) { if (rnd() < 0.5) delete d.availability[day]; else d.availability[day] = pick(['yes', 'no', 'maybe'] as const); }
  else if (k === 4) d.awayDays = rnd() < 0.5 ? (d.awayDays ?? []).filter((x) => x !== day) : [...new Set([...(d.awayDays ?? []), day])];
  else if (k === 5) { const e = pick(d.exercises); e.locked = !e.locked; }
  else { if (d.exercises.some((e) => e.id === 'custom-x')) d.exercises = d.exercises.filter((e) => e.id !== 'custom-x'); else d.exercises.push({ ...structuredClone(d.exercises[0]), id: 'custom-x', name: 'X', custom: true }); }
  d.updatedAt = t;
  const f = stampFields(prev, d, t);
  if (f) d.fieldAt = f;
}
for (let r = 0; r < RUNS; r++) {
  const root = defaultData();
  root.updatedAt = T0;
  const A = structuredClone(root);
  const B = structuredClone(root);
  let t = T0;
  for (let i = 0; i < 10; i++) fedit(rnd() < 0.5 ? A : B, (t += 1000));
  if (rnd() < 0.3) { delete A.fieldAt; delete B.fieldAt; }
  if (rnd() < 0.3) A.updatedAt = B.updatedAt;
  const ab = syncMerge(A, B);
  const ba = syncMerge(B, A);
  if (jf(ab) !== jf(ba)) fAsym++;
  if (jf(syncMerge(ab, A)) !== jf(ab) || jf(syncMerge(B, ab)) !== jf(ab)) fIdem++;
}
// Mischbetrieb: ein Gerät schon mit neuer Version (Wert mit Zeitpunkt), das andere noch mit alter (ohne Zeitpunkt)
{
  const mk = (min: number, upd: number, at?: number) => {
    const d = defaultData();
    d.settings.defaultMinutes = min;
    d.updatedAt = upd;
    if (at) d.fieldAt = { 'settings.defaultMinutes': at };
    return d;
  };
  const later = syncMerge(mk(90, 2000, 2000), mk(50, 3000));
  const earlier = syncMerge(mk(90, 2000, 2000), mk(50, 1500));
  ok(later.settings.defaultMinutes === 50 && earlier.settings.defaultMinutes === 90, `alte App-Version ändert später (50 nach 90) → ${later.settings.defaultMinutes}; früher → ${earlier.settings.defaultMinutes}`);
}
ok(fAsym === 0, `${RUNS} Folgen mit Einstellungs-, Verfügbarkeits- und Bibliotheksänderungen: Ergebnis unabhängig von der Reihenfolge (${fAsym})`);
ok(fIdem === 0, `… erneutes Abgleichen ändert nichts (${fIdem})`);
ok(asym === 0, `${RUNS} zufällige Bearbeitungsfolgen auf zwei Geräten: Ergebnis unabhängig von der Reihenfolge (${asym} Abweichungen)`);
ok(lost === 0, `kein erledigter Satz geht verloren (${lost})`);
ok(resurrected === 0, `kein gelöschter erledigter Satz kommt zurück (${resurrected})`);
ok(idem === 0, `erneutes Zusammenführen mit einem der Ausgangsstände ändert nichts (${idem})`);
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exitCode?: number } }).process!.exitCode = 1;
