import { Target, Trophy } from 'lucide-react';
import type { BeatInfo } from '../engine/verdict';
import { cn, fmtNum } from '../lib/utils';

const setTxt = (w: number, r: number) => (w > 0 ? `${fmtNum(w)} kg × ${r}` : `${r} Wdh.`);

/**
 * Ziel vor dem Satz: „11 Wdh. schlagen das letzte Mal“ (+ ab wann es ein Rekord wäre).
 * Erreicht die eingetragene Wdh.-Zahl das Ziel, wird der Hinweis grün – man sieht schon vor dem Abhaken, dass es reicht.
 */
export function BeatHint({ info, reps, dark, className }: { info: BeatInfo; reps: number | null; dark?: boolean; className?: string }) {
  const { last, need, pr } = info;
  const beat = need != null && reps != null && reps >= need;
  const isPr = pr != null && reps != null && reps >= pr;
  const muted = dark ? 'text-white/55' : 'text-muted';
  const prTxt = pr == null ? null : pr === 1 ? 'Höchstgewicht = Rekord' : need != null && pr <= need ? 'zugleich Rekord' : `${pr} = Rekord`;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-xl px-2.5 py-1.5 text-[12.5px] leading-snug transition-colors',
        beat ? 'bg-rec-green/12 text-rec-green' : dark ? 'bg-white/[0.06]' : 'bg-fg/[0.04]',
        className,
      )}
      data-beat={beat ? 'yes' : 'no'}
    >
      {isPr ? <Trophy size={14} className="mt-px shrink-0 text-rec-yellow" /> : <Target size={14} className={cn('mt-px shrink-0', beat ? 'text-rec-green' : 'text-accent')} />}
      <span className="tnum min-w-0">
        {beat ? (
          <b className="font-semibold">{isPr ? 'Damit schlägst du das letzte Mal – und stellst einen Rekord auf' : 'Damit schlägst du das letzte Mal'}</b>
        ) : need != null ? (
          <>
            <b className={cn('font-semibold', !dark && 'text-fg')}>{need} Wdh.</b> schlagen das letzte Mal
          </>
        ) : (
          <>Leichter als zuletzt – Ziel: sauber im Wdh.-Bereich</>
        )}
        <span className={cn(beat ? 'text-rec-green/75' : muted)}>
          {' '}
          · zuletzt {setTxt(last.w, last.reps)}
          {!beat && prTxt ? ` · ${prTxt}` : ''}
        </span>
      </span>
    </div>
  );
}
