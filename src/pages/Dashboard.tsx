import { recoveryInfo } from '../engine/fatigue';
import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';
import { ArrowRight, BarChart3, ChevronDown, Flame, Play, Trophy, TrendingUp, AlertTriangle } from 'lucide-react';
import { useStore } from '../lib/store';
import { useMuscleStates, useNow, usePlan, useRouter } from '../lib/hooks';
import { Badge, Bar, Card, Ring, SectionTitle, Stat } from '../components/ui';
import { DayHero, DayPicker, HomeHeader, QuickStart, SwipeDays, WeeklyNeed } from '../components/Home';
import { MUSCLE, MUSCLES, RECOVERY_COLORS, minDose14, weeklyTarget } from '../lib/muscles';
import { readinessLabel, readinessScore } from '../engine/readiness';
import { avgDurationMin, doneSessions, personalRecords, weekStreak } from '../engine/stats';
import { cn, dateKey, e1rm, scrollToTopOf, fmtDuration, fmtNum, parseKey, relDayLabel, WEEKDAYS_LONG, MONTHS, DAY, fmtMin } from '../lib/utils';
import type { AppData } from '../lib/types';
import { planToday, personalTarget } from '../engine/planner';
import { WeightCard } from '../components/Extras';
import { BackupReminder } from '../components/Backup';
import { RecentWorkouts } from '../components/RecentWorkouts';
import { RecoveryBars } from '../components/RecoveryBars';
import { GrowthSummary } from '../components/GrowthCard';
import { WeekReviewCard } from './WeekReview';
import { StreakCard } from '../components/StreakCard';
import { ScrubChart } from '../components/ScrubChart';
import { QuestCard } from '../components/QuestCard';
import { WrappedCard } from '../components/Wrapped';
import { ConfirmPlanned, UpcomingPlans } from '../components/Plans';

export default function Dashboard() {
  const s = useStore();
  const data = s as unknown as AppData;
  const plan = usePlan();
  const { states } = useMuscleStates();
  const go = useRouter((r) => r.go);
  const todayKey = dateKey(useNow());
  const [day, setDay] = useState(todayKey);
  useEffect(() => setDay(todayKey), [todayKey]);
  const today = dateKey();
  const d = new Date();
  const active = s.sessions.find((x) => x.status === 'active');
  const done = useMemo(() => doneSessions(data), [s.sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  const readiness = readinessScore(s.checkIns[today]);
  const rl = readinessLabel(readiness);
  const first = plan.sessions[0];
  const todayPlan = first?.date === today ? first : null;
  const next = todayPlan ? plan.sessions[1] : first;
  const spw = plan.spw; // gemeinsames Wochenziel (siehe useGoals)

  const startToday = () => {
    const p = todayPlan ?? planToday(data);
    s.startSession(p);
    go('training');
  };

  const prs = useMemo(() => {
    const m = personalRecords(s.sessions);
    return [...m.values()].map((v) => v.e1rm).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  }, [s.sessions]);


  const last30 = done.filter((x) => parseKey(x.date).getTime() > Date.now() - 30 * DAY).length;
  const avgDur = avgDurationMin(done);
  const streak = weekStreak(s.sessions, dateKey(), s.settings.sessionsPerWeek);
  const vol7 = MUSCLES.filter((m) => !m.indirectOnly).reduce((a, m) => a + states[m.id].direct7, 0);
  const under = MUSCLES.filter((m) => !m.indirectOnly && states[m.id].vol14 < minDose14(m.id, s.profile, spw, s.settings));

  return (
    <div className="flex flex-col gap-6">
      <HomeHeader />
      <div className="flex flex-col gap-3">
        <DayPicker plan={plan} selected={day} onSelect={setDay} />
      </div>
      <SwipeDays plan={plan} day={day} onDay={setDay} />
      <WrappedCard placement="top" />
      <ConfirmPlanned />
      <UpcomingPlans hideEmpty />
      <StreakCard />
      <QuestCard />
      <RecentWorkouts />
      <BackupReminder />
      <WeightCard />
      <WeeklyNeed plan={plan} />
      <GrowthSummary
        onOpen={() => {
          // direkt zum Abschnitt „Muskelaufbau“ (Aufbau/Erhalt je Muskel), nicht oben zur Figur
          go('muskeln');
          setTimeout(() => scrollToTopOf('growth'), 300);
        }}
      />
      <WeekReviewCard onOpen={() => go('rueckblick')} />
      <WrappedCard placement="bottom" />
      <QuickStart />

      {/* Kennzahlen */}
      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        <Stat label="Trainings" value={done.length} sub={`${last30} in 30 Tagen`} />
        <Stat label="Ø Dauer" value={avgDur ? fmtMin(avgDur) : '–'} sub="pro Einheit" />
        <Stat
          label="Serie"
          value={
            <span className="flex items-center gap-1.5">
              {streak}
              <Flame size={18} className={streak ? 'text-rec-orange' : 'text-muted'} />
            </span>
          }
          sub={streak === 1 ? 'Woche in Folge' : 'Wochen in Folge'}
        />
        <Stat label="Direkte Sätze" value={fmtNum(vol7, 0)} sub="letzte 7 Tage" />
        </div>
        <button onClick={() => go('statistik')} className="flex items-center justify-between rounded-xl bg-raised px-3.5 py-3 text-[14px] font-medium">
          <span className="flex items-center gap-2">
            <BarChart3 size={16} className="text-accent" /> Alle Statistiken
          </span>
          <ArrowRight size={16} className="text-muted" />
        </button>
      </Card>

      <div className="grid gap-6 md:grid-cols-2 md:gap-4">
        {/* Regeneration */}
        <Card>
          <SectionTitle action={<button className="text-[13px] text-muted hover:text-fg" onClick={() => go('muskeln')}>Muskelkarte</button>}>
            Muskelregeneration
          </SectionTitle>
          <RecoveryBars states={states} />
        </Card>

        {/* Volumen */}
        <Card>
          <SectionTitle>Trainingsvolumen 7 / 14 Tage</SectionTitle>
          <ul className="flex flex-col gap-2.5">
            {MUSCLES.filter((m) => !m.indirectOnly).map((m) => {
              const st = states[m.id];
              const t = personalTarget(data, m.id, spw);
              const adj = s.volumeAdjust?.[m.id]?.factor ?? 1;
              return (
                <li key={m.id} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3">
                  <span className="flex min-w-0 items-center gap-1 truncate text-[13px]">
                    {m.label}
                    {adj !== 1 && <span className={cn('text-[10.5px] font-semibold', adj > 1 ? 'text-rec-green' : 'text-rec-yellow')}>{adj > 1 ? '↑' : '↓'}</span>}
                  </span>
                  <div className="flex flex-col gap-1">
                    <Bar value={st.vol7 / t} />
                    <Bar value={st.vol14 / (2 * t)} color="rgb(var(--accent) / 0.4)" />
                  </div>
                  <span className="tnum text-right text-[12px] text-muted">
                    {fmtNum(st.vol7)}/{fmtNum(t)} · {fmtNum(st.vol14)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[11px] text-muted">Fraktionale Sätze: direkte Sätze = 1, indirekte = 0,5. Ziel abhängig von Priorität und {fmtNum(spw)}× Training/Woche. Fehlendes Volumen gleicht der Planer automatisch aus. ↑/↓ = persönlich angepasstes Ziel (siehe Muskelanalyse).</p>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2 md:gap-4">
        <Card>
          <SectionTitle>
            <span className="flex items-center gap-2">
              <Trophy size={16} className="text-gold" /> Persönliche Rekorde
            </span>
          </SectionTitle>
          {prs.length ? (
            <ul className="flex flex-col divide-y divide-line/[0.06]">
              {prs.map((p) => (
                <PrRow key={p.exerciseId} exerciseId={p.exerciseId} name={s.exercises.find((e) => e.id === p.exerciseId)?.name ?? p.exerciseId} weight={p.weight} reps={p.reps} value={p.value} />
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">Noch keine Rekorde.</p>
          )}
        </Card>
      </div>

    </div>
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
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 py-1 text-left text-[13px]" aria-expanded={open}>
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
          <p className="mb-2 text-[12px] text-muted">Noch zu wenig Einheiten für einen Verlauf.</p>
        ))}
    </li>
  );
}

export function Spark({ data, color = 'rgb(var(--accent))' }: { data: { v: number }[]; color?: string }) {
  const id = useMemo(() => 'g' + Math.random().toString(36).slice(2, 8), []);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 2, left: 4 }}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.25} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.8} fill={`url(#${id})`} isAnimationActive={false} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export { TrendingUp };


