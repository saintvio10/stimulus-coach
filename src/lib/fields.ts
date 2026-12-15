import type { AppData } from './types';

/**
 * Änderungszeitpunkte für Einstellungen, Profil, Übungsbibliothek und tageweise Angaben (Befund N3).
 *
 * Vorher galt für diese Bereiche beim Abgleich der „neuere Gesamtstand“ als Ganzes. Ein frisch eingerichtetes Gerät ist
 * immer neuer (jeder Start rechnet die Anpassung neu) und setzte so die Kontoeinstellungen auf Standardwerte zurück;
 * gelöschte Einträge kamen vom anderen Gerät zurück, und von zwei verschiedenen Änderungen auf zwei Geräten ging eine verloren.
 *
 * Jetzt hat jeder Eintrag einen eigenen Schlüssel (z. B. „settings.defaultMinutes“, „availability:2026-12-20“,
 * „exercise:leg-press“). Ein Zeitpunkt wird nur gesetzt, wenn sich der Wert tatsächlich ändert – eine Nutzerentscheidung
 * oder ein neues Rechenergebnis, nie ein unverändert übernommener Standardwert. Auch Löschen setzt einen Zeitpunkt.
 */
export type FieldTimes = Record<string, number>;

type Flat = Map<string, unknown>;
/** Bereiche mit einzelnen Feldern */
const OBJECTS = ['profile', 'settings', 'planOptions'] as const;
/** Bereiche mit Einträgen je Schlüssel */
const MAPS = ['availability', 'checkIns', 'volumeAdjust', 'planLog', 'weekTargets'] as const;
/**
 * Automatisch berechnet (keine Nutzerentscheidung): bekommen keinen Änderungszeitpunkt. Beim Abgleich gilt der Wert des
 * Stands mit mehr abgeschlossenen Trainings (er beruht auf mehr Daten) – sonst würde ein frisch eingerichtetes Gerät seine
 * aus leerer Historie berechneten Werte (z. B. Volumenanpassung „Standard“, die 7 Tage lang nicht neu berechnet wird)
 * über die gelernten Werte des Kontos legen. Bei gleicher Datenlage der neuere Stand.
 */
const DERIVED = new Set<string>(['volumeAdjust', 'weekTargets']);
/** gerätebezogen, nie abgeglichen */
const LOCAL_SETTINGS = new Set(['supabase']);

/** alle verfolgten Einträge eines Bereichs (Teilmenge per `only`, sonst alle) */
function flatten(d: Partial<AppData>, only?: Set<string>): Flat {
  const out: Flat = new Map();
  const want = (s: string) => !only || only.has(s);
  for (const o of OBJECTS) {
    if (!want(o)) continue;
    for (const [k, v] of Object.entries((d[o] ?? {}) as Record<string, unknown>)) if (!(o === 'settings' && LOCAL_SETTINGS.has(k))) out.set(`${o}.${k}`, v);
  }
  for (const m of MAPS) {
    if (!want(m)) continue;
    for (const [k, v] of Object.entries((d[m] ?? {}) as Record<string, unknown>)) out.set(`${m}:${k}`, v);
  }
  if (want('exercises')) for (const e of d.exercises ?? []) out.set(`exercise:${e.id}`, e);
  if (want('awayDays')) for (const x of d.awayDays ?? []) out.set(`away:${x}`, true);
  if (want('trash')) for (const t of d.trash ?? []) out.set(`trash:${t.session.id}`, t);
  // Tagesangaben der Ernährung (Schlaf, „Tag vollständig“) – Einträge und Kreatin haben eigene Zeitpunkte
  if (want('nutrition'))
    for (const [day, n] of Object.entries(d.nutrition ?? {})) {
      if (n.sleep != null) out.set(`daySleep:${day}`, n.sleep);
      if (n.complete) out.set(`dayComplete:${day}`, true);
    }
  return out;
}
const SECTIONS = [...OBJECTS, ...MAPS, 'exercises', 'awayDays', 'trash', 'nutrition'] as const;
const sectionOf = (key: string) =>
  key.startsWith('exercise:') ? 'exercises' : key.startsWith('away:') ? 'awayDays' : key.startsWith('trash:') ? 'trash' : key.startsWith('day') ? 'nutrition' : key.split(/[.:]/)[0];

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Zeitpunkte für alle Einträge setzen, die sich von prev zu next geändert haben (inkl. gelöschter).
 * Streng steigend je Eintrag. Nur Bereiche, deren Objekt sich geändert hat, werden verglichen (schnell).
 */
export function stampFields(prev: Partial<AppData>, next: Partial<AppData>, now: number): FieldTimes | null {
  const changed = new Set<string>(SECTIONS.filter((s) => !DERIVED.has(s) && prev[s as keyof AppData] !== next[s as keyof AppData]));
  if (!changed.size) return null;
  const a = flatten(prev, changed);
  const b = flatten(next, changed);
  const old = prev.fieldAt ?? {};
  let out: FieldTimes | null = null;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (same(a.get(k), b.get(k))) continue;
    out ??= { ...old };
    out[k] = Math.max(now, (old[k] ?? 0) + 1);
  }
  return out;
}

/**
 * Pro Eintrag entscheiden. Regeln (siehe Befund N3):
 * 1. beide Seiten mit Zeitpunkt → der spätere gilt
 * 2. nur eine Seite mit Zeitpunkt → sie gilt gegenüber einem Standardwert/fehlenden Eintrag; gegenüber einem echten Wert
 *    ohne Zeitpunkt (ältere App-Version) nur, wenn sie jünger ist als dessen Gesamtstand
 * 3. keine Seite mit Zeitpunkt (ältere Daten) → ein vom Standard abweichender Wert schlägt den Standardwert,
 *    sonst der neuere Gesamtstand (bisheriges Verhalten)
 * Gleichstände: fester Inhaltsvergleich – beide Geräte kommen zum selben Ergebnis.
 */
export function mergeFields(local: AppData, remote: AppData, defaults: AppData): { picked: Map<string, unknown>; fieldAt: FieldTimes } {
  const A = flatten(local);
  const B = flatten(remote);
  const D = flatten(defaults);
  const ta = local.fieldAt ?? {};
  const tb = remote.fieldAt ?? {};
  const ua = local.updatedAt ?? 0;
  const ub = remote.updatedAt ?? 0;
  const isDefault = (k: string, v: unknown) => v === undefined || same(v, D.get(k));
  const done = (d: AppData) => (d.sessions ?? []).filter((x) => x.status === 'done').length;
  const na = done(local);
  const nb = done(remote);
  const picked = new Map<string, unknown>();
  const fieldAt: FieldTimes = {};
  // feste (sortierte) Reihenfolge: das Ergebnis ist auch als Text auf beiden Geräten gleich
  for (const k of [...new Set([...A.keys(), ...B.keys(), ...Object.keys(ta), ...Object.keys(tb)])].sort()) {
    const va = A.get(k);
    const vb = B.get(k);
    const xa = ta[k];
    const xb = tb[k];
    let useA: boolean;
    if (same(va, vb)) useA = true;
    else if (DERIVED.has(sectionOf(k))) useA = na !== nb ? na > nb : ua !== ub ? ua > ub : JSON.stringify(va ?? null) >= JSON.stringify(vb ?? null);
    else if (xa != null && xb != null) useA = xa !== xb ? xa > xb : JSON.stringify(va ?? null) >= JSON.stringify(vb ?? null);
    else if (xa != null) useA = isDefault(k, vb) || xa > ub;
    else if (xb != null) useA = !(isDefault(k, va) || xb > ua);
    else if (isDefault(k, va) !== isDefault(k, vb)) useA = !isDefault(k, va);
    else useA = ua !== ub ? ua > ub : JSON.stringify(va ?? null) >= JSON.stringify(vb ?? null);
    const v = useA ? va : vb;
    if (v !== undefined) picked.set(k, v);
    const t = Math.max(xa ?? 0, xb ?? 0);
    if (t && !DERIVED.has(sectionOf(k))) fieldAt[k] = t;
  }
  return { picked, fieldAt };
}

/** Ergebnis von mergeFields in die Datenbereiche zurückschreiben (Reihenfolge: wie im neueren Gesamtstand, Neues danach) */
export function applyFields(d: AppData, picked: Map<string, unknown>, order: AppData, other: AppData) {
  const get = (k: string) => picked.get(k);
  for (const o of OBJECTS) {
    const base = { ...(order[o] as unknown as Record<string, unknown>), ...(d[o] as unknown as Record<string, unknown>) };
    for (const k of Object.keys(base)) if (!(o === 'settings' && LOCAL_SETTINGS.has(k)) && !picked.has(`${o}.${k}`)) delete base[k];
    for (const [k, v] of picked) if (k.startsWith(`${o}.`)) base[k.slice(o.length + 1)] = structuredClone(v);
    (d as unknown as Record<string, unknown>)[o] = base;
  }
  for (const m of MAPS) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of picked) if (k.startsWith(`${m}:`)) out[k.slice(m.length + 1)] = structuredClone(v);
    (d as unknown as Record<string, unknown>)[m] = out;
  }
  const ids = [...new Set([...(order.exercises ?? []).map((e) => e.id), ...(other.exercises ?? []).map((e) => e.id)])];
  d.exercises = ids.filter((id) => picked.has(`exercise:${id}`)).map((id) => structuredClone(get(`exercise:${id}`)) as AppData['exercises'][number]);
  d.awayDays = [...picked.keys()].filter((k) => k.startsWith('away:')).map((k) => k.slice(5)).sort();
  d.trash = [...picked.entries()]
    .filter(([k]) => k.startsWith('trash:'))
    .map(([, v]) => structuredClone(v) as NonNullable<AppData['trash']>[number])
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
}

export const fieldSection = sectionOf;

/** alle verfolgten Schlüssel eines Stands (für „auf allen Geräten löschen“: jeder bisherige Eintrag gilt als zurückgesetzt) */
export function fieldKeys(d: Partial<AppData>): string[] {
  return [...flatten(d).keys()].filter((k) => !DERIVED.has(sectionOf(k)));
}
