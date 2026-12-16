// LocalStorage-Nachbau: synchron, gespeichert in DEV_DIR/ls.json. LS_QUOTA: max. Zeichen je Wert (Speicher voll),
// LS_TOTAL: max. Zeichen aller Werte zusammen.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const file = () => `${process.env.DEV_DIR}/ls.json`;
const load = () => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {});
globalThis.localStorage = {
  getItem: (k) => load()[k] ?? null,
  setItem: (k, v) => {
    const q = Number(process.env.LS_QUOTA ?? 0);
    if (q && String(v).length > q) {
      const e = new Error('The quota has been exceeded.');
      e.name = 'QuotaExceededError';
      throw e;
    }
    const d = load();
    // LS_TOTAL: Gesamtgrenze aller Werte (wie im Browser, etwa 5 Mio. Zeichen je Ursprung)
    const t = Number(process.env.LS_TOTAL ?? 0);
    if (t) {
      let used = String(v).length;
      for (const [key, val] of Object.entries(d)) if (key !== k) used += key.length + String(val).length;
      if (used > t) {
        const e = new Error('The quota has been exceeded.');
        e.name = 'QuotaExceededError';
        throw e;
      }
    }
    d[k] = String(v);
    writeFileSync(file(), JSON.stringify(d));
  },
  removeItem: (k) => {
    const d = load();
    delete d[k];
    writeFileSync(file(), JSON.stringify(d));
  },
  clear: () => writeFileSync(file(), '{}'),
  key: () => null,
  length: 0,
};

// echter Supabase-Client (REAL_SUPABASE=1) ohne Netz: jeder Abruf scheitert wie bei fehlender Verbindung
if (process.env.REAL_SUPABASE === '1' && process.env.OFFLINE === '1') globalThis.fetch = async () => { throw new TypeError('fetch failed'); };

// Prüfstand: jedes Speichern vergleicht den zusammengesetzten Speichertext mit JSON.stringify (store.ts, persistJSON)
globalThis.__verifyPersist = true;
