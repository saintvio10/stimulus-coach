// Import/Zusammenführen: Korrekturen erkennen, keine Duplikate; Beispieldaten vollständig entfernbar
import { mergeData } from '../src/lib/merge';
import { clearDemo, generateDemo, hasDemo } from '../src/lib/demo';
import { defaultData } from './profile-fixture';
import type { AppData, Session } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const base = () => {
  const d = defaultData() as unknown as AppData;
  const s: Session = {
    id: 's1', date: '2026-12-07', startedAt: Date.parse('2026-12-07T17:00:00Z'), endedAt: Date.parse('2026-12-07T18:30:00Z'), status: 'done', title: 'Ganzkörper', split: '', plannedMinutes: 90,
    exercises: [{ uid: 'e1', exerciseId: d.exercises[0].id, repMin: 8, repMax: 12, targetRir: 1, restSec: 120, recWeight: 140, skipped: false, note: '',
      sets: [
        { id: 'a', weight: 140, reps: 9, rir: 0, failure: false, done: true, note: '', doneAt: 1 },
        { id: 'b', weight: 140, reps: 8, rir: 0, failure: false, done: true, note: '', doneAt: 2 },
      ] }],
  };
  d.sessions = [s];
  d.body = [{ id: 'w1', date: '2026-12-07', weight: 75 }];
  return d;
};
// 1) identischer Import
{
  const l = base();
  const { data, report } = mergeData(l, base());
  ok(data.sessions.length === 1 && report.added === 0 && report.conflicts.length === 0, 'identischer Import: keine Duplikate, keine Abweichungen');
}
// 2) Korrektur 9 → 11 ohne Zeitstempel: wird erkannt, je nach Entscheidung übernommen
{
  const inc = base();
  inc.sessions[0].exercises[0].sets[0].reps = 11;
  inc.body[0].weight = 76;
  const ask = mergeData(base(), inc, 'ask');
  ok(ask.report.conflicts.length === 2 && ask.report.conflicts.every((c) => c.pick === 'ask' && !c.auto), `ohne Zeitstempel: 2 offene Abweichungen (${ask.report.conflicts.map((c) => `${c.local} → ${c.incoming}`).join('; ')})`);
  ok(ask.data.sessions[0].exercises[0].sets[0].reps === 9 && ask.data.body[0].weight === 75, 'offen → nichts überschrieben');
  const take = mergeData(base(), inc, 'incoming');
  ok(take.data.sessions[0].exercises[0].sets[0].reps === 11, 'Backup übernehmen: 9 → 11 Wdh.');
  ok(take.data.body[0].weight === 76 && take.data.profile.weight === 76, 'Backup übernehmen: 75 → 76 kg (auch im Profil)');
  ok(take.data.sessions[0].exercises[0].sets[1].reps === 8, 'unbetroffener Satz bleibt');
  ok(take.report.updated === 1, 'als aktualisiert gemeldet');
  const keep = mergeData(base(), inc, 'local');
  ok(keep.data.sessions[0].exercises[0].sets[0].reps === 9 && keep.data.body[0].weight === 75, 'Meine Werte behalten: unverändert');
}
// 3) mit Änderungszeitpunkten entscheidet der neuere Stand automatisch
{
  const loc = base();
  const inc = base();
  loc.sessions[0].exercises[0].sets[0].editedAt = 1000;
  inc.sessions[0].exercises[0].sets[0].reps = 11;
  inc.sessions[0].exercises[0].sets[0].editedAt = 2000;
  const r = mergeData(loc, inc, 'ask');
  ok(r.data.sessions[0].exercises[0].sets[0].reps === 11 && r.report.conflicts[0].auto, 'Backup neuer → automatisch übernommen');
  inc.sessions[0].exercises[0].sets[0].editedAt = 500;
  const r2 = mergeData(loc, inc, 'ask');
  ok(r2.data.sessions[0].exercises[0].sets[0].reps === 9 && r2.report.conflicts[0].pick === 'local', 'hier neuer → bleibt');
}
// 4) zusätzlicher Satz bei gleicher Einheit wird ergänzt
{
  const inc = base();
  inc.sessions[0].exercises[0].sets.push({ id: 'c', weight: 140, reps: 7, rir: 0, failure: false, done: true, note: '', doneAt: 3 });
  const r = mergeData(base(), inc);
  ok(r.data.sessions[0].exercises[0].sets.length === 3, 'neuer Satz ergänzt');
}
// 5) Beispieldaten: vollständig entfernbar, persönliche Ernährung bleibt
{
  const d = base();
  d.settings.timeFactor = 1.3;
  d.settings.timeSamples = 4;
  const today = new Date().toISOString().slice(0, 10);
  d.nutrition = { [today]: { creatine: true, sleep: 7, entries: [{ id: 'n', name: 'Eigenes Essen', kcal: 500, protein: 30 }] } } as AppData['nutrition'];
  const demo = generateDemo(d);
  ok(hasDemo(demo), 'Beispieldaten geladen');
  ok(demo.nutrition[today]?.entries[0].name === 'Eigenes Essen', 'eigene Ernährung wird nicht überschrieben');
  const clean = clearDemo(demo);
  ok(!hasDemo(clean) && clean.sessions.length === 1 && clean.body.length === 1, 'Beispieltrainings und -messungen entfernt');
  ok(Object.keys(clean.nutrition).length === 1 && clean.nutrition[today]?.entries[0].name === 'Eigenes Essen', `Beispiel-Ernährung entfernt (${Object.keys(clean.nutrition).length} Tag übrig)`);
  ok(clean.settings.timeFactor === 1.3 && clean.settings.timeSamples === 4, 'gelerntes Tempo wiederhergestellt');
  ok(!clean.demoBackup, 'keine Reste');
}
console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
