import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useStore } from '../lib/store';
import type { AppData, MuscleId } from '../lib/types';
import { MUSCLE } from '../lib/muscles';
import { cn, fmtDate, fmtNum, scrollToTopOf } from '../lib/utils';
import { weightTrendVerdict } from '../engine/stats';
import { GROWTH_COLOR, GROWTH_LABEL, LEVEL_LABEL, muscleGrowth, type GrowthStatus, type MuscleGrowth } from '../engine/growth';
import { Card, SectionTitle } from './ui';
import { FigureFrame, MuscleFigure } from './MuscleFigure';

/** kleiner Balken: Tempo relativ zum Höchsttempo deines Trainingsstands */
function TempoBar({ x }: { x: MuscleGrowth }) {
  const pct = Math.min(100, (x.rate / 1.5) * 100);
  return (
    <span className="mt-1 flex items-center gap-1.5 text-[10.5px] text-muted">
      <span className="h-1 w-12 overflow-hidden rounded-full bg-fg/10">
        <span className="block h-full rounded-full bg-rec-green" style={{ width: `${Math.max(6, pct)}%` }} />
      </span>
      {LEVEL_LABEL[x.level]}
    </span>
  );
}

function LeanTempo({ lean, historyDays }: { lean: { kg: number; max: number; level: keyof typeof LEVEL_LABEL }; historyDays: number }) {
  const prelim = historyDays < 28;
  const pct = lean.max ? Math.min(100, (lean.kg / lean.max) * 100) : 0;
  return (
    <div className="rounded-2xl bg-raised px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">Aufbau-Tempo gesamt</span>
        <span className="tnum text-[13px] font-semibold text-rec-green">~{fmtNum(lean.kg, 2)} kg Muskel/Monat</span>
      </div>
      <div className="mt-0.5 text-[11px] text-muted" data-testid="lean-note">
        Modellschätzung{prelim ? ` · vorläufig (erst ${Math.max(1, Math.round(historyDays))} Tage Trainingsdaten)` : ''} – keine Messung, eine grobe Richtung.
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-fg/10">
        <div className="h-full rounded-full bg-[linear-gradient(90deg,rgb(var(--rec-yellow)),rgb(var(--rec-green)))]" style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      <div className="mt-1.5 text-[11.5px] text-muted">
        {LEVEL_LABEL[lean.level]} – realistisch möglich bei deinem Trainingsstand: bis ~{fmtNum(lean.max, 2)} kg/Monat (mit genug Volumen, Kraftzuwachs und leichtem Kalorienüberschuss).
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
        <p className="-mt-1 rounded-xl bg-raised px-3 py-2 text-[12px] text-muted">
          Noch wenig Verlauf – die Einschätzung wird nach ~3 Wochen Training deutlich zuverlässiger (Kraftverlauf braucht 3 vergleichbare Einheiten je Übung).
        </p>
      )}
      <div className="flex flex-col gap-1 text-[13px]">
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
            <span className="font-semibold text-rec-red">Zu wenig / Rückgang: </span>
            {losing.join(', ')}
          </div>
        )}
      </div>
      <LeanTempo lean={g.lean} historyDays={(() => { const f = s.sessions.filter((x) => x.status === 'done').map((x) => x.startedAt); return f.length ? (Date.now() - Math.min(...f)) / 864e5 : 0; })()} />
      <FigureFrame>
        <MuscleFigure fills={fills} selected={open ?? undefined} onSelect={(m) => toggle(open === m ? null : m)} onEmpty={() => setOpen(null)} className="w-full" />
      </FigureFrame>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] text-muted">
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
                <span className="min-w-0 flex-1 truncate text-[14px]">{MUSCLE[x.muscle].label}</span>
                <span className="flex shrink-0 flex-col items-end">
                  <span className="text-[12.5px] font-medium" style={{ color: x.status === 'likely' ? 'rgb(var(--rec-green))' : GROWTH_COLOR[x.status] }}>
                    {GROWTH_LABEL[x.status]}
                  </span>
                  {x.rate > 0 && <TempoBar x={x} />}
                </span>
                <ChevronDown size={15} className={cn('shrink-0 text-muted transition', isOpen && 'rotate-180')} />
              </button>
              {isOpen && (
                <div className="mb-2 ml-5 flex animate-fade-up flex-col gap-1.5 rounded-xl bg-raised px-3 py-2.5 text-[12.5px] leading-relaxed">
                  <div>{x.text}</div>
                  {x.rate > 0 && (
                    <div>
                      <span className="font-medium">Geschätztes Aufbau-Tempo: </span>~{fmtNum(x.rate, 1)} % Muskelgröße pro Monat (Spanne {fmtNum(x.rate * 0.6, 1)}–{fmtNum(x.rate * 1.4, 1)} %) · {LEVEL_LABEL[x.level]}
                    </div>
                  )}
                  {x.progress.length > 0 && (
                    <ul className="flex flex-col gap-0.5">
                      {x.progress.map((p) => (
                        <li key={p.name} className="tnum">
                          <span className="font-medium">{p.name}:</span> {fmtNum(p.first.weight)} kg × {fmtNum(p.first.reps)} ({fmtDate(p.first.date)}) → {fmtNum(p.last.weight)} kg × {fmtNum(p.last.reps)} ({fmtDate(p.last.date)}) ·{' '}
                          <span className={p.pct >= 1 ? 'text-rec-green' : p.pct <= -2 ? 'text-rec-orange' : 'text-muted'}>
                            Kraft {p.pct >= 0 ? '+' : ''}
                            {fmtNum(p.pct)} %/4 Wo.
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="tnum text-muted">
                    Volumen Ø {fmtNum(x.weekly)}/Woche · Erhalt ab ~{fmtNum(Math.round(x.maintain))} · Aufbau ab ~{fmtNum(Math.round(x.grow))} · dein Ziel {fmtNum(x.target)}
                    {x.trend != null && ` · Kraft ${x.trend >= 0 ? '+' : ''}${fmtNum(x.trend)} %/4 Wo.${x.trendFrom.length ? ` (${x.trendFrom.slice(0, 2).join(', ')})` : ''}`}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="rounded-xl bg-raised px-3 py-2 text-[12px] text-muted">
        <span className="font-medium text-fg">Körpergewicht: </span>
        {weightTrendVerdict(s as unknown as AppData).text}
      </p>
      <p className="text-[11px] leading-relaxed text-muted">
        Schätzung, keine Messung: Muskelwachstum sieht man direkt nur per Ultraschall/MRT. Die App kombiniert Wochenvolumen (Erhalt braucht ~⅓ des Aufbauvolumens), deinen Kraftverlauf aus vergleichbaren Einheiten und den Gewichtstrend. Muskel antippen für Details.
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
    { label: 'Zu wenig', color: 'text-rec-red', st: ['decline', 'low'] },
  ];
  return (
    <button onClick={onOpen} className="flex w-full flex-col gap-2 rounded-[24px] border border-line/[0.08] bg-surface p-4 text-left transition active:scale-[0.99]">
      <div className="flex items-baseline justify-between">
        <span className="text-[17px] font-semibold">Aufbau oder Erhalt?</span>
        <span className="text-[12px] text-muted">Details →</span>
      </div>
      {rows.map((r) => {
        const ms = g.muscles.filter((x) => r.st.includes(x.status));
        if (!ms.length) return null;
        return (
          <div key={r.label} className="flex gap-2 text-[13px]">
            <span className={cn('w-[72px] shrink-0 font-semibold', r.color)}>{r.label}</span>
            <span className="text-fg/80">{ms.map((x) => MUSCLE[x.muscle].short).join(', ')}</span>
          </div>
        );
      })}
      <div className="flex gap-2 text-[13px]">
        <span className="w-[72px] shrink-0 font-semibold text-fg/80">Tempo</span>
        <span className="tnum text-fg/80">
          {LEVEL_LABEL[g.lean.level]} · ~{fmtNum(g.lean.kg, 2)} kg Muskel/Monat <span className="text-muted">(max. ~{fmtNum(g.lean.max, 2)})</span>
        </span>
      </div>
      {g.weeks < 3 && <span className="text-[11.5px] text-muted">Noch wenig Verlauf – nach ~3 Wochen zuverlässiger.</span>}
    </button>
  );
}
