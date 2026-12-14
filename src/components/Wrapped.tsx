import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, RotateCcw, Share2, Sparkles, X } from 'lucide-react';
import { useStore } from '../lib/store';
import type { AppData, MuscleId } from '../lib/types';
import { isWrappedSeason, SLOT_LABEL, tonnageCompare, wrappedPeriods, wrappedStats, type DaySlot, type WrappedPeriod, type WrappedStats } from '../engine/wrapped';
import { cn, dateKey, fmtNum, WEEKDAYS_LONG } from '../lib/utils';
import { haptic, usePullToClose } from '../lib/gestures';
import { useToast } from '../lib/hooks';
import { ExerciseIcon } from './ExerciseAnimation';
import { BodyMap } from './BodyMap';

// Die Rückblick-Geschichte (groß, mit Animationen) erst laden, wenn sie geöffnet wird
const WrappedStory = lazy(() => import('./WrappedStory').then((m) => ({ default: m.WrappedStory })));

const seenKey = 'stimulus-wrapped-seen';
const readSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(seenKey) ?? '[]');
  } catch {
    return [];
  }
};

export function WrappedCard({ placement }: { placement: 'top' | 'bottom' }) {
  const s = useStore();
  const today = dateKey();
  const periods = useMemo(() => wrappedPeriods(s as unknown as AppData, today), [s.sessions, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<WrappedPeriod | null>(null);
  const [seen, setSeen] = useState(readSeen);
  const season = isWrappedSeason(today);
  const main = periods[0];
  const story = open && (
    <Suspense fallback={null}>
      <WrappedStory period={open} onClose={() => setOpen(null)} />
    </Suspense>
  );
  // im Dezember/Januar oben (Jahresrückblick-Zeit), sonst weiter unten – nach dem ersten Anschauen unter Analyse → Statistik
  if (!main || (placement === 'top') !== season || seen.includes(main.key)) return story || null;
  const start = (p: WrappedPeriod) => {
    haptic(12);
    setOpen(p);
    if (!seen.includes(p.key)) {
      const nx = [...seen, p.key];
      setSeen(nx);
      try {
        localStorage.setItem(seenKey, JSON.stringify(nx));
      } catch {
        /* ignore */
      }
    }
  };
  return (
    <>
      <section className="overflow-hidden rounded-[26px] bg-gradient-to-br from-[#7e22ce] via-[#db2777] to-[#f97316] p-[1.5px] shadow-[0_10px_40px_rgba(219,39,119,0.25)]" data-testid="wrapped-card">
        <div className="relative overflow-hidden rounded-[25px] bg-surface p-4">
          <span className="wr-blob pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#db2777] opacity-30 blur-3xl" aria-hidden />
          <button onClick={() => start(main)} className="relative flex w-full items-center gap-3 text-left">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#7e22ce] to-[#db2777] text-white">
              <Sparkles size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[calc(16px*var(--dt))] font-bold text-fg">
                {main.kind === 'year' ? `Dein Trainingsjahr ${main.key}` : `Dein ${main.label}`}
                {!seen.includes(main.key) && <span className="rounded-full bg-[#db2777] px-2 py-0.5 text-white text-[calc(11px*var(--dt))] font-bold uppercase tracking-wider">Neu</span>}
              </span>
              <span className="block text-[calc(12.5px*var(--dt))] leading-snug text-muted">Trainings, Lieblingsübung, Kraftzuwachs, Rekorde & dein Trainingstyp</span>
            </span>
            <ChevronRight size={20} className="shrink-0 text-muted" />
          </button>
          {periods.length > 1 && (
            <div className="relative mt-3 flex flex-wrap gap-1.5">
              {periods.map((p) => (
                <button key={p.key} onClick={() => start(p)} className="rounded-full bg-fg/[0.06] px-3 py-1.5 text-[calc(12.5px*var(--dt))] font-medium text-fg/85 active:scale-[0.97]">
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
      {story}
    </>
  );
}

const markSeen = (key: string) => {
  try {
    const s = readSeen();
    if (!s.includes(key)) localStorage.setItem(seenKey, JSON.stringify([...s, key]));
  } catch {
    /* ignore */
  }
};

/** Eintrag im „Mehr“-Menü: Rückblick jederzeit wieder ansehen (Jahr und Monate) */
export function WrappedMenuEntry({ onOpen }: { onOpen?: () => void }) {
  const s = useStore();
  const today = dateKey();
  const periods = useMemo(() => wrappedPeriods(s as unknown as AppData, today), [s.sessions, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<WrappedPeriod | null>(null);
  if (!periods.length) return null;
  const start = (p: WrappedPeriod) => {
    haptic(12);
    markSeen(p.key);
    onOpen?.();
    setOpen(p);
  };
  return (
    <>
      <div className="col-span-2 flex flex-col gap-2 rounded-2xl bg-raised px-4 py-3.5" data-testid="wrapped-menu">
        <button onClick={() => start(periods[0])} className="flex items-center gap-3 text-left text-[calc(14px*var(--dt))] font-medium">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#7e22ce] to-[#db2777] text-white">
            <Sparkles size={15} />
          </span>
          <span className="flex-1">Rückblick {periods[0].kind === 'year' ? periods[0].key : periods[0].label}</span>
          <ChevronRight size={16} className="text-muted" />
        </button>
        {periods.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pl-10">
            {periods.slice(1).map((p) => (
              <button key={p.key} onClick={() => start(p)} className="rounded-full bg-fg/[0.06] px-3 py-1 text-[calc(12.5px*var(--dt))] font-medium text-fg/80 active:scale-[0.97]">
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {open && (
        <Suspense fallback={null}>
          <WrappedStory period={open} onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </>
  );
}
