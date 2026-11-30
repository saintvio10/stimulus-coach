// Ein offenes Training darf beim Start eines neuen nie verloren gehen (erledigte Sätze bleiben gespeichert)
import { useStore } from '../src/lib/store';
import { defaultData } from './profile-fixture';
import { buildPlan } from '../src/engine/planner';
import type { AppData } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const S = () => useStore.getState();
useStore.setState({ ...defaultData() });
const plan = buildPlan(S() as unknown as AppData).sessions.find((p) => !p.rest) ?? null;

// 1) Training mit 2 erledigten Sätzen bleibt offen, dann wird ein neues gestartet
const a = S().startSession(plan, 'Gestern');
const se = S().sessions.find((x) => x.id === a)!.exercises[0];
S().updateSet(a, se.uid, se.sets[0].id, { done: true, reps: 10, weight: 20, doneAt: Date.now() - 60_000 });
S().updateSet(a, se.uid, se.sets[1].id, { done: true, reps: 9, weight: 20, doneAt: Date.now() });
const b = S().startSession(plan, 'Heute');
const old = S().sessions.find((x) => x.id === a);
ok(!!old && old.status === 'done', 'Offenes Training mit erledigten Sätzen wird abgeschlossen statt gelöscht');
ok(!!old && old.exercises.reduce((n, e) => n + e.sets.length, 0) === 2, '… mit genau den 2 erledigten Sätzen');
ok(!(S().deleted ?? {})[a], '… und ohne Löschmarkierung (kein Verlust beim Geräte-Sync)');
ok(S().sessions.filter((x) => x.status === 'active').map((x) => x.id).join() === b, 'Nur das neue Training läuft');

// 2) Leeres offenes Training (nichts abgehakt) wird beim Neustart verworfen
const c = S().startSession(plan, 'Leer');
ok(!S().sessions.some((x) => x.id === b), 'Leeres offenes Training wird verworfen');
ok(S().sessions.some((x) => x.id === c && x.status === 'active'), 'Neues Training läuft');

console.log(fails ? `${fails} Fehler` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
