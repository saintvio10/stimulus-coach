import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronLeft, ChevronRight, Pill, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import { Button, Card, Input, PageHeader, Ring, SectionTitle, Switch } from '../components/ui';
import { applyCalorieChange, calorieAdvice, startingCalories } from '../engine/stats';
import { AutoKcalNotice } from '../components/MealsView';
import type { AppData } from '../lib/types';
import { addDays, cn, dateKey, fmtDate, fmtNum, relDayLabel } from '../lib/utils';
import { ChartTooltip, axisProps } from '../components/chartBits';
import { AiCostCard } from '../components/FoodAdd';
import { StickyBar } from '../components/StickyBar';
import { DaySummary, MealList, SuggestionsCard } from '../components/MealsView';
import { dayTargets, intakeStats, sumEntries } from '../engine/meals';

export default function NutritionPage() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [day, setDay] = useState(dateKey());
  const n = s.nutrition[day] ?? { entries: [], creatine: false };
  const t = s.settings.targets;
  const eaten = sumEntries(n.entries);
  const targets = dayTargets(t, s.profile.weight);
  const advice = calorieAdvice(s as unknown as AppData);
  const start = startingCalories(s as unknown as AppData);
  // nicht protokollierte Tage: kein Balken (nicht 0); unvollständige Tage blass
  const week = Array.from({ length: 14 }, (_, i) => addDays(dateKey(), -13 + i)).map((d) => {
    const x = s.nutrition[d];
    const k = x?.entries.length ? sumEntries(x.entries).kcal : null;
    return { label: fmtDate(d), complete: k != null && x?.complete ? k : null, partial: k != null && !x?.complete ? k : null };
  });
  const st7 = intakeStats(s.nutrition, addDays(dateKey(), -6), dateKey());
  const avgK = st7.avgKcal;
  const avgP = st7.avgProtein;
  const creatineDays = Array.from({ length: 7 }, (_, i) => s.nutrition[addDays(dateKey(), -i)]?.creatine).filter(Boolean).length;
  const sleep = n.sleep ?? s.checkIns[day]?.sleepHours;
  if (!s.settings.nutritionEnabled)
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Ernährung" />
        <Card className="flex items-center justify-between gap-3">
          <span className="text-[calc(14px*var(--dt))]">Ernährungstagebuch ist deaktiviert.</span>
          <Button variant="primary" onClick={() => s.mutate((d) => void (d.settings.nutritionEnabled = true))}>
            Aktivieren
          </Button>
        </Card>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Ernährung" sub="Tagebuch (optional)" />
      <StickyBar className="py-1" testId="day-bar">
      <div className="flex items-center justify-between">
        <Button size="icon" variant="ghost" onClick={() => setDay(addDays(day, -1))} aria-label="Vorheriger Tag">
          <ChevronLeft size={18} />
        </Button>
        <div className="text-[calc(15px*var(--dt))] font-semibold">{relDayLabel(day)}</div>
        <Button size="icon" variant="ghost" disabled={day >= dateKey()} onClick={() => setDay(addDays(day, 1))} aria-label="Nächster Tag">
          <ChevronRight size={18} />
        </Button>
      </div>
      </StickyBar>

      <DaySummary eaten={eaten} t={targets} />
      <SuggestionsCard day={day} eaten={eaten} targets={targets} />
      <MealList day={day} targets={targets} />

      <Card className="grid grid-cols-2 gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <Ring value={n.creatine ? 1 : 0} color="rgb(var(--rec-green))">
            <Pill size={20} className={n.creatine ? 'text-rec-green' : 'text-muted'} />
          </Ring>
          <div className="text-[calc(13px*var(--dt))] font-medium">Kreatin {t.creatine} g</div>
          <Switch id="creatine" checked={n.creatine} onChange={(v) => s.setCreatine(day, v)} label="Kreatin genommen" />
        </div>
        <div className="flex flex-col items-center gap-2 text-center">
          <Ring value={sleep ? sleep / t.sleepMax : 0} color={sleep && sleep >= t.sleepMin ? 'rgb(var(--rec-green))' : 'rgb(var(--rec-yellow))'}>
            <span className="tnum text-[calc(14px*var(--dt))] font-semibold">{sleep ? fmtNum(sleep) : '–'}</span>
          </Ring>
          <div className="text-[calc(13px*var(--dt))] font-medium">Schlaf (h)</div>
          <Input
            id="sleep-h"
            inputMode="decimal"
            className="h-8 w-20 text-center text-[calc(14px*var(--dt))]"
            placeholder={`${t.sleepMin}–${t.sleepMax}`}
            value={n.sleep ?? ''}
            onChange={(e) => s.setSleep(day, e.target.value === '' ? undefined : Number(e.target.value.replace(',', '.')))}
          />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Card className={cn((advice.status === 'low' || advice.status === 'adherence') && 'border-rec-yellow/25', advice.status === 'high' && 'border-rec-orange/25', advice.status === 'ok' && 'border-rec-green/25')}>
            <SectionTitle
              action={
                <span className={cn('rounded-full px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium', s.settings.kcalAuto === false ? 'bg-raised text-muted' : 'bg-accent/15 text-accent')}>
                  {s.settings.kcalAuto === false ? 'manuell' : 'automatisch'}
                </span>
              }
            >
              Kalorienanpassung
            </SectionTitle>
            <AutoKcalNotice />
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'grid h-10 w-10 shrink-0 place-items-center rounded-full',
                  advice.status === 'low' || advice.status === 'adherence' ? 'bg-rec-yellow/15 text-rec-yellow' : advice.status === 'high' ? 'bg-rec-orange/15 text-rec-orange' : 'bg-rec-green/15 text-rec-green',
                )}
              >
                {advice.status === 'low' ? <TrendingUp size={18} /> : advice.status === 'high' ? <TrendingDown size={18} /> : <Minus size={18} />}
              </div>
              <div>
                <div className="text-[calc(15px*var(--dt))] font-semibold">{advice.title}</div>
                <p className="mt-1 text-[calc(13px*var(--dt))] text-muted">{advice.text}</p>
                {advice.status === 'unknown' && (
                  <p className="tnum mt-2 text-[calc(13px*var(--dt))]">
                    Startempfehlung aus deinem Gewicht: {fmtNum(start.rec, 0)} kcal{' '}
                    {Math.abs(start.rec - (t.kcalMin + t.kcalMax) / 2) >= 50 && (
                      <button
                        className="ml-1 text-accent underline-offset-2 hover:underline"
                        onClick={() => {
                          s.mutate((d) => {
                            const half = (d.settings.targets.kcalMax - d.settings.targets.kcalMin) / 2;
                            d.settings.targets.kcalMin = Math.round(start.rec - half);
                            d.settings.targets.kcalMax = Math.round(start.rec + half);
                            d.settings.kcalChangedOn = dateKey();
                          });
                          toast('Kalorienziel angepasst');
                        }}
                      >
                        übernehmen
                      </button>
                    )}
                  </p>
                )}
                {advice.delta !== 0 && (
                  <p className="tnum mt-2 text-[calc(13px*var(--dt))]">
                    Neues Ziel: {fmtNum(t.kcalMin + advice.delta, 0)}–{fmtNum(t.kcalMax + advice.delta, 0)} kcal{' '}
                    <button
                      className="ml-1 text-accent underline-offset-2 hover:underline"
                      onClick={() => {
                        s.mutate((d) => applyCalorieChange(d as unknown as AppData, advice.delta, advice.title, false));
                        toast('Kalorienziel angepasst');
                      }}
                    >
                      übernehmen
                    </button>
                  </p>
                )}
              </div>
            </div>
          </Card>
          <Card className="grid grid-cols-3 gap-3">
            <div>
              <div className="label">Ø kcal 7 T</div>
              <div className="tnum mt-1 text-[calc(18px*var(--dt))] font-semibold">{avgK != null ? fmtNum(avgK, 0) : '–'}</div>
              <div className="text-[calc(11px*var(--dt))] text-muted" data-testid="avg-basis">
                {st7.complete ? `aus ${st7.complete} vollständig erfassten ${st7.complete === 1 ? 'Tag' : 'Tagen'}` : 'kein Tag vollständig erfasst'}
                {st7.partial ? ` · ${st7.partial} unvollständig nicht gezählt` : ''}
              </div>
            </div>
            <div>
              <div className="label">Ø Protein</div>
              <div className="tnum mt-1 text-[calc(18px*var(--dt))] font-semibold">{avgP != null ? `${fmtNum(avgP, 0)} g` : '–'}</div>
              <div className="text-[calc(11px*var(--dt))] text-muted">{st7.proteinDays ? `aus ${st7.proteinDays} ${st7.proteinDays === 1 ? 'Tag' : 'Tagen'}` : ''}</div>
            </div>
            <div>
              <div className="label">Kreatin</div>
              <div className="tnum mt-1 text-[calc(18px*var(--dt))] font-semibold">{creatineDays}/7</div>
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <SectionTitle>Kalorien der letzten 14 Tage</SectionTitle>
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={week} margin={{ top: 6, right: 8, bottom: 0, left: -10 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--line) / 0.06)" />
              <XAxis dataKey="label" {...axisProps} interval={1} />
              <YAxis {...axisProps} />
              <ReferenceArea y1={t.kcalMin} y2={t.kcalMax} fill="rgb(var(--rec-green))" fillOpacity={0.08} />
              <Tooltip content={<ChartTooltip unit=" kcal" />} cursor={{ fill: 'rgb(var(--line) / 0.04)' }} />
              <Bar dataKey="complete" stackId="k" name="vollständig erfasst" fill="rgb(var(--accent))" radius={[4, 4, 0, 0]} />
              <Bar dataKey="partial" stackId="k" name="unvollständig" fill="rgb(var(--accent) / 0.3)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-[calc(11px*var(--dt))] text-muted">Grüner Bereich = Zielkorridor. Kräftige Balken = Tag vollständig erfasst, blasse = unvollständig (zählt nicht in Durchschnitte), kein Balken = nichts eingetragen.</p>
      </Card>

      <AiCostCard />
    </div>
  );
}

function Target({ label, value, goal, display, sub, ok }: { label: string; value: number; goal: number; display: string; sub: string; ok: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <Ring value={value / goal} color={ok ? 'rgb(var(--rec-green))' : 'rgb(var(--accent))'}>
        <span className="tnum text-[calc(13px*var(--dt))] font-semibold">{Math.round((value / goal) * 100)}%</span>
      </Ring>
      <div>
        <div className={cn('tnum text-[calc(14px*var(--dt))] font-semibold', ok && 'text-rec-green')}>{display}</div>
        <div className="text-[calc(11px*var(--dt))] text-muted">
          {label} · {sub}
        </div>
      </div>
    </div>
  );
}
