// Abschluss-Audit Speicher/Synchronisation (Punkte 3–6): Prüfaufträge, keine Regressionstests.
// Jede Probe meldet BESTÄTIGT (Problem tritt auf) oder WIDERLEGT (tritt nicht auf). Läuft bewusst nicht in der Pipeline,
// weil hier auch noch nicht behobene Befunde dokumentiert werden. Aufruf: npx tsx scripts/storage-harness/audit-probes.ts
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { spawnSync } from 'node:child_process';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { tmpdir } from 'node:os';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { join } from 'node:path';
import type { AppData, Session } from '../../src/lib/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const process = (globalThis as any).process as { env: Record<string, string | undefined>; execPath: string };
const H = new URL('.', import.meta.url).pathname;
const repo = join(H, '../..');
const tmp = mkdtempSync(join(tmpdir(), 'stimulus-audit-'));
type Op = Record<string, unknown> & { op: string };
type Status = { error?: string | null; degraded?: { missing: string; reason?: string } | null; sync?: { state: string; error?: string | null } };
type Out = { dump?: AppData; sync?: string; message?: string; wipe?: unknown; status?: Status }[];
let n = 0;
const dir = (name: string) => {
  const d = join(tmp, `${++n}-${name}`);
  spawnSync('mkdir', ['-p', d]);
  return d;
};
const DAY = 86_400_000;
function run(d: string, sv: string, program: Op[], env: Record<string, string> = {}): Out {
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--import', join(H, 'register.mjs'), '--import', join(H, 'ls-shim.mjs'), '--import', join(H, 'clock.mjs'), join(H, 'device.ts'), JSON.stringify(program)], { cwd: repo, encoding: 'utf8', env: { ...process.env, DEV_DIR: d, SERVER: sv, ...env } });
  if (r.status !== 0) throw new Error(r.stderr.slice(-800));
  return JSON.parse(r.stdout.trim().split('\n').pop() ?? '[]') as Out;
}
const dump = (d: string, sv: string, env: Record<string, string> = {}) => run(d, sv, [{ op: 'dump' }], env)[0].dump!;
const status = (o: Out) => o.find((x) => x.status)?.status;
const active = (d: AppData): Session | undefined => d.sessions.find((s) => s.status === 'active');
const server = (sv: string): AppData | null => (existsSync(sv) ? JSON.parse(readFileSync(sv, 'utf8')).rows['user-1']?.data ?? null : null);
const BASE: Op[] = [{ op: 'seed' }, { op: 'start' }, { op: 'flush' }];
const res: { id: string; confirmed: boolean; text: string }[] = [];
const probe = (id: string, title: string, fn: () => { confirmed: boolean; detail: string }) => {
  try {
    const r = fn();
    res.push({ id, confirmed: r.confirmed, text: `${title}: ${r.detail}` });
    console.log(`${r.confirmed ? 'BESTÄTIGT ' : 'WIDERLEGT '} [${id}] ${title} – ${r.detail}`);
  } catch (e) {
    console.log(`ABBRUCH    [${id}] ${title} – ${(e as Error).message.slice(0, 300)}`);
  }
};

// ── Punkt 3: Speichergrenzen und fehlgeschlagene Schreibvorgänge ──
probe('S1', 'LocalStorage voll, IndexedDB schreibt → Ersatzkopie fehlt ohne Hinweis', () => {
  const a = dir('s1');
  const sv = join(a, 'sv.json');
  run(a, sv, BASE);
  const o = run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'status' }], { LS_QUOTA: '1000' });
  const s = status(o);
  const hint = s?.error ?? (s?.degraded ? `${s.degraded.missing}: ${s.degraded.reason}` : null);
  return { confirmed: !hint, detail: `Speicherstatus: ${hint ? `„${hint.slice(0, 60)}“` : 'kein Hinweis (unbemerkt)'}` };
});
probe('S2', 'IndexedDB fällt aus, nur LocalStorage schreibt → ohne Hinweis', () => {
  const a = dir('s2');
  const sv = join(a, 'sv.json');
  run(a, sv, BASE);
  const o = run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'status' }], { IDB_FAIL: '1' });
  const s = status(o);
  const hint = s?.error ?? (s?.degraded ? `${s.degraded.missing}: ${s.degraded.reason}` : null);
  return { confirmed: !hint, detail: `Speicherstatus: ${hint ? `„${hint.slice(0, 60)}“` : 'kein Hinweis (unbemerkt)'}` };
});
probe('S3', 'Abgleich scheitert (offline) → Meldung „Nicht angemeldet“ statt „offline, lokal gespeichert“', () => {
  const a = dir('s3');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  const o = run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'sync' }, { op: 'status' }], { OFFLINE: '1' });
  const st = status(o)?.sync;
  return { confirmed: st?.state !== 'offline', detail: `Abgleichstatus: ${st?.state} („${(o[0]?.message ?? st?.error ?? '').slice(0, 60)}“)` };
});

probe('C1', 'Gerät mit vorgehender Uhr (+2 h) schlägt eine spätere Änderung, die das andere Gerät in Kenntnis seiner Änderung macht', () => {
  const a = dir('c1a');
  const b = dir('c1b');
  const sv = join(a, 'sv.json');
  const fast = { DEV_CLOCK_MS: String(2 * 3600_000) };
  run(a, sv, [...BASE, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'note', ex: 0, text: 'A (Uhr +2 h)' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'sync' }, { op: 'note', ex: 0, text: 'B danach' }, { op: 'settings', defaultMinutes: 45 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }], fast);
  const s = server(sv)!;
  const note = active(s)?.exercises[0].note;
  return { confirmed: note !== 'B danach' || s.settings.defaultMinutes !== 45, detail: `Endstand: Notiz „${note}“, ${s.settings.defaultMinutes} min (erwartet: „B danach“, 45 min)` };
});
probe('C2', 'Gerät mit nachgehender Uhr (−1 Tag): seine spätere Änderung verliert', () => {
  const a = dir('c2a');
  const b = dir('c2b');
  const sv = join(a, 'sv.json');
  const slow = { DEV_CLOCK_MS: String(-DAY) };
  run(a, sv, [...BASE, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }], slow);
  run(b, sv, [{ op: 'settings', defaultMinutes: 45 }, { op: 'sync' }], slow);
  run(a, sv, [{ op: 'sync' }]);
  const s = server(sv)!;
  return { confirmed: s.settings.defaultMinutes !== 45, detail: `B ändert nach A auf 45 min → Endstand ${s.settings.defaultMinutes} min` };
});
probe('C3', 'Uhr auf demselben Gerät zurückgestellt: spätere eigene Änderung gilt trotzdem', () => {
  const a = dir('c3');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'note', ex: 0, text: 'erst' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'note', ex: 0, text: 'danach (Uhr −1 Tag)' }, { op: 'settings', defaultMinutes: 45 }, { op: 'sync' }], { DEV_CLOCK_MS: String(-DAY) });
  run(a, sv, [{ op: 'sync' }]);
  const s = server(sv)!;
  const ok = active(s)?.exercises[0].note === 'danach (Uhr −1 Tag)' && s.settings.defaultMinutes === 45;
  return { confirmed: !ok, detail: `Endstand: Notiz „${active(s)?.exercises[0].note}“, ${s.settings.defaultMinutes} min` };
});

probe('C4', 'Satz auf Gerät mit vorgehender Uhr (+2 h) abgehakt, danach auf dem anderen Gerät korrigiert → Korrektur verliert', () => {
  const a = dir('c4a');
  const b = dir('c4b');
  const sv = join(a, 'sv.json');
  const fast = { DEV_CLOCK_MS: String(2 * 3600_000) };
  run(a, sv, [...BASE, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'done', ex: 0, set: 0 }, { op: 'sync' }], fast);
  run(b, sv, [{ op: 'sync' }, { op: 'reps', ex: 0, set: 0, r: 6 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }], fast);
  const x = active(server(sv)!)?.exercises[0].sets[0];
  return { confirmed: x?.reps !== 6, detail: `B korrigiert danach auf 6 Wdh. → Endstand ${x?.reps} Wdh.` };
});

// ── Punkt 5: Löschmarken und lange Offline-Nutzung ──
probe('D1', 'Training gelöscht, anderes Gerät > 1 Jahr offline → kommt zurück', () => {
  const a = dir('d1a');
  const b = dir('d1b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'deleteSession', title: 'Test' }, { op: 'sync' }]);
  const later = { DEV_CLOCK_MS: String(370 * DAY) };
  run(a, sv, [{ op: 'settings', defaultMinutes: 50 }, { op: 'sync' }], later);
  run(b, sv, [{ op: 'sync' }], later);
  const s = server(sv)!;
  return { confirmed: s.sessions.some((x) => x.title === 'Test'), detail: `nach 370 Tagen: gelöschtes Training auf dem Server ${s.sessions.some((x) => x.title === 'Test') ? 'WIEDER DA' : 'weiterhin gelöscht'}` };
});
probe('D2', 'erledigten Satz gelöscht, anderes Gerät > 1 Jahr offline → kommt zurück', () => {
  const a = dir('d2a');
  const b = dir('d2b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'done', ex: 0, set: 1 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'removeSet', ex: 0, set: 0 }, { op: 'sync' }]);
  const later = { DEV_CLOCK_MS: String(370 * DAY) };
  run(a, sv, [{ op: 'settings', defaultMinutes: 50 }, { op: 'sync' }], later);
  run(b, sv, [{ op: 'sync' }], later);
  const done = active(server(sv)!)?.exercises[0].sets.filter((x) => x.done).length;
  return { confirmed: done === 2, detail: `nach 370 Tagen erledigte Sätze: ${done} (gelöscht war einer von 2)` };
});
probe('D3', 'eigene Übung gelöscht, anderes Gerät > 1 Jahr offline → kommt zurück', () => {
  const a = dir('d3a');
  const b = dir('d3b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'customEx', id: 'eigen', name: 'Eigen' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'removeEx', id: 'eigen' }, { op: 'sync' }]);
  const later = { DEV_CLOCK_MS: String(370 * DAY) };
  run(a, sv, [{ op: 'sync' }], later);
  run(b, sv, [{ op: 'sync' }], later);
  const back = server(sv)!.exercises.some((e) => e.id === 'eigen');
  return { confirmed: back, detail: `nach 370 Tagen: eigene Übung ${back ? 'WIEDER DA' : 'weiterhin gelöscht'}` };
});

// ── Punkt 6: N2/N4 erneut ──
probe('F1', 'dieselbe Übung, verschiedene Felder auf zwei Geräten (Notiz auf A, Gewicht eines offenen Satzes auf B)', () => {
  const a = dir('f1a');
  const b = dir('f1b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'note', ex: 0, text: 'Notiz A' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'weight', ex: 0, set: 2, w: 55 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const e = active(server(sv)!)?.exercises[0];
  return { confirmed: !(e?.note === 'Notiz A' && e.sets[2].weight === 55), detail: `Endstand: Notiz „${e?.note}“, Satz 3 ${e?.sets[2].weight} kg (beide erwartet)` };
});
probe('F2', 'derselbe erledigte Satz, verschiedene Felder (Korrektur auf A, Satznotiz auf B)', () => {
  const a = dir('f2a');
  const b = dir('f2b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'reps', ex: 0, set: 0, r: 7 }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'note', ex: 0, set: 0, text: 'Griff eng' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const x = active(server(sv)!)?.exercises[0].sets[0];
  return { confirmed: !(x?.reps === 7 && x.note === 'Griff eng'), detail: `Endstand: ${x?.reps} Wdh., Notiz „${x?.note}“ (beide erwartet)` };
});
probe('F3', 'gleiches Feld gleichzeitig auf zwei Geräten → spätere Änderung gilt (beabsichtigt)', () => {
  const a = dir('f3a');
  const b = dir('f3b');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'note', ex: 0, text: 'früher' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'note', ex: 0, text: 'später' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const note = active(server(sv)!)?.exercises[0].note;
  return { confirmed: note !== 'später', detail: `Endstand „${note}“` };
});
probe('N4b', 'zwei echte, inhaltsgleiche Trainings am selben Tag nachgetragen → eines wird beim Abgleich gelöscht', () => {
  const a = dir('n4b');
  const sv = join(a, 'sv.json');
  run(a, sv, [{ op: 'seed' }, { op: 'backfill', date: '2026-12-01' }, { op: 'backfill', date: '2026-12-01' }, { op: 'flush' }]);
  const local = dump(a, sv).sessions.filter((s) => s.date === '2026-12-01').length;
  run(a, sv, [{ op: 'sync' }, { op: 'sync' }]);
  const after = server(sv)!.sessions.filter((s) => s.date === '2026-12-01').length;
  return { confirmed: after < local, detail: `lokal ${local} Trainings am 1.12., nach Abgleich auf dem Server ${after}` };
});
probe('R1', '„Daten löschen“ bei aktivem Abgleich → Daten kommen vom Server zurück', () => {
  // A: „Nur auf diesem Gerät“ – danach kein automatischer Abgleich mehr; Cloud bleibt unverändert
  const a = dir('r1a');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(a, sv, [{ op: 'wipeLocal' }, { op: 'sync' }]);
  const dA = dump(a, sv);
  const cloudA = server(sv)?.sessions.length ?? 0;
  // B: „Auf allen Geräten“ – Server leer, ein zweites (altes) Gerät lädt nichts wieder hoch
  const b = dir('r1b');
  const c = dir('r1c');
  const sv2 = join(b, 'sv.json');
  run(b, sv2, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'settings', defaultMinutes: 75 }, { op: 'sync' }]);
  run(c, sv2, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(b, sv2, [{ op: 'wipeAll' }]);
  run(c, sv2, [{ op: 'sync' }]);
  run(b, sv2, [{ op: 'sync' }]);
  const dB = dump(b, sv2);
  const srv = server(sv2)!;
  const back = dA.sessions.length + dB.sessions.length + srv.sessions.length;
  const bad = back > 0 || dA.settings.defaultMinutes === 75 || dB.settings.defaultMinutes === 75;
  return { confirmed: bad, detail: `A (nur Gerät): lokal ${dA.sessions.length} Training(e), ${dA.settings.defaultMinutes} min, Cloud unverändert ${cloudA} · B (alle Geräte, zweites Gerät gleicht danach ab): Server ${srv.sessions.length}, Gerät ${dB.sessions.length}, ${dB.settings.defaultMinutes} min` };
});
probe('K1', 'Kontowechsel: Gerät mit Daten von Konto 1 meldet sich bei Konto 2 an', () => {
  const a = dir('k1');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'sync' }]);
  const o = run(a, sv, [{ op: 'sync' }], { FAKE_USER: 'user-2' });
  return { confirmed: o[0]?.sync !== 'error', detail: `automatischer Abgleich mit Konto 2: ${o[0]?.sync === 'error' ? `abgelehnt („${o[0]?.message?.slice(0, 70)}…“)` : o[0]?.sync}` };
});

// ── Löschmarken / automatische Löschungen (zweite Runde) ──
probe('U1', 'Training gelöscht, Löschung schon synchronisiert, dann „Rückgängig“ → nach dem nächsten Abgleich wieder gelöscht', () => {
  const a = dir('u1');
  const sv = join(a, 'sv.json');
  run(a, sv, [...BASE, { op: 'done', ex: 0, set: 0 }, { op: 'finish' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'delUndo', title: 'Test' }, { op: 'sync' }, { op: 'undo' }, { op: 'sync' }]);
  const d = dump(a, sv);
  return { confirmed: !d.sessions.some((x) => x.title === 'Test'), detail: `nach Rückgängig + Abgleich: Training ${d.sessions.some((x) => x.title === 'Test') ? 'vorhanden' : 'WIEDER GELÖSCHT'}` };
});
probe('A1', 'zwei Geräte starten je ein Training (noch nichts abgehakt) → eines verschwindet beim Abgleich', () => {
  const a = dir('a1a');
  const b = dir('a1b');
  const sv = join(a, 'sv.json');
  run(a, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'start', title: 'Auf A' }, { op: 'weight', ex: 0, set: 0, w: 61 }, { op: 'note', ex: 0, text: 'A-Notiz' }]);
  run(b, sv, [{ op: 'wait', ms: 20 }, { op: 'start', title: 'Auf B' }, { op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const s = server(sv)!;
  const there = s.sessions.some((x) => x.title === 'Auf A') || (s.trash ?? []).some((t) => t.session.title === 'Auf A');
  return { confirmed: !there, detail: `Training „Auf A“ (61 kg, Notiz) nach Abgleich: ${there ? 'erhalten (Trainings oder Papierkorb)' : 'SPURLOS weg'}` };
});
probe('M1', '„Tag vollständig“ und Schlaf zurückgesetzt → kommen vom anderen Gerät zurück', () => {
  const a = dir('m1a');
  const b = dir('m1b');
  const sv = join(a, 'sv.json');
  run(a, sv, [{ op: 'seed' }, { op: 'complete', date: '2026-12-10', v: true }, { op: 'sleep', date: '2026-12-10', h: 7 }, { op: 'sync' }]);
  run(b, sv, [{ op: 'seed' }, { op: 'flush' }, { op: 'pull' }]);
  run(a, sv, [{ op: 'wait', ms: 20 }, { op: 'complete', date: '2026-12-10', v: false }, { op: 'sleep', date: '2026-12-10' }, { op: 'sync' }]);
  run(b, sv, [{ op: 'sync' }]);
  run(a, sv, [{ op: 'sync' }]);
  const n = server(sv)!.nutrition['2026-12-10'];
  return { confirmed: !!n?.complete || n?.sleep != null, detail: `Endstand: vollständig ${!!n?.complete}, Schlaf ${n?.sleep ?? '–'} (beides zurückgesetzt erwartet)` };
});

// ── Punkt 7 (simulierte Serverfehler, Verhalten der App): lokale Daten bleiben unverändert, Fehler sichtbar, danach gleicher Stand ──
for (const [id, f, title] of [
  ['W1', 'select500', 'Serverfehler 500 beim Lesen'],
  ['W2', 'update500', 'Serverfehler 500 beim Schreiben'],
  ['W3', 'updateLost', 'Server schreibt, Antwort geht verloren (Netzabbruch)'],
  ['W4', 'malformed', 'fehlerhafte Serverdaten'],
  ['W5', 'authExpired', 'Anmeldung abgelaufen'],
] as const) {
  probe(id, `${title}: lokale Eingaben gehen verloren oder werden beschädigt`, () => {
    const a = dir(id);
    const sv = join(a, 'sv.json');
    run(a, sv, [...BASE, { op: 'sync' }]);
    run(a, sv, [{ op: 'addEx', id: 'lat-pulldown' }, { op: 'done', ex: 0, set: 0 }]);
    const o = run(a, sv, [{ op: 'sync' }], { FAULT: f });
    const loc = dump(a, sv);
    const kept = !!active(loc)?.exercises.some((e) => e.exerciseId === 'lat-pulldown') && !!active(loc)?.exercises[0].sets[0].done && Array.isArray(loc.sessions);
    run(a, sv, [{ op: 'sync' }]);
    const srv = server(sv);
    const conv = !!srv && JSON.stringify(active(srv)?.exercises.map((e) => [e.exerciseId, e.sets.map((x) => x.done)])) === JSON.stringify(active(dump(a, sv))?.exercises.map((e) => [e.exerciseId, e.sets.map((x) => x.done)]));
    return { confirmed: !kept || !conv, detail: `Abgleich: ${o[0]?.sync}${o[0]?.message ? ` („${o[0].message.slice(0, 40)}“)` : ''} · lokal erhalten: ${kept} · nach Behebung gleicher Stand: ${conv}` };
  });
}

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${res.filter((r) => r.confirmed).length} bestätigt · ${res.filter((r) => !r.confirmed).length} widerlegt`);
