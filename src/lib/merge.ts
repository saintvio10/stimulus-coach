import type { AppData, BodyEntry, Session, SessionExercise, SetLog } from './types';
import { applyFields, mergeFields } from './fields';
import { jsonText } from './jsonText';

/** Standardwerte (vom Store bereitgestellt) – um übernommene Standardwerte von echten Entscheidungen zu unterscheiden */
let defaultsFn: (() => AppData) | null = null;
export function setMergeDefaults(fn: () => AppData) {
  defaultsFn = fn;
}

/** Abweichung zwischen vorhandenem und importiertem Stand desselben Satzes bzw. derselben Messung */
export interface MergeConflict {
  kind: 'set' | 'body';
  /** z. B. „7.12. · Dip-Maschine · Satz 1“ */
  label: string;
  local: string;
  incoming: string;
  /** welcher Stand gewählt wurde: per Änderungszeitpunkt, per Entscheidung – oder noch offen ('ask') */
  pick: 'local' | 'incoming' | 'ask';
  /** per Änderungszeitpunkt eindeutig entschieden */
  auto: boolean;
}
/** Umgang mit Abweichungen ohne Änderungszeitpunkt (ältere Backups) */
export type ConflictPolicy = 'ask' | 'incoming' | 'local';

export interface MergeReport {
  totalSessions: number;
  added: number;
  updated: number;
  skipped: number;
  activeImported: 'none' | 'active' | 'closed';
  body: number;
  checkIns: number;
  nutritionDays: number;
  exercises: number;
  conflicts: MergeConflict[];
}

const SET_KEYS = ['weight', 'reps', 'rir', 'failure', 'repsL', 'repsR'] as const;
const setDiffers = (a: SetLog, b: SetLog) => SET_KEYS.some((k) => (a[k] ?? null) !== (b[k] ?? null));
const setTxt = (x: SetLog) =>
  `${x.weight != null && x.weight > 0 ? `${String(x.weight).replace('.', ',')} kg × ` : ''}${x.repsL != null && x.repsR != null && x.repsL !== x.repsR ? `L ${x.repsL} / R ${x.repsR}` : x.reps ?? '–'}${x.failure ? ' · MV' : x.rir != null ? ` · RIR ${x.rir}` : ''}`;
const BODY_KEYS = ['weight', 'arm', 'chest', 'waist'] as const;
const bodyDiffers = (a: BodyEntry, b: BodyEntry) => BODY_KEYS.some((k) => b[k] != null && (a[k] ?? null) !== b[k]);
const bodyTxt = (x: BodyEntry) =>
  BODY_KEYS.filter((k) => x[k] != null)
    .map((k) => `${k === 'weight' ? '' : k === 'arm' ? 'Arm ' : k === 'chest' ? 'Brust ' : 'Taille '}${String(x[k]).replace('.', ',')} ${k === 'weight' ? 'kg' : 'cm'}`)
    .join(' · ') || '–';
const shortDate = (k: string) => `${Number(k.slice(8))}.${Number(k.slice(5, 7))}.`;

/** Welcher Stand gilt? Mit Änderungszeitpunkten der neuere; ohne entscheidet die Vorgabe (oder es bleibt offen). */
function decide(lt: number | undefined, it: number | undefined, policy: ConflictPolicy): { pick: MergeConflict['pick']; auto: boolean } {
  if (lt != null && it != null && lt !== it) return { pick: it > lt ? 'incoming' : 'local', auto: true };
  if (it != null && lt == null) return { pick: 'incoming', auto: true };
  if (lt != null && it == null) return { pick: 'local', auto: true };
  return { pick: policy, auto: false };
}

const doneSets = (s: Session) => s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
/**
 * Führt einen Export (auch aus älteren App-Versionen) mit den lokalen Daten zusammen.
 * Lokale Einstellungen, Profil und gelernte Werte bleiben erhalten; Trainings, Körperdaten,
 * Check-ins, Ernährung und eigene Übungen werden ergänzt – nichts wird gelöscht.
 */
export function mergeData(local: AppData, incoming: AppData, policy: ConflictPolicy = 'ask'): { data: AppData; report: MergeReport } {
  const d: AppData = structuredClone(local);
  const report: MergeReport = {
    totalSessions: incoming.sessions?.length ?? 0,
    added: 0,
    updated: 0,
    skipped: 0,
    activeImported: 'none',
    body: 0,
    checkIns: 0,
    nutritionDays: 0,
    exercises: 0,
    conflicts: [],
  };
  const exName = new Map([...(local.exercises ?? []), ...(incoming.exercises ?? [])].map((e) => [e.id, e.name]));

  // Eigene Übungen ergänzen, damit importierte Trainings zuordenbar bleiben
  for (const ex of incoming.exercises ?? []) {
    if (!d.exercises.some((x) => x.id === ex.id)) {
      d.exercises.push(ex);
      report.exercises++;
    }
  }

  const localActive = d.sessions.find((s) => s.status === 'active');
  for (const inc of incoming.sessions ?? []) {
    const sameId = d.sessions.findIndex((s) => s.id === inc.id);
    let s: Session = structuredClone(inc);

    // Laufendes Training aus dem Import
    if (s.status === 'active') {
      if ((!localActive || localActive.id === s.id) && sameId < 0) report.activeImported = 'active';
      else if (localActive && localActive.id !== s.id) {
        if (!doneSets(s)) {
          report.skipped++;
          continue;
        }
        // lokal läuft schon ein Training → importiertes als abgeschlossen übernehmen (nur erledigte Sätze)
        s = { ...s, status: 'done', endedAt: s.endedAt ?? s.startedAt + 60 * 60_000 };
        s.exercises = s.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length || e.skipped);
        report.activeImported = 'closed';
      }
    }

    if (sameId >= 0) {
      const cur = d.sessions[sameId];
      if (cur.status === 'active' && s.status === 'done') {
        d.sessions[sameId] = s;
        report.updated++;
        continue;
      }
      // Satz für Satz: neue Sätze/Übungen ergänzen, geänderte Werte (Korrekturen) erkennen – gleiche Satzanzahl verbirgt nichts
      let changed = false;
      for (const ie of s.exercises) {
        const ce = cur.exercises.find((e) => e.uid === ie.uid);
        const incDone = ie.sets.filter((x) => x.done);
        if (!ce) {
          if (incDone.length) {
            cur.exercises.push(structuredClone({ ...ie, sets: cur.status === 'done' ? incDone : ie.sets }));
            changed = true;
          }
          continue;
        }
        incDone.forEach((is) => {
          const i = ce.sets.findIndex((x) => x.id === is.id);
          if (i < 0) {
            ce.sets.push(structuredClone(is));
            changed = true;
            return;
          }
          const cs = ce.sets[i];
          if (!cs.done) {
            ce.sets[i] = structuredClone(is);
            changed = true;
            return;
          }
          if (!setDiffers(cs, is)) return;
          const { pick, auto } = decide(cs.editedAt, is.editedAt, policy);
          report.conflicts.push({ kind: 'set', label: `${shortDate(cur.date)} · ${exName.get(ce.exerciseId) ?? ce.exerciseId} · Satz ${ce.sets.filter((x) => x.done).indexOf(cs) + 1}`, local: setTxt(cs), incoming: setTxt(is), pick, auto });
          if (pick === 'incoming') {
            ce.sets[i] = structuredClone(is);
            changed = true;
          }
        });
      }
      if (s.rpe != null && s.rpe !== cur.rpe && (cur.rpe == null || (s.rpeAt ?? 0) > (cur.rpeAt ?? 0))) {
        cur.rpe = s.rpe;
        cur.rpeAt = s.rpeAt;
        changed = true;
      }
      if (changed) report.updated++;
      else report.skipped++;
    } else {
      // andere Kennung = eigenständiges Training, auch bei gleicher Startzeit (keine Ähnlichkeitsregel, Befund N4b)
      d.sessions.push(s);
      report.added++;
    }
  }
  d.sessions.sort((a, b) => a.startedAt - b.startedAt);

  for (const b of incoming.body ?? []) {
    const cur = d.body.find((x) => x.id === b.id) ?? d.body.find((x) => x.date === b.date);
    if (!cur) {
      d.body.push(b);
      report.body++;
      continue;
    }
    if (!bodyDiffers(cur, b)) continue;
    const { pick, auto } = decide(cur.editedAt, b.editedAt, policy);
    report.conflicts.push({ kind: 'body', label: `${shortDate(cur.date)} · Körperdaten`, local: bodyTxt(cur), incoming: bodyTxt(b), pick, auto });
    if (pick === 'incoming') {
      for (const k of BODY_KEYS) if (b[k] != null) cur[k] = b[k];
      cur.editedAt = b.editedAt ?? Date.now();
      report.body++;
    }
  }
  d.body.sort((a, b) => (a.date < b.date ? -1 : 1));
  const latestW = [...d.body].reverse().find((b) => b.weight)?.weight;
  if (latestW) d.profile.weight = latestW;

  for (const [k, v] of Object.entries(incoming.checkIns ?? {}))
    if (!d.checkIns[k]) {
      d.checkIns[k] = v;
      report.checkIns++;
    }
  for (const [k, v] of Object.entries(incoming.nutrition ?? {}))
    if (!d.nutrition[k]) {
      d.nutrition[k] = v;
      report.nutritionDays++;
    }
  for (const [k, v] of Object.entries(incoming.availability ?? {})) if (!d.availability[k]) d.availability[k] = v;
  d.awayDays = [...new Set([...(d.awayDays ?? []), ...(incoming.awayDays ?? [])])];
  d.activities ??= [];
  for (const a of incoming.activities ?? []) if (!d.activities.some((x) => x.id === a.id)) d.activities.push(a);
  d.trips ??= [];
  for (const t of incoming.trips ?? []) if (!d.trips.some((x) => x.id === t.id)) d.trips.push(t);
  d.foods ??= [];
  for (const f of incoming.foods ?? []) if (!d.foods.some((x) => x.id === f.id || (f.barcode && x.barcode === f.barcode))) d.foods.push(f);

  d.updatedAt = Date.now();
  return { data: d, report };
}

/** Liest einen Export-Text (aktuelles oder älteres Format) */
export function parseExport(text: string): AppData {
  const parsed = JSON.parse(text.trim());
  const d = (parsed?.data ?? parsed?.state ?? parsed) as AppData;
  if (!d || typeof d !== 'object' || !Array.isArray(d.sessions)) throw new Error('Kein gültiger Stimulus-Export');
  return d;
}

// ───────────────────────── Geräte-Sync: Zusammenführen pro Datensatz ─────────────────────────

/**
 * Löschmarken: id → Zeitpunkt. Positiv = gelöscht am …, negativ = Löschung zurückgenommen am … („Rückgängig“).
 * Es gilt jeweils der spätere Vorgang. Löschmarken verfallen nicht: ein Gerät, das beliebig lange offline war, kann
 * Gelöschtes nicht wieder einspielen (gemessen: ca. 50 Marken bzw. 2 KB pro Jahr regelmäßiger Nutzung).
 */
export type Tombstones = Record<string, number>;
/** gelöscht (und nicht zurückgenommen)? */
export const isDeleted = (tomb: Tombstones, id: string) => (tomb[id] ?? 0) > 0;
/** zwei Löschmarken-Listen vereinigen: je Kennung der spätere Vorgang */
export function mergeTombstones(...lists: (Tombstones | undefined)[]): Tombstones {
  const out: Tombstones = {};
  for (const t of lists)
    for (const [k, v] of Object.entries(t ?? {})) {
      const cur = out[k];
      if (cur === undefined || Math.abs(v) > Math.abs(cur) || (Math.abs(v) === Math.abs(cur) && v > cur)) out[k] = v;
    }
  return out;
}

/** letzter Zeitpunkt, an dem ein Satz erledigt, korrigiert oder das Abhaken zurückgenommen wurde */
const setTime = (x: SetLog) => Math.max(x.doneAt ?? 0, x.editedAt ?? 0);
const lastActivity = (s: Session) => Math.max(s.endedAt ?? 0, s.startedAt, ...s.exercises.flatMap((e) => e.sets.map(setTime)));
/** Änderungszeitpunkt eines Trainings bzw. einer Übung (ältere Daten ohne Zeitpunkt: letzter erledigter/korrigierter Satz) */
const sessionTime = (s: Session) => Math.max(s.modifiedAt ?? 0, lastActivity(s));
const exerciseTime = (e: SessionExercise) => Math.max(e.modifiedAt ?? 0, ...e.sets.map(setTime));

/**
 * Welche von zwei Fassungen ist neuer? Zuerst der Änderungszeitpunkt, bei Gleichstand (z. B. ältere Daten ohne Zeitpunkt)
 * der neuere Gesamtstand, zuletzt ein fester Vergleich des Inhalts. Das Ergebnis hängt nicht davon ab, welches Gerät
 * zusammenführt – beide Geräte kommen so zum selben Stand (kein gegenseitiges Überschreiben).
 */
function newerFirst<T>(a: T, b: T, ta: number, tb: number, ua: number, ub: number): [T, T, boolean] {
  if (ta !== tb) return ta > tb ? [a, b, true] : [b, a, false];
  if (ua !== ub) return ua > ub ? [a, b, true] : [b, a, false];
  return JSON.stringify(a) >= JSON.stringify(b) ? [a, b, true] : [b, a, false];
}

/**
 * Feldgenauer Abgleich (Abschnitt 12.5): Felder, die fachlich zusammengehören, bleiben eine Gruppe und werden nur
 * gemeinsam übernommen – sonst entstünden Kombinationen, die nie eingegeben wurden (z. B. Gewicht von Gerät A mit den
 * Wiederholungen von Gerät B = falscher Bestwert). Unabhängige Gruppen (Notizen, Bewertung, Entscheidung …) werden je
 * Gruppe nach ihrem eigenen Änderungszeitpunkt zusammengeführt.
 *
 * Satz:    Leistung + Abschluss (Gewicht, Wdh., L/R, RIR, Versagen, Seitenmodus, erledigt, Zeitpunkte, Satzziel) = EINE Gruppe
 *          (wie bisher nach setTime); Satznotiz eigene Gruppe (noteAt). Geplante Werte offener Sätze: planAt – zählt nie
 *          gegen „erledigt“ (ein erledigter Satz kann nicht durch eine spätere Planänderung „unerledigt“ werden).
 * Übung:   Aufbau „s“ (Übung, Bereich, Ziel-RIR, Satzliste, ausgelassen …) entscheidet die Grundlage; eigene Gruppen siehe
 *          EX_GROUPS. Wurde die Übung auf einem Gerät getauscht, werden erledigte Sätze der anderen Übung nie in die neue
 *          übernommen, sondern als eigene Übung erhalten (keine Leistung unter falscher Übung).
 * Training: Notizen und Reihenfolge der Übungen je eigene Gruppe; Bewertung (rpeAt) und Auswahl (pickAt) wie bisher.
 *
 * Fassungen ohne `fa` (ältere App-Versionen, alte Daten) verwenden den bisherigen Gesamtzeitpunkt – Verhalten wie zuvor.
 * Gleichstände entscheidet die feste Grundlage (newerFirst), daher kommen beide Geräte zum selben Ergebnis.
 */
export const EX_GROUPS: Record<string, (keyof SessionExercise)[]> = {
  note: ['note'],
  fb: ['feedback'],
  warm: ['warmup'],
  dec: ['decision', 'declineReason', 'excluded'],
  live: ['liveDismissed'],
  rest: ['restSec'],
};
/** Felder, die nicht zum Aufbau „s“ einer Übung gehören */
const EX_NOT_STRUCT = new Set<string>(['sets', 'gone', 'modifiedAt', 'fa', 'uid', ...Object.values(EX_GROUPS).flat()]);
export const exStructure = (e: SessionExercise) =>
  JSON.stringify([Object.keys(e).filter((k) => !EX_NOT_STRUCT.has(k) && (e as unknown as Record<string, unknown>)[k] !== undefined).sort().map((k) => [k, (e as unknown as Record<string, unknown>)[k]]), e.sets.map((x) => x.id)]);
/** geplante Werte eines offenen Satzes */
export const PLAN_KEYS = ['weight', 'reps', 'repsL', 'repsR', 'rir', 'rirSet', 'failure', 'sides'] as const;
export const SESSION_GROUPS: Record<string, (keyof Session)[]> = { notes: ['notes'] };

/** Satz nach seiner letzten Bearbeitung (Abhaken, Korrektur, Notiz) gelöscht (Löschmarke)? Spätere Bearbeitung gilt. */
const deletedAfter = (x: SetLog, tomb: Tombstones) => isDeleted(tomb, x.id) && tomb[x.id] >= Math.max(setTime(x), x.noteAt ?? 0);
const maxStamps = (a?: Record<string, number>, b?: Record<string, number>) => {
  if (!a && !b) return undefined;
  const out: Record<string, number> = {};
  for (const k of [...Object.keys(a ?? {}), ...Object.keys(b ?? {})].sort()) out[k] = Math.max(a?.[k] ?? 0, b?.[k] ?? 0);
  return out;
};
const sortStamps = (o: Record<string, number>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const copyKeys = <T extends object>(to: T, from: T, keys: readonly (keyof T)[]) => {
  for (const k of keys) {
    if (from[k] === undefined) delete to[k];
    else to[k] = structuredClone(from[k]);
  }
};

/** zwei Fassungen desselben Satzes (n = Fassung der Grundlage) */
function mergeSet(n: SetLog, o: SetLog, awareN: boolean, awareO: boolean): SetLog {
  let takeO: boolean;
  if (!n.done && !o.done) {
    // beide offen: zuletzt geplante bzw. zuletzt zurückgenommene Fassung
    takeO = Math.max(o.editedAt ?? 0, o.planAt ?? 0) > Math.max(n.editedAt ?? 0, n.planAt ?? 0);
  } else {
    const to = setTime(o);
    const tn = setTime(n);
    // zuletzt abgehakt/korrigiert/zurückgenommen – ohne Zeitpunkte (ältere Daten) schlägt „erledigt“ „offen“
    takeO = to > tn || (to === tn && to === 0 && o.done && !n.done);
  }
  const out = structuredClone(takeO ? o : n);
  const nk = awareN ? n.noteAt ?? 0 : setTime(n);
  const ok = awareO ? o.noteAt ?? 0 : setTime(o);
  const noteFrom = ok > nk ? o : nk > ok ? n : takeO ? o : n;
  copyKeys(out, noteFrom, ['note', 'noteAt']);
  return out;
}

/**
 * Zwei Fassungen derselben Übung: Grundlage ist die mit dem neueren Aufbau. Pro Satz siehe mergeSet; erledigte Sätze der
 * anderen Fassung gehen nie verloren – außer sie wurden danach ausdrücklich gelöscht. Feldgruppen je eigener Zeitpunkt.
 */
/**
 * Reihenfolge aus zwei Fassungen zusammensetzen, ohne dass das Ergebnis davon abhängt, welche Fassung Grundlage ist:
 * jede Fassung gibt ihre Reihenfolge als Vorgabe; Elemente ohne Vorgabe untereinander nach Kennung. Mit `primary`
 * (jüngere Umstellung) zählen von der anderen Fassung nur Vorgaben für Elemente, die in `primary` fehlen.
 */
export function mergeOrder(a: string[], b: string[], primary?: 'a' | 'b'): string[] {
  const items = [...new Set([...a, ...b])];
  const pred = new Map(items.map((x) => [x, new Set<string>()]));
  const addSeq = (seq: string[], only?: Set<string>) => {
    for (let i = 1; i < seq.length; i++) if (!only || only.has(seq[i]) || only.has(seq[i - 1])) pred.get(seq[i])!.add(seq[i - 1]);
  };
  if (primary === 'a') (addSeq(a), addSeq(b, new Set(b.filter((x) => !a.includes(x)))));
  else if (primary === 'b') (addSeq(b), addSeq(a, new Set(a.filter((x) => !b.includes(x)))));
  else (addSeq(a), addSeq(b));
  const out: string[] = [];
  const placed = new Set<string>();
  while (out.length < items.length) {
    const rest = items.filter((x) => !placed.has(x));
    const ready = rest.filter((x) => [...pred.get(x)!].every((p) => placed.has(p)));
    const next = (ready.length ? ready : rest).sort()[0];
    out.push(next);
    placed.add(next);
  }
  return out;
}

const touchSet = (x: SetLog) => Math.max(setTime(x), x.noteAt ?? 0, x.planAt ?? 0);
const exTouch = (e: SessionExercise) => Math.max(e.modifiedAt ?? 0, ...Object.values(e.fa ?? {}), ...e.sets.map(touchSet), ...(e.gone ?? []).map(touchSet));
/** Entfernt-Vermerke vereinigen: je Kennung der spätere Vorgang (positiv = entfernt, negativ = wieder hinzugefügt) */
const mergeRemovals = (a?: Record<string, number>, b?: Record<string, number>) => mergeTombstones(a, b);
const removed = (rm: Record<string, number>, id: string, touch: number) => (rm[id] ?? 0) > 0 && rm[id] >= touch;
const byIdSorted = <T extends { id: string }>(xs: T[]) => [...xs].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

/**
 * Bisherige Regel für Fassungen ohne Feldzeitpunkte (ältere App-Versionen): Grundlage = zuletzt geänderte Übung;
 * pro Satz die zuletzt abgehakte/korrigierte Fassung; erledigte Sätze der älteren Fassung gehen nie verloren.
 */
function mergeExerciseLegacy(newer: SessionExercise, older: SessionExercise, tomb: Tombstones, awareN: boolean, awareO: boolean): SessionExercise {
  const out: SessionExercise = structuredClone(newer);
  out.sets = out.sets.filter((x) => !deletedAfter(x, tomb));
  if (newer === older) return out;
  for (const os of older.sets) {
    const i = out.sets.findIndex((x) => x.id === os.id);
    if (i < 0) {
      if (os.done && !deletedAfter(os, tomb) && !newer.sets.some((x) => x.id === os.id)) out.sets.push(structuredClone(os));
      continue;
    }
    out.sets[i] = mergeSet(out.sets[i], os, awareN, awareO);
  }
  mergeGroups(out, newer, older, awareN, awareO);
  return out;
}

/** Feldgruppen der Übung je eigenem Zeitpunkt; Zeitpunkte und Änderungszeit vereinigen */
function mergeGroups(out: SessionExercise, newer: SessionExercise, older: SessionExercise, awareN: boolean, awareO: boolean) {
  for (const [g, keys] of Object.entries(EX_GROUPS)) {
    const kn = awareN ? newer.fa?.[g] ?? 0 : exerciseTime(newer);
    const ko = awareO ? older.fa?.[g] ?? 0 : exerciseTime(older);
    if (ko > kn) copyKeys(out, older, keys);
  }
  const fa = maxStamps(newer.fa, older.fa);
  if (fa) out.fa = fa;
  const m = Math.max(newer.modifiedAt ?? 0, older.modifiedAt ?? 0);
  if (m) out.modifiedAt = m;
}

/**
 * Mit Feldzeitpunkten: alle Fassungen eines Satzes (sichtbar oder während des Trainings entfernt) werden je Kennung
 * zusammengeführt; sichtbar ist das Ergebnis, wenn es nicht nach seiner letzten Bearbeitung entfernt wurde. Erledigtes
 * wird nur per Löschmarke entfernt. So hängt das Ergebnis nicht von der Reihenfolge der Abgleiche ab.
 */
function mergeExerciseAware(newer: SessionExercise, older: SessionExercise | undefined, tomb: Tombstones, rm: Record<string, number>): SessionExercise {
  const out: SessionExercise = structuredClone(newer);
  const versions = new Map<string, SetLog>();
  for (const x of [...newer.sets, ...(older?.sets ?? []), ...byIdSorted([...(newer.gone ?? []), ...(older?.gone ?? [])])]) {
    const cur = versions.get(x.id);
    versions.set(x.id, cur ? mergeSet(cur, x, true, true) : structuredClone(x));
  }
  const order = mergeOrder(newer.sets.map((x) => x.id), (older?.sets ?? []).map((x) => x.id));
  for (const id of [...versions.keys()].sort()) if (!order.includes(id)) order.push(id);
  const sets: SetLog[] = [];
  const gone: SetLog[] = [];
  for (const id of order) {
    const x = versions.get(id)!;
    if (deletedAfter(x, tomb)) continue;
    if (!x.done && removed(rm, id, touchSet(x))) gone.push(x);
    else sets.push(x);
  }
  out.sets = sets;
  delete out.gone;
  if (gone.length) out.gone = byIdSorted(gone);
  if (older) mergeGroups(out, newer, older, true, true);
  return out;
}

/** feste Schlüsselreihenfolge (Ergebnis unabhängig davon, welche Fassung Grundlage war – auch für JSON-Vergleiche) */
const sortKeys = <T extends object>(o: T): T => Object.fromEntries(Object.keys(o).sort().map((k) => [k, (o as Record<string, unknown>)[k]])) as T;
const canonEx = (e: SessionExercise): SessionExercise => sortKeys({ ...e, sets: e.sets.map((x) => sortKeys(x)), ...(e.gone ? { gone: e.gone.map((x) => sortKeys(x)) } : {}) });
const canonSession = (s: Session): Session => sortKeys({ ...s, exercises: s.exercises.map(canonEx), ...(s.gone ? { gone: s.gone.map(canonEx) } : {}) });

/** Aufbau-Zeitpunkt einer Übung: mit Feldzeitpunkten „s“, sonst (ältere Fassung) der bisherige Gesamtzeitpunkt */
const structTime = (e: SessionExercise, aware: boolean) => (aware ? e.fa?.s ?? 0 : exerciseTime(e));

/**
 * Zwei Stände derselben Einheit zusammenführen. Grundlage: die zuletzt geänderte Fassung (Trainingsfelder); Übungen je
 * Kennung, Übungen, die nur ein Gerät hinzugefügt hat, bleiben erhalten; Notizen und Reihenfolge je eigener Zeitpunkt.
 * ua/ub = Zeitpunkt des jeweiligen Gesamtstands (nur bei gleichem Änderungszeitpunkt).
 */
function mergeSession(a: Session, b: Session, ua: number, ub: number, tomb: Tombstones): Session {
  // inhaltlich gleich (gleicher Text) und keine Löschmarke für einen seiner Sätze: nichts zusammenzuführen – häufigster
  // Fall beim Abgleich (alle unveränderten Trainings). Mit Löschmarke: normaler Weg (gelöschter Satz wird entfernt)
  if ((a === b || jsonText(a) === jsonText(b)) && !a.exercises.some((e) => e.sets.some((x) => isDeleted(tomb, x.id)))) return a;
  const [base, other, aIsBase] = newerFirst(a, b, sessionTime(a), sessionTime(b), ua, ub);
  const [uBase, uOther] = aIsBase ? [ua, ub] : [ub, ua];
  const awB = !!base.fa;
  const awO = !!other.fa;
  const aware = awB && awO;
  const out: Session = structuredClone(base);
  const rm = aware ? mergeRemovals(base.rm, other.rm) : {};
  const splits: { ex: SessionExercise; aware: boolean; keepEmpty: boolean }[] = [];
  // alle Fassungen je Übung: sichtbar und (mit Feldzeitpunkten) während des Trainings entfernt
  const all = (s: Session, withGone: boolean) => [...s.exercises, ...(withGone ? [...(s.gone ?? [])].sort((x, y) => (x.uid < y.uid ? -1 : 1)) : [])];
  const vb = new Map(all(base, aware).map((e) => [e.uid, e]));
  const vo = new Map(all(other, aware).map((e) => [e.uid, e]));
  const uids: string[] = [];
  for (const e of [...all(base, aware), ...all(other, aware)]) if (!uids.includes(e.uid)) uids.push(e.uid);
  const merged: SessionExercise[] = [];
  for (const uid of uids) {
    const be = vb.get(uid);
    const oe = vo.get(uid);
    if (!be || !oe) {
      const only = (be ?? oe)!;
      const aw = be ? awB : awO;
      merged.push(aware ? mergeExerciseAware(only, undefined, tomb, rm) : mergeExerciseLegacy(only, only, tomb, aw, aw));
      continue;
    }
    const [ne, oldE, beIsNewer] = newerFirst(be, oe, structTime(be, awB), structTime(oe, awO), uBase, uOther);
    const [awN, awOld] = beIsNewer ? [awB, awO] : [awO, awB];
    if (ne.exerciseId !== oldE.exerciseId) {
      // gleiche Kennung, andere Übung (Tausch in einer älteren App-Version): erledigte Sätze der anderen Übung bleiben bei
      // IHRER Übung (eigener Eintrag) – nie Leistung unter falscher Übung
      const done = oldE.sets.filter((x) => x.done && !deletedAfter(x, tomb));
      splits.push({ ex: { ...structuredClone(oldE), uid: `${oldE.uid}~${oldE.exerciseId}`, sets: done.map((x) => ({ ...structuredClone(x), id: `${x.id}~${oldE.exerciseId}` })) }, aware: awOld, keepEmpty: done.length > 0 });
      merged.push(aware ? mergeExerciseAware(ne, undefined, tomb, rm) : mergeExerciseLegacy(ne, ne, tomb, awN, awN));
      continue;
    }
    merged.push(aware ? mergeExerciseAware(ne, oldE, tomb, rm) : mergeExerciseLegacy(ne, oldE, tomb, awN, awOld));
  }
  for (const { ex: sp, aware: aw, keepEmpty } of splits) {
    const i = merged.findIndex((e) => e.uid === sp.uid);
    if (i < 0) {
      if (keepEmpty) merged.push(mergeExerciseLegacy(sp, sp, tomb, aw, aw));
      continue;
    }
    const cur = merged[i];
    const [n2, o2, curIsNewer] = newerFirst(cur, sp, structTime(cur, aware), structTime(sp, aw), 0, 0);
    merged[i] = curIsNewer ? mergeExerciseLegacy(n2, o2, tomb, aware, aw) : mergeExerciseLegacy(n2, o2, tomb, aw, aware);
  }
  // abgespaltener Eintrag (Kennung~Übung), dessen Platz inzwischen wieder dieselbe Übung belegt: zurückführen
  for (const e of [...merged]) {
    if (e.uid.includes('~')) continue;
    const j = merged.findIndex((x) => x.uid === `${e.uid}~${e.exerciseId}`);
    if (j < 0) continue;
    const sp = merged[j];
    const back: SessionExercise = { ...structuredClone(sp), uid: e.uid, sets: sp.sets.map((x) => ({ ...structuredClone(x), id: x.id.slice(0, x.id.lastIndexOf('~')) })) };
    const [n3, o3] = newerFirst(e, back, structTime(e, aware), structTime(back, aware), 0, 0);
    merged[merged.indexOf(e)] = mergeExerciseLegacy(n3, o3, tomb, aware, aware);
    merged.splice(merged.indexOf(sp), 1);
  }
  // sichtbar oder (während des Trainings) entfernt: Übung ohne erledigten Satz, nach ihrer letzten Änderung entfernt
  const visible = merged.filter((e) => !(aware && !e.sets.some((x) => x.done) && removed(rm, e.uid, exTouch(e))));
  const goneEx = merged.filter((e) => !visible.includes(e));
  out.exercises = visible;
  // Reihenfolge der Übungen: aus beiden Fassungen; nach einer Umstellung gilt die Fassung mit der jüngeren Umstellung
  const ko = awO ? other.fa?.order ?? 0 : 0;
  const kb = awB ? base.fa?.order ?? 0 : 0;
  if (aware) {
    const seq = mergeOrder(base.exercises.map((e) => e.uid), other.exercises.map((e) => e.uid), ko > kb ? 'b' : kb > ko ? 'a' : undefined);
    const pos = new Map(seq.map((u, i) => [u, i]));
    out.exercises = [...out.exercises].sort((x, y) => (pos.get(x.uid) ?? 1e9) - (pos.get(y.uid) ?? 1e9) || (x.uid < y.uid ? -1 : 1));
  } else if (ko > kb) {
    const pos = new Map(other.exercises.map((e, i) => [e.uid, i]));
    const cur = out.exercises.map((e, i) => [e, i] as const);
    cur.sort(([x, i], [y, j]) => (pos.get(x.uid) ?? 1e9 + i) - (pos.get(y.uid) ?? 1e9 + j));
    out.exercises = cur.map(([e]) => e);
  }
  for (const [g, keys] of Object.entries(SESSION_GROUPS)) {
    const k1 = awB ? base.fa?.[g] ?? 0 : sessionTime(base);
    const k2 = awO ? other.fa?.[g] ?? 0 : sessionTime(other);
    if (k2 > k1) copyKeys(out, other, keys);
  }
  // zuletzt gewählte Übung (Bedienzustand)
  if ((other.pickAt ?? 0) > (base.pickAt ?? 0)) copyKeys(out, other, ['pickUid', 'pickAt']);
  const fa = maxStamps(base.fa, other.fa);
  if (fa) out.fa = fa;
  out.modifiedAt = Math.max(a.modifiedAt ?? 0, b.modifiedAt ?? 0) || undefined;
  if (out.modifiedAt === undefined) delete out.modifiedAt;
  // Bewertung „Wie war's?“: die zuletzt abgegebene gilt
  const rated = [base, other].filter((x) => x.rpe != null).sort((x, y) => (y.rpeAt ?? 0) - (x.rpeAt ?? 0))[0];
  if (rated) {
    out.rpe = rated.rpe;
    out.rpeAt = rated.rpeAt;
  }
  delete out.rm;
  delete out.gone;
  if (a.status === 'done' || b.status === 'done') {
    out.status = 'done';
    out.endedAt = Math.max(a.endedAt ?? 0, b.endedAt ?? 0) || out.endedAt;
    // abgeschlossene Einheiten enthalten nur erledigte Sätze; Entferntes wird nicht mehr mitgeführt
    out.exercises.forEach((e) => {
      e.sets = e.sets.filter((x) => x.done);
      delete e.gone;
    });
    out.exercises = out.exercises.filter((e) => e.sets.length || e.skipped);
  } else if (aware) {
    if (Object.keys(rm).length) out.rm = sortStamps(rm);
    if (goneEx.length) out.gone = [...goneEx].sort((x, y) => (x.uid < y.uid ? -1 : 1));
  }
  return canonSession(out);
}

/**
 * Führt den lokalen Stand mit dem Serverstand zusammen – ohne Datenverlust und ohne Duplikate:
 * • Trainings, Körperdaten, Aktivitäten, Mahlzeiten: Vereinigung per ID; Gelöschtes (Tombstone) bleibt gelöscht
 * • gleiche Einheit auf zwei Geräten: Satz für Satz zusammengeführt
 * • zwei verschiedene laufende Trainings: das zuletzt aktive läuft weiter, das andere wird mit seinen erledigten Sätzen abgeschlossen
 * • Einstellungen/Profil/Übungen (keine Einzel-Zeitstempel): der neuere Gesamtstand gewinnt; Sync-Zugangsdaten bleiben lokal
 * Uhrzeitabweichungen zwischen Geräten können dadurch nur die Einstellungen betreffen, nie Trainingsdaten löschen.
 */
export function syncMerge(local: AppData, remote: AppData, now = Date.now()): AppData {
  const newer = (remote.updatedAt ?? 0) > (local.updatedAt ?? 0) ? remote : local;
  // flache Kopie: alle Bereiche, die unten zusammengeführt werden, werden ersetzt (nicht an Ort und Stelle verändert); die
  // übrigen bleiben unverändert geteilt (Eingaben werden nie verändert) – vorher wurde der ganze Stand tief kopiert
  const d: AppData = { ...newer };
  d.settings = { ...structuredClone(newer.settings), supabase: { ...local.settings.supabase } };
  void now;
  const tomb = mergeTombstones(local.deleted, remote.deleted);
  d.deleted = tomb;
  const alive = (id: string) => !isDeleted(tomb, id);

  const older = newer === remote ? local : remote;
  // Einstellungen, Profil, Planoptionen, Übungsbibliothek, Verfügbarkeit, Check-ins, „ohne Gym“, Anpassungen, Verlauf,
  // Papierkorb: je Eintrag die jüngste echte Entscheidung (Befund N3) – nicht mehr der neuere Gesamtstand als Ganzes
  const { picked, fieldAt } = mergeFields(local, remote, defaultsFn ? defaultsFn() : ({} as AppData));
  // Reihenfolge der Übungsbibliothek: wie im neueren Stand; bei gleichem Zeitpunkt fest nach Inhalt (gleiches Ergebnis auf beiden Geräten)
  const ua = local.updatedAt ?? 0;
  const ub = remote.updatedAt ?? 0;
  const orderFirst = ua !== ub ? newer : JSON.stringify(local.exercises ?? []) >= JSON.stringify(remote.exercises ?? []) ? local : remote;
  applyFields(d, picked, orderFirst, orderFirst === local ? remote : local);
  d.settings = { ...d.settings, supabase: { ...local.settings.supabase } };
  d.fieldAt = fieldAt;
  // Beispielmodus ist gerätebezogen
  d.demoMode = local.demoMode;
  d.demoBackup = local.demoBackup;

  // Trainings
  const byId = new Map<string, Session>();
  for (const s of local.sessions ?? []) if (alive(s.id)) byId.set(s.id, s);
  for (const s of remote.sessions ?? []) {
    if (!alive(s.id)) continue;
    const cur = byId.get(s.id);
    byId.set(s.id, cur ? mergeSession(cur, s, local.updatedAt ?? 0, remote.updatedAt ?? 0, tomb) : s);
  }
  let sessions = [...byId.values()];
  // Duplikate mit anderer ID (gleicher Tag, Start < 1 min auseinander) – z. B. doppelter Import
  // (feste Reihenfolge auch bei gleicher Startzeit: Ergebnis unabhängig davon, welches Gerät zusammenführt)
  const byStart = (a: Session, b: Session) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  sessions.sort(byStart);
  // Keine Löschung nach Ähnlichkeit oder Inhaltsgleichheit: zwei Trainings sind nur dann dasselbe, wenn sie dieselbe Kennung
  // haben (oben zusammengeführt). Zwei inhaltsgleiche echte Trainings bleiben beide erhalten (Befund N4b).
  // höchstens ein laufendes Training
  // zweites laufendes Training wird unten verändert → vorher kopieren (Eingaben bleiben unverändert)
  sessions = sessions.map((s) => (s.status === 'active' ? structuredClone(s) : s));
  const active = sessions.filter((s) => s.status === 'active').sort((a, b) => lastActivity(b) - lastActivity(a));
  for (const s of active.slice(1)) {
    if (!doneSets(s)) {
      // noch nichts abgehakt: nicht still verwerfen, sondern in den Papierkorb (eingetragene Werte bleiben wiederherstellbar)
      sessions = sessions.filter((x) => x.id !== s.id);
      const trash = (d.trash ?? []).filter((t) => t.session.id !== s.id);
      d.trash = [{ session: structuredClone(s), at: lastActivity(s) }, ...trash].sort((a, b) => b.at - a.at || (a.session.id < b.session.id ? -1 : 1)).slice(0, 20);
      continue;
    }
    s.status = 'done';
    s.endedAt = lastActivity(s);
    s.exercises = s.exercises.map((e) => ({ ...e, sets: e.sets.filter((x) => x.done) })).filter((e) => e.sets.length || e.skipped);
  }
  d.sessions = sessions.sort(byStart);

  // Körperdaten: per ID; gleicher Tag mit anderer ID → Eintrag des neueren Stands
  const body = new Map<string, AppData['body'][number]>();
  for (const b of [...(older.body ?? []), ...(newer.body ?? [])]) {
    if (!alive(b.id)) continue;
    for (const [k, v] of body) if (v.date === b.date && k !== b.id) body.delete(k);
    body.set(b.id, structuredClone(b));
  }
  d.body = [...body.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  // Aktivitäten
  const acts = new Map<string, NonNullable<AppData['activities']>[number]>();
  for (const a of [...(older.activities ?? []), ...(newer.activities ?? [])]) if (alive(a.id)) acts.set(a.id, structuredClone(a));
  d.activities = [...acts.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const trips = new Map<string, NonNullable<AppData['trips']>[number]>();
  for (const t of [...(older.trips ?? []), ...(newer.trips ?? [])]) if (alive(t.id)) trips.set(t.id, structuredClone(t));
  d.trips = [...trips.values()].sort((a, b) => (a.from < b.from ? -1 : 1));
  // eigene Lebensmittel: Vereinigung per ID, bei gleicher ID gilt der zuletzt genutzte Stand
  const foods = new Map<string, NonNullable<AppData['foods']>[number]>();
  for (const f of [...(older.foods ?? []), ...(newer.foods ?? [])]) {
    if (!alive(f.id)) continue;
    const cur = foods.get(f.id);
    if (!cur || f.lastUsed >= cur.lastUsed) foods.set(f.id, structuredClone(f));
  }
  d.foods = [...foods.values()];

  // Ernährung: Einträge je Tag vereinigen. Gleiche Kennung → die zuletzt bearbeitete Fassung (editedAt), ohne Zeitstempel
  // die des neueren Stands (vorher gewann die ältere – eine Korrektur am neueren Gerät ging verloren).
  d.nutrition = {};
  for (const src of [older.nutrition ?? {}, newer.nutrition ?? {}])
    for (const [day, n] of Object.entries(src)) {
      const cur = d.nutrition[day];
      const entries = cur ? [...cur.entries] : [];
      for (const e of n.entries) {
        if (!alive(e.id)) continue;
        const i = entries.findIndex((x) => x.id === e.id);
        if (i < 0) entries.push(structuredClone(e));
        else if ((e.editedAt ?? 0) >= (entries[i].editedAt ?? 0)) entries[i] = structuredClone(e);
      }
      // Kreatin: zuletzt gesetzter Wert; ältere Daten ohne Zeitpunkt: ein Haken geht nicht verloren
      const creatine = !cur
        ? n.creatine
        : cur.creatineAt != null && n.creatineAt != null
          ? n.creatineAt >= cur.creatineAt
            ? n.creatine
            : cur.creatine
          : cur.creatineAt != null
            ? cur.creatine
            : n.creatineAt != null
              ? n.creatine
              : cur.creatine || n.creatine;
      const creatineAt = Math.max(cur?.creatineAt ?? 0, n.creatineAt ?? 0) || undefined;
      // Schlaf und „Tag vollständig“: je Tag die jüngste Entscheidung (auch Zurücksetzen), siehe fields.ts
      const sleep = picked.get(`daySleep:${day}`) as number | undefined;
      const complete = picked.get(`dayComplete:${day}`) as boolean | undefined;
      d.nutrition[day] = { entries, creatine, ...(creatineAt ? { creatineAt } : {}), ...(sleep != null ? { sleep } : {}), ...(complete ? { complete } : {}) };
    }

  // „ohne Gym“ nur an Tagen mit Zeit (Check-ins, Verfügbarkeit, „ohne Gym“: oben je Tag entschieden)
  d.awayDays = (d.awayDays ?? []).filter((x) => (d.availability[x] ?? 'yes') === 'yes');
  d.timer = local.timer ?? null; // Pausentimer ist gerätebezogen
  d.updatedAt = Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0);
  return d;
}

/** Inhaltlich gleich? (für „muss hochgeladen werden?“) */
export function sameContent(a: AppData, b: AppData): boolean {
  const strip = (x: AppData) => JSON.stringify({ ...x, updatedAt: 0, timer: null, settings: { ...x.settings, supabase: null } });
  return strip(a) === strip(b);
}
