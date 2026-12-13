import { rangeLabel } from '../engine/volumeWindow';
import { endOfWeek, startOfWeek } from '../lib/utils';
import { useMemo, useState, type ReactNode } from 'react';
import { Activity, BarChart3, ChevronDown, ChevronRight, HeartPulse, Sprout, Trophy } from 'lucide-react';
import { useStore } from '../lib/store';
import { useMuscleStates, usePlan, useRouter } from '../lib/hooks';
import type { AppData, MuscleId } from '../lib/types';
import type { Plan } from '../engine/planner';
import { personalTarget } from '../engine/planner';
import { avgDurationMin, doneSessions, personalRecords, streakInfo } from '../engine/stats';
import { weeklyQuests } from '../engine/quests';
import { muscleGrowth } from '../engine/growth';
import { recoveryWhen } from '../engine/fatigue';
import { MUSCLE, MUSCLES } from '../lib/muscles';
import { cn, dateKey, e1rm, fmtMin, fmtNum, fmtShortDay, relDayLabel, scrollToTopOf } from '../lib/utils';
import { ScrubChart } from './ScrubChart';
import { WeeklyNeed } from './Home';
import { StreakCard } from './StreakCard';
import { QuestCard } from './QuestCard';
import { UpcomingPlans } from './Plans';
import { WeightCard } from './Extras';
import { QuickStart } from './Home';
import { WeekReviewCard } from '../pages/WeekReview';
import { WrappedCard } from './Wrapped';

type WeekTab = 'ziel' | 'serie' | 'aufgaben' | 'termine';
const TAB_KEY = 'stimulus-home-weektab';
const readLS = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writeLS = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

/** „Diese Woche“: Wochenziel, Serie, Aufgaben und Termine in einer Karte mit Reitern */
export function WeekCard({ plan }: { plan: Plan }) {
  const s = useStore();
  const data = s as unknown as AppData;
  const today = dateKey();
  const [tab, setTabRaw] = useState<WeekTab>(() => (readLS(TAB_KEY) as WeekTab) || 'ziel');
  const setTab = (t: WeekTab) => {
    setTabRaw(t);
    writeLS(TAB_KEY, t);
  };
  const streak = useMemo(() => streakInfo(s.sessions, s.settings.sessionsPerWeek, today), [s.sessions, s.settings.sessionsPerWeek, today]);
  const quests = useMemo(
    () => weeklyQuests(data, (m) => personalTarget(data, m, plan.spw), today),
    [s.sessions, s.exercises, s.settings, s.profile, plan.spw, today], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const qDone = quests.filter((q) => q.done).length;
  const upcoming = (s.trips ?? []).filter((t) => t.to >= today).length + (s.activities ?? []).filter((a) => a.planned && a.date > today).length;
  const hasDone = s.sessions.some((x) => x.status === 'done');
  const tabs: { id: WeekTab; label: string; badge?: string }[] = [
    { id: 'ziel', label: 'Ziel' },
    ...(hasDone ? [{ id: 'serie' as const, label: 'Serie', badge: streak.weeks ? String(streak.weeks) : undefined }, { id: 'aufgaben' as const, label: 'Aufgaben', badge: `${qDone}/${quests.length}` }] : []),
    { id: 'termine', label: 'Termine', badge: upcoming ? String(upcoming) : undefined },
  ];
  const cur = tabs.some((t) => t.id === tab) ? tab : 'ziel';
  return (
    <section className="card flex flex-col gap-3 p-4" data-testid="week-card">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[calc(17px*var(--dt))] font-semibold tracking-tight">
          Diese Woche <span className="tnum text-[calc(12px*var(--dt))] font-normal text-muted">Mo–So · {rangeLabel(startOfWeek(today), endOfWeek(today))}</span>
        </h2>
        <span className="tnum text-[calc(12px*var(--dt))] text-muted">
          {streak.thisWeek}/{streak.goal} Einheiten{hasDone && streak.weeks ? ` · 🔥 ${streak.weeks} Wo.` : ''}
        </span>
      </div>
      <div className="flex gap-1 rounded-full bg-raised p-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={cur === t.id}
            onClick={() => setTab(t.id)}
            className={cn('flex h-8 flex-1 items-center justify-center gap-1 rounded-full text-[calc(12.5px*var(--dt))] font-medium transition', cur === t.id ? 'bg-fg text-bg' : 'text-muted')}
          >
            {t.label}
            {t.badge && <span className={cn('tnum text-[calc(11px*var(--dt))]', cur === t.id ? 'text-bg/80' : 'text-muted')}>{t.badge}</span>}
          </button>
        ))}
      </div>
      {cur === 'ziel' && <WeeklyNeed plan={plan} compact />}
      {cur === 'serie' && <StreakCard bare />}
      {cur === 'aufgaben' && <QuestCard bare />}
      {cur === 'termine' && <UpcomingPlans bare />}
    </section>
  );
}

function LinkRow({ icon, title, text, onClick, testid, open }: { icon: ReactNode; title: string; text: ReactNode; onClick: () => void; testid?: string; open?: boolean }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl bg-raised px-3.5 py-3 text-left active:scale-[0.99]" data-testid={testid}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-bg text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[calc(13.5px*var(--dt))] font-semibold">{title}</span>
        <span className="block truncate text-[calc(12px*var(--dt))] text-muted">{text}</span>
      </span>
      {open == null ? <ChevronRight size={16} className="shrink-0 text-muted" /> : <ChevronDown size={16} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />}
    </button>
  );
}

const MORE_KEY = 'stimulus-home-more';

/**
 * „Mehr“ (eingeklappt): je eine Zeile für Erholung, Aufbau, Kennzahlen, Rekorde und Wochenrückblick – mit Link zur
 * Ansicht, in der die Details stehen (statt sie hier doppelt zu zeigen); dazu Gewicht, Schnellstart und Rückblick.
 */
export function MoreOverview() {
  const s = useStore();
  const data = s as unknown as AppData;
  const { states } = useMuscleStates();
  const plan = usePlan();
  const go = useRouter((r) => r.go);
  const [open, setOpenRaw] = useState(() => readLS(MORE_KEY) === '1');
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    writeLS(MORE_KEY, v ? '1' : '0');
  };
  const now = Date.now();
  const done = useMemo(() => doneSessions(data), [s.sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  const growth = useMemo(() => muscleGrowth(data), [s.sessions, s.body, s.exercises, s.profile, s.settings, s.volumeAdjust]); // eslint-disable-line react-hooks/exhaustive-deps
  const prs = useMemo(() => [...personalRecords(s.sessions).values()].map((v) => v.e1rm).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5), [s.sessions]);
  const latestPr = prs[0];
  const [prOpen, setPrOpen] = useState(false);
  const tired = MUSCLES.filter((m) => !m.indirectOnly && states[m.id].readyAt - now > 0.5 * 3600_000).sort((a, b) => states[b.id].readyAt - states[a.id].readyAt);
  const recText = tired.length
    ? `${tired
        .slice(0, 3)
        .map((m) => MUSCLE[m.id as MuscleId].short)
        .join(', ')}${tired.length > 3 ? ` +${tired.length - 3}` : ''} – ${recoveryWhen(states[tired[0].id].readyAt, now)} erholt`
    : 'Alle Muskeln erholt';
  const g = growth.muscles.filter((x) => x.status !== 'none');
  const cnt = (st: string[]) => g.filter((x) => st.includes(x.status)).length;
  const growthText = g.length ? `${cnt(['build', 'likely'])} Aufbau · ${cnt(['maintain', 'stall'])} Erhalt · ${cnt(['low'])} zu wenig${cnt(['decline']) ? ` · ${cnt(['decline'])} Leistung sinkt` : ''}` : 'Noch zu wenig Daten';
  const avg = avgDurationMin(done);
  const statsText = done.length ? `${done.length} Trainings · Ø ${avg ? fmtMin(avg) : '–'} · ${s.sessions.filter((x) => x.status === 'done' && x.date >= dateKey(now - 30 * 864e5)).length} in 30 Tagen` : 'Noch keine Trainings';
  const prName = latestPr ? s.exercises.find((e) => e.id === latestPr.exerciseId)?.name ?? latestPr.exerciseId : null;
  void plan;
  if (!done.length) return null;
  return (
    <section className="flex flex-col gap-2" data-testid="more-overview">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center justify-between rounded-2xl px-1 py-1 text-left">
        <span>
          <span className="block text-[calc(17px*var(--dt))] font-semibold tracking-tight">Mehr</span>
          {!open && <span className="block text-[calc(12px*var(--dt))] text-muted">Erholung, Aufbau, Kennzahlen, Rekorde, Gewicht, Schnellstart</span>}
        </span>
        <ChevronDown size={18} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2">
          <LinkRow
            testid="more-recovery"
            icon={<HeartPulse size={17} />}
            title="Erholung"
            text={recText}
            onClick={() => {
              go('muskeln');
              setTimeout(() => scrollToTopOf('regeneration'), 300);
            }}
          />
          <LinkRow
            testid="more-growth"
            icon={<Sprout size={17} />}
            title="Aufbau oder Erhalt?"
            text={growthText}
            onClick={() => {
              go('muskeln');
              setTimeout(() => scrollToTopOf('growth'), 300);
            }}
          />
          <LinkRow testid="more-stats" icon={<BarChart3 size={17} />} title="Kennzahlen" text={statsText} onClick={() => go('statistik')} />
          <LinkRow
            testid="more-prs"
            icon={<Trophy size={17} className="text-gold" />}
            title="Persönliche Rekorde"
            text={latestPr && prName ? `Zuletzt: ${prName} ${fmtNum(latestPr.weight)} kg × ${latestPr.reps} · ${fmtShortDay(latestPr.date)}` : 'Noch keine Rekorde'}
            onClick={() => setPrOpen(!prOpen)}
            open={prOpen}
          />
          {prOpen && prs.length > 0 && (
            <ul className="-mt-1 flex flex-col divide-y divide-line/[0.06] rounded-2xl bg-raised px-3.5 py-1">
              {prs.map((p) => (
                <PrRow key={p.exerciseId} exerciseId={p.exerciseId} name={s.exercises.find((e) => e.id === p.exerciseId)?.name ?? p.exerciseId} weight={p.weight} reps={p.reps} value={p.value} />
              ))}
            </ul>
          )}
          <WeekReviewCard onOpen={() => go('rueckblick')} />
          <WeightCard />
          <QuickStart />
          <WrappedCard placement="bottom" />
          <p className="flex items-center gap-1.5 px-1 text-[calc(11px*var(--dt))] text-muted">
            <Activity size={12} /> Details zu Erholung und Volumen stehen in der Muskelanalyse, Kennzahlen und Rekorde unter Statistiken bzw. Fortschritt.
          </p>
        </div>
      )}
    </section>
  );
}

/** Rekord-Zeile: antippen klappt den Verlauf der Übung auf (bester Satz je Einheit, Finger über die Kurve) */
function PrRow({ exerciseId, name, weight, reps, value }: { exerciseId: string; name: string; weight: number; reps: number; value: number }) {
  const sessions = useStore((x) => x.sessions);
  const [open, setOpen] = useState(false);
  const points = useMemo(() => {
    if (!open) return [];
    const pts: { label: string; value: number; detail: string; pr?: boolean }[] = [];
    for (const ses of [...sessions].filter((x) => x.status === 'done').sort((a, b) => a.startedAt - b.startedAt)) {
      let best: { w: number; r: number; e: number } | null = null;
      for (const se of ses.exercises)
        if (se.exerciseId === exerciseId)
          for (const x of se.sets) {
            const r = x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0;
            if (!x.done || !x.weight || !r) continue;
            const e = e1rm(x.weight, r);
            if (!best || e > best.e) best = { w: x.weight, r, e };
          }
      if (best) pts.push({ label: relDayLabel(ses.date).split(',')[0] === 'Heute' ? 'Heute' : `${Number(ses.date.slice(8))}.${Number(ses.date.slice(5, 7))}.`, value: +best.e.toFixed(1), detail: `${fmtNum(best.w)} kg × ${best.r}` });
    }
    let max = 0;
    for (const pt of pts) {
      pt.pr = max > 0 && pt.value > max * 1.005;
      max = Math.max(max, pt.value);
    }
    return pts.slice(-12);
  }, [open, sessions, exerciseId]);
  return (
    <li className="py-1" data-testid="pr-row">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 py-1 text-left text-[calc(13px*var(--dt))]" aria-expanded={open}>
        <span className="min-w-0 truncate">{name}</span>
        <span className="tnum flex shrink-0 items-center gap-1.5 text-muted">
          <span className="gold-text font-semibold">{fmtNum(weight)} kg × {reps}</span> · {fmtNum(value, 0)} kg Kraft
          <ChevronDown size={14} className={cn('transition', open && 'rotate-180')} />
        </span>
      </button>
      {open &&
        (points.length >= 2 ? (
          <ScrubChart className="mb-2 mt-1" height={80} tone="green" unit=" kg" valueLabel="Kraft" points={points} />
        ) : (
          <p className="mb-2 text-[calc(12px*var(--dt))] text-muted">Noch zu wenig Einheiten für einen Verlauf.</p>
        ))}
    </li>
  );
}

