import { ArrowDown, ArrowUp } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { Exercise, SessionExercise } from '../lib/types';
import { liveAdjust } from '../engine/liveAdjust';
import { cn, fmtNum } from '../lib/utils';

/** Hinweis nach einem Satz: Gewicht für die restlichen Sätze anpassen? (übernehmen / ablehnen) */
export function LiveAdjustBanner({ sessionId, se, ex, dark, compact, onApplied }: { sessionId: string; se: SessionExercise; ex: Exercise; dark?: boolean; compact?: boolean; onApplied?: (w: number) => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const adj = liveAdjust(se, ex, s.settings);
  if (!adj) return null;
  const down = adj.dir === 'down';
  const apply = () => {
    s.setWeightFrom(sessionId, se.uid, adj.nextSetId, adj.to);
    s.patchExercise(sessionId, se.uid, { liveDismissed: adj.afterSetId });
    onApplied?.(adj.to);
    toast(`Restliche Sätze: ${fmtNum(adj.to)} kg`);
  };
  const dismiss = () => s.patchExercise(sessionId, se.uid, { liveDismissed: adj.afterSetId });
  const endHere = () => {
    for (const x of se.sets.filter((y) => !y.done)) s.removeSet(sessionId, se.uid, x.id);
    toast('Übung beendet – die erledigten Sätze zählen');
  };
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-2xl px-3.5 py-3 ring-1',
        down ? 'bg-rec-orange/10 ring-rec-orange/30' : 'bg-accent/10 ring-accent/30',
        dark && 'text-fg',
      )}
      role="status"
    >
      <div className="flex items-start gap-2.5">
        <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', down ? 'bg-rec-orange text-black' : 'bg-accent text-on-accent')}>
          {down ? <ArrowDown size={14} strokeWidth={3} /> : <ArrowUp size={14} strokeWidth={3} />}
        </span>
        <div className="min-w-0">
          <div className="text-[calc(14px*var(--dt))] font-semibold leading-snug">{adj.title}</div>
          {!compact && <div className={cn('mt-0.5 text-[calc(12.5px*var(--dt))] leading-snug', dark ? 'text-fg/60' : 'text-muted')}>{adj.reason}</div>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pl-8">
        {adj.to !== adj.from && (
          <button onClick={apply} className={cn('h-9 rounded-full px-4 text-[calc(13px*var(--dt))] font-semibold', down ? 'bg-rec-orange text-black' : 'bg-accent text-on-accent')}>
            {fmtNum(adj.to)} kg übernehmen
          </button>
        )}
        {adj.endOption && (
          <button onClick={endHere} className={cn('h-9 rounded-full px-4 text-[calc(13px*var(--dt))] font-semibold', dark ? 'bg-fg/10 text-fg' : 'bg-fg/[0.08]')}>
            Übung beenden
          </button>
        )}
        <button onClick={dismiss} className={cn('h-9 rounded-full px-3 text-[calc(13px*var(--dt))] font-medium', dark ? 'text-fg/60' : 'text-muted')}>
          Bei {fmtNum(adj.from)} kg bleiben
        </button>
      </div>
    </div>
  );
}
