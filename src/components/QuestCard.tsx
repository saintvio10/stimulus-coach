import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Dumbbell, Target, TrendingUp, Trophy } from 'lucide-react';
import { useStore } from '../lib/store';
import { usePlan } from '../lib/hooks';
import { personalTarget } from '../engine/planner';
import { weeklyQuests, type Quest, type QuestId } from '../engine/quests';
import { addDays, cn, dateKey, startOfWeek } from '../lib/utils';
import { haptic } from '../lib/gestures';
import type { AppData } from '../lib/types';

const ICON: Record<QuestId, typeof Check> = { sessions: Dumbbell, pr: Trophy, stronger: TrendingUp, muscles: Target };

/** pro Gerät gemerkt, welche erledigten Aufgaben schon gefeiert wurden (nur Komfort – fehlt es, wird einmal mehr gefeiert) */
const seenKey = (week: string) => `stimulus-quests-seen:${week}`;
function readSeen(week: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(seenKey(week)) ?? '[]');
  } catch {
    return [];
  }
}
function writeSeen(week: string, ids: string[]) {
  try {
    localStorage.setItem(seenKey(week), JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

/** Wochen-Aufgaben auf der Übersicht – neu erledigte Aufgaben leuchten einmal grün auf */
export function QuestCard({ bare }: { bare?: boolean } = {}) {
  const s = useStore();
  const plan = usePlan();
  const today = dateKey();
  const week = startOfWeek(today);
  const quests = useMemo(
    () => weeklyQuests(s as unknown as AppData, (m) => personalTarget(s as unknown as AppData, m, plan.spw), today),
    [s.sessions, s.exercises, s.settings, s.profile, s.volumeAdjust, plan.spw, today], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [fresh, setFresh] = useState<string[]>([]);
  // standardmäßig eingeklappt (nur eine Zeile); aufgeklappt bleibt gemerkt
  const [open, setOpenRaw] = useState(() => {
    try {
      return localStorage.getItem('stimulus-quests-open') === '1';
    } catch {
      return false;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    try {
      localStorage.setItem('stimulus-quests-open', v ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    const seen = readSeen(week);
    const now = quests.filter((q) => q.done && !seen.includes(q.id)).map((q) => q.id);
    if (!now.length) return;
    setFresh(now);
    haptic([20, 40, 20]);
    writeSeen(week, [...seen, ...now]);
    const t = setTimeout(() => setFresh([]), 2600);
    return () => clearTimeout(t);
  }, [quests, week]);
  if (!s.sessions.some((x) => x.status === 'done')) return null;
  if (bare)
    return (
      <ul className="flex flex-col gap-2" data-testid="quests">
        {quests.map((q) => (
          <QuestRow key={q.id} q={q} fresh={fresh.includes(q.id)} />
        ))}
      </ul>
    );
  const done = quests.filter((q) => q.done).length;
  const all = done === quests.length;
  const daysLeft = Math.max(0, Math.round((Date.parse(addDays(week, 6)) - Date.parse(today)) / 864e5)) + 1;
  return (
    <section
      className={cn('card flex flex-col p-0', all && 'ring-1 ring-rec-green/40 shadow-[0_0_24px_rgb(var(--rec-green)/0.25)]', fresh.length > 0 && !open && 'beat-celebrate')}
      data-testid="quests"
    >
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full', all ? 'bg-rec-green text-black' : 'bg-fg/[0.06] text-muted')}>
          {all ? <Check size={16} strokeWidth={3} /> : <Target size={15} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[calc(14px*var(--dt))] font-medium">Wochen-Aufgaben <span className="font-normal text-muted">· Mo–So</span></span>
          <span className={cn('block text-[calc(12px*var(--dt))]', fresh.length ? 'text-rec-green' : 'text-muted')}>
            {fresh.length ? `Neu geschafft: ${quests.filter((q) => fresh.includes(q.id)).map((q) => q.title).join(', ')}` : all ? 'Woche gemeistert 🎉' : `${done} von ${quests.length} erledigt · ${daysLeft === 1 ? 'letzter Tag' : `noch ${daysLeft} Tage`}`}
          </span>
        </span>
        <span className="flex shrink-0 gap-1" aria-hidden>
          {quests.map((q) => (
            <span key={q.id} className={cn('h-2 w-2 rounded-full', q.done ? 'bg-rec-green shadow-[0_0_6px_rgb(var(--rec-green)/0.7)]' : 'bg-fg/15')} />
          ))}
        </span>
        <ChevronDown size={16} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="flex flex-col gap-2 px-4 pb-4">
          {quests.map((q) => (
            <QuestRow key={q.id} q={q} fresh={fresh.includes(q.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function QuestRow({ q, fresh }: { q: Quest; fresh: boolean }) {
  const Icon = ICON[q.id];
  return (
    <li className={cn('flex items-center gap-3 rounded-2xl px-2.5 py-2 transition', q.done ? 'bg-rec-green/[0.08]' : 'bg-raised/60', fresh && 'beat-celebrate')} data-quest={q.id} data-done={q.done ? 'yes' : 'no'}>
      <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full', q.done ? 'bg-rec-green text-black' : 'bg-fg/[0.06] text-muted')}>
        {q.done ? <Check size={16} strokeWidth={3} /> : <Icon size={15} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn('text-[calc(13.5px*var(--dt))] font-medium', q.done && 'text-rec-green')}>{q.title}</div>
        <div className="truncate text-[calc(11.5px*var(--dt))] text-muted">{q.hint}</div>
        {!q.done && (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(q.progress / q.target) * 100}%` }} />
          </div>
        )}
      </div>
      <span className="tnum shrink-0 text-[calc(12px*var(--dt))] text-muted">
        {q.progress}/{q.target}
      </span>
    </li>
  );
}
