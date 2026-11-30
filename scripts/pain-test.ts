// Beschwerden: alle Körperbereiche wählbar; belastende Übungen werden heute ersetzt oder ausgelassen
import { DEFAULT_EXERCISES } from '../src/data/exercises';
import { JOINT_GROUPS, JOINT_LABEL, painConflict } from '../src/engine/joints';
import { buildPlan } from '../src/engine/planner';
import { defaultData } from './profile-fixture';
import { dateKey } from '../src/lib/utils';
import type { AppData, Joint } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const hits = (j: Joint) => DEFAULT_EXERCISES.filter((e) => painConflict(e, [j]).length).map((e) => e.id);
const all = JOINT_GROUPS.flatMap((g) => g.items);
ok(all.length === Object.keys(JOINT_LABEL).length && new Set(all).size === all.length, `jeder Bereich genau einmal in den Gruppen (${all.length})`);
for (const j of all) {
  const h = hits(j);
  console.log(`  ${JOINT_LABEL[j].padEnd(18)} ${h.length.toString().padStart(2)}: ${h.join(', ')}`);
  ok(h.length > 0, `${JOINT_LABEL[j]}: mindestens eine Übung betroffen`);
}
const has = (j: Joint, id: string) => hits(j).includes(id);
ok(has('chest', 'pushup') && !has('chest', 'leg-press'), 'Brust trifft Liegestütze, nicht Beinpresse');
ok(['leg-press', 'seated-leg-curl', 'leg-extension'].every((id) => has('thigh', id)) && !has('thigh', 'lat-pulldown'), 'Oberschenkel trifft Beinpresse/-beuger/-strecker, nicht Latzug');
ok(has('calf', 'calf-raise') && has('ankle', 'calf-raise'), 'Wade & Sprunggelenk treffen Wadenheben');
ok(has('upperArm', 'preacher-curl') || hits('upperArm').some((id) => /curl/.test(id)), 'Oberarm trifft Curls');
ok(!hits('shoulder').some((id) => /row/.test(id) && !/upright/.test(id)), 'Schulter schließt Rudern nicht aus (nur indirekte hintere Schulter)');

// Tagesplan mit Beschwerden (ganze Gruppe) – an jedem Tag der nächsten zwei Wochen, für den „heute“ gilt
const base = defaultData() as unknown as AppData;
const exMap = new Map(base.exercises.map((e) => [e.id, e]));
for (const g of JOINT_GROUPS) {
  let tested = 0;
  const bad = new Set<string>();
  for (let k = 0; k < 14; k++) {
    const now = Date.now() + k * 864e5;
    const day = dateKey(new Date(now));
    const withPain = { ...base, checkIns: { ...base.checkIns, [day]: { sleepHours: 7.5, sleepQuality: 3, energy: 3, stress: 2, soreness: {}, pain: g.items } } } as AppData;
    const s1 = buildPlan(withPain, now).sessions.find((p) => p.date === day && !p.rest);
    if (!s1) continue;
    tested++;
    for (const e of s1.exercises) if (painConflict(exMap.get(e.exerciseId)!, g.items).length) bad.add(e.exerciseId);
  }
  ok(tested > 0 && bad.size === 0, `Beschwerden „${g.label}“: ${tested} Trainingstage geplant, keine belastende Übung (${[...bad].join(', ') || 'keine'})`);
}

console.log(fails ? `\n${fails} Fehler` : '\nAlle Beschwerde-Tests bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
