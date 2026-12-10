import { useMemo } from 'react';
import type { Exercise, Session } from '../lib/types';
import { sideBalance } from '../engine/sides';
import { cn, fmtNum, fmtShortDay } from '../lib/utils';

const TONE = { none: 'text-muted', prelim: 'text-muted', balanced: 'text-rec-green', tendency: 'text-rec-yellow', imbalance: 'text-rec-orange' } as const;
const TITLE = { none: 'Noch keine Messung', prelim: 'Vorläufig', balanced: 'Ausgeglichen', tendency: 'Leichte Tendenz', imbalance: 'Beständiger Unterschied' } as const;

/** Links vs. rechts je Einheit (nur getrennt gemessene Sätze) + Bewertung über mehrere Einheiten */
export function SideBalance({ ex, sessions, compact }: { ex: Exercise; sessions: Session[]; compact?: boolean }) {
  const a = useMemo(() => sideBalance(ex.id, sessions), [ex.id, sessions]);
  if (!ex.unilateral) return null;
  const rows = a.points.slice(-(compact ? 4 : 8)).reverse();
  const max = Math.max(1, ...rows.flatMap((p) => [p.sumL, p.sumR]));
  return (
    <div className={cn('flex flex-col gap-2', !compact && 'rounded-2xl bg-raised p-3.5')} data-testid="side-balance">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[calc(13.5px*var(--dt))] font-semibold">Links vs. rechts</span>
        <span className={cn('text-[calc(12px*var(--dt))] font-semibold', TONE[a.verdict])} data-verdict={a.verdict}>
          {TITLE[a.verdict]}
          {a.weaker && a.verdict !== 'balanced' ? ` · ${a.weaker === 'L' ? 'links' : 'rechts'} schwächer` : ''}
        </span>
      </div>
      {rows.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-[3.6rem_1fr_1fr_3rem] gap-2 text-[calc(11px*var(--dt))] font-medium uppercase tracking-wider text-muted">
            <span />
            <span>Links</span>
            <span>Rechts</span>
            <span className="text-right">Diff.</span>
          </div>
          {rows.map((p, i) => {
            const sameW = p.weights.every((w) => w === p.weights[0]);
            return (
              <div key={p.date + i} className="grid grid-cols-[3.6rem_1fr_1fr_3rem] items-center gap-2 text-[calc(12px*var(--dt))]">
                <span className="text-muted">
                  {fmtShortDay(p.date)}
                  <span className="tnum block text-[calc(11px*var(--dt))]">{sameW ? `${fmtNum(p.weights[0])} kg` : 'versch. kg'}</span>
                </span>
                {(['L', 'R'] as const).map((side) => {
                  const reps = side === 'L' ? p.L : p.R;
                  const sum = side === 'L' ? p.sumL : p.sumR;
                  const weak = side === 'L' ? p.sumL < p.sumR : p.sumR < p.sumL;
                  return (
                    <span key={side} className="min-w-0">
                      <span className="tnum block truncate">{reps.join(' · ')}</span>
                      <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-bg">
                        <span className={cn('block h-full rounded-full', weak ? 'bg-rec-orange/80' : 'bg-accent')} style={{ width: `${(sum / max) * 100}%` }} />
                      </span>
                    </span>
                  );
                })}
                <span className={cn('tnum text-right font-semibold', Math.abs(p.diffPct) < 5 ? 'text-muted' : 'text-fg')}>
                  {p.diffPct === 0 ? '±0' : `${Math.round(Math.abs(p.diffPct))} %`}
                  <span className="block text-[calc(11px*var(--dt))] font-normal text-muted">{p.diffPct > 0 ? 'L weniger' : p.diffPct < 0 ? 'R weniger' : ''}</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[calc(11.5px*var(--dt))] leading-snug text-muted">{a.text}</p>
      {a.linkedSets > 0 && a.n > 0 && <p className="text-[calc(11px*var(--dt))] text-muted">{a.linkedSets} gemeinsam eingetragene Sätze (🔗) sind nicht berücksichtigt – sie wurden nicht je Seite gemessen.</p>}
    </div>
  );
}
