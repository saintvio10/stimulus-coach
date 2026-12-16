// Speicher-Prüfstand (Befund N2): Datenintegrität bei sofortigem Schließen, Absturz, Neuladen, Offline-Betrieb und
// Abgleich zwischen Geräten. Jedes „Gerät“ ist ein eigener Prozess (Neustart = neuer Prozess). IndexedDB, LocalStorage
// und Cloud sind Nachbauten mit einstellbarer Schreibverzögerung – „crash“ beendet den Prozess sofort nach der
// Änderung, verzögerte IndexedDB-Schreibvorgänge kommen dann nie an. Dadurch deterministisch, ohne Zufall.
// ROOT=<Pfad> prüft einen anderen Quellstand (z. B. den Stand vor der Korrektur).
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { spawnSync } from 'node:child_process';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { tmpdir } from 'node:os';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { join } from 'node:path';
import type { AppData, Session } from '../src/lib/types';
import { idbState, storedState } from './storage-harness/stored';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const process = (globalThis as any).process as { env: Record<string, string | undefined>; argv: string[]; execPath: string; exitCode?: number; exit: (c: number) => never };

const repo = new URL('..', import.meta.url).pathname;
const H = join(repo, 'scripts/storage-harness');
const tmp = mkdtempSync(join(tmpdir(), 'stimulus-storage-'));
let fails = 0;
const results: { id: string; ok: boolean; text: string }[] = [];
const ok = (id: string, c: boolean, m: string) => {
  if (!c) fails++;
  results.push({ id, ok: c, text: m });
  console.log(`${c ? '✓' : '✗'} [${id}] ${m}`);
};

type Op = Record<string, unknown> & { op: string };
type Status = { error?: string | null; degraded?: { missing: string } | null; sync?: { state: string; error: string | null }; wipedElsewhere?: { sessions: number } | null };
type Out = { dump?: AppData; sync?: string; message?: string; pull?: string; status?: Status; pending?: boolean; wipe?: unknown; stash?: string | null }[];
let n = 0;
/** neues Gerät (leerer Speicher) bzw. neuer Server für ein Szenario */
const newDir = (name: string) => {
  const d = join(tmp, `${++n}-${name}`);
  spawnSync('mkdir', ['-p', d]);
  return d;
};
function run(dir: string, server: string, program: Op[], env: Record<string, string> = {}): Out {
  // OLD_APP=<Pfad>: dieses Gerät läuft mit einer älteren App-Version (eigener Quellstand samt Prüfstand)
  const root = env.OLD_APP ?? repo;
  const h = join(root, 'scripts/storage-harness');
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--import', join(h, 'register.mjs'), '--import', join(h, 'ls-shim.mjs'), '--import', join(h, 'clock.mjs'), join(h, 'device.ts'), JSON.stringify(program)], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 29,
    env: { ...process.env, DEV_DIR: dir, SERVER: server, ...env },
  });
  if (r.status !== 0) throw new Error(`Gerät ${dir} beendet mit ${r.status}: ${r.stderr.slice(-1500)}`);
  const line = r.stdout.trim().split('\n').pop() ?? '[]';
  return JSON.parse(line) as Out;
}
/** jeder ausgelesene Stand: keine doppelten Trainings, Übungen oder Sätze */
let dupes = 0;
function noDuplicates(d: AppData, where: string) {
  const ids = (xs: string[]) => xs.length !== new Set(xs).size;
  const bad = ids(d.sessions.map((s) => s.id)) || d.sessions.some((s) => ids(s.exercises.map((e) => e.uid)) || s.exercises.some((e) => ids(e.sets.map((x) => x.id))));
  if (bad) {
    dupes++;
    console.log(`✗ Duplikat in ${where}`);
  }
}
const dump = (dir: string, server: string, env: Record<string, string> = {}): AppData => {
  const d = run(dir, server, [{ op: 'dump' }], env)[0].dump!;
  noDuplicates(d, dir);
  return d;
};
const active = (d: AppData): Session | undefined => d.sessions.find((s) => s.status === 'active');
const serverData = (server: string): AppData | null => (existsSync(server) ? (JSON.parse(readFileSync(server, 'utf8')).rows['user-1']?.data ?? null) : null);
/** Trainingsinhalt ohne Zeitstempel-Metadaten (für „gleicher Stand auf allen Geräten“) */
const content = (d: AppData | null) =>
  JSON.stringify(
    (d?.sessions ?? []).map((s) => ({
      id: s.id,
      status: s.status,
      ex: s.exercises.map((e) => ({ uid: e.uid, id: e.exerciseId, note: e.note, skipped: e.skipped, sets: e.sets.map((x) => [x.id, x.weight, x.reps, x.done, x.note]) })),
    })),
  );
const BASE: Op[] = [{ op: 'seed' }, { op: 'start' }, { op: 'flush' }];

function scenario(id: string, title: string, fn: () => void) {
  // ONLY=<Muster>: nur passende Szenarien (zur Fehlersuche)
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(id)) return;
  try {
    fn();
  } catch (e) {
    ok(id, false, `${title}: Abbruch – ${(e as Error).message.slice(0, 300)}`);
  }
}

// 1 Übung hinzufügen und sofort schließen
scenario('1', 'Übung hinzufügen', () => {
  const a = newDir('s1');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'crash' }]);
  const d = dump(a, sv);
  ok('1', !!active(d)?.exercises.some((e) => e.exerciseId === 'lat-pulldown'), `Übung hinzugefügt, App sofort beendet → nach Neustart vorhanden (${active(d)?.exercises.map((e) => e.exerciseId).join(', ')})`);
});

// 2 Übung entfernen („Entfernen“ = heute auslassen) und sofort schließen
scenario('2', 'Übung entfernen', () => {
  const a = newDir('s2a');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'miss', ex: 0 }, { op: 'crash' }]);
  const d = dump(a, sv);
  ok('2', active(d)?.exercises[0].skipped === true, `Übung ohne erledigte Sätze entfernt → bleibt entfernt (ausgelassen: ${active(d)?.exercises[0].skipped})`);
  const b = newDir('s2b');
  run(b, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'flush' }]);
  run(b, sv, [{ op: 'miss', ex: 0 }, { op: 'crash' }]);
  const e = active(dump(b, sv))?.exercises[0];
  ok('2', e?.sets.length === 1 && e.sets[0].done, `Übung mit 1 erledigtem Satz entfernt → offene Sätze bleiben weg (${e?.sets.length} Satz/Sätze)`);
});

// 3 Gewicht oder Wiederholungen ändern und sofort neu laden
scenario('3', 'Gewicht/Wdh. ändern', () => {
  const a = newDir('s3');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'weight', ex: 0, set: 1, w: 62.5 }, { op: 'reps', ex: 0, set: 1, r: 7 }, { op: 'crash' }]);
  const s1 = active(dump(a, sv))?.exercises[0].sets[1];
  ok('3', s1?.weight === 62.5 && s1.reps === 7, `offener Satz 62,5 kg × 7 eingetragen → nach Neustart ${s1?.weight} kg × ${s1?.reps}`);
  run(a, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'flush' }]);
  run(a, sv, [{ op: 'reps', ex: 0, set: 0, r: 9 }, { op: 'crash' }]);
  const s0 = active(dump(a, sv))?.exercises[0].sets[0];
  ok('3', s0?.reps === 9 && s0.done, `erledigten Satz auf 9 Wdh. korrigiert → nach Neustart ${s0?.reps} Wdh.`);
});

// 4 Satz hinzufügen oder entfernen
scenario('4', 'Satz hinzufügen/entfernen', () => {
  const a = newDir('s4');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'addSet', ex: 0 }, { op: 'crash' }]);
  ok('4', active(dump(a, sv))?.exercises[0].sets.length === 4, `Satz hinzugefügt → ${active(dump(a, sv))?.exercises[0].sets.length} Sätze (erwartet 4)`);
  run(a, sv, [{ op: 'flush' }]);
  const before4 = active(dump(a, sv))?.exercises[0].sets.length ?? 0;
  run(a, sv, [{ op: 'removeSet', ex: 0, set: -1 }, { op: 'crash' }]);
  ok('4', active(dump(a, sv))?.exercises[0].sets.length === before4 - 1, `offenen Satz entfernt → ${active(dump(a, sv))?.exercises[0].sets.length} Sätze (erwartet ${before4 - 1})`);
  run(a, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'flush' }]);
  run(a, sv, [{ op: 'removeSet', ex: 0, set: 0 }, { op: 'crash' }]);
  const sets = active(dump(a, sv))?.exercises[0].sets ?? [];
  ok('4', sets.length === before4 - 2 && !sets.some((x) => x.done), `erledigten Satz gelöscht → bleibt gelöscht (${sets.length} Sätze, ${sets.filter((x) => x.done).length} erledigt)`);
});

// 5 Satz abhaken oder nachträglich korrigieren (inkl. Abhaken rückgängig)
scenario('5', 'Satz abhaken/korrigieren', () => {
  const a = newDir('s5');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'crash' }]);
  ok('5', !!active(dump(a, sv))?.exercises[0].sets[0].done, 'Satz abgehakt → nach Neustart abgehakt');
  run(a, sv, [{ op: 'flush' }]);
  run(a, sv, [{ op: 'weight', ex: 0, set: 0, w: 45 }, { op: 'crash' }]);
  ok('5', active(dump(a, sv))?.exercises[0].sets[0].weight === 45, `abgehakten Satz auf 45 kg korrigiert → ${active(dump(a, sv))?.exercises[0].sets[0].weight} kg`);
  run(a, sv, [{ op: 'flush' }]);
  run(a, sv, [{ op: 'undone', ex: 0, set: 0 }, { op: 'crash' }]);
  ok('5', active(dump(a, sv))?.exercises[0].sets[0].done === false, `Abhaken rückgängig gemacht → bleibt offen (erledigt: ${active(dump(a, sv))?.exercises[0].sets[0].done})`);
});

// 6 Notizen ändern
scenario('6', 'Notizen', () => {
  const a = newDir('s6');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'exNote', ex: 0, text: 'Sitz Stufe 4' }, { op: 'setNote', ex: 0, set: 1, text: 'Griff eng' }, { op: 'crash' }]);
  const e = active(dump(a, sv))?.exercises[0];
  ok('6', e?.note === 'Sitz Stufe 4' && e.sets[1].note === 'Griff eng', `Übungs- und Satznotiz → „${e?.note}“ / „${e?.sets[1].note}“`);
});

// 7 App während eines laufenden Speichervorgangs beenden (IndexedDB braucht 400 ms, Absturz nach 100 ms)
scenario('7', 'Beenden während Speichervorgang', () => {
  const a = newDir('s7');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'wait', ms: 100 }, { op: 'crash' }], { IDB_WRITE_MS: '400' });
  const idb = idbState(a);
  const idbHas = !!(idb && active(idb)?.exercises.some((e) => e.exerciseId === 'lat-pulldown'));
  const d = dump(a, sv);
  ok('7', !idbHas && !!active(d)?.exercises.some((e) => e.exerciseId === 'lat-pulldown'), `IndexedDB-Schreibvorgang lief noch (dort fehlt die Übung: ${!idbHas}) → nach Neustart vorhanden`);
});

// 8 Mehrere Änderungen unmittelbar hintereinander
scenario('8', 'Mehrere Änderungen', () => {
  const a = newDir('s8');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [
    { op: 'addEx', id: 'lat-pulldown' },
    { op: 'weight', ex: 0, set: 2, w: 55 },
    { op: 'addSet', ex: 0 },
    { op: 'exNote', ex: 1, text: 'neu' },
    { op: 'done', ex: 0, set: 0 },
    { op: 'crash' },
  ]);
  const s = active(dump(a, sv));
  const e0 = s?.exercises[0];
  const good = !!s && s.exercises.length === 2 && s.exercises[1].note === 'neu' && e0!.sets.length === 4 && e0!.sets[2].weight === 55 && e0!.sets[0].done;
  ok('8', good, `5 Änderungen direkt hintereinander, dann beendet → alle erhalten (${s?.exercises.length} Übungen, ${e0?.sets.length} Sätze, Notiz „${s?.exercises[1]?.note ?? '–'}“)`);
});

// 9 Training offline beginnen und später synchronisieren
scenario('9', 'Offline → später synchronisieren', () => {
  const a = newDir('s9');
  const sv = join(a, 'server.json');
  const o1 = run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'done', ex: 0, set: 1 }, { op: 'sync' }], { OFFLINE: '1' });
  ok('9', o1[0]?.sync === 'error' && !serverData(sv), `offline: Abgleich scheitert sichtbar (${o1[0]?.message}), nichts auf dem Server`);
  run(a, sv, [{ op: 'finish' }, { op: 'crash' }], { OFFLINE: '1' });
  run(a, sv, [{ op: 'sync' }]);
  const srv = serverData(sv);
  const done = srv?.sessions.find((s) => s.title === 'Test');
  ok('9', done?.status === 'done' && done.exercises[0].sets.filter((x) => x.done).length === 2, `später online: Training mit 2 erledigten Sätzen auf dem Server (${done?.status})`);
});

// 10 Dieselbe Einheit auf zwei Geräten bearbeiten
scenario('10', 'Zwei Geräte, gleiche Einheit', () => {
  const a = newDir('s10a');
  const b = newDir('s10b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'done', ex: 0, set: 0 }, { op: 'wait', ms: 20 }]);
  run(b, sv, [{ op: 'exNote', ex: 0, text: 'von B' }, { op: 'done', ex: 0, set: 1 }, { op: 'addSet', ex: 0 }]);
  run(a, sv, [{ op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const da = dump(a, sv);
  const db = dump(b, sv);
  const s = active(da);
  const e0 = s?.exercises[0];
  ok('10', content(da) === content(db) && content(da) === content(serverData(sv)), 'beide Geräte und Server haben danach denselben Stand');
  ok('10', !!s?.exercises.some((e) => e.exerciseId === 'lat-pulldown'), `Übung von Gerät A erhalten (${s?.exercises.map((e) => e.exerciseId).join(', ')})`);
  ok('10', !!e0 && e0.sets[0].done && e0.sets[1].done && e0.sets.length === 4 && e0.note === 'von B', `Satz von A, Satz + Zusatzsatz + Notiz von B erhalten (${e0?.sets.filter((x) => x.done).length} erledigt, ${e0?.sets.length} Sätze, Notiz „${e0?.note}“)`);
});

// 11 Gerät mit veraltetem Datenstand erneut verbinden
scenario('11', 'Veraltetes Gerät', () => {
  const a = newDir('s11a');
  const b = newDir('s11b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(b, sv, [{ op: 'body', date: '2026-12-02', weight: 81 }], { OFFLINE: '1' });
  run(a, sv, [{ op: 'deleteSession', title: 'Test' }, { op: 'body', date: '2026-12-01', weight: 80 }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const db = dump(b, sv);
  const srv = serverData(sv)!;
  ok('11', !db.sessions.some((s) => s.title === 'Test') && !srv.sessions.some((s) => s.title === 'Test'), 'auf A gelöschtes Training kommt vom veralteten Gerät B nicht zurück');
  ok('11', db.body.length === 2 && srv.body.length === 2, `Körpergewicht von A (neu) und B (offline erfasst) erhalten (${srv.body.map((x) => x.weight).join(', ')})`);
});

// 12 Konflikte zwischen LocalStorage, IndexedDB und Cloud
scenario('12', 'LocalStorage/IndexedDB/Cloud', () => {
  const a = newDir('s12a');
  const b = newDir('s12b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(b, sv, [{ op: 'exNote', ex: 0, text: 'von B' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'crash' }]);
  run(a, sv, [{ op: 'sync' }]);
  const da = dump(a, sv);
  const s = active(da);
  ok('12', !!s?.exercises.some((e) => e.exerciseId === 'lat-pulldown') && s.exercises[0].note === 'von B', `A: Übung nur in LocalStorage (Absturz) + Notiz von B aus der Cloud → beides erhalten (${s?.exercises.length} Übungen, Notiz „${s?.exercises[0].note}“)`);
  ok('12', content(da) === content(serverData(sv)), 'Server danach auf demselben Stand');
});

// 13 Gelöschte Datensätze synchronisieren – keine unbeabsichtigte Wiederherstellung
scenario('13', 'Löschungen synchronisieren', () => {
  const a = newDir('s13a');
  const b = newDir('s13b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'done', ex: 0, set: 1 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'removeSet', ex: 0, set: 0 }, { op: 'undone', ex: 0, set: 0 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const sets = active(dump(a, sv))?.exercises[0].sets ?? [];
  const setsB = active(dump(b, sv))?.exercises[0].sets ?? [];
  ok('13', sets.filter((x) => x.done).length === 0 && setsB.filter((x) => x.done).length === 0, `A: erledigten Satz gelöscht + zweiten Satz wieder geöffnet; B hatte beide erledigt → bleiben gelöscht/offen (A: ${sets.filter((x) => x.done).length}, B: ${setsB.filter((x) => x.done).length} erledigt)`);
  ok('13', sets.length === 2 && setsB.length === 2, `keine Duplikate, gelöschter Satz nicht zurück (A: ${sets.length}, B: ${setsB.length} Sätze)`);
  // zurückgenommener Haken bleibt offen, auch wenn das andere Gerät dieselbe Übung danach anderweitig ändert (Notiz)
  const c = newDir('s13c');
  const e = newDir('s13e');
  const sv2 = join(c, 'server.json');
  run(c, sv2, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }]);
  run(e, sv2, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(c, sv2, [{ op: 'undone', ex: 0, set: 0 }]);
  run(e, sv2, [{ op: 'wait', ms: 20 }, { op: 'exNote', ex: 0, text: 'später von B' }, { op: 'sync' }]);
  run(c, sv2, [{ op: 'sync' }]);
  run(e, sv2, [{ op: 'sync' }]);
  const x0 = active(dump(c, sv2))?.exercises[0];
  ok('13', x0?.sets[0].done === false && x0.note === 'später von B', `A nimmt Haken zurück, B ändert danach die Notiz derselben Übung → Satz bleibt offen (${x0?.sets[0].done ? 'erledigt' : 'offen'}), Notiz „${x0?.note}“`);
});

// 14 Bestehende Trainingsdaten aus älteren App-Versionen
scenario('14', 'Ältere App-Versionen', () => {
  const a = newDir('s14a');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  const legacy = { state: storedState(a)!, version: 5 };
  // Format älterer Versionen: nur { state, version }, keine Revisions- und Änderungszeitpunkte
  const strip = (st: AppData) => {
    const c = structuredClone(st) as AppData & Record<string, unknown>;
    for (const s of c.sessions as (Session & Record<string, unknown>)[]) {
      delete s.modifiedAt;
      for (const e of s.exercises as unknown as Record<string, unknown>[]) delete e.modifiedAt;
    }
    return c;
  };
  const old = strip(legacy.state);
  const withEx = structuredClone(old);
  active(withEx)!.exercises.push({ ...structuredClone(active(withEx)!.exercises[0]), uid: 'legacy-x', exerciseId: 'lat-pulldown' });
  withEx.updatedAt = old.updatedAt + 1000;
  const b = newDir('s14b');
  writeFileSync(join(b, 'idb.json'), JSON.stringify({ 'stimulus-data': JSON.stringify({ state: old, version: 5 }) }));
  writeFileSync(join(b, 'ls.json'), JSON.stringify({ 'stimulus-data': JSON.stringify({ state: withEx, version: 5 }) }));
  const d = dump(b, sv);
  ok('14', !!active(d)?.exercises.some((e) => e.uid === 'legacy-x'), 'alte Version: neuere Ersatzkopie (Übung ergänzt) gegenüber IndexedDB → Übung erhalten');
  const c = newDir('s14c');
  writeFileSync(join(c, 'idb.json'), JSON.stringify({ 'stimulus-data': JSON.stringify({ state: old, version: 5 }) }));
  writeFileSync(join(c, 'ls.json'), JSON.stringify({ 'stimulus-data': JSON.stringify({ state: old, version: 5 }) }));
  const dc = dump(c, sv);
  ok('14', content(dc) === content(old), 'alte Version, beide Kopien gleich → unverändert geladen');
  // echter Export (nur lokal vorhanden, nie im Repository)
  const fx = join(repo, 'fixtures/export.json');
  if (existsSync(fx)) {
    const raw = JSON.parse(readFileSync(fx, 'utf8'));
    const st = (raw.data ?? raw.state ?? raw) as AppData;
    const e = newDir('s14e');
    writeFileSync(join(e, 'idb.json'), JSON.stringify({ 'stimulus-data': JSON.stringify({ state: st, version: 5 }) }));
    const de = dump(e, sv);
    ok('14', de.sessions.length === st.sessions.length && content(de) === content({ ...st, sessions: [...st.sessions].sort((x, y) => x.startedAt - y.startedAt) } as AppData), `echter Export (${st.sessions.length} Trainings) unverändert geladen`);
  } else console.log('  (fixtures/export.json fehlt – Teilprüfung mit echtem Export NICHT ausgeführt)');
});

// Zusatz: Schreibversuch vor Abschluss des Ladens darf den gespeicherten Stand nicht überschreiben
scenario('Z1', 'Schreiben während des Ladens', () => {
  const a = newDir('z1');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'mutateDuringLoad' }], { IDB_READ_MS: '150' });
  const d = dump(a, sv);
  ok('Z1', d.settings.onboarded === true && !!active(d), `Änderung während des Ladens → Profil/Einstellungen nicht durch den Anfangsstand ersetzt (eingerichtet: ${d.settings.onboarded}, Training: ${!!active(d)})`);
});

// Zusatz: IndexedDB fällt aus (iOS „Connection lost“) – Ersatzkopie trägt
scenario('Z2', 'IndexedDB fällt aus', () => {
  const a = newDir('z2');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'flush' }], { IDB_FAIL: '1' });
  const d = dump(a, sv);
  ok('Z2', !!active(d)?.exercises.some((e) => e.exerciseId === 'lat-pulldown'), 'IndexedDB-Schreiben scheitert, LocalStorage klappt → nach Neustart vorhanden');
});

// Zusatz: LocalStorage voll – IndexedDB trägt (sofortiger Absturz ist dann nicht abgesichert, siehe Bericht)
scenario('Z3', 'LocalStorage voll', () => {
  const a = newDir('z3');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'flush' }], { LS_QUOTA: '1000' });
  const d = dump(a, sv);
  ok('Z3', !!active(d)?.exercises.some((e) => e.exerciseId === 'lat-pulldown'), 'LocalStorage voll, IndexedDB abgeschlossen → nach Neustart vorhanden (neuerer Stand aus IndexedDB)');
});

// Zusatz: beide Speicher scheitern beim Schreiben (IndexedDB weg, LocalStorage voll) – sichtbare Meldung statt Verschlucken
scenario('Z5', 'Beide Speicher scheitern', () => {
  const a = newDir('z5');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  const o = run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'status' }], { IDB_FAIL: '1', LS_QUOTA: '1000' });
  const err = o.find((x) => x.status)?.status?.error ?? '';
  ok('Z5', /IndexedDB/.test(err) && /LocalStorage/.test(err), `Speicherfehler wird gemeldet („${err.slice(0, 70)}…“)`);
});

// Zusatz (Befund N4): Training beenden und direkt (< 1 min) ein neues starten – der Abgleich darf das neue nicht als
// „Duplikat“ löschen (die Duplikat-Regel ist für doppelt importierte, inhaltsgleiche Trainings gedacht)
scenario('Z6', 'Neues Training direkt nach dem letzten', () => {
  const a = newDir('z6');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'start', title: 'Zweites' }, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }, { op: 'sync' }]);
  const d = dump(a, sv);
  const srv = serverData(sv)!;
  const has = (x: AppData) => x.sessions.some((s) => s.title === 'Zweites' && s.status === 'active') && x.sessions.some((s) => s.title === 'Test' && s.status === 'done');
  ok('Z6', has(d) && has(srv), `beendetes + direkt danach gestartetes Training nach Abgleich: Gerät ${d.sessions.map((s) => s.title + '/' + s.status).join(', ')} · Server ${srv.sessions.map((s) => s.title + '/' + s.status).join(', ')}`);
});

// Zusatz: Löschungen ohne eigene Löschmarke (z. B. Verfügbarkeit zurückgesetzt) – nach Absturz nicht wieder da
scenario('Z7', 'Löschung ohne Löschmarke', () => {
  const a = newDir('z7');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'avail', date: '2026-12-20', value: 'yes' }, { op: 'flush' }]);
  run(a, sv, [{ op: 'avail', date: '2026-12-20', value: null }, { op: 'crash' }]);
  const d = dump(a, sv);
  ok('Z7', d.availability['2026-12-20'] === undefined, `Verfügbarkeit zurückgesetzt, sofort beendet → bleibt zurückgesetzt (${d.availability['2026-12-20'] ?? 'leer'})`);
});

// Zusatz: eine Kopie mit, eine ohne Revisionsnummer (z. B. alte, zwischengespeicherte App-Version schrieb die Ersatzkopie):
// Reihenfolge nicht belegbar → zusammenführen statt raten; das nur in der Ersatzkopie liegende Training bleibt, mit Hinweis
scenario('Z8', 'Kopie ohne Revisionsnummer', () => {
  const a = newDir('z8');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  const lsAll = JSON.parse(readFileSync(join(a, 'ls.json'), 'utf8'));
  const cur = { state: storedState(a)!, version: 5 };
  const extra = structuredClone(active(cur.state)!);
  Object.assign(extra, { id: 'nur-ersatzkopie', title: 'Gestern', status: 'done', startedAt: extra.startedAt - 86_400_000, endedAt: extra.startedAt - 82_800_000, date: '2026-12-01' });
  extra.exercises[0].sets[0] = { ...extra.exercises[0].sets[0], done: true, doneAt: extra.startedAt + 60_000 };
  cur.state.sessions.push(extra);
  cur.state.updatedAt += 1000;
  lsAll['stimulus-data'] = JSON.stringify({ state: cur.state, version: cur.version });
  writeFileSync(join(a, 'ls.json'), JSON.stringify(lsAll));
  const o = run(a, sv, [{ op: 'dump' }, { op: 'status' }]);
  const d = o[0].dump!;
  const rec = (o[1].status as { recovered?: { sessions: number } } | undefined)?.recovered;
  ok('Z8', d.sessions.some((x) => x.id === 'nur-ersatzkopie') && !!active(d), `Training nur in der Ersatzkopie (ohne Nummer) bleibt erhalten, laufendes Training ebenso (Hinweis: ${rec?.sessions ?? 0} wiederhergestellt)`);
});

// Zusatz: neues Gerät verbindet sich per „Vom Server laden“ (zusammenführen) – Profil/Einstellungen des Kontos bleiben
scenario('Z4', 'Neues Gerät verbindet sich', () => {
  const a = newDir('z4a');
  const b = newDir('z4b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }]);
  run(b, sv, [{ op: 'sync' }]);
  const srv = serverData(sv)!;
  ok('Z4', srv.settings.defaultMinutes === 75, `Konto-Einstellung 75 min nach Verbinden eines frisch eingerichteten Geräts: ${srv.settings.defaultMinutes} min (Befund N3)`);
  ok('Z4', srv.sessions.some((x) => x.title === 'Test'), 'neues Gerät verbindet sich: Trainings des Kontos bleiben erhalten');
});

// ───── N3: Einrichtung neuer Geräte – bestehende Kontoeinstellungen bleiben, echte Entscheidungen zählen ─────
const N3A: Op[] = [...BASE, { op: 'settings', defaultMinutes: 75 }, { op: 'spw', n: 4 }, { op: 'profile', weight: 82, name: 'Testperson' }, { op: 'lockEx', id: 'leg-press', locked: true }, { op: 'avail', date: '2026-12-20', value: 'yes' }, { op: 'customEx', id: 'eigene-1', name: 'Eigene Übung' }];
const kept = (d: AppData) => d.settings.defaultMinutes === 75 && d.settings.sessionsPerWeek === 4 && d.profile.weight === 82 && d.profile.name === 'Testperson' && !!d.exercises.find((e) => e.id === 'leg-press')?.locked && d.availability['2026-12-20'] === 'yes' && d.exercises.some((e) => e.id === 'eigene-1');
const keptTxt = (d: AppData) => `${d.settings.defaultMinutes} min, ${d.settings.sessionsPerWeek}×/Woche, ${d.profile.weight} kg, „${d.profile.name}“, Beinpresse gesperrt: ${!!d.exercises.find((e) => e.id === 'leg-press')?.locked}, Verfügbarkeit: ${d.availability['2026-12-20'] ?? '–'}, eigene Übung: ${d.exercises.some((e) => e.id === 'eigene-1')}`;
scenario('N3a', 'Neues Gerät, bestehendes Konto', () => {
  const a = newDir('n3a-a');
  const b = newDir('n3a-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...N3A, { op: 'sync' }]);
  run(b, sv, [{ op: 'install' }, { op: 'appStart' }, { op: 'wait', ms: 5 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const db = dump(b, sv);
  const srv = serverData(sv)!;
  ok('N3a', kept(srv) && kept(db), `frisch installiertes Gerät verbindet sich → Konto behält alles: Server ${keptTxt(srv)}`);
  ok('N3a', kept(dump(a, sv)), 'ursprüngliches Gerät nach erneutem Abgleich unverändert');
});
scenario('N3h', 'Neues Gerät: automatisch berechnete Werte des Kontos bleiben', () => {
  const a = newDir('n3h-a');
  const b = newDir('n3h-b');
  const sv = join(a, 'server.json');
  // Konto mit echter Historie; jeder App-Start berechnet die Volumenanpassung (mit Verlauf, nur alle 7 Tage je Muskel)
  run(a, sv, [{ op: 'seed' }, { op: 'history', weeks: 16 }, { op: 'appStart' }, { op: 'sync' }]);
  const acct = serverData(sv)!;
  const sorted = (o: unknown) => JSON.stringify(Object.entries((o ?? {}) as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : 1)));
  const va = sorted(acct.volumeAdjust);
  const wt = JSON.stringify(acct.weekTargets ?? {});
  run(b, sv, [{ op: 'install' }, { op: 'wait', ms: 20 }, { op: 'appStart' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const srv = serverData(sv)!;
  ok('N3h', sorted(srv.volumeAdjust) === va, `Volumenanpassung des Kontos bleibt (${Object.values(acct.volumeAdjust ?? {}).filter((v) => v && v.factor !== 1).length} Muskeln angepasst → danach ${Object.values(srv.volumeAdjust ?? {}).filter((v) => v && v.factor !== 1).length})`);
  ok('N3h', JSON.stringify(srv.weekTargets ?? {}) === wt || Object.keys(acct.weekTargets ?? {}).every((k) => JSON.stringify(srv.weekTargets?.[k]) === JSON.stringify(acct.weekTargets?.[k])), 'Wochenziel-Momentaufnahmen des Kontos bleiben');
});
scenario('N3b', 'Neues Gerät, Konto aus älterer App-Version', () => {
  const a = newDir('n3b-a');
  const b = newDir('n3b-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...N3A, { op: 'strip' }, { op: 'sync' }]);
  const raw = serverData(sv) as AppData & { fieldAt?: unknown };
  run(b, sv, [{ op: 'install' }, { op: 'appStart' }, { op: 'wait', ms: 5 }, { op: 'sync' }]);
  const srv = serverData(sv)!;
  ok('N3b', !Object.keys(raw.fieldAt ?? {}).length && kept(srv), `Serverstand ohne Änderungszeitpunkte → persönliche Werte bleiben: ${keptTxt(srv)}`);
});
scenario('N3c', 'Neues Gerät mit eigenen Daten vor der Anmeldung', () => {
  const a = newDir('n3c-a');
  const b = newDir('n3c-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...N3A, { op: 'sync' }]);
  run(b, sv, [{ op: 'install' }, { op: 'appStart' }, { op: 'wait', ms: 20 }, { op: 'profile', weight: 84 }, { op: 'start', title: 'Auf B' }, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  const srv = serverData(sv)!;
  ok('N3c', srv.profile.weight === 84 && srv.settings.defaultMinutes === 75 && srv.profile.name === 'Testperson', `auf B danach bewusst geändertes Gewicht (84 kg) gilt, übrige Kontowerte bleiben (${srv.profile.weight} kg, ${srv.settings.defaultMinutes} min, „${srv.profile.name}“)`);
  ok('N3c', srv.sessions.some((x) => x.title === 'Auf B') && srv.sessions.some((x) => x.title === 'Test'), 'Trainings beider Geräte erhalten');
});
scenario('N3d', 'Neues Konto ohne Serverstand', () => {
  const b = newDir('n3d-b');
  const sv = join(b, 'server.json');
  run(b, sv, [{ op: 'install' }, { op: 'appStart' }, { op: 'profile', weight: 70 }, { op: 'sync' }]);
  ok('N3d', serverData(sv)?.profile.weight === 70, `erstes Gerät eines neuen Kontos lädt seinen Stand hoch (${serverData(sv)?.profile.weight} kg)`);
});
scenario('N3e', 'Zurückgesetzte Verfügbarkeit / „ohne Gym“ / gelöschte eigene Übung', () => {
  const a = newDir('n3e-a');
  const b = newDir('n3e-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...N3A, { op: 'away', date: '2026-12-21', on: true }, { op: 'sync' }]);
  run(b, sv, [{ op: 'install' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'wait', ms: 20 }, { op: 'avail', date: '2026-12-20', value: null }, { op: 'away', date: '2026-12-21', on: false }, { op: 'removeEx', id: 'eigene-1' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const srv = serverData(sv)!;
  const db = dump(b, sv);
  const gone = (d: AppData) => d.availability['2026-12-20'] === undefined && !(d.awayDays ?? []).includes('2026-12-21') && !d.exercises.some((e) => e.id === 'eigene-1');
  ok('N3e', gone(srv) && gone(db), `auf A zurückgesetzt/gelöscht, B hatte den alten Stand → bleibt zurückgesetzt (Server: Verfügbarkeit ${srv.availability['2026-12-20'] ?? '–'}, ohne Gym ${(srv.awayDays ?? []).includes('2026-12-21')}, eigene Übung ${srv.exercises.some((e) => e.id === 'eigene-1')})`);
});
scenario('N3f', 'Verschiedene Einstellungen auf zwei Geräten', () => {
  const a = newDir('n3f-a');
  const b = newDir('n3f-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'install' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'wait', ms: 10 }, { op: 'settings', defaultMinutes: 90 }]);
  run(b, sv, [{ op: 'wait', ms: 10 }, { op: 'spw', n: 2 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  const srv = serverData(sv)!;
  ok('N3f', srv.settings.defaultMinutes === 90 && srv.settings.sessionsPerWeek === 2 && content(dump(b, sv)) === content(srv), `A ändert Dauer (90), B Häufigkeit (2) → beide erhalten (${srv.settings.defaultMinutes} min, ${srv.settings.sessionsPerWeek}×)`);
});
scenario('N3g', 'Verlaufsdaten beim Verbinden', () => {
  const a = newDir('n3g-a');
  const b = newDir('n3g-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'start', title: 'Verworfen' }, { op: 'deleteSession', title: 'Verworfen' }, { op: 'appStart' }, { op: 'sync' }]);
  const before = serverData(sv)!;
  run(b, sv, [{ op: 'install' }, { op: 'appStart' }, { op: 'sync' }]);
  const srv = serverData(sv)!;
  const n = (x: AppData) => `Papierkorb ${(x.trash ?? []).length}, Wochenziele ${Object.keys(x.weekTargets ?? {}).length}, Planprotokoll ${Object.keys(x.planLog ?? {}).length}`;
  ok('N3g', (srv.trash ?? []).length >= (before.trash ?? []).length && Object.keys(srv.weekTargets ?? {}).length >= Object.keys(before.weekTargets ?? {}).length, `Papierkorb und Verlaufsdaten des Kontos bleiben (vorher ${n(before)} → nachher ${n(srv)})`);
});

// ───── P1-3: Löschmarken – Gelöschtes bleibt gelöscht, auch gegenüber Geräten, die über ein Jahr offline waren ─────
const LATER = { DEV_CLOCK_MS: String(370 * 86_400_000) };
scenario('P3a', 'Gelöschtes Training nach > 1 Jahr offline', () => {
  const a = newDir('p3a-a');
  const b = newDir('p3a-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'deleteSession', title: 'Test' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'settings', defaultMinutes: 50 }, { op: 'sync' }], LATER);
  run(b, sv, [{ op: 'sync' }], LATER);
  run(a, sv, [{ op: 'sync' }], LATER);
  ok('P3a', !serverData(sv)!.sessions.some((x) => x.title === 'Test') && !dump(a, sv, LATER).sessions.some((x) => x.title === 'Test'), 'gelöschtes Training kommt nach 370 Tagen vom veralteten Gerät nicht zurück');
});
scenario('P3b', 'Gelöschter Satz nach > 1 Jahr offline', () => {
  const a = newDir('p3b-a');
  const b = newDir('p3b-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'done', ex: 0, set: 1 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'removeSet', ex: 0, set: 0 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'settings', defaultMinutes: 50 }, { op: 'sync' }], LATER);
  run(b, sv, [{ op: 'sync' }], LATER);
  const n = active(serverData(sv)!)?.exercises[0].sets.filter((x) => x.done).length;
  ok('P3b', n === 1, `gelöschter erledigter Satz bleibt nach 370 Tagen gelöscht (${n} von ursprünglich 2 erledigt)`);
});
scenario('P3c', 'Rückgängig nach synchronisiertem Löschen', () => {
  const a = newDir('p3c');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'delUndo', title: 'Test' }, { op: 'sync' }, { op: 'undo' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  ok('P3c', dump(a, sv).sessions.some((x) => x.title === 'Test') && serverData(sv)!.sessions.some((x) => x.title === 'Test'), 'gelöscht, abgeglichen, „Rückgängig“ → bleibt wiederhergestellt (Gerät und Server)');
});
scenario('P3d', 'Zurückgesetzte Tagesangaben', () => {
  const a = newDir('p3d-a');
  const b = newDir('p3d-b');
  const sv = join(a, 'server.json');
  run(a, sv, [{ op: 'seed' }, { op: 'complete', date: '2026-12-10', v: true }, { op: 'sleep', date: '2026-12-10', h: 7 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'wait', ms: 20 }, { op: 'complete', date: '2026-12-10', v: false }, { op: 'sleep', date: '2026-12-10' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const n = serverData(sv)!.nutrition['2026-12-10'];
  ok('P3d', !n?.complete && n?.sleep == null, `„Tag vollständig“ und Schlaf zurückgesetzt → bleiben zurückgesetzt (vollständig ${!!n?.complete}, Schlaf ${n?.sleep ?? '–'})`);
});
// ───── P1-4: keine automatische Löschung nach Ähnlichkeit – Kennung entscheidet, im Zweifel ein Datensatz mehr ─────
scenario('P4a', 'Zwei inhaltsgleiche echte Trainings am selben Tag', () => {
  const a = newDir('p4a');
  const sv = join(a, 'server.json');
  run(a, sv, [{ op: 'seed' }, { op: 'backfill', date: '2026-12-01' }, { op: 'backfill', date: '2026-12-01' }, { op: 'sync' }, { op: 'sync' }]);
  const n = serverData(sv)!.sessions.filter((x) => x.date === '2026-12-01').length;
  ok('P4a', n === 2 && dump(a, sv).sessions.filter((x) => x.date === '2026-12-01').length === 2, `beide nachgetragenen, inhaltsgleichen Trainings bleiben (Server ${n})`);
});
scenario('P4b', 'Zweites laufendes Training ohne Haken', () => {
  const a = newDir('p4b-a');
  const b = newDir('p4b-b');
  const sv = join(a, 'server.json');
  run(a, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'start', title: 'Auf A' }, { op: 'weight', ex: 0, set: 0, w: 61 }, { op: 'note', ex: 0, text: 'A-Notiz' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'start', title: 'Auf B' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  const srv = serverData(sv)!;
  const t = (srv.trash ?? []).find((x) => x.session.title === 'Auf A')?.session ?? srv.sessions.find((x) => x.title === 'Auf A');
  ok('P4b', !!t && t.exercises[0].sets[0].weight === 61 && t.exercises[0].note === 'A-Notiz' && srv.sessions.filter((x) => x.status === 'active').length === 1, `nicht fortgeführtes Training bleibt wiederherstellbar mit Eingaben (${t ? (srv.sessions.includes(t) ? 'in Trainings' : 'im Papierkorb') : 'WEG'}), genau ein laufendes Training`);
  ok('P4b', content(dump(a, sv)) === content(srv) && content(dump(b, sv)) === content(srv), 'beide Geräte und Server danach gleich');
});

// ───── Feldgenauer Abgleich (12.5) über die echte App-Logik und den Abgleich ─────
scenario('F1', 'Übungsnotiz (A) und geplantes Gewicht (B)', () => {
  const a = newDir('f1a');
  const b = newDir('f1b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'note', ex: 0, text: 'Notiz A' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'weight', ex: 0, set: 2, w: 55 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  const e = active(serverData(sv)!)?.exercises[0];
  ok('F1', e?.note === 'Notiz A' && e.sets[2].weight === 55, `beide Änderungen erhalten (Notiz „${e?.note}“, Satz 3 ${e?.sets[2].weight} kg)`);
  ok('F1', content(dump(a, sv)) === content(serverData(sv)) && content(dump(b, sv)) === content(serverData(sv)), 'beide Geräte und Server gleich');
});
scenario('F2', 'Korrektur (A) und Satznotiz (B) am selben erledigten Satz', () => {
  const a = newDir('f2a');
  const b = newDir('f2b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'reps', ex: 0, set: 0, r: 7 }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'note', ex: 0, set: 0, text: 'Griff eng' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const x = active(serverData(sv)!)?.exercises[0].sets[0];
  ok('F2', x?.reps === 7 && x.note === 'Griff eng' && x.done, `Korrektur und Notiz erhalten (${x?.reps} Wdh., „${x?.note}“)`);
});
scenario('F3', 'Übung auf A getauscht, auf B (offline) Satz der alten Übung abgehakt', () => {
  const a = newDir('f3a');
  const b = newDir('f3b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'swap', ex: 0, id: 'lat-pulldown' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const s = active(serverData(sv)!)!;
  const chest = s.exercises.filter((e) => e.exerciseId === 'chest-press');
  const lat = s.exercises.filter((e) => e.exerciseId === 'lat-pulldown');
  ok('F3', chest.length === 1 && chest[0].sets.filter((x) => x.done).length === 1 && lat.length === 1 && lat[0].sets.every((x) => !x.done), `erledigter Satz bleibt bei Brustpresse, getauschte Übung bleibt (Brustpresse ${chest.length}, erledigt ${chest[0]?.sets.filter((x) => x.done).length ?? 0}; Latzug ${lat.length})`);
  const ids = s.exercises.flatMap((e) => e.sets.map((x) => x.id));
  ok('F3', new Set(ids).size === ids.length && content(dump(a, sv)) === content(dump(b, sv)), 'eindeutige Satzkennungen, beide Geräte gleich');
});
scenario('F4', 'Offenen Satz entfernen, abgleichen, „Rückgängig“', () => {
  const a = newDir('f4a');
  const b = newDir('f4b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'rmSet', ex: 0, set: 2 }, { op: 'sync' }, { op: 'undo' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  ok('F4', active(serverData(sv)!)?.exercises[0].sets.length === 3 && active(dump(b, sv))?.exercises[0].sets.length === 3, `Satz nach Rückgängig überall wieder da (Server ${active(serverData(sv)!)?.exercises[0].sets.length}, Gerät B ${active(dump(b, sv))?.exercises[0].sets.length} Sätze)`);
  // B hatte die Entfernung schon übernommen, bevor A „Rückgängig“ wählte
  const c = newDir('f4c');
  const d = newDir('f4d');
  const sv2 = join(c, 'server.json');
  run(c, sv2, [...BASE, { op: 'sync' }]);
  run(d, sv2, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(c, sv2, [{ op: 'removeSet', ex: 0, set: 2 }, { op: 'sync' }]);
  run(d, sv2, [{ op: 'sync' }]);
  ok('F4', active(dump(d, sv2))?.exercises[0].sets.length === 2, 'entfernter offener Satz auch auf dem anderen Gerät entfernt');
  run(d, sv2, [{ op: 'addSet', ex: 0 }, { op: 'sync' }]);
  run(c, sv2, [{ op: 'sync' }]);
  ok('F4', active(serverData(sv2)!)?.exercises[0].sets.length === 3 && content(dump(c, sv2)) === content(dump(d, sv2)), 'danach neu hinzugefügter Satz bleibt, beide Geräte gleich');
});
scenario('F5', 'Offenen Satz auf A entfernt, auf B (offline) schon abgehakt', () => {
  const a = newDir('f5a');
  const b = newDir('f5b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(b, sv, [{ op: 'done', ex: 0, set: 2 }]);
  run(a, sv, [{ op: 'wait', ms: 20 }, { op: 'removeSet', ex: 0, set: 2 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  const e = active(serverData(sv)!)?.exercises[0];
  ok('F5', e?.sets.filter((x) => x.done).length === 1, `erledigte Leistung bleibt, obwohl das andere Gerät den (dort offenen) Satz später entfernte (${e?.sets.length} Sätze, erledigt ${e?.sets.filter((x) => x.done).length})`);
});

scenario('F6', 'Abweichende Geräteuhr: spätere Korrektur bzw. spätere Rücknahme gilt', () => {
  const fast = { DEV_CLOCK_MS: String(2 * 3600_000) };
  const a = newDir('f6a');
  const b = newDir('f6b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'sync' }, { op: 'reps', ex: 0, set: 0, r: 6 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }], fast);
  ok('F6', active(serverData(sv)!)?.exercises[0].sets[0].reps === 6, `Uhr von A 2 h vor: B korrigiert danach → Korrektur gilt (${active(serverData(sv)!)?.exercises[0].sets[0].reps} Wdh.)`);
  // A (Uhr vor) nimmt das Abhaken zurück, B hakt danach erneut ab → erledigt
  run(a, sv, [{ op: 'sync' }, { op: 'undone', ex: 0, set: 1 }, { op: 'sync' }], fast);
  run(a, sv, [{ op: 'done', ex: 0, set: 1 }, { op: 'sync' }, { op: 'undone', ex: 0, set: 1 }, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'sync' }, { op: 'done', ex: 0, set: 1 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }], fast);
  ok('F6', active(serverData(sv)!)?.exercises[0].sets[1].done === true, 'Rücknahme auf Gerät mit vorgehender Uhr, danach Abhaken auf dem anderen → erledigt');
});

// ───── P1-2: Speicher- und Abgleichsstatus ─────
const statusOf = (o: Out) => o.find((x) => x.status)?.status ?? {};
scenario('P2', 'Speicher- und Abgleichsstatus', () => {
  const a = newDir('p2');
  const sv = join(a, 'server.json');
  run(a, sv, BASE);
  const idb = statusOf(run(a, sv, [{ op: 'note', ex: 0, text: 'x' }, { op: 'status' }], { IDB_FAIL: '1' }));
  ok('P2', idb.degraded?.missing === 'idb' && !idb.error, `Hauptspeicher nicht verfügbar → eingeschränkt (fehlend: ${idb.degraded?.missing ?? '–'})`);
  const ls = statusOf(run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'status' }], { LS_QUOTA: '1000' }));
  ok('P2', ls.degraded?.missing === 'ls' && !ls.error, `LocalStorage voll → „lokal gespeichert, eingeschränkt“ (fehlend: ${ls.degraded?.missing ?? '–'}), kein Fehler`);
  const fine = statusOf(run(a, sv, [{ op: 'note', ex: 0, text: 'y' }, { op: 'status' }]));
  ok('P2', !fine.degraded && !fine.error, 'beide Kopien wieder schreibbar → Hinweis verschwindet');
  const off = run(a, sv, [{ op: 'sync' }, { op: 'status' }], { OFFLINE: '1' });
  ok('P2', statusOf(off).sync?.state === 'offline' && !/angemeldet/i.test(off[0]?.message ?? ''), `ohne Netz → „offline, lokal gespeichert“ (${statusOf(off).sync?.state}: „${off[0]?.message}“)`);
  const synced = run(a, sv, [{ op: 'sync' }, { op: 'status' }, { op: 'pending' }]);
  ok('P2', statusOf(synced).sync?.state === 'ok' && synced.find((x) => 'pending' in x)?.pending === false, 'abgeglichen → „synchronisiert“, nichts ausstehend');
  const after = run(a, sv, [{ op: 'note', ex: 0, text: 'z' }, { op: 'pending' }]);
  ok('P2', after.find((x) => 'pending' in x)?.pending === true, 'neue lokale Änderung → „ausstehend“ (lokal gespeichert ≠ synchronisiert)');
  const srvErr = run(a, sv, [{ op: 'sync' }, { op: 'status' }], { FAULT: 'update500' });
  ok('P2', statusOf(srvErr).sync?.state === 'error', `Serverfehler → „Abgleich fehlgeschlagen“ (${statusOf(srvErr).sync?.state})`);
  const exp = run(a, sv, [{ op: 'sync' }, { op: 'status' }], { FAULT: 'authExpired' });
  ok('P2', statusOf(exp).sync?.state === 'auth', `abgelaufene Anmeldung → „Anmeldung abgelaufen“ (${statusOf(exp).sync?.state}: „${exp[0]?.message?.slice(0, 40)}“)`);
  const b = newDir('p2b');
  const never = run(b, join(b, 'sv.json'), [{ op: 'seed' }, { op: 'wipeLocal' }, { op: 'sync' }, { op: 'status' }]);
  ok('P2', statusOf(never).sync?.state === 'off', `nie bzw. abgemeldet → kein Fehlerzustand, Abgleich aus (${statusOf(never).sync?.state})`);
});

// ───── P1-5: Alle Daten löschen – nur dieses Gerät (A) bzw. alle Geräte (B) ─────
scenario('P5a', 'Nur auf diesem Gerät löschen', () => {
  const a = newDir('p5a');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  const o = run(a, sv, [{ op: 'wipeLocal' }, { op: 'sync' }, { op: 'stash' }]);
  const d = dump(a, sv);
  const srv = serverData(sv)!;
  const lsRaw = JSON.parse(readFileSync(join(a, 'ls.json'), 'utf8')) as Record<string, string>;
  const idbRaw = JSON.parse(readFileSync(join(a, 'idb.json'), 'utf8')) as Record<string, string>;
  // kein lokaler Speicher (Hauptstand, Ersatzkopie, Wiederherstellungspunkte, zurückgelegter Stand) enthält noch alte Inhalte
  const leftovers = [...Object.entries(idbRaw), ...Object.entries(lsRaw)].filter(([, v]) => String(v).includes('"Test"') || String(v).includes('"defaultMinutes":75')).map(([k]) => k);
  ok('P5a', d.sessions.length === 0 && d.settings.defaultMinutes === 60 && !leftovers.length, `lokal vollständig entfernt (Trainings, Einstellungen, Wiederherstellungspunkte, beide Kopien)${leftovers.length ? ` – Reste in ${leftovers.join(', ')}` : ''}`);
  ok('P5a', srv.sessions.length === 1 && srv.settings.defaultMinutes === 75, 'Cloud-Daten unverändert');
  ok('P5a', o.find((x) => x.sync)?.sync === 'error' && d.sessions.length === 0, 'keine automatische Wiederherstellung direkt nach dem Löschen (abgemeldet)');
  run(a, sv, [{ op: 'login' }, { op: 'sync' }]);
  const back = dump(a, sv);
  ok('P5a', back.sessions.length === 1 && back.settings.defaultMinutes === 75, 'nach bewusster Anmeldung: Cloud-Daten wieder geladen');
});
scenario('P5b', 'Auf allen Geräten löschen', () => {
  const a = newDir('p5b-a');
  const b = newDir('p5b-b');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(b, sv, [{ op: 'body', date: '2026-12-12', weight: 80 }], { OFFLINE: '1' }); // B danach offline mit altem Stand + neuer Eingabe
  const w = run(a, sv, [{ op: 'wipeAll' }]);
  const srv = serverData(sv)! as AppData & { generation?: number };
  const da = dump(a, sv);
  ok('P5b', (w[0]?.wipe as { verified?: boolean })?.verified === true && srv.sessions.length === 0 && srv.settings.defaultMinutes === 60 && (srv.generation ?? 0) >= 1, `Server geleert und geprüft (Generation ${srv.generation}), Konto bleibt (Zeile vorhanden)`);
  ok('P5b', da.sessions.length === 0 && da.settings.defaultMinutes === 60, 'lokal auf dem löschenden Gerät geleert');
  const ob = run(b, sv, [{ op: 'sync' }, { op: 'status' }, { op: 'stash' }]);
  const srv2 = serverData(sv)!;
  const db = dump(b, sv);
  const stash = ob.find((x) => 'stash' in x)?.stash ?? '';
  ok('P5b', srv2.sessions.length === 0 && srv2.body.length === 0 && db.sessions.length === 0, 'veraltetes Gerät B lädt seinen alten Stand nicht wieder hoch; wird selbst geleert');
  ok('P5b', !!stash && stash.includes('"Test"') && stash.includes('"weight":80') && statusOf(ob).wipedElsewhere?.sessions === 1, 'Stand von B (inkl. Offline-Eingabe) liegt zurückgelegt und exportierbar, mit Hinweis');
  run(a, sv, [{ op: 'sync' }]);
  ok('P5b', serverData(sv)!.sessions.length === 0, 'danach bleibt alles gelöscht');
});
scenario('P5c', 'Auf allen Geräten löschen ohne Verbindung / bei Serverfehler', () => {
  const a = newDir('p5c');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  const off = run(a, sv, [{ op: 'wipeAll' }], { OFFLINE: '1' });
  ok('P5c', off[0]?.wipe === 'error' && dump(a, sv).sessions.length === 1 && serverData(sv)!.sessions.length === 1, `offline → keine vorgetäuschte Löschung, nichts gelöscht („${off[0]?.message?.slice(0, 50)}“)`);
  const err = run(a, sv, [{ op: 'wipeAll' }], { FAULT: 'update500' });
  ok('P5c', err[0]?.wipe === 'error' && dump(a, sv).sessions.length === 1 && serverData(sv)!.sessions.length === 1, `Serverfehler → lokal nichts gelöscht („${err[0]?.message?.slice(0, 50)}“)`);
  const lost = run(a, sv, [{ op: 'wipeAll' }], { FAULT: 'updateLost' });
  ok('P5c', lost[0]?.wipe === 'error' && dump(a, sv).sessions.length === 1, `Antwort verloren → nicht als Erfolg gemeldet, lokal nichts gelöscht`);
  run(a, sv, [{ op: 'sync' }]);
  ok('P5c', dump(a, sv).sessions.length === 0, '… der Server hatte doch gelöscht: beim nächsten Abgleich wird auch lokal geleert (neuere Generation)');
});


// ───── Stufe 3: Einzeldatensätze + Journal ─────
const statusFull = (o: Out) => (o.find((x) => x.status)?.status ?? {}) as Status & { loadFailed?: boolean };
const lsOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'ls.json'), 'utf8')) as Record<string, string>;
const idbOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'idb.json'), 'utf8')) as Record<string, unknown>;
const OLD_APP = process.env.OLD_APP_ROOT;

// J1 Bestand größer als LocalStorage (wie nach etwa 3–5 Jahren: 4,5–7,4 Mio. Zeichen bei rund 5 Mio. Grenze; hier maßstäblich
// 3 Jahre Beispielhistorie bei 1 Mio. Grenze), App direkt nach dem Abhaken beendet
scenario('J1', 'Großer Bestand: Absturz direkt nach dem Abhaken', () => {
  const env = { LS_TOTAL: '1000000', LS_QUOTA: '1000000' };
  const prep = (d: string, extra: Record<string, string> = {}) => {
    const sv = join(d, 'server.json');
    run(d, sv, [{ op: 'seed' }, { op: 'history', weeks: 156 }, { op: 'start' }, { op: 'flush' }], { ...env, ...extra });
    run(d, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'crash' }], { ...env, IDB_WRITE_MS: '400', ...extra });
    // gelesen wird immer mit der aktuellen Version (liest auch das alte Format) – entscheidend ist, was gespeichert ist
    return dump(d, sv, env);
  };
  const a = newDir('j1');
  const d = prep(a);
  const size = JSON.stringify(d).length;
  ok('J1', !!active(d)?.exercises[0].sets[0].done, `abgehakter Satz nach Neustart vorhanden (Bestand ${(size / 1e6).toFixed(1)} Mio. Zeichen > LocalStorage-Grenze 1 Mio.)`);
  if (OLD_APP) {
    const b = newDir('j1-alt');
    const db = prep(b, { OLD_APP });
    ok('J1', !active(db)?.exercises[0].sets[0].done, `Gegenprobe ältere Version: dort geht der Haken verloren (Ersatzkopie passt nicht mehr) → ${active(db)?.exercises[0].sets[0].done ? 'erhalten' : 'verloren'}`);
  }
});

// J2 Journal beschädigt (abgeschnitten): wird verworfen, Stand aus IndexedDB lädt ohne Fehler
scenario('J2', 'Journal beschädigt', () => {
  const a = newDir('j2');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'flush' }]);
  run(a, sv, [{ op: 'weight', ex: 0, set: 0, w: 55 }, { op: 'crash' }], { IDB_WRITE_MS: '400' });
  const ls = lsOf(a);
  const j = ls['stimulus-journal'] ?? '';
  ls['stimulus-journal'] = j.slice(0, Math.floor(j.length / 2));
  writeFileSync(join(a, 'ls.json'), JSON.stringify(ls));
  const o = run(a, sv, [{ op: 'dump' }, { op: 'status' }]);
  const d = o[0].dump!;
  ok('J2', !!j && active(d)?.exercises[0].sets[0].weight === 50 && !statusFull(o).loadFailed && !statusFull(o).error, `abgeschnittenes Journal ignoriert, letzter bestätigter Stand geladen (${active(d)?.exercises[0].sets[0].weight} kg), kein Fehler`);
});

// J3 Journal älter als IndexedDB: wird nicht angewendet (brächte sonst einen alten Wert zurück)
scenario('J3', 'Journal älter als IndexedDB', () => {
  const a = newDir('j3');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'crash' }], { IDB_WRITE_MS: '400' });
  const old = lsOf(a)['stimulus-journal'];
  run(a, sv, [{ op: 'weight', ex: 0, set: 0, w: 60 }, { op: 'flush' }]);
  const ls = lsOf(a);
  ls['stimulus-journal'] = old;
  writeFileSync(join(a, 'ls.json'), JSON.stringify(ls));
  const d = dump(a, sv);
  ok('J3', !!old && active(d)?.exercises[0].sets[0].weight === 60, `älteres Journal (50 kg) ignoriert, neuerer Stand bleibt (${active(d)?.exercises[0].sets[0].weight} kg)`);
});

// J4 Umstellung vom alten Format: Inhalt identisch, altes Format danach entfernt; Absturz während der Umstellung
scenario('J4', 'Umstellung vom alten Format', () => {
  const src = newDir('j4-src');
  const sv = join(src, 'server.json');
  run(src, sv, [...BASE, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'note', ex: 0, text: 'Sitz 4' }, { op: 'flush' }]);
  const st = storedState(src)!;
  const legacyText = JSON.stringify({ state: st, version: 5, rev: 7 });
  const a = newDir('j4');
  writeFileSync(join(a, 'idb.json'), JSON.stringify({ 'stimulus-data': legacyText, 'stimulus-data-rev': 7 }));
  writeFileSync(join(a, 'ls.json'), JSON.stringify({ 'stimulus-data': legacyText, 'stimulus-rev': '7' }));
  const d1 = dump(a, sv);
  const idb = idbOf(a);
  const j4 = [content(d1) === content(st), !('stimulus-data' in idb), !('stimulus-data' in lsOf(a)), Object.keys(idb).some((k) => k.startsWith('sr:'))];
  ok('J4', j4.every(Boolean), `altes Format übernommen, als Einzeldatensätze gespeichert, alte Kopien entfernt (${j4.map((x) => (x ? 'ja' : 'nein')).join('/')})`);
  if (!j4[0]) console.log(content(d1).slice(0, 400), '\n', content(st).slice(0, 400));
  const b = newDir('j4b');
  writeFileSync(join(b, 'idb.json'), JSON.stringify({ 'stimulus-data': legacyText, 'stimulus-data-rev': 7 }));
  writeFileSync(join(b, 'ls.json'), JSON.stringify({ 'stimulus-data': legacyText, 'stimulus-rev': '7' }));
  run(b, sv, [{ op: 'note', ex: 0, text: 'neu' }, { op: 'crash' }], { IDB_WRITE_MS: '400' });
  const d2 = dump(b, sv);
  ok('J4', active(d2)?.exercises[0].note === 'neu' && d2.sessions.length === st.sessions.length, `Absturz während der Umstellung: Änderung und alle Trainings erhalten („${active(d2)?.exercises[0].note}“)`);
});

// J5 Ältere App-Version nach der Umstellung (z. B. alte, zwischengespeicherte Fassung): sieht das neue Format nicht;
// was sie schreibt, wird beim nächsten Start der neuen Version zusammengeführt – vorhandene Trainings bleiben
scenario('J5', 'Ältere App-Version nach der Umstellung', () => {
  if (!OLD_APP) return console.log('  (OLD_APP_ROOT nicht gesetzt – J5 übersprungen)');
  const a = newDir('j5');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'flush' }]);
  const before = dump(a, sv);
  run(a, sv, [{ op: 'seed' }, { op: 'body', date: '2026-12-14', weight: 81.5 }, { op: 'flush' }], { OLD_APP });
  const after = dump(a, sv);
  const kept = before.sessions.every((s) => after.sessions.some((x) => x.id === s.id && content({ sessions: [x] } as AppData) === content({ sessions: [s] } as AppData)));
  ok('J5', kept && after.body.some((b) => b.weight === 81.5), `alle ${before.sessions.length} Trainings unverändert, Eintrag der älteren Version übernommen (Körpergewicht 81,5 kg: ${after.body.some((b) => b.weight === 81.5)})`);
});

// J6 IndexedDB beim Start nicht lesbar und keine sicher aktuelle Kopie: nicht mit altem Stand weiterarbeiten
scenario('J6', 'IndexedDB nicht lesbar, Kopie veraltet', () => {
  const a = newDir('j6');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'flush' }]);
  const ls = lsOf(a);
  ls['stimulus-rev'] = String(Number(ls['stimulus-rev'] ?? 0) + 5); // ein anderer Tab hat inzwischen neuer geschrieben
  writeFileSync(join(a, 'ls.json'), JSON.stringify(ls));
  const idbBefore = readFileSync(join(a, 'idb.json'), 'utf8');
  const o = run(a, sv, [{ op: 'status' }], { IDB_FAIL: '1' });
  ok('J6', !!statusFull(o).loadFailed && readFileSync(join(a, 'idb.json'), 'utf8') === idbBefore, `Laden gesperrt statt veralteten Stand zu verwenden (Hinweis: ${statusFull(o).loadFailed ? 'ja' : 'nein'}), nichts überschrieben`);
  const d = dump(a, sv);
  ok('J6', active(d)?.exercises[0].sets[0].weight === 50, 'nächster Start mit lesbarer IndexedDB: Stand vollständig');
});

// J7 Wert während eines laufenden IndexedDB-Schreibvorgangs zurückgeändert, Absturz vor dem nächsten
scenario('J7', 'Zurückgeändert während laufendem Schreiben', () => {
  const a = newDir('j7');
  const sv = join(a, 'server.json');
  run(a, sv, [...BASE, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'flush' }]);
  run(a, sv, [{ op: 'weight', ex: 0, set: 0, w: 65 }, { op: 'wait', ms: 50 }, { op: 'weight', ex: 0, set: 0, w: 50 }, { op: 'wait', ms: 250 }, { op: 'crash' }], { IDB_WRITE_MS: '200' });
  const inIdb = active(idbState(a)!)?.exercises[0].sets[0].weight;
  const d = dump(a, sv);
  ok('J7', inIdb === 65 && active(d)?.exercises[0].sets[0].weight === 50, `IndexedDB hatte den Zwischenwert (${inIdb} kg), nach Neustart gilt der letzte (${active(d)?.exercises[0].sets[0].weight} kg)`);
});

// J8 Ein Datensatz fehlt (beschädigte IndexedDB): lesbare Datensätze + letzter Wiederherstellungspunkt → nichts verloren,
// Speicher repariert. Ohne Wiederherstellungspunkt: nicht still gekürzt laden, Schreiben gesperrt, nichts überschrieben
scenario('J8', 'Datensatz fehlt', () => {
  const prep = (name: string) => {
    const a = newDir(name);
    const sv = join(a, 'server.json');
    run(a, sv, [{ op: 'seed' }, { op: 'history', weeks: 6 }, { op: 'flush' }]);
    // nächster Tag/Start: erster Speichervorgang legt den Wiederherstellungspunkt mit der Historie an
    run(a, sv, [{ op: 'start' }, { op: 'flush' }]);
    const full = storedState(a)!;
    const idb = idbOf(a);
    const victim = Object.keys(idb).find((k) => k.startsWith('sr:e:sessions:'))!;
    delete idb[victim];
    return { a, sv, full, idb, victim };
  };
  const p1 = prep('j8');
  writeFileSync(join(p1.a, 'idb.json'), JSON.stringify(p1.idb));
  const o = run(p1.a, p1.sv, [{ op: 'status' }, { op: 'dump' }]);
  const d = o[1].dump!;
  const again = run(p1.a, p1.sv, [{ op: 'dump' }])[0].dump!;
  const dm = (statusFull(o) as { damaged?: { entries: number; fromSnapshot: boolean } }).damaged;
  ok('J8', !statusFull(o).loadFailed && d.sessions.length === p1.full.sessions.length && content(again) === content(d) && p1.victim in idbOf(p1.a) && !!dm?.fromSnapshot, `fehlender Datensatz aus dem Wiederherstellungspunkt ergänzt (${d.sessions.length}/${p1.full.sessions.length} Trainings), Speicher repariert, Hinweis angezeigt (${dm?.entries} beschädigt) [${[content(again) === content(d), p1.victim in idbOf(p1.a), !!dm?.fromSnapshot].join('/')}]`);
  const p2 = prep('j8b');
  for (const k of Object.keys(p2.idb)) if (k.startsWith('stimulus-snap-')) delete p2.idb[k];
  writeFileSync(join(p2.a, 'idb.json'), JSON.stringify(p2.idb));
  const ls = lsOf(p2.a);
  delete ls['stimulus-copy'];
  writeFileSync(join(p2.a, 'ls.json'), JSON.stringify(ls));
  const o2 = run(p2.a, p2.sv, [{ op: 'status' }, { op: 'dump' }]);
  const d2 = o2[1].dump!;
  const dm2 = (statusFull(o2) as { damaged?: { entries: number; fromSnapshot: boolean } }).damaged;
  ok('J8', !statusFull(o2).loadFailed && d2.sessions.length === p2.full.sessions.length - 1 && dm2?.fromSnapshot === false, `ohne Wiederherstellungspunkt: übrige Daten geladen (${d2.sessions.length}/${p2.full.sessions.length} Trainings), nicht als „leer“ behandelt, Hinweis angezeigt`);
});

ok('Dup', dupes === 0, `in keinem ausgelesenen Stand doppelte Trainings, Übungen oder Sätze (${dupes} Funde)`);
rmSync(tmp, { recursive: true, force: true });
const byId = new Map<string, boolean>();
for (const r of results) byId.set(r.id, (byId.get(r.id) ?? true) && r.ok);
console.log(`\nSzenarien: ${[...byId.values()].filter(Boolean).length}/${byId.size} bestanden · Einzelprüfungen ${results.length - fails}/${results.length}`);

console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden');
if (fails) process.exitCode = 1;
