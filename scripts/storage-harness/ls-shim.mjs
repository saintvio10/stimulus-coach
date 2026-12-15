// LocalStorage-Nachbau: synchron, gespeichert in DEV_DIR/ls.json. LS_QUOTA: max. Zeichen je Wert (Speicher voll).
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
