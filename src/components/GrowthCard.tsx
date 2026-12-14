import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useStore } from '../lib/store';
import type { AppData, MuscleId } from '../lib/types';
import { MUSCLE } from '../lib/muscles';
import { cn, fmtDate, fmtNum, scrollToTopOf } from '../lib/utils';
import { weightTrendVerdict } from '../engine/stats';
import { GROWTH_COLOR, GROWTH_LABEL, muscleGrowth, type GrowthSignals, type GrowthStatus } from '../engine/growth';
import { Card, SectionTitle } from './ui';
import { FigureFrame, MuscleFigure } from './MuscleFigure';

// ganze Prozent: Trends aus wenigen Einheiten – eine Nachkommastelle wäre Scheingenauigkeit
const pctTxt = (v: number) => `${v >= 0 ? '+' : ''}${fmtNum(v, 0)} %`;
const trio = (c: { up: number; flat: number; down: number }) =>
  [c.up && `${c.up} ${c.up === 1 ? 'steigt' : 'steigen'}`, c.flat && `${c.flat} stabil`, c.down && `${c.down} ${c.down === 1 ? 'sinkt' : 'sinken'}`].filter(Boolean).join(' · ');
const QUALITY: Record<GrowthSignals['quality'], string> = { low: 'gering', medium: 'mittel', good: 'gut' };

/** Statt einer Muskelmasse-Prognose: getrennte Signale, die sich aus deinen Daten begründen lassen */
function Signals({ g, weightText }: { g: GrowthSignals; weightText: string }) {
  const rows: [string, string][] = [
    ['Trainingsreiz', `${g.stimulus.grow} im Aufbaubereich · ${g.stimulus.maintain} Erhalt · ${g.stimulus.low} darunter`],
    ['Kraft (bester Satz)', g.withTrend ? trio(g.strength) : 'noch zu wenig vergleichbare Einheiten'],
    ['Über alle Sätze', g.withTrend ? trio(g.multi) : '–'],
    ['Körpergewicht', weightText],
    ['Datenbasis', `${QUALITY[g.quality]} · ${g.points} vergleichbare Einheiten, ${g.withTrend} von ${g.muscles} Muskeln mit Kraftverlauf · ${Math.round(g.historyDays)} Tage Verlauf`],
  ];
  return (
    <div className="rounded-2xl bg-raised px-3.5 py-3" data-testid="growth-signals">
      <dl className="flex flex-col gap-1.5 text-[calc(12.5px*var(--dt))]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="w-[118px] shrink-0 font-medium">{k}</dt>
            <dd className="tnum min-w-0 flex-1 text-fg/80">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 text-[calc(11px*var(--dt))] leading-relaxed text-muted">
        Kraft = bester Satz am Arbeitsgewicht, „über alle Sätze“ = Ø aller Sätze (hängt stark von Pausen ab). Beide aus vergleichbaren Einheiten der letzten 6 Wochen; steigt ≥ +1 %, sinkt ≤ −3 % pro 4 Wochen. Leistung, keine Messung von Muskelmasse.
      </div>
    </div>
  );
}

const ORDER: GrowthStatus[] = ['build', 'likely', 'maintain', 'stall', 'decline', 'low', 'none'];

/** „Baust du gerade auf – und wo?“ Schätzung je Muskel aus Volumen, Krafttrend und Körpergewicht */
export function GrowthCard() {
  const s = useStore();
  const g = useMemo(() => muscleGrowth(s as unknown as AppData), [s.sessions, s.body, s.exercises, s.profile, s.settings, s.volumeAdjust]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<MuscleId | null>(null);
  // aufgeklappten Muskel nach oben holen, damit die Info ohne Scrollen lesbar ist
  const toggle = (m: MuscleId | null) => {
    setOpen(m);
    if (m) scrollToTopOf(`growth-${m}`);
  };
  const fills = Object.fromEntries(g.muscles.filter((x) => x.status !== 'none').map((x) => [x.muscle, GROWTH_COLOR[x.status]])) as Partial<Record<MuscleId, string>>;
  const by = (st: GrowthStatus[]) => g.muscles.filter((x) => st.includes(x.status)).map((x) => MUSCLE[x.muscle].short);
  const building = by(['build', 'likely']);
  const keeping = by(['maintain', 'stall']);
  const losing = by(['decline', 'low']);
  const list = [...g.muscles].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  return (
    <Card id="growth" className="flex flex-col gap-3">
      <SectionTitle>Aufbau oder Erhalt?</SectionTitle>
      {g.weeks < 3 && (
        <p className="-mt-1 rounded-xl bg-raised px-3 py-2 text-[calc(12px*var(--dt))] text-muted">
          Noch wenig Verlauf – die Einschätzung wird nach ~3 Wochen Training deutlich zuverlässiger (Kraftverlauf braucht 3 vergleichbare Einheiten je Übung).
        </p>
      )}
      <div className="flex flex-col gap-1 text-[calc(13px*var(--dt))]">
        {building.length > 0 && (
          <div>
            <span className="font-semibold text-rec-green">Aufbau: </span>
            {building.join(', ')}
          </div>
        )}
        {keeping.length > 0 && (
          <div>
            <span className="font-semibold text-rec-yellow">Erhalt: </span>
            {keeping.join(', ')}
          </div>
        )}
        {losing.length > 0 && (
          <div>
            <span className="font-semibold text-rec-red">Zu wenig Reiz / Leistung sinkt: </span>
            {losing.join(', ')}
          </div>
        )}
      </div>
      <Signals g={g.signals} weightText={weightTrendVerdict(s as unknown as AppData).text} />
      <FigureFrame>
        <MuscleFigure fills={fills} selected={open ?? undefined} onSelect={(m) => toggle(open === m ? null : m)} onEmpty={() => setOpen(null)} className="w-full" />
      </FigureFrame>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[calc(11px*var(--dt))] text-muted">
        {(['build', 'likely', 'maintain', 'stall', 'decline', 'low'] as GrowthStatus[]).map((st) => (
          <span key={st} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: GROWTH_COLOR[st] }} />
            {GROWTH_LABEL[st]}
          </span>
        ))}
      </div>
      <ul className="flex flex-col divide-y divide-line/[0.06]">
        {list.map((x) => {
          const isOpen = open === x.muscle;
          return (
            <li key={x.muscle} id={`growth-${x.muscle}`}>
              <button onClick={() => toggle(isOpen ? null : x.muscle)} className="flex w-full items-center gap-2.5 py-2.5 text-left" aria-expanded={isOpen}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: GROWTH_COLOR[x.status] }} />
                <span className="min-w-0 flex-1 truncate text-[calc(14px*var(--dt))]">{MUSCLE[x.muscle].label}</span>
                <span className="flex shrink-0 flex-col items-end">
                  <span className="text-[calc(12.5px*var(--dt))] font-medium" style={{ color: x.status === 'likely' ? 'rgb(var(--rec-green))' : GROWTH_COLOR[x.status] }}>
                    {GROWTH_LABEL[x.status]}
                  </span>
                  {x.trend != null && <span className="tnum text-[calc(11px*var(--dt))] text-muted">Kraft {pctTxt(x.trend)}</span>}
                </span>
                <ChevronDown size={15} className={cn('shrink-0 text-muted transition', isOpen && 'rotate-180')} />
              </button>
              {isOpen && (
                <div className="mb-2 ml-5 flex animate-unfold flex-col gap-1.5 rounded-xl bg-raised px-3 py-2.5 text-[calc(12.5px*var(--dt))] leading-relaxed">
                  <div>{x.text}</div>
                  {x.progress.length > 0 && (
                    <ul className="flex flex-col gap-0.5">
                      {x.progress.map((p) => (
                        <li key={p.name} className="tnum">
                          <span className="font-medium">{p.name}:</span> bester Satz {fmtNum(p.first.weight)} kg × {fmtNum(p.first.reps)} ({fmtDate(p.first.date)}) → {fmtNum(p.last.weight)} kg × {fmtNum(p.last.reps)} ({fmtDate(p.last.date)}) ·{' '}
                          <span className={p.pct >= 1 ? 'text-rec-green' : p.pct <= -3 ? 'text-rec-orange' : 'text-muted'}>Kraft {pctTxt(p.pct)}</span>
                          <span className="text-muted"> · über alle Sätze {pctTxt(p.multiPct)} (je 4 Wo.)</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="tnum text-muted">
                    Volumen Ø {fmtNum(x.weekly)}/Woche · Erhalt ab ~{fmtNum(Math.round(x.maintain))} · Aufbau ab ~{fmtNum(Math.round(x.grow))} · dein Ziel {fmtNum(x.target)}
                    {x.trend != null && ` · Kraft (bester Satz) ${pctTxt(x.trend)}/4 Wo.${x.multi != null ? ` · über alle Sätze ${pctTxt(x.multi)}` : ''} · ${x.points} vergleichbare Einheiten`}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[calc(11px*var(--dt))] leading-relaxed text-muted">
        Einschätzung, keine Messung: Muskelwachstum sieht man direkt nur per Ultraschall/MRT. Die Einordnung kombiniert Wochenvolumen (Erhalt braucht ~⅓ des Aufbauvolumens), Kraft im besten Satz aus vergleichbaren Einheiten und den Gewichtstrend – deshalb bewusst ohne Kilogramm-Prognose. Muskel antippen für Details.
      </p>
    </Card>
  );
}

/** Kompakt für die Startseite: wo gerade Aufbau, Erhalt oder zu wenig – Antippen öffnet die Muskelanalyse */
export function GrowthSummary({ onOpen }: { onOpen: () => void }) {
  const s = useStore();
  const g = useMemo(() => muscleGrowth(s as unknown as AppData), [s.sessions, s.body, s.exercises, s.profile, s.settings, s.volumeAdjust]); // eslint-disable-line react-hooks/exhaustive-deps
  if (g.muscles.every((x) => x.status === 'none')) return null;
  const rows: { label: string; color: string; st: GrowthStatus[] }[] = [
    { label: 'Aufbau', color: 'text-rec-green', st: ['build', 'likely'] },
    { label: 'Erhalt', color: 'text-rec-yellow', st: ['maintain', 'stall'] },
    { label: 'Zu wenig', color: 'text-rec-red', st: ['low'] },
    { label: 'Sinkt', color: 'text-rec-orange', st: ['decline'] },
  ];
  return (
    <button onClick={onOpen} className="flex w-full flex-col gap-2 rounded-[24px] border border-line/[0.08] bg-surface p-4 text-left transition active:scale-[0.99]">
      <div className="flex items-baseline justify-between">
        <span className="text-[calc(17px*var(--dt))] font-semibold">Aufbau oder Erhalt?</span>
        <span className="text-[calc(12px*var(--dt))] text-muted">Details →</span>
      </div>
      {rows.map((r) => {
        const ms = g.muscles.filter((x) => r.st.includes(x.status));
        if (!ms.length) return null;
        return (
          <div key={r.label} className="flex gap-2 text-[calc(13px*var(--dt))]">
            <span className={cn('w-[72px] shrink-0 font-semibold', r.color)}>{r.label}</span>
            <span className="text-fg/80">{ms.map((x) => MUSCLE[x.muscle].short).join(', ')}</span>
          </div>
        );
      })}
      <div className="flex gap-2 text-[calc(13px*var(--dt))]">
        <span className="w-[72px] shrink-0 font-semibold text-fg/80">Kraft</span>
        <span className="tnum text-fg/80">
          {g.signals.withTrend ? trio(g.signals.strength) : 'noch zu wenig Verlauf'} <span className="text-muted">(bester Satz · Datenbasis {QUALITY[g.signals.quality]})</span>
        </span>
      </div>
      {g.weeks < 3 && <span className="text-[calc(11.5px*var(--dt))] text-muted">Noch wenig Verlauf – nach ~3 Wochen zuverlässiger.</span>}
    </button>
  );
}
