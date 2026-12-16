import { jsonText } from './jsonText';

/**
 * Speicherformat in Einzeldatensätzen (Stufe 3).
 *
 * Bisher wurde bei jeder Eingabe der GESAMTE Stand als ein Text in IndexedDB und – solange er passte – als Ersatzkopie in
 * LocalStorage geschrieben (bei 10 Jahren 14 Mio. Zeichen je Eingabe; die Ersatzkopie war nach 3–5 Jahren voll).
 * Jetzt wird der Stand in Datensätze zerlegt – je Training, Tag, Eintrag ein eigener –, und geschrieben wird nur, was sich
 * geändert hat. Der zusammengesetzte Text ist Zeichen für Zeichen identisch mit JSON.stringify des Gesamtstands (im
 * Prüfstand bei jedem Speichern geprüft); dadurch bleiben Laden, Zusammenführen, Sicherungspunkte und Export unverändert.
 *
 * Datensätze (Schlüssel ohne Präfix):
 *   h            Kopf: Reihenfolge und Art der Bereiche, kleine Bereiche direkt
 *   f:<bereich>  großer Bereich ohne Einzelzerlegung als Ganzes
 *   l:<bereich>  Reihenfolge der Einträge eines zerlegten Bereichs (Kennungen bzw. Schlüssel)
 *   e:<bereich>:<kennung>  ein Eintrag (Training, Tag, Körperwert, …)
 */

// ───── Text eines Stands aus zwischengespeicherten Teilstücken (unverändert aus store.ts übernommen) ─────
/** Text eines Teilstücks: zwischengespeichert, solange sich das Objekt nicht ändert (der Store ist unveränderlich; noch
 * nicht eingefrorene Objekte werden hier zusätzlich gemerkt – sie werden von der App nie an Ort und Stelle verändert) */
const localText = new WeakMap<object, string>();
export function depth3Text(v: object): string {
  let c = localText.get(v);
  if (c === undefined) {
    c = jsonText(v);
    localText.set(v, c);
  }
  return c;
}
/** Teilstücke in eine Liste schreiben und einmal zusammenfügen (statt auf jeder Ebene neu zu kopieren) */
function enc(v: unknown, depth: number, out: string[]): boolean {
  if (v === null || typeof v !== 'object') {
    const p = JSON.stringify(v);
    if (p === undefined) return false;
    out.push(p);
    return true;
  }
  if (depth >= 3) {
    out.push(depth3Text(v));
    return true;
  }
  if (Array.isArray(v)) {
    out.push('[');
    v.forEach((x, i) => {
      if (i) out.push(',');
      if (!enc(x, depth + 1, out)) out.push('null');
    });
    out.push(']');
    return true;
  }
  out.push('{');
  let first = true;
  for (const k of Object.keys(v)) {
    const val = (v as Record<string, unknown>)[k];
    if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
    out.push(first ? JSON.stringify(k) + ':' : ',' + JSON.stringify(k) + ':');
    first = false;
    enc(val, depth + 1, out);
  }
  out.push('}');
  return true;
}
/** Text eines Werts auf einer bestimmten Tiefe (0 = gespeichertes Objekt { state, version }) – wie JSON.stringify */
export function textAt(v: unknown, depth: number): string | undefined {
  const out: string[] = [];
  return enc(v, depth, out) ? out.join('') : undefined;
}
export function persistJSON(value: unknown): string {
  return textAt(value, 0) ?? 'null';
}

// ───── Zerlegen und Zusammensetzen ─────
/** Bereiche ab dieser Größe werden als eigener Datensatz geführt (sonst im Kopf) */
const OWN_RECORD = 2048;
/** Bereiche ab so vielen Einträgen werden in Einzeldatensätze zerlegt */
const MIN_SPLIT = 8;

type FieldSpec = [name: string, kind: 'i', text: string] | [name: string, kind: 'f' | 'a' | 'm'];
type Head = { v: 1; top: [string, string | null][]; fields: FieldSpec[] };

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';
const skip = (x: unknown) => x === undefined || typeof x === 'function' || typeof x === 'symbol';

/** Kennungen einer Liste, wenn jeder Eintrag ein Objekt mit eindeutiger Text-Kennung ist – sonst null (Bereich als Ganzes) */
function idsOf(arr: unknown[]): string[] | null {
  if (arr.length < MIN_SPLIT) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const x of arr) {
    if (!isRecord(x) || Array.isArray(x)) return null;
    const id = (x as { id?: unknown }).id;
    if (typeof id !== 'string' || seen.has(id)) return null;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
/** Schlüssel einer Zuordnung, wenn jeder Wert ein Objekt ist (Tage, Check-ins, …) – sonst null */
function keysOf(obj: Record<string, unknown>): string[] | null {
  const keys: string[] = [];
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (skip(v)) continue;
    if (!isRecord(v)) return null;
    keys.push(k);
  }
  return keys.length >= MIN_SPLIT ? keys : null;
}
const listCache = new WeakMap<object, string>();
function listText(o: object, list: string[]): string {
  let c = listCache.get(o);
  if (c === undefined) {
    c = JSON.stringify(list);
    if (Object.isFrozen(o)) listCache.set(o, c);
  }
  return c;
}

/** Zerlegung je unverändertem (eingefrorenem) Bereich – ein neuer Stand eines Bereichs ist ein neues Objekt */
const fieldCache = new WeakMap<object, { name: string; spec: FieldSpec; recs: [string, string][] }>();

/**
 * Gespeicherten Wert ({ state, version }) in Datensätze zerlegen. Unveränderte Teilstücke liefern denselben Text (aus dem
 * Zwischenspeicher) – so erkennt der Speicher mit einem Vergleich, was sich geändert hat.
 */
export function decompose(value: { state: Record<string, unknown> } & Record<string, unknown>): Map<string, string> {
  const recs = new Map<string, string>();
  const head: Head = { v: 1, top: [], fields: [] };
  for (const k of Object.keys(value)) {
    const v = value[k];
    if (skip(v)) continue;
    if (k !== 'state') {
      head.top.push([k, textAt(v, 1) ?? 'null']);
      continue;
    }
    head.top.push([k, null]);
    const st = v as Record<string, unknown>;
    for (const name of Object.keys(st)) {
      const fv = st[name];
      if (skip(fv)) continue;
      // unveränderter Bereich (dasselbe Objekt wie beim letzten Speichern): Zerlegung wiederverwenden
      const hit = isRecord(fv) && Object.isFrozen(fv) ? fieldCache.get(fv) : undefined;
      if (hit && hit.name === name) {
        head.fields.push(hit.spec);
        for (const [rk, rt] of hit.recs) recs.set(rk, rt);
        continue;
      }
      const mine: [string, string][] = [];
      const put = (rk: string, rt: string) => {
        recs.set(rk, rt);
        mine.push([rk, rt]);
      };
      const keep = (spec: FieldSpec) => {
        if (isRecord(fv) && Object.isFrozen(fv)) fieldCache.set(fv, { name, spec, recs: mine });
      };
      if (Array.isArray(fv)) {
        const ids = idsOf(fv);
        if (ids) {
          head.fields.push([name, 'a']);
          put('l:' + name, listText(fv, ids));
          fv.forEach((x, i) => put(`e:${name}:${ids[i]}`, depth3Text(x as object)));
          keep([name, 'a']);
          continue;
        }
      } else if (isRecord(fv)) {
        const keys = keysOf(fv);
        if (keys) {
          head.fields.push([name, 'm']);
          put('l:' + name, listText(fv, keys));
          for (const key of keys) put(`e:${name}:${key}`, depth3Text(fv[key] as object));
          keep([name, 'm']);
          continue;
        }
      }
      const t = textAt(fv, 2)!;
      if (t.length >= OWN_RECORD) {
        head.fields.push([name, 'f']);
        put('f:' + name, t);
        keep([name, 'f']);
      } else {
        head.fields.push([name, 'i', t]);
        keep([name, 'i', t]);
      }
    }
  }
  recs.set('h', JSON.stringify(head));
  return recs;
}

export class InconsistentRecords extends Error {}

/**
 * Datensätze wieder zum gespeicherten Text zusammensetzen (identisch zu JSON.stringify des zerlegten Werts).
 * Fehlt ein Datensatz, auf den Kopf oder Reihenfolge verweisen, wird NICHT stillschweigend gekürzt, sondern abgebrochen.
 * `tolerant` nur für die Reparatur (store.ts): fehlende Einträge werden ausgelassen, das Ergebnis wird dort mit dem
 * letzten Wiederherstellungspunkt zusammengeführt.
 */
export function assemble(get: (key: string) => string | undefined, tolerant = false): string | null {
  const h = get('h');
  if (h === undefined) return null;
  let head: Head;
  try {
    head = JSON.parse(h) as Head;
  } catch {
    throw new InconsistentRecords('Kopf unlesbar');
  }
  if (head?.v !== 1 || !Array.isArray(head.top) || !Array.isArray(head.fields)) throw new InconsistentRecords('Kopf unbekannt');
  const need = (k: string) => {
    const t = get(k);
    if (t === undefined) throw new InconsistentRecords('Datensatz fehlt: ' + k);
    return t;
  };
  const parts: string[] = ['{'];
  head.top.forEach(([k, t], i) => {
    if (i) parts.push(',');
    parts.push(JSON.stringify(k), ':');
    if (t !== null) return void parts.push(t);
    parts.push('{');
    head.fields.forEach((f, j) => {
      if (j) parts.push(',');
      const name = f[0];
      parts.push(JSON.stringify(name), ':');
      if (f[1] === 'i') return void parts.push(f[2]);
      if (f[1] === 'f') {
        const t = get('f:' + name);
        if (t === undefined && tolerant) return void parts.push('null');
        return void parts.push(need('f:' + name));
      }
      let list: string[];
      try {
        list = JSON.parse(need('l:' + name)) as string[];
      } catch (e) {
        if (e instanceof InconsistentRecords) throw e;
        throw new InconsistentRecords('Reihenfolge unlesbar: ' + name);
      }
      // tolerant (nur für die Reparatur): fehlende Einträge auslassen statt abbrechen
      const have = tolerant ? list.filter((k) => get(`e:${name}:${k}`) !== undefined) : list;
      if (f[1] === 'a') {
        parts.push('[');
        have.forEach((id, n) => {
          if (n) parts.push(',');
          parts.push(need(`e:${name}:${id}`));
        });
        parts.push(']');
      } else {
        parts.push('{');
        have.forEach((key, n) => {
          if (n) parts.push(',');
          parts.push(JSON.stringify(key), ':', need(`e:${name}:${key}`));
        });
        parts.push('}');
      }
    });
    parts.push('}');
  });
  parts.push('}');
  return parts.join('');
}

// ───── Journal (LocalStorage) ─────
/**
 * Kleines, synchron geschriebenes Änderungsjournal: alle Datensätze, die sich gegenüber dem in IndexedDB bestätigten Stand
 * unterscheiden (können), mit ihrem aktuellen Text bzw. als gelöscht. Beendet iOS die App, bevor IndexedDB fertig ist,
 * ergibt IndexedDB + Journal beim nächsten Start genau den letzten Stand. `full`: das Journal enthält den ganzen Stand
 * (erster Start, IndexedDB nicht verfügbar) und ist auch ohne IndexedDB verwendbar.
 */
export type Journal = { rev: number; base: number; full: boolean; put: Map<string, string>; del: Set<string> };

export function encodeJournal(j: { rev: number; base: number; full: boolean; put: Iterable<[string, string]>; del: Iterable<string> }): string {
  const out: string[] = [`J1 ${j.rev} ${j.base} ${j.full ? 1 : 0}`];
  for (const [k, t] of j.put) out.push('+' + JSON.stringify(k) + '\t' + t);
  for (const k of j.del) out.push('-' + JSON.stringify(k));
  out.push(`E ${j.rev}`);
  return out.join('\n');
}
/** Journal lesen; unvollständig oder beschädigt → null (wird dann nicht verwendet) */
export function decodeJournal(s: string | null | undefined): Journal | null {
  if (!s) return null;
  const lines = s.split('\n');
  const m = /^J1 (\d+) (\d+) ([01])$/.exec(lines[0] ?? '');
  if (!m || lines[lines.length - 1] !== `E ${m[1]}`) return null;
  const j: Journal = { rev: Number(m[1]), base: Number(m[2]), full: m[3] === '1', put: new Map(), del: new Set() };
  try {
    for (let i = 1; i < lines.length - 1; i++) {
      const l = lines[i];
      if (l[0] === '+') {
        const tab = l.indexOf('\t');
        if (tab < 0) return null;
        j.put.set(JSON.parse(l.slice(1, tab)) as string, l.slice(tab + 1));
      } else if (l[0] === '-') j.del.add(JSON.parse(l.slice(1)) as string);
      else return null;
    }
  } catch {
    return null;
  }
  return j;
}
