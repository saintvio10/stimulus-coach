/**
 * Zwischenspeicher NUR innerhalb eines Berechnungslaufs (z. B. einer Wochenplanung). Während eines Laufs ändern sich die
 * Daten nicht (die App rechnet synchron, der Store ist unveränderlich), deshalb kann ein Ergebnis zu denselben Eingaben
 * (gleiche Objekte) wiederverwendet werden. Nach dem Lauf wird alles verworfen – es kann also nie ein veraltetes
 * Ergebnis aus einem früheren Datenstand geliefert werden. Außerhalb eines Laufs wird immer neu gerechnet (wie bisher).
 *
 * Schlüssel sind Objekte (Arrays der Trainingshistorie, Ereignislisten …) plus optional ein Text (Zeitpunkt, Muskel).
 */
let scope: Map<string, WeakMap<object, Map<string, unknown>>> | null = null;

/** fn in einem Berechnungslauf ausführen (verschachtelte Aufrufe teilen sich den äußeren Lauf) */
export function memoScope<T>(fn: () => T): T {
  if (scope) return fn();
  scope = new Map();
  try {
    return fn();
  } finally {
    scope = null;
  }
}

/**
 * Unveränderliche Eingaben: vom Store eingefrorene Objekte (immer friert jeden Stand tief ein, siehe store.ts) und hier aus
 * unveränderlichen Eingaben berechnete Ergebnisse. Zu ihnen darf ein Ergebnis auch außerhalb eines Laufs dauerhaft
 * gespeichert werden – sie können sich nie ändern; ein neuer Datenstand besteht aus neuen Objekten.
 */
const immutable = new WeakSet<object>();
const isStable = (o: object) => immutable.has(o) || Object.isFrozen(o);
const lasting: Map<string, WeakMap<object, Map<string, unknown>>> = new Map();
const MAX_SUB = 32;
function lookup<T>(store: Map<string, WeakMap<object, Map<string, unknown>>>, name: string, key: object, sub: string, compute: () => T, stableResult: boolean, max = MAX_SUB): T {
  let byKey = store.get(name);
  if (!byKey) store.set(name, (byKey = new WeakMap()));
  let bySub = byKey.get(key);
  if (!bySub) byKey.set(key, (bySub = new Map()));
  if (bySub.has(sub)) return bySub.get(sub) as T;
  const v = compute();
  // begrenzt (z. B. viele verschiedene Zeitpunkte zu denselben Daten) – ältere Einträge werden neu berechnet
  if (bySub.size >= max) bySub.clear();
  bySub.set(sub, v);
  if (stableResult && v && typeof v === 'object') immutable.add(v as object);
  return v;
}

/** Ergebnis zu (name, key, sub) wiederverwenden: im Lauf immer, außerhalb nur bei unveränderlichem Schlüssel.
 * `max`: so viele Teilschlüssel je Objekt (z. B. eine je Übung), danach wird neu begonnen */
export function memo<T>(name: string, key: object, sub: string, compute: () => T, max = MAX_SUB): T {
  if (scope) return lookup(scope, name, key, sub, compute, isStable(key), max);
  if (isStable(key)) return lookup(lasting, name, key, sub, compute, true, max);
  return compute();
}

/** zweistufiger Schlüssel (zwei Objekte) */
export function memo2<T>(name: string, k1: object, k2: object, sub: string, compute: () => T): T {
  const stable = isStable(k1) && isStable(k2);
  const store = scope ?? (stable ? lasting : null);
  if (!store) return compute();
  const inner = lookup(store, name, k1, '', () => new WeakMap<object, Map<string, unknown>>(), false);
  let bySub = inner.get(k2);
  if (!bySub) inner.set(k2, (bySub = new Map()));
  if (bySub.has(sub)) return bySub.get(sub) as T;
  const v = compute();
  if (bySub.size >= MAX_SUB) bySub.clear();
  bySub.set(sub, v);
  if (stable && v && typeof v === 'object') immutable.add(v as object);
  return v;
}

/** liefert die Ausgabe einer Funktion zwischengespeichert, wenn ein Lauf aktiv ist oder die Eingaben unveränderlich sind */
export const inMemoScope = () => scope !== null;
export const canMemo = (key: object) => scope !== null || isStable(key);
/** aus unveränderlichen Eingaben abgeleitete Teilergebnisse (z. B. Listen eines Index) ebenfalls als unveränderlich führen */
export function markImmutable<T extends object>(o: T): T {
  immutable.add(o);
  return o;
}

/**
 * Für die Oberfläche: wie memoScope, aber die Zwischenspeicher bleiben zwischen Aufrufen erhalten – solange dieselben
 * Objekte übergeben werden. NUR mit Daten aus dem Store verwenden: Der Store ist unveränderlich (jede Änderung erzeugt
 * neue Objekte über immer), ein gespeichertes Ergebnis gehört also immer genau zu diesem Datenstand. Einträge zu alten
 * Ständen werden mit den Objekten freigegeben (WeakMap).
 */
const persistent: Map<string, WeakMap<object, Map<string, unknown>>> = new Map();
export function memoStore<T>(fn: () => T): T {
  if (scope) return fn();
  scope = persistent;
  try {
    return fn();
  } finally {
    scope = null;
  }
}

/** Trainingsliste ohne ein bestimmtes Training (z. B. das laufende) – für alle Karten dieselbe Liste je Datenstand */
const withoutCache = new WeakMap<object, Map<string, unknown>>();
export function without<T extends { id: string }>(list: T[], id: string): T[] {
  let m = withoutCache.get(list);
  if (!m) withoutCache.set(list, (m = new Map()));
  let v = m.get(id) as T[] | undefined;
  if (!v) m.set(id, (v = Object.freeze(list.filter((x) => x.id !== id)) as T[]));
  return v;
}

/**
 * Nur die abgeschlossenen Trainings einer Liste – als DIESELBE (unveränderliche) Liste, solange sich kein abgeschlossenes
 * Training ändert. Abhaken im laufenden Training erzeugt zwar eine neue Gesamtliste, die abgeschlossenen Trainings sind
 * aber dieselben Objekte: Auswertungen, die nur abgeschlossene Trainings lesen (Rekorde, Verlauf einer Übung), werden dann
 * nicht über die ganze Historie neu berechnet. Gleich heißt: gleiche Objekte in gleicher Reihenfolge – jede Änderung an
 * einem abgeschlossenen Training erzeugt ein neues Objekt und damit eine neue Liste.
 */
const doneCache = new WeakMap<object, unknown[]>();
let lastDone: unknown[] | null = null;
export function doneOnly<T extends { status: string }>(list: T[]): T[] {
  // veränderliche Liste (z. B. Simulationen, die Trainings an Ort und Stelle ergänzen): nie über Aufrufe hinweg merken –
  // nur innerhalb eines Berechnungslaufs (dort ändern sich die Daten nicht)
  if (!isStable(list)) return scope ? memo('doneOnly', list, '', () => list.filter((s) => s.status === 'done')) : list.filter((s) => s.status === 'done');
  const hit = doneCache.get(list);
  if (hit) return hit as T[];
  const done = list.filter((s) => s.status === 'done');
  const prev = lastDone as T[] | null;
  const same = !!prev && prev.length === done.length && done.every((x, i) => x === prev[i]);
  const out = same ? prev! : (Object.freeze(done) as T[]);
  lastDone = out;
  doneCache.set(list, out);
  return out;
}
