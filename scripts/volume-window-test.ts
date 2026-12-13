// Wochenvolumen = Sätze der letzten 7 Kalendertage – überall gleich gezählt und klar datiert
import type { AppData, MuscleId, Session, SetLog } from '../src/lib/types';
import { defaultData as dd } from '../src/lib/store';
import { allEvents } from '../src/engine/activities';
import { computeMuscleState, weeklySeries } from '../src/engine/fatigue';
import { muscleDays, rangeLabel, volumeWindow } from '../src/engine/volumeWindow';
import { weeklyQuests } from '../src/engine/quests';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
/** lokale Uhrzeit an einem Datum */
const t = (d: string, h: number) => {
  const [y, mo, da] = d.split('-').map(Number);
  return new Date(y, mo - 1, da, h, 0).getTime();
};
function session(id: string, date: string, hour: number, sets: number): Session {
  return {
    id,
    date,
    startedAt: t(date, hour),
    endedAt: t(date, hour) + 3.6e6,
    status: 'done',
    title: 'T',
    split: 'upper',
    plannedMinutes: 60,
    exercises: [
      {
        uid: `${id}-0`,
        exerciseId: 'lat-pulldown',
        repMin: 8,
        repMax: 12,
        targetRir: 1,
        restSec: 120,
        recWeight: 60,
        skipped: false,
        note: '',
        sets: Array.from({ length: sets }, (_, j) => ({ id: `${id}-${j}`, weight: 60, reps: 10, rir: 1, rirSet: true, failure: false, done: true, note: '' }) as SetLog),
      },
    ],
  } as Session;
}

const base = dd();
const lat = base.exercises.find((e) => e.id === 'lat-pulldown')!;
const m = (Object.entries(lat.muscles) as [MuscleId, number][]).sort((a, b) => b[1] - a[1])[0][0];

// Zeitraum-Beschriftung
ok(volumeWindow('2026-12-13').label === '7.–13.12.', `Fenster bis So 13.12. = „${volumeWindow('2026-12-13').label}“`);
ok(rangeLabel('2026-11-28', '2026-12-04') === '28.11.–4.12.', 'Monatswechsel: „28.11.–4.12.“');

// Zählregel nach Kalendertagen (nicht 7 × 24 h)
const s6 = session('a', '2026-12-06', 21, 4); // Sa 6.12. abends (Ende 22 Uhr) – liegt außerhalb von 7.–13.12.
const s7 = session('b', '2026-12-07', 6, 3); //  Mo 7.12. frühmorgens – erster gezählter Tag
const data = { ...base, sessions: [s6, s7], activities: [] } as AppData;
const ev = allEvents(data);
const at = t('2026-12-13', 8);
const st = computeMuscleState(m, ev, at);
const per = (lat.muscles[m] ?? 1) as number;
ok(Math.abs(st.vol7 - 3 * per) < 0.01, `So 13.12. 8 Uhr: zählt nur Mo 7.12. (${st.vol7} Sätze) – nicht Sa 6.12. 22 Uhr, obwohl < 7 × 24 h her`);
ok(Math.abs(computeMuscleState(m, ev, t('2026-12-12', 23)).vol7 - 7 * per) < 0.01, 'Sa 12.12.: Sa 6.12. zählt noch (7. Tag)');
ok(Math.abs(computeMuscleState(m, ev, t('2026-12-14', 0) + 60_000).vol7) < 0.01, 'Mo 14.12. 0:01: Mo 7.12. ist herausgefallen');

// Tage im Einzelnen + wann Sätze herausfallen
const md = muscleDays(ev, m, '2026-12-13', at);
ok(md.days.length === 7 && md.days[0].date === '2026-12-07' && md.days[6].date === '2026-12-13', '7 Tage: 7.12. bis 13.12.');
ok(Math.abs(md.days[0].sets - 3 * per) < 0.01 && Math.abs(md.total - st.vol7) < 0.01, 'Tagesbalken ergeben dieselbe Summe wie die Anzeige');
ok(md.drops[0]?.on === '2026-12-14' && md.drops[0]?.from === '2026-12-07', 'Sätze vom Mo 7.12. fallen am Mo 14.12. heraus');

// Verlauf: letzter Balken = 7-Tage-Volumen
const ws = weeklySeries(ev, m, 4, at);
const last = ws[ws.length - 1];
ok(Math.abs(last.direct + last.indirect - st.vol7) < 0.15 && last.label === '7.12.', `Verlauf: letzter Block ab 7.12. = ${last.direct + last.indirect} Sätze`);

// Wochen-Aufgabe „Alle Muskeln im Ziel“ nutzt dieselben 7 Tage: Sonntags-Training zählt am Montag noch
const sun = session('c', '2026-12-13', 18, 6);
const d2 = { ...base, sessions: [sun], activities: [] } as AppData;
const q = weeklyQuests(d2, (mm) => (mm === m ? 3 : 0), '2026-12-14').find((x) => x.id === 'muscles')!;
ok(q.done, `Mo 14.12.: ${q.title} – Training vom So 13.12. zählt (${q.hint})`);
ok(q.title.includes('8.–14.12.'), 'Aufgabe nennt den Zeitraum');

console.log(fails ? `\n${fails} FEHLER` : '\nAlle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
