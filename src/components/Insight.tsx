import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '../lib/utils';

/** Kernaussage oben auf einer Analyse-Seite (Hick: erst die eine wichtige Aussage, Details darunter) */
export function Insight({ title, text, tone = 'accent', testId }: { title: ReactNode; text?: ReactNode; tone?: 'accent' | 'green' | 'yellow'; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'flex items-start gap-3 rounded-2xl border px-4 py-3.5',
        tone === 'green' ? 'border-rec-green/30 bg-rec-green/[0.07]' : tone === 'yellow' ? 'border-rec-yellow/30 bg-rec-yellow/[0.07]' : 'border-accent/30 bg-accent/[0.07]',
      )}
    >
      <Sparkles size={17} className={cn('mt-0.5 shrink-0', tone === 'green' ? 'text-rec-green' : tone === 'yellow' ? 'text-rec-yellow' : 'text-accent')} />
      <div className="min-w-0">
        <div className="text-[calc(15px*var(--dt))] font-semibold leading-snug">{title}</div>
        {text && <div className="mt-0.5 text-[calc(12.5px*var(--dt))] leading-relaxed text-muted">{text}</div>}
      </div>
    </div>
  );
}
