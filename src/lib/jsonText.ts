/**
 * Text (JSON) eines Objekts, für unveränderliche (eingefrorene) Objekte zwischengespeichert. Gemeinsam genutzt vom Speichern
 * (store.ts: Gesamtstand aus Teilstücken) und vom Abgleich (merge.ts: unveränderte Trainings ohne Neuberechnung erkennen).
 * Für veränderliche Objekte wird jedes Mal neu umgewandelt – so kann nie ein veralteter Text geliefert werden.
 */
const cache = new WeakMap<object, string>();
export function jsonText(o: object): string {
  const hit = cache.get(o);
  if (hit !== undefined) return hit;
  const s = JSON.stringify(o);
  if (Object.isFrozen(o)) cache.set(o, s);
  return s;
}
/** Text vorab ablegen (nur für unveränderliche Objekte, siehe store.ts) */
export function rememberText(o: object, s: string) {
  if (Object.isFrozen(o)) cache.set(o, s);
}
