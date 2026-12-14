import { Check, Target, Trophy } from 'lucide-react';
import type { BeatInfo } from '../engine/verdict';
import { cn, fmtNum } from '../lib/utils';

const setTxt = (w: number, r: number) => (w > 0 ? `${fmtNum(w)} kg × ${r}` : `${r} Wdh.`);

/**
 * Ziel vor dem Satz: „Schaffst du 10 Wdh., bist du stärker als letztes Mal“ (+ ab wann es ein Rekord wäre).
 * Reichen die eingetragenen Wdh., wird der Hinweis grün – man sieht schon vor dem Abhaken, dass es reicht.
 */
export function BeatHint({ info, reps, dark, className }: { info: BeatInfo; reps: number | null; dark?: boolean; className?: string }) {
  const { w, last, need, pr } = info;
  const beat = need != null && reps != null && reps >= need;
  const isPr = pr != null && reps != null && reps >= pr;
  const strong = dark ? 'text-fg' : 'text-fg';
  const muted = beat ? 'text-rec-green/75' : dark ? 'text-fg/65' : 'text-muted';
  const extra = beat
    ? null
    : pr === 1
      ? `${fmtNum(w)} kg sind dein neues Höchstgewicht 🏆`
      : pr != null && need != null && pr > need
        ? `ab ${pr} Wdh. neuer Rekord`
        : pr != null && need != null && pr <= need
          ? 'das wäre zugleich ein neuer Rekord'
          : null;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-xl px-2.5 py-1.5 text-[calc(12.5px*var(--dt))] leading-snug transition-colors',
        beat ? 'bg-rec-green/12 text-rec-green' : dark ? 'bg-fg/[0.06]' : 'bg-fg/[0.04]',
        className,
      )}
      data-beat={beat ? 'yes' : 'no'}
    >
      {beat ? (
        isPr ? <Trophy size={14} className="mt-px shrink-0 text-gold" /> : <Check size={14} className="mt-px shrink-0" />
      ) : (
        <Target size={14} className="mt-px shrink-0 text-accent" />
      )}
      <div className="tnum min-w-0">
        <div>
          {beat ? (
            <b className="font-semibold">{isPr ? 'Stärker als letztes Mal – neuer Rekord!' : 'Stärker als letztes Mal'}</b>
          ) : need != null ? (
            <>
              Schaffst du <b className={cn('font-semibold', strong)}>{need} Wdh.</b>, bist du stärker als letztes Mal
            </>
          ) : info.comparable === false && w > last.w ? (
            <>Deutlich mehr Gewicht als letztes Mal – nicht direkt vergleichbar</>
          ) : info.comparable === false ? (
            <>Deutlich anderes Gewicht als letztes Mal – sauber im Wdh.-Bereich bleiben</>
          ) : (
            <>Leichter als letztes Mal – sauber im Wdh.-Bereich bleiben</>
          )}
        </div>
        <div className={muted}>
          Letztes Mal: {setTxt(last.w, last.reps)}
          {extra ? ` · ${extra}` : ''}
        </div>
      </div>
    </div>
  );
}
