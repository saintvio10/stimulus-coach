import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info, Sparkles } from 'lucide-react';
import type { Exercise } from '../lib/types';
import type { PlannedExercise } from '../engine/planner';
import { MUSCLE } from '../lib/muscles';
import { useLongPress } from '../lib/gestures';
import { cn, fmtNum, relDayLabel } from '../lib/utils';
import { ExerciseVisual } from './ExerciseVisual';

/**
 * Gedrückt halten → Vorschau (wie „Haptic Touch“ in iOS): eine Karte wächst aus der gehaltenen Zeile heraus,
 * der Hintergrund wird unscharf. Antippen daneben oder Escape schließt. Normales Antippen bleibt unverändert.
 */
export function PeekOnHold({ children, peek, className, label }: { children: ReactNode; peek: (close: () => void) => ReactNode; className?: string; label: string }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const ref = useLongPress<HTMLDivElement>(() => {
    if (ref.current) setRect(ref.current.getBoundingClientRect());
  });
  const close = () => setRect(null);
  return (
    <div ref={ref} className={cn('select-none [-webkit-touch-callout:none]', className)} aria-description={`${label} – gedrückt halten für eine Vorschau`}>
      {children}
      {rect && createPortal(<PeekLayer from={rect} onClose={close}>{peek(close)}</PeekLayer>, document.body)}
    </div>
  );
}

function PeekLayer({ from, onClose, children }: { from: DOMRect; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const [origin, setOrigin] = useState('50% 50%');
  // Die Karte wächst aus der gehaltenen Zeile: Ursprung der Animation = Mitte der Zeile, relativ zur Karte
  useLayoutEffect(() => {
    const r = panel.current?.getBoundingClientRect();
    if (!r) return;
    const x = from.left + from.width / 2 - r.left;
    const y = from.top + from.height / 2 - r.top;
    setOrigin(`${Math.round(x)}px ${Math.round(y)}px`);
  }, [from]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4" role="dialog" aria-modal="true" data-testid="exercise-peek">
      <div className="absolute inset-0 animate-scrim-in bg-black/55 backdrop-blur-md" onClick={onClose} aria-hidden />
      <div ref={panel} className="animate-peek relative w-full max-w-[360px]" style={{ transformOrigin: origin }}>
        {children}
      </div>
    </div>
  );
}

/** Inhalt der Vorschau einer geplanten Übung: Bewegung, heutiges Ziel, letztes Mal, Begründung */
export function ExercisePeek({ ex, p, onInfo, onClose }: { ex: Exercise; p: PlannedExercise; onInfo: () => void; onClose: () => void }) {
  const a = p.advice;
  const muscles = (Object.entries(ex.muscles) as [keyof typeof MUSCLE, number][])
    .filter(([, v]) => v >= 0.5)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([m]) => MUSCLE[m]?.label)
    .filter(Boolean);
  const trend = a.type === 'increase' ? { t: 'Steigern', c: 'text-rec-green' } : a.type === 'deload' ? { t: 'Leichter', c: 'text-rec-orange' } : null;
  return (
    <div className="overflow-hidden rounded-[26px] border border-line/10 bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
      <div className="relative h-48 overflow-hidden bg-[rgb(var(--img-bg))]">
        <ExerciseVisual ex={ex} className="h-full w-full" />
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <div className="text-[calc(18px*var(--dt))] font-semibold leading-tight tracking-tight">{ex.name}</div>
          {muscles.length > 0 && <div className="mt-0.5 text-[calc(12.5px*var(--dt))] text-muted">{muscles.join(' · ')}</div>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-raised px-3 py-2.5">
            <div className="text-[calc(11px*var(--dt))] text-muted">Heute</div>
            <div className="tnum text-[calc(15px*var(--dt))] font-semibold">
              {p.sets} × {p.repMin}–{p.repMax}
            </div>
            <div className="tnum text-[calc(12px*var(--dt))] text-muted">
              {p.recWeight != null ? `${fmtNum(p.recWeight)} kg · ` : ''}RIR {p.targetRir}
              {trend && <span className={cn('ml-1 font-semibold', trend.c)}>{trend.t}</span>}
            </div>
          </div>
          <div className="rounded-2xl bg-raised px-3 py-2.5">
            <div className="text-[calc(11px*var(--dt))] text-muted">Letztes Mal{a.lastDate ? ` · ${relDayLabel(a.lastDate).replace(/^\w+, /, '')}` : ''}</div>
            {a.lastWeight != null && a.lastReps.length ? (
              <>
                <div className="tnum text-[calc(15px*var(--dt))] font-semibold">{fmtNum(a.lastWeight)} kg</div>
                <div className="tnum truncate text-[calc(12px*var(--dt))] text-muted">{a.lastReps.join(' · ')} Wdh.</div>
              </>
            ) : (
              <div className="text-[calc(13px*var(--dt))] text-muted">Noch nicht gemacht</div>
            )}
          </div>
        </div>
        {a.text && (
          <p className="flex gap-2 rounded-2xl bg-accent/10 px-3 py-2.5 text-[calc(12.5px*var(--dt))] leading-snug text-fg/85">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-accent" />
            <span>{a.text}</span>
          </p>
        )}
        <div className="flex gap-2">
          <button
            onClick={() => {
              onClose();
              onInfo();
            }}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-fg text-[calc(14px*var(--dt))] font-semibold text-bg"
          >
            <Info size={16} /> Erklärung & Ziel
          </button>
          <button onClick={onClose} className="h-11 rounded-full bg-raised px-5 text-[calc(14px*var(--dt))] font-medium">
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
