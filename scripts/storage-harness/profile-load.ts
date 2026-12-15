// Wo geht beim Start mit großer Historie die Zeit hin? (ohne Drosselung, Node)
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { readFileSync } from 'node:fs';
import { migrate } from '../../src/lib/store';
import { buildPlan } from '../../src/engine/planner';
import { computeAllStates, eventsFromSessions } from '../../src/engine/fatigue';
import type { AppData } from '../../src/lib/types';
const process = (globalThis as unknown as { process: { argv: string[] } }).process;
for (const f of process.argv.slice(2)) {
  const t = (fn: () => unknown) => { const a = performance.now(); fn(); return Math.round(performance.now() - a); };
  const raw = readFileSync(f, 'utf8');
  let d!: AppData;
  const parse = t(() => (d = migrate((JSON.parse(raw) as { state: AppData }).state)));
  const str = t(() => JSON.stringify({ state: d, version: 5 }));
  const ev = t(() => eventsFromSessions(d.sessions, d.exercises));
  const states = t(() => computeAllStates(eventsFromSessions(d.sessions, d.exercises), Date.now(), d.checkIns));
  const plan = t(() => buildPlan(d, Date.now()));
  console.log(`${f.split('/').pop()}: Einlesen ${parse} ms · Serialisieren (je Speichern) ${str} ms · Belastungsereignisse ${ev} ms · Muskelzustände ${states} ms · Wochenplan ${plan} ms`);
}
