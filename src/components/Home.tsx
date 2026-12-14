import { ExercisePeek, PeekOnHold } from './ExercisePeek';
import { VolumeWeek } from './VolumeWeek';
import { dayShort, volumeWindow } from '../engine/volumeWindow';
import { liveTranslate, project, rubberband, spring, springTransition, Velocity } from '../lib/spring';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { exerciseImage } from '../data/exerciseImages';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Dumbbell, Info, Layers, Moon, Play, Plus, Search, SlidersHorizontal, TrendingUp, Trophy, House } from 'lucide-react';
import { quick, useStore } from '../lib/store';
import { haptic } from '../lib/gestures';
import { useCompletion, useNow, useRouter, useSearch, useToast } from '../lib/hooks';
import type { AppData, AnimPattern, Availability, HomeGroup, Session } from '../lib/types';
import type { Plan, PlannedExercise, PlannedSession, TemplateId } from '../engine/planner';
import { planTemplate, planToday, PLAN_DAYS, personalTarget, TEMPLATE_SHORT, TEMPLATES } from '../engine/planner';
import { MUSCLES, TARGET_REACHED, isReached } from '../lib/muscles';
import { FigureFrame, MuscleFigure } from './MuscleFigure';
import { MuscleQuick } from './MuscleQuick';
import type { MuscleId } from '../lib/types';
import { useMuscleStates } from '../lib/hooks';
import { MUSCLE } from '../lib/muscles';
import { readinessLabel, readinessScore } from '../engine/readiness';
import { addDays, cn, dateKey, fmtNum, relDayLabel, weekdayOf, WEEKDAYS_SHORT, WEEKDAYS_LONG, MONTHS, fmtMin, diffDays, scrollToTopOf, fmtShortDay, fmtDate } from '../lib/utils';
import { Badge, Button, Chip, GlowProgress, Ring, Sheet } from './ui';
import { sessionTiming } from '../engine/timing';
import { exerciseComparison, sessionStats, sessionsThisWeek } from '../engine/sessionStats';
import { AddMenu } from './Extras';
import { ExerciseAnimation, ExerciseIcon } from './ExerciseAnimation';
import { SwipeToStart } from './SwipeToStart';
import { ExerciseInfoSheet } from './ExerciseInfo';
import { FocusStatusList, HomeFocusPicker } from './HomeWorkout';
import { HOME_GROUP_IDS, focusGroups, focusLabel, isAllGroups } from '../engine/homeFocus';
import { PlanReasons, SessionPreview, CheckInSheet, QuickAvailability, DayDuration } from './Coach';
import { useStartScreen } from './StartScreen';
import { unlockAudio } from './RestTimer';
import { RECOVERY_COLORS } from '../lib/muscles';
import { sessionSets } from '../engine/stats';
import { recPct, recoveryBarColor } from './RecoveryBars';
import { recoveryInfo } from '../engine/fatigue';
import { reducedMotion, useAppeared } from '../lib/motion';
import { BackfillSheet } from './Recovery';
import { currentExercise } from '../engine/current';

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export function HomeHeader() {
  const s = useStore();
  const openSearch = useSearch((x) => x.set);
  const [checkIn, setCheckIn] = useState(false);
  const readiness = readinessScore(s.checkIns[dateKey()]);
  const rl = readinessLabel(readiness);
  const d = new Date();
  return (
    <header className="flex items-center justify-between gap-3 pt-2">
      <div className="min-w-0">
        <div className="truncate text-[calc(20px*var(--dt))] leading-tight">
          {greeting()}
          {s.profile.name ? <span className="font-semibold">, {s.profile.name}!</span> : '!'}
        </div>
        <div className="truncate text-[calc(13px*var(--dt))] text-muted">
          {WEEKDAYS_SHORT[d.getDay()]}, {d.getDate()}. {MONTHS[d.getMonth()]}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 rounded-full border border-line/[0.08] bg-surface p-1">
        <button onClick={() => setCheckIn(true)} aria-label="Bereitschaft / Check-in" className="grid h-10 w-10 place-items-center rounded-full hover:bg-raised">
          <Ring value={(readiness ?? 0) / 100} size={34} stroke={3.5} color={RECOVERY_COLORS[rl.tone === 'gray' ? 'gray' : rl.tone]}>
            <span className="tnum text-[calc(11px*var(--dt))] font-semibold">{readiness ?? '–'}</span>
          </Ring>
        </button>
        <AddMenu />
        <button onClick={() => openSearch(true)} aria-label="Suchen" className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg">
          <Search size={18} />
        </button>
      </div>
      <CheckInSheet open={checkIn} onClose={() => setCheckIn(false)} />
    </header>
  );
}


/** Wochenleiste: Tag auswählen, Zeit / keine Zeit erkennbar */
export function DayPicker({ plan, selected, onSelect }: { plan: Plan; selected: string; onSelect: (d: string) => void }) {
  const s = useStore();
  const go = useRouter((r) => r.go);
  const openStart = useStartScreen((x) => x.set);
  const toast = useToast((t) => t.show);
  const today = dateKey();
  // Wischen: 7-Tage-Seiten vor/zurück (0 = ab heute)
  const [page, setPage] = useState(0);
  const [menuDay, setMenuDay] = useState<string | null>(null);
  const setDayState = (d: string, v: 'yes' | 'away' | 'maybe' | 'no') => {
    const away = (s.awayDays ?? []).includes(d);
    if (v === 'away') {
      s.setAvailability(d, 'yes');
      if (!away) s.setAway(d, true);
    } else {
      if (away) s.setAway(d, false);
      s.setAvailability(d, v);
    }
    setMenuDay(null);
    toast(`${relDayLabel(d)}: ${v === 'yes' ? 'Zeit ✓' : v === 'away' ? 'ohne Gym – Plan nur mit Körpergewicht, Hantel & Flaschen' : v === 'maybe' ? 'Vielleicht – wird vorläufig eingeplant' : 'Keine Zeit'}`);
  };
  const touch = useRef<{ x: number; y: number } | null>(null);
  // Wochen gleiten wie die Tageskarten: drei Wochen nebeneinander, die mittlere ist sichtbar.
  // Während des Ziehens wird die Spur direkt verschoben (kein Neuzeichnen der Wochen, läuft auf der GPU) –
  // React rechnet erst beim Umschalten der Woche wieder.
  const track = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<number | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const pendingRef = useRef<number | null>(null);
  pendingRef.current = pending;
  const wTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wAnimTo = useRef<number | null>(null); // Zielwoche, solange eine Gleit-Animation läuft
  const queued = useRef<{ np: number; v: number; from: number } | null>(null);
  const wSwipedAt = useRef(0);
  const stride = () => (track.current?.offsetWidth ?? 358) + 32;
  /** Spur setzen: k = Woche in der Mitte (0 links, 1 aktuell, 2 rechts), dx = Versatz in px */
  const place = (k: number, dx: number, transition = 'none') => {
    const el = track.current;
    if (!el) return;
    el.style.transition = transition;
    el.style.transform = `translate3d(calc(${k} * (-100% - 2rem) + ${dx}px), 0, 0)`;
  };
  /** von der aktuellen Lage (dx relativ zur Mitte) zur Woche np gleiten, Fingergeschwindigkeit wird übernommen */
  const animateTo = (np: number, v: number, from: number) => {
    const cur = pageRef.current;
    const dir = np > cur ? 1 : -1;
    const sp = spring({ damping: 1, response: 0.35, velocity: Math.abs(v), distance: Math.max(1, stride() - Math.abs(from)) });
    clearTimeout(wTimer.current);
    wAnimTo.current = np;
    place(1 + dir, 0, springTransition(['transform'], sp));
    try {
      navigator.vibrate?.(6);
    } catch {
      /* ignore */
    }
    wTimer.current = setTimeout(() => {
      wAnimTo.current = null;
      setPage(np);
      setPending(null);
    }, sp.ms);
  };
  /** zur Woche `target` gleiten; liegt sie nicht direkt daneben, wird sie zuerst als Nachbar eingesetzt */
  const goTo = (target: number, v = 0, from = 0) => {
    const np = Math.max(-8, Math.min(3, target));
    if (np === page) return;
    if (Math.abs(np - page) === 1 && pendingRef.current == null) animateTo(np, v, from);
    else {
      queued.current = { np, v, from };
      setPending(np);
    }
  };
  // nach dem Umschalten: Spur ohne Animation in die Mitte (vor dem Zeichnen, also ohne Flackern)
  useLayoutEffect(() => {
    if (wAnimTo.current == null) place(1, 0);
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  // eingesetzte Zielwoche ist gezeichnet → jetzt gleiten
  useLayoutEffect(() => {
    const q = queued.current;
    if (q && pending === q.np) {
      queued.current = null;
      animateTo(q.np, q.v, q.from);
    }
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(wTimer.current), []);
  // Wischgeste mit nativen Listenern: senkrechtes Scrollen lässt sich nur so sperren, sobald seitlich gewischt wird
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const SLOP = 6;
    let g: { x: number; y: number; lock: 'h' | 'v' | null; base: number; dx: number } | null = null;
    const vel = new Velocity();
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      let base = 0;
      // mitten im Gleiten gegriffen → an der sichtbaren Position weiterziehen
      if (wAnimTo.current != null && track.current) {
        clearTimeout(wTimer.current);
        const target = wAnimTo.current;
        wAnimTo.current = null;
        if (Math.abs(target - pageRef.current) === 1 && pendingRef.current == null) {
          base = liveTranslate(track.current).x + stride();
          place(1, base);
        } else {
          // Sprung über mehrere Wochen: direkt abschließen
          setPage(target);
          setPending(null);
        }
      }
      g = { x: e.touches[0].clientX, y: e.touches[0].clientY, lock: base ? 'h' : null, base, dx: base };
      vel.reset(e.touches[0].clientX);
    };
    const move = (e: TouchEvent) => {
      if (!g) return;
      if (dragRef.current) {
        g = null;
        place(1, 0, springTransition(['transform'], spring({ response: 0.3 })));
        return;
      }
      const mx = e.touches[0].clientX - g.x;
      const my = e.touches[0].clientY - g.y;
      if (!g.lock) {
        if (Math.abs(mx) < SLOP && Math.abs(my) < SLOP) return;
        g.lock = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
        if (g.lock === 'v') return;
        // ab hier 1:1 – ohne Satz um die Erkennungsstrecke
        g.x = e.touches[0].clientX - g.base;
      }
      if (g.lock !== 'h') return;
      if (e.cancelable) e.preventDefault();
      vel.push(e.touches[0].clientX);
      const raw = e.touches[0].clientX - g.x;
      const pg = pageRef.current;
      const edge = (raw > 0 && pg <= -8) || (raw < 0 && pg >= 3);
      const st = stride();
      g.dx = edge ? rubberband(raw, st, 0.35) : Math.max(-st, Math.min(st, raw));
      place(1, g.dx);
    };
    const end = () => {
      const cur = g;
      g = null;
      touch.current = null;
      if (!cur || cur.lock !== 'h') return;
      wSwipedAt.current = Date.now();
      const v = vel.get();
      const dx = cur.dx;
      const projected = dx + project(v);
      const half = stride() / 2;
      const pg = pageRef.current;
      if (projected < -half && pg < 3 && dx < -20) goToRef.current(pg + 1, v, dx);
      else if (projected > half && pg > -8 && dx > 20) goToRef.current(pg - 1, v, dx);
      else place(1, 0, springTransition(['transform'], spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: dx > 0 ? -v : v, distance: Math.max(1, Math.abs(dx)) })));
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const turn = (d: number) => goTo(page + d);
  // Wird unten ein Tag außerhalb der sichtbaren 7 Tage angezeigt, blättert der Streifen mit
  useEffect(() => {
    const p = Math.floor(diffDays(selected, today) / 7);
    if (p !== page && p >= -8 && p <= 3) goTo(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  const daysOf = (pg: number) => Array.from({ length: PLAN_DAYS }, (_, i) => addDays(today, pg * 7 + i));
  const days = daysOf(page);
  const leftPage = pending != null && pending < page ? pending : page - 1;
  const rightPage = pending != null && pending > page ? pending : page + 1;
  // Trainingstag gedrückt halten und auf einen anderen Tag ziehen → Training verschieben
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: string; over: string | null } | null>(null);
  const dragRef = useRef<{ from: string; over: string | null } | null>(null);
  const canDrag = (d: string) =>
    d >= today && plan.sessions.some((p) => p.date === d) && !s.sessions.some((x) => x.date === d && (x.status === 'done' || x.status === 'active'));
  const canDragRef = useRef(canDrag);
  canDragRef.current = canDrag;
  const moveTraining = (from: string, to: string) => {
    s.mutate((d) => {
      d.availability[from] = 'no';
      d.planOptions.preferDates = (d.planOptions.preferDates ?? []).filter((x) => x !== from);
    });
    quick.preferDay(to);
    haptic([12, 30, 12]);
    toast(`Training verschoben: ${relDayLabel(from).split(',')[0]} → ${relDayLabel(to).split(',')[0]}`);
    onSelect(to);
  };
  const moveRef = useRef(moveTraining);
  moveRef.current = moveTraining;
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sx = 0,
      sy = 0,
      lx = 0,
      ly = 0;
    // schwebende Kopie des gezogenen Tages: klebt am Finger (Greifpunkt bleibt erhalten), federt beim Loslassen ins Ziel
    let ghost: HTMLElement | null = null;
    let origin: DOMRect | null = null;
    const dropGhost = (to: DOMRect | null) => {
      const g = ghost;
      if (!g || !origin) return;
      ghost = null;
      const target = to ?? origin;
      const s = spring({ damping: 0.8, response: 0.32, distance: Math.hypot(lx - sx, ly - sy) || 1 });
      g.style.transition = springTransition(['transform', 'box-shadow'], s);
      g.style.transform = `translate(${target.left - origin.left}px, ${target.top - origin.top}px) scale(1)`;
      g.style.boxShadow = 'none';
      setTimeout(() => g.remove(), s.ms);
    };
    const dayAt = (x: number, y: number) => {
      // die Kopie liegt unter dem Finger – kurz durchlässig machen
      if (ghost) ghost.style.visibility = 'hidden';
      const d = ((document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-day]') as HTMLElement | null)?.dataset.day ?? null;
      if (ghost) ghost.style.visibility = '';
      return d;
    };
    const start = (e: TouchEvent) => {
      const d = (e.target as HTMLElement).closest('[data-day]')?.getAttribute('data-day');
      if (!d || e.touches.length !== 1 || !canDragRef.current(d)) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      clearTimeout(timer);
      lx = sx;
      ly = sy;
      const pill = (e.target as HTMLElement).closest('[data-day]') as HTMLElement | null;
      timer = setTimeout(() => {
        dragRef.current = { from: d, over: d };
        setDrag(dragRef.current);
        haptic(15);
        if (pill && !reducedMotion()) {
          origin = pill.getBoundingClientRect();
          const g = pill.cloneNode(true) as HTMLElement;
          g.removeAttribute('data-day');
          g.setAttribute('aria-hidden', 'true');
          Object.assign(g.style, {
            position: 'fixed',
            left: `${origin.left}px`,
            top: `${origin.top}px`,
            width: `${origin.width}px`,
            height: `${origin.height}px`,
            margin: '0',
            zIndex: '80',
            pointerEvents: 'none',
            boxShadow: '0 10px 30px rgb(0 0 0 / 0.45), 0 0 18px rgb(var(--accent) / 0.5)',
            transition: springTransition(['transform'], spring({ damping: 0.8, response: 0.25 })),
            transform: `translate(${lx - sx}px, ${ly - sy}px) scale(1.12)`,
          });
          document.body.appendChild(g);
          ghost = g;
        }
      }, 380);
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!dragRef.current) {
        if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) clearTimeout(timer);
        return;
      }
      e.preventDefault();
      lx = t.clientX;
      ly = t.clientY;
      if (ghost) {
        ghost.style.transition = 'none';
        ghost.style.transform = `translate(${lx - sx}px, ${ly - sy}px) scale(1.12)`;
      }
      const over = dayAt(t.clientX, t.clientY);
      if (over !== dragRef.current.over) {
        dragRef.current = { ...dragRef.current, over };
        setDrag(dragRef.current);
        if (over) haptic(4);
      }
    };
    const end = (e: TouchEvent) => {
      clearTimeout(timer);
      const dr = dragRef.current;
      if (!dr) return;
      const valid = !!dr.over && dr.over !== dr.from && dr.over >= today;
      const targetEl = valid ? (el.querySelector(`[data-day="${dr.over}"]`) as HTMLElement | null) : null;
      dropGhost(targetEl?.getBoundingClientRect() ?? null);
      if (e.cancelable) e.preventDefault();
      // nicht zusätzlich als „Woche weiterblättern“ werten
      e.stopPropagation();
      touch.current = null;
      dragRef.current = null;
      setDrag(null);
      if (dr.over && dr.over !== dr.from && dr.over >= today) moveRef.current(dr.from, dr.over);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(timer);
      ghost?.remove();
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [page, today]);
  const rangeLabel =
    page === 0 ? 'Ab heute' : page === 1 ? 'Nächste 7 Tage' : page === -1 ? 'Letzte 7 Tage' : `${Number(days[0].slice(8))}.${Number(days[0].slice(5, 7))}. – ${Number(days[6].slice(8))}.${Number(days[6].slice(5, 7))}.`;
  /** Tageskreise einer Woche; nur die sichtbare Woche ist bedienbar (Nachbarwochen gleiten nur mit) */
  const pills = (ds: string[], active: boolean) =>
    ds.map((d) => {
          const past = d < today;
          const a = s.availability[d]; // undefined = offen
          const done = s.sessions.some((x) => x.date === d && x.status === 'done');
          const planned = plan.sessions.find((x) => x.date === d);
          const rest = plan.restDays?.find((x) => x.date === d);
          const isToday = d === today;
          const away = (s.awayDays ?? []).includes(d);
          const look = done ? 'done' : past ? 'open' : rest ? 'rest' : a === 'yes' ? (away ? 'away' : 'yes') : a === 'maybe' ? 'maybe' : a === 'no' ? 'no' : 'open';
          return (
            <button
              key={d}
              onClick={() => {
                if (past) {
                  const ses = s.sessions.find((x) => x.date === d && x.status === 'done');
                  if (ses) return useCompletion.getState().open(ses.id);
                  return toast(`${relDayLabel(d)}: kein Training gespeichert`);
                }
                // Hick: statt sich durch 4 versteckte Zustände zu tippen → kleine Auswahl mit allen Optionen
                try {
                  navigator.vibrate?.(10);
                } catch {
                  /* ignore */
                }
                setMenuDay(menuDay === d ? null : d);
              }}
              data-day={active ? d : undefined}
              aria-pressed={a === 'yes'}
              aria-current={d === selected ? 'date' : undefined}
              aria-label={`${relDayLabel(d)}: ${STATUS_LABEL[look]}${look === 'rest' && away && a === 'yes' ? ', ohne Gym' : ''} – tippen für Auswahl`}
              className={cn(
                'relative flex flex-col items-center gap-1.5 rounded-full border py-2 transition active:scale-95',
                look === 'yes' || look === 'done'
                  ? 'border-rec-green/40 bg-rec-green/[0.08]'
                  : look === 'away'
                    ? 'border-sky-400/45 bg-sky-400/[0.09]'
                  : look === 'maybe'
                    ? 'border-rec-yellow/40 bg-rec-yellow/[0.07]'
                    : look === 'no'
                      ? 'border-rec-red/35 bg-rec-red/[0.07]'
                      : look === 'rest'
                        ? 'border-rest-strong/45 bg-[linear-gradient(180deg,rgb(var(--rest-strong)/0.18),rgb(var(--rest-strong)/0.04))]'
                        : 'border-line/[0.07] bg-surface',
                isToday && 'ring-2 ring-fg/25',
                // gerade unten angezeigter Tag: glühender Rand
                d === selected && !drag && 'z-10 -translate-y-0.5 ring-2 ring-fg/90 shadow-[0_0_12px_rgb(var(--fg)/0.45),0_0_28px_rgb(var(--fg)/0.2)]',
                // Verschieben: gezogener Tag hebt sich ab, Ziel leuchtet blau
                drag?.from === d && 'z-10 scale-110 opacity-60 ring-2 ring-accent',
                drag && drag.over === d && drag.from !== d && (past ? 'ring-2 ring-rec-red/70' : 'z-10 -translate-y-1 scale-105 ring-2 ring-accent shadow-[0_0_18px_rgb(var(--accent)/0.6)]'),
              )}
            >
              {/* im schmalen Tageskreis höchstens 13 pt, damit „Heute“ auch bei großer Systemschrift hineinpasst */}
              <span className={cn('text-[min(calc(11px*var(--dt)),13px)] font-medium', look === 'open' ? 'text-muted' : 'text-fg')}>{isToday ? 'Heute' : WEEKDAYS_SHORT[weekdayOf(d)]}</span>
              <span
                className={cn(
                  'tnum text-[calc(17px*var(--dt))] font-semibold leading-none',
                  look === 'no' ? 'text-rec-red/80' : look === 'open' ? 'text-muted' : look === 'rest' ? 'text-rest' : 'text-fg',
                )}
              >
                {Number(d.slice(8))}
              </span>
              {look === 'away' ? (
                <House size={12} className="text-sky-300 drop-shadow-[0_0_6px_rgba(56,189,248,0.9)]" strokeWidth={2.5} />
              ) : look === 'rest' ? (
                <span className="flex items-center gap-0.5">
                  <Moon size={12} className="text-rest drop-shadow-[0_0_6px_rgb(var(--rest-strong)/0.9)]" fill="currentColor" />
                  {away && a === 'yes' && <House size={11} className="text-sky-300" strokeWidth={2.5} />}
                </span>
              ) : look === 'done' ? (
                <Check size={12} className="text-rec-green" strokeWidth={3} />
              ) : (
                <span
                  className={cn(
                    'h-2.5 w-2.5 rounded-full transition',
                    look === 'yes'
                      ? 'bg-rec-green shadow-[0_0_8px_2px_rgb(var(--rec-green)/0.75),0_0_18px_4px_rgb(var(--rec-green)/0.35)]'
                      : look === 'maybe'
                        ? 'bg-rec-yellow shadow-[0_0_8px_2px_rgb(var(--rec-yellow)/0.7),0_0_18px_4px_rgb(var(--rec-yellow)/0.3)]'
                        : look === 'no'
                          ? 'bg-rec-red shadow-[0_0_8px_2px_rgb(var(--rec-red)/0.75),0_0_18px_4px_rgb(var(--rec-red)/0.35)]'
                          : 'bg-line/15',
                  )}
                />
              )}
              {(() => {
                // Tages-Plan als Etikett: erledigt/laufend → tatsächliches Training, sonst geplanter Split
                const real = s.sessions.find((x) => x.date === d && (x.status === 'active' || x.status === 'done'));
                const tid = (real?.split ?? (done ? undefined : planned?.templateId)) as keyof typeof TEMPLATE_SHORT | undefined;
                const txt = tid && tid in TEMPLATE_SHORT ? TEMPLATE_SHORT[tid] : real ? real.title.split(' (')[0] : null;
                if (!txt) return null;
                return (
                  <span
                    title={tid && tid in TEMPLATES ? TEMPLATES[tid].label : txt}
                    className={cn(
                      'absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-1 text-[calc(11px*var(--dt))] font-bold leading-[15px] tracking-[-0.02em]',
                      real ? 'bg-fg text-bg' : planned?.tentative ? 'bg-rec-yellow text-bg' : planned?.home ? 'bg-sky-400 text-bg' : 'bg-accent text-bg',
                    )}
                  >
                    {txt}
                  </span>
                );
              })()}
            </button>
          );
        });
  return (
    <section>
      <div className="-mt-1.5 mb-2 flex items-center justify-between">
        <button aria-label="Frühere Tage" onClick={() => turn(-1)} disabled={page <= -8} className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-raised disabled:opacity-30">
          <ChevronLeft size={17} />
        </button>
        <button onClick={() => page !== 0 && turn(-page)} className={cn('min-w-0 flex-1 text-left text-[calc(12.5px*var(--dt))] font-medium', page === 0 ? 'text-muted' : 'text-accent', drag && 'text-accent')}>
          <span className="block truncate">
            {drag ? 'Auf den neuen Tag ziehen und loslassen' : rangeLabel}
            {!drag && page !== 0 && ' · zurück zu heute'}
          </span>
        </button>
        <button aria-label="Spätere Tage" onClick={() => turn(1)} disabled={page >= 3} className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-raised disabled:opacity-30">
          <ChevronRight size={17} />
        </button>
        <button onClick={() => openStart(true)} aria-label="Verfügbarkeit planen" className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg">
          <SlidersHorizontal size={17} />
        </button>
        <button onClick={() => go('kalender')} aria-label="Kalender" className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg">
          <CalendarDays size={17} />
        </button>
      </div>
      {/* Wochenleiste: folgt dem Finger 1:1, die Nachbarwoche schiebt sich sichtbar herein; beim Loslassen
          entscheidet der Schwung (projizierte Endposition), eine Feder übernimmt die Fingergeschwindigkeit */}
      <div
        ref={viewport}
        data-noswipe
        className="-mx-4 -my-2.5 px-4 py-2.5"
        style={{ touchAction: 'pan-y', overflowX: 'clip' }}
        onClickCapture={(e) => {
          // der Tipp direkt nach einem Wisch zählt nicht als Auswahl
          if (Date.now() - wSwipedAt.current < 300) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        <div ref={track} className="flex gap-8" style={{ transform: 'translate3d(calc(-100% - 2rem), 0, 0)', willChange: 'transform' }}>
          <div key={`w${leftPage}`} className="grid w-full shrink-0 grid-cols-7 gap-1.5" aria-hidden ref={(el) => el?.setAttribute('inert', '')}>
            {leftPage >= -8 && pills(daysOf(leftPage), false)}
          </div>
          <div
            key={`w${page}`}
            ref={(el) => {
              // React schiebt die vorherige Nachbarwoche hierher – ihre Sperre (inert) muss weg
              (grid as React.MutableRefObject<HTMLDivElement | null>).current = el;
              el?.removeAttribute('inert');
            }}
            className="grid w-full shrink-0 grid-cols-7 gap-1.5"
          >
            {pills(days, true)}
          </div>
          <div key={`w${rightPage}`} className="grid w-full shrink-0 grid-cols-7 gap-1.5" aria-hidden ref={(el) => el?.setAttribute('inert', '')}>
            {rightPage <= 3 && pills(daysOf(rightPage), false)}
          </div>
        </div>
      </div>
      {menuDay && (
        <div className="mt-2 animate-unfold rounded-2xl border border-line/10 bg-surface p-2" data-testid="day-menu" style={{ transformOrigin: `${days.indexOf(menuDay) >= 0 ? ((days.indexOf(menuDay) + 0.5) / days.length) * 100 : 50}% 0` }}>
          <div className="mb-1.5 flex items-center justify-between px-1 text-[calc(12.5px*var(--dt))] font-semibold">
            {relDayLabel(menuDay)}
            <button onClick={() => setMenuDay(null)} className="text-[calc(12px*var(--dt))] font-medium text-muted" aria-label="Auswahl schließen">
              Schließen
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ['yes', 'Zeit', 'bg-rec-green'],
                ['away', 'Ohne Gym', 'bg-sky-400'],
                ['maybe', 'Vielleicht', 'bg-rec-yellow'],
                ['no', 'Keine Zeit', 'bg-rec-red'],
              ] as const
            ).map(([v, l, dot]) => {
              const a = s.availability[menuDay];
              const away = (s.awayDays ?? []).includes(menuDay);
              const cur = v === 'away' ? a === 'yes' && away : v === 'yes' ? a === 'yes' && !away : a === v;
              return (
                <button
                  key={v}
                  onClick={() => setDayState(menuDay, v)}
                  aria-pressed={cur}
                  className={cn('flex h-12 flex-col items-center justify-center gap-1 rounded-xl text-[calc(11.5px*var(--dt))] font-medium', cur ? 'bg-fg text-bg' : 'bg-raised text-fg/85')}
                >
                  <span className={cn('h-2 w-2 rounded-full', dot)} />
                  {l}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 whitespace-nowrap text-[calc(11px*var(--dt))] text-muted">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rec-green shadow-[0_0_6px_2px_rgb(var(--rec-green)/0.6)]" /> Zeit
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rec-yellow shadow-[0_0_6px_2px_rgb(var(--rec-yellow)/0.6)]" /> Vielleicht
        </span>
        <span className="flex items-center gap-1">
          <House size={10} className="text-sky-300" strokeWidth={2.5} /> Ohne Gym
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rec-red shadow-[0_0_6px_2px_rgb(var(--rec-red)/0.6)]" /> Keine Zeit
        </span>
        <span className="flex items-center gap-1">
          <Moon size={10} className="text-rest" fill="currentColor" /> Ruhetag
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-line/20" /> offen
        </span>
      </div>
    </section>
  );
}

export function DayHero({ plan, day, onNext, minH, expandAll }: { plan: Plan; day: string; onNext: (d: string) => void; /** gleiche Höhe für alle Tageskarten (beim Wischen) */ minH?: number; /** Übungsliste aufgeklappt starten (Trainingstab) */ expandAll?: boolean }) {
  const [backfillDay, setBackfillDay] = useState<string | null>(null);
  const s = useStore();
  const data = s as unknown as AppData;
  const go = useRouter((r) => r.go);
  const toast = useToast((t) => t.show);
  const [why, setWhy] = useState(false);
  const [all, setAll] = useState(!!expandAll);
  const [whyOpen, setWhyOpen] = useState<string | null>(null);
  const [info, setInfo] = useState<PlannedExercise | null>(null);
  const today = dateKey();
  const isToday = day === today;
  const active = s.sessions.find((x) => x.status === 'active');
  const doneHere = s.sessions.filter((x) => x.date === day && x.status === 'done');
  const planned = plan.sessions.find((p) => p.date === day) ?? null;
  const restHere = plan.restDays?.find((r) => r.date === day);
  const nextPlanned = plan.sessions.find((p) => p.date > day);
  const avail: Availability | undefined = s.availability[day];
  const exMap = new Map(s.exercises.map((e) => [e.id, e]));
  // Hintergrundbild: erledigt → Übung mit den meisten Sätzen (mit Rendering), läuft → aktuelle Übung, sonst erste geplante
  const shownSession = [...doneHere].pop();
  const doneLead = shownSession
    ? [...shownSession.exercises]
        .filter((e) => e.sets.some((x) => x.done))
        .sort((a, b) => b.sets.filter((x) => x.done).length - a.sets.filter((x) => x.done).length)
        .map((e) => exMap.get(e.exerciseId))
        .find((e) => e && exerciseImage(e.id))
    : undefined;
  const activeHere = s.sessions.find((x) => x.status === 'active' && x.date === day);
  const activeLead = activeHere ? exMap.get((currentExercise(activeHere) ?? activeHere.exercises[0])?.exerciseId ?? '') : undefined;
  const lead = doneLead ?? activeLead ?? (planned?.exercises[0] ? exMap.get(planned.exercises[0].exerciseId) : undefined);

  const start = (p: PlannedSession | null) => {
    unlockAudio();
    s.startSession(p ?? planToday(data));
    go('training');
  };

  return (
    <section className="relative flex flex-col overflow-hidden rounded-[28px] border border-line/[0.08] bg-[linear-gradient(160deg,rgb(var(--raised)),rgb(var(--surface))_55%)]" style={minH ? { minHeight: minH } : undefined}>
      {/* Hintergrundmotiv */}
      {lead && exerciseImage(lead.id) ? (
        <img
          src={exerciseImage(lead.id)}
          alt=""
          className="pointer-events-none absolute -right-6 -top-2 h-52 w-52 object-cover opacity-30 [mask-image:radial-gradient(circle_at_60%_40%,#000_35%,transparent_70%)]"
        />
      ) : lead ? (
        <div className="pointer-events-none absolute -right-12 top-2 h-44 w-60 opacity-[0.12]">
          <ExerciseAnimation pattern={lead.pattern} className="h-full w-full" />
        </div>
      ) : null}
      <div className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-accent/15 blur-3xl" />
      <div className="relative flex flex-1 flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[calc(15px*var(--dt))] font-medium text-fg/80">
            {isToday ? 'Heute' : day < today ? `${day === addDays(today, -1) ? 'Gestern' : day === addDays(today, -2) ? 'Vorgestern' : WEEKDAYS_LONG[weekdayOf(day)]}, ${Number(day.slice(8))}.${Number(day.slice(5, 7))}.${day.slice(0, 4)}` : `${WEEKDAYS_LONG[weekdayOf(day)]}, ${Number(day.slice(8))}.`}
            {!isToday && (
              <button onClick={() => onNext(today)} className="rounded-full bg-fg/10 px-2.5 py-1 text-[calc(12px*var(--dt))] font-semibold text-fg">
                ← Heute
              </button>
            )}
          </span>
          {planned && <Badge tone="accent">{plan.strategy.label.toUpperCase()}</Badge>}
        </div>

        {active && isToday ? (
          <>
            <h2 className="text-[calc(26px*var(--dt))] font-semibold leading-tight">{active.title}</h2>
            <p className="text-[calc(13px*var(--dt))] text-muted">
              {active.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0)} von {active.exercises.reduce((a, e) => a + (e.skipped ? e.sets.filter((x) => x.done).length : e.sets.length), 0)} Sätzen erledigt
            </p>
            <ActiveTimingBar session={active} />
            <ul className="flex flex-col gap-1.5">
              {active.exercises.map((e) => {
                const ex = exMap.get(e.exerciseId);
                if (!ex) return null;
                const cur = currentExercise(active)?.uid === e.uid;
                const d = e.sets.filter((x) => x.done).length;
                const fin = d === e.sets.length && d > 0;
                return (
                  <li
                    key={e.uid}
                    className={cn(
                      'flex items-center gap-3 rounded-2xl px-2 py-1.5 transition',
                      cur && 'bg-fg/[0.06] shadow-[0_0_0_1px_rgb(var(--fg)/0.55),0_0_22px_rgb(var(--fg)/0.22)]',
                      // noch kommende Übungen etwas zurückgenommen, damit die aktuelle hervorsticht
                      !cur && !fin && !e.skipped && 'opacity-[0.62]',
                      e.skipped && 'opacity-40',
                    )}
                  >
                    <button onClick={() => setInfo(plannedFromSe(e))} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`${ex.name}: Ausführung und Ziel ansehen`}>
                      <ExerciseIcon id={ex.id} pattern={ex.pattern} muscles={ex.muscles} size={40} />
                      <span className={cn('min-w-0 flex-1 truncate text-[calc(14px*var(--dt))]', cur ? 'font-semibold' : fin ? 'text-rec-green line-through decoration-rec-green/60' : '')}>{ex.name}</span>
                    </button>
                    {cur ? (
                      <span className="flex shrink-0 items-center gap-1 text-[calc(11px*var(--dt))] font-bold uppercase text-fg">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg shadow-[0_0_6px_rgb(var(--fg)/0.9)]" /> Jetzt
                        <span className="tnum ml-1 font-semibold normal-case text-fg/70">{d}/{e.sets.length}</span>
                      </span>
                    ) : (
                      <span className={cn('tnum shrink-0 text-[calc(12px*var(--dt))]', fin ? 'text-rec-green' : 'text-muted')}>{fin ? '✓' : `${d}/${e.sets.length}`}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <Button variant="primary" size="lg" className="h-14 justify-between px-5" onClick={() => go('training')} aria-label="Training läuft – zum Training">
              <span className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rec-green opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rec-green" />
                </span>
                {active.backfill ? 'Nachtragen läuft' : 'Training läuft'}
              </span>
              {active.backfill ? <span className="text-[calc(13px*var(--dt))] font-medium">{fmtDate(active.date)}</span> : <ElapsedClock since={active.startedAt} />}
            </Button>
          </>
        ) : doneHere.length ? (
          <DoneToday session={doneHere[doneHere.length - 1]} nextPlanned={nextPlanned} onNext={onNext} />
        ) : planned && !planned.rest ? (
          <>
            <div>
              <div className="text-[calc(13px*var(--dt))] text-muted">{planned.tentative ? 'Vielleicht – falls du Zeit hast' : isToday ? 'Deine Empfehlung' : 'Geplant'}</div>
              <h2 className="mt-0.5 text-[calc(28px*var(--dt))] font-semibold leading-[1.1] tracking-tight">{planned.label}</h2>
              {planned.focus && <div className="mt-1 text-[calc(14px*var(--dt))] font-medium text-accent">{isToday ? 'Heute' : 'Diesmal'} Schwerpunkt {planned.focus}</div>}
            </div>
            {planned.home && <HomeDayFocus day={day} planned={planned} />}
            <DayDuration date={planned.date} plan={planned} />
            <div className="flex flex-wrap gap-2">
              <Pill icon={<Dumbbell size={14} />}>{planned.exercises.length} {planned.exercises.length === 1 ? 'Übung' : 'Übungen'}</Pill>
              <Pill icon={<Layers size={14} />}>{planned.exercises.reduce((a, p) => a + p.sets, 0)} Sätze</Pill>
            </div>
            <MuscleWeekRings session={planned} />
            <ul className="stagger flex flex-col gap-1">
              {(all ? planned.exercises : planned.exercises.slice(0, 4)).map((p, i) => {
                const ex = exMap.get(p.exerciseId);
                if (!ex) return null;
                return (
                  <li key={p.exerciseId}>
                    <PeekOnHold label={ex.name} peek={(close) => <ExercisePeek ex={ex} p={p} onInfo={() => setInfo(p)} onClose={close} />}>
                    <div className="flex w-full items-center gap-3 rounded-2xl px-1 py-1.5">
                    <button className="relative shrink-0 rounded-xl transition active:scale-95" onClick={() => setInfo(p)} aria-label={`${ex.name}: Erklärung und Ziel`}>
                      <ExerciseIcon id={ex.id} pattern={ex.pattern} muscles={ex.muscles} size={46} />
                      <span className="tnum absolute -left-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-bg text-[calc(11px*var(--dt))] font-semibold text-muted ring-1 ring-line/10">{i + 1}</span>
                    </button>
                    <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setInfo(p)} aria-label={`${ex.name}: Erklärung und Ziel öffnen`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate text-[calc(14px*var(--dt))] font-medium">
                        {ex.name}
                        {p.superset && <Badge tone="accent">{p.superset}</Badge>}
                      </div>
                      <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                        {p.sets} × {p.repMin}–{p.repMax} · RIR {p.targetRir}
                        {p.recWeight != null && ` · ${fmtNum(p.recWeight)} kg`}
                        {p.advice.type === 'increase' && <span className="ml-1 text-rec-green">↑</span>}
                        {p.advice.type === 'deload' && <span className="ml-1 text-rec-orange">↓</span>}
                      </div>
                    </div>
                    <span className="tnum shrink-0 text-[calc(12px*var(--dt))] text-muted" title="Geschätzte Dauer inkl. Pausen und Gerät einstellen">~{fmtMin(Math.max(1, Math.round(p.minutes)))}</span>
                    </button>
                    <button onClick={() => setWhyOpen(whyOpen === p.exerciseId ? null : p.exerciseId)} aria-expanded={whyOpen === p.exerciseId} aria-label={`Warum ${ex.name}?`} className="no-hit -mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full">
                      <Info size={16} className={cn('transition', whyOpen === p.exerciseId ? 'text-accent' : 'text-muted')} />
                    </button>
                    </div>
                    </PeekOnHold>
                    {whyOpen === p.exerciseId && (
                      <div className="mb-1 ml-[58px] mr-1 animate-unfold rounded-xl bg-fg/[0.06] px-3 py-2 text-[calc(12.5px*var(--dt))] leading-relaxed text-fg/85">
                        <span className="font-semibold">Warum? </span>
                        {p.why}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="flex gap-4 text-[calc(13px*var(--dt))] font-medium">
              {planned.exercises.length > 4 && (
                <button className="text-accent" onClick={() => setAll(!all)}>
                  {all ? 'Weniger anzeigen' : `Alle ${planned.exercises.length} Übungen`}
                </button>
              )}
              <button className="text-muted hover:text-fg" onClick={() => setWhy(!why)}>
                Alle Details
              </button>
              <span className="ml-auto self-center text-[calc(11.5px*var(--dt))] font-normal text-muted">Übung gedrückt halten = Vorschau</span>
            </div>
            {why && <PlanReasons s={planned} />}
            <div className="flex items-center gap-2">
              {isToday ? (
                <div data-noswipe className="flex min-w-0 flex-1">
                  <SwipeToStart onComplete={() => start(planned)} />
                </div>
              ) : (
                <div className="flex-1 text-[calc(12.5px*var(--dt))] text-muted">Wird automatisch neu berechnet, wenn sich Training oder Verfügbarkeit ändern.</div>
              )}
            </div>
          </>
        ) : (
          <>
            {planned?.home ? (
              <HomeDayFocus day={day} planned={planned} />
            ) : (
              restHere &&
              day >= today &&
              avail !== 'no' &&
              (s.awayDays ?? []).includes(day) && (
                <HomeDayFocus
                  day={day}
                  planned={null}
                  restNote={
                    !restHere.noAlternative && (restHere.kind === 'cap' || restHere.kind === 'consecutive')
                      ? `„Ohne Gym“ ist gespeichert, aber ${relDayLabel(day).split(',')[0]} ist wegen deiner Limits gerade Ruhetag. Den Schwerpunkt kannst du schon wählen – er gilt, sobald du unten ${isToday ? '„Heute trotzdem trainieren“' : '„Lieber … trainieren?“'} antippst.`
                      : `„Ohne Gym“ ist gespeichert, aber ${relDayLabel(day).split(',')[0]} ist gerade Ruhetag (Grund unten). Dein Schwerpunkt bleibt gespeichert und gilt, sobald hier trainiert wird.`
                  }
                />
              )
            )}
            <h2 className="flex items-center gap-2 text-[calc(24px*var(--dt))] font-semibold leading-tight">
              {(restHere || planned?.rest) && avail !== 'no' && <Moon size={22} className="text-rest drop-shadow-[0_0_8px_rgb(var(--rest-strong)/0.8)]" fill="currentColor" />}
              {day < today ? 'Kein Training an diesem Tag' : avail === 'no' ? 'Keine Zeit – kein Training' : planned?.home && planned.rest ? 'Ohne Gym – nichts geplant' : restHere || planned?.rest ? 'Ruhetag' : 'Kein Training geplant'}
            </h2>
            <p className="text-[calc(13px*var(--dt))] text-muted">
              {day < today
                ? 'Für diesen Tag ist kein Training gespeichert.'
                : restHere && avail !== 'no'
                ? restHere.reason
                : avail === 'no'
                ? 'Der Plan verteilt dein Volumen auf die anderen Tage.'
                : planned?.home && planned.rest
                  ? 'Mit dem gewählten Schwerpunkt ist an diesem Tag kein sinnvolles Training möglich – Gründe und Optionen siehe oben.'
                  : planned?.rest
                  ? 'Laut Schätzung sind die relevanten Muskeln noch stark ermüdet.'
                  : `Bei ${s.settings.sessionsPerWeek}× pro Woche wird dieser Tag gerade nicht gebraucht.${nextPlanned ? ` Nächste Einheit: ${relDayLabel(nextPlanned.date)}.` : ''}`}
            </p>
            <div className="flex flex-wrap gap-2">
              {/* heute reicht „Heute trotzdem trainieren“ – kein doppelter Knopf */}
              {!isToday && restHere && (restHere.kind === 'cap' || restHere.kind === 'consecutive') && !restHere.noAlternative && avail !== 'no' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    quick.preferDay(day);
                    toast(`${relDayLabel(day).split(',')[0]} wird trainiert – ein anderer Tag rückt dafür als Ruhetag nach`);
                  }}
                >
                  {day === addDays(today, 1) ? 'Lieber morgen trainieren?' : `Lieber ${WEEKDAYS_LONG[weekdayOf(day)]} trainieren?`}
                </Button>
              )}
              {isToday && avail !== 'no' && (
                <Button variant="primary" onClick={() => start(null)}>
                  Heute trotzdem trainieren
                </Button>
              )}
              {day < today && (
                <Button variant="secondary" onClick={() => setBackfillDay(day)} data-testid="backfill-home">
                  <Plus size={15} /> Training nachtragen
                </Button>
              )}
            </div>
            {backfillDay && <BackfillSheet day={backfillDay} open onClose={() => setBackfillDay(null)} />}
            {day >= today && <RestDayFill next={nextPlanned ?? null} onNext={onNext} />}
          </>
        )}

      </div>
      {info && exMap.get(info.exerciseId) && <ExerciseInfoSheet ex={exMap.get(info.exerciseId)!} plan={info} onClose={() => setInfo(null)} />}
    </section>
  );
}

/**
 * Muskeln dieser Einheit mit Wochenfortschritt als kleine Ringe (rollierende 7 Tage, wie überall in der App):
 * blasser Bogen = schon erledigt, kräftiger Bogen = kommt mit dieser Einheit dazu, grün mit ✓ = Wochenziel danach erreicht.
 * Antippen öffnet eine kurze Erklärung.
 */
function MuscleWeekRings({ session }: { session: PlannedSession }) {
  const exercises = useStore((x) => x.exercises);
  const { events } = useMuscleStates();
  const [open, setOpen] = useState<MuscleId | null>(null);
  // gezählt werden die 7 Kalendertage bis zum Tag dieser Einheit (z. B. Sa → So–Sa)
  const win = volumeWindow(session.date);
  const isToday = session.date === dateKey();
  const list = session.decisions.filter((d) => d.sets >= 1).sort((a, b) => b.sets - a.sets);
  if (!list.length) return null;
  const parts = (d: PlannedSession['decisions'][number]) => {
    const tgt = Math.max(0.5, d.target);
    const done = Math.min(1, d.vol7 / tgt);
    const today = Math.min(1 - done, d.sets / tgt);
    return { done, today, full: isReached(d.vol7 + d.sets, tgt) };
  };
  const sel = open ? list.find((d) => d.muscle === open) : undefined;
  const R = 15;
  const C = 2 * Math.PI * R;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-[calc(11.5px*var(--dt))] text-muted">
        <span>Sätze {win.label} · antippen für Details</span>
        {list.length > 5 && <span>wischen →</span>}
      </div>
      <div data-noswipe className="scroll-x -mx-1 flex gap-1 px-1 pb-0.5">
        {list.map((d) => {
          const { done, today, full } = parts(d);
          const col = full ? 'var(--rec-green)' : 'var(--accent)';
          return (
            <button
              key={d.muscle}
              onClick={() => setOpen(d.muscle)}
              className="flex w-[58px] shrink-0 flex-col items-center gap-1 rounded-xl py-0.5 transition active:scale-95"
              aria-label={`${MUSCLE[d.muscle].label}: ${fmtNum(d.vol7)} erledigt + ${fmtNum(d.sets)} heute von ${fmtNum(d.target)} Wochensätzen – Details`}
            >
              <div className="relative h-10 w-10">
                <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90">
                  <circle cx="20" cy="20" r={R} fill="none" stroke="rgb(var(--fg) / 0.1)" strokeWidth="3.5" />
                  <circle cx="20" cy="20" r={R} fill="none" stroke={`rgb(${col} / 0.38)`} strokeWidth="3.5" strokeDasharray={`${done * C} ${C}`} strokeLinecap="round" />
                  <circle cx="20" cy="20" r={R} fill="none" stroke={`rgb(${col})`} strokeWidth="3.5" strokeDasharray={`${today * C} ${C}`} strokeDashoffset={-done * C} strokeLinecap="round" />
                </svg>
                <span className="tnum absolute inset-0 grid place-items-center text-[calc(11px*var(--dt))] font-semibold">
                  {full ? <Check size={15} strokeWidth={3} className="text-rec-green" /> : fmtNum(d.sets)}
                </span>
              </div>
              <span className={cn('w-full truncate text-center text-[calc(11px*var(--dt))]', full ? 'text-rec-green' : 'text-fg/75')}>{MUSCLE[d.muscle].short}</span>
            </button>
          );
        })}
      </div>
      <Sheet open={!!sel} onClose={() => setOpen(null)} title={sel ? `${MUSCLE[sel.muscle].label} · ${win.label}` : ''}>
        {sel &&
          (() => {
            const { full } = parts(sel);
            const after = sel.vol7 + sel.sets;
            const rest = Math.max(0, sel.target - after);
            const exs = session.exercises
              .map((pe) => ({ pe, ex: exercises.find((e) => e.id === pe.exerciseId) }))
              .filter((x) => x.ex && (x.ex.muscles[sel.muscle] ?? 0) > 0);
            const n = (x: number) => fmtNum(Math.round(x * 2) / 2);
            return (
              <div className="flex flex-col gap-3 text-[calc(14px*var(--dt))]">
                <div className={cn('rounded-2xl px-3.5 py-3', full ? 'bg-rec-green/10' : 'bg-accent/10')}>
                  <div className={cn('text-[calc(15px*var(--dt))] font-semibold', full ? 'text-rec-green' : 'text-accent')}>
                    {full ? '✓ Mit diesem Training ist das Wochenziel erreicht' : `Danach fehlen noch ~${n(rest)} Sätze`}
                  </div>
                  <div className="mt-0.5 text-[calc(13px*var(--dt))] text-muted">
                    {full ? 'Mehr Sätze würden in diesen 7 Tagen kaum zusätzlichen Reiz bringen – der Plan setzt danach andere Schwerpunkte.' : 'Die kommen bei den nächsten Einheiten dazu – der Plan rechnet das automatisch ein.'}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-raised px-2 py-2">
                    <div className="text-[calc(11px*var(--dt))] text-muted">{isToday ? 'Erledigt' : 'Bis dahin'}</div>
                    <div className="tnum text-[calc(17px*var(--dt))] font-semibold">{n(sel.vol7)}</div>
                  </div>
                  <div className="rounded-xl bg-raised px-2 py-2">
                    <div className="text-[calc(11px*var(--dt))] text-muted">{isToday ? 'Heute' : dayShort(session.date)}</div>
                    <div className="tnum text-[calc(17px*var(--dt))] font-semibold">+{n(sel.sets)}</div>
                  </div>
                  <div className="rounded-xl bg-raised px-2 py-2">
                    <div className="text-[calc(11px*var(--dt))] text-muted">Wochenziel</div>
                    <div className="tnum text-[calc(17px*var(--dt))] font-semibold">{n(sel.target)}</div>
                  </div>
                </div>
                {isToday ? (
                  <VolumeWeek events={events} muscle={sel.muscle} target={sel.target} plannedToday={sel.sets} />
                ) : (
                  <p className="rounded-xl bg-raised px-3 py-2.5 text-[calc(12.5px*var(--dt))] leading-snug text-muted">
                    Für {dayShort(session.date)} zählen die 7 Tage <b className="text-fg">{win.label}</b> – inklusive der bis dahin geplanten
                    Einheiten. Was davor liegt, ist an diesem Tag schon wieder herausgefallen.
                  </p>
                )}
                {exs.length > 0 && (
                  <div>
                    <div className="label mb-1.5">{isToday ? 'Heute dafür' : `${dayShort(session.date)} dafür`}</div>
                    <ul className="flex flex-col gap-1 text-[calc(13px*var(--dt))]">
                      {exs.map(({ pe, ex }) => (
                        <li key={pe.exerciseId} className="flex justify-between gap-2">
                          <span className="truncate">{ex!.name}</span>
                          <span className="tnum shrink-0 text-muted">
                            {pe.sets} Sätze{(ex!.muscles[sel.muscle] ?? 0) < 0.75 ? ' · zählt halb (indirekt)' : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-[calc(12px*var(--dt))] leading-relaxed text-muted">
                  Wochenziel = Sätze in 7 Tagen, überall in der App gleich: Ein Training zählt am Trainingstag und den 6 Tagen danach – nicht Mo–So,
                  damit ein Training vom Sonntag am Montag nicht „vergessen“ wird. So zählen auch die Studien zum Wochenvolumen. Sätze, in denen der Muskel nur mithilft (z. B. Bizeps beim Rudern), zählen halb. Das Wochenziel richtet sich nach deiner Priorität und wie oft du trainierst. Ring: blass = erledigt, kräftig = heute, grün = Ziel erreicht.
                </p>
              </div>
            );
          })()}
      </Sheet>
    </div>
  );
}

/**
 * Tag ohne Gym: Schwerpunkt (Muskelgruppen) wählen – immer erreichbar, auch wenn die Auswahl gerade zu keinem Training führt.
 * Je gewählter Gruppe steht der Grund (z. B. Wochenziel schon erreicht) und wie es weitergeht.
 */
function HomeDayFocus({ day, planned, restNote }: { day: string; planned: PlannedSession | null; restNote?: string }) {
  const s = useStore();
  const value = s.planOptions.homeFocus?.[day];
  const groups = focusGroups(value);
  const all = isAllGroups(groups);
  const empty = !!planned && (planned.rest || !planned.exercises.length);
  const [open, setOpen] = useState(empty && !all);
  const set = (g: HomeGroup[]) => s.mutate((d) => void (d.planOptions.homeFocus = { ...(d.planOptions.homeFocus ?? {}), [day]: g }));
  return (
    <div data-noswipe className="-mt-1 flex flex-col gap-2">
      <button onClick={() => setOpen(!open)} className="flex items-center justify-between gap-2 rounded-2xl bg-sky-400/[0.09] px-3.5 py-2.5 text-left text-[calc(13px*var(--dt))]" aria-expanded={open}>
        <span>
          <span className="text-muted">Ohne Gym · </span>
          <span className="font-medium">{focusLabel(value)}</span>
        </span>
        <span className="text-[calc(12.5px*var(--dt))] font-semibold text-accent">{open ? 'Fertig' : 'Ändern'}</span>
      </button>
      {open && <HomeFocusPicker value={value} onChange={set} />}
      {restNote && <div className="rounded-2xl bg-sky-400/[0.06] px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] leading-snug text-fg/80">{restNote}</div>}
      {!all && planned && <FocusStatusList plan={planned} groups={groups} />}
      {!all && empty && (
        <div className="flex flex-col gap-2 rounded-2xl bg-rec-yellow/[0.08] px-3.5 py-3 text-[calc(13px*var(--dt))]">
          <div className="font-semibold">Mit dieser Auswahl ist an diesem Tag kein sinnvolles Training möglich.</div>
          <div className="text-muted">Wähle oben weitere Muskelgruppen dazu – oder lass den Coach entscheiden.</div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={() => set(HOME_GROUP_IDS)}>
              Ganzkörper (Coach wählt)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Laufendes Training: Satz-Zeile als „Plan“-Objekt für die Übungsinfo (Ziel = aktuelle Werte der Einheit) */
function plannedFromSe(se: Session['exercises'][number]): PlannedExercise {
  const next = se.sets.find((x) => !x.done) ?? se.sets[se.sets.length - 1];
  return {
    exerciseId: se.exerciseId,
    sets: se.sets.length,
    repMin: se.repMin,
    repMax: se.repMax,
    targetRir: se.targetRir,
    restSec: se.restSec,
    recWeight: next?.weight ?? se.recWeight,
    advice: { type: se.adviceType ?? 'hold', weight: se.recWeight, repTarget: next?.reps ?? se.repMin, text: se.adviceText ?? '', causes: [], setDelta: 0, rirDelta: 0, lastWeight: se.lastWeight ?? null, lastReps: [], lastDate: null, stalled: false },
    reason: se.reason ?? '',
    setsReason: se.setsReason ?? '',
    why: se.why ?? '',
    minutes: 0,
  };
}

/** Ruhetag-/Pausenkarte füllen: nächstes Training als Vorschau + Muskeln, die sich gerade erholen */
function RestDayFill({ next, onNext }: { next: PlannedSession | null; onNext: (d: string) => void }) {
  const go = useRouter((r) => r.go);
  const s = useStore();
  const { states } = useMuscleStates();
  const lead = next ? s.exercises.find((e) => e.id === next.exercises[0]?.exerciseId) : undefined;
  const img = lead ? exerciseImage(lead.id) : undefined;
  const recovering = MUSCLES.filter((m) => !m.indirectOnly)
    .map((m) => ({ m, pct: recPct(states[m.id]) }))
    .filter((x) => x.pct < 90)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 3);
  const muscles = next ? next.decisions.filter((d) => d.sets >= 1).sort((a, b) => b.sets - a.sets).slice(0, 4) : [];
  return (
    <div className="flex flex-1 flex-col justify-center gap-3">
      {next && (
        <button onClick={() => onNext(next.date)} className="relative overflow-hidden rounded-[22px] border border-line/[0.08] p-4 text-left transition active:scale-[0.99]" style={{ background: 'rgb(var(--img-bg))' }}>
          {img && <img src={img} alt="" className="absolute -right-4 top-1/2 h-36 w-36 -translate-y-1/2 object-cover opacity-80" />}
          <div className="absolute inset-0 bg-gradient-to-r from-[rgb(var(--img-bg))] via-[rgb(var(--img-bg)/0.8)] to-transparent" />
          <div className="relative flex flex-col gap-1.5">
            <div className="text-[calc(12px*var(--dt))] font-medium text-fg/60">Nächstes Training · {relDayLabel(next.date).split(',')[0]}</div>
            <div className="max-w-[65%] text-[calc(18px*var(--dt))] font-semibold leading-tight text-fg">{next.label.split(' (')[0]}</div>
            <div className="flex flex-wrap gap-1.5">
              <span className="tnum rounded-full bg-bg/60 px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/85">~{fmtMin(next.estMinutes)}</span>
              <span className="tnum rounded-full bg-bg/60 px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/85">{next.exercises.length} Übungen</span>
            </div>
            {muscles.length > 0 && <div className="max-w-[65%] text-[calc(11.5px*var(--dt))] text-fg/60">{muscles.map((d) => MUSCLE[d.muscle].short).join(' · ')}</div>}
            <span className="mt-1 inline-flex items-center gap-1 text-[calc(12.5px*var(--dt))] font-semibold text-fg/85">
              Ansehen <ChevronRight size={14} />
            </span>
          </div>
        </button>
      )}
      <button
        onClick={() => {
          // zur Muskelanalyse, direkt zum Abschnitt „Muskelregeneration“
          go('muskeln');
          setTimeout(() => document.getElementById('regeneration')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
        }}
        className="rounded-[22px] bg-fg/[0.04] p-4 text-left transition active:scale-[0.99]"
        data-testid="recovering-box"
      >
        <div className="mb-2.5 flex items-center justify-between text-[calc(12px*var(--dt))] font-medium text-muted">
          {recovering.length ? 'Erholt sich gerade' : 'Erholung'}
          <span className="inline-flex items-center gap-0.5 text-fg/70">
            Alle Muskeln <ChevronRight size={14} />
          </span>
        </div>
        {recovering.length ? (
          <ul className="stagger flex flex-col gap-2">
            {recovering.map(({ m, pct }) => (
              <li key={m.id} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-[calc(12.5px*var(--dt))]">
                  <span>{m.label}</span>
                  <span className="tnum text-[calc(11.5px*var(--dt))] text-muted">{recoveryInfo(states[m.id]).short}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(4, pct)}%`, background: recoveryBarColor(pct) }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[calc(13px*var(--dt))] text-fg/80">Alle Muskeln sind erholt – gute Voraussetzungen fürs nächste Training.</p>
        )}
      </button>
    </div>
  );
}

function Pill({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="tnum inline-flex h-8 items-center gap-1.5 rounded-full bg-fg/[0.07] px-3 text-[calc(12.5px*var(--dt))] font-medium text-fg/85 backdrop-blur">
      {icon}
      {children}
    </span>
  );
}

const STATUS_LABEL: Record<string, string> = {
  yes: 'Zeit',
  maybe: 'Vielleicht',
  away: 'Zeit, ohne Gym',
  no: 'Keine Zeit',
  rest: 'Ruhetag',
  done: 'trainiert',
  open: 'offen',
};

const QUICK: { id: TemplateId; title: string; pattern: AnimPattern; sub: string; img: string }[] = [
  { id: 'full', img: 'leg-press', title: 'Ganzkörper', pattern: 'legPress', sub: 'Alles in einer Einheit' },
  { id: 'arms', img: 'preacher-curl', title: 'Arme & Schultern', pattern: 'curl', sub: 'Prioritäten 1–3' },
  { id: 'push', img: 'incline-press', title: 'Push', pattern: 'inclinePress', sub: 'Brust · Trizeps · Schulter' },
  { id: 'pull', img: 'lat-pulldown', title: 'Pull', pattern: 'pulldown', sub: 'Rücken · Bizeps · hint. Schulter' },
  { id: 'legsPlus', img: 'rdl', title: 'Legs+', pattern: 'rdl', sub: 'Beine + Arme/Schulter' },
  { id: 'upper', img: 'chest-supported-row', title: 'Oberkörper', pattern: 'row', sub: 'Komplett ohne Beine' },
];

export function QuickStart() {
  const s = useStore();
  const data = s as unknown as AppData;
  const today = dateKey();
  const defaultMin = s.planOptions.todayMinutes?.date === today ? s.planOptions.todayMinutes.minutes : 45;
  const [open, setOpen] = useState<TemplateId | null>(null);
  const [minutes, setMinutes] = useState(defaultMin);
  const go = useRouter((r) => r.go);
  const plans = useMemo(
    () => Object.fromEntries(QUICK.map((q) => [q.id, planTemplate(data, q.id, defaultMin)])) as Record<TemplateId, PlannedSession>,
    [s.sessions, s.exercises, s.settings, s.profile, s.checkIns, defaultMin], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sheetPlan = useMemo(() => (open ? planTemplate(data, open, minutes) : null), [open, minutes, s.sessions, s.exercises]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = s.sessions.some((x) => x.status === 'active');
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-[calc(19px*var(--dt))] font-semibold tracking-tight">Schnellstart</h2>
        <span className="text-[calc(12px*var(--dt))] text-muted">angepasst an deine Erholung</span>
      </div>
      <div className="scroll-x -mx-4 flex snap-x gap-3 px-4 pb-1">
        {QUICK.map((q) => {
          const p = plans[q.id];
          const recov = p.decisions.filter((d) => d.sets >= 1);
          return (
            <button
              key={q.id}
              onClick={() => {
                setMinutes(defaultMin);
                setOpen(q.id);
              }}
              className="group relative h-[210px] w-[170px] shrink-0 snap-start overflow-hidden rounded-[24px] border border-line/[0.08] bg-[radial-gradient(120%_80%_at_50%_30%,rgb(var(--raised)),rgb(var(--bg)))] text-left transition active:scale-[0.98]"
            >
              <div className="absolute left-2.5 right-2.5 top-2.5 flex gap-1.5">
                <span className="tnum inline-flex items-center gap-1 rounded-full bg-bg/60 px-2 py-1 text-[calc(11px*var(--dt))] font-medium backdrop-blur">
                  <Clock size={11} /> {fmtMin(defaultMin)}
                </span>
                <span className="tnum inline-flex items-center gap-1 rounded-full bg-bg/60 px-2 py-1 text-[calc(11px*var(--dt))] font-medium backdrop-blur">
                  {p.exercises.length} Üb.
                </span>
              </div>
              {exerciseImage(q.img) ? (
                <img src={exerciseImage(q.img)} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />
              ) : (
                <ExerciseAnimation pattern={q.pattern} still={0.8} className="absolute inset-x-0 top-8 h-[120px] w-full transition group-hover:scale-105" />
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 pb-3 pt-8">
                <div className="text-[calc(15px*var(--dt))] font-semibold">{q.title}</div>
                <div className="truncate text-[calc(11px*var(--dt))] text-fg/60">{p.rest || !recov.length ? 'Muskeln noch ermüdet' : q.sub}</div>
              </div>
            </button>
          );
        })}
      </div>
      <Sheet
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? QUICK.find((q) => q.id === open)?.title : ''}
        footer={
          sheetPlan && !sheetPlan.rest ? (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => {
                unlockAudio();
                s.startSession(sheetPlan);
                setOpen(null);
                go('training');
              }}
            >
              {active ? 'Neu starten (ersetzt laufendes Training)' : 'Training starten'}
            </Button>
          ) : undefined
        }
      >
        <div className="mb-4 flex flex-wrap gap-1.5">
          {[30, 45, 60, 75, 90].map((m) => (
            <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)} className="h-8">
              {fmtMin(m)}
            </Chip>
          ))}
        </div>
        {sheetPlan && !sheetPlan.rest ? (
          <SessionPreview s={sheetPlan} />
        ) : (
          <p className="text-[calc(13px*var(--dt))] text-muted">Alle Zielmuskeln dieser Vorlage sind laut Schätzung noch stark ermüdet. Wähle eine andere Vorlage.</p>
        )}
      </Sheet>
    </section>
  );
}

export function MoreAvailability() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line/10 px-3.5 text-[calc(12.5px*var(--dt))] font-medium text-muted hover:text-fg" onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={13} /> {open ? 'Weniger Optionen' : 'Zeit heute & weitere Optionen'}
      </button>
      {open && (
        <div className="mt-3">
          <QuickAvailability compact />
        </div>
      )}
    </div>
  );
}

/** Kommende Tage als Karten zum Wischen */
export function UpcomingDays({ plan }: { plan: Plan }) {
  const s = useStore();
  const [open, setOpen] = useState<PlannedSession | null>(null);
  const [restOpen, setRestOpen] = useState<{ date: string; reason: string } | null>(null);
  const today = dateKey();
  const days = Array.from({ length: PLAN_DAYS - 1 }, (_, i) => addDays(today, i + 1));
  const exMap = new Map(s.exercises.map((e) => [e.id, e]));
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-[calc(19px*var(--dt))] font-semibold tracking-tight">Die nächsten Tage</h2>
        <span className="text-[calc(12px*var(--dt))] text-muted">wischen →</span>
      </div>
      <div className="scroll-x -mx-4 flex snap-x snap-mandatory gap-3 px-4 pb-1">
        {days.map((d) => {
          const p = plan.sessions.find((x) => x.date === d);
          const a = s.availability[d];
          const rest = plan.restDays?.find((r) => r.date === d);
          const label = d === addDays(today, 1) ? 'Morgen' : `${WEEKDAYS_LONG[weekdayOf(d)]}, ${Number(d.slice(8))}.`;
          if (!p && rest)
            return (
              <button
                key={d}
                onClick={() => setRestOpen(rest)}
                className="flex h-[236px] w-[56%] max-w-[240px] shrink-0 snap-start flex-col justify-between rounded-[24px] border border-rest-strong/45 bg-[linear-gradient(160deg,rgb(var(--rest-bg)),rgb(var(--surface)))] p-4 text-left"
              >
                <div>
                  <div className="text-[calc(13px*var(--dt))] font-medium text-muted">{label}</div>
                  <div className="mt-1 text-[calc(17px*var(--dt))] font-semibold">Ruhetag</div>
                  <div className="text-[calc(12px*var(--dt))] text-rest">bewusst eingeplant</div>
                </div>
                <span className="grid h-12 w-12 place-items-center rounded-full bg-rest-strong/25 text-rest shadow-[0_0_22px_rgb(var(--rest-strong)/0.55)]"><Moon size={22} fill="currentColor" /></span>
                <div className="line-clamp-3 text-[calc(12px*var(--dt))] text-muted">{rest.reason.replace(/^Ruhetag: /, '')}</div>
              </button>
            );
          if (!p)
            return (
              <div key={d} className="flex h-[236px] w-[44%] max-w-[200px] shrink-0 snap-start flex-col justify-between rounded-[24px] border border-line/[0.07] bg-surface p-4">
                <div>
                  <div className="text-[calc(13px*var(--dt))] font-medium text-muted">{label}</div>
                  <div className="mt-1 text-[calc(17px*var(--dt))] font-semibold">{a === 'no' ? 'Keine Zeit' : 'Regeneration'}</div>
                </div>
                <span
                  className={cn(
                    'grid h-12 w-12 place-items-center rounded-full text-[calc(18px*var(--dt))]',
                    a === 'no' ? 'bg-rec-red/15 text-rec-red shadow-[0_0_16px_rgb(var(--rec-red)/0.35)]' : 'bg-raised text-muted',
                  )}
                >
                  {a === 'no' ? '✕' : '☾'}
                </span>
                <div className="text-[calc(12px*var(--dt))] text-muted">{a === 'no' ? 'Volumen wird verteilt' : 'Kein Training geplant'}</div>
              </div>
            );
          const lead = exMap.get(p.exercises[0]?.exerciseId ?? '');
          const img = lead ? exerciseImage(lead.id) : undefined;
          const muscles = p.decisions.filter((x) => x.sets >= 1).sort((x, y) => y.sets - x.sets);
          return (
            <button
              key={d}
              onClick={() => setOpen(p)}
              className="relative h-[236px] w-[78%] max-w-[320px] shrink-0 snap-start overflow-hidden rounded-[24px] border border-line/[0.08] text-left transition active:scale-[0.99]"
              style={{ background: 'rgb(var(--img-bg))' }}
            >
              {img ? (
                <img src={img} alt="" className="absolute -right-6 top-0 h-[190px] w-[190px] object-cover opacity-90" />
              ) : lead ? (
                <ExerciseAnimation pattern={lead.pattern} muscles={lead.muscles} still={0.8} className="absolute -right-2 top-2 h-40 w-48" />
              ) : null}
              <div className="absolute inset-0 bg-gradient-to-r from-[rgb(var(--img-bg))] via-[rgb(var(--img-bg)/0.7)] to-transparent" />
              <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/70 to-transparent" />
              <div className="relative flex h-full flex-col justify-between p-4">
                <div>
                  <div className="text-[calc(13px*var(--dt))] font-medium text-fg/70">
                    {label}
                    {p.tentative && ' · Vielleicht'}
                  </div>
                  <div className="mt-1 max-w-[60%] text-[calc(20px*var(--dt))] font-semibold leading-tight text-fg">{p.label.split(' (')[0]}</div>
                  {p.focus && <div className="mt-0.5 max-w-[60%] text-[calc(12.5px*var(--dt))] font-medium text-fg/80">Schwerpunkt {p.focus}</div>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="tnum rounded-full bg-bg/60 px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/85 backdrop-blur">~{fmtMin(p.estMinutes)}</span>
                    <span className="tnum rounded-full bg-bg/60 px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/85 backdrop-blur">{p.exercises.length} Übungen</span>
                    {p.exercises.some((x) => x.why?.startsWith('Nachholen') || x.why?.includes(' Nachholen:')) && (
                      <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[calc(11px*var(--dt))] font-semibold text-amber-300 backdrop-blur">↺ Nachholen</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex flex-wrap gap-1">
                    {muscles.slice(0, 4).map((x) => (
                      <span key={x.muscle} className="rounded-full bg-[rgb(var(--hl)/0.22)] px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-[rgb(var(--hl))]">
                        {MUSCLE[x.muscle].short}
                      </span>
                    ))}
                  </div>
                  <div className="flex -space-x-2.5">
                    {p.exercises.slice(0, 5).map((pe) => {
                      const ex = exMap.get(pe.exerciseId);
                      return ex ? <ExerciseIcon key={pe.exerciseId} id={ex.id} pattern={ex.pattern} muscles={ex.muscles} size={36} className="rounded-full ring-2 ring-[rgb(var(--img-bg))]" /> : null;
                    })}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${relDayLabel(open.date)}: ${open.label}` : ''}>
        {open && <SessionPreview s={open} />}
      </Sheet>
      <Sheet open={!!restOpen} onClose={() => setRestOpen(null)} title={restOpen ? `${relDayLabel(restOpen.date)}: Ruhetag` : ''}>
        {restOpen && (
          <div className="flex flex-col gap-3 text-[calc(14px*var(--dt))]">
            <p>{restOpen.reason}</p>
            <p className="text-[calc(13px*var(--dt))] text-muted">
              Du kannst trotzdem trainieren – tippe den Tag dann einfach erneut an oder starte ihn über „Training“. Regeln (max. Tage am Stück, max. Einheiten pro Woche)
              lassen sich im Profil anpassen.
            </p>
            {(plan.restDays.find((r) => r.date === restOpen.date)?.kind ?? 'spacing') !== 'spacing' && !plan.restDays.find((r) => r.date === restOpen.date)?.noAlternative && (
              <Button
                variant="primary"
                onClick={() => {
                  quick.preferDay(restOpen.date);
                  setRestOpen(null);
                }}
              >
                Lieber an diesem Tag trainieren (anderen Tag verschieben)
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                s.setAvailability(restOpen.date, 'no');
                setRestOpen(null);
              }}
            >
              Als „keine Zeit“ markieren
            </Button>
          </div>
        )}
      </Sheet>
    </section>
  );
}

/** Wochenbilanz je Muskel: erledigt (rollierende 7 Tage) + geplant (nächste Tage) vs. persönliches Wochenziel */
export function WeeklyNeed({ plan, compact }: { plan: Plan; compact?: boolean }) {
  const s = useStore();
  const data = s as unknown as AppData;
  const { states } = useMuscleStates();
  const [open, setOpen] = useState<MuscleId | null>(null);
  // Tipp auf die Figur → Kurzinfo mit „Jetzt trainieren“; Tipp auf die Liste → Details aufklappen
  const [quick, setQuick] = useState<MuscleId | null>(null);
  // kompakt (Wochen-Karte der Übersicht): Figur und erreichte Muskeln erst auf Wunsch
  const [showFig, setShowFig] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const spw = plan.spw; // gemeinsames Wochenziel für alle Ansichten
  const today = dateKey();
  const rows = s.profile.priorities
    .flatMap((g) => MUSCLES.filter((m) => m.group === g))
    .map((m) => {
      const target = personalTarget(data, m.id, spw);
      const done = states[m.id].vol7;
      const days = plan.sessions
        .map((p) => ({ date: p.date, sets: p.decisions.find((d) => d.muscle === m.id)?.sets ?? 0, label: p.label }))
        .filter((x) => x.sets >= 1);
      const planned = days.reduce((a, x) => a + x.sets, 0);
      const gap = Math.max(0, target - done - planned);
      const status: 'reached' | 'covered' | 'gap' = isReached(done, target) ? 'reached' : isReached(done + planned, target) ? 'covered' : 'gap';
      return { m, target, done, planned, gap, days, status };
    });
  const reached = rows.filter((r) => r.status === 'reached').length;
  const covered = rows.filter((r) => r.status === 'covered').length;
  const dayLbl = (d: string) => (d === today ? 'heute' : d === addDays(today, 1) ? 'morgen' : WEEKDAYS_SHORT[weekdayOf(d)]);
  // Körperkarte: Farbe = Anteil am Wochenziel (erledigt); geplante Einheiten als Text in der Liste
  // Figur: Farbe = Anteil am Wochenziel (erledigt); nicht begonnen bleibt grau
  const fill = (x: number) => (x >= TARGET_REACHED ? 'rgb(var(--rec-green))' : x >= 0.5 ? 'rgb(var(--rec-yellow))' : x > 0.05 ? 'rgb(var(--rec-orange))' : null);
  const fills = Object.fromEntries(rows.map((r) => [r.m.id, fill(r.target ? r.done / r.target : 0)]).filter(([, c]) => c)) as Partial<Record<MuscleId, string>>;
  const totDone = rows.reduce((a, r) => a + (MUSCLE[r.m.id].indirectOnly ? 0 : states[r.m.id].direct7), 0);
  const totPlanned = plan.sessions.reduce((a, p) => a + p.exercises.reduce((b, e) => b + e.sets, 0), 0);
  const order = { gap: 0, covered: 1, reached: 2 } as const;
  const shownRows = compact && !showAll ? [...rows].sort((a, b) => order[a.status] - order[b.status]).filter((r) => r.status !== 'reached').slice(0, 5) : rows;
  if (compact)
    return (
      <div className="flex flex-col gap-2" data-testid="week-goal">
        <div className="tnum flex items-baseline justify-between text-[calc(12.5px*var(--dt))] text-muted">
          <span>
            <b className="text-rec-green">{reached}</b> erreicht · <b className="text-accent">{covered}</b> geplant · <b className="text-fg">{rows.length - reached - covered}</b> offen
          </span>
          <span>
            {fmtNum(totDone, 0)} Sätze + {fmtNum(totPlanned, 0)} geplant
          </span>
        </div>
        {shownRows.length === 0 && <p className="rounded-xl bg-rec-green/10 px-3 py-2 text-[calc(13px*var(--dt))] text-rec-green">Alle Muskeln im Wochenziel ✓</p>}
        {shownRows.map((r) => {
          const max = Math.max(r.target, r.done + r.planned) || 1;
          const pct = (x: number) => `${(Math.min(x, max) / max) * 100}%`;
          return (
            <div key={r.m.id} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-[calc(13px*var(--dt))]">
                <span className="font-medium">{r.m.label}</span>
                <span className={cn('tnum text-[calc(11.5px*var(--dt))]', r.status === 'reached' ? 'text-rec-green' : r.status === 'covered' ? 'text-accent' : 'text-muted')}>
                  {r.status === 'reached' ? 'erreicht ✓' : r.status === 'covered' ? `geplant: ${r.days.map((d) => dayLbl(d.date)).join(', ')}` : `fehlen ~${fmtNum(Math.ceil(r.gap))} Sätze`}
                </span>
              </div>
              <div className="relative flex h-2 w-full overflow-hidden rounded-full bg-raised">
                <span className="h-full bg-rec-green" style={{ width: pct(r.done) }} />
                <span className="h-full bg-accent/70" style={{ width: pct(Math.min(r.planned, Math.max(0, max - r.done))) }} />
                <span className="absolute inset-y-0 w-0.5 bg-fg/60" style={{ left: `calc(${(r.target / max) * 100}% - 1px)` }} />
              </div>
            </div>
          );
        })}
        <div className="flex gap-2 pt-1">
          <button onClick={() => setShowAll(!showAll)} className="h-8 rounded-full bg-raised px-3 text-[calc(12.5px*var(--dt))] font-medium text-muted">
            {showAll ? 'Nur offene' : `Alle ${rows.length} Muskeln`}
          </button>
          <button onClick={() => setShowFig(!showFig)} className="h-8 rounded-full bg-raised px-3 text-[calc(12.5px*var(--dt))] font-medium text-muted">
            {showFig ? 'Figur ausblenden' : 'Figur zeigen'}
          </button>
        </div>
        {showFig && (
          <>
            <FigureFrame>
              <MuscleFigure fills={fills} selected={quick ?? undefined} onSelect={(m) => setQuick(m)} className="w-full" />
            </FigureFrame>
            <MuscleQuick muscle={quick} onClose={() => setQuick(null)} />
          </>
        )}
      </div>
    );
  return (
    <section>
      <div className="mb-1 flex items-baseline justify-between">
        <h2 className="text-[calc(19px*var(--dt))] font-semibold tracking-tight">Wochenbilanz</h2>
        <span className="tnum text-[calc(12px*var(--dt))] text-muted">
          {reached} erreicht · {covered} geplant · {rows.length - reached - covered} offen
        </span>
      </div>
      <p className="mb-4 text-[calc(12px*var(--dt))] text-muted">Sätze pro Muskel in den letzten 7 Tagen plus die geplanten Einheiten – gemessen an deinem Wochenziel. Muskel in der Figur antippen für Erholung, letzte Übung und „Jetzt trainieren“.</p>
      <div className="card mb-3 flex flex-col gap-3 p-3">
        <FigureFrame>
          <MuscleFigure fills={fills} selected={quick ?? open ?? undefined} onSelect={(m) => setQuick(m)} className="w-full" />
        </FigureFrame>
        <MuscleQuick muscle={quick} onClose={() => setQuick(null)} />
        <div className="flex items-end justify-between gap-3 px-1">
          <div className="flex gap-5">
            <div>
              <div className="tnum text-[calc(24px*var(--dt))] font-semibold leading-none">{fmtNum(totDone, 0)}</div>
              <div className="text-[calc(11.5px*var(--dt))] text-muted">Sätze erledigt</div>
            </div>
            <div>
              <div className="tnum text-[calc(24px*var(--dt))] font-semibold leading-none text-accent">+{fmtNum(totPlanned, 0)}</div>
              <div className="text-[calc(11.5px*var(--dt))] text-muted">geplant{plan.sessions.length ? ` (${plan.sessions.map((p) => dayLbl(p.date)).join(', ')})` : ''}</div>
            </div>
          </div>
          <div className="flex flex-col gap-1 text-[calc(11px*var(--dt))] text-muted">
            <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-full bg-rec-green" /> Ziel erreicht</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-full bg-rec-yellow" /> mind. Hälfte</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-full bg-rec-orange" /> begonnen</span>
          </div>
        </div>
      </div>
      <div className="card flex flex-col gap-0.5 p-2">
        {rows.map((r) => {
          const max = Math.max(r.target, r.done + r.planned) || 1;
          const pct = (x: number) => `${(Math.min(x, max) / max) * 100}%`;
          const isOpen = open === r.m.id;
          return (
            <div key={r.m.id} id={`need-${r.m.id}`}>
              <button
                onClick={() => {
                  setOpen(isOpen ? null : r.m.id);
                  if (!isOpen) scrollToTopOf(`need-${r.m.id}`);
                }}
                className="flex w-full flex-col gap-1.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-raised"
                aria-expanded={isOpen}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[calc(13.5px*var(--dt))] font-medium">{r.m.label}</span>
                  <span className="tnum shrink-0 text-[calc(13px*var(--dt))]">
                    <span className="font-semibold text-rec-green">{fmtNum(r.done)}</span>
                    {r.planned > 0 && <span className="font-semibold text-accent"> +{fmtNum(r.planned)}</span>}
                    <span className="text-muted"> / {fmtNum(r.target)}</span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      'tnum text-[calc(11.5px*var(--dt))]',
                      r.status === 'reached' ? 'text-rec-green' : r.status === 'covered' ? 'text-accent' : 'text-muted',
                    )}
                  >
                    {r.status === 'reached'
                      ? 'Ziel erreicht ✓'
                      : r.status === 'covered'
                        ? `Abgedeckt: ${r.days.map((d) => dayLbl(d.date)).join(', ')}`
                        : `Fehlen noch ~${fmtNum(Math.ceil(r.gap))} Sätze`}
                  </span>
                </div>
                <div className="relative flex h-2.5 w-full overflow-hidden rounded-full bg-raised">
                  <span className="h-full bg-rec-green transition-all" style={{ width: pct(r.done) }} />
                  <span
                    className="h-full bg-accent/70 transition-all"
                    style={{ width: pct(Math.min(r.planned, Math.max(0, max - r.done))), backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 4px, rgb(255 255 255 / 0.18) 4px 7px)' }}
                  />
                  <span className="absolute inset-y-0 w-0.5 bg-fg/60" style={{ left: `calc(${(r.target / max) * 100}% - 1px)` }} title="Wochenziel" />
                </div>
              </button>
              {isOpen && (
                <div className="mx-2.5 mb-2 rounded-xl bg-raised px-3 py-2.5 text-[calc(12.5px*var(--dt))]">
                  <div className="tnum grid grid-cols-3 gap-2 text-center">
                    <div>
                      <div className="text-[calc(15px*var(--dt))] font-semibold text-rec-green">{fmtNum(r.done)}</div>
                      <div className="text-muted">erledigt</div>
                      <div className="text-[calc(11px*var(--dt))] text-muted/80">
                        {fmtNum(states[r.m.id].direct7)} direkt + {fmtNum(states[r.m.id].indirect7 * 2)} × ½
                      </div>
                    </div>
                    <div>
                      <div className="text-[calc(15px*var(--dt))] font-semibold text-accent">{fmtNum(r.planned)}</div>
                      <div className="text-muted">Prognose</div>
                    </div>
                    <div>
                      <div className="text-[calc(15px*var(--dt))] font-semibold">{fmtNum(r.target)}</div>
                      <div className="text-muted">Wochenziel</div>
                    </div>
                  </div>
                  {r.days.length > 0 && (
                    <ul className="mt-2 flex flex-col gap-0.5 text-muted">
                      {r.days.map((d) => (
                        <li key={d.date}>
                          {relDayLabel(d.date)}: <span className="text-fg/85">{d.label}</span> · {fmtNum(d.sets)} Sätze
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-muted">
                    {r.status === 'reached'
                      ? 'Wochenziel erreicht – der Plan setzt jetzt andere Schwerpunkte (der Zusatznutzen weiterer Sätze nimmt laut Studien ab; die genaue Grenze ist individuell).'
                      : r.status === 'covered'
                        ? 'Die geplanten Einheiten bringen den Muskel ins Ziel.'
                        : r.days.length
                          ? 'Trotz Plan bleibt eine Lücke – ein zusätzlicher Tag mit Zeit oder etwas mehr Zeit pro Einheit würde sie schließen. Sonst gleicht die App sie in der Folgewoche aus.'
                          : 'Aktuell keine Einheit mit diesem Muskel geplant – markiere einen weiteren Tag mit „Zeit“, dann plant die App ihn ein. Sonst wird er nächste Woche bevorzugt.'}
                  </p>
                </div>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-2.5 pb-1.5 pt-2 text-[calc(11px*var(--dt))] text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-full bg-rec-green" /> erledigt
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-full bg-accent/70" /> geplant
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-0.5 bg-fg/60" /> Wochenziel
          </span>
          <span>Antippen für Details</span>
        </div>
      </div>
    </section>
  );
}

/** Heute-Karte zum Wischen: links = nächster Tag, rechts = vorheriger Tag */
export function SwipeDays({ plan, day, onDay }: { plan: Plan; day: string; onDay: (d: string) => void }) {
  const today = dateKey();
  // auch zurück: bis zu 120 Tage in die Vergangenheit (gespeicherte Trainings), nach vorn das Planungsfenster
  const PAST = 120;
  const days = Array.from({ length: PAST + PLAN_DAYS }, (_, i) => addDays(today, i - PAST));
  const idx = Math.max(0, days.indexOf(day));
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  // Zeitpunkt des letzten Wischers: der direkt folgende Tipp (z. B. auf eine Übung) wird verworfen
  const swipedAt = useRef(0);
  const [dx, setDx] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const vel = useRef(new Velocity());
  const [curve, setCurve] = useState(() => spring({ response: 0.3 }));
  /** zurück in die Ruhelage federn, die Fingergeschwindigkeit wird übernommen */
  const settle = (v = 0, from = dx) => {
    setCurve(spring({ damping: Math.abs(v) > 300 ? 0.82 : 1, response: 0.3, velocity: from > 0 ? -v : v, distance: Math.max(1, Math.abs(from)) }));
    setDx(0);
  };
  const go = (i: number) => {
    if (i < 0 || i >= days.length || i === idx) return;
    setDir(i > idx ? 1 : -1);
    onDay(days[i]);
  };
  return (
    <div className="flex flex-col gap-3">
      <div
        className="touch-pan-y"
        onTouchStart={(e) => {
          if ((e.target as HTMLElement).closest('[data-noswipe]')) return;
          start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
          vel.current.reset(e.touches[0].clientX);
        }}
        onTouchMove={(e) => {
          if (!start.current) return;
          const ddx = e.touches[0].clientX - start.current.x;
          const ddy = e.touches[0].clientY - start.current.y;
          if (Math.abs(ddx) > Math.abs(ddy)) {
            vel.current.push(e.touches[0].clientX);
            // folgt dem Finger mit wachsendem Widerstand; am ersten/letzten Tag spürbar stärker
            const edge = (ddx > 0 && idx === 0) || (ddx < 0 && idx >= days.length - 1);
            setDx(rubberband(ddx, 360, edge ? 0.35 : 0.75));
          }
        }}
        onTouchEnd={(e) => {
          if (!start.current) return;
          const ddx = e.changedTouches[0].clientX - start.current.x;
          const ddy = e.changedTouches[0].clientY - start.current.y;
          start.current = null;
          const v = vel.current.get();
          settle(v);
          if (Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy)) swipedAt.current = Date.now();
          // weiterblättern nach Strecke – oder nach Schwung (projizierte Endposition)
          const horizontal = Math.abs(ddx) > Math.abs(ddy) * 1.3;
          const flick = Math.abs(ddx) > 20 && Math.sign(v) === Math.sign(ddx) && Math.abs(ddx + project(v)) > 140;
          if (horizontal && (Math.abs(ddx) > 60 || flick)) go(idx + (ddx < 0 ? 1 : -1));
        }}
        onTouchCancel={() => {
          start.current = null;
          settle();
        }}
        onClickCapture={(e) => {
          if (Date.now() - swipedAt.current < 400) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        <div className="relative">
          {/* Nächste Karte schaut rechts hinter der aktuellen hervor → zeigt, dass man wischen kann */}
          {idx < days.length - 1 && <NextPeek plan={plan} day={days[idx + 1]} onClick={() => go(idx + 1)} shift={dx} />}
          <div
            className="relative mr-[22px]"
            style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: start.current ? 'none' : springTransition(['transform'], curve) }}
          >
            {/* Höhe kommt nur aus dem Inhalt der sichtbaren Karte – der nächste Abschnitt rückt direkt nach */}
            <div key={day} className={dir > 0 ? 'animate-slide-in-r' : 'animate-slide-in-l'}>
              <DayHero plan={plan} day={day} onNext={onDay} />
            </div>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center gap-1.5">
        <button aria-label="Vorheriger Tag" disabled={idx === 0} onClick={() => go(idx - 1)} className="grid h-8 w-8 place-items-center rounded-full text-muted disabled:opacity-25">
          <ChevronRight size={16} className="rotate-180" />
        </button>
        <button
          onClick={() => go(PAST)}
          aria-label="Zu heute springen"
          className={cn('mr-1 h-7 rounded-full px-2.5 text-[calc(12px*var(--dt))] font-semibold transition', idx === PAST ? 'bg-fg/10 text-fg/70' : 'bg-accent text-bg shadow-[0_0_12px_rgb(var(--accent)/0.45)]')}
        >
          Heute
        </button>
        {days.slice(PAST).map((d, k) => {
          const i = PAST + k;
          const p = plan.sessions.find((x) => x.date === d);
          return (
            // Seitenpunkte: sichtbar klein, Tippfläche 44 pt hoch und ohne Lücke zum Nachbarn (page-controls.md)
            <button key={d} onClick={() => go(i)} aria-label={relDayLabel(d)} className="no-hit -mx-0.5 grid h-11 place-items-center px-1">
              <span className={cn('block h-2 rounded-full transition-all', i === idx ? 'w-6 bg-fg' : p ? 'w-2 bg-accent/70' : 'w-2 bg-line/20')} />
            </button>
          );
        })}
        <button aria-label="Nächster Tag" disabled={idx === days.length - 1} onClick={() => go(idx + 1)} className="grid h-8 w-8 place-items-center rounded-full text-muted disabled:opacity-25">
          <ChevronRight size={16} />
        </button>
      </div>
      <p className="-mt-2 text-center text-[calc(11px*var(--dt))] text-muted">{idx < PAST ? `${relDayLabel(day).split(',')[0]} · wischen für andere Tage` : 'Wischen für andere Tage – auch zurück'}</p>
    </div>
  );
}

/** Rand der nächsten Tageskarte rechts hinter der aktuellen (gleiche Optik, leicht kleiner und gedimmt) */
function NextPeek({ plan, day, onClick, shift }: { plan: Plan; day: string; onClick: () => void; shift: number }) {
  const s = useStore();
  const p = plan.sessions.find((x) => x.date === day && !x.rest);
  const rest = plan.restDays?.find((r) => r.date === day);
  const lead = p ? s.exercises.find((e) => e.id === p.exercises[0]?.exerciseId) : undefined;
  const img = lead ? exerciseImage(lead.id) : undefined;
  // beim Wischen nach links rückt die nächste Karte etwas nach vorn
  const pull = shift < 0 ? Math.min(1, -shift / 90) : 0;
  const curve = useMemo(() => spring({ response: 0.3 }), []);
  return (
    <button
      aria-label={`Nächster Tag: ${relDayLabel(day)}`}
      onClick={onClick}
      className={cn(
        'absolute bottom-6 right-0 top-6 w-[70%] overflow-hidden rounded-[26px] border',
        p ? 'border-line/[0.1] bg-[linear-gradient(160deg,rgb(var(--raised)),rgb(var(--surface)))]' : rest ? 'border-rest-strong/40 bg-[linear-gradient(160deg,rgb(var(--rest-bg)),rgb(var(--surface)))]' : 'border-line/[0.07] bg-surface',
      )}
      style={{ opacity: 0.7 + 0.25 * pull, transform: `translateX(${-pull * 10}px)`, transition: shift ? 'none' : springTransition(['transform', 'opacity'], curve) }}
    >
      {img && <img src={img} alt="" className="absolute -right-4 top-1/2 h-40 w-40 -translate-y-1/2 object-cover opacity-70" />}
      <span className="absolute inset-y-0 right-0 w-[18px] bg-gradient-to-l from-black/10 to-transparent" />
    </button>
  );
}

/** Erledigtes Training: befriedigende Abschlusskarte mit Ring, Fortschrittsbalken und Kennzahlen */
function DoneToday({ session, nextPlanned, onNext }: { session: Session; nextPlanned?: { date: string } | null; onNext: (d: string) => void }) {
  const s = useStore();
  const openSummary = useCompletion((c) => c.open);
  const st = useMemo(() => sessionStats(session, s.sessions, s.exercises), [session, s.sessions, s.exercises]);
  // Rekorde antippen → Liste mit Übung, Rekord und Vergleich zum letzten Mal
  const [prOpen, setPrOpen] = useState(false);
  const prCmp = useMemo(() => (prOpen ? exerciseComparison(session, s.sessions, s.exercises) : []), [prOpen, session, s.sessions, s.exercises]);
  const planned = st.plannedSets && st.plannedSets > 0 ? st.plannedSets : st.sets;
  const appeared = useAppeared();
  const ratio = !appeared ? 0 : planned ? Math.min(1, st.sets / planned) : 1;
  const week = sessionsThisWeek(s.sessions, session.date);
  const goal = Math.max(1, s.settings.sessionsPerWeek);
  const R = 30;
  const C = 2 * Math.PI * R;
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="relative grid h-[76px] w-[76px] shrink-0 place-items-center">
          <svg viewBox="0 0 76 76" className="absolute inset-0 -rotate-90 drop-shadow-[0_0_12px_rgba(61,220,151,0.5)]">
            <circle cx="38" cy="38" r={R} fill="none" stroke="rgb(var(--line) / 0.1)" strokeWidth="7" />
            <circle cx="38" cy="38" r={R} fill="none" stroke="rgb(var(--rec-green))" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ratio)} className="transition-[stroke-dashoffset] duration-1000" />
          </svg>
          <div className="grid h-9 w-9 place-items-center rounded-full bg-rec-green text-black shadow-[0_0_16px_rgba(61,220,151,0.6)]">
            <Check size={20} strokeWidth={3} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[calc(12px*var(--dt))] font-bold uppercase tracking-wider text-rec-green">{ratio >= 0.9 ? 'Geschafft' : 'Training beendet'}</div>
          <h2 className="truncate text-[calc(26px*var(--dt))] font-semibold leading-tight">{session.title.split(' (')[0]}</h2>
          <div className="tnum text-[calc(13px*var(--dt))] text-muted">
            {st.sets}/{planned} Sätze · {Math.round(ratio * 100)} %
          </div>
        </div>
      </div>
      <GlowProgress value={ratio} height={14} />
      <div className="grid grid-cols-3 gap-2">
        {[
          ['Dauer', fmtMin(st.durationMin)],
          st.volume > 0 ? ['Volumen', st.volume >= 1000 ? `${fmtNum(st.volume / 1000, 1)} t` : `${Math.round(st.volume)} kg`] : ['Wdh.', `${st.reps}`],
          ['Pausen', st.restMin != null ? `${Math.round(st.restMin)} min` : `${st.reps} Wdh.`],
        ].map(([l, v], i) => (
          <div key={l} className="rounded-2xl bg-fg/[0.05] px-3 py-2.5">
            <div className="text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-muted">{i === 2 && st.restMin == null ? 'Wdh.' : l}</div>
            <div className="tnum mt-0.5 text-[calc(17px*var(--dt))] font-semibold">{v}</div>
          </div>
        ))}
      </div>
      {(st.bestGain || (session.prs?.length ?? 0) > 0) && (
        <button
          onClick={() => ((session.prs?.length ?? 0) > 0 ? setPrOpen(true) : openSummary(session.id))}
          className={cn(
            'flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-[calc(13px*var(--dt))] transition active:scale-[0.99]',
            (session.prs?.length ?? 0) > 0 ? 'bg-gold/10 ring-1 ring-gold/30' : 'bg-rec-green/10 ring-1 ring-rec-green/20',
          )}
          data-testid="done-prs"
        >
          {(session.prs?.length ?? 0) > 0 ? <Trophy size={15} className="shrink-0 text-gold" /> : <TrendingUp size={15} className="shrink-0 text-rec-green" />}
          <span className={cn('min-w-0 flex-1', (session.prs?.length ?? 0) > 0 && 'gold-text font-semibold')}>
            {(session.prs?.length ?? 0) > 0
              ? `${session.prs!.length} neue${session.prs!.length === 1 ? 'r' : ''} Rekord${session.prs!.length === 1 ? '' : 'e'}`
              : `${st.bestGain!.name} +${fmtNum(st.bestGain!.pct, 1)} % stärker`}
          </span>
          <ChevronRight size={15} className="shrink-0 text-muted" />
        </button>
      )}
      <Sheet
        open={prOpen}
        onClose={() => setPrOpen(false)}
        title={`${session.prs?.length ?? 0} neue${(session.prs?.length ?? 0) === 1 ? 'r' : ''} Rekord${(session.prs?.length ?? 0) === 1 ? '' : 'e'}`}
        footer={
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              setPrOpen(false);
              openSummary(session.id);
            }}
          >
            Ganze Zusammenfassung
          </Button>
        }
      >
        <ul className="flex flex-col gap-2.5" data-testid="pr-list">
          {(session.prs ?? []).map((p) => {
            const i = p.indexOf(': ');
            const name = i > 0 ? p.slice(0, i) : p;
            const what = (i > 0 ? p.slice(i + 2) : '').replace('neues e1RM', 'neue geschätzte Maximalkraft');
            const c = prCmp.find((x) => x.name === name);
            return (
              <li key={p} className="flex items-start gap-3 rounded-2xl bg-gold/[0.07] px-3.5 py-3 ring-1 ring-gold/20">
                <span className="gold-bg grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#3a2a08]">
                  <Trophy size={17} strokeWidth={2.4} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[calc(14.5px*var(--dt))] font-semibold">{name}</div>
                  <div className="gold-text text-[calc(13px*var(--dt))] font-semibold">{what}</div>
                  {c && (
                    <div className="tnum mt-0.5 text-[calc(12px*var(--dt))] text-muted">
                      Heute bester Satz {c.weighted ? `${fmtNum(c.best.weight)} kg × ${c.best.reps}` : `${c.best.reps} Wdh.`}
                      {c.prevBest && ` · zuletzt ${c.weighted ? `${fmtNum(c.prevBest.weight)} kg × ${c.prevBest.reps}` : `${c.prevBest.reps} Wdh.`}`}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Sheet>
      <div className="flex flex-wrap gap-1.5">
        {st.muscles.slice(0, 6).map((m) => (
          <span key={m.muscle} className="rounded-full bg-rec-green/12 px-2.5 py-1 text-[calc(11.5px*var(--dt))] font-medium text-rec-green">
            ✓ {MUSCLE[m.muscle].short} <span className="tnum opacity-70">{fmtNum(m.sets)}</span>
          </span>
        ))}
      </div>
      <div>
        <div className="mb-1.5 flex justify-between text-[calc(12px*var(--dt))] text-muted">
          <span>Diese Woche</span>
          <span className="tnum">
            {week}/{goal} Einheiten
          </span>
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: Math.max(goal, week) }, (_, i) => (
            <span key={i} className={cn('h-2 flex-1 rounded-full', i < week ? 'bg-rec-green shadow-[0_0_8px_rgb(var(--rec-green)/0.5)]' : 'bg-fg/10')} />
          ))}
        </div>
      </div>
      <div className={cn('grid gap-2', nextPlanned ? 'grid-cols-2' : 'grid-cols-1')}>
        <Button variant="primary" className="min-w-0 gap-1 px-2 text-[calc(13.5px*var(--dt))]" onClick={() => openSummary(session.id)}>
          <span className="truncate">Zusammenfassung</span>
        </Button>
        {nextPlanned && (
          <Button variant="secondary" className="min-w-0 gap-1 px-2 text-[calc(13.5px*var(--dt))]" onClick={() => onNext(nextPlanned.date)}>
            <span className="truncate">
              Nächste:{' '}
              {(() => {
                const l = relDayLabel(nextPlanned.date).split(',')[0];
                return /^(Heute|Morgen|Übermorgen)$/.test(l) ? l : `${WEEKDAYS_SHORT[weekdayOf(nextPlanned.date)]} ${Number(nextPlanned.date.slice(8))}.${Number(nextPlanned.date.slice(5, 7))}.`;
              })()}
            </span>
            <ChevronRight size={15} className="-mr-1 shrink-0" />
          </Button>
        )}
      </div>
    </>
  );
}

/** Laufendes Training: Fortschritt + seit wann, wie lange noch, voraussichtliches Ende (aktualisiert sich alle 30 s) */
function ActiveTimingBar({ session }: { session: Session }) {
  const now = useNow(30_000);
  const sessions = useStore((s) => s.sessions);
  const settings = useStore((s) => s.settings);
  const exercises = useStore((s) => s.exercises);
  const t = sessionTiming(session, { sessions, settings, exercises }, now);
  return <GlowProgress value={t.progress} height={30} label={<span className="text-[calc(12px*var(--dt))]">{t.label}</span>} />;
}

/** Laufende Trainingsdauer (sekundengenau, eigene Komponente – nur sie aktualisiert sich jede Sekunde) */
function ElapsedClock({ since }: { since: number }) {
  const now = useNow(1000);
  const sec = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return <span className="tnum text-[calc(17px*var(--dt))] font-semibold">{h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`}</span>;
}
