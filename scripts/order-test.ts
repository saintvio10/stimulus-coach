// Übungsreihenfolge: Prioritäten zuerst, bei fast gleichem Rang an ähnlicher Stelle wie beim letzten Mal
import { generateDemo } from '../src/lib/demo';
import { defaultData } from './profile-fixture';
import { buildPlan } from '../src/engine/planner';
import { priorityWeight } from '../src/lib/muscles';
import type { AppData, Session } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const base = generateDemo(defaultData() as unknown as AppData) as AppData;
const exById = new Map(base.exercises.map((e) => [e.id, e]));
const now = Date.now();
const plan = buildPlan(base, now);
const s0 = plan.sessions.find((p) => !p.rest && p.exercises.length >= 4)!;
ok(!!s0, `geplante Einheit gefunden (${s0?.date} ${s0?.label})`);
// 1) Prioritäten: keine Übung mit deutlich niedrigerer Priorität (≥ 2 Ränge, ohne Mehrgelenks-Bonus) vor einer höheren
const pw = (id: string) => priorityWeight(exById.get(id)!.primary, base.profile);
const ids = s0.exercises.map((e) => e.exerciseId);
let violations = 0;
for (let i = 0; i < ids.length; i++)
  for (let j = i + 1; j < ids.length; j++) {
    const a = exById.get(ids[i])!,
      b = exById.get(ids[j])!;
    if (!a.compound && !b.compound && a.fatigue < 3 && b.fatigue < 3 && pw(ids[j]) - pw(ids[i]) >= 0.14 && !['abs', 'calves'].includes(b.primary)) violations++;
  }
ok(violations === 0, `Prioritäten bleiben vorn (${violations} Verstöße) – ${ids.join(', ')}`);
// 2) Stabilität: dieselbe Einheit nochmal planen, nachdem sie in umgekehrter Reihenfolge (bei Gleichstand) trainiert wurde
const tiedPairs: [string, string][] = [];
for (let i = 0; i < ids.length - 1; i++) {
  const a = exById.get(ids[i])!,
    b = exById.get(ids[i + 1])!;
  if (a.primary !== b.primary && Math.abs(pw(ids[i]) + (a.compound ? 0.12 : 0) - pw(ids[i + 1]) - (b.compound ? 0.12 : 0)) < 0.01) tiedPairs.push([ids[i], ids[i + 1]]);
}
if (tiedPairs.length) {
  console.log('  gleichrangig:', tiedPairs.map((p) => p.join('+')).join(', '));
  const [x, y] = tiedPairs[0];
  // In der jeweils letzten Einheit jeder Übung: eine nach vorn, die andere ans Ende schieben (Volumen bleibt gleich)
  const variant = (front: string, back: string) => {
    const latest = (id: string) => [...base.sessions].filter((q) => q.status === 'done' && q.exercises.some((e) => e.exerciseId === id && e.sets.some((x) => x.done))).sort((q1, q2) => q2.startedAt - q1.startedAt)[0];
    const sessions = base.sessions.map((q) => structuredClone(q));
    const move = (id: string, toFront: boolean) => {
      const q = sessions.find((z) => z.id === latest(id)?.id);
      if (!q) return;
      const e = q.exercises.filter((z) => z.exerciseId === id);
      const r = q.exercises.filter((z) => z.exerciseId !== id);
      q.exercises = toFront ? [...e, ...r] : [...r, ...e];
    };
    move(front, true);
    move(back, false);
    return { ...base, sessions };
  };
  const orderIn = (d: AppData) => {
    const p = buildPlan(d, now).sessions.find((q) => q.exercises.some((e) => e.exerciseId === x) && q.exercises.some((e) => e.exerciseId === y));
    if (!p) return null;
    const l = p.exercises.map((e) => e.exerciseId);
    return l.indexOf(x) < l.indexOf(y) ? 'x' : 'y';
  };
  const a1 = orderIn(variant(x, y));
  const a2 = orderIn(variant(y, x));
  if (a1 && a2) ok(a1 === 'x' && a2 === 'y', `gleichrangige Übungen folgen ihrer Position beim letzten Mal (${x}/${y}: ${a1}, ${a2})`);
  else console.log('  (Paar in keiner gemeinsamen Einheit – übersprungen)');
} else console.log('  (kein gleichrangiges Paar in dieser Einheit – Stabilitätsprüfung übersprungen)');
// Einstellungen gehen vor: „Mehrgelenksübungen zuerst“ – egal, wo sie beim letzten Mal standen
{
  const dc = { ...base, settings: { ...base.settings, orderMode: 'compound' as const } };
  const pc = buildPlan(dc, now).sessions.filter((q) => !q.rest && q.exercises.length >= 3);
  let bad = 0;
  for (const q of pc) {
    const l = q.exercises.map((e) => exById.get(e.exerciseId)!);
    const firstIso = l.findIndex((e) => !e.compound && !['abs', 'calves'].includes(e.primary));
    if (firstIso >= 0 && l.slice(firstIso).some((e) => e.compound)) bad++;
  }
  ok(bad === 0, `Einstellung „Mehrgelenksübungen zuerst“ wird eingehalten (${pc.length} Einheiten, ${bad} Verstöße)`);
}
// Schalter „Reihenfolge stabil halten“ aus → Position vom letzten Mal spielt keine Rolle
if (tiedPairs.length) {
  const [x, y] = tiedPairs[0];
  const flip = (first: string) => {
    const sessions = base.sessions.map((q) => structuredClone(q));
    for (const id of [x, y]) {
      const q = [...sessions].filter((z) => z.status === 'done' && z.exercises.some((e) => e.exerciseId === id && e.sets.some((k) => k.done))).sort((a, b) => b.startedAt - a.startedAt)[0];
      if (!q) continue;
      const e = q.exercises.filter((z) => z.exerciseId === id);
      const r = q.exercises.filter((z) => z.exerciseId !== id);
      q.exercises = id === first ? [...e, ...r] : [...r, ...e];
    }
    return { ...base, sessions, settings: { ...base.settings, stableOrder: false } };
  };
  const ord = (d: AppData) => {
    const q = buildPlan(d, now).sessions.find((z) => z.exercises.some((e) => e.exerciseId === x) && z.exercises.some((e) => e.exerciseId === y));
    if (!q) return null;
    const l = q.exercises.map((e) => e.exerciseId);
    return l.indexOf(x) < l.indexOf(y) ? 'x' : 'y';
  };
  const o1 = ord(flip(x)),
    o2 = ord(flip(y));
  if (o1 && o2) ok(o1 === o2, `Schalter aus: Reihenfolge unabhängig von der letzten Position (${o1}, ${o2})`);
}

console.log(fails ? `\n${fails} Fehler` : '\nAlle Reihenfolge-Tests bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
