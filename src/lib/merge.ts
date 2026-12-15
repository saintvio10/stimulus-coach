import type { AppData, BodyEntry, Session, SessionExercise, SetLog } from './types';
import { applyFields, mergeFields } from './fields';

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
/** Inhalt eines Trainings ohne Kennungen: Übungen mit ihren erledigten Sätzen */
const doneSignature = (s: Session) =>
  JSON.stringify(s.exercises.map((e) => [e.exerciseId, e.sets.filter((x) => x.done).map((x) => [x.weight, x.reps, x.repsL ?? null, x.repsR ?? null])]).filter(([, sets]) => (sets as unknown[]).length));
/** dasselbe Training unter zwei Kennungen (z. B. doppelt importiert)? */
const sameTraining = (a: Session, b: Session) =>
  a.status === 'done' && b.status === 'done' && a.date === b.date && Math.abs(a.startedAt - b.startedAt) < 60_000 && doneSets(a) > 0 && doneSignature(a) === doneSignature(b);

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
    const sameTime = d.sessions.findIndex((s) => s.id !== inc.id && s.date === inc.date && Math.abs(s.startedAt - inc.startedAt) < 60_000);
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
    } else if (sameTime >= 0) {
      report.skipped++;
    } else {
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

/** Löschmarkierungen (Tombstones): id → Zeitpunkt; verhindern, dass ein anderes Gerät Gelöschtes wieder einspielt */
export type Tombstones = Record<string, number>;
// Löschmarker: so lange bleibt eine Löschung wirksam, auch wenn ein anderes Gerät lange offline war
const TOMBSTONE_DAYS = 365;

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

/** Satz nach dem letzten Abhaken/Korrigieren gelöscht (Löschmarke)? */
const deletedAfter = (x: SetLog, tomb: Tombstones) => tomb[x.id] != null && tomb[x.id] >= setTime(x);

/**
 * Zwei Fassungen derselben Übung: Grundlage ist die zuletzt geänderte (Reihenfolge, offene Sätze, Werte, Notiz).
 * Pro Satz gilt der zuletzt abgehakte/korrigierte/zurückgenommene Stand; erledigte Sätze der älteren Fassung gehen nie
 * verloren – außer sie wurden danach ausdrücklich gelöscht.
 */
function mergeExercise(newer: SessionExercise, older: SessionExercise, tomb: Tombstones): SessionExercise {
  const out: SessionExercise = structuredClone(newer);
  out.sets = out.sets.filter((x) => !deletedAfter(x, tomb));
  for (const os of older.sets) {
    const i = out.sets.findIndex((x) => x.id === os.id);
    if (i < 0) {
      if (os.done && !deletedAfter(os, tomb) && !newer.sets.some((x) => x.id === os.id)) out.sets.push(structuredClone(os));
      continue;
    }
    const bs = out.sets[i];
    const to = setTime(os);
    const tb = setTime(bs);
    // neuer abgehakt/korrigiert/zurückgenommen – ohne Zeitpunkte (ältere Daten) schlägt „erledigt“ „offen“
    if (to > tb || (to === tb && to === 0 && os.done && !bs.done)) out.sets[i] = structuredClone(os);
  }
  return out;
}

/**
 * Zwei Stände derselben Einheit zusammenführen. Training und Übungen: die zuletzt geänderte Fassung gilt (auch für
 * entfernte Übungen, offene Sätze, Notizen, Reihenfolge); Übungen, die nur ein Gerät hinzugefügt hat, bleiben erhalten;
 * Sätze: siehe mergeExercise. ua/ub = Zeitpunkt des jeweiligen Gesamtstands (nur bei gleichem Änderungszeitpunkt).
 */
function mergeSession(a: Session, b: Session, ua: number, ub: number, tomb: Tombstones): Session {
  const [base, other, aIsBase] = newerFirst(a, b, sessionTime(a), sessionTime(b), ua, ub);
  const [uBase, uOther] = aIsBase ? [ua, ub] : [ub, ua];
  const out: Session = structuredClone(base);
  out.exercises = base.exercises.map((be) => {
    const oe = other.exercises.find((e) => e.uid === be.uid);
    if (!oe) return mergeExercise(be, be, tomb);
    const [ne, oldE] = newerFirst(be, oe, exerciseTime(be), exerciseTime(oe), uBase, uOther);
    return mergeExercise(ne, oldE, tomb);
  });
  // nur auf dem anderen Gerät hinzugefügte Übungen (auch noch ohne erledigten Satz) gehen nicht verloren
  for (const oe of other.exercises) if (!out.exercises.some((e) => e.uid === oe.uid)) out.exercises.push(mergeExercise(oe, oe, tomb));
  out.modifiedAt = Math.max(a.modifiedAt ?? 0, b.modifiedAt ?? 0) || undefined;
  if (out.modifiedAt === undefined) delete out.modifiedAt;
  // Bewertung „Wie war's?“: die zuletzt abgegebene gilt
  const rated = [a, b].filter((x) => x.rpe != null).sort((x, y) => (y.rpeAt ?? 0) - (x.rpeAt ?? 0))[0];
  if (rated) {
    out.rpe = rated.rpe;
    out.rpeAt = rated.rpeAt;
  }
  if (a.status === 'done' || b.status === 'done') {
    out.status = 'done';
    out.endedAt = Math.max(a.endedAt ?? 0, b.endedAt ?? 0) || out.endedAt;
    // abgeschlossene Einheiten enthalten nur erledigte Sätze
    out.exercises.forEach((e) => (e.sets = e.sets.filter((x) => x.done)));
    out.exercises = out.exercises.filter((e) => e.sets.length || e.skipped);
  }
  return out;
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
  const d: AppData = structuredClone(newer);
  d.settings = { ...structuredClone(newer.settings), supabase: { ...local.settings.supabase } };
  const tomb: Tombstones = {};
  for (const t of [local.deleted ?? {}, remote.deleted ?? {}]) for (const [k, v] of Object.entries(t)) if (now - v < TOMBSTONE_DAYS * 86400_000) tomb[k] = Math.max(tomb[k] ?? 0, v);
  d.deleted = tomb;
  const alive = (id: string) => !(id in tomb);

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
  for (const s of local.sessions ?? []) if (alive(s.id)) byId.set(s.id, structuredClone(s));
  for (const s of remote.sessions ?? []) {
    if (!alive(s.id)) continue;
    const cur = byId.get(s.id);
    byId.set(s.id, cur ? mergeSession(cur, s, local.updatedAt ?? 0, remote.updatedAt ?? 0, tomb) : structuredClone(s));
  }
  let sessions = [...byId.values()];
  // Duplikate mit anderer ID (gleicher Tag, Start < 1 min auseinander) – z. B. doppelter Import
  // (feste Reihenfolge auch bei gleicher Startzeit: Ergebnis unabhängig davon, welches Gerät zusammenführt)
  const byStart = (a: Session, b: Session) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  sessions.sort(byStart);
  // Nur echte Duplikate entfernen: abgeschlossen, gleicher Tag, Start < 1 min auseinander UND inhaltsgleich (dieselben
  // Übungen und erledigten Sätze). Vorher reichte die Startzeit – ein direkt nach dem letzten gestartetes Training wurde
  // beim Abgleich als „Duplikat“ gelöscht (samt Sätzen), ebenso ein abgeschlossenes bei gleicher Satzzahl (Befund N4).
  sessions = sessions.filter((s, i) => !sessions.some((o, j) => j !== i && o.id !== s.id && sameTraining(o, s) && o.id < s.id));
  // höchstens ein laufendes Training
  const active = sessions.filter((s) => s.status === 'active').sort((a, b) => lastActivity(b) - lastActivity(a));
  for (const s of active.slice(1)) {
    if (!doneSets(s)) {
      sessions = sessions.filter((x) => x.id !== s.id);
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
      d.nutrition[day] = { entries, creatine, ...(creatineAt ? { creatineAt } : {}), sleep: n.sleep ?? cur?.sleep, complete: n.complete ?? cur?.complete };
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
