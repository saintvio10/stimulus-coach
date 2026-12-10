import { useEffect } from 'react';
import { useSetPopup } from '../lib/hooks';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';

const STYLE = {
  great: { ring: 'ring-rec-green/50', dot: 'bg-rec-green', title: 'text-rec-green', icon: '🔥' },
  good: { ring: 'ring-rec-green/40', dot: 'bg-rec-green', title: 'text-rec-green', icon: '✓' },
  ok: { ring: 'ring-rec-yellow/40', dot: 'bg-rec-yellow', title: 'text-rec-yellow', icon: '•' },
  low: { ring: 'ring-rec-orange/45', dot: 'bg-rec-orange', title: 'text-rec-orange', icon: '↓' },
  light: { ring: 'ring-accent/45', dot: 'bg-accent', title: 'text-accent', icon: '↑' },
} as const;

/** Feedback-Pop-up nach jedem Satz – oben, über allem, verschwindet nach 3 s (antippen schließt sofort) */
export function SetPopup() {
  const { data, id, hide } = useSetPopup();
  const vibrate = useStore((s) => s.settings.vibrate);
  const beat = !!data?.beat;
  useEffect(() => {
    if (beat && vibrate) navigator.vibrate?.([25, 40, 25]);
  }, [id, beat, vibrate]);
  if (!data) return null;
  const st = STYLE[data.tone];
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex justify-center px-3 pt-[calc(env(safe-area-inset-top,0px)+10px)]">
      <button
        key={id}
        onClick={hide}
        className={cn(
          'pointer-events-auto w-full max-w-md overflow-hidden rounded-[22px] text-left text-fg shadow-2xl backdrop-blur',
          beat ? 'beat-celebrate bg-[rgb(var(--surface))] ring-1 ring-rec-green/40' : cn('animate-fade-up bg-surface/95 ring-1', st.ring),
        )}
        role="status"
      >
        <div className="flex items-start gap-3 px-4 py-3">
          <span className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-[calc(15px*var(--dt))] font-bold text-black', st.dot)}>{beat ? '💪' : st.icon}</span>
          <div className="min-w-0">
            <div className={cn('text-[calc(15px*var(--dt))] font-bold leading-snug', st.title)}>{data.title}</div>
            <div className="tnum mt-0.5 text-[calc(13px*var(--dt))] text-fg/80">{data.line}</div>
            {data.hint && <div className="mt-0.5 text-[calc(12px*var(--dt))] text-fg/65">{data.hint}</div>}
            <div className="mt-0.5 truncate text-[calc(11px*var(--dt))] text-fg/60">
              {data.exercise} · Satz {data.set}
            </div>
          </div>
        </div>
        <div className="h-0.5 w-full bg-fg/10">
          <div className={cn('h-full origin-left animate-shrink', st.dot)} />
        </div>
      </button>
    </div>
  );
}
