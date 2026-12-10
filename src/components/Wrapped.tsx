import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

/* ───────────────────────── Bausteine ───────────────────────── */

/** Zahl zählt hoch (ease-out), sobald die Folie sichtbar ist */
function CountUp({ to, ms = 1400, delay = 250, digits = 0, suffix = '' }: { to: number; ms?: number; delay?: number; digits?: number; suffix?: string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - t0) / ms));
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delay]);
  return (
    <span className="tnum">
      {fmtNum(digits ? v : Math.round(v), digits)}
      {suffix}
    </span>
  );
}

const In = ({ d = 0, className, children }: { d?: number; className?: string; children: ReactNode }) => (
  <div className={cn('wr-in', className)} style={{ animationDelay: `${d}ms` }}>
    {children}
  </div>
);

const Kicker = ({ children, d = 0 }: { children: ReactNode; d?: number }) => (
  <In d={d} className="text-[calc(13px*var(--dt))] font-semibold uppercase tracking-[0.18em] text-white/70">
    {children}
  </In>
);

const hm = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h ${m ? `${m} min` : ''}`.trim() : `${m} min`;
};

interface Slide {
  id: string;
  bg: string;
  blobs: [string, string];
  dur: number;
  body: ReactNode;
}

/* ───────────────────────── Folien ───────────────────────── */

function buildSlides(st: WrappedStats, actions: { share: () => void; restart: () => void; close: () => void }): Slide[] {
  const out: Slide[] = [];
  const P = st.period;
  const big = P.kind === 'year' ? P.key : P.label;
  out.push({
    id: 'intro',
    bg: 'linear-gradient(160deg,#4c1d95 0%,#7e22ce 45%,#db2777 100%)',
    blobs: ['#f472b6', '#818cf8'],
    dur: 5000,
    body: (
      <div className="flex flex-1 flex-col justify-center gap-4">
        <Kicker>Dein Rückblick</Kicker>
        <div className="wr-pop text-[min(26vw,140px)] font-black leading-[0.9] tracking-tighter" style={{ animationDelay: '150ms' }}>
          {big}
        </div>
        <In d={450} className="text-[calc(26px*var(--dt))] font-bold leading-tight">
          Das war {P.title}
          <br />
          im Gym.
        </In>
        <In d={800} className="mt-6 text-[calc(13.5px*var(--dt))] text-white/65">
          Tippe rechts für weiter, links für zurück. Gedrückt halten pausiert, nach unten wischen schließt.
        </In>
      </div>
    ),
  });

  const favDay = st.favWeekday && st.favWeekday.count >= 2 ? WEEKDAYS_LONG[st.favWeekday.day] : null;
  out.push({
    id: 'sessions',
    bg: 'linear-gradient(165deg,#0c4a6e 0%,#0284c7 50%,#14b8a6 100%)',
    blobs: ['#22d3ee', '#a3e635'],
    dur: 6500,
    body: (
      <div className="flex flex-1 flex-col justify-center gap-3">
        <Kicker>Du warst</Kicker>
        <div className="wr-pop text-[min(34vw,180px)] font-black leading-none tracking-tighter" style={{ animationDelay: '100ms' }}>
          <CountUp to={st.sessions} ms={1100} />×
        </div>
        <In d={300} className="text-[calc(28px*var(--dt))] font-bold leading-tight">im Training.</In>
        <In d={700} className="mt-4 flex flex-col gap-2 text-[calc(16px*var(--dt))]">
          <span>
            ⏱ <b>{hm(st.minutes)}</b> Trainingszeit
          </span>
          <span>
            📅 an <b>{st.activeDays}</b> {st.activeDays === 1 ? 'Tag' : 'verschiedenen Tagen'}
          </span>
          {st.longest && st.longest.minutes >= 20 && (
            <span>
              🔥 längste Einheit: <b>{hm(st.longest.minutes)}</b>
            </span>
          )}
        </In>
        {favDay && (
          <In d={1200} className="mt-4 self-start rounded-full bg-white/15 px-4 py-2 text-[calc(15px*var(--dt))] backdrop-blur">
            Dein Lieblingstag: <b>{favDay}</b>
          </In>
        )}
      </div>
    ),
  });

  if (st.sessions >= 3 && st.topSlot) {
    const max = Math.max(...Object.values(st.slots), 1);
    const word: Record<DaySlot, string> = { morning: 'morgens', midday: 'mittags', evening: 'abends', night: 'nachts' };
    out.push({
      id: 'time',
      bg: 'linear-gradient(165deg,#7c2d12 0%,#ea580c 50%,#f43f5e 100%)',
      blobs: ['#fbbf24', '#fb7185'],
      dur: 6000,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-4">
          <Kicker>Am liebsten trainierst du</Kicker>
          <div className="wr-pop text-[min(17vw,84px)] font-black leading-none tracking-tight" style={{ animationDelay: '120ms' }}>
            {word[st.topSlot]}.
          </div>
          <div className="mt-6 flex flex-col gap-3">
            {(Object.keys(SLOT_LABEL) as DaySlot[]).map((k, i) => (
              <In key={k} d={500 + i * 140} className="flex items-center gap-3 text-[calc(15px*var(--dt))]">
                <span className="w-[72px] shrink-0 text-white/80">{SLOT_LABEL[k]}</span>
                <span className="h-3 flex-1 overflow-hidden rounded-full bg-white/15">
                  <span className="wr-grow block h-full rounded-full bg-white" style={{ width: `${(st.slots[k] / max) * 100}%`, animationDelay: `${600 + i * 140}ms` }} />
                </span>
                <span className="tnum w-6 text-right font-semibold">{st.slots[k]}</span>
              </In>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (st.volumeKg > 0) {
    const cmp = tonnageCompare(st.volumeKg);
    out.push({
      id: 'volume',
      bg: 'linear-gradient(165deg,#052e16 0%,#15803d 55%,#84cc16 100%)',
      blobs: ['#bef264', '#34d399'],
      dur: 7000,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-3">
          <Kicker>Du hast insgesamt</Kicker>
          <div className="wr-pop text-[min(19vw,104px)] font-black leading-none tracking-tighter" style={{ animationDelay: '100ms' }}>
            <CountUp to={st.volumeKg} ms={1800} />
          </div>
          <In d={300} className="text-[calc(28px*var(--dt))] font-bold leading-tight">
            Kilo bewegt.
          </In>
          <In d={1300} className="mt-6 rounded-3xl bg-black/20 p-5 backdrop-blur">
            <div className="text-[calc(44px*var(--dt))] leading-none">{cmp.emoji}</div>
            <div className="mt-2 text-[calc(19px*var(--dt))] font-semibold leading-snug">
              So schwer wie <b>{fmtNum(cmp.n)}</b> {cmp.what}.
            </div>
          </In>
          <In d={1700} className="tnum mt-2 text-[calc(15px*var(--dt))] text-white/80">
            {fmtNum(st.sets)} Sätze · {fmtNum(st.reps)} Wiederholungen
          </In>
        </div>
      ),
    });
  }

  const top = st.topExercises[0];
  if (top) {
    out.push({
      id: 'top1',
      bg: 'linear-gradient(170deg,#1e1b4b 0%,#4338ca 55%,#6366f1 100%)',
      blobs: ['#a78bfa', '#38bdf8'],
      dur: 6000,
      body: (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <Kicker>Deine Nr. 1</Kicker>
          <div className="wr-pop rounded-[36px] bg-white p-3 shadow-[0_20px_60px_rgba(0,0,0,0.45)]" style={{ animationDelay: '200ms' }}>
            {top.ex ? <ExerciseIcon id={top.ex.id} pattern={top.ex.pattern} muscles={top.ex.muscles} size={170} className="!rounded-[26px] !ring-0" /> : <div className="h-[170px] w-[170px]" />}
          </div>
          <In d={700} className="text-[calc(30px*var(--dt))] font-black leading-tight">
            {top.name}
          </In>
          <In d={1000} className="text-[calc(17px*var(--dt))] text-white/85">
            <b>{top.sets}</b> Sätze{top.volume > 0 && <> · <b>{fmtNum(Math.round(top.volume))}</b> kg bewegt</>}
          </In>
        </div>
      ),
    });
  }
  if (st.topExercises.length >= 3) {
    out.push({
      id: 'top5',
      bg: 'linear-gradient(170deg,#312e81 0%,#6d28d9 60%,#c026d3 100%)',
      blobs: ['#e879f9', '#818cf8'],
      dur: 7000,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-5">
          <Kicker>Deine Top {st.topExercises.length}</Kicker>
          <div className="flex flex-col gap-3">
            {st.topExercises.map((e, i) => (
              <In key={e.id} d={250 + i * 220} className="flex items-center gap-4">
                <span className={cn('tnum w-9 shrink-0 text-[calc(34px*var(--dt))] font-black leading-none', i === 0 ? 'text-white' : 'text-white/65')}>{i + 1}</span>
                {e.ex && <ExerciseIcon id={e.ex.id} pattern={e.ex.pattern} muscles={e.ex.muscles} size={52} className="!rounded-2xl bg-white ring-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[calc(17px*var(--dt))] font-bold">{e.name}</span>
                  <span className="text-[calc(13px*var(--dt))] text-white/70">{e.sets} Sätze</span>
                </span>
              </In>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (st.topMuscles.length) {
    const fills: Partial<Record<MuscleId, string>> = {};
    st.topMuscles.slice(0, 3).forEach((m, i) => (fills[m.id] = i === 0 ? '#fde047' : i === 1 ? 'rgba(253,224,71,0.7)' : 'rgba(253,224,71,0.45)'));
    out.push({
      id: 'muscles',
      bg: 'linear-gradient(165deg,#4a044e 0%,#a21caf 55%,#f43f5e 100%)',
      blobs: ['#fde047', '#f0abfc'],
      dur: 6500,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-4">
          <Kicker>Am meisten trainiert</Kicker>
          <div className="wr-pop text-[min(14vw,66px)] font-black leading-none tracking-tight" style={{ animationDelay: '100ms' }}>
            {st.topMuscles[0].label}
          </div>
          <In d={400} className="flex justify-center gap-2 py-2">
            <BodyMap side="front" colors={{}} fills={fills} className="h-[200px] w-[90px]" />
            <BodyMap side="back" colors={{}} fills={fills} className="h-[200px] w-[90px]" />
          </In>
          <div className="flex flex-col gap-1.5">
            {st.topMuscles.slice(0, 3).map((m, i) => (
              <In key={m.id} d={800 + i * 180} className="flex items-center justify-between rounded-2xl bg-black/20 px-4 py-2.5 text-[calc(16px*var(--dt))] backdrop-blur">
                <span>
                  <span className="mr-2 font-black text-[#fde047]">{i + 1}</span>
                  {m.label}
                </span>
                <span className="tnum font-semibold">{m.sets} Sätze</span>
              </In>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (st.gains.length) {
    out.push({
      id: 'gains',
      bg: 'linear-gradient(165deg,#022c22 0%,#047857 50%,#10b981 100%)',
      blobs: ['#6ee7b7', '#fde68a'],
      dur: 7000,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-4">
          <Kicker>Stärker geworden 📈</Kicker>
          <div className="wr-pop text-[min(22vw,110px)] font-black leading-none tracking-tighter" style={{ animationDelay: '100ms' }}>
            +<CountUp to={st.gains[0].pct} digits={0} ms={1300} />%
          </div>
          <In d={350} className="text-[calc(20px*var(--dt))] font-bold leading-snug">bei {st.gains[0].name}</In>
          <div className="mt-4 flex flex-col gap-2">
            {st.gains.map((g, i) => (
              <In key={g.id} d={900 + i * 200} className="flex items-center gap-3 rounded-2xl bg-black/20 px-4 py-3 backdrop-blur">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[calc(15px*var(--dt))] font-semibold">{g.name}</span>
                  <span className="tnum text-[calc(13px*var(--dt))] text-white/75">
                    {fmtNum(g.from)} → {fmtNum(g.to)} kg (geschätztes Maximum)
                  </span>
                </span>
                <span className="tnum shrink-0 text-[calc(18px*var(--dt))] font-black text-[#bbf7d0]">+{fmtNum(g.pct, 0)} %</span>
              </In>
            ))}
          </div>
        </div>
      ),
    });
  }

  if (st.prs > 0 || st.heaviest) {
    out.push({
      id: 'prs',
      bg: 'linear-gradient(165deg,#1c1400 0%,#3d2c00 45%,#8a6400 100%)',
      blobs: ['#facc15', '#f59e0b'],
      dur: 6500,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-3">
          {st.prs > 0 ? (
            <>
              <Kicker>Neue Bestleistungen</Kicker>
              <div className="wr-pop gold-text text-[min(34vw,170px)] font-black leading-none tracking-tighter" style={{ animationDelay: '100ms' }}>
                <CountUp to={st.prs} ms={1000} />
              </div>
              <In d={300} className="text-[calc(28px*var(--dt))] font-bold leading-tight">
                {st.prs === 1 ? 'Rekord' : 'Rekorde'} 🏆
              </In>
            </>
          ) : (
            <Kicker>Dein schwerster Satz</Kicker>
          )}
          {st.heaviest && (
            <In d={900} className="mt-6 rounded-3xl bg-black/30 p-5 backdrop-blur">
              <div className="text-[calc(13px*var(--dt))] font-semibold uppercase tracking-[0.14em] text-[#fde68a]/80">Schwerster Satz</div>
              <div className="tnum mt-1 text-[calc(40px*var(--dt))] font-black leading-none">
                {fmtNum(st.heaviest.weight)} kg <span className="text-[calc(26px*var(--dt))] text-white/70">× {st.heaviest.reps}</span>
              </div>
              <div className="mt-1 text-[calc(16px*var(--dt))] text-white/85">{st.heaviest.name}</div>
            </In>
          )}
        </div>
      ),
    });
  }

  if (st.weeks >= 2) {
    out.push({
      id: 'streak',
      bg: 'linear-gradient(165deg,#082f49 0%,#1d4ed8 55%,#22d3ee 100%)',
      blobs: ['#67e8f9', '#a5b4fc'],
      dur: 6000,
      body: (
        <div className="flex flex-1 flex-col justify-center gap-3">
          <Kicker>Längste Serie</Kicker>
          <div className="wr-pop text-[min(34vw,170px)] font-black leading-none tracking-tighter" style={{ animationDelay: '100ms' }}>
            <CountUp to={st.bestStreakWeeks} ms={900} />
          </div>
          <In d={300} className="text-[calc(28px*var(--dt))] font-bold leading-tight">
            {st.bestStreakWeeks === 1 ? 'Woche' : 'Wochen'} am Stück.
          </In>
          <In d={700} className="mt-5 flex flex-wrap gap-1.5">
            {st.weekMap.slice(-53).map((on, i) => (
              <span key={i} className={cn('wr-pop h-4 w-4 rounded-[5px]', on ? 'bg-white' : 'bg-white/20')} style={{ animationDelay: `${700 + i * 35}ms` }} />
            ))}
          </In>
          <In d={1000} className="text-[calc(15px*var(--dt))] text-white/85">
            In <b>{st.weeksTrained}</b> von {st.weeks} Wochen trainiert.
          </In>
        </div>
      ),
    });
  }

  out.push({
    id: 'persona',
    bg: 'radial-gradient(120% 80% at 50% 30%,#3b0764 0%,#18181b 70%)',
    blobs: ['#c084fc', '#f472b6'],
    dur: 6500,
    body: (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <Kicker>Dein Trainingstyp</Kicker>
        <div className="wr-pop text-[calc(120px*var(--dt))] leading-none" style={{ animationDelay: '250ms' }}>
          {st.persona.emoji}
        </div>
        <In d={800} className="text-[calc(36px*var(--dt))] font-black leading-tight">
          {st.persona.title}
        </In>
        <In d={1200} className="max-w-[300px] text-[calc(17px*var(--dt))] leading-snug text-white/80">
          {st.persona.text}
        </In>
      </div>
    ),
  });

  out.push({
    id: 'summary',
    bg: 'linear-gradient(170deg,#18181b 0%,#27272a 100%)',
    blobs: ['#8b5cf6', '#ec4899'],
    dur: 0,
    body: (
      <div className="flex flex-1 flex-col justify-center gap-4">
        <In className="rounded-[30px] bg-gradient-to-br from-[#7e22ce] via-[#db2777] to-[#f97316] p-[1.5px]">
          <div className="rounded-[29px] bg-[#111113] p-5">
            <div className="flex items-center justify-between">
              <span className="text-[calc(13px*var(--dt))] font-semibold uppercase tracking-[0.16em] text-white/60">Stimulus · {P.kind === 'year' ? P.key : P.label}</span>
              <span className="text-[calc(26px*var(--dt))]">{st.persona.emoji}</span>
            </div>
            <div className="mt-1 text-[calc(22px*var(--dt))] font-black">{st.persona.title}</div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[
                ['Trainings', fmtNum(st.sessions)],
                ['Zeit', hm(st.minutes)],
                ['Bewegt', `${fmtNum(st.volumeKg)} kg`],
                ['Sätze', fmtNum(st.sets)],
                ['Rekorde', fmtNum(st.prs)],
                ['Serie', `${st.bestStreakWeeks} Wo.`],
              ].map(([k, v], i) => (
                <In key={k} d={200 + i * 90} className="rounded-2xl bg-white/[0.06] px-3 py-2">
                  <div className="text-[calc(11.5px*var(--dt))] uppercase tracking-wider text-white/65">{k}</div>
                  <div className="tnum text-[calc(20px*var(--dt))] font-bold">{v}</div>
                </In>
              ))}
            </div>
            {(top || st.topMuscles[0]) && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                {top && (
                  <div className="min-w-0 rounded-2xl bg-white/[0.06] px-3 py-2.5">
                    <div className="text-[calc(11.5px*var(--dt))] uppercase tracking-wider text-white/65">Nr. 1 Übung</div>
                    <div className="line-clamp-2 text-[calc(14.5px*var(--dt))] font-bold leading-tight">{top.name}</div>
                  </div>
                )}
                {st.topMuscles[0] && (
                  <div className="min-w-0 rounded-2xl bg-white/[0.06] px-3 py-2.5">
                    <div className="text-[calc(11.5px*var(--dt))] uppercase tracking-wider text-white/65">Top-Muskel</div>
                    <div className="line-clamp-2 text-[calc(14.5px*var(--dt))] font-bold leading-tight">{st.topMuscles[0].label}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        </In>
        <div className="flex gap-2" data-no-tap>
          <button onClick={actions.share} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[calc(15px*var(--dt))] font-semibold text-black active:scale-[0.98]">
            <Share2 size={17} /> Teilen
          </button>
          <button onClick={actions.restart} className="grid h-12 w-12 place-items-center rounded-full bg-white/10 active:scale-[0.96]" aria-label="Nochmal ansehen">
            <RotateCcw size={18} />
          </button>
        </div>
        <button data-no-tap onClick={actions.close} className="h-11 text-[calc(14px*var(--dt))] font-medium text-white/60">
          Schließen
        </button>
      </div>
    ),
  });
  return out;
}

/* ───────────────────────── Story-Player ───────────────────────── */

export function WrappedStory({ period, onClose }: { period: WrappedPeriod; onClose: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const stats = useMemo(() => wrappedStats(s as unknown as AppData, period), [s.sessions, s.exercises, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const share = async () => {
    const st = stats;
    const text = `Mein ${period.kind === 'year' ? `Trainingsjahr ${period.key}` : `Training im ${period.label}`}: ${st.sessions} Trainings · ${hm(st.minutes)} · ${fmtNum(st.volumeKg)} kg bewegt${st.topExercises[0] ? ` · Nr. 1: ${st.topExercises[0].name}` : ''} · ${st.persona.emoji} ${st.persona.title}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Mein Trainings-Rückblick', text });
      else {
        await navigator.clipboard.writeText(text);
        toast('Rückblick in die Zwischenablage kopiert');
      }
    } catch {
      /* abgebrochen */
    }
  };
  const slides = useMemo(() => buildSlides(stats, { share, restart: () => setI(0), close: () => closeRef.current() }), [stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = slides.length;
  const cur = slides[Math.min(i, n - 1)];
  const next = () => setI((x) => Math.min(n - 1, x + 1));
  const prev = () => setI((x) => Math.max(0, x - 1));
  useEffect(() => {
    haptic(6);
  }, [i]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Seite dahinter nicht scrollen
  useEffect(() => {
    const o = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = o;
    };
  }, []);
  const pullRef = usePullToClose<HTMLDivElement>(() => closeRef.current());
  // Tippen links/rechts, Halten = Pause
  const press = useRef<{ x: number; y: number; t: number; hold: ReturnType<typeof setTimeout> | null } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-tap]')) return;
    press.current = { x: e.clientX, y: e.clientY, t: Date.now(), hold: setTimeout(() => setPaused(true), 220) };
  };
  const onUp = (e: React.PointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.hold) clearTimeout(p.hold);
    const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12;
    const held = Date.now() - p.t > 260;
    setPaused(false);
    if (moved || held) return;
    const w = (e.currentTarget as HTMLElement).clientWidth;
    if (e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left < w * 0.3) prev();
    else next();
  };

  return createPortal(
    <div ref={pullRef} className="theme-dark fixed inset-0 z-[90] overflow-hidden bg-black text-white" role="dialog" aria-modal="true" aria-label="Trainings-Rückblick" data-testid="wrapped">
      <div className="relative mx-auto flex h-full max-w-md flex-col overflow-hidden transition-[background] duration-500" style={{ background: cur.bg }}>
        {/* bewegte Farbflecken */}
        <div key={`b${i}`} className="pointer-events-none absolute inset-0" aria-hidden>
          <span className="wr-blob absolute -left-24 top-[12%] h-72 w-72 rounded-full opacity-40 blur-3xl" style={{ background: cur.blobs[0] }} />
          <span className="wr-blob absolute -right-24 bottom-[10%] h-80 w-80 rounded-full opacity-35 blur-3xl" style={{ background: cur.blobs[1], animationDelay: '-4s' }} />
        </div>
        {/* Fortschritt + Schließen */}
        <div className="relative z-10 px-3 pt-[calc(env(safe-area-inset-top,0px)+10px)]">
          <div className="flex gap-1" data-testid="wrapped-bars">
            {slides.map((sl, k) => (
              <span key={sl.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                {k < i && <span className="block h-full w-full bg-white" />}
                {k === i &&
                  (sl.dur ? (
                    <span
                      key={`f${i}`}
                      className="wr-fill block h-full bg-white"
                      style={{ animationDuration: `${sl.dur}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                      onAnimationEnd={next}
                    />
                  ) : (
                    <span className="block h-full w-full bg-white" />
                  ))}
              </span>
            ))}
          </div>
          <div className="mt-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[calc(12.5px*var(--dt))] font-semibold text-white/80">
              <Sparkles size={14} /> {period.kind === 'year' ? `Rückblick ${period.key}` : `Rückblick ${period.label}`}
            </span>
            <button data-no-tap onClick={() => closeRef.current()} className="grid h-9 w-9 place-items-center rounded-full bg-black/20 backdrop-blur" aria-label="Rückblick schließen">
              <X size={18} />
            </button>
          </div>
        </div>
        {/* Folie */}
        <div
          key={cur.id}
          className="relative z-[5] flex flex-1 select-none flex-col px-7 pb-[calc(env(safe-area-inset-bottom,0px)+28px)] pt-2"
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={() => {
            if (press.current?.hold) clearTimeout(press.current.hold);
            press.current = null;
            setPaused(false);
          }}
          onContextMenu={(e) => e.preventDefault()}
          data-slide={cur.id}
        >
          {cur.body}
          {paused && <div className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] text-center text-[calc(12px*var(--dt))] text-white/60">pausiert</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ───────────────────────── Einstieg auf der Übersicht ───────────────────────── */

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
  const story = open && <WrappedStory period={open} onClose={() => setOpen(null)} />;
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
      {open && <WrappedStory period={open} onClose={() => setOpen(null)} />}
    </>
  );
}
