// Erholungsanzeige als geschätzter Zeitpunkt („erholt ca. morgen früh“)
(globalThis as { process?: { env: Record<string, string> } }).process!.env.TZ = 'Europe/Berlin';
import { computeAllStates, recoveryInfo, recoveryWhen } from '../src/engine/fatigue';
import type { StimulusEvent } from '../src/engine/fatigue';
const HOUR = 3_600_000;
const now = Date.parse('2026-11-27T19:00:00+01:00'); // Fr 19 Uhr
let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const ev = (m: string, sets: number, hAgo: number): StimulusEvent => ({ t: now - hAgo * HOUR, muscle: m as never, sets, fatigue: sets, direct: true, load: 0 });
const st = computeAllStates([ev('biceps', 8, 1), ev('quads', 6, 30), ev('chest', 3, 70), ev('calves', 3, 2)], now, {});
for (const m of ['biceps', 'quads', 'chest', 'calves', 'lats'] as const) {
  const r = recoveryInfo(st[m], now);
  console.log(`  ${m.padEnd(8)} ${r.label.padEnd(30)} · ${r.advice} (bereit ${new Date(r.readyAt).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })})`);
}
const bi = recoveryInfo(st.biceps, now);
ok(/^(Morgen|Übermorgen|\w+) gegen \d+ Uhr erholt$/.test(bi.label) && !bi.label.includes('ca.') && bi.level === 'fresh', `Bizeps 8 Sätze vor 1 h → „${bi.label}“ (ohne „ca.“), frisch belastet`);
ok(/· Noch \d+ Std\.$/.test(bi.short) && Number(bi.short.match(/Noch (\d+)/)![1]) === Math.ceil((bi.readyAt - now) / HOUR), `Reststunden aus derselben Schätzung: „${bi.short}“`);
const later = recoveryInfo(st.biceps, now + 5 * HOUR);
ok(Number(later.short.match(/Noch (\d+)/)![1]) === Math.ceil((bi.readyAt - now) / HOUR) - 5, 'Reststunden aktuell beim späteren Öffnen (5 h später → 5 Std. weniger)');
ok(bi.readyAt > now + 24 * HOUR, 'Bizeps braucht > 24 h');
ok(recoveryInfo(st.lats, now).label === 'Erholt', 'Unbelasteter Muskel → „Erholt“');
ok(recoveryWhen(now + 3 * HOUR, now) === 'Heute gegen 22 Uhr', `Fr 22 Uhr → „${recoveryWhen(now + 3 * HOUR, now)}“`);
ok(recoveryWhen(now + 23 * HOUR, now) === 'Morgen gegen 18 Uhr', `Sa 18 Uhr → „${recoveryWhen(now + 23 * HOUR, now)}“`);
ok(recoveryWhen(now + 42 * HOUR, now) === 'Übermorgen gegen 13 Uhr', 'So 13 Uhr → „Übermorgen gegen 13 Uhr“');
ok(recoveryWhen(now + 56 * HOUR, now) === 'Montag gegen 3 Uhr', 'Mo 3 Uhr → „Montag gegen 3 Uhr“');
ok(recoveryWhen(now + 23 * HOUR + 40 * 60_000, now) === 'Morgen gegen 19 Uhr', 'auf die volle Stunde gerundet');
console.log(fails ? `${fails} FEHLER` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
