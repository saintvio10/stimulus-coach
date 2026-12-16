import { lastSetsFor, setGoals } from './FocusProgress';
import { memoStore, without } from '../engine/memo';
import { confirmedRir } from '../engine/style';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExerciseVisual } from './ExerciseVisual';
import { BookOpen, Check, Link2, Minus, Pause, Play, Plus, SkipBack, SkipForward, Unlink2, X } from 'lucide-react';
import { ExerciseInfoSheet } from './ExerciseInfo';
import { GoalBanner } from './GoalBanner';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/store';
import type { Session } from '../lib/types';
import { adviseExercise, exposures, repGoal } from '../engine/progression';
import { ExerciseAnimation } from './ExerciseAnimation';
import { BodyMap, targetFills } from './BodyMap';
import { MUSCLE } from '../lib/muscles';
import { cn, fmtMin, fmtNum, loadHint, nextWeight, prevWeight } from '../lib/utils';
import { sessionTiming } from '../engine/timing';
import { beatInfo, exerciseVerdict, setFeedback } from '../engine/verdict';
import { unlockAudio } from './RestTimer';
import { restAfterSet, transitionRest } from '../engine/rest';
import { LiveAdjustBanner } from './LiveAdjustBanner';
import { setPR } from '../engine/prs';
import { BeatHint } from './BeatHint';
import { haptic, usePullToClose, useScrub, useSwipeAdjust } from '../lib/gestures';
import { RestRing } from './RestRing';
import { useFocusNav, usePRCelebration, useSetPopup } from '../lib/hooks';
import { GlowProgress, RepeatButton, SwipeDown } from './ui';
import { ladder } from '../engine/capacity';
import { FocusProgress } from './FocusProgress';
import { BusySheet } from './BusySheet';
import { withUndo } from '../lib/undo';
import { isOpenEx, nextExerciseAfter } from '../engine/current';

/** Vollbild-Fokusmodus: eine Übung, großer Timer, Satz erfassen, vor/zurück. */
export function FocusPlayer({ session, startUid, onClose }: { session: Session; startUid?: string; onClose: () => void }) {
  const s = useStore();
  const list = session.exercises.filter((e) => !e.skipped);
  const [idx, setIdx] = useState(() => Math.max(0, list.findIndex((e) => e.uid === startUid)));
  const [infoOpen, setInfoOpen] = useState(false);
  // nach „Gerät besetzt → andere Übung“: zur Zeile mit der neuen Übung springen (erledigte Sätze bleiben bei der alten)
  const [jumpUid, setJumpUid] = useState<string | null>(null);
  useEffect(() => {
    if (!jumpUid) return;
    const i = list.findIndex((e) => e.uid === jumpUid);
    if (i >= 0) {
      setIdx(i);
      setJumpUid(null);
    }
  }, [jumpUid, list]);
  const se = list[Math.min(idx, list.length - 1)];
  // die im Fokus angezeigte Übung ist „dran“ – der Pausen-Timer zeigt sie als Nächstes
  const seUid = se?.uid;
  const seOpen = !!se && isOpenEx(se);
  useEffect(() => {
    if (seUid && seOpen) useStore.getState().pickExercise(session.id, seUid);
  }, [seUid]); // eslint-disable-line react-hooks/exhaustive-deps
  const ex = s.exercises.find((e) => e.id === se?.exerciseId);
  const prior = useMemo(() => without(s.sessions, session.id), [s.sessions, session.id]);
  const advice = useMemo(
    () => (ex && se ? memoStore(() => adviseExercise(ex, prior, { settings: s.settings, checkIns: s.checkIns }, se.repMin, se.repMax, se.targetRir)) : null),
    [ex, se, prior, s.settings, s.checkIns],
  );
  const setIndex = se ? se.sets.findIndex((x) => !x.done) : -1;
  const cur = se && setIndex >= 0 ? se.sets[setIndex] : null;
  const rec = se?.recWeight ?? advice?.weight ?? null;
  const lastW = se?.lastWeight ?? advice?.lastWeight ?? null;

  const [busy, setBusy] = useState(false);
  // App-Navigation: Schließen über stabile Referenz; ausblenden nur, wenn der Fokusmodus wirklich zugeht
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    useFocusNav.getState().setClose(() => closeRef.current());
    return () => {
      useFocusNav.getState().set(false);
      useFocusNav.getState().setClose(null);
    };
  }, []);
  const [fbUid, setFbUid] = useState<string | null>(null);
  const [hideStart, setHideStart] = useState(false);
  // nach unten wischen schließt den Fokusmodus (nicht während Feedback/„Gerät besetzt“ offen sind)
  const pullRef = usePullToClose<HTMLDivElement>(() => closeRef.current(), { disabled: !!fbUid || busy });
  // Eingabe für den aktuellen Satz
  const [w, setW] = useState<number | null>(null);
  const [noWeight, setNoWeight] = useState(false);
  const [reps, setReps] = useState<number>(10);
  const [repsR, setRepsR] = useState<number>(10);
  const [rir, setRirRaw] = useState<number>(1);
  // RIR aktiv gewählt? (sonst gilt der vorausgefüllte Wert als „unbekannt“ – wichtig für die Stilerkennung)
  const [rirTouched, setRirTouched] = useState(false);
  // Muskelversagen (MV) – Vorauswahl laut Einstellung, solange nicht aktiv gewählt
  const [fail, setFail] = useState(false);
  const [rirAll, setRirAll] = useState(false);
  const setRir = (r: number) => {
    setRirRaw(r);
    setFail(false);
    setRirTouched(true);
  };
  const setMv = () => {
    setRirRaw(0);
    setFail(true);
    setRirTouched(true);
  };
  // Werte des aktuellen Satzes übernehmen – beim Satzwechsel UND wenn der Satz woanders geändert wurde (z. B. in der Liste)
  useEffect(() => {
    if (!se) return;
    const lastDone = [...se.sets].reverse().find((x) => x.done);
    setW(cur?.weight ?? lastDone?.weight ?? rec ?? null);
    // Vorbelegung = Satzziel (passt sich der heutigen Leistung an); selbst geänderte Werte bleiben
    const lexp = ex ? memoStore(() => exposures(ex.id, prior)[0]) : undefined;
    const le = lexp?.sets[setIndex];
    const goal =
      cur && ex
        ? repGoal({ k: setIndex, w: cur.weight ?? lastDone?.weight ?? rec ?? null, repMin: se.repMin, repMax: se.repMax, targetRir: se.targetRir, today: se.sets, last: le ? { w: le.weight ?? 0, r: le.reps ?? 0, rir: confirmedRir(le, lexp?.targetRir ?? se.targetRir) } : null, capacity: advice?.capacity, repTarget: advice?.repTarget })
        : null;
    const prefilled = cur?.reps == null || cur.reps === advice?.repTarget;
    setReps(cur?.repsL ?? (prefilled && goal != null ? goal : cur?.reps) ?? advice?.repTarget ?? se.repMin);
    setRepsR(cur?.repsR ?? (prefilled && goal != null ? goal : cur?.reps) ?? advice?.repTarget ?? se.repMin);
    const mvDefault = s.settings.defaultMv !== false && !cur?.rirSet;
    setFail(!!cur?.failure || mvDefault);
    setRirRaw(cur?.failure || mvDefault ? 0 : cur?.rir ?? se.targetRir);
    setRirTouched(!!cur?.rirSet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [se?.uid, setIndex, cur?.id, cur?.weight, cur?.reps, cur?.repsL, cur?.repsR, cur?.rir, cur?.rirSet, cur?.failure]);

  // Satz-Stoppuhr (pausierbar)
  const [now, setNow] = useState(Date.now());
  // Satzzeit läuft erst, wenn du „Satz starten“ tippst – eine etwas längere Pause zählt so nicht als Satzzeit
  const [watch, setWatch] = useState<{ start: number; acc: number; running: boolean }>({ start: Date.now(), acc: 0, running: false });
  const [restEndedAt, setRestEndedAt] = useState<number | null>(null);
  const wasResting = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setWatch({ start: Date.now(), acc: 0, running: false });
    setHideStart(false);
  }, [se?.uid, setIndex]);
  // Ziel für diesen Satz: was schlägt das letzte Mal? (nur neu berechnen, wenn sich Satz/Gewicht ändern)
  const beat = useMemo(
    () => (ex && se && setIndex >= 0 ? beatInfo(ex, setIndex, prior, s.sessions, session, w ?? 0) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ex, se?.uid, setIndex, prior, s.sessions, session.id, w],
  );
  const restSwipe = useSwipeAdjust<HTMLDivElement>((d) => s.adjustTimer(d), { step: 15, disabled: !(s.timer && (s.timer.pausedLeft ?? (s.timer.endsAt - Date.now()) / 1000) > 0) });
  const timerNow = s.timer;
  const restingNow = !!timerNow && (timerNow.pausedLeft ?? (timerNow.endsAt - now) / 1000) > 0;
  useEffect(() => {
    // Ende der Satzpause merken (der Pausen-Timer selbst verschwindet kurz danach)
    if (wasResting.current && !restingNow) setRestEndedAt(timerNow?.endsAt ?? Date.now());
    if (restingNow) setRestEndedAt(null);
    wasResting.current = restingNow;
  }, [restingNow]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!se || !ex) return null;
  const timer = s.timer;
  const resting = !!timer && (timer.pausedLeft ?? (timer.endsAt - now) / 1000) > 0;
  const restLeft = timer ? (timer.pausedLeft ?? (timer.endsAt - now) / 1000) : 0;
  const elapsed = (watch.acc + (watch.running ? now - watch.start : 0)) / 1000;
  const shown = resting ? restLeft : elapsed;
  const awaiting = !resting && !watch.running && watch.acc === 0 && !!cur;
  const startSet = () => {
    unlockAudio();
    setRestEndedAt(null);
    setWatch({ start: Date.now(), acc: 0, running: true });
  };
  const over = restEndedAt ? Math.max(0, (now - restEndedAt) / 1000) : 0;
  const paused = resting ? timer?.pausedLeft != null : !watch.running;
  const mm = String(Math.floor(Math.max(0, shown) / 60)).padStart(2, '0');
  const ss = String(Math.floor(Math.max(0, shown) % 60)).padStart(2, '0');
  const totalSets = list.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = list.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const progress = totalSets ? doneSets / totalSets : 0;
  // gleiche Berechnung wie die Übersicht (Restzeit mit gelernten Satz-/Wechselzeiten, voraussichtliches Ende)
  const timing = sessionTiming(session, s, now);

  const togglePause = () => {
    unlockAudio();
    if (resting) {
      if (timer?.pausedLeft != null) s.resumeTimer();
      else s.pauseTimer();
      return;
    }
    if (awaiting) return startSet();
    setWatch((x) => (x.running ? { ...x, acc: x.acc + (Date.now() - x.start), running: false } : { start: Date.now(), acc: x.acc, running: true }));
  };
  const completeSet = () => {
    if (!cur) return;
    if (ex.equipment !== 'bodyweight' && (w == null || !(w > 0))) {
      setNoWeight(true);
      return;
    }
    const uni = !!ex.unilateral;
    if (!(reps > 0) || (uni && !(repsR > 0))) return;
    const effReps = uni ? Math.min(reps, repsR) : reps;
    setNoWeight(false);
    unlockAudio();
    const doneRir = fail ? 0 : rir;
    const pr = memoStore(() => setPR(s.sessions, session, ex, { id: cur.id, w: w ?? 0, reps: effReps, rir: doneRir }));
    if (pr) setTimeout(() => usePRCelebration.getState().show({ title: pr.title, sub: pr.sub, exercise: ex.name }), 150);
    else {
      const fb = setFeedback(ex, se, setIndex, { w: w ?? 0, reps: effReps, rir: doneRir }, prior, advice?.repTarget ?? se.repMin);
      useSetPopup.getState().show({ ...fb, exercise: ex.name, set: setIndex + 1 });
    }
    haptic(pr ? [20, 30, 20] : 14);
    s.setWeightFrom(session.id, se.uid, cur.id, w);
    s.updateSet(session.id, se.uid, cur.id, { done: true, weight: w, reps: effReps, ...(uni ? { repsL: reps, repsR, sides: ex.linkSides === false ? ('split' as const) : ('linked' as const) } : {}), rir: doneRir, rirSet: rirTouched, failure: fail, goal: setGoals(se, advice, lastSetsFor(ex.id, prior))[setIndex]?.goal });
    const last = setIndex === se.sets.length - 1;
    // Pause: nur aktiv gewähltes Versagen verlängert (die Vorauswahl ist keine Angabe)
    const rest = restAfterSet(se, effReps, rirTouched ? doneRir : se.targetRir, rirTouched && fail, { compound: ex.compound, weight: w });
    if (last) {
      // von vorne suchen: eine vorher ausgelassene (besetzte) Übung kommt direkt danach wieder dran
      const nextSe = nextExerciseAfter(session, se.uid, cur.id);
      const nextEx = nextSe ? s.exercises.find((e) => e.id === nextSe.exerciseId) : undefined;
      if (nextSe && nextEx) s.startTimer(Math.max(rest.sec, transitionRest(se.restSec, nextSe.restSec)), `Wechsel zu ${nextEx.name}`);
      else if (!session.exercises.some((e) => !e.skipped && e.sets.some((x) => !x.done && x.id !== cur.id))) s.stopTimer();
    } else s.startTimer(rest.sec, `${ex.name} · Satz ${setIndex + 2}${rest.note ? ` · ${rest.note}` : ''}`);
    // Nach der letzten Übung-Satz: erst Feedback zum Gewicht, dann weiter zur nächsten Übung
    if (last) setTimeout(() => setFbUid(se.uid), 350);
  };
  // Gewichtsstufen des Geräts rund um das aktuelle Gewicht – beim Antippen der Zahl direkt wählbar
  const weightChoices = (() => {
    const all = ladder(w ?? rec ?? 0, ex, s.settings, 8);
    const c = w ?? rec ?? 0;
    const i = all.findIndex((x) => x >= c - 1e-6);
    const at = i < 0 ? all.length - 1 : i;
    return all.slice(Math.max(0, at - 6), at + 7);
  })();
  const stepW = (dir: 1 | -1) => {
    const base = w ?? rec ?? 0;
    setW(dir > 0 ? nextWeight(base, ex, s.settings) : prevWeight(base, ex, s.settings));
  };
  const muscles = Object.entries(ex.muscles).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  // Einseitig: links/rechts verknüpft (Standard) oder getrennt
  const linked = ex.linkSides !== false;
  const setL = (v: number) => {
    setReps(v);
    if (linked) setRepsR(v);
  };
  const setR = (v: number) => {
    setRepsR(v);
    if (linked) setReps(v);
  };
  const fills = targetFills(ex.muscles);

  return createPortal(
    <div
      ref={pullRef}
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-bg text-fg"
      role="dialog"
      aria-modal="true"
      aria-label="Fokusmodus"
      onScroll={(e) => {
        const el = e.currentTarget;
        const atBottom = el.scrollTop > 40 && el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
        if (atBottom !== useFocusNav.getState().show) useFocusNav.getState().set(atBottom);
      }}
    >
      <div className="mx-auto flex min-h-full max-w-lg flex-col gap-4 px-5 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] pt-[calc(env(safe-area-inset-top,0px)+6px)]">
        {/* Griff: nach unten wischen zum Schließen */}
        <div className="-mb-2 flex justify-center" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-fg/25" />
        </div>
        <div className="flex items-center justify-between">
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full bg-fg/10" aria-label="Fokusmodus schließen">
            <X size={18} />
          </button>
          <div className="mx-3 flex-1">
            <GlowProgress
              value={progress}
              height={30}
              onDark
              label={<span className="text-[calc(12px*var(--dt))]">{timing.label}</span>}
            />
          </div>
        </div>

        {/* Medienfläche */}
        <div className="relative h-[34vh] max-h-[360px] min-h-[200px] w-full shrink-0 overflow-hidden rounded-[28px] bg-[rgb(var(--img-bg))]" style={{ viewTransitionName: 'ex-media' }}>
          <ExerciseVisual ex={ex} dark />
          <div className="absolute right-3 top-3 flex gap-1 rounded-2xl bg-bg/40 p-1.5 backdrop-blur">
            <BodyMap side="front" colors={{}} fills={fills} className="h-20 w-9" />
            <BodyMap side="back" colors={{}} fills={fills} className="h-20 w-9" />
          </div>
          <div className="absolute bottom-3 left-3 right-28 flex flex-wrap gap-1">
            {muscles.map(([m, c]) => (
              <span key={m} className={cn('rounded-full px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium backdrop-blur', (c ?? 0) >= 0.75 ? 'bg-[rgb(var(--hl)/0.25)] text-[rgb(var(--hl))]' : 'bg-fg/10 text-fg/70')}>
                {MUSCLE[m as keyof typeof MUSCLE].short}
              </span>
            ))}
          </div>
        </div>

        <div>
          {awaiting ? (
            <div className="flex items-baseline gap-3">
              <div className="tnum text-[calc(44px*var(--dt))] font-bold leading-none tracking-tight text-fg/60">00:00</div>
              <button onClick={startSet} className="no-hit -my-3.5 py-3.5 text-[calc(12px*var(--dt))] font-semibold uppercase tracking-[0.12em] text-rec-green">
                {restEndedAt ? `Pause vorbei · +${Math.floor(over / 60)}:${String(Math.floor(over % 60)).padStart(2, '0')}` : 'Bereit'} · Starten
              </button>
            </div>
          ) : resting && timer ? (
            <div ref={restSwipe.ref} className="flex items-center gap-4" style={{ touchAction: 'pan-y', ...restSwipe.style }} data-testid="focus-rest">
              <RestRing frac={restLeft / Math.max(1, timer.total)} left={restLeft} size={104} stroke={8}>
                <span className="tnum text-[calc(26px*var(--dt))] font-bold leading-none tracking-tight">
                  {mm}:{ss}
                </span>
              </RestRing>
              <div className="min-w-0 flex-1">
                <div className="text-[calc(12px*var(--dt))] font-semibold uppercase tracking-[0.12em] text-accent">{paused ? 'Pause angehalten' : 'Satzpause'}</div>
                <div className="mt-1 text-[calc(12px*var(--dt))] text-fg/60">← −15 s · wischen · +15 s →</div>
                {restSwipe.sum !== 0 && (
                  <div className={cn('mt-1 animate-fade-up text-[calc(15px*var(--dt))] font-bold', restSwipe.sum > 0 ? 'text-[rgb(var(--accent))]' : 'text-rec-orange')} data-testid="focus-rest-delta">
                    {restSwipe.sum > 0 ? '+' : '−'}
                    {Math.abs(restSwipe.sum)} s
                  </div>
                )}
              </div>
              <button onClick={togglePause} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fg/10" aria-label={paused ? 'Fortsetzen' : 'Anhalten'}>
                {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
              </button>
            </div>
          ) : (
            <div className="flex items-baseline gap-3">
              <div className="tnum text-[calc(44px*var(--dt))] font-bold leading-none tracking-tight">
                {mm}:{ss}
              </div>
              <span className={cn('text-[calc(12px*var(--dt))] font-semibold uppercase tracking-[0.12em]', resting ? 'text-accent' : 'text-fg/60')}>
                {resting ? (paused ? 'Pause angehalten' : 'Satzpause') : paused ? 'angehalten' : 'Satzzeit'}
              </span>
              <button onClick={togglePause} className="ml-auto grid h-10 w-10 shrink-0 place-items-center self-center rounded-full bg-fg/10" aria-label={paused ? 'Fortsetzen' : 'Anhalten'}>
                {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
              </button>
            </div>
          )}
          <button onClick={() => setInfoOpen(true)} className="mt-2 flex w-full items-start gap-2 text-left" aria-label={`Ausführung: ${ex.name}`} data-testid="focus-howto">
            <span className="min-w-0 flex-1 text-[calc(22px*var(--dt))] font-semibold leading-tight">{ex.name}</span>
            <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-fg/10 px-2.5 py-1 text-[calc(12px*var(--dt))] font-semibold text-fg/80">
              <BookOpen size={13} /> Ausführung
            </span>
          </button>
          {infoOpen && <ExerciseInfoSheet ex={ex} onClose={() => setInfoOpen(false)} top />}
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[calc(12px*var(--dt))] font-semibold uppercase tracking-[0.12em] text-fg/60">
              <button disabled={idx === 0} onClick={() => setIdx(idx - 1)} className="no-hit -m-2 grid h-11 w-11 place-items-center text-fg disabled:opacity-25" aria-label="Vorherige Übung">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-fg/10">
                  <SkipBack size={12} fill="currentColor" />
                </span>
              </button>
              Übung {idx + 1}/{list.length}
              <button disabled={idx >= list.length - 1} onClick={() => setIdx(idx + 1)} className="no-hit -m-2 grid h-11 w-11 place-items-center text-fg disabled:opacity-25" aria-label="Nächste Übung">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-fg/10">
                  <SkipForward size={12} fill="currentColor" />
                </span>
              </button>
              <span className="ml-1">· {cur ? `Satz ${setIndex + 1}/${se.sets.length}` : 'fertig'}</span>
            </span>
            {cur && (
              <button onClick={() => setBusy(true)} className="no-hit -my-2.5 shrink-0 py-2.5 text-[calc(12px*var(--dt))] font-medium text-fg/80">
                <span className="block rounded-full bg-fg/10 px-3 py-1">Gerät besetzt</span>
              </button>
            )}
          </div>
        </div>

        {/* Ziel je Satz & Vergleich mit dem letzten Mal */}
        <FocusProgress
          part="goal"
          ex={ex}
          se={se}
          sessionId={session.id}
          sessions={s.sessions}
          advice={advice}
          onEditSet={(k) => {
            // erledigten Satz korrigieren: wieder öffnen – die Werte erscheinen oben zum Ändern
            const st = se.sets[k];
            if (st?.done) s.updateSet(session.id, se.uid, st.id, { done: false });
          }}
        />
        {advice?.increaseRule && <div className="-mt-2 px-1 text-[calc(12px*var(--dt))] text-fg/60">Erhöhen: {advice.increaseRule}</div>}
        {(se.adviceType ?? advice?.type) === 'increase' && lastW != null && rec != null && rec > lastW && !se.decision && setIndex === 0 && (
          <div className="flex flex-col gap-2.5 rounded-[20px] border border-rec-green/30 bg-rec-green/10 p-3.5">
            <div className="tnum text-[calc(15px*var(--dt))] font-semibold">
              ↑ Zeit für mehr Gewicht: {fmtNum(lastW)} → {fmtNum(rec)} kg
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button className="h-10 rounded-full bg-fg text-[calc(13.5px*var(--dt))] font-semibold text-bg" onClick={() => s.patchExercise(session.id, se.uid, { decision: 'accepted' })}>
                Übernehmen
              </button>
              <button
                className="h-10 rounded-full bg-fg/10 text-[calc(13.5px*var(--dt))] font-semibold"
                onClick={() => {
                  if (cur) s.setWeightFrom(session.id, se.uid, cur.id, lastW);
                  setW(lastW);
                  s.patchExercise(session.id, se.uid, { decision: 'declined' });
                }}
              >
                Bei {fmtNum(lastW)} kg bleiben
              </button>
            </div>
          </div>
        )}

        {/* Satz erfassen */}
        {cur ? (
          <div className="flex flex-col gap-3 rounded-[24px] bg-fg/[0.06] p-4">
            <GoalBanner ex={ex} se={se} advice={advice} prior={prior} dark />
            {ex.unilateral ? (
              <>
                <Stepper label={ex.equipment === 'bodyweight' ? 'Zusatzgewicht' : 'Gewicht'} hint={loadHint(ex) || undefined} value={w == null || (ex.equipment === 'bodyweight' && !w) ? (ex.equipment === 'bodyweight' ? 'ohne' : '–') : `${fmtNum(w)} kg`} onMinus={() => stepW(-1)} onPlus={() => stepW(1)} edit={{ value: w, onSet: setW }} choices={ex.equipment === 'bodyweight' ? undefined : weightChoices} />
                <div className="relative grid grid-cols-2 gap-3">
                  <Stepper label="Links · Wdh." value={String(reps)} onMinus={() => setL(Math.max(0, reps - 1))} onPlus={() => setL(reps + 1)} />
                  <Stepper label="Rechts · Wdh." value={String(repsR)} onMinus={() => setR(Math.max(0, repsR - 1))} onPlus={() => setR(repsR + 1)} />
                  <button
                    onClick={() => {
                      s.mutate((d) => void (d.exercises.find((x) => x.id === ex.id)!.linkSides = !linked));
                      if (!linked) setRepsR(reps);
                    }}
                    className={cn('absolute left-1/2 top-1/2 grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full ring-4 ring-bg', linked ? 'bg-accent text-on-accent' : 'bg-fg/15 text-fg/70')}
                    aria-label={linked ? 'Links/Rechts getrennt eintragen' : 'Links/Rechts verknüpfen'}
                  >
                    {linked ? <Link2 size={15} /> : <Unlink2 size={15} />}
                  </button>
                </div>
                <p className="-mt-1 text-center text-[calc(11.5px*var(--dt))] text-fg/60">
                  {linked ? 'Verknüpft: beide Seiten gleich – 🔗 tippen, um sie einzeln einzustellen.' : 'Getrennt: Seiten einzeln. Für die Progression zählt der schwächere Arm.'}
                </p>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Stepper label={ex.equipment === 'bodyweight' ? 'Zusatzgewicht' : 'Gewicht'} hint={loadHint(ex) || undefined} value={w == null || (ex.equipment === 'bodyweight' && !w) ? (ex.equipment === 'bodyweight' ? 'ohne' : '–') : `${fmtNum(w)} kg`} onMinus={() => stepW(-1)} onPlus={() => stepW(1)} edit={{ value: w, onSet: setW }} choices={ex.equipment === 'bodyweight' ? undefined : weightChoices} />
                <Stepper label="Wiederholungen" value={String(reps)} onMinus={() => setReps(Math.max(0, reps - 1))} onPlus={() => setReps(reps + 1)} />
              </div>
            )}
            {beat && <BeatHint dark info={beat} reps={ex.unilateral ? Math.min(reps, repsR) : reps} />}
            {(() => {
              // Hick: statt 6 gleichwertiger Knöpfe nur Ziel ±1 (Ziel vorgewählt) + MV; alle Werte über „…“
              const base = Math.max(0, Math.min(4, se.targetRir));
              const near = [base - 1, base, base + 1].filter((x) => x >= 0 && x <= 4);
              const shown = rirAll ? [0, 1, 2, 3, 4] : [...new Set([...near, ...(fail ? [] : [rir])])].sort((a, b) => a - b);
              return (
                <div className="flex items-center gap-2" data-testid="rir-picker">
                  <span className="w-10 text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">RIR</span>
                  <div className="flex flex-1 gap-1">
                    {shown.map((r) => (
                      <button
                        key={r}
                        onClick={() => setRir(r)}
                        aria-pressed={!fail && rir === r}
                        className={cn('h-9 flex-1 rounded-xl text-[calc(14px*var(--dt))] font-semibold', !fail && rir === r ? 'bg-fg text-bg' : 'bg-fg/[0.07] text-fg/70', r === se.targetRir && !(rir === r && !fail) && 'ring-1 ring-fg/25')}
                      >
                        {r}
                        {r === se.targetRir && <span className="ml-0.5 text-[calc(11px*var(--dt))] font-medium opacity-80">Ziel</span>}
                      </button>
                    ))}
                    <button onClick={setMv} aria-pressed={fail} aria-label="Muskelversagen" className={cn('h-9 flex-1 rounded-xl text-[calc(13px*var(--dt))] font-semibold', fail ? 'bg-rec-red/15 text-rec-red ring-1 ring-rec-red/50' : 'bg-fg/[0.07] text-fg/80')}>
                      MV
                    </button>
                    {!rirAll && (
                      <button onClick={() => setRirAll(true)} aria-label="Alle RIR-Werte zeigen" className="h-9 w-9 rounded-xl bg-fg/[0.07] text-[calc(14px*var(--dt))] font-semibold text-fg/60">
                        …
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
            <LiveAdjustBanner sessionId={session.id} se={se} ex={ex} dark onApplied={(nw) => setW(nw)} />
            {noWeight && <p className="text-center text-[calc(13px*var(--dt))] font-medium text-rec-red">Bitte zuerst ein Gewicht einstellen (mit + oder −).</p>}
            <button onClick={completeSet} className="flex h-14 items-center justify-center gap-2 rounded-full bg-fg text-[calc(16px*var(--dt))] font-semibold text-bg active:scale-[0.98]">
              <Check size={18} /> Satz {setIndex + 1} erledigt
            </button>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-[calc(13px*var(--dt))] font-medium text-fg/60">
              <button onClick={() => s.addSet(session.id, se.uid)}>+ Satz</button>
              {se.sets.length > 1 && (
                <button
                  onClick={() => {
                    const last = [...se.sets].reverse().find((x) => !x.done);
                    if (last) withUndo('Satz entfernt', ['sessions'], () => s.removeSet(session.id, se.uid, last.id));
                  }}
                >
                  − Satz entfernen
                </button>
              )}
              {setIndex > 0 && (
                <button
                  onClick={() => {
                    withUndo('Übung beendet', ['sessions'], () => se.sets.filter((x) => !x.done).forEach((x) => s.removeSet(session.id, se.uid, x.id)));
                    if (idx < list.length - 1) setIdx(idx + 1);
                  }}
                >
                  Übung hier beenden
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="rounded-[24px] bg-rec-green/10 p-4 text-[calc(14px*var(--dt))] text-rec-green">
              Übung abgeschlossen.{idx < list.length - 1 ? ' Weiter zur nächsten Übung.' : ' Letzte Übung – beende das Training in der Übersicht.'}
            </div>
            <button onClick={() => s.addSet(session.id, se.uid)} className="h-12 rounded-full bg-fg/[0.08] text-[calc(14px*var(--dt))] font-semibold text-fg active:scale-[0.99]" data-testid="focus-add-set">
              + Noch ein Satz – es geht noch
            </button>
            {(() => {
              const v = exerciseVerdict(ex, se, session, s.sessions, { settings: s.settings, checkIns: s.checkIns });
              return v ? (
                <div className="rounded-[24px] bg-fg/[0.06] p-4 text-[calc(13.5px*var(--dt))]">
                  <div className="text-[calc(15px*var(--dt))] font-semibold">{v.title}</div>
                  <ul className="mt-1.5 flex flex-col gap-1 text-fg/75">
                    {v.points.map((pt) => (
                      <li key={pt}>· {pt}</li>
                    ))}
                  </ul>
                  <div className="mt-2 font-semibold">{v.next}</div>
                </div>
              ) : null;
            })()}
          </div>
        )}

        {/* Verlauf: Volumen & Sätze, heute vs. frühere Einheiten */}
        <FocusProgress part="history" ex={ex} se={se} sessionId={session.id} sessions={s.sessions} advice={advice} />

        {busy && <BusySheet open session={session} se={se} onClose={() => setBusy(false)} onDone={(nu) => nu && setJumpUid(nu)} />}

        {/* Schwebender Start-Knopf: groß, mittig über allem */}
        {awaiting && !hideStart && !fbUid && !busy && (
          <div className="fixed inset-0 z-[65] flex flex-col items-center justify-center gap-4 bg-black/55 backdrop-blur-[3px]" onClick={() => setHideStart(true)}>
            <div className="relative grid place-items-center">
              {restEndedAt && <span className="absolute h-44 w-44 animate-ping rounded-full bg-rec-green/40" />}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  startSet();
                }}
                className="relative flex h-44 w-44 flex-col items-center justify-center gap-1.5 rounded-full bg-rec-green text-black shadow-[0_0_60px_rgba(61,220,151,0.6)] active:scale-95"
                aria-label="Satz starten"
              >
                <Play size={44} fill="currentColor" />
                <span className="text-[calc(18px*var(--dt))] font-bold">{restEndedAt ? 'Los!' : 'Satz starten'}</span>
                <span className="text-[calc(12.5px*var(--dt))] font-semibold opacity-70">
                  {ex.name.length > 18 ? `Satz ${setIndex + 1}/${se.sets.length}` : `${ex.name.split(' ')[0]} · ${setIndex + 1}/${se.sets.length}`}
                </span>
              </button>
            </div>
            {restEndedAt ? (
              <div className="tnum rounded-full bg-fg/10 px-3.5 py-1.5 text-[calc(14px*var(--dt))] font-semibold text-fg/85">
                Pause vorbei · +{Math.floor(over / 60)}:{String(Math.floor(over % 60)).padStart(2, '0')}
              </div>
            ) : (
              <div className="max-w-[260px] text-center text-[calc(13px*var(--dt))] text-fg/60">{ex.name}</div>
            )}
            <span className="text-[calc(12px*var(--dt))] text-fg/60">Daneben tippen zum Ausblenden</span>
          </div>
        )}

        {/* Feedback nach jeder Übung */}
        {fbUid && (() => {
          const fse = session.exercises.find((x) => x.uid === fbUid);
          const fex = fse && s.exercises.find((x) => x.id === fse.exerciseId);
          if (!fse || !fex) return null;
          const doneS = fse.sets.filter((x) => x.done);
          const close = (v?: 'easy' | 'ok' | 'hard') => {
            if (v) s.patchExercise(session.id, fse.uid, { feedback: v });
            setFbUid(null);
            const pos = list.findIndex((x) => x.uid === fse.uid);
            const openLeft = session.exercises.some((e) => !e.skipped && e.sets.some((x) => !x.done));
            // Training komplett → Fokusmodus schließen, die Trainingsseite bietet dann „Training beenden“ an
            if (!openLeft) onClose();
            else {
              const nxt = nextExerciseAfter(useStore.getState().sessions.find((x) => x.id === session.id) ?? session, fse.uid);
              const ni = nxt ? list.findIndex((x) => x.uid === nxt.uid) : -1;
              if (ni >= 0) setIdx(ni);
              else if (pos >= 0 && pos < list.length - 1) setIdx(pos + 1);
            }
          };
          const v = exerciseVerdict(fex, fse, session, s.sessions, { settings: s.settings, checkIns: s.checkIns });
          const toneCls = { good: 'text-rec-green', mixed: 'text-rec-yellow', light: 'text-accent', heavy: 'text-rec-orange' };
          return (
            <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] backdrop-blur-sm" role="dialog" aria-label="Feedback zur Übung">
              <SwipeDown onClose={() => close()} className="w-full max-w-lg">
              <div className="w-full animate-sheet-up rounded-[28px] bg-surface p-5 ring-1 ring-line/10">
                <div className="mx-auto -mt-2 mb-2 h-[5px] w-9 rounded-full bg-line/25" aria-hidden />
                <div className="text-[calc(12px*var(--dt))] font-semibold uppercase tracking-[0.12em] text-rec-green">Übung geschafft</div>
                <div className="mt-1 text-[calc(20px*var(--dt))] font-semibold leading-tight">{fex.name}</div>
                <div className="tnum mt-1 text-[calc(13px*var(--dt))] text-fg/65">
                  {doneS.map((x, k) => {
                    const r = x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0;
                    return (
                      <span key={x.id}>
                        {k > 0 && ' · '}
                        <span className={cn(r >= fse.repMax && 'font-semibold text-rec-green')}>{`${fmtNum(x.weight ?? 0)}×${r}`}</span>
                      </span>
                    );
                  })}{' '}
                  · Ziel {fse.repMin}–{fse.repMax} Wdh.
                </div>
                {v && (
                  <>
                    <div className={cn('mt-4 text-[calc(18px*var(--dt))] font-bold', toneCls[v.tone])}>{v.title}</div>
                    <ul className="mt-2 flex flex-col gap-1.5 text-[calc(13.5px*var(--dt))] text-fg/80">
                      {v.points.map((pt) => (
                        <li key={pt} className="flex gap-2">
                          <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-fg/40" />
                          {pt}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 rounded-2xl bg-fg/[0.06] px-3.5 py-3 text-[calc(14px*var(--dt))] font-semibold">{v.next}</div>
                  </>
                )}
                <button
                  onClick={() => {
                    // weniger Sätze geplant (z. B. wenig Zeit), aber es geht noch → Satz anhängen und bei der Übung bleiben
                    s.addSet(session.id, fse.uid);
                    setFbUid(null);
                    const pos = list.findIndex((x) => x.uid === fse.uid);
                    if (pos >= 0) setIdx(pos);
                  }}
                  className="mt-4 h-11 w-full rounded-full bg-fg/[0.08] text-[calc(14px*var(--dt))] font-semibold text-fg active:scale-[0.99]"
                >
                  + Noch ein Satz – es geht noch
                </button>
                <button onClick={() => close()} className="mt-2 h-12 w-full rounded-full bg-fg text-[calc(15px*var(--dt))] font-semibold text-bg active:scale-[0.99]">
                  {(() => {
                    const nxt = nextExerciseAfter(session, fse.uid);
                    const nex = nxt && s.exercises.find((x) => x.id === nxt.exerciseId);
                    return nex ? `Weiter: ${nex.name}` : 'Fertig';
                  })()}
                </button>
                <div className="mt-3 flex items-center justify-center gap-2 text-[calc(12px*var(--dt))] text-fg/60">
                  Gefühlt anders?
                  {(['easy', 'hard'] as const).map((fv) => (
                    <button key={fv} onClick={() => close(fv)} className={cn('rounded-full px-2.5 py-1 font-medium', fse.feedback === fv ? 'bg-fg text-bg' : 'bg-fg/10 text-fg/70')}>
                      {fv === 'easy' ? 'war leichter' : 'war schwerer'}
                    </button>
                  ))}
                </div>
              </div>
              </SwipeDown>
            </div>
          );
        })()}
      </div>
    </div>,
    document.body,
  );
}

function Stepper({
  label,
  value,
  onMinus,
  onPlus,
  hint,
  edit,
  choices,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  hint?: string;
  /** Zahl antippen → direkte Eingabe (Dezimalkomma); genauer Wert wird übernommen */
  edit?: { value: number | null; onSet: (v: number | null) => void };
  /** beim Eintippen zusätzlich die verfügbaren Stufen (z. B. Gewichte des Geräts) zum direkten Antippen */
  choices?: number[];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // auf der Zahl hoch/runter wischen = Wert ändern
  const scrub = useScrub<HTMLDivElement>((d) => (d > 0 ? onPlus() : onMinus()), { hold: 0, px: 20, disabled: draft != null });
  const commit = () => {
    if (draft == null || !edit) return;
    const t = draft.trim().replace(',', '.');
    if (t === '') edit.onSet(null);
    else {
      const n = Number(t);
      if (Number.isFinite(n) && n >= 0) edit.onSet(Math.round(n * 100) / 100);
    }
    setDraft(null);
  };
  return (
    <div className={cn('rounded-2xl bg-fg/[0.05] p-2 transition-shadow', scrub.active && 'ring-2 ring-[rgb(var(--accent))] shadow-[0_0_18px_rgb(var(--accent)/0.35)]')}>
      <div className="truncate px-1 text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">
        {label}
        {hint && <span className="ml-1 normal-case tracking-normal text-fg/60">{hint}</span>}
      </div>
      <div ref={scrub.ref} data-scrub className="mt-1 flex items-center justify-between gap-1" style={{ touchAction: 'none' }}>
        <RepeatButton onStep={onMinus} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fg/10 active:scale-95" label={`${label} verringern`}>
          <Minus size={16} />
        </RepeatButton>
        {edit && draft != null ? (
          <span className="flex min-w-0 flex-1 justify-center">
            <input
              autoFocus
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              aria-label={`${label} eingeben`}
              placeholder="kg"
              size={5}
              className="tnum w-full min-w-0 rounded-lg bg-fg/10 px-1 py-1.5 text-center text-[calc(17px*var(--dt))] font-semibold text-fg placeholder:text-fg/60 focus:outline-none focus:ring-2 focus:ring-[rgb(var(--hl))]"
              value={draft}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setDraft(null);
              }}
            />
          </span>
        ) : edit ? (
          <button
            type="button"
            onClick={() => setDraft(edit.value == null ? '' : String(edit.value).replace('.', ','))}
            className="tnum min-w-0 flex-1 whitespace-nowrap rounded-lg py-1 text-[calc(17px*var(--dt))] font-semibold underline decoration-white/25 decoration-dotted underline-offset-4"
            aria-label={`${label}: ${value} – antippen zum Eintippen`}
          >
            {value}
          </button>
        ) : (
          <span className="tnum whitespace-nowrap text-[calc(17px*var(--dt))] font-semibold">{value}</span>
        )}
        <RepeatButton onStep={onPlus} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fg/10 active:scale-95" label={`${label} erhöhen`}>
          <Plus size={16} />
        </RepeatButton>
      </div>
      {edit && draft != null && choices && choices.length > 1 && (
        <div className="scroll-x -mx-2 mt-2 flex gap-1.5 px-2 pb-0.5" data-testid="weight-choices">
          {choices.map((c) => (
            <button
              key={c}
              type="button"
              // aktuelles Gewicht beim Öffnen in die Mitte der Liste holen
              ref={c === edit.value ? (el) => el?.scrollIntoView({ inline: 'center', block: 'nearest' }) : undefined}
              // vor dem Blur des Eingabefelds auslösen
              onPointerDown={(e) => {
                e.preventDefault();
                edit.onSet(c);
                setDraft(null);
              }}
              className={cn('tnum h-9 shrink-0 animate-fade-up rounded-full px-3 text-[calc(13.5px*var(--dt))] font-semibold', c === edit.value ? 'bg-fg text-bg' : 'bg-fg/10 text-fg')}
            >
              {fmtNum(c)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
