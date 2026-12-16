// Feldgenauer Abgleich (Abschnitt 12.5): zufällige, app-gleiche Bearbeitungen derselben Einheit auf zwei bzw. drei Geräten
// (Zeitpunkte über die echte stampChanged-Logik der App), fester Startwert → reproduzierbar. Geprüft wird:
//  • keine künstliche Leistung: jeder erledigte Satz im Ergebnis entspricht exakt einer Leistung, die so auf einem Gerät
//    eingetragen wurde – mit derselben Übung (nie Gewicht von A mit Wdh. von B, nie unter einer getauschten Übung)
//  • kein Verlust: erledigte Sätze bleiben, außer sie wurden nach ihrer letzten Bearbeitung gelöscht
//  • Reihenfolge der Synchronisation egal (A+B = B+A, drei Geräte in beliebiger Reihenfolge)
//  • wiederholter Abgleich desselben Stands ändert nichts
//  • unabhängige Änderungen (Notiz hier, Korrektur dort …) bleiben beide erhalten
import { produce } from 'immer';
import { syncMerge } from '../src/lib/merge';
import { defaultData, stampChanged } from '../src/lib/store';
import { personalRecords } from '../src/engine/stats';
import { adviseExercise } from '../src/engine/progression';
import type { AppData, Session, SessionExercise, SetLog } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
let seed = 1215;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const T0 = Date.parse('2026-12-15T17:00:00Z');
const EXS = ['chest-press', 'lat-pulldown', 'cable-lateral', 'leg-extension', 'preacher-curl-machine'];
const mkSet = (id: string, done = false, w = 40, r = 10): SetLog => ({ id, weight: w, reps: r, rir: 1, failure: false, done, note: '', ...(done ? { doneAt: T0 - 3600e3, editedAt: T0 - 3600e3 } : {}) });
const mkEx = (uid: string, exerciseId: string, done = false): SessionExercise => ({ uid, exerciseId, repMin: 8, repMax: 12, targetRir: 1, restSec: 120, recWeight: 40, skipped: false, note: '', sets: [1, 2, 3].map((k) => mkSet(`${uid}-${k}`, done, 40 + k * 2.5, 9 + k)) });
function root(doneSession: boolean): AppData {
  const d = defaultData();
  const s: Session = { id: 'S', date: '2026-12-15', startedAt: T0 - 7200e3, status: doneSession ? 'done' : 'active', title: 'T', split: 'custom', plannedMinutes: 60, exercises: [mkEx('a', 'chest-press', doneSession), mkEx('b', 'lat-pulldown', doneSession)], modifiedAt: T0 - 3600e3, fa: {} };
  if (doneSession) s.endedAt = T0 - 3000e3;
  d.sessions = [s];
  d.updatedAt = T0 - 3600e3;
  return d;
}

/** Leistung eines erledigten Satzes (Gruppe „Leistung + Abschluss“) */
const PERF = (x: SetLog) => JSON.stringify([x.weight, x.reps, x.repsL ?? null, x.repsR ?? null, x.rir, x.rirSet ?? null, x.failure, x.sides ?? null, x.doneAt ?? null, x.editedAt ?? null, x.goal ?? null]);
const baseId = (id: string) => id.split('~')[0];
function record(d: AppData, perf: Set<string>) {
  for (const s of d.sessions) for (const e of s.exercises) for (const x of e.sets) if (x.done) perf.add(`${baseId(x.id)}|${e.exerciseId}|${PERF(x)}`);
}

/** eine app-gleiche Bearbeitung (wie die Store-Funktionen), Zeitpunkte über stampChanged */
function edit(d: AppData, t: number, tag: string, kinds: number[]): AppData {
  const k = pick(kinds);
  const next = produce(d, (dr) => {
    const s = dr.sessions[0];
    if (!s) return;
    const e = pick(s.exercises);
    if (!e) return;
    const x = pick(e.sets);
    const open = e.sets.filter((y) => !y.done);
    const done = e.sets.filter((y) => y.done);
    switch (k) {
      case 0: // abhaken (updateSet done:true)
        if (s.status === 'active' && open.length) { const y = pick(open); Object.assign(y, { done: true, doneAt: t, editedAt: t, weight: 40 + Math.floor(rnd() * 9) * 2.5, reps: 5 + Math.floor(rnd() * 8), rir: Math.floor(rnd() * 4), rirSet: rnd() < 0.5, failure: rnd() < 0.2 }); }
        break;
      case 1: // erledigten Satz korrigieren
        if (done.length) { const y = pick(done); if (rnd() < 0.5) y.reps = (y.reps ?? 0) + 1; else y.weight = (y.weight ?? 0) + 2.5; y.editedAt = t; }
        break;
      case 2: // Abhaken zurücknehmen
        if (s.status === 'active' && done.length) { const y = pick(done); y.done = false; y.doneAt = undefined; y.editedAt = t; }
        break;
      case 3: // Satznotiz (nur Notiz, kein Leistungszeitpunkt)
        if (x) x.note = `${tag}-${t}`;
        break;
      case 4: e.note = `${tag}-${t}`; break;
      case 5: e.feedback = pick(['easy', 'ok', 'hard'] as const); break;
      case 6: e.decision = pick(['accepted', 'declined'] as const); e.declineReason = e.decision === 'declined' ? pick(['device', 'typo', 'dayform'] as const) : undefined; break;
      case 7: e.restSec = 60 + Math.floor(rnd() * 8) * 15; break;
      case 8: // geplantes Gewicht eines offenen Satzes (setWeightFrom)
        if (open.length) { const y = pick(open); y.weight = 30 + Math.floor(rnd() * 12) * 2.5; }
        break;
      case 9: if (s.status === 'active') e.sets.push(mkSet(`${e.uid}-${tag}${t}`)); break;
      case 10: // Satz löschen (erledigt → Löschmarke)
        if (x) { if (x.done) dr.deleted = { ...(dr.deleted ?? {}), [x.id]: t }; e.sets = e.sets.filter((y) => y !== x); }
        break;
      case 11: if (s.status === 'active') s.exercises.push(mkEx(`${tag}${t}`, pick(EXS))); break;
      case 12: { // Übung tauschen (wie swapExercise)
        if (s.status !== 'active') break;
        const i = s.exercises.indexOf(e);
        const nid = pick(EXS.filter((z) => z !== e.exerciseId));
        const fresh: SessionExercise = { ...mkEx(`${tag}${t}s`, nid), sets: (open.length ? open : done.map((_, j) => mkSet(`${tag}${t}n${j}`))).map((y, j) => ({ ...y, id: `${tag}${t}n${j}`, weight: 30, reps: 10, rir: 1 })) };
        if (done.length) { e.sets = done; s.exercises.splice(i + 1, 0, fresh); } else s.exercises[i] = fresh;
        break;
      }
      case 13: { // Übung verschieben
        const i = s.exercises.indexOf(e);
        const j = i + (rnd() < 0.5 ? -1 : 1);
        if (j >= 0 && j < s.exercises.length) [s.exercises[i], s.exercises[j]] = [s.exercises[j], s.exercises[i]];
        break;
      }
      case 14: s.notes = `${tag}-${t}`; break;
      case 15: s.rpe = Math.floor(rnd() * 11); s.rpeAt = t; break;
    }
    dr.updatedAt = t;
  });
  return stampChanged(d, next, t);
}

const stable = (v: unknown): unknown => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v);
const view = (d: AppData) => JSON.stringify(stable({ s: d.sessions, del: d.deleted ?? {}, trash: (d.trash ?? []).map((x) => x.session.id) }));
const lastTouch = (x: SetLog) => Math.max(x.doneAt ?? 0, x.editedAt ?? 0, x.noteAt ?? 0);
function checkMerged(m: AppData, finals: AppData[], perf: Set<string>, label: string, stats: Record<string, number>) {
  // keine künstliche Leistung
  for (const s of m.sessions) for (const e of s.exercises) for (const x of e.sets) if (x.done && !perf.has(`${baseId(x.id)}|${e.exerciseId}|${PERF(x)}`)) { stats.artificial++; if (stats.artificial <= 3) console.log(`  künstlich (${label}): ${x.id} ${e.exerciseId} ${PERF(x)}`); }
  // kein Verlust erledigter Sätze
  const present = new Set(m.sessions.flatMap((s) => s.exercises.flatMap((e) => e.sets.flatMap((x) => [x.id, baseId(x.id)]))));
  const tomb = m.deleted ?? {};
  // jüngste Fassung je Satz über alle Geräte (eine spätere Rücknahme des Abhakens ist eine bewusste Handlung, kein Verlust)
  const latest = new Map<string, SetLog>();
  for (const f of finals) for (const s of f.sessions) for (const e of s.exercises) for (const x of e.sets) { const c = latest.get(x.id); if (!c || Math.max(x.doneAt ?? 0, x.editedAt ?? 0) > Math.max(c.doneAt ?? 0, c.editedAt ?? 0)) latest.set(x.id, x); }
  for (const f of finals) for (const s of f.sessions) for (const e of s.exercises) for (const x of e.sets) {
    if (!x.done || present.has(x.id) || !latest.get(x.id)!.done) continue;
    if (present.has(baseId(x.id)) && x.id.includes('~')) continue;
    if ((tomb[x.id] ?? 0) > 0 && tomb[x.id] >= lastTouch(x)) continue;
    stats.lost++;
    if (stats.lost <= 3) console.log(`  verloren (${label}): ${x.id}`);
  }
  // Satz-Kennungen eindeutig
  const all = m.sessions.flatMap((s) => s.exercises.flatMap((e) => e.sets.map((x) => x.id)));
  if (new Set(all).size !== all.length) { stats.dupIds++; if (stats.dupIds <= 2) console.log(`  doppelte Kennung (${label}): ${all.filter((x, i) => all.indexOf(x) !== i).join(',')}`); }
}

const stats = { strict: 0, star: 0, threeMeta: 0, artificial: 0, lost: 0, dupIds: 0, asym: 0, idem: 0, resync: 0, three: 0, swaps: 0, splits: 0 };
const ALL = [0, 0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 15];
const RUNS = 300;
for (let r = 0; r < RUNS; r++) {
  const r0 = root(r % 4 === 3);
  const perf = new Set<string>();
  record(r0, perf);
  let A = structuredClone(r0);
  let B = structuredClone(r0);
  let C = structuredClone(r0);
  const n = 2 + Math.floor(rnd() * 7);
  for (let i = 0; i < n; i++) {
    A = edit(A, T0 + i * 1000 + 2, 'A', ALL); record(A, perf);
    B = edit(B, T0 + i * 1000 + 5, 'B', ALL); record(B, perf);
    C = edit(C, T0 + i * 1000 + 8, 'C', ALL); record(C, perf);
    // gelegentlich zwischendurch abgleichen (A↔B), dann weiter offline
    if (rnd() < 0.15) { const m = syncMerge(A, B); A = structuredClone(m); B = structuredClone(m); record(A, perf); }
  }
  const ab = syncMerge(A, B);
  const ba = syncMerge(B, A);
  const dbg = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.DBG;
  if (dbg === String(r)) {
    const sh = (d: AppData) => d.sessions.map((s) => s.exercises.map((e) => `${e.uid}:${e.exerciseId}[${e.sets.map((x) => `${x.id}${x.done ? '✓' : ''}`).join(',')}] s=${e.fa?.s ?? '-'}`).join('  ')).join(' | ') + ` del=${JSON.stringify(d.deleted ?? {})}`;
    console.log('A  ', sh(A)); console.log('B  ', sh(B)); console.log('C  ', sh(C)); console.log('AB ', sh(ab)); console.log('BA ', sh(ba));
    const diff = (x: AppData, y: AppData) => { const a = JSON.stringify(x.sessions, null, 0).split(/(?=[{[,])/); const b = JSON.stringify(y.sessions, null, 0).split(/(?=[{[,])/); for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `${a.slice(Math.max(0, i - 6), i + 3).join('')}\n   vs ${b.slice(Math.max(0, i - 6), i + 3).join('')}`; return 'gleich'; };
    console.log('DIFF ABC vs A(BC):', diff(syncMerge(syncMerge(A, B), C), syncMerge(A, syncMerge(B, C))));
    console.log('DIFF ABC vs (CA)B:', diff(syncMerge(syncMerge(A, B), C), syncMerge(syncMerge(C, A), B)));
    const exd = (d: AppData) => JSON.stringify(d.sessions.map((s) => ({ fa: s.fa, mod: s.modifiedAt, ex: s.exercises.map((e) => ({ uid: e.uid, id: e.exerciseId, dec: e.decision, fa: e.fa, mod: e.modifiedAt })) })));
    console.log('xA ', exd(A)); console.log('xB ', exd(B)); console.log('xC ', exd(C)); console.log('xCA', exd(syncMerge(C, A))); console.log('xCAB', exd(syncMerge(syncMerge(C, A), B)));
    console.log('ABC', sh(syncMerge(syncMerge(A, B), C))); console.log('A(BC)', sh(syncMerge(A, syncMerge(B, C)))); console.log('(CA)B', sh(syncMerge(syncMerge(C, A), B)));
  }
  if (view(ab) !== view(ba)) stats.asym++;
  checkMerged(ab, [A, B], perf, `A+B #${r}`, stats);
  if (view(ab) !== view(ba) && stats.asym <= 1) console.log(`  asymmetrisch #${r}`);
  if (view(syncMerge(ab, ab)) !== view(ab)) { stats.idem++; if (stats.idem <= 2) console.log(`  nicht idempotent #${r}`); }
  // erneuter Abgleich mit einem der Ausgangsstände ändert nichts mehr
  if (view(syncMerge(ab, A)) !== view(ab) || view(syncMerge(B, ab)) !== view(ab)) { stats.resync++; if (stats.resync <= 2) console.log(`  erneuter Abgleich ändert #${r}`); }
  // drei Geräte, verschiedene Reihenfolgen: gleicher Inhalt (Reihenfolge gleichzeitig neu hinzugefügter Übungen darf abweichen)
  const m1 = syncMerge(syncMerge(A, B), C);
  const m2 = syncMerge(A, syncMerge(B, C));
  const m3 = syncMerge(syncMerge(C, A), B);
  const content = (d: AppData, meta: boolean) => JSON.stringify(stable({ s: d.sessions.map((s) => ({ ...s, exercises: [...s.exercises].sort((x, y) => (x.uid < y.uid ? -1 : 1)).map((e) => ({ ...(meta && e.uid.includes('~') ? { uid: e.uid, exerciseId: e.exerciseId } : e), sets: [...e.sets].sort((x, y) => (x.id < y.id ? -1 : 1)) })) })), del: d.deleted ?? {} }));
  if (dbg === String(r)) {
    const cd = (x: string, y: string) => { for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return `${x.slice(Math.max(0, i - 300), i + 200)}\n   vs ${y.slice(Math.max(0, i - 300), i + 200)}`; return 'gleich'; };
    const bx = (d: AppData) => JSON.stringify(d.sessions[0].exercises.filter((e) => e.uid.startsWith('b')).map((e) => ({ uid: e.uid, id: e.exerciseId, fa: e.fa, mod: e.modifiedAt, sets: e.sets.map((x) => `${x.id}:${x.done ? 'D' : 'o'}:${x.weight}x${x.reps}:d${x.doneAt ?? ''}:e${x.editedAt ?? ''}:p${x.planAt ?? ''}`) })));
    console.log('bA', bx(A)); console.log('bB', bx(B)); console.log('bC', bx(C)); console.log('bCA', bx(syncMerge(C, A))); console.log('bCAB', bx(m3)); console.log('bAB', bx(syncMerge(A, B))); console.log('bABC', bx(m1));
    console.log('CDIFF12', cd(content(m1, false), content(m2, false)));
    console.log('CDIFF13', cd(content(m1, false), content(m3, false)));
  }
  if (content(m1, false) !== content(m2, false) || content(m1, false) !== content(m3, false)) {
    // nur Feldgruppen (Notiz, Bewertung, Entscheidung …) eines abgespaltenen Eintrags verschieden? Leistung ist geprüft gleich.
    if (content(m1, true) === content(m2, true) && content(m1, true) === content(m3, true)) stats.threeMeta++;
    else {
      stats.three++;
      if (stats.three <= 2) console.log(`  drei Geräte, verschiedener Inhalt #${r}`);
    }
  }
  // wie in der App: Abgleich immer über den Server, Geräte in zufälliger Reihenfolge, zwei Runden → alle gleich und stabil
  {
    let S = structuredClone(r0);
    const L = [A, B, C].map((x) => structuredClone(x));
    const ord = [0, 1, 2].sort(() => rnd() - 0.5);
    for (let round = 0; round < 2; round++)
      for (const i of ord) {
        const R = syncMerge(L[i], S);
        if (round === 1 && view(R) !== view(S)) {
          stats.star++;
          if (stats.star <= 1) {
            const x = view(R), y = view(S);
            let k = 0; while (x[k] === y[k]) k++;
            console.log(`  Server-Abgleich nicht stabil #${r} Gerät ${i}:\n   ${x.slice(Math.max(0, k - 400), k + 200)}\n   vs ${y.slice(Math.max(0, k - 400), k + 200)}`);
          }
        }
        S = R;
        L[i] = structuredClone(R);
      }
    if (!L.every((x) => view(x) === view(S))) stats.star++;
    checkMerged(S, [A, B, C], perf, `Server #${r}`, stats);
  }
  checkMerged(m1, [A, B, C], perf, `A+B+C #${r}`, stats);
  // entfernte (z. B. getauschte) Übung bleibt sichtbar, weil ein anderes Gerät dort schon einen Satz erledigt hatte
  if (m1.sessions.some((s) => s.exercises.some((e) => (s.rm?.[e.uid] ?? 0) > 0 && e.sets.some((x) => x.done)))) stats.splits++;
  if (view(m1) !== view(m2) || view(m1) !== view(m3)) stats.strict++;
}
ok(stats.artificial === 0, `keine künstliche Leistung (${RUNS} Läufe, je bis zu 3 Geräte): ${stats.artificial}`);
ok(stats.lost === 0, `kein Verlust erledigter Sätze: ${stats.lost}`);
ok(stats.dupIds === 0, `Satzkennungen eindeutig: ${stats.dupIds} Verstöße`);
ok(stats.asym === 0, `Reihenfolge egal (A+B = B+A): ${stats.asym} Abweichungen`);
ok(stats.idem === 0, `Abgleich mit sich selbst ändert nichts: ${stats.idem}`);
ok(stats.resync === 0, `wiederholter Abgleich mit alten Ständen ändert nichts: ${stats.resync}`);
ok(stats.three === 0, `drei Geräte, drei Abgleichreihenfolgen → gleicher Inhalt: ${stats.three} Abweichungen`);
ok(stats.star === 0, `Abgleich über den Server, zufällige Gerätereihenfolge: alle Geräte gleich und stabil (${stats.star} Abweichungen)`);
ok(stats.threeMeta === 0, `… auch Notizen/Bewertungen entfernter Übungen gleich: ${stats.threeMeta} Abweichungen`);
console.log(`  Hinweis: Reihenfolge gleichzeitig an verschiedenen Stellen eingefügter Übungen/Sätze kann bei beliebiger Drei-Wege-Kombination abweichen (${stats.strict} von ${RUNS}); Inhalt identisch, über den Server konvergieren alle Geräte (siehe oben).`);
ok(stats.splits > 0, `Fall „Übung auf einem Gerät entfernt/getauscht, auf dem anderen schon abgehakt → bleibt erhalten“ kam vor (${stats.splits}×)`);

// ── gezielte Fälle ──
const at = (k: number) => T0 + k * 60_000;
const ex0 = (d: AppData) => d.sessions[0].exercises[0];
function two(doneSession = false) {
  const r0 = root(doneSession);
  return [structuredClone(r0), structuredClone(r0)] as const;
}
{
  // F1: Übungsnotiz auf A, geplantes Gewicht eines offenen Satzes auf B
  let [A, B] = two();
  A = edit2(A, at(1), (d) => void (ex0(d).note = 'Notiz A'));
  B = edit2(B, at(2), (d) => void (ex0(d).sets[2].weight = 55));
  const m = syncMerge(A, B);
  ok(ex0(m).note === 'Notiz A' && ex0(m).sets[2].weight === 55, `F1: Notiz A + Gewicht B erhalten (${ex0(m).note}, ${ex0(m).sets[2].weight} kg)`);
}
{
  // F2: derselbe erledigte Satz – Korrektur auf A, Satznotiz auf B (Notiz später)
  let [A, B] = two(true);
  A = edit2(A, at(1), (d) => Object.assign(ex0(d).sets[0], { reps: 7, editedAt: at(1) }));
  B = edit2(B, at(2), (d) => void (ex0(d).sets[0].note = 'Griff eng'));
  const m = syncMerge(A, B);
  const x = ex0(m).sets[0];
  ok(x.reps === 7 && x.note === 'Griff eng', `F2: Korrektur A + Satznotiz B erhalten (${x.reps} Wdh., „${x.note}“)`);
  // umgekehrte Zeitfolge: Notiz zuerst, Korrektur danach
  let [A2, B2] = two(true);
  B2 = edit2(B2, at(1), (d) => void (ex0(d).sets[0].note = 'Griff eng'));
  A2 = edit2(A2, at(2), (d) => Object.assign(ex0(d).sets[0], { reps: 7, editedAt: at(2) }));
  const m2 = syncMerge(A2, B2);
  ok(ex0(m2).sets[0].reps === 7 && ex0(m2).sets[0].note === 'Griff eng', 'F2 umgekehrt (Notiz vor Korrektur): beide erhalten');
}
{
  // gleiches Feld auf beiden Geräten: spätere Änderung gilt, unabhängig von der Abgleichreihenfolge
  let [A, B] = two();
  A = edit2(A, at(2), (d) => void (ex0(d).note = 'später'));
  B = edit2(B, at(1), (d) => void (ex0(d).note = 'früher'));
  ok(ex0(syncMerge(A, B)).note === 'später' && ex0(syncMerge(B, A)).note === 'später', 'gleiches Feld: spätere Änderung gilt (beide Reihenfolgen)');
}
{
  // Leistungsgruppe atomar: A hakt 100 × 5 ab, B (sah den Satz offen) plant 80 × 10 und hakt später ab → nie 100 × 10
  let [A, B] = two();
  A = edit2(A, at(1), (d) => Object.assign(ex0(d).sets[0], { done: true, doneAt: at(1), editedAt: at(1), weight: 100, reps: 5, rir: 1 }));
  B = edit2(B, at(2), (d) => Object.assign(ex0(d).sets[0], { weight: 80, reps: 10 }));
  let m = syncMerge(A, B);
  const s1 = ex0(m).sets[0];
  ok(s1.done && s1.weight === 100 && s1.reps === 5, `erledigt schlägt spätere Planänderung: ${s1.weight} kg × ${s1.reps} (erwartet 100 × 5)`);
  B = edit2(B, at(3), (d) => Object.assign(ex0(d).sets[0], { done: true, doneAt: at(3), editedAt: at(3) }));
  m = syncMerge(A, B);
  const s2 = ex0(m).sets[0];
  ok(s2.weight === 80 && s2.reps === 10, `später abgehakte Fassung gilt vollständig: ${s2.weight} × ${s2.reps} (nie 100 × 10)`);
  // Auswirkung auf Rekord und Empfehlung: nur echte Leistungen
  const done = structuredClone(m);
  done.sessions[0].status = 'done';
  done.sessions[0].endedAt = at(4);
  const pr = personalRecords(done.sessions).get('chest-press');
  ok(!pr || (pr.weight.weight !== 100 || pr.weight.reps === 5), `persönlicher Rekord aus echter Leistung (${pr ? `${pr.weight.weight} × ${pr.weight.reps}` : '–'})`);
  const adv = adviseExercise(done.exercises.find((e) => e.id === 'chest-press')!, done.sessions, { settings: done.settings, checkIns: {} });
  ok(adv.lastReps.every((r) => [10, 11, 12].includes(r) || r === 10), `Progressionsempfehlung beruht auf echten Wdh. (${adv.lastReps.join('/')})`);
}
{
  // Leistung unter getauschter Übung: A tauscht Übung (ohne erledigte Sätze), B hakt Satz der alten Übung ab
  let [A, B] = two();
  A = edit2(A, at(1), (d) => {
    const e = ex0(d);
    d.sessions[0].exercises[0] = { ...mkEx(e.uid, 'cable-lateral'), sets: e.sets.map((y) => ({ ...y, weight: 10 })) };
  });
  B = edit2(B, at(2), (d) => Object.assign(ex0(d).sets[0], { done: true, doneAt: at(2), editedAt: at(2), weight: 60, reps: 8 }));
  for (const [m, l] of [[syncMerge(A, B), 'A+B'], [syncMerge(B, A), 'B+A']] as const) {
    const lat = m.sessions[0].exercises.filter((e) => e.exerciseId === 'cable-lateral').flatMap((e) => e.sets.filter((x) => x.done));
    const chest = m.sessions[0].exercises.filter((e) => e.exerciseId === 'chest-press').flatMap((e) => e.sets.filter((x) => x.done && x.weight === 60));
    ok(lat.length === 0 && chest.length === 1, `${l}: 60 kg bleibt bei Brustpresse, nicht unter Seitheben (Seitheben erledigt ${lat.length}, Brustpresse 60 kg ${chest.length})`);
  }
  const m = syncMerge(A, B);
  ok(view(syncMerge(m, B)) === view(m) && view(syncMerge(A, m)) === view(m), 'Tausch-Konflikt: erneuter Abgleich stabil');
}
{
  // Löschung vs. Bearbeitung: Satz auf A gelöscht, auf B danach korrigiert → Korrektur gilt (spätere Handlung); umgekehrt bleibt gelöscht
  let [A, B] = two(true);
  A = edit2(A, at(1), (d) => { d.deleted = { [ex0(d).sets[1].id]: at(1) }; ex0(d).sets.splice(1, 1); });
  B = edit2(B, at(2), (d) => Object.assign(ex0(d).sets[1], { reps: 3, editedAt: at(2) }));
  ok(ex0(syncMerge(A, B)).sets.some((x) => x.reps === 3), 'Löschen vor Korrektur: Korrektur bleibt');
  let [A2, B2] = two(true);
  B2 = edit2(B2, at(1), (d) => Object.assign(ex0(d).sets[1], { reps: 3, editedAt: at(1) }));
  A2 = edit2(A2, at(2), (d) => { d.deleted = { [ex0(d).sets[1].id]: at(2) }; ex0(d).sets.splice(1, 1); });
  ok(!ex0(syncMerge(A2, B2)).sets.some((x) => x.id === 'a-2'), 'Korrektur vor Löschen: bleibt gelöscht');
  // Notiz nach Löschung: spätere Handlung gilt ebenfalls
  let [A3, B3] = two(true);
  A3 = edit2(A3, at(1), (d) => { d.deleted = { [ex0(d).sets[1].id]: at(1) }; ex0(d).sets.splice(1, 1); });
  B3 = edit2(B3, at(2), (d) => void (ex0(d).sets[1].note = 'nachgetragen'));
  ok(ex0(syncMerge(A3, B3)).sets.some((x) => x.note === 'nachgetragen'), 'Löschen vor Notiz: Satz mit Notiz bleibt');
}
{
  // offener Satz auf A entfernt, auf B (ohne davon zu wissen) danach neu geplant → spätere Handlung gilt, Satz bleibt;
  // umgekehrt (Planänderung vor dem Entfernen) bleibt er entfernt
  let [A, B] = two();
  A = edit2(A, at(1), (d) => void ex0(d).sets.splice(2, 1));
  B = edit2(B, at(2), (d) => void (ex0(d).sets[2].weight = 52.5));
  ok(ex0(syncMerge(A, B)).sets.some((x) => x.id === 'a-3' && x.weight === 52.5) && view(syncMerge(A, B)) === view(syncMerge(B, A)), 'Entfernen vor Planänderung: Satz bleibt (spätere Handlung)');
  let [A2, B2] = two();
  B2 = edit2(B2, at(1), (d) => void (ex0(d).sets[2].weight = 52.5));
  A2 = edit2(A2, at(2), (d) => void ex0(d).sets.splice(2, 1));
  ok(!ex0(syncMerge(A2, B2)).sets.some((x) => x.id === 'a-3'), 'Planänderung vor Entfernen: Satz bleibt entfernt');
}
{
  // Reihenfolge (A) und Notiz (B) unabhängig; Training-Notiz und Bewertung
  let [A, B] = two();
  A = edit2(A, at(1), (d) => d.sessions[0].exercises.reverse());
  B = edit2(B, at(2), (d) => { ex0(d).note = 'B'; d.sessions[0].notes = 'Notiz Training'; });
  const m = syncMerge(A, B);
  ok(m.sessions[0].exercises[0].uid === 'b' && m.sessions[0].exercises.find((e) => e.uid === 'a')!.note === 'B' && m.sessions[0].notes === 'Notiz Training', 'Umstellung A + Notizen B erhalten');
}
{
  // Feedback (A) und Pausenzeit (B) und Entscheidung (A) – unabhängige Gruppen
  let [A, B] = two();
  A = edit2(A, at(1), (d) => { ex0(d).feedback = 'hard'; ex0(d).decision = 'declined'; ex0(d).declineReason = 'device'; });
  B = edit2(B, at(2), (d) => { ex0(d).restSec = 180; ex0(d).sets[0].note = 'x'; });
  const e = ex0(syncMerge(B, A));
  ok(e.feedback === 'hard' && e.decision === 'declined' && e.declineReason === 'device' && e.restSec === 180 && e.sets[0].note === 'x', 'Bewertung, Entscheidung (A) und Pause, Satznotiz (B) erhalten');
}
{
  // ältere App-Version (ohne Feldzeitpunkte) auf einem Gerät: Verhalten wie bisher, nichts geht verloren
  let [A, B] = two(true);
  delete B.sessions[0].fa;
  A = edit2(A, at(1), (d) => void (ex0(d).sets[0].note = 'neu A'));
  B = produce(B, (d) => { Object.assign(ex0(d).sets[1], { reps: 4, editedAt: at(2) }); ex0(d).modifiedAt = at(2); d.sessions[0].modifiedAt = at(2); d.updatedAt = at(2); });
  const m = syncMerge(A, B);
  ok(ex0(m).sets[1].reps === 4 && view(m) === view(syncMerge(B, A)), `Mischbetrieb mit alter Version: Korrektur erhalten, Reihenfolge egal (Notiz A: „${ex0(m).sets[0].note}“)`);
  const old = structuredClone(r0Old());
  ok(view(syncMerge(old, old)) === view(old), 'alte Daten ohne Feldzeitpunkte: unverändert');
}
function r0Old() {
  const d = root(true);
  delete d.sessions[0].fa;
  return d;
}
function edit2(d: AppData, t: number, fn: (d: AppData) => void): AppData {
  const next = produce(d, (dr) => {
    fn(dr);
    dr.updatedAt = t;
  });
  return stampChanged(d, next, t);
}

console.log(fails ? `FEHLER: ${fails} Prüfungen fehlgeschlagen` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as unknown as { process: { exitCode: number } }).process.exitCode = 1;
