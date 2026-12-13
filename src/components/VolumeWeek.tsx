import type { MuscleId } from '../lib/types';
import type { StimulusEvent } from '../engine/fatigue';
import { dayShort, muscleDays, volumeWindow } from '../engine/volumeWindow';
import { cn, dateKey, fmtNum, relDayLabel, WEEKDAYS_SHORT, weekdayOf } from '../lib/utils';

const n = (x: number) => fmtNum(Math.round(x * 2) / 2);

/**
 * Die 7 gezählten Tage eines Muskels als kleine Balken (Tag + Datum, Sätze darüber) und wann Sätze wieder herausfallen.
 * `plannedToday`: Sätze, die die heutige Einheit noch bringt (als heller Aufsatz auf dem heutigen Balken).
 */
export function VolumeWeek({
  events,
  muscle,
  target,
  plannedToday = 0,
  className,
}: {
  events: StimulusEvent[];
  muscle: MuscleId;
  target?: number;
  plannedToday?: number;
  className?: string;
}) {
  const today = dateKey();
  const win = volumeWindow(today);
  const { days, total, drops } = muscleDays(events, muscle, today);
  const max = Math.max(1, ...days.map((d) => d.sets + (d.date === today ? plannedToday : 0)), (target ?? 0) / 3);
  const next = drops[0];
  return (
    <div className={cn('flex flex-col gap-2', className)} data-testid="volume-week">
      <div className="flex items-baseline justify-between text-[calc(12px*var(--dt))]">
        <span className="font-medium">Gezählt: {win.label}</span>
        <span className="tnum text-muted">
          {n(total)}
          {plannedToday > 0 && <span className="text-accent"> +{n(plannedToday)}</span>}
          {target != null && ` / ${n(target)}`} Sätze
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1" role="list" aria-label={`Sätze je Tag, ${win.label}`}>
        {days.map((d) => {
          const isToday = d.date === today;
          const extra = isToday ? plannedToday : 0;
          const h = (x: number) => `${Math.max(0, (x / max) * 100)}%`;
          return (
            <div key={d.date} role="listitem" className="flex flex-col items-center gap-1" aria-label={`${dayShort(d.date)}: ${n(d.sets)} Sätze`}>
              <span className={cn('tnum h-4 text-[calc(11px*var(--dt))] font-semibold leading-4', d.sets + extra > 0 ? 'text-fg' : 'text-transparent')}>
                {d.sets > 0 ? n(d.sets) : extra > 0 ? `+${n(extra)}` : '0'}
              </span>
              <div className="flex h-12 w-full max-w-[28px] flex-col justify-end overflow-hidden rounded-md bg-fg/[0.06]">
                {extra > 0 && <div className="w-full bg-accent/40" style={{ height: h(extra) }} />}
                {d.sets > 0 && <div className="w-full bg-accent" style={{ height: h(d.sets) }} />}
              </div>
              <span className={cn('text-[calc(11px*var(--dt))] leading-tight', isToday ? 'font-semibold text-fg' : 'text-muted')}>
                {isToday ? 'Heute' : WEEKDAYS_SHORT[weekdayOf(d.date)]}
              </span>
              <span className="tnum -mt-1 text-[calc(11px*var(--dt))] leading-tight text-muted">{Number(d.date.slice(8))}.</span>
            </div>
          );
        })}
      </div>
      <p className="text-[calc(12px*var(--dt))] leading-snug text-muted">
        {next ? (
          <>
            <b className="font-semibold text-fg">{relDayLabel(next.on).replace(/,.*$/, '')}</b>
            {relDayLabel(next.on).includes(',') ? ` (${dayShort(next.on)})` : ''} fallen {n(next.sets)} Sätze vom {dayShort(next.from)} heraus.{' '}
          </>
        ) : (
          'In diesen 7 Tagen noch keine Sätze. '
        )}
        Jedes Training zählt am Trainingstag und 6 Tage danach.
      </p>
    </div>
  );
}
