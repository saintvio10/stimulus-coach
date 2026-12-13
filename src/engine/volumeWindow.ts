import type { MuscleId } from '../lib/types';
import { addDays, dateKey, diffDays, WEEKDAYS_SHORT, weekdayOf } from '../lib/utils';
import type { StimulusEvent } from './fatigue';

/**
 * Wochenvolumen je Muskel = Sätze der letzten 7 Kalendertage (heute + 6 Tage davor), überall in der App gleich.
 * Begründung: Studien zum Volumen zählen Sätze pro 7-Tage-Zyklus; die Verteilung innerhalb der Woche spielt bei
 * gleichem Volumen kaum eine Rolle. Ein festes Mo–So-Fenster würde ein Sonntags-Training am Montag „vergessen“.
 * Ein Training zählt also am Trainingstag und an den 6 Tagen danach.
 */

/** „7.–13.12.“ bzw. „28.11.–4.12.“ */
export function rangeLabel(from: string, to: string): string {
  const [, fm, fd] = from.split('-').map(Number);
  const [, tm, td] = to.split('-').map(Number);
  return fm === tm ? `${fd}.–${td}.${tm}.` : `${fd}.${fm}.–${td}.${tm}.`;
}

/** Das 7-Tage-Fenster, das am Tag `day` endet */
export function volumeWindow(day = dateKey()): { from: string; to: string; label: string } {
  const from = addDays(day, -6);
  return { from, to: day, label: rangeLabel(from, day) };
}

/** kurzer Tagesname mit Datum, z. B. „Mo 14.12.“ */
export function dayShort(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${WEEKDAYS_SHORT[weekdayOf(key)]} ${d}.${m}.`;
}

export interface VolumeDay {
  date: string;
  sets: number;
  direct: number;
}

/**
 * Sätze eines Muskels je Tag im 7-Tage-Fenster bis `day` (nur bis `now`, also ohne Zukunft) und wann sie herausfallen.
 * `drops`: chronologisch, „am Tag `on` fallen `sets` Sätze vom Tag `from` heraus“.
 */
export function muscleDays(
  events: StimulusEvent[],
  m: MuscleId,
  day = dateKey(),
  now = Date.now(),
): { days: VolumeDay[]; total: number; drops: { on: string; from: string; sets: number }[] } {
  const win = volumeWindow(day);
  const days: VolumeDay[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(win.from, i), sets: 0, direct: 0 }));
  for (const e of events) {
    if (e.muscle !== m || e.t > now) continue;
    const k = dateKey(e.t);
    const i = diffDays(k, win.from);
    if (i < 0 || i > 6) continue;
    days[i].sets += e.sets;
    if (e.direct) days[i].direct += e.sets;
  }
  const total = days.reduce((a, d) => a + d.sets, 0);
  const drops = days.filter((d) => d.sets >= 0.25).map((d) => ({ on: addDays(d.date, 7), from: d.date, sets: d.sets }));
  return { days, total, drops };
}
