// Repräsentative Trainingshistorien (1/3/5/10 Jahre) aus echten Vorlagen der App erzeugen – für die Speichermessung.
// Aufruf: tsx gen-history.ts <Ausgabeordner> <Jahre…>
import { generateDemo } from '../../src/lib/demo';
import { defaultData } from '../../src/lib/store';
import { buildPlan } from '../../src/engine/planner';
import { slimPlan } from '../../src/engine/planHistory';
import { addDays, dateKey } from '../../src/lib/utils';
import { stampFields } from '../../src/lib/fields';
import type { AppData, Session } from '../../src/lib/types';
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { writeFileSync } from 'node:fs';
const process = (globalThis as unknown as { process: { argv: string[] } }).process;
const [out, ...yearsArg] = process.argv.slice(2);

const tpl = generateDemo(defaultData(), 12);
const sessionsT = tpl.sessions.filter((s) => s.status === 'done');
const entriesT = Object.values(tpl.nutrition).flatMap((n) => n.entries);
const plan = buildPlan(tpl, Date.now()).sessions.find((s) => !s.rest);
const planLogT = plan ? slimPlan(plan) : null;
const weekT = Object.fromEntries(Object.keys(tpl.volumeAdjust ?? {}).map((m) => [m, 10]));
// echtes, wie in der App lokal gespeichertes Lebensmittelfoto: 160 px JPEG, Qualität 0,8 ≈ 6–9 KB als data-URL
const img = 'data:image/jpeg;base64,' + 'A'.repeat(8000);
let n = 0;
const id = () => `g${(n++).toString(36)}`;

for (const Y of yearsArg.map(Number)) {
  const d = structuredClone(tpl);
  d.sessions = [];
  d.body = [];
  d.nutrition = {};
  d.checkIns = {};
  d.availability = {};
  d.planLog = {};
  d.weekTargets = {};
  d.deleted = {};
  d.foods = [];
  const end = dateKey(Date.now());
  const start = addDays(end, -Y * 365);
  let k = 0;
  for (let i = 0; i < Y * 365; i++) {
    const day = addDays(start, i);
    const wd = new Date(day + 'T12:00:00').getDay();
    const train = [1, 2, 4, 6].includes(wd);
    d.availability[day] = train ? 'yes' : 'no';
    if (train) {
      const t = sessionsT[k++ % sessionsT.length];
      const s: Session = structuredClone(t);
      const t0 = new Date(day + 'T17:30:00').getTime();
      const shift = t0 - t.startedAt;
      Object.assign(s, { id: id(), date: day, startedAt: t0, endedAt: (t.endedAt ?? t.startedAt) + shift, demo: undefined, modifiedAt: (t.endedAt ?? t0) + shift });
      for (const e of s.exercises) {
        e.uid = id();
        e.modifiedAt = s.modifiedAt;
        for (const x of e.sets) Object.assign(x, { id: id(), doneAt: x.doneAt ? x.doneAt + shift : undefined, editedAt: x.doneAt ? x.doneAt + shift : undefined });
      }
      d.sessions.push(s);
      d.checkIns[day] = { date: day, sleep: 4, energy: 4, soreness: 2, stress: 2 } as unknown as AppData['checkIns'][string];
      if (planLogT) d.planLog[day] = structuredClone(planLogT);
    }
    if (wd % 2 === 1) d.body.push({ id: id(), date: day, weight: 75 + Math.sin(i / 50) * 3, editedAt: Date.parse(day) } as AppData['body'][number]);
    d.nutrition[day] = { entries: Array.from({ length: 5 }, (_, j) => ({ ...structuredClone(entriesT[(i + j) % entriesT.length]), id: id() })), creatine: true, creatineAt: Date.parse(day) };
    if (wd === 0) d.weekTargets[day] = { spw: 4, targets: weekT } as unknown as NonNullable<AppData['weekTargets']>[string];
    if (i % 7 === 3) d.deleted[id()] = Date.parse(day);
  }
  // eigene Lebensmittel: 60 pro Jahr (max. 400), jedes dritte mit Foto
  for (let i = 0; i < Math.min(400, 60 * Y); i++) d.foods.push({ id: id(), name: `Eigenes Lebensmittel ${i}`, kcal: 150, protein: 10, carbs: 15, fat: 5, per: 100, lastUsed: Date.now() - i * 864e5, ...(i % 3 === 0 ? { image: img } : {}) } as unknown as NonNullable<AppData['foods']>[number]);
  d.trash = d.sessions.slice(-20).map((s) => ({ session: structuredClone(s), at: Date.now() }));
  // Änderungszeitpunkte (Befund N3): ungünstigster Fall – jeder Eintrag hat einen
  d.fieldAt = stampFields(defaultData(), d, Date.now()) ?? {};
  d.updatedAt = Date.now();
  const json = JSON.stringify({ state: d, version: 5, rev: 123456 });
  writeFileSync(`${out}/history-${Y}y.json`, json);
  const kb = (x: unknown) => Math.round(JSON.stringify(x).length / 1024);
  console.log(`${Y} J.: ${(json.length / 1048576).toFixed(2)} Mio. Zeichen · Trainings ${d.sessions.length} (${kb(d.sessions)} KB) · Ernährung ${kb(d.nutrition)} KB · Lebensmittel ${d.foods.length} (${kb(d.foods)} KB) · Planprotokoll ${kb(d.planLog)} KB · Änderungszeitpunkte ${Object.keys(d.fieldAt).length} (${kb(d.fieldAt)} KB) · Papierkorb ${kb(d.trash)} KB`);
}
