// Leistungsoptimierung Stufe 1: Jeder optimierte Weg (Index, Zwischenspeicher, zerlegte Muskelzustände, Zeitfenster,
// zusammengesetzter Speichertext) muss BITGLEICH zum einfachen Ursprungsverfahren rechnen – auch in Randfällen, die in
// normalen Daten selten sind (Ereignisse genau auf Fenstergrenzen, ungeordnete Zeiten, Bruchteile, gleiche Ereignisse mit
// verschiedenen Check-ins im selben Lauf). Zufallsdaten mit festem Startwert → reproduzierbar.
import { freeze, produce } from 'immer';
import { computeMuscleState, eventsInRange, extendEvents, volumeCutoffs, sorenessFor, F_GREEN, F_RED, type StimulusEvent, type MuscleState } from '../src/engine/fatigue';
import { doneOnly, memoScope } from '../src/engine/memo';
import { exposures } from '../src/engine/progression';
import { exerciseStyle } from '../src/engine/style';
import { learnedRest } from '../src/engine/rest';
import { prSetIds } from '../src/engine/prs';
import { persistJSON } from '../src/lib/store';
import { assemble, decompose } from '../src/lib/records';
import { defaultData } from '../src/lib/store';
import { generateDemo } from '../src/lib/demo';
import { MUSCLE, MUSCLE_IDS } from '../src/lib/muscles';
import { HOUR, clamp } from '../src/lib/utils';
import type { CheckIn, MuscleId, Session } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
let seed = 4242;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const DAY = 86_400_000;
const T0 = Date.parse('2026-12-15T12:00:00Z');

/** Ursprungsverfahren (Stand a6f2af7): Muskelzustand über die ganze Liste, Ermüdung in eigener Schleife */
function referenceState(m: MuscleId, events: StimulusEvent[], at: number, checkIns: Record<string, CheckIn>): MuscleState {
  let vol7 = 0, vol14 = 0, direct7 = 0, indirect7 = 0, direct14 = 0, indirect14 = 0, load7 = 0;
  let lastDirect: number | null = null;
  let lastAny: number | null = null;
  const { from7, from14 } = volumeCutoffs(at);
  for (const e of events) {
    if (e.muscle !== m || e.t > at) continue;
    if (e.t >= from7) { vol7 += e.sets; load7 += e.load; if (e.direct) direct7 += e.sets; else indirect7 += e.sets; }
    if (e.t >= from14) { vol14 += e.sets; if (e.direct) direct14 += e.sets; else indirect14 += e.sets; }
    if (e.direct && (lastDirect == null || e.t > lastDirect)) lastDirect = e.t;
    if (lastAny == null || e.t > lastAny) lastAny = e.t;
  }
  const lastSets = lastAny == null ? 0 : events.filter((e) => e.muscle === m && e.t === lastAny).reduce((a, e) => a + e.sets, 0);
  const tau = MUSCLE[m].tau * HOUR;
  let fatigue = 0;
  for (const e of events) { if (e.muscle !== m || e.t > at) continue; fatigue += e.fatigue * Math.exp(-(at - e.t) / tau); }
  const soreness = sorenessFor(m, at, checkIns);
  const fatigueEff = fatigue + soreness * 1.2;
  const recovery = Math.round(100 * clamp((F_RED + 0.5 - fatigueEff) / (F_RED + 0.5 - 1.0), 0, 1));
  const hoursSince = lastAny == null ? Infinity : (at - lastAny) / HOUR;
  const notReady = (f: number, h: number) => f >= F_GREEN || (h < 24 && f >= 0.8);
  let color: MuscleState['color'];
  if (lastAny == null || hoursSince > 10 * 24) color = 'gray';
  else if (fatigueEff >= F_RED) color = 'red';
  else if (fatigueEff >= 3) color = 'orange';
  else if (notReady(fatigueEff, hoursSince)) color = 'yellow';
  else color = 'green';
  let readyAt = at;
  if (notReady(fatigueEff, hoursSince)) {
    const t = MUSCLE[m].tau;
    for (let h = 1; h <= 24 * 8; h++) { const f = fatigue * Math.exp(-h / t) + soreness * 1.2 * Math.exp(-h / 24); readyAt = at + h * HOUR; if (!notReady(f, hoursSince + h)) break; }
  }
  return { muscle: m, fatigue, fatigueEff, vol7, vol14, direct7, indirect7, direct14, indirect14, load7, lastDirect, lastAny, lastSets, recovery, color, readyAt, soreness };
}

const ev = (t: number, virtual = false): StimulusEvent => {
  const sets = Math.round(rnd() * 12) / 4 + rnd() * 1e-3; // Bruchteile → Summenreihenfolge zählt
  return { t, muscle: pick(MUSCLE_IDS), sets, fatigue: sets * (1 + rnd() * 0.3), direct: rnd() < 0.6, load: Math.round(rnd() * 900) / 3, ...(virtual ? { virtual: true } : {}) };
};

// 1 Zeitfenster: gleiche Ereignisse, gleiche Reihenfolge wie der einfache Filter – auch auf Grenzen, ungeordnet, mit Anhang
{
  let bad = 0;
  for (let r = 0; r < 200; r++) {
    const times = Array.from({ length: 30 }, () => T0 - Math.floor(rnd() * 20) * DAY + pick([0, HOUR, -HOUR]));
    const base = Array.from({ length: 300 }, () => ev(pick(times))); // viele gleiche Zeiten, ungeordnet
    const extra = Array.from({ length: 20 }, () => ev(T0 + Math.floor(rnd() * 5) * DAY, true));
    const all = extendEvents(r % 2 ? freeze(base) : base, extra);
    const lo = pick(times);
    const hi = lo + pick([0, DAY, 7 * DAY, 30 * DAY]);
    const naive = all.filter((e) => e.t > lo && e.t <= hi);
    const fast = memoScope(() => eventsInRange(all, lo, hi));
    if (naive.length !== fast.length || naive.some((e, i) => e !== fast[i])) bad++;
  }
  ok(bad === 0, `Zeitfenster (Grenzen exakt, ungeordnete Zeiten, angehängte Reize): ${bad} Abweichungen in 200 Fällen`);
}

// 2 Muskelzustand: zerlegt (Historie + Anhang), zwischengespeichert, eingefroren – bitgleich zum Ursprungsverfahren
{
  let bad = 0;
  let checked = 0;
  for (let r = 0; r < 120; r++) {
    const base = Array.from({ length: 400 }, () => ev(T0 - Math.floor(rnd() * 30 * DAY) + (rnd() < 0.2 ? 0 : 0)));
    const frozenBase = r % 3 === 0 ? freeze(base) : base;
    const day = (k: number) => new Date(T0 + k * DAY).toISOString().slice(0, 10);
    const ci: Record<string, CheckIn> = { [day(0)]: { sleepHours: 7, sleepQuality: 3, energy: 3, stress: 2, soreness: { [pick(MUSCLE_IDS)]: 3 } } };
    const extras: StimulusEvent[] = [];
    memoScope(() => {
      for (let d = 0; d < 6; d++) {
        const at = T0 + d * DAY + pick([0, 5 * HOUR]);
        const all = extendEvents(frozenBase, extras.slice());
        for (const m of MUSCLE_IDS) {
          for (const c of [ci, {}] as Record<string, CheckIn>[]) {
            const a = computeMuscleState(m, all, at, c);
            const b = referenceState(m, base.concat(extras), at, c);
            checked++;
            if (JSON.stringify(a) !== JSON.stringify(b)) bad++;
          }
        }
        for (let k = 0; k < 8; k++) extras.push(ev(at + HOUR, true));
      }
    });
  }
  ok(bad === 0, `Muskelzustände (Historie + geplante Reize, je mit und ohne Check-in im selben Lauf): ${bad} Abweichungen in ${checked} Vergleichen`);
}

// 3 Auswertungen über die Trainingshistorie: zwischengespeichert (eingefroren/Lauf) = ohne Zwischenspeicher
{
  const d = generateDemo(defaultData(), 30);
  const plain = structuredClone(d.sessions);
  const frozen = freeze(structuredClone(d.sessions), true);
  const ids = [...new Set(plain.flatMap((s) => s.exercises.map((e) => e.exerciseId)))];
  const doneP = plain.filter((s) => s.status === 'done');
  const last = doneP[doneP.length - 1];
  let bad = 0;
  for (const id of ids) {
    const ex = d.exercises.find((e) => e.id === id)!;
    const ref = JSON.stringify([exposures(id, plain), exerciseStyle(id, plain), learnedRest(ex, plain), [...prSetIds(plain, last, ex)]]);
    const viaFrozen = JSON.stringify([exposures(id, frozen), exerciseStyle(id, frozen), learnedRest(ex, frozen), [...prSetIds(frozen, frozen[frozen.length - 1], ex)]]);
    const viaScope = memoScope(() => JSON.stringify([exposures(id, plain), exerciseStyle(id, plain), learnedRest(ex, plain), [...prSetIds(plain, last, ex)]]));
    // zweimal hintereinander (aus dem Zwischenspeicher) und umgedrehte Rückgabe darf den Speicher nicht verändern
    exposures(id, frozen).reverse();
    const again = JSON.stringify([exposures(id, frozen), exerciseStyle(id, frozen), learnedRest(ex, frozen), [...prSetIds(frozen, frozen[frozen.length - 1], ex)]]);
    if (ref !== viaFrozen || ref !== viaScope || ref !== again) bad++;
  }
  ok(bad === 0, `Verlauf, Stil, gelernte Pause, Rekorde: zwischengespeichert = direkt (${ids.length} Übungen, ${bad} Abweichungen)`);
  // Abhaken im laufenden Training (neue Gesamtliste, abgeschlossene Trainings dieselben Objekte) → gleiche Liste der
  // abgeschlossenen; jede Änderung an einem abgeschlossenen Training → neue Liste und neues Ergebnis
  {
    const act = { ...structuredClone(frozen[frozen.length - 1]), id: 'laufend', status: 'active' as const };
    const s1 = Object.freeze([...frozen, freeze(act, true)]) as Session[];
    const act2 = freeze({ ...act, exercises: act.exercises.map((e, i) => (i ? e : { ...e, sets: e.sets.map((x, k) => (k ? x : { ...x, weight: (x.weight ?? 0) + 2.5 })) })) }, true);
    const s2 = Object.freeze([...frozen, act2]) as Session[];
    const same = doneOnly(s1) === doneOnly(s2);
    const id0 = ids[0];
    const before = JSON.stringify(exposures(id0, s2));
    // abgeschlossenes Training geändert (Korrektur): neue Liste, Ergebnis entspricht der direkten Berechnung
    const idx = frozen.findIndex((s) => s.status === 'done' && s.exercises.some((e) => e.exerciseId === id0));
    const corrected = freeze({ ...frozen[idx], exercises: frozen[idx].exercises.map((e) => (e.exerciseId !== id0 ? e : { ...e, sets: e.sets.map((x) => ({ ...x, reps: (x.reps ?? 0) + 1 })) })) }, true);
    const s3 = Object.freeze(frozen.map((s, i) => (i === idx ? corrected : s)).concat([act2])) as Session[];
    const changed = doneOnly(s3) !== doneOnly(s2);
    const plain3 = structuredClone([...s3]);
    const exact = JSON.stringify(exposures(id0, s3)) === JSON.stringify(exposures(id0, plain3)) && JSON.stringify(exposures(id0, s3)) !== before;
    ok(same && changed && exact, `Liste abgeschlossener Trainings: beim Abhaken dieselbe (${same}), nach Korrektur eines abgeschlossenen neu (${changed}), Ergebnis = direkte Berechnung (${exact})`);
  }
  // neuer Datenstand (immer erzeugt neue Objekte) → neues Ergebnis, nie das alte aus dem Zwischenspeicher
  const id0 = ids[0];
  const before = exposures(id0, frozen).length;
  const next = produce(frozen, (dr: Session[]) => {
    const s = JSON.parse(JSON.stringify(dr.find((x) => x.status === 'done' && x.exercises.some((e) => e.exerciseId === id0))!)) as Session;
    s.id = 'neu';
    s.startedAt = s.endedAt = T0 + DAY;
    dr.push(s);
  });
  ok(exposures(id0, next).length === before + 1, `neuer Stand wird neu ausgewertet (${before} → ${exposures(id0, next).length} Einheiten)`);
}

// 4 Speichertext: zusammengesetzt = JSON.stringify (auch undefined, NaN, Funktionen, leere Objekte, verschachtelt)
{
  let bad = 0;
  for (let r = 0; r < 300; r++) {
    const leaf = (): unknown => pick([1, 0.1 + rnd(), -0, NaN, Infinity, 'ä"\n', null, undefined, true, [], {}, [undefined, () => 1], { a: undefined, b: [1, { c: NaN }] }]);
    const obj: Record<string, unknown> = {};
    for (let k = 0; k < 6; k++) obj[`k${k}`] = rnd() < 0.5 ? Array.from({ length: 4 }, () => ({ x: leaf(), y: [leaf()] })) : { p: leaf(), q: { r: leaf() } };
    obj.fn = () => 1;
    const v = { state: freeze(obj, true), version: 5 };
    if (persistJSON(v) !== JSON.stringify(v) || persistJSON(v) !== JSON.stringify(v)) bad++;
  }
  ok(bad === 0, `Speichertext gleich JSON.stringify (300 Zufallsstände, je zweimal): ${bad} Abweichungen`);
  // Einzeldatensätze: zerlegt und wieder zusammengesetzt = JSON.stringify – auch mit wiederverwendeter Zerlegung
  // unveränderter Bereiche über eine Folge von Änderungen (wie beim Abhaken, Notieren, Löschen)
  let badR = 0;
  let st = freeze(structuredClone(generateDemo(defaultData(), 20)), true) as unknown as Record<string, unknown>;
  for (let r = 0; r < 200; r++) {
    st = produce(st, (d: Record<string, unknown>) => {
      const ss = d.sessions as Session[];
      const s = ss[Math.floor(rnd() * ss.length)];
      const op = Math.floor(rnd() * 5);
      if (op === 0) s.exercises[0].sets[0].reps = (s.exercises[0].sets[0].reps ?? 0) + 1;
      else if (op === 1) s.exercises[0].note = 'n' + r;
      else if (op === 2 && ss.length > 9) ss.splice(ss.indexOf(s), 1);
      else if (op === 3) (d.nutrition as Record<string, unknown>)[`2027-01-${String((r % 28) + 1).padStart(2, '0')}`] = { entries: [], creatine: r % 2 === 0 };
      else d.updatedAt = r;
    });
    const v = { state: st, version: 5 };
    const recs = decompose(v);
    if (assemble((k) => recs.get(k)) !== JSON.stringify(v)) badR++;
  }
  ok(badR === 0, `Einzeldatensätze zusammengesetzt = JSON.stringify (200 aufeinanderfolgende Änderungen): ${badR} Abweichungen`);
}

console.log(fails ? `FEHLER: ${fails} Prüfungen fehlgeschlagen` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as unknown as { process: { exitCode: number } }).process.exitCode = 1;
