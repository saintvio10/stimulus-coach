import { applyCalorieChange, autoCalorieChange } from '../engine/stats';
import { create } from 'zustand';
import { persist, type PersistStorage, type StateStorage } from 'zustand/middleware';
import { current, freeze, isDraft, produce } from 'immer';
import { createStore, get as idbGet, set as idbSet, del as idbDel, keys as idbKeys, promisifyRequest, type UseStore } from 'idb-keyval';
import { EX_GROUPS, PLAN_KEYS, SESSION_GROUPS, exStructure, mergeTombstones, setMergeDefaults, syncMerge } from './merge';
import { assemble, decodeJournal, decompose, depth3Text, encodeJournal, persistJSON, type Journal } from './records';
import { stampFields } from './fields';
import { entryFrom, recipeItem, upsertFood } from './foods';
import type { Activity, AppData, Availability, BodyEntry, CheckIn, Exercise, FoodEntry, Session, SessionExercise, SetLog, Trip, FoodItem } from './types';
import { DEFAULT_EXERCISES } from '../data/exercises';
import { LEGACY_CUES, cueHash } from '../data/legacyCues';
import { DEFAULT_PRIORITIES } from './muscles';
import { addDays, dateKey, endOfWeek, uid } from './utils';
import { optimalSetsFor, type PlannedSession } from '../engine/planner';
import { calibrateTime, computeVolumeAdjust } from '../engine/adapt';
import { adviseExercise } from '../engine/progression';
import { exerciseStyle, styleTarget } from '../engine/style';
import { clearDemo } from './demo';
import { prunePlanLog, slimPlan, type PlanLogEntry } from '../engine/planHistory';
import { reportDamaged, reportLoadFailed, reportRecovered, reportSave } from './saveStatus';

const DATA_VERSION = 5;
/** Geräte mit 2,5-kg-Stufen aus der Angabe vom 28.11. – nur Migration bestehender Daten, kein Standard für neue Profile */
const LEG_25 = ['leg-extension', 'seated-leg-curl', 'leg-press'];
/** Pausenzeiten vor Version 2 – werden nur ersetzt, wenn sie unverändert vom Standard sind */
/** Standard-Pausenzeiten früherer Versionen – nur unveränderte Werte werden auf den neuen Standard gesetzt */
const REST_V1: Record<string, number> = {"preacher-curl": 90, "hammer-curl": 90, "bayesian-curl": 90, "db-curl": 90, "overhead-ext": 90, "pushdown": 75, "dip-machine": 120, "incline-press": 150, "chest-press": 150, "butterfly": 90, "lat-pulldown": 120, "chest-supported-row": 120, "cable-row": 120, "cable-lateral": 75, "db-lateral": 75, "reverse-cable-fly": 75, "shoulder-press": 150, "leg-press": 180, "seated-leg-curl": 90, "leg-extension": 90, "rdl": 180, "calf-raise": 60, "cable-crunch": 60, "ab-machine": 60, "reverse-butterfly": 75};
const REST_V2: Record<string, number> = {"preacher-curl": 90, "hammer-curl": 90, "bayesian-curl": 90, "db-curl": 90, "overhead-ext": 90, "pushdown": 90, "dip-machine": 150, "incline-press": 180, "chest-press": 180, "butterfly": 120, "lat-pulldown": 150, "chest-supported-row": 150, "cable-row": 150, "cable-lateral": 90, "db-lateral": 90, "reverse-cable-fly": 90, "shoulder-press": 150, "leg-press": 180, "seated-leg-curl": 120, "leg-extension": 120, "rdl": 180, "calf-raise": 90, "cable-crunch": 75, "ab-machine": 75, "reverse-butterfly": 90};

export function defaultData(): AppData {
  return {
    version: DATA_VERSION,
    // Neutrale Startwerte – keine persönlichen Daten. Alles Persönliche lernt die App aus deinen Eingaben.
    profile: {
      name: '',
      age: 30,
      weight: 75,
      height: 175,
      experience: 'intermediate',
      gym: '',
      goal: 'Maximaler Muskelaufbau',
      priorities: [...DEFAULT_PRIORITIES],
      // Start: alle Muskelgruppen gleich wichtig – Schwerpunkte setzt du selbst im Profil
      priorityTies: DEFAULT_PRIORITIES.slice(1),
    },
    settings: {
      preferredDays: [1, 3, 5],
      sessionsPerWeek: 3,
      maxSessionsPerWeek: 4,
      maxConsecutive: 3,
      defaultMinutes: 60,
      autoMinutes: true,
      orderMode: 'priority',
      autoSuperset: true,
      homeDumbbell: 10,
      homeDumbbellSet: true,
      homeDumbbellCount: 1,
      homeBottleCount: 2,
      homeBottle: 1,
      dumbbellWeights: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42.5, 45, 47.5, 50],
      cableStep: 2.5,
      machineStep: 5,
      plateStep: 5,
      barbellStep: 2.5,
      sound: true,
      vibrate: true,
      defaultMv: true,
      notifications: false,
      nutritionEnabled: true,
      onboarded: false,
      timeFactor: 1,
      timeSamples: 0,
      // allgemeine Startschätzung (~75 kg, leichter Überschuss, 1,8 g/kg Protein) – wird über den Gewichtstrend angepasst
      targets: { kcalMin: 2500, kcalMax: 2700, protein: 135, creatine: 5, sleepMin: 7, sleepMax: 9 },
      supabase: { url: '', anonKey: '', autoSync: false },
    },
    exercises: DEFAULT_EXERCISES.map((e) => ({ ...e })),
    sessions: [],
    availability: {},
    planOptions: { uncertain: false, weekCap: null, todayMinutes: null },
    checkIns: {},
    body: [],
    nutrition: {},
    timer: null,
    volumeAdjust: {},
    activities: [],
    awayDays: [],
    trips: [],
    foods: [],
    updatedAt: Date.now(),
  };
}

// ───────────── IndexedDB-Speicher mit LocalStorage-Fallback ─────────────
// iOS verliert die IndexedDB-Verbindung gelegentlich, wenn die App im Hintergrund war („Connection to Indexed Database
// server lost“) – danach scheitert jeder Zugriff bis zum Neuladen. Deshalb: bei Fehler einmal frisch verbinden und erneut versuchen.
let kv: UseStore | undefined;
async function withIdb<T>(op: (s?: UseStore) => Promise<T>): Promise<T> {
  try {
    return await op(kv);
  } catch {
    kv = createStore('keyval-store', 'keyval');
    return await op(kv);
  }
}

const MAIN = 'stimulus-data';
const SNAP_PREFIX = 'stimulus-snap-';
const SNAP_KEEP = 7;
/** Laden ist gescheitert → nichts schreiben (sonst würde ein leerer Stand die echten Daten überschreiben) */
let readFailed = false;
let lastSnapDay = '';

type Persisted = { state: Partial<AppData>; version?: number };

// ───── Revisionsnummer des gespeicherten Gesamtstands ─────
// Jeder gespeicherte Stand erhält eine streng steigende Nummer – auch über Neustarts und Tabs hinweg (beim Laden wird mit
// der höchsten vorhandenen weitergezählt). Liegen zwei Stände vor (Datensätze in IndexedDB, Journal in LocalStorage oder
// eine Kopie im alten Format), entscheidet die Nummer, welcher neuer ist – nicht die Art des Speichers.
let rev = 0;
/** Die Nummer steht am Ende des gespeicherten Texts: {"state":…,"version":5,"rev":123} (ältere Versionen: ohne) */
const REV_TAIL = /,"rev":(\d+)\}$/;
export const revOf = (x: string | null | undefined): number | null => {
  const m = x ? REV_TAIL.exec(x.slice(-32)) : null;
  return m ? Number(m[1]) : null;
};
const withRev = (value: string, r: number) => {
  const base = REV_TAIL.test(value.slice(-32)) ? value.replace(REV_TAIL, '}') : value;
  return base.endsWith('}') ? `${base.slice(0, -1)},"rev":${r}}` : base;
};
const readable = (x: string | null): x is string => {
  if (!x) return false;
  try {
    return !!(JSON.parse(x) as Persisted)?.state;
  } catch {
    return false;
  }
};
/** Laden läuft: Schreibversuche bis dahin würden nur den leeren Anfangsstand speichern (das Laden ersetzt ihn ohnehin) */
let loadingMain = false;
/** Schreibrecht (mehrere Tabs, siehe tabLock.ts): standardmäßig erlaubt, bis eine andere Instanz übernimmt */
let writeGate: () => boolean = () => true;
const canWrite = () => writeGate();
export function setWriteGate(fn: () => boolean) {
  writeGate = fn;
}
/** aktuelle Revision (für Tabs: höchste gesehene Nummer übernehmen, damit Nummern über Instanzen hinweg steigen) */
export function noteRevision(r: number | null) {
  if (r != null && r > rev) rev = r;
}
/** zuletzt geschriebene Revision (klein, synchron lesbar) – ein veralteter Tab erkennt daran, dass er nicht mehr schreiben darf */
export const REV_KEY = 'stimulus-rev';
const IDB_REV = 'stimulus-data-rev';
/** Revision der Einzeldatensätze – eigener Vermerk, denn ältere App-Versionen schreiben IDB_REV für ihr altes Format mit */
const REC_REV = 'stimulus-rec-rev';
const storedRev = () => {
  try {
    return Number(localStorage.getItem(REV_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
};
/** veraltete Instanz erkannt (ein anderer Tab hat inzwischen neuer geschrieben) – Rückmeldung an die Tab-Sperre */
let onStale: () => void = () => {};
export function setStaleHandler(fn: () => void) {
  onStale = fn;
}

// ───── Einzeldatensätze in IndexedDB + Änderungsjournal in LocalStorage (Stufe 3, siehe records.ts) ─────
/** Präfix der Datensätze in IndexedDB */
const REC = 'sr:';
/** Änderungsjournal in LocalStorage */
export const JOURNAL_KEY = 'stimulus-journal';
/** Vermerk „Stand bestätigt“ (Revision) – eine andere, schreibende Instanz führt einen verspätet angekommenen Stand zusammen */
export const COMMIT_KEY = 'stimulus-committed';
/** Übergabe: Stand einer abgelösten Instanz, der in IndexedDB nicht mehr ankam (IndexedDB-Text + Signal in LocalStorage) */
const HANDOVER = 'stimulus-handover';
export const HANDOVER_SIGNAL = 'stimulus-handover-at';
/** zuletzt beim Laden übernommene Übergabe – wird beim nächsten bestätigten Speichern entfernt (nur, wenn unverändert) */
let handoverSeen: string | null = null;
const recRange = () =>
  (typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.bound(REC, REC + '￿') : { lower: REC, upper: REC + '￿' }) as IDBKeyRange;

/** in IndexedDB bestätigter Inhalt (Schlüssel ohne Präfix → Text) und seine Revision */
let confirmed = new Map<string, string>();
let confirmedRev = 0;
/** Bestätigter Inhalt unbekannt (IndexedDB beim Laden nicht lesbar): beim nächsten Schreiben verwaiste Datensätze entfernen */
let sweepNeeded = false;
/** nach dem Laden einmal gleiche Texte durch die eigenen ersetzen (danach genügt der schnelle Vergleich gleicher Texte) */
let canonical = true;
/** Schlüssel des gerade laufenden IndexedDB-Schreibvorgangs (können dort schon geändert sein, bevor er bestätigt ist) */
let running = new Set<string>();
/** zuletzt gespeicherter Stand dieser Instanz (Datensätze) */
let latest: { r: number; recs: Map<string, string>; lsOk: boolean; lsErr: string; journalFull: boolean } | null = null;
/** noch nicht in IndexedDB geschriebene Revision */
let pending: number | null = null;
/** IndexedDB-Schreiben zuletzt gescheitert → Journal enthält bis zur nächsten Bestätigung den ganzen Stand */
let idbBroken = false;
/** Daten im Format älterer Versionen (ein Gesamttext) vorhanden – nach der ersten bestätigten Speicherung entfernen */
const legacy = { idb: false, ls: false };
/**
 * Vollständige Ersatzkopie in LocalStorage – nur solange der Stand klein genug ist (sonst bliebe für das Journal kein Platz)
 * und nur im Leerlauf bzw. nach bestätigtem Speichern, nie bei jeder Eingabe. Sie wird ausschließlich verwendet, wenn
 * IndexedDB beim Start nicht lesbar ist, und nur, wenn sie nachweislich dem neuesten Stand entspricht.
 */
export const COPY_KEY = 'stimulus-copy';
const COPY_MAX = 2_000_000;
/** kleine Stände sofort kopieren (kostet kaum Zeit), größere verzögert im Leerlauf */
const COPY_NOW = 300_000;
let copyTimer: ReturnType<typeof setTimeout> | null = null;
/** Journal scheiterte an der Speichergrenze bei dieser Länge – größere Journale nicht erneut versuchen */
let lsTooBig = 0;
let lsQuotaMsg = '';

/** Lesen und Schreiben des Hauptstands nacheinander (ein Lesevorgang darf nie zwischen Berechnung und Schreiben fallen) */
let ioChain: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const p = ioChain.then(fn, fn);
  ioChain = p.catch(() => {});
  return p;
}

/** Datensätze, Revision und (falls vorhanden) Hauptstand im alten Format in EINER Lesetransaktion */
function idbReadMain(): Promise<{ recs: Map<string, string>; rev: number | null; anyRev: number; legacy: string | null; handover: string | null }> {
  kv ??= createStore('keyval-store', 'keyval');
  return kv('readonly', (os) => {
    const qk = os.getAllKeys(recRange());
    const qv = os.getAll(recRange());
    const qr = os.get(REC_REV);
    const qa = os.get(IDB_REV);
    const ql = os.get(MAIN);
    const qh = os.get(HANDOVER);
    return promisifyRequest(os.transaction).then(() => {
      const recs = new Map<string, string>();
      const ks = qk.result as IDBValidKey[];
      const vs = qv.result as unknown[];
      ks.forEach((k, i) => typeof vs[i] === 'string' && recs.set(String(k).slice(REC.length), vs[i] as string));
      const r = qr.result == null ? null : Number(qr.result) || 0;
      return { recs, rev: r, anyRev: Number(qa.result ?? 0) || 0, legacy: typeof ql.result === 'string' ? ql.result : null, handover: typeof qh.result === 'string' ? qh.result : null };
    });
  });
}

/**
 * Geänderte Datensätze schreiben – nur, wenn in IndexedDB keine gleich neue oder neuere Revision steht. Prüfung, Schreiben,
 * Löschen und neue Revision in EINER Transaktion: Entweder ist der neue Stand vollständig da oder gar nicht; ein später
 * Schreibvorgang eines alten (z. B. eingefrorenen) Tabs kann den neueren Stand nicht überschreiben.
 */
function idbCommit(puts: [string, string][], dels: string[], r: number, opts: { dropLegacy: boolean; keep?: Set<string>; dropHandover?: string | null }): Promise<boolean> {
  kv ??= createStore('keyval-store', 'keyval');
  return kv('readwrite', (os) =>
    new Promise<boolean>((res, rej) => {
      // neuer geschrieben – von dieser App (Datensätze) oder von einer älteren Version (altes Format)?
      const q = os.get(REC_REV);
      const qa = os.get(IDB_REV);
      qa.onsuccess = () => {
        if (Math.max(Number(q.result ?? -1) || 0, Number(qa.result ?? -1) || 0) >= r) return res(false);
        for (const [k, t] of puts) os.put(t, REC + k);
        for (const k of dels) os.delete(REC + k);
        if (opts.dropLegacy) os.delete(MAIN);
        // übernommene Übergabe entfernen – nur, wenn inzwischen keine neue hinzugekommen ist
        if (opts.dropHandover) {
          const qh = os.get(HANDOVER);
          qh.onsuccess = () => qh.result === opts.dropHandover && os.delete(HANDOVER);
        }
        os.put(r, REC_REV);
        os.put(r, IDB_REV);
        if (!opts.keep) return res(true);
        // Inhalt war unbekannt: alle nicht mehr verwendeten Datensätze entfernen
        const qk = os.getAllKeys(recRange());
        qk.onsuccess = () => {
          for (const k of qk.result as IDBValidKey[]) if (!opts.keep!.has(String(k).slice(REC.length))) os.delete(k);
          res(true);
        };
        qk.onerror = () => rej(qk.error);
      };
      qa.onerror = () => rej(qa.error);
    }).then((ok) => (ok ? promisifyRequest(os.transaction).then(() => ok) : ok)),
  );
}


export const MAIN_KEY = 'stimulus-data';
const STASH_KEY = 'stimulus-before-wipe';

/** alle lokalen Kopien und Sicherungsstände entfernen (Hauptstand wird danach neu geschrieben) */
export async function clearLocalCopies() {
  // noch ausstehenden Hauptstand verwerfen und laufenden Schreibvorgang abwarten – sonst könnte er danach einen
  // Sicherungspunkt mit den gelöschten Daten anlegen
  pending = null;
  await flushIdb();
  try {
    const keys = (await withIdb((s) => idbKeys(s))).map(String);
    for (const k of keys) if (k.startsWith(SNAP_PREFIX) || k === STASH_KEY || k === 'stimulus-real-backup') await withIdb((s) => idbDel(k, s));
  } catch {
    /* IndexedDB nicht verfügbar */
  }
  lastSnapDay = '';
}
/** Stand dieses Geräts zurücklegen (nicht hochladen), z. B. wenn auf einem anderen Gerät alles gelöscht wurde */
export async function stashLocal(json: string) {
  await withIdb((s) => idbSet(STASH_KEY, json, s));
}
export async function readStash(): Promise<string | null> {
  try {
    return (await withIdb((s) => idbGet<string>(STASH_KEY, s))) ?? null;
  } catch {
    return null;
  }
}
export async function dropStash() {
  try {
    await withIdb((s) => idbDel(STASH_KEY, s));
  } catch {
    /* ignore */
  }
}
const sessionsWithSets = (st: Partial<AppData>) => (st.sessions ?? []).filter((x) => x.exercises?.some((e) => e.sets?.some((y) => y.done))).length;

/**
 * Beide Speicher zusammenführen: Liegt in LocalStorage ein Stand, der nicht in IndexedDB angekommen ist (z. B. weil die
 * Verbindung während des Trainings verloren ging), gehen dessen Einträge nicht mehr verloren – Eintrag für Eintrag
 * zusammengeführt wie beim Abgleich zweier Geräte (nichts wird gelöscht, was nicht ausdrücklich gelöscht wurde).
 */
/** Hinweis „aus der Ersatzkopie wiederhergestellt“: was ist nur in b (LocalStorage), nicht in a (IndexedDB)? */
function countGained(pa: Partial<AppData>, merged: Partial<AppData>) {
  const ids = new Set((pa.sessions ?? []).map((x) => x.id));
  const gained = (merged.sessions ?? []).filter((x) => !ids.has(x.id) && x.exercises.some((e) => e.sets.some((y) => y.done))).length;
  const fids = new Set(Object.values(pa.nutrition ?? {}).flatMap((d) => (d.entries ?? []).map((e) => e.id)));
  const gainedFood = Object.values(merged.nutrition ?? {}).flatMap((d) => d.entries ?? []).filter((e) => !fids.has(e.id)).length;
  if (gained > 0 || gainedFood > 0) reportRecovered(Math.max(0, gained), Math.max(0, gainedFood));
}
function reportGained(a: string, b: string) {
  try {
    countGained((JSON.parse(a) as Persisted).state ?? {}, (JSON.parse(b) as Persisted).state ?? {});
  } catch {
    /* nur Hinweis */
  }
}

export function combine(a: string, b: string): string {
  try {
    const pa = JSON.parse(a) as Persisted;
    const pb = JSON.parse(b) as Persisted;
    if (!pa?.state) return b;
    if (!pb?.state) return a;
    const merged = syncMerge(migrate(pa.state), migrate(pb.state));
    // gezählt gegenüber der Hauptspeicherung (a = IndexedDB): was kommt nur dank der Ersatzkopie zurück?
    countGained(pa.state, merged);
    return JSON.stringify({ state: merged, version: Math.max(pa.version ?? 0, pb.version ?? 0) || DATA_VERSION });
  } catch {
    return a;
  }
}


export const idbStorage: StateStorage = {
  getItem: async (name) => {
    if (name !== MAIN) return readSide(name);
    loadingMain = true;
    try {
      return await readMain();
    } finally {
      loadingMain = false;
    }
  },
  setItem: async (name, value) => {
    if (name !== MAIN) return writeSide(name, value);
    if (readFailed) return reportSave(false, 'Gespeicherte Daten konnten nicht geladen werden – Schreiben gesperrt, damit nichts überschrieben wird.');
    // Gesamttext (Prüfstand, ältere Aufrufer): wie ein Speichern des Store-Stands behandeln
    let parsed: { state: Record<string, unknown> } & Record<string, unknown>;
    try {
      parsed = JSON.parse(value);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.state) return;
    delete parsed.rev;
    return writeMain(parsed);
  },
  removeItem: async (name) => {
    if (name === MAIN) {
      await flushIdb();
      try {
        await withLock(() =>
          withIdb(async () => {
            const r = Math.max(rev, confirmedRev) + 1;
            rev = r;
            await idbCommit([], [], r, { dropLegacy: true, keep: new Set() });
          }),
        );
      } catch {
        /* ignore */
      }
      confirmed = new Map();
      latest = null;
      for (const k of [MAIN, JOURNAL_KEY, COPY_KEY])
        try {
          localStorage.removeItem(k);
        } catch {
          /* ignore */
        }
      return;
    }
    try {
      await withIdb((s) => idbDel(name, s));
    } catch {
      /* ignore */
    }
    try {
      localStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
};

/**
 * Gespeicherter Hauptstand (neueste Revision aus IndexedDB, Journal bzw. altem Format); setzt die Revision dieser Instanz
 * darüber. Vorher werden eigene ausstehende Schreibvorgänge abgeschlossen – danach entspricht der bekannte bestätigte
 * Inhalt wieder genau IndexedDB.
 */
export async function readStoredMain(): Promise<string | null> {
  await flushIdb();
  return readMain();
}

const verifyJSON = () => {
  const o = (globalThis as unknown as { __verifyPersist?: boolean }).__verifyPersist;
  return o !== undefined ? !!o : !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
};
/** zuletzt geschriebener bzw. geladener Stand (Bereiche als Objekte – der Store ist unveränderlich, gleich = identisch) */
let lastPersisted: Record<string, unknown> | null = null;
/** nach dem Laden sofort schreiben (Journal noch nicht in IndexedDB, altes Format umzustellen, zusammengeführter Stand) */
let needsRewrite = false;
const persistedFields = (s: object) => Object.fromEntries(Object.entries(s).filter(([k, v]) => k !== 'hydrated' && typeof v !== 'function'));
const persistStorage: PersistStorage<Store> = {
  getItem: async (name) => {
    const str = await idbStorage.getItem(name);
    return str == null ? null : JSON.parse(str);
  },
  setItem: (name, value) => {
    // Daten unverändert (z. B. nur die Markierung „geladen“ gesetzt): nichts schreiben
    const st = value.state as unknown as Record<string, unknown>;
    if (lastPersisted && Object.keys(st).length === Object.keys(lastPersisted).length && Object.keys(st).every((k) => st[k] === lastPersisted![k])) return;
    lastPersisted = { ...st };
    if (name !== MAIN) return idbStorage.setItem(name, persistJSON(value));
    return writeMain(value as unknown as { state: Record<string, unknown> } & Record<string, unknown>);
  },
  removeItem: (name) => idbStorage.removeItem(name),
};

/** Nebenstände (Sicherungspunkte, zurückgelegter Stand): ein Text, IndexedDB, sonst LocalStorage */
async function readSide(name: string): Promise<string | null> {
  try {
    const v = await withIdb((s) => idbGet<string>(name, s));
    if (v != null) return v;
  } catch {
    /* LocalStorage versuchen */
  }
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
async function writeSide(name: string, value: string): Promise<void> {
  let idbErr = '';
  try {
    await withIdb((s) => idbSet(name, value, s));
    return;
  } catch (e) {
    idbErr = (e as Error)?.message ?? String(e);
  }
  try {
    localStorage.setItem(name, value);
  } catch (e) {
    throw new Error(`IndexedDB: ${idbErr || '–'} · LocalStorage: ${(e as Error)?.message ?? String(e)}`);
  }
}

/** Hauptstand im alten Format (ein Text in IndexedDB, Ersatzkopie in LocalStorage) – Regeln wie bisher */
function readLegacy(fromIdb: string | null, fromLs: string | null): string | null {
  const ri = revOf(fromIdb);
  const rl = revOf(fromLs);
  if (fromIdb && fromLs && fromIdb !== fromLs) {
    if (ri != null && rl != null && ri !== rl) {
      // höhere Revision = späterer Gesamtstand derselben Geräte-Historie → gilt vollständig (inkl. Löschungen)
      const [newer, older] = rl > ri ? [fromLs, fromIdb] : [fromIdb, fromLs];
      if (!readable(newer)) return older;
      if (newer === fromLs) reportGained(fromIdb, fromLs);
      return newer;
    }
    // Reihenfolge nicht belegbar – gleiche Nummer mit anderem Inhalt (z. B. zwei gleichzeitig geöffnete Tabs) oder eine
    // Kopie ohne Nummer (ältere App-Version): pro Datensatz zusammenführen, damit nichts verloren geht. Nur eine aktuelle
    // Ersatzkopie einbeziehen (neuer oder höchstens 14 Tage älter) – ein uralter Stand könnte sonst längst gelöschte Einträge zurückbringen
    const at = (x: string) => {
      try {
        return (JSON.parse(x) as Persisted).state?.updatedAt ?? 0;
      } catch {
        return 0;
      }
    };
    if (at(fromLs) >= at(fromIdb) - 14 * 86_400_000) return combine(fromIdb, fromLs);
  }
  return fromIdb ?? fromLs;
}

/**
 * Hauptstand laden: Datensätze aus IndexedDB, darüber das Journal (falls neuer), sonst bzw. zusätzlich Daten im alten
 * Format. Setzt den bekannten bestätigten Inhalt neu (= was jetzt in IndexedDB steht).
 */
async function readMain(): Promise<string | null> {
  let recs: Map<string, string> | null = null;
  let idbRev: number | null = null;
  let anyRev = 0;
  let handover: string | null = null;
  let legacyIdb: string | null = null;
  let idbFailed = false;
  try {
    const x = await withLock(() => withIdb(() => idbReadMain()));
    recs = x.recs;
    idbRev = x.rev;
    anyRev = x.anyRev;
    legacyIdb = x.legacy;
    handover = x.handover;
  } catch {
    idbFailed = true;
  }
  let journal: Journal | null = null;
  let legacyLs: string | null = null;
  try {
    journal = decodeJournal(localStorage.getItem(JOURNAL_KEY));
    legacyLs = localStorage.getItem(MAIN);
  } catch {
    /* LocalStorage nicht verfügbar */
  }
  const iRev = idbRev ?? 0;
  const hasRecs = !!recs?.has('h');
  // Journal gilt, wenn es neuer ist als IndexedDB und auf einem dort vorhandenen Stand aufbaut (oder den ganzen Stand enthält)
  const useJournal = !!journal && journal.rev > iRev && (journal.full || (hasRecs && journal.base <= iRev));
  const view = new Map(recs ?? []);
  if (useJournal) {
    for (const [k, t] of journal!.put) view.set(k, t);
    for (const k of journal!.del) view.delete(k);
  }
  let text: string | null = null;
  let r = 0;
  let inconsistent = false;
  try {
    text = assemble((k) => view.get(k));
    r = useJournal ? journal!.rev : iRev;
  } catch {
    inconsistent = true;
    // Journal unbrauchbar → IndexedDB allein
    if (useJournal && recs)
      try {
        text = assemble((k) => recs!.get(k));
        r = iRev;
        inconsistent = false;
      } catch {
        text = null;
      }
  }

  // bestätigter Inhalt = IndexedDB, wie eben gelesen
  confirmed = idbFailed ? new Map() : (recs ?? new Map());
  confirmedRev = iRev;
  sweepNeeded = idbFailed;
  canonical = false;
  idbBroken = idbFailed;
  running = new Set();
  latest = null;
  pending = null;
  legacy.idb = !!legacyIdb;
  legacy.ls = !!legacyLs;
  rev = Math.max(rev, iRev, anyRev, journal?.rev ?? 0, revOf(legacyIdb) ?? 0, revOf(legacyLs) ?? 0, storedRev());

  let repaired = false;
  if (text === null && inconsistent && !idbFailed) {
    // Datensätze unvollständig (beschädigt): lesbare Datensätze mit dem letzten Wiederherstellungspunkt zusammenführen –
    // nichts wird verworfen, was einer der beiden Stände enthält; danach wird der Speicher vollständig neu geschrieben
    let partial: string | null = null;
    let missing = 0;
    try {
      partial = assemble((k) => {
        const t = view.get(k);
        if (t === undefined) missing++;
        return t;
      }, true);
    } catch {
      partial = null;
    }
    const snap = await newestSnapshot();
    const base = partial ?? snap;
    if (base) {
      text = partial && snap ? combine(partial, snap) : base;
      r = iRev;
      sweepNeeded = true;
      inconsistent = false;
      repaired = true;
      reportDamaged(Math.max(1, missing), !!snap);
    }
  }
  // Übergabe einer abgelösten Instanz (ihr letzter Stand kam nicht mehr in IndexedDB an): zusammenführen, nichts verwerfen
  handoverSeen = null;
  if (readable(handover)) {
    handoverSeen = handover;
    if (text !== null) {
      text = combine(text, handover!);
      repaired = true;
    }
  }
  if (text !== null) {
    // Daten im alten Format neben den Datensätzen: Rest der Umstellung (nicht neuer → nur entfernen) oder später von einer
    // älteren App-Version geschrieben (neuer bzw. ohne Nummer → zusammenführen, nichts geht verloren)
    for (const old of [legacyIdb, legacyLs]) {
      if (!readable(old)) continue;
      const lr = revOf(old);
      if (lr === null || lr > r) text = combine(text, old);
    }
    needsRewrite = useJournal || repaired || legacy.idb || legacy.ls;
    return withRev(text, rev);
  }
  if (inconsistent && !legacyIdb && !legacyLs) {
    // Datensätze unvollständig und nichts anderes vorhanden: NICHT als „leer“ behandeln – sonst würde Schreiben alles überschreiben
    readFailed = true;
    reportLoadFailed();
    return null;
  }
  if (idbFailed) {
    // IndexedDB nicht lesbar: vollständige Ersatzkopie (+ Journal auf genau ihrem Stand) – nur wenn das nachweislich der
    // neueste gespeicherte Stand ist; ein älterer Stand dürfte später nie neuere Daten in IndexedDB überschreiben
    let copy: Journal | null = null;
    try {
      copy = decodeJournal(localStorage.getItem(COPY_KEY));
    } catch {
      /* ignore */
    }
    if (copy?.full) {
      const v = new Map(copy.put);
      let cr = copy.rev;
      if (journal && journal.rev > copy.rev && journal.base === copy.rev) {
        for (const [k, t] of journal.put) v.set(k, t);
        for (const k of journal.del) v.delete(k);
        cr = journal.rev;
      }
      let t: string | null = null;
      try {
        t = assemble((k) => v.get(k));
      } catch {
        t = null;
      }
      if (t !== null && cr >= storedRev()) {
        needsRewrite = true;
        return withRev(t, rev);
      }
    }
    if (!legacyLs) {
      // weder IndexedDB lesbar noch eine sicher aktuelle Kopie in LocalStorage: nicht als „leer“ behandeln
      readFailed = true;
      reportLoadFailed();
      return null;
    }
  }
  // altes Format (erste Speicherung stellt auf Datensätze um)
  let old = readLegacy(legacyIdb, legacyLs);
  if (old && handoverSeen) old = combine(old, handoverSeen);
  needsRewrite = !!old;
  return old;
}

/** nur für Prüfungen: gerade an IndexedDB unterwegs befindliche Datensätze und bestätigte Revision (liest nur) */
export const storageInternals = () => ({ running: [...running], confirmedRev });
/** nur für Prüfungen: einen Schreibvorgang genau zwischen „unterwegs“ und IndexedDB anhalten (in der App nie gesetzt) */
export const storageTestHooks: { beforeCommit: null | (() => Promise<void>) } = { beforeCommit: null };

/** Stand einer abgelösten Instanz übergeben (vorhandene Übergabe einbeziehen), schreibende Instanz benachrichtigen */
async function handOver(text: string) {
  try {
    const prev = await withIdb((s) => idbGet<string>(HANDOVER, s));
    await withIdb((s) => idbSet(HANDOVER, readable(prev ?? null) ? combine(prev!, text) : text, s));
    localStorage.setItem(HANDOVER_SIGNAL, String(Date.now()));
  } catch {
    /* IndexedDB/LocalStorage nicht verfügbar – Journal bleibt die letzte Kopie */
  }
}

/** neuester täglicher Wiederherstellungspunkt (Gesamttext) oder null */
async function newestSnapshot(): Promise<string | null> {
  try {
    const keys = (await withIdb((s) => idbKeys(s))).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort();
    for (const k of keys.reverse()) {
      const v = await withIdb((s) => idbGet<string>(k, s));
      if (readable(v ?? null)) return v!;
    }
  } catch {
    /* keine Sicherungspunkte lesbar */
  }
  return null;
}

/** Text des Gesamtstands aus Datensätzen (für Sicherungspunkte) */
const fullText = (recs: Map<string, string>, r: number) => withRev(assemble((k) => recs.get(k)) ?? 'null', r);

/**
 * Speichern: Stand in Datensätze zerlegen, sofort (synchron) das Journal der gegenüber IndexedDB geänderten Datensätze in
 * LocalStorage schreiben, dann – direkt nach der Darstellung, schnelle Folgen zusammengefasst – nur die geänderten
 * Datensätze in IndexedDB.
 */
function writeMain(value: { state: Record<string, unknown> } & Record<string, unknown>): Promise<void> | void {
  if (readFailed) return reportSave(false, 'Gespeicherte Daten konnten nicht geladen werden – Schreiben gesperrt, damit nichts überschrieben wird.');
  if (loadingMain) return;
  // diese Instanz ist nicht die schreibende (App in einem anderen Tab/Fenster geöffnet) – nie überschreiben (P1-1)
  if (!canWrite()) return;
  rev += 1;
  const r = rev;
  const recs = decompose(value);
  if (verifyJSON() && assemble((k) => recs.get(k)) !== JSON.stringify(value)) throw new Error('Speichertext weicht von JSON.stringify ab (Zwischenspeicher veraltet)');
  // hat inzwischen ein anderer Tab neuer geschrieben? Dann ist diese Instanz veraltet → nichts überschreiben
  if (storedRev() >= r) {
    onStale();
    return;
  }
  try {
    localStorage.setItem(REV_KEY, String(r));
  } catch {
    /* Vermerk passt fast immer; sonst gilt die Prüfung in IndexedDB */
  }
  // Journal: alles, was sich von IndexedDB unterscheidet (oder gerade dorthin unterwegs ist) – bzw. der ganze Stand, solange
  // IndexedDB nichts Bestätigtes enthält oder zuletzt scheiterte
  const full = idbBroken || confirmed.size === 0;
  const put: [string, string][] = [];
  const del: string[] = [];
  if (full) for (const e of recs) put.push(e);
  else {
    for (const [k, t] of recs) {
      const c = confirmed.get(k);
      if (c !== t) put.push([k, t]);
      else if (!canonical) confirmed.set(k, t);
      if (c === t && running.has(k)) put.push([k, t]);
    }
    canonical = true;
    for (const k of confirmed.keys()) if (!recs.has(k)) del.push(k);
    for (const k of running) if (!recs.has(k) && !confirmed.has(k)) del.push(k);
  }
  const text = encodeJournal({ rev: r, base: confirmedRev, full, put, del });
  let lsOk = false;
  let lsErr = '';
  if (lsTooBig && text.length >= lsTooBig) lsErr = lsQuotaMsg;
  else
    try {
      localStorage.setItem(JOURNAL_KEY, text);
      lsOk = true;
      lsTooBig = 0;
    } catch (e) {
      lsErr = (e as Error)?.message ?? String(e);
      if (/quota/i.test(lsErr) || (e as Error)?.name === 'QuotaExceededError') {
        lsTooBig = text.length;
        lsQuotaMsg = lsErr || 'QuotaExceededError';
      }
    }
  latest = { r, recs, lsOk, lsErr, journalFull: full };
  pending = r;
  // ohne Journal sofort, da IndexedDB dann die einzige Kopie der Änderung ist
  if (!lsOk) return flushIdb();
  scheduleIdb();
}

let idbTimer: ReturnType<typeof setTimeout> | null = null;
let idbRunning: Promise<void> | null = null;
function scheduleIdb() {
  if (idbTimer) return;
  idbTimer = setTimeout(() => {
    idbTimer = null;
    void flushIdb();
  }, 0);
}
/** ausstehenden Stand jetzt in IndexedDB schreiben (auch beim Verlassen der App) */
export async function flushIdb(): Promise<void> {
  if (idbTimer) {
    clearTimeout(idbTimer);
    idbTimer = null;
  }
  while (pending !== null || idbRunning) {
    if (idbRunning) {
      await idbRunning;
      continue;
    }
    pending = null;
    idbRunning = withLock(commitLatest).finally(() => (idbRunning = null));
  }
}
/** Journal entfernen, wenn es nicht neuer ist als der bestätigte Stand (ein anderer Tab könnte inzwischen eines geschrieben haben) */
function dropJournalUpTo(r: number) {
  try {
    const head = (localStorage.getItem(JOURNAL_KEY) ?? '').slice(0, 40);
    const m = /^J1 (\d+) /.exec(head);
    if (!m || Number(m[1]) <= r) localStorage.removeItem(JOURNAL_KEY);
  } catch {
    /* ignore */
  }
}
async function commitLatest(): Promise<void> {
  const snap = latest;
  if (!snap) return;
  const r = snap.r;
  // Unterschied zum bestätigten Inhalt – erst jetzt berechnet, damit er bereits bestätigte Schreibvorgänge berücksichtigt
  const puts: [string, string][] = [];
  const dels: string[] = [];
  for (const [k, t] of snap.recs) if (confirmed.get(k) !== t) puts.push([k, t]);
  for (const k of confirmed.keys()) if (!snap.recs.has(k)) dels.push(k);
  const dropLegacy = legacy.idb;
  const sweep = sweepNeeded;
  running = new Set([...puts.map((p) => p[0]), ...dels]);
  if (storageTestHooks.beforeCommit) await storageTestHooks.beforeCommit();
  let idbOk = false;
  let idbErr = '';
  try {
    const dropHandover = handoverSeen;
    if (!(await withIdb(() => idbCommit(puts, dels, r, { dropLegacy, dropHandover, keep: sweep ? new Set(snap.recs.keys()) : undefined })))) {
      running = new Set();
      // Inzwischen hat eine andere Instanz neuer geschrieben. Ist diese abgelöst (nicht mehr schreibend), ihren Stand
      // übergeben statt verwerfen; sonst selbst zusammenführen
      if (!canWrite()) await handOver(fullText(snap.recs, r));
      else onStale();
      return;
    }
    if (dropHandover) handoverSeen = null;
    try {
      localStorage.setItem(COMMIT_KEY, String(r));
    } catch {
      /* nur Hinweis an andere Tabs */
    }
    idbOk = true;
    for (const [k, t] of puts) confirmed.set(k, t);
    for (const k of dels) confirmed.delete(k);
    confirmedRev = r;
    if (dropLegacy) legacy.idb = false;
    sweepNeeded = false;
    idbBroken = false;
  } catch (e) {
    idbErr = (e as Error)?.message ?? String(e);
    idbBroken = true;
  }
  running = new Set();
  if (idbOk && latest?.r === r) {
    // IndexedDB enthält genau den letzten Stand: Journal nicht mehr nötig; Ersatzkopie älterer Versionen freigeben
    dropJournalUpTo(r);
    scheduleCopy(snap.recs, r);
    if (legacy.ls)
      try {
        localStorage.removeItem(MAIN);
        legacy.ls = false;
      } catch {
        /* ignore */
      }
  }
  const { lsOk, lsErr, journalFull } = snap;
  // Beide gescheitert: nicht still schlucken – sichtbarer Hinweis + Export möglich. Nur eines geschrieben: gespeichert, aber
  // eingeschränkt – ebenfalls sichtbar (Befund S1/S2). Ein großes Journal (erste Speicherung im neuen Format, Import) darf
  // an der Speichergrenze scheitern, wenn IndexedDB den Stand bestätigt hat – das ist kein Dauerzustand.
  const ok = idbOk || lsOk;
  const degraded = idbOk
    ? !lsOk && !journalFull
      ? { missing: 'ls' as const, reason: /quota/i.test(lsErr) ? 'Sofortkopie voll (Browser-Speichergrenze)' : `Sofortkopie nicht schreibbar (${lsErr || '–'})` }
      : null
    : lsOk
      ? { missing: 'idb' as const, reason: `Hauptspeicher (IndexedDB) nicht verfügbar (${idbErr || '–'})` }
      : null;
  reportSave(ok, ok ? undefined : `IndexedDB: ${idbErr || '–'} · LocalStorage: ${lsErr || '–'}`, degraded);
  // täglicher Wiederherstellungspunkt (die letzten 7 Tage), unabhängig vom laufenden Stand – im Leerlauf
  const day = dateKey();
  if (idbOk && lastSnapDay !== day) {
    lastSnapDay = day;
    const idle = (globalThis as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
    const go = () => void saveSnapshot(day, fullText(snap.recs, r));
    if (idle) idle(go);
    else go();
  }
}
/** vollständige Ersatzkopie des in IndexedDB bestätigten Stands (klein: sofort, sonst im Leerlauf) */
let copyJob: { recs: Map<string, string>; r: number } | null = null;
function scheduleCopy(recs: Map<string, string>, r: number) {
  copyJob = { recs, r };
  let size = 0;
  for (const t of recs.values()) size += t.length;
  if (size > COPY_MAX) {
    copyJob = null;
    try {
      localStorage.removeItem(COPY_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  if (size <= COPY_NOW) return writeCopy();
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyTimer = null;
    const idle = (globalThis as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
    if (idle) idle(writeCopy);
    else writeCopy();
  }, 1500);
}
function writeCopy() {
  const job = copyJob;
  copyJob = null;
  // nur den bestätigten Stand kopieren (sonst passt das Journal nicht dazu)
  if (!job || job.r !== confirmedRev) return;
  try {
    localStorage.setItem(COPY_KEY, encodeJournal({ rev: job.r, base: 0, full: true, put: job.recs, del: [] }));
  } catch {
    try {
      localStorage.removeItem(COPY_KEY);
    } catch {
      /* ignore */
    }
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushIdb().then(() => copyJob && writeCopy());
  });
  window.addEventListener('pagehide', () => void flushIdb());
}


/**
 * Geladener bzw. übernommener Stand wird – wie jeder von immer erzeugte Stand nach einer Änderung – tief eingefroren
 * (unveränderlich). Erst dann dürfen Auswertungen zu diesen Objekten dauerhaft zwischengespeichert werden (engine/memo.ts);
 * bis dahin wird wie bisher gerechnet. Im Leerlauf in kleinen Portionen, damit Start und Eingaben nicht blockiert werden.
 */
let freezeRun = 0;
function freezeLater() {
  const st = useStore.getState() as unknown as Record<string, unknown>;
  if (typeof window === 'undefined') {
    for (const v of Object.values(st)) if (v && typeof v === 'object') freeze(v, true);
    return;
  }
  const run = ++freezeRun;
  const items: object[] = [];
  const containers: object[] = [];
  for (const v of Object.values(st)) {
    if (!v || typeof v !== 'object') continue;
    containers.push(v);
    if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && items.push(x);
    else for (const x of Object.values(v)) x && typeof x === 'object' && items.push(x);
  }
  let i = 0;
  const idle = (window as unknown as { requestIdleCallback?: (f: (d: { timeRemaining: () => number }) => void) => void }).requestIdleCallback;
  const step = (deadline?: { timeRemaining: () => number }) => {
    if (run !== freezeRun) return; // neuer Stand übernommen – dessen Durchlauf übernimmt
    const until = performance.now() + Math.max(4, Math.min(12, deadline?.timeRemaining() ?? 8));
    while (i < items.length && performance.now() < until) freeze(items[i++], true);
    if (i < items.length) return void (idle ? idle(step) : setTimeout(step, 16));
    for (const c of containers) freeze(c, false);
  };
  setTimeout(() => (idle ? idle(step) : step()), 1000);
}

/**
 * Nach dem Start im Leerlauf in kleinen Portionen vorbereiten (je Training/Tag/Eintrag den Text), damit schon die erste
 * Eingabe nicht den ganzen Stand umwandeln muss. Rein vorbereitend: ändert nichts und blockiert keine Eingabe.
 */
function warmPersistCache() {
  if (typeof window === 'undefined') return;
  const st = useStore.getState() as unknown as Record<string, unknown>;
  const items: object[] = [];
  for (const v of Object.values(st)) {
    if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && items.push(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) x && typeof x === 'object' && items.push(x);
  }
  let i = 0;
  const idle = (window as unknown as { requestIdleCallback?: (f: (d: { timeRemaining: () => number }) => void) => void }).requestIdleCallback;
  const step = (deadline?: { timeRemaining: () => number }) => {
    const until = performance.now() + Math.max(4, Math.min(12, deadline?.timeRemaining() ?? 8));
    while (i < items.length && performance.now() < until) {
      const x = items[i++];
      depth3Text(x);
    }
    if (i < items.length) (idle ? idle(step) : setTimeout(step, 16));
  };
  setTimeout(() => (idle ? idle(step) : step()), 2000);
}
async function saveSnapshot(day: string, value: string) {
  try {
    await withIdb((s) => idbSet(SNAP_PREFIX + day, value, s));
    const keys = (await withIdb((s) => idbKeys(s))).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - SNAP_KEEP))) await withIdb((s) => idbDel(k, s));
  } catch {
    lastSnapDay = '';
  }
}

/** Wiederherstellungspunkte (ein Stand pro Tag, letzte 7 Tage) – neuester zuerst */
export async function listSnapshots(): Promise<{ day: string; sessions: number; at: number }[]> {
  try {
    const keys = (await withIdb((s) => idbKeys(s))).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort().reverse();
    const out: { day: string; sessions: number; at: number }[] = [];
    for (const k of keys) {
      const v = await withIdb((s) => idbGet<string>(k, s));
      if (!v) continue;
      const p = JSON.parse(v) as Persisted;
      out.push({ day: k.slice(SNAP_PREFIX.length), sessions: sessionsWithSets(p.state ?? {}), at: p.state?.updatedAt ?? 0 });
    }
    return out;
  } catch {
    return [];
  }
}

/** Wiederherstellungspunkt mit dem aktuellen Stand zusammenführen (nichts Aktuelles geht verloren) */
export async function restoreSnapshot(day: string): Promise<number> {
  const v = await withIdb((s) => idbGet<string>(SNAP_PREFIX + day, s));
  if (!v) throw new Error('Wiederherstellungspunkt nicht gefunden');
  const p = JSON.parse(v) as Persisted;
  const cur = exportData();
  const merged = syncMerge(cur, migrate(p.state ?? {}));
  const gained = sessionsWithSets(merged) - sessionsWithSets(cur);
  useStore.getState().replaceAll(merged);
  return gained;
}

/** Migriert ältere oder importierte Daten auf das aktuelle Schema */
export function migrate(raw: Partial<AppData>): AppData {
  const def = defaultData();
  const d: AppData = {
    ...def,
    ...raw,
    profile: { ...def.profile, ...(raw.profile ?? {}) },
    settings: {
      ...def.settings,
      ...(raw.settings ?? {}),
      targets: { ...def.settings.targets, ...(raw.settings?.targets ?? {}) },
      supabase: { ...def.settings.supabase, ...(raw.settings?.supabase ?? {}) },
    },
    planOptions: { ...def.planOptions, ...(raw.planOptions ?? {}) },
    exercises: raw.exercises?.length ? raw.exercises : def.exercises,
    sessions: raw.sessions ?? [],
    availability: raw.availability ?? {},
    checkIns: raw.checkIns ?? {},
    body: raw.body ?? [],
    nutrition: raw.nutrition ?? {},
    volumeAdjust: raw.volumeAdjust ?? {},
    activities: raw.activities ?? [],
    awayDays: raw.awayDays ?? [],
    trips: raw.trips ?? [],
    foods: raw.foods ?? [],
    deleted: raw.deleted ?? {},
    // ausdrücklich setzen: replaceAll führt oberflächlich zusammen – sonst blieben Zeitpunkte des alten Stands an neuen Werten hängen
    fieldAt: raw.fieldAt ?? {},
    generation: raw.generation ?? 0,
    version: DATA_VERSION,
  };
  // Bestehende Profile ohne Gleichstand-Angabe behalten ihre strenge Reihenfolge (nur neue Profile starten gleich gewichtet)
  if (raw.profile && raw.profile.priorityTies === undefined) d.profile.priorityTies = [];
  d.profile.priorityTies = (d.profile.priorityTies ?? []).filter((g) => d.profile.priorities.includes(g) && d.profile.priorities[0] !== g);
  // Migration v3: studienbasierte Pausenzeiten (Mehrgelenk 3 min, Isolation 2 min, kleine Muskeln 90 s)
  // für alle Standardübungen, deren Pause noch dem alten Standard entspricht (selbst geänderte bleiben)
  const fromVersion = raw.version ?? 1;
  if (fromVersion < 3 && raw.settings?.defaultMinutes === 75) d.settings.defaultMinutes = 90;
  if (fromVersion < 3) {
    d.exercises = d.exercises.map((x) => {
      const def = DEFAULT_EXERCISES.find((e) => e.id === x.id);
      if (!def || x.custom) return x;
      const untouched = (fromVersion < 2 && REST_V1[x.id] === x.restSec) || REST_V2[x.id] === x.restSec;
      return untouched ? { ...x, restSec: def.restSec } : x;
    });
  }
  // Migration v4: Beinstrecker, Beinbeuger und Beinpresse in 2,5-kg-Schritten (Angabe vom 28.11.) –
  // nur wenn noch keine eigene Schrittweite eingetragen ist; danach bleibt deine Einstellung unangetastet
  if (fromVersion < 4 && raw.exercises?.length) {
    d.exercises = d.exercises.map((x) => (LEG_25.includes(x.id) && !x.custom && x.increment == null && !x.weights?.length ? { ...x, increment: 2.5 } : x));
  }
  // Heim-Hantel: deine Hantel wiegt 7,5 kg (Angabe vom 27.11.) – alter Standard 10 kg einmalig korrigiert, eigene Werte bleiben
  if (raw.settings && !raw.settings.homeDumbbellSet) {
    if ((raw.settings?.homeDumbbell ?? 10) === 10) d.settings.homeDumbbell = 7.5;
    d.settings.homeDumbbellSet = true;
  }
  // Dauer standardmäßig „Empfohlen“ (einmalig; danach gilt die eigene Einstellung)
  if (raw.settings && raw.settings.autoMinutes === undefined) d.settings.autoMinutes = true;
  // Bestehende Nutzer nicht erneut durch das Onboarding schicken
  if (raw.settings && raw.settings.onboarded === undefined && (raw.sessions?.length ?? 0) > 0) d.settings.onboarded = true;
  // Latzug: Gerät statt Griff im Namen (dein Studio: Selection 900 mit breitem Griff); eigene Umbenennungen bleiben
  d.exercises = d.exercises.map((x) => {
    if (x.id !== 'lat-pulldown' || x.custom || x.name !== 'Latzug mit neutralem Griff') return x;
    const def = DEFAULT_EXERCISES.find((e) => e.id === x.id)!;
    return { ...x, name: def.name, cues: def.cues };
  });
  // Gerätestufen aus den Standardübungen übernehmen, solange keine eigenen eingetragen sind
  d.exercises = d.exercises.map((x) => {
    const def = DEFAULT_EXERCISES.find((e) => e.id === x.id);
    return def?.weights && !x.weights?.length && !x.custom ? { ...x, weights: [...def.weights] } : x;
  });
  // Anleitungen: unverändert übernommene frühere Standardtexte auf den aktuellen Stand bringen (selbst bearbeitete bleiben)
  d.exercises = d.exercises.map((x) => {
    const def = DEFAULT_EXERCISES.find((e) => e.id === x.id);
    if (!def || x.custom || !x.cues?.length || cueHash(x.cues) === cueHash(def.cues)) return x;
    return LEGACY_CUES.has(`${x.id}:${cueHash(x.cues)}`) ? { ...x, cues: [...def.cues] } : x;
  });
  // neue Standardübungen ergänzen, falls sie fehlen
  for (const e of DEFAULT_EXERCISES) {
    const ex = d.exercises.find((x) => x.id === e.id);
    if (!ex) d.exercises.push({ ...e });
    else if (e.benefit && ex.benefit !== e.benefit && !ex.custom) d.exercises = d.exercises.map((x) => (x.id === e.id ? { ...x, benefit: e.benefit } : x));
  }
  // Leere abgeschlossene Trainings (beendet ohne einen einzigen Satz und ohne übersprungene Übung) tragen keine Daten,
  // erscheinen nirgends und blockieren nur „heute trainiert“ → entfernen (mit Löschmarkierung für den Sync)
  const empty = d.sessions.filter((x) => x.status === 'done' && !x.exercises.some((e) => e.skipped || e.sets.some((y) => y.done)));
  if (empty.length) {
    d.deleted = { ...(d.deleted ?? {}) };
    for (const x of empty) d.deleted[x.id] = Date.now();
    d.sessions = d.sessions.filter((x) => !empty.includes(x));
  }
  // Seitheben: Arme einzeln erfassen (einmalig, eigene Einstellung bleibt danach erhalten)
  d.exercises = d.exercises.map((x) => {
    const def = DEFAULT_EXERCISES.find((e) => e.id === x.id);
    let y = def?.unilateral && x.unilateral === undefined ? { ...x, unilateral: true } : x;
    if (def && !x.custom && y.region !== def.region) y = { ...y, region: def.region };
    // Übungen ohne Gym immer auf aktuellen Stand bringen (z. B. Rucksack → Hantel/Flaschen), Favorit/Sperre bleiben
    if (def?.location === 'home' && !x.custom) y = { ...def, favorite: x.favorite, locked: x.locked, linkSides: x.linkSides, weights: x.weights };
    return y;
  });
  // Beispieldaten nie mit echten Daten gemischt: ältere Stände (Beispiele neben echten Einträgen) werden bereinigt –
  // echte Einträge bleiben vollständig erhalten. Reiner Beispielbestand gilt als Beispielmodus.
  if (!d.demoMode && d.sessions.some((x) => x.demo)) {
    const real = d.sessions.some((x) => !x.demo) || d.body.some((b) => !b.demo);
    if (real) return { ...clearDemo(d), demoMode: false };
    d.demoMode = true;
  }
  return d;
}

type Mut = (d: AppData) => void;

interface Store extends AppData {
  hydrated: boolean;
  mutate: (fn: Mut) => void;
  replaceAll: (data: AppData) => void;
  // Verfügbarkeit
  setAvailability: (date: string, a: Availability | null) => void;
  /** Tag ohne Gym an/aus */
  setAway: (date: string, away: boolean) => void;
  // Training
  startSession: (plan: PlannedSession | null, title?: string, location?: 'home') => string;
  /** Training für einen vergangenen Tag nachtragen – Vorlage: früheres Training (gleiche Übungen/Werte), Plan oder leer.
   *  null, wenn gerade ein anderes Training läuft. */
  backfillSession: (date: string, from: { session?: Session; plan?: PlanLogEntry | null }) => string | null;
  updateSet: (sessionId: string, exUid: string, setId: string, patch: Partial<SetLog>) => void;
  /** Gewicht setzen und in alle folgenden, noch offenen Sätze übernehmen */
  setWeightFrom: (sessionId: string, exUid: string, setId: string, weight: number | null) => void;
  addSet: (sessionId: string, exUid: string) => void;
  removeSet: (sessionId: string, exUid: string, setId: string) => void;
  patchExercise: (sessionId: string, exUid: string, patch: Partial<SessionExercise>) => void;
  /** Übung im Training entfernen (nicht geschafft) bzw. wiederherstellen */
  missExercise: (sessionId: string, exUid: string, undo?: boolean) => void;
  /** „Zeit übrig“: offene Sätze je Übung auf keep kürzen, Rest als ausgelassen dokumentieren */
  trimSession: (sessionId: string, keep: Record<string, number>) => void;
  addExerciseToSession: (sessionId: string, exercise: Exercise, afterUid?: string, sets?: number) => void;
  /**
   * Übung tauschen. Bereits erledigte Sätze bleiben bei der bisherigen Übung (eigene Historie/Empfehlung);
   * nur die offenen Sätze wandern in eine neue Zeile mit der neuen Übung. Gibt die uid der Zeile mit der neuen Übung zurück.
   */
  swapExercise: (sessionId: string, exUid: string, exercise: Exercise) => string;
  /** „Gerät besetzt – später“: Übung ans Ende der Einheit verschieben */
  deferExercise: (sessionId: string, exUid: string) => void;
  moveExercise: (sessionId: string, exUid: string, dir: -1 | 1) => void;
  /** Übung vor eine andere ziehen (z. B. „Gerät besetzt → erst diese Übung“) */
  moveExerciseBefore: (sessionId: string, exUid: string, beforeUid: string) => void;
  /** Übung als „gerade dran“ merken (Pausen-Timer, Fokus) */
  pickExercise: (sessionId: string, exUid: string) => void;
  finishSession: (sessionId: string, prs: string[]) => void;
  /** Training aus dem Papierkorb zurückholen (neue ID, damit kein Löschvermerk eines anderen Geräts greift) */
  restoreFromTrash: (sessionId: string) => void;
  runAdaptation: () => void;
  discardSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  // Sonstiges
  saveCheckIn: (date: string, c: CheckIn) => void;
  addBody: (e: Omit<BodyEntry, 'id'>) => void;
  removeBody: (id: string) => void;
  addActivity: (a: Omit<Activity, 'id'>) => void;
  /** geplanten Termin bestätigen (hat stattgefunden) oder verwerfen (fand nicht statt) */
  confirmActivity: (id: string, happened: boolean) => void;
  /** Dauer/Intensität nachtragen (z. B. nach dem Skitag); bestätigt einen geplanten Termin, wenn sein Tag da ist */
  updateActivity: (id: string, patch: Partial<Pick<Activity, 'minutes' | 'intensity'>>) => void;
  saveTrip: (t: Omit<Trip, 'id'> & { id?: string }) => void;
  removeTrip: (id: string) => void;
  removeActivity: (id: string) => void;
  addFood: (date: string, f: Omit<FoodEntry, 'id'>) => void;
  /** Lebensmittel in „Meine Lebensmittel“ speichern/aktualisieren und eine Menge davon ins Tagebuch eintragen */
  logFood: (date: string, food: Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> & { id?: string }, grams: number, source: FoodEntry['source'], meal?: FoodEntry['meal']) => void;
  /** Eintrag einer anderen Mahlzeit zuordnen */
  moveFood: (date: string, id: string, meal: NonNullable<FoodEntry['meal']>) => void;
  /** Eintrag nachträglich ändern (Name, Menge, Nährwerte) */
  updateFood: (date: string, id: string, patch: Partial<Omit<FoodEntry, 'id'>>) => void;
  /** Tag als vollständig erfasst markieren (zählt dann für Durchschnitte) */
  setDayComplete: (date: string, v: boolean) => void;
  /** Rezept speichern/aktualisieren (Lebensmittel mit Zutaten) – gibt die ID zurück */
  saveRecipe: (r: { id?: string; name: string; ingredients: NonNullable<FoodItem['recipe']>['ingredients']; totalG: number; servings: number }) => string;
  removeFoodItem: (id: string) => void;
  setFoodImage: (id: string, image: string | undefined) => void;
  removeFood: (date: string, id: string) => void;
  setCreatine: (date: string, v: boolean) => void;
  setSleep: (date: string, h: number | undefined) => void;
  startTimer: (sec: number, label: string) => void;
  stopTimer: () => void;
  adjustTimer: (sec: number) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
}

function emptySets(n: number, weight: number | null, reps: number | null = null, rir: number | null = null): SetLog[] {
  return Array.from({ length: n }, () => ({ id: uid(), weight, reps, rir, failure: false, done: false, note: '' }));
}

/** Löschmarke setzen (positiv = gelöscht); streng steigend gegenüber einer früheren Marke derselben Kennung */
const tombstone = (d: AppData, id: string) => {
  d.deleted = { ...(d.deleted ?? {}), [id]: Math.max(Date.now(), Math.abs(d.deleted?.[id] ?? 0) + 1) };
};

/** Papierkorb: entfernte Trainings bleiben 30 Tage wiederherstellbar (höchstens 20) */
const TRASH_DAYS = 30;
const binSession = (d: AppData, sess: Session | undefined) => {
  if (!sess) return;
  const now = Date.now();
  // innerhalb einer Änderung ist sess ein Immer-Entwurf (Proxy) → erst in ein normales Objekt umwandeln
  const plain = isDraft(sess) ? current(sess) : sess;
  d.trash = [{ session: structuredClone(plain), at: now }, ...(d.trash ?? []).filter((t) => t.session.id !== sess.id && now - t.at < TRASH_DAYS * 86_400_000)].slice(0, 20);
};

/**
 * Änderungszeitpunkte je Training und je Übung setzen – für jede Art von Änderung (Übung hinzufügen/entfernen, Sätze,
 * Werte, Notizen, Reihenfolge …), ohne dass jede Aktion daran denken muss. Grundlage für das Zusammenführen zwischen
 * Geräten: die zuletzt geänderte Fassung gilt, erledigte Sätze beider Geräte bleiben erhalten. Streng steigend je
 * Datensatz, auch wenn die Geräteuhr zurückspringt. Nur inhaltlich Geändertes wird markiert (z. B. nicht bei Rückgängig
 * auf identischen Inhalt).
 */
/** Änderungszeitpunkte für geänderte Trainings, Übungen, Feldgruppen und Sätze setzen (exportiert für Tests) */
export function stampChanged(prev: AppData, next: AppData, now = Date.now()): AppData {
  if (prev.sessions === next.sessions) return next;
  const before = new Map(prev.sessions.map((s) => [s.id, s]));
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const changes: { i: number; ex: number[] }[] = [];
  next.sessions.forEach((s, i) => {
    const old = before.get(s.id);
    if (old && same(old, s)) return;
    const oldEx = new Map((old?.exercises ?? []).map((e) => [e.uid, e]));
    changes.push({ i, ex: s.exercises.flatMap((e, j) => (oldEx.has(e.uid) && same(oldEx.get(e.uid), e) ? [] : [j])) });
  });
  if (!changes.length) return next;
  // Zeitpunkt je Feldgruppe (feldgenauer Abgleich, siehe merge.ts) – immer später als der bisherige
  const bump = (fa: Record<string, number>, g: string, oldFa?: Record<string, number>) => (fa[g] = Math.max(now, (oldFa?.[g] ?? 0) + 1, (fa[g] ?? 0) + 1));
  const pick = <T extends object>(o: T | undefined, keys: readonly (keyof T)[]) => JSON.stringify(keys.map((k) => o?.[k] ?? null));
  return produce(next, (d) => {
    for (const { i, ex } of changes) {
      const s = d.sessions[i];
      const old = before.get(s.id);
      s.modifiedAt = Math.max(now, (old?.modifiedAt ?? 0) + 1);
      // „fa“ vorhanden = dieses Training wird mit feldgenauen Zeitpunkten erfasst
      s.fa = { ...(old?.fa ?? {}), ...(s.fa ?? {}) };
      if (old && s.status === 'active') {
        // Entferntes (offene Sätze, Übungen ohne erledigten Satz) unsichtbar mitführen und mit Zeitpunkt vermerken; wieder
        // Hinzugefügtes (z. B. „Rückgängig“) als solches vermerken – so ist der Abgleich unabhängig von der Reihenfolge.
        // Ausgangspunkt: beide Stände (eine wiederhergestellte Kopie darf die Vermerke der rückgängig gemachten Aktion nicht verlieren)
        const rm = mergeTombstones(old.rm, s.rm);
        const stamp = (id: string, sign: 1 | -1) => (rm[id] = sign * Math.max(now, Math.abs(rm[id] ?? 0) + 1));
        const goneEx = new Map([...(old.gone ?? []), ...(s.gone ?? [])].map((e) => [e.uid, e as SessionExercise]));
        const nowEx = new Map(s.exercises.map((e) => [e.uid, e]));
        for (const oe of old.exercises) {
          const ne = nowEx.get(oe.uid);
          if (!ne) {
            if (oe.sets.some((x) => x.done)) continue;
            stamp(oe.uid, 1);
            goneEx.set(oe.uid, oe as SessionExercise);
            continue;
          }
          const goneSets = new Map([...(oe.gone ?? []), ...(ne.gone ?? [])].map((x) => [x.id, x as SetLog]));
          const ids = new Set(ne.sets.map((x) => x.id));
          for (const ox of oe.sets)
            if (!ox.done && !ids.has(ox.id)) {
              stamp(ox.id, 1);
              goneSets.set(ox.id, ox as SetLog);
            }
          for (const x of ne.sets)
            if (goneSets.has(x.id) || (rm[x.id] ?? 0) > 0) {
              goneSets.delete(x.id);
              if ((rm[x.id] ?? 0) > 0) stamp(x.id, -1);
            }
          if (goneSets.size) ne.gone = [...goneSets.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
          else delete ne.gone;
        }
        for (const e of s.exercises)
          if (goneEx.has(e.uid) || (rm[e.uid] ?? 0) > 0) {
            goneEx.delete(e.uid);
            if ((rm[e.uid] ?? 0) > 0) stamp(e.uid, -1);
          }
        if (Object.keys(rm).length) s.rm = rm;
        if (goneEx.size) s.gone = [...goneEx.values()].sort((x, y) => (x.uid < y.uid ? -1 : 1));
        else delete s.gone;
      }
      // abgeschlossen: Entfernt-Vermerke überflüssig (es zählen nur erledigte Sätze)
      if (s.status === 'done') {
        delete s.rm;
        delete s.gone;
        for (const e of s.exercises) delete e.gone;
      }
      if (old) {
        for (const [g, keys] of Object.entries(SESSION_GROUPS)) if (pick(old, keys) !== pick(s, keys)) bump(s.fa, g, old.fa);
        const ids = (x: Session) => x.exercises.map((e) => e.uid);
        const kept = ids(s).filter((u) => ids(old).includes(u));
        // Umstellung (nicht bloßes Hinzufügen/Entfernen): Reihenfolge der weiterhin vorhandenen Übungen geändert
        if (JSON.stringify(kept) !== JSON.stringify(ids(old).filter((u) => kept.includes(u)))) bump(s.fa, 'order', old.fa);
      }
      for (const j of ex) {
        const e = s.exercises[j];
        const oe = old?.exercises.find((x) => x.uid === e.uid);
        e.modifiedAt = Math.max(now, (oe?.modifiedAt ?? 0) + 1);
        if (!oe) continue;
        const fa: Record<string, number> = { ...(oe.fa ?? {}), ...(e.fa ?? {}) };
        for (const [g, keys] of Object.entries(EX_GROUPS)) if (pick(oe, keys) !== pick(e, keys)) bump(fa, g, oe.fa);
        if (exStructure(oe as SessionExercise) !== exStructure(e as SessionExercise)) bump(fa, 's', oe.fa);
        if (Object.keys(fa).length) e.fa = fa;
        const oldSets = new Map(oe.sets.map((x) => [x.id, x]));
        for (const x of e.sets) {
          const ox = oldSets.get(x.id);
          if (!ox) continue;
          if ((ox.note ?? '') !== (x.note ?? '')) x.noteAt = Math.max(now, (ox.noteAt ?? 0) + 1);
          // geplante Werte eines (weiterhin) offenen Satzes geändert
          if (!x.done && !ox.done && pick(ox, PLAN_KEYS) !== pick(x, PLAN_KEYS)) x.planAt = Math.max(now, (ox.planAt ?? 0) + 1);
        }
      }
    }
  });
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const mutate = (fn: Mut) =>
        set((s) => {
          const next = stampChanged(
            s as unknown as AppData,
            produce(s, (draft) => {
              fn(draft as unknown as AppData);
              draft.updatedAt = Date.now();
            }) as unknown as AppData,
          );
          // Änderungszeitpunkte für Einstellungen & Co.: nur tatsächlich geänderte Einträge (Befund N3)
          const fieldAt = stampFields(s as unknown as AppData, next, Date.now());
          return (fieldAt ? { ...next, fieldAt } : next) as unknown as Store;
        });
      const mutSession = (id: string, fn: (s: Session) => void) =>
        mutate((d) => {
          const s = d.sessions.find((x) => x.id === id);
          if (s) fn(s);
        });
      return {
        ...defaultData(),
        hydrated: false,
        mutate,
        // geladener/übernommener Stand ist – wie jeder von immer erzeugte Stand – unveränderlich (tief eingefroren); erst
        // dadurch dürfen Auswertungen zu diesen Objekten gefahrlos zwischengespeichert werden (siehe engine/memo.ts)
        replaceAll: (data) => {
          set({ ...migrate(data), updatedAt: Date.now() });
          freezeLater();
        },
        setAvailability: (date, a) =>
          mutate((d) => {
            if (a == null) delete d.availability[date];
            else d.availability[date] = a;
            // ohne Zeit bzw. unklar → kein „ohne Gym“-Vermerk mehr
            if (a !== 'yes') d.awayDays = (d.awayDays ?? []).filter((x) => x !== date);
          }),
        setAway: (date, away) =>
          mutate((d) => {
            d.awayDays = (d.awayDays ?? []).filter((x) => x !== date);
            if (away) {
              d.awayDays.push(date);
              d.availability[date] = 'yes';
            }
          }),
        startSession: (plan, title, location) => {
          const id = uid();
          const ex = new Map(get().exercises.map((e) => [e.id, e]));
          const session: Session = {
            id,
            date: dateKey(),
            startedAt: Date.now(),
            status: 'active',
            title: title ?? plan?.label ?? 'Freies Training',
            location: location ?? (plan?.home ? 'home' : undefined),
            split: plan?.templateId ?? 'custom',
            plannedMinutes: plan?.minutes ?? get().settings.defaultMinutes,
            estMinutes: plan?.estMinutes,
            plannedSets: plan ? plan.exercises.reduce((a, p) => a + p.sets, 0) : undefined,
            readiness: plan?.readiness ?? null,
            exercises: (plan?.exercises ?? [])
              .filter((p) => ex.has(p.exerciseId))
              .map((p) => ({
                uid: uid(),
                exerciseId: p.exerciseId,
                sets: emptySets(p.sets, p.recWeight, p.advice.repTarget, p.targetRir),
                repMin: p.repMin,
                repMax: p.repMax,
                targetRir: p.targetRir,
                restSec: p.restSec,
                recWeight: p.recWeight,
                skipped: false,
                note: '',
                superset: p.superset,
                reason: p.reason,
                adviceText: p.advice.text,
                setsReason: p.setsReason,
                why: p.why,
                adviceType: p.advice.type,
                lastWeight: p.advice.lastWeight,
                // anderes Studio auf Reisen: Volumen zählt, für die Gewichtsempfehlung aber ignorieren (andere Geräte)
                ...(plan?.trip?.gear === 'otherGym' ? { excluded: true } : {}),
              })),
          };
          mutate((d) => {
            // Ein noch offenes Training geht nie verloren: mit erledigten Sätzen wird es als abgeschlossen gespeichert
            // (nur erledigte Sätze, Ende = letzter abgehakter Satz); nur ein leeres offenes Training wird verworfen.
            for (const x of d.sessions) {
              if (x.status !== 'active') continue;
              const doneAt = x.exercises.flatMap((e) => e.sets.filter((y) => y.done).map((y) => y.doneAt ?? x.startedAt));
              if (!doneAt.length) {
                // nichts abgehakt: nicht still verlieren – in den Papierkorb (eingetragene Werte bleiben erhalten)
                binSession(d, x);
                tombstone(d, x.id);
                continue;
              }
              x.status = 'done';
              x.endedAt = Math.max(...doneAt, x.startedAt);
              x.exercises.forEach((e) => (e.sets = e.sets.filter((y) => y.done)));
              x.exercises = x.exercises.filter((e) => e.sets.length || e.skipped);
            }
            d.sessions = d.sessions.filter((s) => s.status !== 'active');
            d.sessions.push(session);
            // festhalten, was für heute geplant war (für Rückblick und Nachtragen)
            if (plan && plan.exercises.length) d.planLog = prunePlanLog({ ...(d.planLog ?? {}), [session.date]: slimPlan(plan) }, session.date);
          });
          return id;
        },
        updateSet: (sid, xu, setId, patch) =>
          mutSession(sid, (s) => {
            const se = s.exercises.find((e) => e.uid === xu);
            const st = se?.sets.find((x) => x.id === setId);
            if (!st) return;
            // zuletzt gesehener Stand dieses Satzes (auch von einem anderen Gerät mit abweichender Uhr) – eine spätere
            // Bearbeitung muss immer jünger sein, sonst verlöre eine Korrektur gegen ein Abhaken mit vorgehender Uhr
            const seen = Math.max(st.doneAt ?? 0, st.editedAt ?? 0);
            // nachgetragenes Training: kein Zeitpunkt von heute (Dauer wird beim Speichern geschätzt)
            if (patch.done === true && !st.done) st.doneAt = s.backfill ? undefined : Date.now();
            if (patch.done === false) st.doneAt = undefined;
            Object.assign(st, patch);
            // Zeitpunkt auch beim Zurücknehmen des Abhakens – sonst brächte ein älterer „erledigt“-Stand eines anderen
            // Geräts den Satz beim Abgleich wieder zurück
            // Nur die Notiz geändert: kein Leistungs-Änderungszeitpunkt (Notiz hat einen eigenen, siehe stampChanged) –
            // sonst würde eine Notiz eine gleichzeitige Korrektur auf einem anderen Gerät überstimmen
            const perf = Object.keys(patch).some((k) => k !== 'note');
            if ((st.done && perf) || patch.done === false) st.editedAt = Math.max(Date.now(), seen + 1);
          }),
        setWeightFrom: (sid, xu, setId, weight) =>
          mutSession(sid, (s) => {
            const se = s.exercises.find((e) => e.uid === xu);
            if (!se) return;
            const i = se.sets.findIndex((x) => x.id === setId);
            if (i < 0) return;
            const seen = Math.max(se.sets[i].doneAt ?? 0, se.sets[i].editedAt ?? 0);
            se.sets[i].weight = weight;
            if (se.sets[i].done) se.sets[i].editedAt = Math.max(Date.now(), seen + 1);
            for (let k = i + 1; k < se.sets.length; k++) if (!se.sets[k].done) se.sets[k].weight = weight;
          }),
        addSet: (sid, xu) =>
          mutSession(sid, (s) => {
            const se = s.exercises.find((e) => e.uid === xu);
            if (!se) return;
            const last = se.sets[se.sets.length - 1];
            se.sets.push({ id: uid(), weight: last?.weight ?? se.recWeight, reps: last?.reps ?? null, repsL: last?.repsL, repsR: last?.repsR, rir: last?.rir ?? se.targetRir, failure: false, done: false, note: '' });
          }),
        removeSet: (sid, xu, setId) =>
          mutate((d) => {
            const se = d.sessions.find((x) => x.id === sid)?.exercises.find((e) => e.uid === xu);
            if (!se) return;
            // gelöschter erledigter Satz: Löschmarke, damit ihn ein anderes Gerät beim Abgleich nicht zurückbringt
            if (se.sets.some((x) => x.id === setId && x.done)) tombstone(d, setId);
            se.sets = se.sets.filter((x) => x.id !== setId);
          }),
        patchExercise: (sid, xu, patch) =>
          mutSession(sid, (s) => {
            const se = s.exercises.find((e) => e.uid === xu);
            if (se) Object.assign(se, patch);
          }),
        trimSession: (sid, keep) =>
          mutSession(sid, (s) => {
            for (const se of s.exercises) {
              if (!(se.uid in keep) || se.skipped) continue;
              const open = se.sets.filter((x) => !x.done);
              const cut = open.length - Math.max(0, keep[se.uid]);
              if (cut <= 0) continue;
              const drop = new Set(open.slice(open.length - cut).map((x) => x.id));
              se.sets = se.sets.filter((x) => !drop.has(x.id));
              se.missed = (se.missed ?? 0) + cut;
              if (!se.sets.some((x) => x.done) && !se.sets.length) se.skipped = true;
            }
          }),
        missExercise: (sid, xu, undo) =>
          mutSession(sid, (s) => {
            const se = s.exercises.find((e) => e.uid === xu);
            if (!se) return;
            if (undo) {
              const n = se.missed ?? 0;
              const last = se.sets[se.sets.length - 1];
              for (let i = 0; i < n; i++)
                se.sets.push({ id: uid(), weight: last?.weight ?? se.recWeight, reps: last?.reps ?? null, rir: last?.rir ?? se.targetRir, failure: false, done: false, note: '' });
              se.missed = undefined;
              se.skipped = false;
              return;
            }
            const open = se.sets.filter((x) => !x.done);
            if (!open.length) return;
            se.missed = open.length;
            if (se.sets.some((x) => x.done)) se.sets = se.sets.filter((x) => x.done);
            else se.skipped = true;
          }),
        addExerciseToSession: (sid, exercise, afterUid, setsOverride) =>
          {
            const opt0 = optimalSetsFor(get() as unknown as AppData, exercise, sid);
            const opt = setsOverride ? { ...opt0, sets: setsOverride, reason: 'Zusatzübung („Noch Zeit?“) – passend zu Plan und Erholung.' } : opt0;
            // Gewicht vom letzten Mal (bzw. empfohlene Steigerung) direkt eintragen
            const prior = get().sessions.filter((x) => x.id !== sid);
            const tr = styleTarget(exercise, exercise.targetRir, exerciseStyle(exercise.id, prior)).targetRir;
            const adv = adviseExercise(exercise, prior, { settings: get().settings, checkIns: get().checkIns }, undefined, undefined, tr);
            mutSession(sid, (s) => {
            const se: SessionExercise = {
              uid: uid(),
              exerciseId: exercise.id,
              sets: emptySets(opt.sets, adv.weight, adv.repTarget, tr),
              setsReason: opt.reason,
              adviceText: adv.text,
              adviceType: adv.type,
              lastWeight: adv.lastWeight,
              repMin: exercise.repMin,
              repMax: adv.repMax ?? exercise.repMax,
              targetRir: tr,
              restSec: exercise.restSec,
              recWeight: adv.weight,
              skipped: false,
              note: '',
              reason: 'Manuell hinzugefügt',
            };
            const i = afterUid ? s.exercises.findIndex((e) => e.uid === afterUid) : -1;
            if (i >= 0) s.exercises.splice(i + 1, 0, se);
            else s.exercises.push(se);
          });
          },
        swapExercise: (sid, xu, exercise) => {
          const prior = get().sessions.filter((x) => x.id !== sid);
          const tr = styleTarget(exercise, exercise.targetRir, exerciseStyle(exercise.id, prior)).targetRir;
          const adv = adviseExercise(exercise, prior, { settings: get().settings, checkIns: get().checkIns }, undefined, undefined, tr);
          let outUid = xu;
          mutSession(sid, (s) => {
            const i = s.exercises.findIndex((e) => e.uid === xu);
            const old = s.exercises[i];
            if (!old) return;
            const done = old.sets.filter((x) => x.done);
            const open = old.sets.filter((x) => !x.done);
            const oldName = get().exercises.find((e) => e.id === old.exerciseId)?.name;
            // immer neue Kennungen: eine Kennung gehört genau einer Übung bzw. einem Satz (sonst könnte beim Abgleich die
            // Leistung der alten Übung bei der neuen landen); die alte Übung ohne erledigten Satz wird entfernt (Vermerk)
            const fresh: SessionExercise = {
              uid: uid(),
              exerciseId: exercise.id,
              superset: done.length ? undefined : old.superset,
              repMin: exercise.repMin,
              repMax: adv.repMax ?? exercise.repMax,
              targetRir: tr,
              restSec: exercise.restSec,
              recWeight: adv.weight,
              adviceText: adv.text,
              adviceType: adv.type,
              lastWeight: adv.lastWeight,
              reason: oldName ? `Ausgetauscht (statt ${oldName})` : 'Ausgetauscht',
              // Satz-Begründung, Übungserklärung und Live-/Aufwärm-Status gehörten zur alten Übung
              skipped: false,
              note: '',
              // offene Sätze mit dem Gewicht vom letzten Mal (bzw. Empfehlung) und Ziel-Wiederholungen füllen
              sets: (open.length ? open : done.map(() => ({ id: uid(), weight: null, reps: null, rir: null, failure: false, done: false, note: '' }) as SetLog)).map((x) => ({
                ...x,
                id: uid(),
                weight: adv.weight,
                reps: adv.repTarget,
                rir: tr,
                repsL: undefined,
                repsR: undefined,
              })),
            };
            if (done.length) {
              // alte Übung behält ihre erledigten Sätze – als abgeschlossen
              old.sets = done;
              s.exercises.splice(i + 1, 0, fresh);
            } else s.exercises[i] = fresh;
            if (s.pickUid === xu) s.pickUid = fresh.uid;
            outUid = fresh.uid;
          });
          return outUid;
        },
        deferExercise: (sid, xu) =>
          mutSession(sid, (s) => {
            const i = s.exercises.findIndex((e) => e.uid === xu);
            if (i < 0) return;
            const [se] = s.exercises.splice(i, 1);
            s.exercises.push(se);
            if (s.pickUid === xu) s.pickUid = undefined;
          }),
        moveExerciseBefore: (sid, xu, before) =>
          mutSession(sid, (s) => {
            const i = s.exercises.findIndex((e) => e.uid === xu);
            if (i < 0 || xu === before) return;
            const [se] = s.exercises.splice(i, 1);
            const j = s.exercises.findIndex((e) => e.uid === before);
            s.exercises.splice(j < 0 ? s.exercises.length : j, 0, se);
          }),
        pickExercise: (sid, xu) =>
          mutSession(sid, (s) => {
            if (s.pickUid === xu && s.pickAt && Date.now() - s.pickAt < 1000) return;
            s.pickUid = xu;
            s.pickAt = Date.now();
          }),
        moveExercise: (sid, xu, dir) =>
          mutSession(sid, (s) => {
            const i = s.exercises.findIndex((e) => e.uid === xu);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= s.exercises.length) return;
            [s.exercises[i], s.exercises[j]] = [s.exercises[j], s.exercises[i]];
          }),
        finishSession: (sid, prs) => {
          const before = get().sessions.find((x) => x.id === sid);
          const now = Date.now();
          if (before && !before.backfill) {
            const cal = calibrateTime(before, get().settings.timeFactor || 1, get().settings.timeSamples || 0, now);
            if (cal.ratio != null)
              mutate((d) => {
                d.settings.timeFactor = cal.factor;
                d.settings.timeSamples = cal.samples;
              });
          }
          mutSession(sid, (s) => {
            s.status = 'done';
            // Training von einem früheren Tag nachträglich gespeichert: Ende = letzter abgehakter Satz, nicht „jetzt“
            const doneAt = s.exercises.flatMap((e) => e.sets.filter((y) => y.done).map((y) => y.doneAt ?? s.startedAt));
            if (s.backfill) {
              // nachgetragen: Dauer grob aus der Satzzahl (~3,5 min pro Satz inkl. Pause)
              const n = doneAt.length;
              s.endedAt = s.startedAt + Math.min(150, Math.max(20, Math.round(n * 3.5))) * 60_000;
            } else s.endedAt = s.date < dateKey() && doneAt.length ? Math.max(...doneAt, s.startedAt) : Date.now();
            s.prs = prs;
            // leere Sätze entfernen
            s.exercises.forEach((e) => (e.sets = e.sets.filter((x) => x.done)));
            s.exercises = s.exercises.filter((e) => e.sets.length || e.skipped);
          });
          // ohne einen einzigen erledigten Satz gibt es nichts zu speichern → verwerfen statt leerer Einheit
          const after = get().sessions.find((x) => x.id === sid);
          if (after && !after.exercises.length)
            mutate((d) => {
              binSession(d, before);
              tombstone(d, sid);
              d.sessions = d.sessions.filter((x) => x.id !== sid);
            });
          get().runAdaptation();
        },
        runAdaptation: () => {
          const { map } = computeVolumeAdjust(get() as unknown as AppData);
          const kc = autoCalorieChange(get() as unknown as AppData);
          // nichts zu ändern (häufigster Fall beim Start): nicht speichern – kein unnötiger Schreibvorgang, kein „geändert“
          if (!kc && JSON.stringify(map) === JSON.stringify(get().volumeAdjust ?? {})) return;
          mutate((d) => {
            d.volumeAdjust = map;
            if (kc) applyCalorieChange(d, kc.delta, kc.reason, true);
          });
        },
        backfillSession: (date, from) => {
          if (get().sessions.some((x) => x.status === 'active')) return null;
          const id = uid();
          const exMap = new Map(get().exercises.map((e) => [e.id, e]));
          const src = from.session;
          const plan = from.plan;
          // Uhrzeit wie beim Vorlage-Training, sonst 18 Uhr
          const t = src ? new Date(src.startedAt) : null;
          const startedAt = new Date(`${date}T${t ? `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : '18:00'}:00`).getTime();
          const exercises: SessionExercise[] = src
            ? src.exercises
                .filter((e) => !e.skipped && exMap.has(e.exerciseId))
                .map((e) => ({
                  ...structuredClone(e),
                  uid: uid(),
                  feedback: undefined,
                  sets: e.sets.map((x) => ({ id: uid(), weight: x.weight, reps: x.reps, rir: x.rir, failure: false, done: false, note: '', ...(x.repsL != null ? { repsL: x.repsL, repsR: x.repsR } : {}) })),
                }))
            : (plan?.exercises ?? [])
                .filter((p) => exMap.has(p.exerciseId))
                .map((p) => ({
                  uid: uid(),
                  exerciseId: p.exerciseId,
                  sets: emptySets(p.sets, p.recWeight, p.repTarget, p.targetRir),
                  repMin: p.repMin,
                  repMax: p.repMax,
                  targetRir: p.targetRir,
                  restSec: p.restSec,
                  recWeight: p.recWeight,
                  skipped: false,
                  note: '',
                }));
          const session: Session = {
            id,
            date,
            startedAt,
            status: 'active',
            backfill: true,
            title: src?.title ?? plan?.label ?? 'Training',
            split: (src?.split ?? plan?.templateId ?? 'custom') as Session['split'],
            plannedMinutes: src?.plannedMinutes ?? plan?.minutes ?? get().settings.defaultMinutes,
            ...(src?.location ? { location: src.location } : {}),
            exercises,
          };
          mutate((d) => {
            d.sessions.push(session);
            d.sessions.sort((a, b) => a.startedAt - b.startedAt);
            d.timer = null;
          });
          return id;
        },
        restoreFromTrash: (sid) =>
          mutate((d) => {
            const t = (d.trash ?? []).find((x) => x.session.id === sid);
            if (!t) return;
            const sess = structuredClone(isDraft(t.session) ? current(t.session) : t.session);
            sess.id = uid();
            const hasDone = sess.exercises.some((e) => e.sets.some((x) => x.done));
            const otherActive = d.sessions.some((x) => x.status === 'active');
            if (!hasDone && otherActive) return; // nichts Abgehaktes und ein anderes Training läuft → erst dieses beenden
            if (!hasDone) sess.status = 'active';
            else if (sess.status === 'active') {
              const doneAt = sess.exercises.flatMap((e) => e.sets.filter((y) => y.done).map((y) => y.doneAt ?? sess.startedAt));
              sess.status = 'done';
              sess.endedAt = Math.max(...doneAt, sess.startedAt);
              sess.exercises.forEach((e) => (e.sets = e.sets.filter((y) => y.done)));
              sess.exercises = sess.exercises.filter((e) => e.sets.length || e.skipped);
            }
            d.sessions.push(sess);
            d.sessions.sort((a, b) => a.startedAt - b.startedAt);
            d.trash = (d.trash ?? []).filter((x) => x.session.id !== sid);
          }),
        discardSession: (sid) =>
          mutate((d) => {
            binSession(d, d.sessions.find((x) => x.id === sid));
            tombstone(d, sid);
            d.sessions = d.sessions.filter((s) => s.id !== sid);
            d.timer = null;
          }),
        deleteSession: (sid) =>
          mutate((d) => {
            binSession(d, d.sessions.find((x) => x.id === sid));
            tombstone(d, sid);
            d.sessions = d.sessions.filter((s) => s.id !== sid);
          }),
        saveCheckIn: (date, c) =>
          mutate((d) => {
            d.checkIns[date] = c;
          }),
        addBody: (e) =>
          mutate((d) => {
            const existing = d.body.find((b) => b.date === e.date);
            if (existing) Object.assign(existing, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null && v !== '')), { editedAt: Date.now() });
            else d.body.push({ ...e, id: uid(), editedAt: Date.now() });
            d.body.sort((a, b) => (a.date < b.date ? -1 : 1));
            const latest = [...d.body].reverse().find((b) => b.weight);
            if (latest?.weight) d.profile.weight = latest.weight;
          }),
        removeBody: (id) =>
          mutate((d) => {
            tombstone(d, id);
            d.body = d.body.filter((b) => b.id !== id);
          }),
        addActivity: (a) =>
          mutate((d) => {
            d.activities.push({ ...a, id: uid() });
            d.activities.sort((x, y) => (x.date < y.date ? -1 : 1));
          }),
        confirmActivity: (id, happened) =>
          mutate((d) => {
            const a = d.activities.find((x) => x.id === id);
            if (!a) return;
            if (happened) delete a.planned;
            else {
              tombstone(d, id);
              d.activities = d.activities.filter((x) => x.id !== id);
            }
          }),
        updateActivity: (id, patch) =>
          mutate((d) => {
            const a = d.activities.find((x) => x.id === id);
            if (!a) return;
            Object.assign(a, patch);
            if (patch.minutes == null && 'minutes' in patch) delete a.minutes;
            if (a.planned && a.date <= dateKey()) delete a.planned;
          }),
        saveTrip: (t) =>
          mutate((d) => {
            d.trips ??= [];
            const [from, to] = t.from <= t.to ? [t.from, t.to] : [t.to, t.from];
            const cur = t.id ? d.trips.find((x) => x.id === t.id) : undefined;
            if (cur) Object.assign(cur, { ...t, from, to });
            else d.trips.push({ ...t, from, to, id: uid() });
            d.trips.sort((a, b) => (a.from < b.from ? -1 : 1));
          }),
        removeTrip: (id) =>
          mutate((d) => {
            tombstone(d, id);
            d.trips = (d.trips ?? []).filter((x) => x.id !== id);
          }),
        removeActivity: (id) =>
          mutate((d) => {
            tombstone(d, id);
            d.activities = d.activities.filter((x) => x.id !== id);
          }),
        addFood: (date, f) =>
          mutate((d) => {
            d.nutrition[date] ??= { entries: [], creatine: false };
            d.nutrition[date].entries.push({ ...f, id: uid() });
          }),
        logFood: (date, food, grams, source, meal) =>
          mutate((d) => {
            const id = upsertFood(d, food, uid);
            const f = d.foods!.find((x) => x.id === id)!;
            d.nutrition[date] ??= { entries: [], creatine: false };
            d.nutrition[date].entries.push({ ...entryFrom(f, grams, source), ...(meal ? { meal } : {}), id: uid() });
          }),
        updateFood: (date, id, patch) =>
          mutate((d) => {
            const e = d.nutrition[date]?.entries.find((x) => x.id === id);
            if (!e) return;
            Object.assign(e, patch);
            e.editedAt = Date.now();
            // ausdrücklich gelöschte Werte (undefined) entfernen statt als Schlüssel stehen zu lassen
            for (const k of ['protein', 'carbs', 'fat', 'grams', 'parts'] as const) if (k in patch && patch[k] == null) delete e[k];
          }),
        setDayComplete: (date, v) =>
          mutate((d) => {
            d.nutrition[date] ??= { entries: [], creatine: false };
            d.nutrition[date].complete = v || undefined;
          }),
        saveRecipe: (r) => {
          let out = '';
          mutate((d) => {
            const item = recipeItem(r);
            d.foods ??= [];
            const cur = r.id ? d.foods.find((f) => f.id === r.id) : undefined;
            if (cur) {
              Object.assign(cur, item);
              out = cur.id;
            } else {
              out = uid();
              d.foods.push({ ...item, id: out, uses: 0, lastUsed: Date.now() });
            }
          });
          return out;
        },
        moveFood: (date, id, meal) =>
          mutate((d) => {
            const e = d.nutrition[date]?.entries.find((x) => x.id === id);
            if (e) e.meal = meal;
          }),
        setFoodImage: (id, image) =>
          mutate((d) => {
            const f = d.foods?.find((x) => x.id === id);
            if (f) f.image = image;
          }),
        removeFoodItem: (id) =>
          mutate((d) => {
            tombstone(d, id);
            d.foods = (d.foods ?? []).filter((x) => x.id !== id);
          }),
        removeFood: (date, id) =>
          mutate((d) => {
            tombstone(d, id);
            const n = d.nutrition[date];
            if (n) n.entries = n.entries.filter((e) => e.id !== id);
          }),
        setCreatine: (date, v) =>
          mutate((d) => {
            d.nutrition[date] ??= { entries: [], creatine: false };
            d.nutrition[date].creatine = v;
            d.nutrition[date].creatineAt = Date.now();
          }),
        setSleep: (date, h) =>
          mutate((d) => {
            d.nutrition[date] ??= { entries: [], creatine: false };
            d.nutrition[date].sleep = h;
          }),
        startTimer: (sec, label) => set({ timer: { endsAt: Date.now() + sec * 1000, total: sec, label } }),
        stopTimer: () => set({ timer: null }),
        adjustTimer: (sec) =>
          set((s) =>
            s.timer
              ? {
                  timer: {
                    ...s.timer,
                    endsAt: s.timer.endsAt + sec * 1000,
                    total: Math.max(5, s.timer.total + sec),
                    pausedLeft: s.timer.pausedLeft != null ? Math.max(0, s.timer.pausedLeft + sec) : undefined,
                  },
                }
              : {},
          ),
        pauseTimer: () =>
          set((s) => (s.timer && s.timer.pausedLeft == null ? { timer: { ...s.timer, pausedLeft: Math.max(0, (s.timer.endsAt - Date.now()) / 1000) } } : {})),
        resumeTimer: () =>
          set((s) =>
            s.timer && s.timer.pausedLeft != null ? { timer: { ...s.timer, endsAt: Date.now() + s.timer.pausedLeft * 1000, pausedLeft: undefined } } : {},
          ),
      };
    },
    {
      name: 'stimulus-data',
      version: DATA_VERSION,
      // Ältere Speicherstände unverändert übernehmen – die eigentliche Migration passiert in merge()/migrate()
      migrate: (persisted) => persisted as Store,
      storage: persistStorage,
      partialize: (s) => {
        const { hydrated, ...rest } = s;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rest)) if (typeof v !== 'function') out[k] = v;
        return out as unknown as Store;
      },
      merge: (persisted, current) => ({ ...current, ...migrate((persisted ?? {}) as Partial<AppData>) }),
      onRehydrateStorage: () => () => {
        // geladener Stand liegt schon gespeichert vor – nicht sofort wieder schreiben (außer Journal/altes Format sind nachzutragen)
        if (!needsRewrite) lastPersisted = persistedFields(useStore.getState());
        useStore.setState({ hydrated: true });
        freezeLater();
        warmPersistCache();
      },
    },
  ),
);

setMergeDefaults(defaultData);

export function exportData(): AppData {
  const s = useStore.getState();
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (typeof v !== 'function' && k !== 'hydrated') out[k] = v;
  return out as unknown as AppData;
}

// ───────────── Schnellaktionen Verfügbarkeit ─────────────
export const quick = {
  today: () => useStore.getState().setAvailability(dateKey(), 'yes'),
  tomorrow: () => useStore.getState().setAvailability(addDays(dateKey(), 1), 'yes'),
  sunday: () => {
    const t = dateKey();
    useStore.getState().setAvailability(endOfWeek(t), 'yes');
  },
  onlyOnceThisWeek: () =>
    useStore.getState().mutate((d) => {
      d.planOptions.weekCap = { count: 1, until: endOfWeek(dateKey()) };
    }),
  twoInARow: () =>
    useStore.getState().mutate((d) => {
      const t = dateKey();
      // nächste zwei aufeinanderfolgende Tage, die nicht als "nein" markiert sind
      for (let i = 0; i < 7; i++) {
        const a = addDays(t, i);
        const b = addDays(t, i + 1);
        if (d.availability[a] !== 'no' && d.availability[b] !== 'no') {
          d.availability[a] = 'yes';
          d.availability[b] = 'yes';
          break;
        }
      }
    }),
  toggleUncertain: () =>
    useStore.getState().mutate((d) => {
      d.planOptions.uncertain = !d.planOptions.uncertain;
    }),
  minutesToday: (m: number | null) => quick.dayMinutes(dateKey(), m),
  /** Tag bei Konflikt bevorzugen (z. B. lieber Mittwoch statt heute) */
  preferDay: (date: string, on = true) =>
    useStore.getState().mutate((d) => {
      const today = dateKey();
      const set = new Set((d.planOptions.preferDates ?? []).filter((x) => x >= today));
      if (on) set.add(date);
      else set.delete(date);
      d.planOptions.preferDates = [...set];
      d.availability[date] = 'yes';
    }),
  /** Trainingsdauer für einen Tag setzen (null = Standarddauer) */
  dayMinutes: (date: string, m: number | null) =>
    useStore.getState().mutate((d) => {
      const dm = { ...(d.planOptions.dayMinutes ?? {}) };
      if (m == null || (d.settings.autoMinutes !== true && m === d.settings.defaultMinutes)) delete dm[date];
      else dm[date] = m;
      // alte Einträge aufräumen
      const today = dateKey();
      for (const k of Object.keys(dm)) if (k < today) delete dm[k];
      d.planOptions.dayMinutes = dm;
      if (date === today) d.planOptions.todayMinutes = m == null ? null : { date, minutes: m };
    }),
  clearWeekCap: () =>
    useStore.getState().mutate((d) => {
      d.planOptions.weekCap = null;
    }),
};

// nur im Entwicklungsserver: Store für automatisierte Browser-Tests erreichbar (im Produktions-Build entfernt)
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __store?: typeof useStore }).__store = useStore;
export { persistJSON } from './records';
