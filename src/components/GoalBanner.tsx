import { confirmedRir } from '../engine/style';
import type { Exercise, ProgressionAdvice, Session, SessionExercise } from '../lib/types';
import { exposures } from '../engine/progression';
import { cn, fmtNum, loadHint } from '../lib/utils';
import { setGoals } from './FocusProgress';

/** Zielvorgabe des aktuellen Satzes – groß und immer an derselben Stelle (Gewicht × Wdh. · RIR) */
export function GoalBanner({ ex, se, advice, prior, dark, className }: { ex: Exercise; se: SessionExercise; advice: ProgressionAdvice | null; prior: Session[]; dark?: boolean; className?: string }) {
  const lastExp = exposures(ex.id, prior)[0];
  const last = lastExp ? lastExp.sets.map((x) => ({ w: x.weight ?? 0, r: x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0, rir: confirmedRir(x, lastExp.targetRir) })) : null;
  const goals = setGoals(se, advice, last);
  const cur = goals.find((g) => g.current);
  if (!cur || se.skipped) return null;
  const bw = ex.equipment === 'bodyweight';
  const w = cur.w;
  const l = cur.last;
  return (
    <div
      data-testid="goal-banner"
      className={cn('rounded-2xl px-4 py-3', dark ? 'bg-accent/[0.16] ring-1 ring-accent/30' : 'bg-accent/[0.1] ring-1 ring-accent/25', className)}
    >
      <div className={cn('text-[calc(11px*var(--dt))] font-semibold uppercase tracking-[0.12em]', dark ? 'text-fg/60' : 'text-muted')}>
        Ziel · Satz {cur.k + 1}/{se.sets.length}
      </div>
      <div className="tnum mt-0.5 flex flex-wrap items-baseline gap-x-2 leading-none">
        <span className="text-[calc(34px*var(--dt))] font-bold tracking-tight">{cur.goal}</span>
        <span className="text-[calc(16px*var(--dt))] font-semibold">Wdh.{ex.unilateral ? ' je Seite' : ''}</span>
        <span className="text-[calc(16px*var(--dt))] font-semibold opacity-70">×</span>
        <span className="text-[calc(24px*var(--dt))] font-bold tracking-tight">{bw && !w ? 'Körpergewicht' : w != null && w > 0 ? `${fmtNum(w)} kg` : 'Gewicht wählen'}</span>
        <span className="text-[calc(16px*var(--dt))] font-semibold text-accent">· RIR {se.targetRir}</span>
      </div>
      <div className={cn('mt-1.5 text-[calc(12px*var(--dt))]', dark ? 'text-fg/65' : 'text-muted')}>
        Bereich {se.repMin}–{se.repMax}
        {loadHint(ex) && w ? ` · ${loadHint(ex)}` : ''}
        {l ? ` · letztes Mal ${bw && !l.w ? l.r : `${fmtNum(l.w)} × ${l.r}`}` : ''}
      </div>
    </div>
  );
}
