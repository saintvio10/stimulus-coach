import type { ReactNode } from 'react';
import { cn } from '../lib/utils';

/** Kreisförmige Restzeit der Satzpause: der Ring leert sich, in den letzten 10 s wird er orange, am Ende grün */
export function RestRing({ frac, left, size = 64, stroke = 6, done, children, className }: { frac: number; left: number; size?: number; stroke?: number; done?: boolean; children?: ReactNode; className?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const warn = !done && left <= 10;
  // ab 3 s übernimmt der Sekunden-Puls (RestTimer), davor sanftes Atmen
  const soon = warn && left > 3;
  const v = done ? '--rec-green' : warn ? '--rec-orange' : '--accent';
  const color = `rgb(var(${v}))`;
  return (
    <div className={cn('relative grid shrink-0 place-items-center', soon && 'animate-pulse-soft', className)} style={{ width: size, height: size }} data-testid="rest-ring">
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" style={{ filter: `drop-shadow(0 0 ${size / 10}px rgb(var(${v}) / 0.45))` }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / 0.12)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - (done ? 1 : Math.max(0, Math.min(1, frac))))}
          className="transition-[stroke-dashoffset,stroke] duration-300 ease-linear"
        />
      </svg>
      <div className="relative">{children}</div>
    </div>
  );
}
