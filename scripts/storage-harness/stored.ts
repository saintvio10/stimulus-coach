// Gespeicherten Stand eines Prüfgeräts direkt aus dem nachgebildeten Speicher lesen (ohne die App zu starten):
// Datensätze in IndexedDB (neues Format) bzw. Gesamttext (altes Format); optional mit dem Journal aus LocalStorage.
// @ts-ignore – Node-Typen sind im Projekt nicht installiert (Prüfstand läuft mit tsx)
import { existsSync, readFileSync } from 'node:fs';
// @ts-ignore
import { join } from 'node:path';
import { assemble, decodeJournal } from '../../src/lib/records';
import type { AppData } from '../../src/lib/types';

const readJson = (f: string) => (existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>) : {});
/** Stand, wie er in IndexedDB liegt (ohne Journal) – null, wenn dort nichts liegt */
export function idbState(dir: string): AppData | null {
  const d = readJson(join(dir, 'idb.json'));
  const recs = new Map(Object.entries(d).filter(([k]) => k.startsWith('sr:')).map(([k, v]) => [k.slice(3), v as string]));
  const t = assemble((k) => recs.get(k)) ?? (d['stimulus-data'] as string | undefined) ?? null;
  return t ? (JSON.parse(t) as { state: AppData }).state : null;
}
/** Stand aus IndexedDB + Journal (so, wie die App ihn beim nächsten Start lädt, ohne Zusammenführung mit altem Format) */
export function storedState(dir: string): AppData | null {
  const d = readJson(join(dir, 'idb.json'));
  const ls = readJson(join(dir, 'ls.json'));
  const recs = new Map(Object.entries(d).filter(([k]) => k.startsWith('sr:')).map(([k, v]) => [k.slice(3), v as string]));
  const j = decodeJournal(ls['stimulus-journal'] as string | undefined);
  const iRev = Number(d['stimulus-rec-rev'] ?? 0) || 0;
  if (j && j.rev > iRev && (j.full || (recs.has('h') && j.base <= iRev))) {
    for (const [k, t] of j.put) recs.set(k, t);
    for (const k of j.del) recs.delete(k);
  }
  const t = assemble((k) => recs.get(k)) ?? (d['stimulus-data'] as string | undefined) ?? (ls['stimulus-data'] as string | undefined) ?? null;
  return t ? (JSON.parse(t) as { state: AppData }).state : null;
}
