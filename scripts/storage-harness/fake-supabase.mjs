// Cloud-Nachbau (Teilmenge des Supabase-Clients, die sync.ts nutzt), gespeichert in SERVER (Datei).
// Wie der echte Server: jsonb-Kopie der Daten, bedingtes Update über updated_at (optimistische Sperre). OFFLINE=1: kein Netz.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const file = () => process.env.SERVER;
const load = () => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : { rows: {} });
const save = (d) => writeFileSync(file(), JSON.stringify(d));
const offline = () => process.env.OFFLINE === '1';
const USER = { id: 'user-1' };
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
        const d = load();
        const hit = Object.entries(d.rows).find(([id, row]) => match(row, id));
        return { data: hit ? JSON.parse(JSON.stringify(hit[1])) : null, error: null };
      }),
    select: () =>
      net(() => {
        const d = load();
        const out = [];
        for (const [id, row] of Object.entries(d.rows))
          if (match(row, id)) {
            Object.assign(row, JSON.parse(JSON.stringify(payload)));
            out.push({ updated_at: row.updated_at });
          }
        save(d);
        return { data: out, error: null };
      }),
  };
  return q;
}
export function createClient() {
  return {
    auth: {
      getUser: () => net(() => ({ data: { user: USER }, error: null })).then((r) => (r.error ? { data: { user: null } } : r)),
      signInWithPassword: async () => ({ data: { user: USER }, error: null }),
      signUp: async () => ({ data: { user: USER }, error: null }),
      signOut: async () => ({}),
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
