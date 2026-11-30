import { useEffect, useMemo, useState } from 'react';
import { Check, Dumbbell, Target, TrendingUp, Trophy } from 'lucide-react';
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
export function QuestCard() {
  const s = useStore();
  const plan = usePlan();
  const today = dateKey();
  const week = startOfWeek(today);
  const quests = useMemo(
    () => weeklyQuests(s as unknown as AppData, (m) => personalTarget(s as unknown as AppData, m, plan.spw), today),
    [s.sessions, s.exercises, s.settings, s.profile, s.volumeAdjust, plan.spw, today], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [fresh, setFresh] = useState<string[]>([]);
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
  const done = quests.filter((q) => q.done).length;
  const all = done === quests.length;
  const daysLeft = Math.max(0, Math.round((Date.parse(addDays(week, 6)) - Date.parse(today)) / 864e5)) + 1;
  return (
    <section className={cn('card flex flex-col gap-3 p-4', all && 'ring-1 ring-rec-green/40 shadow-[0_0_24px_rgb(var(--rec-green)/0.25)]')} data-testid="quests">
      <div className="flex items-baseline justify-between">
        <div>
          <div className="label">Wochen-Aufgaben</div>
          <div className="text-[17px] font-semibold">{all ? 'Woche gemeistert 🎉' : `${done} von ${quests.length} erledigt`}</div>
        </div>
        <span className="text-[12px] text-muted">{daysLeft === 1 ? 'letzter Tag' : `noch ${daysLeft} Tage`}</span>
      </div>
      <ul className="flex flex-col gap-2">
        {quests.map((q) => (
          <QuestRow key={q.id} q={q} fresh={fresh.includes(q.id)} />
        ))}
      </ul>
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
        <div className={cn('text-[13.5px] font-medium', q.done && 'text-rec-green')}>{q.title}</div>
        <div className="truncate text-[11.5px] text-muted">{q.hint}</div>
        {!q.done && (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(q.progress / q.target) * 100}%` }} />
          </div>
        )}
      </div>
      <span className="tnum shrink-0 text-[12px] text-muted">
        {q.progress}/{q.target}
      </span>
    </li>
  );
}
