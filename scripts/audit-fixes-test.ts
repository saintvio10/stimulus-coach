// Absicherung der Audit-Befunde vom 14.12.2026 (Prüfbericht): jeder Fall war vor der Korrektur nachweislich falsch.
import type { AppData, Session, SessionExercise, SetLog } from '../src/lib/types';
import { defaultData as dd, combine } from '../src/lib/store';
import { syncMerge } from '../src/lib/merge';
import { compareSet, exerciseComparison, sessionStats, weekReview, bodyWeightAt } from '../src/engine/sessionStats';
import { beatsLast, beatInfo, setFeedback } from '../src/engine/verdict';
import { comparablePoints } from '../src/engine/strength';
import { confirmedRir } from '../src/engine/style';
import { repGoal } from '../src/engine/progression';
import { setPR } from '../src/engine/prs';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const base = dd();
const ex = (id: string) => base.exercises.find((e) => e.id === id)!;
const T = Date.parse('2026-12-10T17:00:00');
let n = 0;
const set = (w: number, r: number, o: Partial<SetLog> = {}): SetLog => ({ id: `s${n++}`, weight: w, reps: r, rir: 1, rirSet: true, failure: false, done: true, note: '', doneAt: T + n * 1000, ...o }) as SetLog;
const sess = (id: string, date: string, exId: string, sets: SetLog[], o: Partial<SessionExercise> = {}): Session =>
  ({
    id, date, startedAt: Date.parse(`${date}T17:00:00`), endedAt: Date.parse(`${date}T18:00:00`), status: 'done', title: 'T', split: 'upper', plannedMinutes: 60,
    exercises: [{ uid: `${id}-u`, exerciseId: exId, repMin: 8, repMax: 12, targetRir: 1, restSec: 120, recWeight: null, skipped: false, note: '', sets, ...o }],
  }) as Session;

// ── M1: Korrekturen gehen beim Zusammenführen nicht verloren
{
  const mk = (reps: number, edited?: number) => {
    const s = sess('S1', '2026-12-10', 'lat-pulldown', [set(60, reps, { id: 'X1', doneAt: T + 600_000, ...(edited ? { editedAt: edited } : {}) })]);
    return s;
  };
  const food = (g: number, edited?: number) => ({ '2026-12-10': { entries: [{ id: 'F1', name: 'Croissant', grams: g, kcal: Math.round(g * 4.35), protein: 6, meal: 'snack', ...(edited ? { editedAt: edited } : {}) }], creatine: false } });
  const stale = { ...dd(), sessions: [mk(8)], nutrition: food(85), updatedAt: T + 3.6e6 } as unknown as AppData;
  const fixed = { ...dd(), sessions: [mk(10, T + 7.2e6)], nutrition: food(120, T + 7.2e6), updatedAt: T + 7.2e6 } as unknown as AppData;
  for (const [name, a, b] of [['altes Gerät führt zusammen', stale, fixed], ['neues Gerät führt zusammen', fixed, stale]] as const) {
    const m = syncMerge(a, b, T + 8e6);
    ok(m.sessions[0].exercises[0].sets[0].reps === 10, `Sync (${name}): korrigierter Satz bleibt 10 Wdh.`);
    ok((m.nutrition['2026-12-10'].entries[0] as { grams?: number }).grams === 120, `Sync (${name}): korrigierter Essenseintrag bleibt 120 g`);
  }
  const local = JSON.parse(combine(JSON.stringify({ state: stale, version: 1 }), JSON.stringify({ state: fixed, version: 1 }))).state as AppData;
  ok(local.sessions[0].exercises[0].sets[0].reps === 10 && (local.nutrition['2026-12-10'].entries[0] as { grams?: number }).grams === 120, 'Ein Gerät (Hauptspeicher alt, Ersatzkopie korrigiert): beide Korrekturen bleiben');
  // Ohne Zeitstempel (ältere Daten): neuerer Gesamtstand gewinnt bei gleicher Kennung
  const legacyOld = { ...dd(), nutrition: food(85), updatedAt: T } as unknown as AppData;
  const legacyNew = { ...dd(), nutrition: food(120), updatedAt: T + 1000 } as unknown as AppData;
  ok((syncMerge(legacyOld, legacyNew, T + 2000).nutrition['2026-12-10'].entries[0] as { grams?: number }).grams === 120, 'Ohne Zeitstempel: Fassung des neueren Stands gilt');
  // Kreatin: zuletzt gesetzter Wert gilt
  const on = { ...dd(), nutrition: { '2026-12-10': { entries: [], creatine: true, creatineAt: T } }, updatedAt: T } as unknown as AppData;
  const off = { ...dd(), nutrition: { '2026-12-10': { entries: [], creatine: false, creatineAt: T + 1000 } }, updatedAt: T + 1000 } as unknown as AppData;
  ok(syncMerge(on, off, T + 2000).nutrition['2026-12-10'].creatine === false && syncMerge(off, on, T + 2000).nutrition['2026-12-10'].creatine === false, 'Kreatin abgewählt (zuletzt) bleibt abgewählt – in beide Richtungen');
  // ältere Daten ohne Zeitstempel: ein Haken geht nicht verloren
  const a0 = { ...dd(), nutrition: { '2026-12-10': { entries: [], creatine: true } }, updatedAt: T } as unknown as AppData;
  const b0 = { ...dd(), nutrition: { '2026-12-10': { entries: [{ id: 'F2', name: 'x', kcal: 1 }], creatine: false } }, updatedAt: T + 1000 } as unknown as AppData;
  ok(syncMerge(a0, b0, T + 2000).nutrition['2026-12-10'].creatine === true, 'Kreatin ohne Zeitstempel: Haken vom anderen Gerät bleibt erhalten');
  // erledigte Sätze des anderen Geräts gehen weiterhin nie verloren
  const two = sess('S1', '2026-12-10', 'lat-pulldown', [set(60, 8, { id: 'X1', doneAt: T + 600_000 }), set(60, 7, { id: 'X2', doneAt: T + 700_000 })]);
  const one = sess('S1', '2026-12-10', 'lat-pulldown', [set(60, 8, { id: 'X1', doneAt: T + 600_000 })]);
  const mm = syncMerge({ ...dd(), sessions: [one], updatedAt: T + 9e6 } as AppData, { ...dd(), sessions: [two], updatedAt: T } as AppData, T + 1e7);
  ok(mm.sessions[0].exercises[0].sets.length === 2, 'Erledigter Satz nur auf einem Gerät bleibt erhalten');
}

// ── M2: Körpergewichtsübungen nicht über das Zusatzgewicht als Kraft werten
{
  const pu = ex('pullup');
  const hist = [
    sess('p1', '2026-11-01', 'pullup', [set(5, 12), set(5, 11)], { repMin: 5, repMax: 15 }),
    sess('p2', '2026-11-10', 'pullup', [set(9, 10), set(9, 9)], { repMin: 5, repMax: 15 }),
    sess('p3', '2026-11-20', 'pullup', [set(10, 8), set(10, 8)], { repMin: 5, repMax: 15 }),
  ];
  const data = { ...base, sessions: hist } as AppData;
  ok(comparablePoints(data, pu.id, hist).seg.length === 0, 'Kraftkennzahl: Klimmzüge mit Zusatzgewicht liefern keine scheinbare Kraftsteigerung (+81 %)');
  ok(compareSet({ weight: 10, reps: 9 }, { weight: 9, reps: 10 }, true).verdict === 'na', 'Satzvergleich Klimmzug +10 kg×9 vs. +9 kg×10: nicht vergleichbar (statt „besser“)');
  ok(compareSet({ weight: 10, reps: 9 }, { weight: 10, reps: 8 }, true).verdict === 'better', 'Satzvergleich gleiches Zusatzgewicht: 1 Wdh. mehr ist besser');
  const cmp = exerciseComparison(hist[2], hist, base.exercises)[0];
  ok(cmp.pct == null || Math.abs(cmp.pct) < 1e-9 || cmp.basis !== 'best', `Übungszusammenfassung Klimmzug: kein Kraftvergleich über verschiedene Zusatzgewichte (Basis ${cmp.basis}, ${cmp.pct == null ? '–' : cmp.pct.toFixed(0) + ' %'})`);
  const bi = beatInfo(pu, 0, hist.slice(0, 2).reverse(), hist, { ...hist[2], id: 'cur' }, 10);
  ok(bi == null || bi.need == null || bi.w === bi.last.w, 'Live-Ziel Klimmzug mit anderem Zusatzgewicht: keine Kraft-Umrechnung');
  const fb = setFeedback(pu, hist[2].exercises[0], 0, { w: 10, reps: 8, rir: 1 }, hist.slice(0, 2).reverse(), 8);
  ok(!/Kraft [+−-]/.test(fb.line), `Satz-Feedback Klimmzug: keine „Kraft ±%“-Angabe über Zusatzgewichte („${fb.line}“)`);
  // normale Übung unverändert
  ok(compareSet({ weight: 75, reps: 9 }, { weight: 70, reps: 10 }).verdict === 'better', 'Gewichtsübung: 75×9 nach 70×10 weiterhin „besser“');
}

// ── M3: Unbestätigte MV-Vorauswahl ist keine Angabe
{
  const pre = (w: number, r: number) => set(w, r, { failure: true, rir: 0, rirSet: false });
  const s = sess('m1', '2026-12-01', 'lat-pulldown', [pre(60, 10), pre(60, 9), pre(60, 8)]);
  const st = sessionStats(s, [s], base.exercises);
  ok(st.avgRir == null && st.failureSets === 0, `Trainingsabschluss: kein „Ø 0 RIR“/„Sätze bis Versagen“ aus Vorauswahl (Ø ${st.avgRir}, Versagen ${st.failureSets})`);
  const wk = weekReview({ ...base, sessions: [s] } as AppData, '2026-11-30', () => 10, '2026-12-06');
  ok(wk.avgRir == null, `Wochenrückblick: kein Ø RIR aus Vorauswahl (${wk.avgRir})`);
  const real = sess('m2', '2026-12-02', 'lat-pulldown', [set(60, 10, { failure: true, rir: 0, rirSet: true }), set(60, 9, { rir: 2, rirSet: true })]);
  const st2 = sessionStats(real, [real], base.exercises);
  ok(st2.avgRir === 1 && st2.failureSets === 1, `Bestätigte Angaben zählen weiter (Ø ${st2.avgRir}, Versagen ${st2.failureSets})`);
  // Satzziel nächstes Mal: Vorauswahl = Ziel-RIR angenommen (wie die Kernlogik)
  const l = s.exercises[0].sets[0];
  const g = repGoal({ k: 0, w: 60, repMin: 8, repMax: 12, targetRir: 1, today: [], last: { w: 60, r: 10, rir: confirmedRir(l, 1) } });
  ok(g === 11, `Satzziel nach 60×10 mit Vorauswahl-MV: 11 Wdh. (${g})`);
  const fb = setFeedback(ex('lat-pulldown'), { ...s.exercises[0], sets: [set(60, 0, { done: false })] }, 0, { w: 60, reps: 11, rir: null }, [s], 10);
  ok(fb.line.includes('Ziel 11'), `Satz-Feedback nutzt dasselbe Ziel („${fb.line}“)`);
}

// ── M4: „stärker“ heißt überall dasselbe
{
  const c = compareSet({ weight: 75, reps: 7 }, { weight: 70, reps: 10 });
  ok(c.verdict === 'heavier' && !beatsLast({ w: 70, reps: 10 }, 75, 7), `75×7 nach 70×10: „mehr Gewicht“, nicht „stärker“ (${c.verdict})`);
  ok(compareSet({ weight: 75, reps: 8 }, { weight: 70, reps: 10 }).verdict === 'better' && beatsLast({ w: 70, reps: 10 }, 75, 8), '75×8 nach 70×10: überall „stärker“');
}

// ── M7: Körpergewicht nur aus späterer Messung ist angenommen; toter Kraftrekord-Zweig
{
  const bw = bodyWeightAt([{ date: '2026-12-20', weight: 82 }], '2026-12-01');
  ok(bw.kg === 82 && bw.measured === false, 'Körpergewicht nur aus späterer Messung: als angenommen gekennzeichnet');
  const s1 = sess('r1', '2026-12-01', 'lat-pulldown', [set(60, 10)]);
  const cur = sess('r2', '2026-12-08', 'lat-pulldown', []);
  const prs = [1, 5, 8, 10, 11, 14].map((r) => setPR([s1], cur, ex('lat-pulldown'), { id: 'p', w: 55, reps: r, rir: null })?.kind ?? null);
  ok(!prs.includes('e1rm'), `Rekordarten bei 55 kg: ${JSON.stringify(prs)} (keine „Kraftrekord“-Art mehr)`);
}

console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
