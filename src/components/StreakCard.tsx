import { useMemo, useState } from 'react';
import { ChevronDown, Flame, ShieldCheck } from 'lucide-react';
import { useStore } from '../lib/store';
import { STREAK_JOKER, streakInfo, type StreakInfo } from '../engine/stats';
import { addDays, cn, dateKey, startOfWeek, weekdayOf } from '../lib/utils';

const wk = (n: number) => `${n} ${n === 1 ? 'Woche' : 'Wochen'}`;
const units = (n: number) => `${n} ${n === 1 ? 'Einheit' : 'Einheiten'}`;

/** Text unter der Serie: was diese Woche noch fehlt bzw. dass sie schon zählt */
export function streakStatus(i: StreakInfo, today = dateKey()): { text: string; tone: 'green' | 'muted' } {
  if (i.thisWeek >= i.goal) return { text: i.thisWeek > i.goal ? 'Wochenziel erreicht – alles darüber ist Bonus' : 'Wochenziel erreicht – diese Woche zählt', tone: 'green' };
  const need = i.goal - i.thisWeek;
  const wd = weekdayOf(today);
  const daysLeft = wd === 0 ? 1 : 8 - wd;
  const left = daysLeft === 1 ? 'heute ist der letzte Tag' : `noch ${daysLeft} Tage`;
  if (i.weeks === 0 && i.thisWeek === 0) return { text: `Starte deine Serie: ${units(i.goal)} diese Woche (${left})`, tone: 'muted' };
  return { text: `Noch ${units(need)} für Woche ${i.weeks + 1} · ${left}`, tone: 'muted' };
}

/** Wochen-Serie auf der Übersicht: Serie, Fortschritt dieser Woche, Joker */
export function StreakCard({ bare }: { bare?: boolean } = {}) {
  const sessions = useStore((s) => s.sessions);
  const goal = useStore((s) => s.settings.sessionsPerWeek);
  const [open, setOpen] = useState(false);
  const today = dateKey();
  const i = useMemo(() => streakInfo(sessions, goal, today), [sessions, goal, today]);
  if (!sessions.some((s) => s.status === 'done')) return null;
  const st = streakStatus(i, today);
  const savedLastWeek = i.lastSaved === addDays(startOfWeek(today), -7);
  const pips = Math.max(i.goal, i.thisWeek);
  return (
    <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cn('flex flex-col gap-3 text-left transition active:scale-[0.99]', !bare && 'card p-4')}>
      <div className="flex items-center gap-3.5">
        <div
          className={cn(
            'grid h-12 w-12 shrink-0 place-items-center rounded-full',
            i.weeks > 0 ? 'bg-rec-orange/15 text-rec-orange shadow-[0_0_18px_rgb(var(--rec-orange)/0.35)]' : 'bg-fg/[0.06] text-muted',
          )}
        >
          <Flame size={24} className={cn(i.weeks > 0 && 'animate-pulse-soft')} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="label">Wochen-Serie</div>
          <div className="tnum text-[calc(20px*var(--dt))] font-semibold leading-tight">{wk(i.weeks)}</div>
          <div className={cn('text-[calc(12.5px*var(--dt))] leading-snug', st.tone === 'green' ? 'text-rec-green' : 'text-muted')}>{st.text}</div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex gap-0.5" aria-label={`${i.jokers} Joker`}>
            {Array.from({ length: STREAK_JOKER.max }, (_, k) => (
              <ShieldCheck key={k} size={18} className={k < i.jokers ? 'text-accent' : 'text-fg/15'} />
            ))}
          </div>
          <span className="text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-muted">{i.jokers === 1 ? '1 Joker' : `${i.jokers} Joker`}</span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1.5">
          {Array.from({ length: pips }, (_, k) => (
            <span key={k} className={cn('h-2 flex-1 rounded-full', k < i.thisWeek ? 'bg-rec-green shadow-[0_0_8px_rgb(var(--rec-green)/0.5)]' : 'bg-fg/10')} />
          ))}
        </div>
        <span className="tnum text-[calc(12px*var(--dt))] text-muted">
          {i.thisWeek}/{i.goal} diese Woche (Mo–So)
        </span>
        <ChevronDown size={15} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />
      </div>
      {savedLastWeek && <div className="rounded-xl bg-accent/10 px-3 py-2 text-[calc(12.5px*var(--dt))] text-accent">🛡 Ein Joker hat letzte Woche deine Serie gerettet.</div>}
      {open && (
        <div className="flex flex-col gap-1.5 border-t border-line/[0.06] pt-3 text-[calc(12.5px*var(--dt))] leading-relaxed text-muted">
          <p>
            Schaffst du dein Wochenziel ({i.goal}× pro Woche), wächst die Serie um eine Woche. Trainierst du weniger, hält sie – jedes Training zählt. Fällt eine
            Woche ganz aus, rettet ein <b className="text-fg">Joker</b> die Serie, statt sie auf null fallen zu lassen.
          </p>
          <p>
            Du startest mit {STREAK_JOKER.start} Joker und bekommst alle {STREAK_JOKER.every} erfüllten Wochen einen neuen (max. {STREAK_JOKER.max}).
            {i.toNextJoker > 0 ? ` Nächster Joker in ${wk(i.toNextJoker)}.` : ' Du hast gerade das Maximum.'}
          </p>
          <p>Längste Serie: {wk(Math.max(i.best, i.weeks))}.</p>
        </div>
      )}
    </button>
  );
}
