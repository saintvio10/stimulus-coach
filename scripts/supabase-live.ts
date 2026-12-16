// Integrationstest Speicher/Abgleich über die ECHTE Supabase-Infrastruktur eines separaten Testprojekts.
// Jedes Gerät ist ein eigener Prozess mit der echten App-Logik (store.ts, sync.ts, merge.ts) und dem echten Supabase-Client.
//
//   Echt:  REAL_SUPABASE=1 SUPABASE_URL=https://<testprojekt>.supabase.co [SUPABASE_ANON_KEY=…] OLD_ROOT=<Stand 6a97a37> npx tsx scripts/supabase-live.ts
//   Probe: npx tsx scripts/supabase-live.ts   (gleiche Abläufe gegen die Server-Nachbildung – prüft die Testabläufe selbst)
//
// NIE gegen das produktive Projekt ausführen. Legt pro Lauf zwei neue Testkonten an (E-Mail-Bestätigung im Testprojekt aus).
// Nicht Teil der Pipeline (braucht Netz und Testprojekt).
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { spawn, spawnSync } from 'node:child_process';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { tmpdir } from 'node:os';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { join } from 'node:path';
import type { AppData } from '../src/lib/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const process = (globalThis as any).process as { env: Record<string, string | undefined>; execPath: string; exitCode?: number };
const REAL = process.env.REAL_SUPABASE === '1';
if (REAL && !process.env.SUPABASE_URL) throw new Error('SUPABASE_URL fehlt');
if (REAL && /\.supabase\.co/.test(process.env.SUPABASE_URL!) && process.env.CONFIRM_TEST_PROJECT !== '1') throw new Error('Sicherheitsabfrage: nur gegen das TESTprojekt – CONFIRM_TEST_PROJECT=1 setzen');
const H = new URL('./storage-harness/', import.meta.url).pathname;
const repo = join(H, '../..');
const tmp = mkdtempSync(join(tmpdir(), 'stimulus-live-'));
const SV = join(tmp, 'server.json'); // nur Nachbildung
let fails = 0;
const ok = (id: string, c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} [${id}] ${m}`);
};
type Out = Record<string, unknown>[];
const stamp = Date.now().toString(36);
const ACC = [1, 2].map((i) => ({ email: `stimulus-test-${stamp}-${i}@example.com`, password: `Test-${stamp}-${i}!x`, fake: `user-${stamp}-${i}` }));
let n = 0;
const dev = (name: string) => {
  const d = join(tmp, `${++n}-${name}`);
  spawnSync('mkdir', ['-p', d]);
  return d;
};
const args = (p: unknown[]) => ['--import', 'tsx', '--import', join(H, 'register.mjs'), '--import', join(H, 'ls-shim.mjs'), '--import', join(H, 'clock.mjs'), join(H, 'device.ts'), JSON.stringify(p)];
const envOf = (d: string, acc: number, extra: Record<string, string> = {}) => ({ ...process.env, DEV_DIR: d, SERVER: SV, FAKE_USER: ACC[acc].fake, ...extra });
function run(d: string, acc: number, program: unknown[], extra: Record<string, string> = {}): Out {
  const r = spawnSync(process.execPath, args(program), { cwd: repo, encoding: 'utf8', env: envOf(d, acc, extra) });
  if (r.status !== 0) throw new Error(`Gerät ${d}: ${r.stderr.slice(-1200)}`);
  return JSON.parse(r.stdout.trim().split('\n').pop() ?? '[]');
}
function runAsync(d: string, acc: number, program: unknown[]): Promise<Out> {
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, args(program), { cwd: repo, env: envOf(d, acc) });
    let o = '';
    let e = '';
    p.stdout.on('data', (c: unknown) => (o += c));
    p.stderr.on('data', (c: unknown) => (e += c));
    p.on('exit', (code: number) => (code ? rej(new Error(e.slice(-800))) : res(JSON.parse(o.trim().split('\n').pop() ?? '[]'))));
  });
}
const get = (o: Out, k: string) => o.find((x) => k in x)?.[k];
const dump = (d: string, acc: number, extra: Record<string, string> = {}) => get(run(d, acc, [{ op: 'dump' }], extra), 'dump') as AppData;
const status = (d: string, acc: number) => get(run(d, acc, [{ op: 'status' }]), 'status') as { sync: { state: string; error: string | null }; wipedElsewhere?: unknown };
/** Serverstand des Kontos: über ein frisch angemeldetes Hilfsgerät lesen (echt) bzw. Datei (Nachbildung) */
function server(acc: number): { data: AppData; updated_at: number } | null {
  if (!REAL) return existsSync(SV) ? JSON.parse(readFileSync(SV, 'utf8')).rows[ACC[acc].fake] ?? null : null;
  const r = run(dev('leser'), acc, [{ op: 'seed' }, { op: 'login', ...ACC[acc] }, { op: 'readRow' }]);
  return ((get(r, 'rows') as { data: AppData; updated_at: number }[]) ?? [])[0] ?? null;
}
const login = (acc: number) => ({ op: 'login', email: ACC[acc].email, password: ACC[acc].password });
const scenario = async (id: string, t: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
  } catch (e) {
    ok(id, false, `${t}: Abbruch – ${(e as Error).message.slice(0, 400)}`);
  }
};

console.log(REAL ? `Echtes Testprojekt: ${new URL(process.env.SUPABASE_URL!).host}` : 'Probe gegen die Server-Nachbildung');

// L1 Registrierung und Anmeldung
const A = dev('A');
const B = dev('B');
const C = dev('C');
await scenario('L1', 'Registrierung und Anmeldung', () => {
  for (const i of [0, 1]) {
    const r = run(dev(`reg${i}`), i, [{ op: 'seed' }, { op: 'signup', email: ACC[i].email, password: ACC[i].password }]);
    ok('L1', get(r, 'signup') === 'ok', `Testkonto ${i + 1} angelegt (${get(r, 'signup')}${get(r, 'message') ? `: ${get(r, 'message')}` : ''})`);
  }
  const a = run(A, 0, [{ op: 'seed' }, login(0), { op: 'whoami' }]);
  const c = run(C, 1, [{ op: 'seed' }, login(1), { op: 'whoami' }]);
  ok('L1', get(a, 'login') === 'ok' && !!get(a, 'user') && get(c, 'user') !== get(a, 'user'), 'Anmeldung auf zwei Geräten mit zwei Konten, verschiedene Nutzer-IDs');
});
const uid = (d: string, acc: number) => get(run(d, acc, [{ op: 'whoami' }]), 'user') as string;

// L2 Erster Abgleich, zweites Gerät desselben Kontos
await scenario('L2', 'Erster Abgleich, zweites Gerät', () => {
  run(A, 0, [{ op: 'start' }, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(B, 0, [{ op: 'seed' }, login(0), { op: 'pull' }]);
  ok('L2', dump(B, 0).sessions.length === 1 && server(0)?.data.sessions.length === 1, 'Training von A auf dem Server und auf B');
});

// L3 RLS und Kontentrennung
await scenario('L3', 'Row Level Security', () => {
  const rows = get(run(C, 1, [{ op: 'readRow' }]), 'rows') as { user_id: string }[];
  ok('L3', rows.every((r) => r.user_id === uid(C, 1)), `Konto 2 sieht nur eigene Zeilen (${rows.length})`);
  const w = run(C, 1, [{ op: 'rawUpdate', user: uid(A, 0), data: { sessions: [] } }]);
  ok('L3', get(w, 'raw') === 'rows:0' || get(w, 'raw') === 'error', `Konto 2 kann den Stand von Konto 1 nicht überschreiben (${get(w, 'raw')})`);
  ok('L3', server(0)?.data.sessions.length === 1, 'Stand von Konto 1 unverändert');
});

// L4 veraltete Schreibvorgänge (optimistische Sperre)
await scenario('L4', 'Veralteter Schreibvorgang', () => {
  const before = server(0)!;
  const w = run(A, 0, [{ op: 'rawUpdate', user: uid(A, 0), data: { ...before.data, sessions: [] }, ifAt: before.updated_at - 1 }]);
  ok('L4', get(w, 'raw') === 'rows:0' && server(0)?.data.sessions.length === 1, `Schreiben mit veraltetem Stand abgewiesen (${get(w, 'raw')})`);
});

// L5 gleichzeitige Uploads mehrerer Geräte
await scenario('L5', 'Gleichzeitige Uploads', async () => {
  const devs = [0, 1, 2, 3].map((i) => dev(`P${i}`));
  for (const d of devs) run(d, 0, [{ op: 'seed' }, login(0), { op: 'pull' }]);
  // echt: gleichzeitig; Probe: nacheinander (die Datei-Nachbildung des Servers schreibt nicht atomar über Prozesse hinweg)
  const prog = (i: number) => [{ op: 'backfill', date: `2026-11-0${i + 1}` }, { op: 'sync' }];
  if (REAL) await Promise.all(devs.map((d, i) => runAsync(d, 0, prog(i))));
  else for (const [i, d] of devs.entries()) run(d, 0, prog(i));
  // wer beim ersten Mal nicht durchkam (4 Versuche), gleicht erneut ab – wie die App automatisch
  for (const d of devs) run(d, 0, [{ op: 'sync' }]);
  const s = server(0)!.data.sessions.filter((x) => x.date.startsWith('2026-11-0'));
  ok('L5', s.length === 4, `vier Geräte gleichzeitig: alle vier Trainings auf dem Server (${s.length})`);
});

// L6 offline bearbeiten, Wiederverbindung
await scenario('L6', 'Offline und Wiederverbindung', () => {
  run(B, 0, [{ op: 'pull' }]);
  const r = run(B, 0, [{ op: 'backfill', date: '2026-11-20' }, { op: 'sync' }, { op: 'status' }], { OFFLINE: '1' });
  const st = get(r, 'status') as { sync: { state: string } };
  ok('L6', st.sync.state === 'offline' && dump(B, 0).sessions.some((x) => x.date === '2026-11-20'), `ohne Netz: lokal gespeichert, Status „${st.sync.state}“`);
  run(B, 0, [{ op: 'sync' }]);
  ok('L6', server(0)!.data.sessions.some((x) => x.date === '2026-11-20'), 'nach Wiederverbindung auf dem Server');
});

// L7 abgelaufene Anmeldung, fehlgeschlagener Abgleich, erneute Anmeldung
await scenario('L7', 'Abgelaufene Anmeldung', () => {
  if (!REAL) return void ok('L7', true, '(nur echt prüfbar – Nachbildung: Szenario P2 im Speicher-Prüfstand)');
  const r = run(B, 0, [{ op: 'expireAuth' }, { op: 'backfill', date: '2026-11-21' }, { op: 'sync' }, { op: 'status' }]);
  const st = get(r, 'status') as { sync: { state: string; error: string } };
  ok('L7', st.sync.state === 'auth' && dump(B, 0).sessions.some((x) => x.date === '2026-11-21'), `Status „${st.sync.state}“ (${st.sync.error?.slice(0, 50)}), lokale Eingabe erhalten`);
  run(B, 0, [login(0), { op: 'sync' }]);
  ok('L7', server(0)!.data.sessions.some((x) => x.date === '2026-11-21'), 'nach erneuter Anmeldung abgeglichen');
});

// L8 Kontowechsel
await scenario('L8', 'Kontowechsel', () => {
  const r = run(B, 0, [login(1), { op: 'sync' }], REAL ? {} : { FAKE_USER: ACC[1].fake });
  ok('L8', /anderen Konto/.test(String(get(r, 'message') ?? '')), `Gerät mit Daten von Konto 1 bei Konto 2: automatischer Abgleich abgelehnt („${String(get(r, 'message') ?? get(r, 'sync')).slice(0, 50)}“)`);
  run(B, 0, [login(0)]);
});

// L9 feldgenaue Konfliktauflösung über den Server
await scenario('L9', 'Feldgenau', () => {
  run(A, 0, [{ op: 'pull' }, { op: 'start', title: 'Feld' }, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }]);
  run(B, 0, [{ op: 'pull' }]);
  run(A, 0, [{ op: 'reps', ex: 0, set: 0, r: 7 }, { op: 'note', ex: 0, text: 'Notiz A' }]);
  run(B, 0, [{ op: 'wait', ms: 30 }, { op: 'note', ex: 0, set: 0, text: 'Griff eng' }, { op: 'weight', ex: 0, set: 2, w: 55 }, { op: 'sync' }]);
  run(A, 0, [{ op: 'sync' }]);
  const e = server(0)!.data.sessions.find((x) => x.title === 'Feld')!.exercises[0];
  ok('L9', e.sets[0].reps === 7 && e.sets[0].note === 'Griff eng' && e.note === 'Notiz A' && e.sets[2].weight === 55, `alle vier Änderungen beider Geräte erhalten (${e.sets[0].reps} Wdh., „${e.sets[0].note}“, „${e.note}“, ${e.sets[2].weight} kg)`);
});

// L10 Löschmarken und Wiederherstellung
await scenario('L10', 'Löschen und Rückgängig', () => {
  run(A, 0, [{ op: 'finish' }, { op: 'sync' }]);
  run(A, 0, [{ op: 'delUndo', title: 'Feld' }, { op: 'sync' }, { op: 'undo' }, { op: 'sync' }]);
  run(B, 0, [{ op: 'sync' }]);
  ok('L10', server(0)!.data.sessions.some((x) => x.title === 'Feld') && dump(B, 0).sessions.some((x) => x.title === 'Feld'), 'gelöscht, synchronisiert, rückgängig → überall wieder da');
});

// L11 lokale Datenlöschung
await scenario('L11', 'Nur dieses Gerät löschen', () => {
  const before = server(0)!.data.sessions.length;
  run(C, 1, [{ op: 'wipeLocal' }]);
  const r = run(C, 1, [{ op: 'sync' }, { op: 'dump' }]);
  ok('L11', (get(r, 'dump') as AppData).sessions.length === 0 && server(0)!.data.sessions.length === before, 'Gerät leer, abgemeldet, Cloud unverändert');
});

// L12–L14 globale Löschung, veraltetes Gerät, alte App-Version
const D = dev('D-veraltet');
await scenario('L12', 'Auf allen Geräten löschen', () => {
  run(D, 0, [{ op: 'seed' }, login(0), { op: 'pull' }]);
  const r = run(A, 0, [{ op: 'wipeAll' }]);
  const srv = server(0)!;
  ok('L12', get(r, 'wipe') !== 'error' && srv.data.sessions.length === 0 && (srv.data.generation ?? 0) >= 1, `Server bestätigt leer, Generation ${srv.data.generation} (${String(get(r, 'message') ?? 'ok')})`);
});
await scenario('L13', 'Veraltetes Gerät nach globaler Löschung', () => {
  const r = run(D, 0, [{ op: 'backfill', date: '2026-11-25' }, { op: 'sync' }, { op: 'status' }, { op: 'stash' }]);
  ok('L13', server(0)!.data.sessions.length === 0 && !!get(r, 'stash'), 'Gerät lädt nichts wieder hoch, eigener Stand zurückgelegt (exportierbar)');
});
await scenario('L14', 'Alte App-Version nach globaler Löschung', () => {
  const old = process.env.OLD_ROOT;
  const raw = run(A, 0, [login(0), { op: 'rawUpdate', user: uid(A, 0), data: { sessions: [{ id: 'alt' }] } }]);
  ok('L14', /stale_generation/.test(String(get(raw, 'message') ?? '')), `Upload ohne Datengeneration (wie alte App) serverseitig abgewiesen (${String(get(raw, 'message') ?? get(raw, 'raw')).slice(0, 40)})`);
  if (!old) return void console.log('  (OLD_ROOT nicht gesetzt – Durchlauf mit echter alter App-Version übersprungen)');
  const E = dev('E-alt');
  run(E, 0, [{ op: 'seed' }, login(0), { op: 'start' }, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }], { ROOT: old });
  ok('L14', server(0)!.data.sessions.length === 0, 'Gerät mit alter App-Version (6a97a37) bringt nach der Löschung nichts zurück');
});

console.log(fails ? `FEHLER: ${fails} Prüfungen fehlgeschlagen` : 'Alle Prüfungen bestanden');
if (fails) process.exitCode = 1;
