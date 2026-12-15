// Befunde aus der externen App-Bewertung vom 09.12.2026 als Regressionstests:
// konsistente Kraftkennzahl, keine Muskelmasse-Prognose, einheitliche Wochenziele, stabile historische Bewertung,
// isolierte Beispieldaten, symmetrische Vergleichbarkeit
import { muscleGrowth } from '../src/engine/growth';
import { computeVolumeAdjust } from '../src/engine/adapt';
import { muscleStrength } from '../src/engine/strength';
import type { AppData, Session, SetLog } from '../src/lib/types';
import { defaultData as dd, migrate, idbStorage, useStore } from '../src/lib/store';
import { weekTargets, weekSnapshot, isReached, TARGET_REACHED } from '../src/engine/targets';
import { personalTarget } from '../src/engine/planner';
import { weekReview, exerciseComparison, compareSet } from '../src/engine/sessionStats';
import { personalRecords } from '../src/engine/stats';
import { generateDemo } from '../src/lib/demo';
import { demoBase } from '../src/lib/demoMode';
import { useSaveStatus } from '../src/lib/saveStatus';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const at = (d: string) => Date.parse(`${d}T17:00:00+01:00`);
const TODAY = '2026-12-09';
const NOW = at(TODAY) + 3 * 3600_000;

function session(id: string, date: string, items: { ex: string; sets: [number, number][]; repMin?: number; repMax?: number }[], demo = false): Session {
  return {
    id,
    date,
    startedAt: at(date),
    endedAt: at(date) + 3.6e6,
    status: 'done',
    title: 'T',
    split: 'upper',
    plannedMinutes: 60,
    ...(demo ? { demo: true } : {}),
    exercises: items.map((it, i) => ({
      uid: `${id}-${i}`,
      exerciseId: it.ex,
      repMin: it.repMin ?? 8,
      repMax: it.repMax ?? 15,
      targetRir: 1,
      restSec: 120,
      recWeight: it.sets[0][0],
      skipped: false,
      note: '',
      sets: it.sets.map(([w, r], j) => ({ id: `${id}-${i}-${j}`, weight: w, reps: r, rir: 0, rirSet: true, failure: false, done: true, note: '' }) as SetLog),
    })),
  } as Session;
}

// ─── Befund 1: Kraft gleichzeitig Fortschritt und Rückgang ───
{
  const d: AppData = dd();
  const rows: [string, number[]][] = [
    ['2026-11-18', [12, 11, 10]],
    ['2026-11-25', [13, 9, 7]],
    ['2026-12-02', [14, 7, 5]],
    ['2026-12-08', [15, 5, 3]],
  ];
  d.sessions = rows.map(([date, reps], k) => session('k' + k, date, [{ ex: 'chest-press', sets: reps.map((r) => [55, r] as [number, number]) }]));
  const st = muscleStrength(d, 'chest', NOW);
  const g = muscleGrowth(d, NOW).muscles.find((x) => x.muscle === 'chest')!;
  const adj = computeVolumeAdjust(d, NOW).map.chest!;
  console.log(`  bester Satz ${st.best?.toFixed(1)} % · über alle Sätze ${st.multi?.toFixed(1)} % · Muskelanalyse ${g.trend} (${g.status}) · Lernfunktion ${adj.trend} – ${adj.reason}`);
  ok(st.best != null && st.best > 5 && st.multi != null && st.multi < -5, 'bester Satz steigt, Ø über alle Sätze sinkt – beide getrennt berechnet');
  ok(g.trend != null && adj.trend != null && Math.abs(g.trend - adj.trend) < 0.11, 'Muskelanalyse und Lernfunktion zeigen dieselbe Kraftkennzahl');
  ok(g.status !== 'decline', `Muskelanalyse meldet keinen „Rückgang“ (Status ${g.status})`);
  ok(/über alle Sätze/i.test(g.text) && /kein Kraftverlust/.test(g.text), 'Abfall der Folgesätze wird eigens benannt, ohne Kraft- oder Muskelverlust zu behaupten');
  ok(/bester Satz/.test(adj.reason), 'Lernfunktion benennt die Kennzahl „bester Satz“');
}

// ─── Befund 3: eine Zielberechnung, eine Schwelle ───
{
  ok(TARGET_REACHED === 0.9 && isReached(9, 10) && !isReached(8.9, 10), 'einheitliche Schwelle: erreicht ab 90 %');
  const d = dd();
  d.volumeAdjust = { biceps: { factor: 1.2, updatedOn: '2026-12-01', reason: 't', trend: null } };
  const live = weekTargets(d, '2026-12-07', 3, TODAY);
  ok(live.source === 'live' && live.targetOf('biceps') === personalTarget(d, 'biceps', 3), `laufende Woche: wirksames Ziel inkl. Anpassung (${live.targetOf('biceps')} Sätze)`);
}

// ─── Befund 4: vergangene Wochen nicht nach heutigem Plan neu benoten ───
{
  const d = dd();
  // Woche ab 30.11.: zwei Einheiten, 9 Bizepssätze (Preacher Curls)
  d.sessions = [
    session('w1', '2026-11-30', [{ ex: 'preacher-curl', sets: [[25, 10], [25, 10], [25, 9], [25, 9], [25, 8]] }]),
    session('w2', '2026-12-03', [{ ex: 'preacher-curl', sets: [[25, 10], [25, 10], [25, 9], [25, 9]] }]),
  ];
  const a2 = weekTargets(d, '2026-11-30', 2, TODAY);
  const a3 = weekTargets(d, '2026-11-30', 3, TODAY);
  const r2 = weekReview(d, '2026-11-30', a2.targetOf, TODAY, a2.spw);
  const r3 = weekReview(d, '2026-11-30', a3.targetOf, TODAY, a3.spw);
  const b2 = r2.muscles.find((m) => m.muscle === 'biceps')!.target;
  const b3 = r3.muscles.find((m) => m.muscle === 'biceps')!.target;
  console.log(`  Planerfrequenz 2 → Ziel ${b2}, Score ${r2.score} · Planerfrequenz 3 → Ziel ${b3}, Score ${r3.score} (Quelle ${a2.source})`);
  ok(b2 === b3 && r2.score === r3.score, 'abgeschlossene Woche: Ziel und Score unabhängig von heutiger Verfügbarkeit');
  // festgehaltene Ziele haben Vorrang
  const snap = weekSnapshot(d, 3, '2026-12-02')!;
  d.weekTargets = { [snap.start]: snap.snap };
  const s2 = weekTargets(d, '2026-11-30', 1, TODAY);
  ok(snap.start === '2026-11-30' && s2.source === 'saved' && s2.targetOf('biceps') === personalTarget(d, 'biceps', 3), 'während der Woche festgehaltene Ziele werden für den Rückblick verwendet');
  ok(weekSnapshot(d, 3, '2026-12-02') === null, 'unveränderte Ziele werden nicht erneut gespeichert');
}

// ─── Befund 5: Beispieldaten isoliert ───
{
  const real = dd();
  real.sessions = [session('r1', '2026-12-01', [{ ex: 'butterfly', sets: [[50, 10]] }])];
  const mixed: AppData = { ...real, sessions: [...real.sessions, session('d1', '2026-11-20', [{ ex: 'butterfly', sets: [[80, 15]] }], true)] };
  const m = migrate(mixed);
  ok(m.sessions.length === 1 && m.sessions[0].id === 'r1' && !m.demoMode, 'alter Mischbestand: Beispiele entfernt, echte Einheit bleibt');
  const pr = personalRecords(m.sessions).get('butterfly');
  ok(!!pr && pr.e1rm.value < 80, `Rekord stammt nicht aus Beispieldaten (e1RM ${pr?.e1rm.value.toFixed(1)} kg)`);
  const demo = generateDemo(demoBase(real));
  ok(demo.sessions.length > 0 && demo.sessions.every((x) => x.demo) && !demo.sessions.some((x) => x.id === 'r1'), 'Beispielbestand enthält keine echten Einheiten');
  const onlyDemo = migrate({ ...dd(), sessions: [session('d2', '2026-11-20', [{ ex: 'butterfly', sets: [[80, 15]] }], true)] });
  ok(onlyDemo.demoMode === true && onlyDemo.sessions.length === 1, 'reiner Beispielbestand gilt als Beispielmodus (Banner sichtbar)');
  ok(demoBase(real).settings.supabase.autoSync === false, 'im Beispielmodus kein automatischer Abgleich');
}

// ─── Befund 6: große Gewichtssprünge symmetrisch ───
{
  const a = session('c1', '2026-12-01', [{ ex: 'dip-machine', sets: [[50, 10]] }]);
  const up = session('c2', '2026-12-04', [{ ex: 'dip-machine', sets: [[100, 10]] }]);
  const down = session('c3', '2026-12-04', [{ ex: 'dip-machine', sets: [[35, 10]] }]);
  const cu = exerciseComparison(up, [a, up], dd().exercises)[0];
  const cd = exerciseComparison(down, [a, down], dd().exercises)[0];
  console.log(`  50→100 kg: ${cu.trend} ${cu.pct} · ${cu.notes.join(' | ')}`);
  ok(cu.trend === 'na' && cu.pct == null && compareSet({ weight: 100, reps: 10 }, { weight: 50, reps: 10 }).verdict === 'na', '50 → 100 kg: Zusammenfassung und Satzvergleich beide „nicht vergleichbar“ (kein +100 %)');
  ok(cd.trend === 'na' && cd.pct == null, '50 → 35 kg ohne gemeinsames Gewicht: ebenfalls nicht vergleichbar');
  ok(/deutlich schwerer/.test(cu.notes.join(' ')), 'Hinweis nennt den Sprung (anderes Gerät/Variante?)');
  const b = session('c4', '2026-12-07', [{ ex: 'dip-machine', sets: [[100, 11]] }]);
  const c3 = exerciseComparison(b, [a, up, b], dd().exercises)[0];
  ok(c3.first == null || c3.first.pct < 50, `„seit Beginn“ nur über vergleichbare Kette (${c3.first ? c3.first.pct.toFixed(1) + ' %' : 'keine Angabe'})`);
}

// ─── Befund 7: Speicherfehler sichtbar ───
await (async () => {
  // im Testlauf gibt es weder IndexedDB noch LocalStorage. Geschrieben wird erst nach dem Laden (vorher bewusst nicht,
  // sonst könnte der Anfangsstand gespeicherte Daten überschreiben) – dann ist das Schreiben gesperrt und das wird gemeldet.
  // „Beide Speicher scheitern beim Schreiben“ prüft der Speicher-Prüfstand (storage-scenarios-test, Z5).
  await new Promise<void>((r) => (useStore.persist.hasHydrated() ? r() : useStore.persist.onFinishHydration(() => r())));
  await idbStorage.setItem('stimulus-data', '{}');
  const st = useSaveStatus.getState();
  ok(!!st.error && /nicht geladen|LocalStorage/.test(st.error), `Speicherfehler wird gemeldet statt verschluckt („${st.error?.slice(0, 60)}…“)`);
  let threw = false;
  try {
    await idbStorage.setItem('stimulus-real-backup', '{}');
  } catch {
    threw = true;
  }
  ok(threw, 'Sicherung der echten Daten (Beispielmodus) bricht bei Speicherfehler ab');
})();

console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
