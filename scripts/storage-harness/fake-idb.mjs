// IndexedDB-Nachbau (Schnittstelle von idb-keyval), gespeichert in DEV_DIR/idb.json.
// IDB_WRITE_MS: Verzögerung, bis ein Schreibvorgang dauerhaft ist – endet der Prozess vorher („Absturz“), kommt er nie an.
// IDB_READ_MS: Verzögerung beim Lesen. IDB_FAIL=1: jeder Zugriff scheitert (z. B. iOS „Connection lost“).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const file = () => `${process.env.DEV_DIR}/idb.json`;
const load = () => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {});
const W = () => Number(process.env.IDB_WRITE_MS ?? 30);
const R = () => Number(process.env.IDB_READ_MS ?? 0);
const fail = () => process.env.IDB_FAIL === '1';
globalThis.__idbPending = 0;
const later = (ms, fn) => new Promise((res, rej) => setTimeout(() => { try { res(fn()); } catch (e) { rej(e); } }, ms));
// Transaktion wie in IndexedDB (readwrite): Lesen, Prüfen und Schreiben ohne Unterbrechung. Die Verzögerung (IDB_WRITE_MS)
// liegt VOR der Transaktion – wie bei einem langsamen oder eingefrorenen Tab, der seine Transaktion erst später ausführt.
export const createStore = () => (mode, cb) => {
  if (fail()) return Promise.reject(new Error('IDB nicht verfügbar'));
  globalThis.__idbPending++;
  const tx = {};
  const puts = [];
  const os = {
    transaction: tx,
    get(key) {
      const req = {};
      setTimeout(() => {
        const d = load();
        req.result = d[key];
        req.onsuccess?.();
        for (const [k, v] of puts) d[k] = v;
        if (puts.length) writeFileSync(file(), JSON.stringify(d));
        globalThis.__idbPending--;
        setTimeout(() => tx.oncomplete?.(), 0);
      }, W());
      return req;
    },
    put(value, key) {
      puts.push([key, value]);
    },
  };
  return Promise.resolve(cb(os));
};
export const promisifyRequest = (request) =>
  new Promise((resolve, reject) => {
    request.oncomplete = request.onsuccess = () => resolve(request.result);
    request.onabort = request.onerror = () => reject(request.error);
  });
export const get = (key) => (fail() ? Promise.reject(new Error('IDB nicht verfügbar')) : later(R(), () => load()[key]));
export const keys = () => (fail() ? Promise.reject(new Error('IDB nicht verfügbar')) : later(R(), () => Object.keys(load())));
export function set(key, value) {
  if (fail()) return Promise.reject(new Error('IDB nicht verfügbar'));
  globalThis.__idbPending++;
  return later(W(), () => {
    const d = load();
    d[key] = value;
    writeFileSync(file(), JSON.stringify(d));
    globalThis.__idbPending--;
  });
}
export function del(key) {
  if (fail()) return Promise.reject(new Error('IDB nicht verfügbar'));
  globalThis.__idbPending++;
  return later(W(), () => {
    const d = load();
    delete d[key];
    writeFileSync(file(), JSON.stringify(d));
    globalThis.__idbPending--;
  });
}
