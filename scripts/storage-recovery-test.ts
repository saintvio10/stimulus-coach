// Datenverlust-Szenario vom 09.12.: Training abgehakt, aber nicht „Speichern & beenden“ – und der Stand fehlte am nächsten Tag.
// Ursache (iOS): IndexedDB verliert im Hintergrund die Verbindung, die Sätze landen nur in der Ersatzkopie (LocalStorage);
// beim nächsten Öffnen wurde nur die ältere IndexedDB gelesen. Jetzt: beide Kopien zusammenführen, Laden-Fehler sperren das
// Schreiben, verworfene Trainings landen im Papierkorb.
import 'fake-indexeddb/auto';
import { set as idbSet, get as idbGet } from 'idb-keyval';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

const { defaultData, idbStorage, useStore, flushIdb } = await import('../src/lib/store');
const { useSaveStatus } = await import('../src/lib/saveStatus');
// erst die Start-Hydrierung des Stores abwarten (sie schreibt einmal den leeren Anfangsstand)
await new Promise<void>((r) => (useStore.persist.hasHydrated() ? r() : useStore.persist.onFinishHydration(() => r())));
await new Promise((r) => setTimeout(r, 50));
type AppData = import('../src/lib/types').AppData;
type Session = import('../src/lib/types').Session;

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const wrap = (st: AppData) => JSON.stringify({ state: st, version: 5 });
const sess = (id: string, date: string, status: 'done' | 'active', done: boolean): Session =>
  ({
    id,
    date,
    startedAt: Date.parse(`${date}T17:00:00`),
    ...(status === 'done' ? { endedAt: Date.parse(`${date}T18:00:00`) } : {}),
    status,
    title: 'Oberkörper',
    split: 'upper',
    plannedMinutes: 60,
    exercises: [{ uid: 'u' + id, exerciseId: 'chest-press', repMin: 6, repMax: 10, targetRir: 1, restSec: 120, recWeight: 60, skipped: false, note: '', sets: [1, 2, 3].map((k) => ({ id: `${id}-${k}`, weight: 60, reps: 8, rir: 1, failure: false, done, doneAt: done ? Date.parse(`${date}T17:${10 + k * 5}:00`) : undefined, note: '' })) }],
  }) as Session;

// Älterer Stand in IndexedDB (ohne gestriges Training, aber heute geändert), neuerer Trainingsstand nur in LocalStorage
const base = defaultData();
base.sessions = [sess('old', '2026-12-05', 'done', true)];
const idbState: AppData = { ...structuredClone(base), updatedAt: Date.parse('2026-12-10T09:00:00') };
idbState.nutrition = { '2026-12-10': { entries: [{ id: 'f1', name: 'Skyr', kcal: 120, protein: 20, source: 'manual' }], creatine: false } } as AppData['nutrition'];
const lsState: AppData = { ...structuredClone(base), updatedAt: Date.parse('2026-12-09T18:30:00') };
lsState.sessions = [...lsState.sessions, sess('yesterday', '2026-12-09', 'active', true)];

await idbSet('stimulus-data', wrap(idbState));
mem.set('stimulus-data', wrap(lsState));
const raw = await idbStorage.getItem('stimulus-data');
const got = (JSON.parse(raw as string) as { state: AppData }).state;
const y = got.sessions.find((x) => x.id === 'yesterday');
ok(!!y && y.exercises[0].sets.filter((x) => x.done).length === 3, 'Training von gestern aus der Ersatzkopie zurückgeholt (3 abgehakte Sätze)');
ok(got.sessions.some((x) => x.id === 'old') && !!got.nutrition['2026-12-10']?.entries.length, 'heutige Änderungen aus IndexedDB bleiben erhalten');
ok(useSaveStatus.getState().recovered?.sessions === 1, 'Hinweis „1 Training wiederhergestellt“');

// Uralte Ersatzkopie (> 14 Tage älter) wird nicht eingemischt
useSaveStatus.setState({ recovered: null });
const ancient: AppData = { ...structuredClone(base), updatedAt: Date.parse('2026-10-01T10:00:00'), sessions: [sess('zombie', '2026-09-30', 'done', true)] };
mem.set('stimulus-data', wrap(ancient));
const raw2 = JSON.parse((await idbStorage.getItem('stimulus-data')) as string) as { state: AppData };
ok(!raw2.state.sessions.some((x) => x.id === 'zombie'), 'uralte Ersatzkopie bringt keine gelöschten Einträge zurück');

// Schreiben: Einzeldatensätze in IndexedDB (zusammengesetzt = geschriebener Stand), Journal nach Bestätigung entfernt,
// kleine Stände zusätzlich als vollständige Kopie in LocalStorage mit derselben Revision
await idbStorage.setItem('stimulus-data', wrap(idbState));
await flushIdb();
const { assemble, decodeJournal } = await import('../src/lib/records');
const { createStore } = await import('idb-keyval');
const kvs = createStore('keyval-store', 'keyval');
const recs = new Map<string, string>();
await kvs('readonly', (os) => {
  const qk = os.getAllKeys(IDBKeyRange.bound('sr:', 'sr:\uffff'));
  const qv = os.getAll(IDBKeyRange.bound('sr:', 'sr:\uffff'));
  return new Promise<void>((res) => (os.transaction.oncomplete = () => (qk.result.forEach((k, i) => recs.set(String(k).slice(3), qv.result[i] as string)), res())));
});
const idbRev = Number(await idbGet('stimulus-rec-rev'));
ok(assemble((k) => recs.get(k)) === wrap(idbState) && (await idbGet('stimulus-data')) === undefined, `Speicherung als Einzeldatensätze (${recs.size}), zusammengesetzt identisch; altes Format entfernt`);
const copy = decodeJournal(mem.get('stimulus-copy'));
ok(!mem.has('stimulus-journal') && !mem.has('stimulus-data') && !!copy?.full && copy.rev === idbRev, `Journal nach Bestätigung entfernt, vollständige Kopie in LocalStorage (Revision ${copy?.rev} = ${idbRev})`);

// Wert eines Datensatzes kehrt zum bestätigten Text zurück, während der vorige Schreibvorgang (mit dem Zwischenwert) noch
// läuft: das Journal muss ihn trotzdem enthalten – sonst ergäbe IndexedDB (Zwischenwert) + Journal nach einem Absturz den
// Zwischenwert statt des letzten Werts
{
  const big = (c: string) => Array.from({ length: 800 }, (_, i) => c + i);
  const st = (c: string) => JSON.stringify({ state: { ...structuredClone(idbState), updatedAt: 1, extraList: big(c) }, version: 5 });
  await idbStorage.setItem('stimulus-data', st('a'));
  await flushIdb();
  const S = await import('../src/lib/store');
  // Schreibvorgang mit „b“ genau dann anhalten, wenn er unterwegs ist
  let release = () => {};
  let reached = () => {};
  const atCommit = new Promise<void>((r) => (reached = r));
  S.storageTestHooks.beforeCommit = () => (reached(), new Promise<void>((r) => (release = r)));
  await idbStorage.setItem('stimulus-data', st('b'));
  await atCommit;
  S.storageTestHooks.beforeCommit = null;
  const inFlight = S.storageInternals().running.includes('f:extraList');
  await idbStorage.setItem('stimulus-data', st('a'));
  release();
  const j = decodeJournal(mem.get('stimulus-journal'));
  const t = j?.put.get('f:extraList');
  ok(inFlight && !!t && t.includes('"a0"'), `zurückgeänderter Wert während laufendem Schreiben steht im Journal (Schreibvorgang unterwegs: ${inFlight}, im Journal: ${!!t})`);
  await flushIdb();
}

// Übergabe: Instanz speichert, wird vor dem Abschluss abgelöst, ihr Schreibvorgang wird abgewiesen (eine andere Instanz hat
// neuer geschrieben) – ihr Stand wird übergeben und beim nächsten Laden zusammengeführt, nicht verworfen
{
  const S = await import('../src/lib/store');
  const base2 = JSON.parse(st0());
  function st0() {
    return JSON.stringify({ state: { ...structuredClone(idbState), updatedAt: 2 }, version: 5 });
  }
  await idbStorage.setItem('stimulus-data', st0());
  await flushIdb();
  // eine andere Instanz hat inzwischen neuer geschrieben (Revision in IndexedDB weit höher)
  await idbSet('stimulus-rec-rev', 10_000);
  const mine = structuredClone(base2);
  mine.state.sessions = [...mine.state.sessions, sess('nur-abgeloest', '2026-12-11', 'done', true)];
  mine.state.updatedAt = 3;
  let writer = true;
  S.setWriteGate(() => writer);
  await idbStorage.setItem('stimulus-data', JSON.stringify(mine));
  writer = false; // Übernahme, bevor der Schreibvorgang ankommt
  await flushIdb();
  const handed = await idbGet<string>('stimulus-handover');
  ok(!!handed && handed.includes('nur-abgeloest') && !!mem.get('stimulus-handover-at'), 'abgewiesener Stand einer abgelösten Instanz liegt als Übergabe bereit (mit Signal)');
  writer = true;
  const loaded = JSON.parse((await idbStorage.getItem('stimulus-data')) as string) as { state: AppData };
  ok(loaded.state.sessions.some((x) => x.id === 'nur-abgeloest'), 'beim nächsten Laden zusammengeführt – das Training der abgelösten Instanz ist da');
  S.setWriteGate(() => true);
  await idbSet('stimulus-rec-rev', 0);
}

// alles gelöscht = neue Installation (kein Fehler)
await idbStorage.removeItem('stimulus-data');
ok((await idbStorage.getItem('stimulus-data')) === null && !useSaveStatus.getState().loadFailed, 'leer → normaler Neustart, kein Fehler');

// Papierkorb: offenes Training ohne abgehakten Satz wird beim nächsten Start nicht still verworfen
const st = useStore.getState();
st.replaceAll({ ...defaultData(), sessions: [sess('typed', '2026-12-09', 'active', false)] });
useStore.getState().startSession(null, 'Neu');
const after = useStore.getState();
ok(after.trash?.some((t) => t.session.id === 'typed') === true, 'nicht abgehaktes Training landet im Papierkorb statt verloren');
after.discardSession(after.sessions.find((x) => x.status === 'active')!.id);
useStore.getState().restoreFromTrash('typed');
const back = useStore.getState().sessions.find((x) => x.status === 'active');
ok(!!back && back.exercises[0].sets.length === 3 && back.id !== 'typed', 'aus dem Papierkorb wieder geöffnet (neue ID, alle eingetragenen Werte)');

// Training von gestern nachträglich speichern: Ende = letzter abgehakter Satz
useStore.getState().replaceAll({ ...defaultData(), sessions: [sess('late', '2026-12-09', 'active', true)] });
useStore.getState().finishSession('late', []);
const late = useStore.getState().sessions.find((x) => x.id === 'late')!;
ok(late.status === 'done' && late.endedAt === Date.parse('2026-12-09T17:25:00'), `nachträglich gespeichert mit Ende ${new Date(late.endedAt!).toLocaleTimeString('de-DE')} statt „jetzt“`);

// Training nachtragen: Vorlage = früheres Training, Datum = vergangener Tag, Dauer geschätzt, keine „heute“-Zeitstempel
{
  const tpl = sess('tpl', '2026-12-08', 'done', true);
  useStore.getState().replaceAll({ ...defaultData(), sessions: [tpl] });
  const id = useStore.getState().backfillSession('2026-12-09', { session: tpl })!;
  let b = useStore.getState().sessions.find((x) => x.id === id)!;
  ok(b.status === 'active' && b.backfill === true && b.date === '2026-12-09' && new Date(b.startedAt).getHours() === 17, 'nachgetragenes Training am 9.12. um die Uhrzeit der Vorlage');
  ok(b.exercises.length === 1 && b.exercises[0].sets.length === 3 && b.exercises[0].sets.every((x) => !x.done && x.weight === 60 && x.reps === 8), 'Übungen und Werte der Vorlage übernommen, nichts vorab abgehakt');
  for (const x of b.exercises[0].sets) useStore.getState().updateSet(id, b.exercises[0].uid, x.id, { done: true });
  b = useStore.getState().sessions.find((x) => x.id === id)!;
  ok(b.exercises[0].sets.every((x) => x.done && x.doneAt == null), 'abgehakt ohne Zeitstempel von heute');
  useStore.getState().finishSession(id, []);
  b = useStore.getState().sessions.find((x) => x.id === id)!;
  ok(b.status === 'done' && b.date === '2026-12-09' && b.endedAt! - b.startedAt === 20 * 60_000, `gespeichert für den 9.12., Dauer geschätzt (${(b.endedAt! - b.startedAt) / 60000} min)`);
  useStore.getState().startSession(null, 'Läuft');
  ok(useStore.getState().backfillSession('2026-12-07', {}) === null, 'nicht nachtragen, während ein anderes Training läuft');
}

// Was war an einem vergangenen Tag geplant? Neu berechnet aus den Daten bis zum Vortag; künftig gespeichert
{
  const { plannedFor } = await import('../src/engine/planHistory');
  const { buildPlan } = await import('../src/engine/planner');
  const d = defaultData();
  d.settings.onboarded = true;
  d.sessions = [sess('a', '2026-12-07', 'done', true), sess('b', '2026-12-08', 'done', true)];
  d.availability = { '2026-12-09': 'yes' };
  const r = plannedFor(d, '2026-12-09');
  console.log('  geplant 9.12.:', r?.source, r?.plan.label, r?.plan.exercises.map((e) => `${e.exerciseId} ${e.sets}×${e.recWeight}`).join(', '));
  ok(!!r && r.source === 'reconstructed' && r.plan.exercises.length > 0, 'Plan für den 9.12. aus den Daten bis 8.12. neu berechnet');
  // gleicher Plan wie an jenem Morgen (Planer mit denselben Daten und Uhrzeit)
  const direct = buildPlan({ ...d, sessions: d.sessions }, new Date('2026-12-09T07:00:00').getTime()).sessions.find((p) => p.date === '2026-12-09');
  ok(!!direct && direct.exercises.map((e) => e.exerciseId).join() === r!.plan.exercises.map((e) => e.exerciseId).join(), 'identisch mit dem Plan, den die App am Morgen des 9.12. gezeigt hätte');
  // gespeicherter Tagesplan hat Vorrang
  d.planLog = { '2026-12-09': { label: 'Gespeichert', at: 1, exercises: [{ exerciseId: 'chest-press', sets: 3, recWeight: 62.5, repTarget: 8, repMin: 6, repMax: 10, targetRir: 1, restSec: 120 }] } };
  ok(plannedFor(d, '2026-12-09')?.source === 'saved' && plannedFor(d, '2026-12-09')?.plan.label === 'Gespeichert', 'gespeicherter Tagesplan hat Vorrang');
  useStore.getState().replaceAll(d);
  const id = useStore.getState().backfillSession('2026-12-09', { plan: plannedFor(d, '2026-12-09')!.plan })!;
  const b = useStore.getState().sessions.find((x) => x.id === id)!;
  ok(b.exercises[0].sets.length === 3 && b.exercises[0].sets[0].weight === 62.5 && b.exercises[0].sets[0].reps === 8 && b.title === 'Gespeichert', 'Nachtragen übernimmt den geplanten Tag (3 × 62,5 kg × 8)');
}

// Nachtragen verfälscht keine Zeiten; Cardio zählt als Aktivität
{
  const { sessionTiming } = await import('../src/engine/timing');
  const { avgDurationMin } = await import('../src/engine/stats');
  const { activityMuscles, ACTIVITY_TYPES } = await import('../src/engine/activities');
  const d = defaultData();
  const bf = { ...sess('bf', '2026-12-09', 'active', false), backfill: true } as Session;
  const t = sessionTiming(bf, d, Date.parse('2026-12-10T11:00:00'));
  ok(t.elapsedMin === 0 && !/\bh\b/.test(t.label) && /Nachtragen/.test(t.label), `während des Nachtragens keine „17 h“: „${t.label}“`);
  const normal = { ...sess('n', '2026-12-01', 'done', true) } as Session;
  const est = { ...sess('e', '2026-12-09', 'done', true), backfill: true, endedAt: Date.parse('2026-12-09T23:00:00') } as Session;
  ok(avgDurationMin([normal, est]) === 60, 'Ø-Trainingsdauer ohne geschätzte (nachgetragene) Einheiten');
  const tm = activityMuscles({ id: 'a', date: '2026-12-09', type: 'treadmill', minutes: 10, intensity: 'light' });
  ok(ACTIVITY_TYPES.treadmill.label === 'Laufband' && (tm.calves ?? 0) > 0 && (tm.calves ?? 0) < 0.2, `Laufband 10 min locker zählt leicht für Waden (${tm.calves})`);
}

console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
