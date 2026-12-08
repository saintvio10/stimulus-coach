// Progressions-Audit: realistische Verläufe für verschiedene Übungstypen, Gewichtssprünge, Tagesform und Satzziele
import { adviseExercise, repGoal } from '../src/engine/progression';
import { expectedSetReps, predictReps } from '../src/engine/capacity';
import { defaultData } from './profile-fixture';
import type { AppData, Exercise, Session, SetLog } from '../src/lib/types';
import { e1rm, nextWeight } from '../src/lib/utils';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const d: AppData = defaultData();
const ctx = { settings: d.settings, checkIns: {} };
const exOf = (id: string) => d.exercises.find((e) => e.id === id)!;
let n = 0;
const S = (w: number, reps: number, rir: number | null = null, extra: Partial<SetLog> = {}): SetLog => ({ id: `x${n++}`, weight: w, reps, rir, failure: rir === 0, done: true, note: '', rirSet: rir != null, ...extra });
const ses = (day: number, ex: Exercise, sets: SetLog[], extra: Record<string, unknown> = {}): Session => ({
  id: `s${day}-${ex.id}`, date: `2026-10-${String(day).padStart(2, '0')}`, startedAt: Date.UTC(2026, 9, day, 17), endedAt: Date.UTC(2026, 9, day, 18), status: 'done', title: '', split: 'full', plannedMinutes: 60,
  exercises: [{ uid: `u${day}`, exerciseId: ex.id, repMin: ex.repMin, repMax: ex.repMax, targetRir: ex.targetRir, restSec: ex.restSec, recWeight: null, skipped: false, note: '', sets, ...extra }],
} as Session);
const adv = (ex: Exercise, ss: Session[]) => adviseExercise(ex, ss, ctx);

console.log('— A. Dein Fall: Seitheben (Kurzhantel, 12–20), gemischte Gewichte, „zu schwer“');
{
  const ex = exOf('db-lateral');
  const a = adv(ex, [ses(27, ex, [S(8, 12, 0), S(7, 13, 0), S(7, 10, 0), S(6, 13, 0), S(6, 11, 0)], { feedback: 'hard' })]);
  ok(a.repMax === 20, `Bereich bleibt 12–20 (vorher 12–23) → 12–${a.repMax}`);
  ok(a.type !== 'decrease' && a.weight === 7, `keine Reduktion auf 6 kg – 8 kg × 12 (MV) ist eingerechnet → ${a.type} ${a.weight} kg`);
  ok(/1\. Satz/.test(a.increaseRule ?? '') && !/alle Sätze/i.test(a.increaseRule ?? ''), `Steigerung hängt am 1. Satz, nicht an „alle Sätze 23“: ${a.increaseRule}`);
}

console.log('— B. Kleine Gewichtssprünge: Seitheben 7 → 8 kg (+14 %)');
{
  const ex = exOf('db-lateral');
  const a = adv(ex, [ses(1, ex, [S(7, 19), S(7, 17), S(7, 16)])]);
  ok(a.type === 'increase' && a.weight === 8 && a.repMax === 20, `7 kg × 19/17/16 → ${a.type} ${a.weight} kg (Bereich nicht erweitert, Folgesätze müssen nicht 20 sein)`);
  const b = adv(ex, [ses(1, ex, [S(7, 16), S(7, 15), S(7, 14)])]);
  ok(b.type === 'hold' && b.weight === 7, `7 kg × 16/15/14 → halten (${b.type})`);
}

console.log('— C. Großer Sprung: leichte Kurzhanteln 4 → 5 kg (+25 %)');
{
  const ex = exOf('db-lateral');
  const a = adv(ex, [ses(1, ex, [S(4, 20), S(4, 18), S(4, 17)])]);
  ok(a.repMax! > 20 && a.repMax! <= 24 && !!a.rangeNote, `Bereich nur so weit wie nötig erweitert: 12–${a.repMax} (${a.rangeNote?.slice(0, 60)}…)`);
  ok(a.type === 'extend' || a.type === 'hold', `erst Wdh. aufbauen (${a.type})`);
  const pred5 = predictReps(e1rm(4, 23, 1), 5, 1);
  ok(pred5 >= 12, `mit ~23 Wdh. bei 4 kg landet man mit 5 kg voraussichtlich bei ${pred5.toFixed(1)} Wdh. ≥ 12`);
}

console.log('— D. Maschine 6–10, 5-kg-Stufen (Brustpresse 40 → 45 kg, +12,5 %)');
{
  const ex = exOf('chest-press');
  const a = adv(ex, [ses(1, ex, [S(40, 10), S(40, 9), S(40, 8)])]);
  ok(a.weight === 40 && a.repMax! >= 10, `40 kg × 10/9/8 → ${a.type} ${a.weight} kg, Bereich 6–${a.repMax}`);
  const b = adv(ex, [ses(1, ex, [S(40, 12), S(40, 10), S(40, 9)])]);
  ok(b.type === 'increase' && b.weight === 45, `40 kg × 12/10/9 → ${b.type} ${b.weight} kg (voraussichtlich ${b.repTarget} Wdh.)`);
  ok(/Auf 50 kg erhöhen, sobald der 1\. Satz bei 45 kg/.test(b.increaseRule ?? ''), `Regel bezieht sich auf das neue Gewicht: ${b.increaseRule?.slice(0, 70)}…`);
}

console.log('— E. Tagesschwankung vs. echter Rückschritt (Beinbeuger 8–12)');
{
  const ex = exOf('seated-leg-curl');
  const good = [ses(1, ex, [S(50, 11), S(50, 10), S(50, 10)]), ses(5, ex, [S(50, 12), S(50, 11), S(50, 10)])];
  const weak = adv(ex, [...good, ses(9, ex, [S(50, 9), S(50, 8), S(50, 7)])]);
  ok(weak.type === 'hold', `ein schwächerer Tag (9/8/7 nach 12/11/10) → keine Reduktion (${weak.type}), ${/schwächerer Tag zählt nicht/.test(weak.text) ? 'mit Begründung' : weak.text.slice(0, 60)}`);
  const decl = adv(ex, [ses(1, ex, [S(50, 8), S(50, 7), S(50, 6)]), ses(5, ex, [S(50, 6), S(50, 5), S(50, 5)])]);
  ok(decl.type === 'decrease' || decl.type === 'deload', `zweimal klar unter dem Bereich → ${decl.type} ${decl.weight} kg`);
}

console.log('— F. Steigerung höchstens eine Stufe – außer schon im Bereich geschafft');
{
  const ex = exOf('pushdown'); // Kabel 10–15, 2,5er Schritte
  const a = adv(ex, [ses(1, ex, [S(20, 22), S(20, 20), S(20, 18)])]);
  ok(a.type === 'increase' && a.weight === 22.5, `20 kg × 22/20/18 (deutlich zu leicht) → eine Stufe: ${a.weight} kg`);
  const b = adv(ex, [ses(1, ex, [S(25, 12), S(20, 18), S(20, 16)])]);
  ok(b.weight === 25, `25 kg × 12 schon im Bereich geschafft → direkt ${b.weight} kg`);
}

console.log('— G. RIR: Ziel-Wdh. passen zum Ziel-RIR');
{
  const g1 = repGoal({ k: 0, w: 30, repMin: 8, repMax: 12, targetRir: 1, today: [], last: { w: 30, r: 11, rir: 0 } });
  ok(g1 === 11, `letztes Mal 11 Wdh. bis zum Versagen, heute Ziel 1 RIR → Ziel ${g1} (nicht 12)`);
  const g2 = repGoal({ k: 0, w: 30, repMin: 8, repMax: 12, targetRir: 1, today: [], last: { w: 30, r: 10, rir: 3 } });
  ok(g2 === 12, `letztes Mal 10 Wdh. mit 3 RIR → Ziel ${g2} (Reserve war groß)`);
  const g3 = repGoal({ k: 0, w: 30, repMin: 8, repMax: 12, targetRir: 1, today: [], last: { w: 30, r: 10, rir: 1 } });
  ok(g3 === 11, `letztes Mal 10 bei 1 RIR → Ziel ${g3} (+1)`);
}

console.log('— H. Satzziele passen sich der heutigen Leistung an');
{
  const today = [S(30, 14, 1), { ...S(30, 0), done: false, reps: null }, { ...S(30, 0), done: false, reps: null }] as SetLog[];
  const g = repGoal({ k: 1, w: 30, repMin: 8, repMax: 12, targetRir: 1, today, last: { w: 30, r: 10, rir: 1 } });
  ok(g === 13, `1. Satz heute stark (14 statt 11 erwartet) → Ziel Satz 2: ${g} statt 11`);
  const weak = [S(30, 8, 0), { ...S(30, 0), done: false, reps: null }] as SetLog[];
  const gw = repGoal({ k: 1, w: 30, repMin: 8, repMax: 12, targetRir: 1, today: weak, last: { w: 30, r: 10, rir: 1 } });
  ok(gw === 6, `1. Satz bis zum Versagen bei 8 → Ziel Satz 2 realistisch ${gw} (statt 11)`);
  const after = [S(30, 10, 1), { ...S(25, 0), done: false, reps: null }] as SetLog[];
  const ga = repGoal({ k: 1, w: 25, repMin: 8, repMax: 12, targetRir: 1, today: after });
  ok(ga === 12, `nach Gewichtsreduktion auf 25 kg → Ziel ${ga} (umgerechnet ~16, gedeckelt am oberen Ende – mehr hieße: Gewicht zu leicht)`);
}

{
  const g = repGoal({ k: 0, w: 180, repMin: 8, repMax: 12, targetRir: 2, today: [], last: { w: 175, r: 12, rir: null }, capacity: e1rm(175, 12, 2) });
  ok(g === 11, `nach Steigerung 175 → 180 kg: Ziel ${g} (Vorhersage, kein zusätzliches +1)`);
}
console.log('— I. Realistischer Wiederholungsabfall');
{
  const r = [0, 1, 2, 3].map((k) => Math.round(expectedSetReps(15, k)));
  ok(r.join('/') === '15/14/13/11', `1. Satz 15 → erwartete Folge ${r.join('/')}`);
  const r8 = [0, 1, 2].map((k) => Math.round(expectedSetReps(8, k)));
  ok(r8.join('/') === '8/7/6', `1. Satz 8 → ${r8.join('/')}`);
}

console.log('— J. Simulation: 24 Einheiten je Übungstyp, Leistung +0,8 %/Einheit, Tagesform ±3 %');
for (const id of ['db-lateral', 'chest-press', 'pushdown', 'rdl', 'leg-extension', 'preacher-curl']) {
  const ex = exOf(id);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const ss: Session[] = [];
  let w = ex.equipment === 'dumbbell' ? 6 : ex.equipment === 'barbell' ? 60 : 30;
  // wahre Leistungsfähigkeit: anfangs so, dass w im mittleren Bereich liegt
  let trueC = w * (1 + ((ex.repMin + ex.repMax) / 2 + ex.targetRir) / 30);
  let decreases = 0;
  let increases = 0;
  let maxRange = ex.repMax;
  const inRange: number[] = [];
  for (let i = 1; i <= 24; i++) {
    const a = adv(ex, ss);
    if (a.weight != null && a.weight > 0) {
      if (a.weight < w) decreases++;
      if (a.weight > w) increases++;
      w = a.weight;
    }
    maxRange = Math.max(maxRange, a.repMax ?? ex.repMax);
    const day = trueC * (1 + 0.03 * rnd());
    const first = Math.max(1, Math.floor(predictReps(day, w, ex.targetRir)));
    const reps = [0, 1, 2].map((k) => Math.max(1, Math.round(expectedSetReps(first, k))));
    inRange.push(reps[0] >= ex.repMin && reps[0] <= (a.repMax ?? ex.repMax) + 1 ? 1 : 0);
    ss.unshift({ ...ses(i, ex, reps.map((r) => S(w, r))), date: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, startedAt: Date.UTC(2026, 0, i * 3), endedAt: Date.UTC(2026, 0, i * 3, 1) } as Session);
    trueC *= 1.008;
  }
  const share = inRange.reduce((a, b) => a + b, 0) / inRange.length;
  ok(share >= 0.8 && decreases <= 2 && increases >= 1 && maxRange <= Math.max(ex.repMax, 25), `${ex.name}: 1. Satz in ${Math.round(share * 100)} % der Einheiten im Bereich, ${increases}× gesteigert, ${decreases}× reduziert, Bereich max. ${ex.repMin}–${maxRange}`);
}

console.log('— K. Trainingshistorie bleibt unverändert');
{
  const ex = exOf('db-lateral');
  const ss = [ses(27, ex, [S(8, 12, 0), S(7, 13, 0), S(7, 10, 0)], { feedback: 'hard' })];
  const before = JSON.stringify(ss);
  adv(ex, ss);
  repGoal({ k: 1, w: 7, repMin: 12, repMax: 20, targetRir: 1, today: ss[0].exercises[0].sets });
  ok(JSON.stringify(ss) === before, 'Empfehlung und Satzziele verändern keine gespeicherten Sätze');
}

console.log('— L. Körpergewicht unverändert über Wdh.');
{
  const ex = exOf('pushup');
  const a = adv(ex, [ses(1, ex, [S(0, 18), S(0, 16), S(0, 15)])]);
  ok(a.type === 'hold' && a.weight == null, `Liegestütze 18/16/15 → ${a.type}, Ziel ${a.repTarget}`);
}
void nextWeight;
console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
