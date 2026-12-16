// Datenbanktest (Punkt 7): echte PostgreSQL 16 mit Supabase-Rollen, auth.uid() und der Tabellen-/RLS-Definition aus der App.
// Nicht Teil der Pipeline (braucht eine lokale Datenbank). Ablauf: initdb, setup.sql, dann SUPABASE_SQL aus src/lib/sync.ts,
// danach: npm i pg && node db-test.mjs (Port 54329). Ergebnis vom 15.12.: 11/11 bestanden; mit Generationsschutz 17/17.
// Echte Datenbank (PostgreSQL 16) mit der Tabellendefinition und RLS-Regel aus der App. Jede Anfrage wie bei PostgREST:
// eigene Transaktion, Rolle authenticated bzw. anon, Nutzer aus dem Token (request.jwt.claims).
import pg from 'pg';
const pool = new pg.Pool({ host: '127.0.0.1', port: 54329, user: 'postgres', database: 'postgres', max: 30 });
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(`${c ? '✓' : '✗'} ${m}`); };
/** eine Anfrage wie über PostgREST: user = null → anon */
async function as(user, sql, params = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${user ? 'authenticated' : 'anon'}`);
    if (user) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, role: 'authenticated' })]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return { rows: r.rows, count: r.rowCount };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    return { error: e.message };
  } finally {
    c.release();
  }
}
await pool.query('delete from public.app_state');

// ── Berechtigungen / Row Level Security ──
ok(!(await as(U1, 'insert into public.app_state values ($1, $2, 1)', [U1, { a: 1 }])).error, 'Konto 1 legt seinen eigenen Stand an');
const foreign = await as(U1, 'insert into public.app_state values ($1, $2, 1)', [U2, { fremd: 1 }]);
ok(/row-level security/.test(foreign.error ?? ''), `Konto 1 kann keinen Stand für Konto 2 anlegen (${(foreign.error ?? 'KEIN FEHLER').slice(0, 60)})`);
ok((await as(U2, 'select * from public.app_state')).rows.length === 0, 'Konto 2 sieht den Stand von Konto 1 nicht');
ok((await as(U2, 'update public.app_state set data = $1 where user_id = $2', [{ x: 1 }, U1])).count === 0, 'Konto 2 kann den Stand von Konto 1 nicht ändern (0 Zeilen)');
ok((await as(U2, 'delete from public.app_state where user_id = $1', [U1])).count === 0, 'Konto 2 kann den Stand von Konto 1 nicht löschen (0 Zeilen)');
ok((await as(null, 'select * from public.app_state')).rows.length === 0, 'ohne Anmeldung (anon): nichts lesbar');
const anonIns = await as(null, 'insert into public.app_state values ($1, $2, 1)', [U2, { x: 1 }]);
ok(!!anonIns.error, `ohne Anmeldung: nichts schreibbar (${(anonIns.error ?? 'KEIN FEHLER').slice(0, 50)})`);
ok((await as(U1, 'update public.app_state set user_id = $1 where user_id = $2', [U2, U1])).error != null, 'Konto 1 kann seinen Stand nicht auf Konto 2 umschreiben');

// ── bedingtes Schreiben (optimistische Sperre über updated_at, wie sync.ts) ──
await pool.query('update public.app_state set updated_at = 100 where user_id = $1', [U1]);
// zwei überlappende Transaktionen mit demselben gelesenen Stand
const c1 = await pool.connect();
const c2 = await pool.connect();
for (const c of [c1, c2]) {
  await c.query('begin');
  await c.query('set local role authenticated');
  await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U1 })]);
}
const r1 = await c1.query('update public.app_state set data = $1, updated_at = 101 where user_id = $2 and updated_at = 100', [{ von: 'A' }, U1]);
const p2 = c2.query('update public.app_state set data = $1, updated_at = 101 where user_id = $2 and updated_at = 100', [{ von: 'B' }, U1]); // wartet auf die Sperre
await new Promise((r) => setTimeout(r, 300));
await c1.query('commit');
const r2 = await p2;
await c2.query('commit');
c1.release();
c2.release();
const final = (await pool.query('select data, updated_at from public.app_state where user_id = $1', [U1])).rows[0];
ok(r1.rowCount === 1 && r2.rowCount === 0 && final.data.von === 'A', `gleichzeitige Uploads mit demselben Ausgangsstand: einer gilt (${r1.rowCount}), der andere wird abgewiesen (${r2.rowCount}) statt zu überschreiben`);

// 20 Geräte gleichzeitig, Protokoll wie sync.ts: lesen → zusammenführen → bedingt schreiben, bei 0 Zeilen erneut
await as(U1, 'update public.app_state set data = $1, updated_at = 1 where user_id = $2', [{}, U1]);
let retries = 0;
let gaveUp = 0;
async function device(i) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const row = (await as(U1, 'select data, updated_at from public.app_state where user_id = $1', [U1])).rows[0];
    await new Promise((r) => setTimeout(r, Math.random() * 15));
    const merged = { ...row.data, [`geraet${i}`]: true };
    const ts = Math.max(Date.now(), Number(row.updated_at) + 1);
    const u = await as(U1, 'update public.app_state set data = $1, updated_at = $2 where user_id = $3 and updated_at = $4 returning updated_at', [merged, ts, U1, row.updated_at]);
    if (u.count === 1) return;
    retries++;
  }
  gaveUp++;
}
await Promise.all(Array.from({ length: 20 }, (_, i) => device(i)));
const all = (await pool.query('select data from public.app_state where user_id = $1', [U1])).rows[0].data;
ok(Object.keys(all).length === 20 && gaveUp === 0, `20 Geräte gleichzeitig: alle 20 Änderungen erhalten (${Object.keys(all).length}), ${retries} Wiederholungen nach Konflikt, ${gaveUp} aufgegeben (sync.ts gibt nach 4 Versuchen auf)`);

// erster Upload zweier neuer Geräte gleichzeitig (insert): einer gewinnt, der andere erhält „duplicate key“ und liest neu
await pool.query('delete from public.app_state where user_id = $1', [U2]);
const [i1, i2] = await Promise.all([as(U2, 'insert into public.app_state values ($1, $2, 1)', [U2, { a: 1 }]), as(U2, 'insert into public.app_state values ($1, $2, 1)', [U2, { b: 1 }])]);
const dup = [i1, i2].find((x) => x.error);
ok(!!dup && /duplicate key/.test(dup.error), `gleichzeitiger erster Upload: zweiter erhält „${dup?.error?.slice(0, 45)}“ – sync.ts erkennt das (/duplicate|conflict/) und führt zusammen`);
// ── globale Löschung serverseitig abgesichert (Trigger aus SUPABASE_SQL): ältere Datengeneration wird abgewiesen ──
await as(U1, 'update public.app_state set data = $1, updated_at = 500 where user_id = $2', [{ generation: 0, sessions: [{ id: 's1' }] }, U1]);
ok(!(await as(U1, 'update public.app_state set data = $1, updated_at = 501 where user_id = $2', [{ generation: 1, sessions: [] }, U1])).error, 'globale Löschung (Generation 0 → 1) wird angenommen');
const oldDev = await as(U1, 'update public.app_state set data = $1, updated_at = 502 where user_id = $2 and updated_at = 501', [{ sessions: [{ id: 's1' }] }, U1]);
ok(/stale_generation/.test(oldDev.error ?? ''), `alte App-Version ohne Generation lädt alte Daten hoch → abgewiesen (${(oldDev.error ?? 'ANGENOMMEN').slice(0, 40)})`);
const staleNew = await as(U1, 'update public.app_state set data = $1, updated_at = 502 where user_id = $2', [{ generation: 0, sessions: [{ id: 's1' }] }, U1]);
ok(/stale_generation/.test(staleNew.error ?? ''), 'veraltetes Gerät mit Generation 0 → abgewiesen');
ok(!(await as(U1, 'update public.app_state set data = $1, updated_at = 503 where user_id = $2', [{ generation: 1, sessions: [{ id: 'neu' }] }, U1])).error, 'normaler Abgleich mit gleicher Generation weiterhin möglich');
ok(!(await as(U1, 'update public.app_state set data = $1, updated_at = 504 where user_id = $2', [{ generation: 2, sessions: [] }, U1])).error, 'weitere globale Löschung (1 → 2) möglich');
const row = (await pool.query('select data from public.app_state where user_id = $1', [U1])).rows[0].data;
ok(row.generation === 2 && row.sessions.length === 0, 'Serverstand nach abgewiesenen Uploads unverändert gelöscht');
console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden');
await pool.end();
