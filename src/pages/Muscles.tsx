import { recoveryInfo, RECOVERY_MODEL_NOTE } from '../engine/fatigue';
import { useMemo, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore } from '../lib/store';
import { useMuscleStates, usePlan } from '../lib/hooks';
import { Badge, Bar, Button, Card, PageHeader, SectionTitle, Segmented } from '../components/ui';
import { MuscleQuick } from '../components/MuscleQuick';
import { Play } from 'lucide-react';
import { FigureFrame, MuscleFigure } from '../components/MuscleFigure';
import { RecoveryBars } from '../components/RecoveryBars';
import { GrowthCard } from '../components/GrowthCard';
import { Insight } from '../components/Insight';
import { VolumeWeek } from '../components/VolumeWeek';
import { volumeWindow } from '../engine/volumeWindow';
import { MUSCLE, MUSCLES, RECOVERY_COLORS, RECOVERY_LABEL, isReached, minDose14, prioText, priorityWeight, weeklyTarget, type RecoveryColor } from '../lib/muscles';
import type { AppData, MuscleId } from '../lib/types';
import { personalTarget } from '../engine/planner';
import { weeklySeries } from '../engine/fatigue';
import { HOUR, cn, dateKey, fmtNum, relDayLabel, scrollToTopOf } from '../lib/utils';
import { ChartTooltip, axisProps } from '../components/chartBits';

export default function MusclesPage() {
  const s = useStore();
  const { states, events } = useMuscleStates();
  const plan = usePlan();
  // null = Gesamtansicht (kein Muskel ausgewählt); zweiter Tipp bzw. Tipp auf freie Fläche hebt die Auswahl auf
  const [sel, setSel] = useState<MuscleId | null>(null);
  const pick = (m: MuscleId | null) => {
    const next = m && m !== sel ? m : null;
    setSel(next);
    if (next) scrollToTopOf('muscle-details');
  };
  const [side, setSide] = useState<'both' | 'front' | 'back'>('both');
  const [quick, setQuick] = useState<MuscleId | null>(null);
  const colors = Object.fromEntries(MUSCLES.map((m) => [m.id, states[m.id].color])) as Record<MuscleId, RecoveryColor>;
  const spw = plan.spw;
  // Kernaussage: wo fehlt diese Woche am meisten (im Verhältnis zum persönlichen Ziel)?
  const insight = useMemo(() => {
    const rows = MUSCLES.filter((m) => m.group && !m.indirectOnly).map((m) => {
      const tgt = personalTarget(s as unknown as AppData, m.id, spw);
      return { m, tgt, vol: states[m.id].vol7, gap: tgt > 0 ? 1 - states[m.id].vol7 / tgt : 0 };
    });
    const inTarget = rows.filter((r) => isReached(r.vol, r.tgt)).length;
    const worst = [...rows].sort((a, b) => b.gap - a.gap)[0];
    const ready = rows.filter((r) => states[r.m.id].color === 'green').length;
    return { inTarget, total: rows.length, worst, ready };
  }, [states, spw, s.sessions]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Muskelanalyse" sub="Regeneration & Volumen" action={<Segmented value={side} onChange={setSide} options={[{ value: 'both', label: 'Beide' }, { value: 'front', label: 'Vorne' }, { value: 'back', label: 'Hinten' }]} />} />
      <Insight
        testId="insight-muscles"
        tone={insight.worst && insight.worst.gap > 0.4 ? 'yellow' : 'green'}
        title={
          insight.worst && insight.worst.gap > 0.1
            ? `${volumeWindow().label}: am meisten fehlt ${insight.worst.m.label} (${fmtNum(insight.worst.vol)} von ${fmtNum(insight.worst.tgt)} Sätzen)`
            : `${volumeWindow().label}: alle Muskeln im Ziel`
        }
        text={`${insight.inTarget} von ${insight.total} Muskeln im Wochenziel (Sätze der letzten 7 Tage, ${volumeWindow().label}, ab 90 %) · ${insight.ready} erholt und bereit`}
      />
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card className="flex flex-col gap-3">
          <FigureFrame>
            <MuscleFigure
              view={side}
              fills={Object.fromEntries(MUSCLES.filter((m) => states[m.id].color !== 'gray').map((m) => [m.id, RECOVERY_COLORS[states[m.id].color]]))}
              selected={sel ?? undefined}
              onSelect={pick}
              onEmpty={() => setSel(null)}
              className={cn('mx-auto w-full', side === 'both' ? 'max-w-[640px]' : 'max-w-[340px]')}
            />
          </FigureFrame>
          <p className="-mt-1 text-center text-[calc(12px*var(--dt))] text-muted">
            {sel ? (
              <>
                Ausgewählt: <span className="font-medium text-fg">{MUSCLE[sel].label}</span> · nochmal tippen zum Schließen
              </>
            ) : (
              'Muskel antippen für Details'
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[calc(11px*var(--dt))] text-muted">
            {(Object.keys(RECOVERY_LABEL) as RecoveryColor[]).map((c) => (
              <span key={c} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: RECOVERY_COLORS[c] }} />
                {RECOVERY_LABEL[c]}
              </span>
            ))}
          </div>
        </Card>

        {sel ? (
          <div id="muscle-details" className="flex flex-col gap-2">
            <MuscleDetails sel={sel} states={states} events={events} plan={plan} />
            <Button variant="primary" onClick={() => setQuick(sel)}>
              <Play size={15} fill="currentColor" /> {MUSCLE[sel].short} jetzt trainieren
            </Button>
          </div>
        ) : (
          <Card className="flex flex-col gap-2 text-[calc(13px*var(--dt))]">
            <div className="label">Gesamtansicht</div>
            <p className="text-muted">Tippe einen Muskel in der Grafik oder in der Liste unten an, um Erholung, Volumen und nächste Einheit zu sehen. Nochmal tippen oder auf eine freie Fläche tippen schließt die Details wieder.</p>
          </Card>
        )}
      </div>

      <MuscleQuick muscle={quick} onClose={() => setQuick(null)} />
      <GrowthCard />

      <Card id="regeneration" className="scroll-mt-4">
        <SectionTitle>Muskelregeneration</SectionTitle>
        <p className="-mt-1 mb-3 text-[calc(12px*var(--dt))] text-muted">Muskeln, die noch Erholung brauchen, stehen oben.</p>
        <RecoveryBars states={states} sortByNeed />
      </Card>

      <Card>
        <SectionTitle>Alle Muskelgruppen</SectionTitle>
        <p className="-mt-1 mb-2 text-[calc(12px*var(--dt))] text-muted">Sätze der letzten 7 Tage ({volumeWindow().label}) · antippen für die Tage im Einzelnen</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {MUSCLES.map((m) => {
            const x = states[m.id];
            return (
              <button
                key={m.id}
                onClick={() => {
                  // auswählen → Details springen nach oben (beim Abwählen zurück zur Figur)
                  if (sel === m.id) {
                    pick(m.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else pick(m.id);
                }}
                className={cn('flex items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-raised', sel === m.id && 'bg-raised')}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RECOVERY_COLORS[x.color] }} />
                <span className="w-32 shrink-0 truncate text-[calc(13px*var(--dt))]">{m.label}</span>
                <span className="tnum flex-1 text-[calc(12px*var(--dt))] text-muted">
                  {fmtNum(x.vol7)} Sätze · {recoveryInfo(x).short}
                </span>
                <span className="tnum text-[calc(11px*var(--dt))] text-muted">P {fmtNum(priorityWeight(m.id, s.profile), 2)}</span>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function Tile({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-raised px-3 py-2.5">
      <div className="truncate text-[calc(11px*var(--dt))] text-muted">{label}</div>
      <div className={cn('tnum mt-0.5 text-[calc(14px*var(--dt))] font-semibold', good && 'text-rec-green')}>{value}</div>
    </div>
  );
}

function MuscleDetails({ sel, states, events, plan }: { sel: MuscleId; states: ReturnType<typeof useMuscleStates>['states']; events: ReturnType<typeof useMuscleStates>['events']; plan: ReturnType<typeof usePlan> }) {
  const s = useStore();
  const st = states[sel];
  const meta = MUSCLE[sel];
  const spw = plan.spw; // gemeinsames Wochenziel für alle Ansichten
  const target = personalTarget(s as unknown as AppData, sel, spw);
  const adj = s.volumeAdjust?.[sel];
  const hist = useMemo(() => weeklySeries(events, sel, 8), [events, sel]);
  const nextPlanned = plan.sessions.find((p) => p.decisions.some((d) => d.muscle === sel && d.sets >= 1) || p.exercises.some((e) => (s.exercises.find((x) => x.id === e.exerciseId)?.muscles[sel] ?? 0) > 0));
  const now = Date.now();
  const agoH = st.lastAny ? Math.round((now - st.lastAny) / HOUR) : 0;
  const lastTxt = st.lastAny ? `${relDayLabel(dateKey(st.lastAny))} (vor ${agoH < 48 ? `${agoH} h` : `${Math.round(agoH / 24)} Tagen`})` : 'noch nie';
  const readyTxt = st.readyAt <= now ? 'jetzt' : `${relDayLabel(dateKey(st.readyAt))}, ~${new Date(st.readyAt).getHours()} Uhr`;
  const rank = meta.group ? prioText(meta.group, s.profile) || 'Gleiche Priorität wie alle' : null;
  return (
        <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="label">{rank ?? 'Nur indirekt trainiert'}</div>
          <h2 className="mt-1 text-[calc(22px*var(--dt))] font-semibold">{meta.label}</h2>
        </div>
        <Badge tone={st.color}>{RECOVERY_LABEL[st.color]}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Tile label="Letztes Training" value={lastTxt} />
        <Tile label="Erholung" value={recoveryInfo(st).label} good={['idle', 'recovered'].includes(recoveryInfo(st).level)} />
        <Tile label="Direkte Sätze 7 / 14 T" value={`${fmtNum(st.direct7)} / ${fmtNum(st.direct14)}`} />
        <Tile label="Indirekte Sätze (geschätzt)" value={`${fmtNum(st.indirect7)} / ${fmtNum(st.indirect14)}`} />
        <Tile label="Volumenlast 7 T" value={`${fmtNum(st.load7 / 1000, 1)} t`} />
        <Tile label="Wieder bereit" value={readyTxt} />
      </div>
      <div>
        <VolumeWeek events={events} muscle={sel} target={target} />
        <div className="mt-2" aria-label={`${fmtNum(st.vol7)} von ${fmtNum(target)} Sätzen im Wochenziel`}>
          <Bar value={st.vol7 / target} marker={minDose14(sel, s.profile, spw, s.settings) / 2 / target} />
        </div>
      </div>
      <div className="rounded-xl bg-raised p-3 text-[calc(12.5px*var(--dt))]">
        <div className="font-medium">{recoveryInfo(st).advice}</div>
        <div className="mt-0.5 text-muted">Grundlage: {recoveryInfo(st).basis}.</div>
        <div className="mt-1.5 text-[calc(11.5px*var(--dt))] text-muted">{RECOVERY_MODEL_NOTE} Muskelkater & Bereitschaft trägst du oben rechts im Check-in ein – die Empfehlung vor dem Training passt sich daran an.</div>
      </div>
      {!meta.indirectOnly && (
        <div className="rounded-xl bg-raised p-3 text-[calc(13px*var(--dt))]">
          <div className="label mb-1">Persönliche Volumen-Anpassung</div>
          <div className="flex items-baseline justify-between gap-3">
            <span className={cn('tnum text-[calc(17px*var(--dt))] font-semibold', (adj?.factor ?? 1) > 1 ? 'text-rec-green' : (adj?.factor ?? 1) < 1 ? 'text-rec-yellow' : '')}>
              {(adj?.factor ?? 1) === 1 ? '±0 %' : `${(adj!.factor > 1 ? '+' : '−') + Math.round(Math.abs(adj!.factor - 1) * 100)} %`}
            </span>
            <span className="text-[calc(12px*var(--dt))] text-muted">{adj?.updatedOn ? `geprüft ${relDayLabel(adj.updatedOn)}` : 'wird wöchentlich geprüft'}</span>
          </div>
          <p className="mt-1 text-muted">{adj?.reason ?? 'Noch zu wenig Daten (mind. 3 Einheiten über 3 Wochen).'}</p>
        </div>
      )}
      <div className="rounded-xl bg-raised p-3 text-[calc(13px*var(--dt))]">
        <div className="label mb-1">Empfohlener nächster Reiz</div>
        {meta.indirectOnly ? (
          <p className="text-muted">Wird über Mehrgelenksübungen ausreichend mittrainiert – kein direktes Training nötig.</p>
        ) : nextPlanned ? (
          <p>
            {relDayLabel(nextPlanned.date)} im Rahmen von „{nextPlanned.label}“
            {nextPlanned.decisions.find((d) => d.muscle === sel)?.sets ? ` mit ca. ${fmtNum(nextPlanned.decisions.find((d) => d.muscle === sel)!.sets)} Sätzen` : ''}.
            <span className="text-muted"> Frühestens sinnvoll: {readyTxt}.</span>
          </p>
        ) : (
          <p className="text-muted">Frühestens sinnvoll: {readyTxt}. Aktuell keine Einheit geplant – markiere verfügbare Tage im Kalender.</p>
        )}
        {st.soreness > 0 && <p className="mt-1 text-rec-orange">Muskelkater gemeldet – fließt in die Schätzung ein.</p>}
      </div>
      <div>
        <SectionTitle className="mb-2">Verlauf (Sätze je 7 Tage · Datum = erster Tag)</SectionTitle>
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={hist} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--line) / 0.06)" />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} allowDecimals={false} />
              <Tooltip content={<ChartTooltip unit=" Sätze" />} cursor={{ fill: 'rgb(var(--line) / 0.04)' }} />
              <RBar dataKey="direct" name="Direkt" stackId="a" fill="rgb(var(--accent))" radius={[0, 0, 0, 0]} />
              <RBar dataKey="indirect" name="Indirekt" stackId="a" fill="rgb(var(--accent) / 0.35)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="text-[calc(11px*var(--dt))] text-muted">
        Alle Regenerationswerte sind Schätzungen eines vereinfachten Modells (abklingende Ermüdung je Satz, muskelspezifische Zeitkonstante von {meta.tau} h, plus
        gemeldeter Muskelkater) – keine medizinisch exakten Messwerte.
      </p>
    </Card>
  );
}
