import { useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { cn } from '../lib/utils';
import { project, rubberband, spring, springTransition, Velocity } from '../lib/spring';

/** Schieberegler „Zum Starten wischen“ – verhindert versehentliches Starten. Tippen/Enter auf den Knopf startet ebenfalls. */
export function SwipeToStart({ label = 'Zum Starten wischen', onComplete, className }: { label?: string; onComplete: () => void; className?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState<{ startX: number; base: number } | null>(null);
  const [done, setDone] = useState(false);
  const vel = useRef(new Velocity());
  const [curve, setCurve] = useState(() => spring({ response: 0.3 }));
  const THUMB = 48;
  const max = () => Math.max(0, (track.current?.clientWidth ?? 240) - THUMB - 8);

  const finish = (v = 0) => {
    setCurve(spring({ damping: 1, response: 0.25, velocity: Math.max(0, v), distance: Math.max(1, max() - x) }));
    setDone(true);
    setX(max());
    try {
      navigator.vibrate?.(30);
    } catch {
      /* ignore */
    }
    setTimeout(onComplete, 220);
  };

  return (
    <div
      ref={track}
      className={cn('relative h-14 min-w-0 flex-1 select-none overflow-hidden rounded-full bg-fg/90 p-1 touch-pan-y', className)}
      onPointerMove={(e) => {
        if (!drag || done) return;
        vel.current.push(e.clientX);
        // folgt dem Finger 1:1; über die Enden hinaus mit Gummiband statt hartem Stopp
        const raw = drag.base + e.clientX - drag.startX;
        const m = max();
        setX(raw < 0 ? rubberband(raw, 120, 0.3) : raw > m ? m + rubberband(raw - m, 120, 0.3) : raw);
      }}
      onPointerUp={() => {
        if (!drag || done) return;
        setDrag(null);
        const v = vel.current.get();
        // Schwung zählt mit: ein zügiger Wisch ab gut einem Drittel reicht
        if (x > max() * 0.82 || (v > 0 && x > max() * 0.3 && x + project(v) > max())) finish(v);
        else {
          setCurve(spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: -v, distance: Math.max(1, x) }));
          setX(0);
        }
      }}
      onPointerCancel={() => {
        setDrag(null);
        setCurve(spring({ response: 0.3 }));
        setX(0);
      }}
    >
      <div className="absolute inset-y-1 left-1 rounded-full bg-accent/25" style={{ width: Math.max(0, x) + THUMB, transition: drag ? 'none' : springTransition(['width'], curve) }} />
      <span
        className="pointer-events-none absolute inset-0 flex items-center justify-center pl-12 text-[calc(15px*var(--dt))] font-medium text-bg transition-opacity"
        style={{ opacity: 1 - (x / (max() || 1)) * 0.9 }}
      >
        {label}
      </span>
      <button
        type="button"
        aria-label="Training starten"
        className={cn(
          'no-press relative z-10 grid h-12 w-12 place-items-center rounded-full bg-bg text-fg shadow-lg',
        )}
        style={{ transform: `translateX(${x}px)`, touchAction: 'none', transition: drag ? 'none' : springTransition(['transform'], curve) }}
        onPointerDown={(e) => {
          vel.current.reset(e.clientX);
          (e.currentTarget.parentElement as HTMLElement).setPointerCapture?.(e.pointerId);
          setDrag({ startX: e.clientX, base: x });
        }}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && finish()}
        onClick={(e) => {
          // reiner Klick ohne Ziehen (z. B. Maus/Tastatur) startet ebenfalls
          if (e.detail === 0) finish();
        }}
      >
        {done ? <Check size={18} /> : <ArrowRight size={18} />}
      </button>
    </div>
  );
}
