// Cloud-Nachbau (Teilmenge des Supabase-Clients, die sync.ts nutzt), gespeichert in SERVER (Datei).
// Wie der echte Server: jsonb-Kopie der Daten, bedingtes Update über updated_at (optimistische Sperre). OFFLINE=1: kein Netz.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const file = () => process.env.SERVER;
const load = () => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : { rows: {} });
const save = (d) => writeFileSync(file(), JSON.stringify(d));
const offline = () => process.env.OFFLINE === '1';
// Fehler gezielt einspielen (FAULT): select500, update500, updateLost (Server schreibt, Antwort geht verloren), malformed, authExpired
const fault = (f) => (process.env.FAULT ?? '').split(',').includes(f);
const USER = { id: process.env.FAKE_USER || 'user-1' };
const net = (fn) => new Promise((res) => setTimeout(() => res(offline() ? { data: null, error: { message: 'Failed to fetch' } } : fn()), 5));
function query(op, payload) {
  const filters = [];
  const match = (row, id) => filters.every(([k, v]) => (k === 'user_id' ? id === v : row[k] === v));
  const q = {
    eq(k, v) {
      filters.push([k, v]);
      return q;
    },
    maybeSingle: () =>
      net(() => {
        if (fault('select500')) return { data: null, error: { message: 'Internal Server Error (500)' } };
        const d = load();
        if (fault('malformed')) return { data: { data: 'kein-json-objekt', updated_at: 5 }, error: null };
        const hit = Object.entries(d.rows).find(([id, row]) => match(row, id));
        return { data: hit ? JSON.parse(JSON.stringify(hit[1])) : null, error: null };
      }),
    select: () =>
      net(() => {
        if (fault('update500')) return { data: null, error: { message: 'Internal Server Error (500)' } };
        const d = load();
        const out = [];
        for (const [id, row] of Object.entries(d.rows))
          if (match(row, id)) {
            Object.assign(row, JSON.parse(JSON.stringify(payload)));
            out.push({ updated_at: row.updated_at });
          }
        save(d);
        if (fault('updateLost')) return { data: null, error: { message: 'Failed to fetch' } };
        return { data: out, error: null };
      }),
  };
  return q;
}
export function createClient() {
  return {
    auth: {
      // wie supabase-js: Fehlerobjekt statt Ausnahme; Netz → AuthRetryableFetchError, abgelaufen → AuthApiError, abgemeldet → AuthSessionMissingError
      getUser: async () => {
        await new Promise((r) => setTimeout(r, 5));
        if (offline()) return { data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } };
        if (globalThis.localStorage?.getItem('fake-signed-out') === '1') return { data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 } };
        if (fault('authExpired')) return { data: { user: null }, error: { name: 'AuthApiError', message: 'invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired', status: 403 } };
        return { data: { user: USER }, error: null };
      },
      signInWithPassword: async () => (globalThis.localStorage?.removeItem('fake-signed-out'), { data: { user: USER }, error: null }),
      signUp: async () => ({ data: { user: USER }, error: null }),
      signOut: async () => (globalThis.localStorage?.setItem('fake-signed-out', '1'), {}),
    },
    from: () => ({
      select: () => query('select'),
      insert: (row) =>
        net(() => {
          const d = load();
          if (d.rows[row.user_id]) return { error: { message: 'duplicate key value' } };
          d.rows[row.user_id] = JSON.parse(JSON.stringify({ data: row.data, updated_at: row.updated_at }));
          save(d);
          return { error: null };
        }),
      update: (vals) => query('update', vals),
    }),
  };
}
