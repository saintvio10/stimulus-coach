import { lastSetsFor, setGoals } from '../components/FocusProgress';
import { memoStore, without } from '../engine/memo';
import { useEffect, useMemo, useRef, useState } from 'react';
import { haptic, useLongPress, useScrub } from '../lib/gestures';
import { SwipeComplete } from '../components/SwipeComplete';
import { ExerciseVisual } from '../components/ExerciseVisual';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Dumbbell,
  ExternalLink,
  MessageSquare,
  Plus,
  Repeat,
  SkipForward,
  Trash2,
  Trophy,
  Undo2,
  Zap,
  Maximize2,
  Minus,
  History,
  TrendingUp,
  Clock,
  Link2,
  Unlink2,
  MoreHorizontal,
  BookOpen,
  Scale,
  StickyNote,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { BeatHint } from '../components/BeatHint';
import { useCompletion, useFocusRequest, useNow, usePlan, usePRCelebration, useRouter, useSetPopup, useToast } from '../lib/hooks';
import type { AppData, Exercise, Session, SessionExercise } from '../lib/types';
import { buildPlan, planToday } from '../engine/planner';
import { adviseExercise, exposures } from '../engine/progression';
import { restAfterSet, transitionRest } from '../engine/rest';
import { detectPRs, sessionSets, sessionVolume } from '../engine/stats';
import { Badge, Button, Card, Chip, Confirm, GlowProgress, Input, PageHeader, RepeatButton, Sheet } from '../components/ui';
import { PlanReasons, QuickAvailability, SessionPreview } from '../components/Coach';
import { ExerciseAnimation, ExerciseIcon } from '../components/ExerciseAnimation';
import { FocusPlayer } from '../components/FocusPlayer';
import { SwipeRow } from '../components/SwipeRow';
import { ExerciseHistory } from '../components/ExerciseHistory';
import { TimeLeftButton } from '../components/TimeLeft';
import { GoalBanner } from '../components/GoalBanner';
import { SLIDE, useScrollHide } from '../lib/scrollHide';
import { LiveAdjustBanner } from '../components/LiveAdjustBanner';
import { timeEstimator } from '../engine/timing';
import { beatInfo, exerciseVerdict, setFeedback } from '../engine/verdict';
import { BusySheet } from '../components/BusySheet';
import { currentExercise, isOpenEx, nextExerciseAfter } from '../engine/current';
import { DoneSheet } from '../components/DoneSheet';
import { WeightStepsSheet } from '../components/WeightSteps';
import { prSetIds, setPR } from '../engine/prs';
import { JOINT_LABEL, painConflict } from '../engine/joints';
import { HomeWorkoutButton } from '../components/HomeWorkout';
import { DayHero } from '../components/Home';
import { BodyMap, targetFills } from '../components/BodyMap';
import { MUSCLE, MUSCLES } from '../lib/muscles';
import { cn, dateKey, fmtClock, fmtNum, fmtShortDay, nextWeight, prevWeight, fmtMin, addDays, loadHint, fmtDate, weekdayOf, WEEKDAYS_LONG } from '../lib/utils';
import { unlockAudio } from '../components/RestTimer';
import { withUndo } from '../lib/undo';
import { useLaunch } from '../lib/launch';
import { reducedMotion, useFlip, withTransition } from '../lib/motion';
import { sideMeasured } from '../engine/sides';

export default function Training() {
  const active = useStore((s) => s.sessions.find((x) => x.status === 'active'));
  // Schnellaktion „Training starten“ am App-Icon: landet hier – laufendes Training oder der heutige Plan mit Start
  useEffect(() => void useLaunch.getState().take('train'), []);
  return active ? <Workout session={active} /> : <PlanView />;
}

// ───────────────────────── Vor dem Training ─────────────────────────

function PlanView() {
  const s = useStore();
  const go = useRouter((r) => r.go);
  // Dieselbe Tageskachel wie auf Home: gleicher Plan, gleiche Zeit (inkl. für heute gespeicherter Dauer),
  // nach dem Training dieselbe „Geschafft“-Ansicht – ein weiteres Training startest du bewusst über „Freies Training“
  const plan = usePlan();
  const today = dateKey();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Dein Plan für heute" sub={s.profile.name ? `Hallo ${s.profile.name}` : 'Heute'} />
      <DayHero plan={plan} day={today} onNext={() => go('uebersicht')} expandAll />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => s.startSession(null, 'Freies Training')}>
          <Plus size={15} /> Freies Training starten
        </Button>
        <HomeWorkoutButton className="h-10 text-[calc(13.5px*var(--dt))]" label="Ohne Gym (unterwegs)" />
        <Button variant="ghost" onClick={() => go('kalender')}>
          Woche planen
        </Button>
      </div>
    </div>
  );
}

// ───────────────────────── Laufendes Training ─────────────────────────

function Workout({ session }: { session: Session }) {
  // Beim Runterscrollen ausblenden, beim Hochscrollen wieder zeigen (gleiches Verhalten wie die Navigation)
  const headHidden = useScrollHide((x) => x.hidden);
  const s = useStore();
  // Bedienhinweise nur in den ersten 3 Trainings – danach kennt man die Gesten
  const newbie = s.sessions.filter((x) => x.status === 'done').length < 3;
  const go = useRouter((r) => r.go);
  const toast = useToast((t) => t.show);
  const now = useNow(1000);
  const exMap = useMemo(() => new Map(s.exercises.map((e) => [e.id, e])), [s.exercises]);
  const [openUid, setOpenUid] = useState<string | null>(() => session.exercises.find((e) => !e.skipped && e.sets.some((x) => !x.done))?.uid ?? null);
  const [picker, setPicker] = useState<{ mode: 'add' | 'swap'; uid?: string } | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useFlip(listRef);
  const hasTimer = useStore((x) => !!x.timer);
  // Tippen auf den Pausen-Timer → Fokus-Modus der aktuellen Übung
  const focusPending = useFocusRequest((f) => f.pending);
  useEffect(() => {
    if (!focusPending) return;
    useFocusRequest.getState().consume();
    const cur = currentExercise(session) ?? session.exercises.find((e) => !e.skipped);
    if (cur) withTransition(() => setFocusUid(cur.uid));
  }, [focusPending, session]);

  useEffect(() => {
    if (!openUid) return;
    const t = setTimeout(() => document.getElementById(`ex-${openUid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [openUid]);
  const total = session.exercises.filter((e) => !e.skipped).reduce((a, e) => a + e.sets.length, 0);
  const doneN = session.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);

  // Alle Sätze erledigt → Timer stoppen und (außerhalb des Fokusmodus) direkt anbieten, das Training zu beenden
  const allDone = total > 0 && doneN === total;
  const [doneOpen, setDoneOpen] = useState(false);
  const promptedAt = useRef<number>(-1);
  useEffect(() => {
    if (!allDone) return;
    s.stopTimer();
    if (focusUid || promptedAt.current === total) return;
    const t = setTimeout(() => {
      promptedAt.current = total;
      setDoneOpen(true);
    }, 1600);
    return () => clearTimeout(t);
  }, [allDone, focusUid, total]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = () => {
    const prs = detectPRs(session, s.sessions, s.exercises);
    s.finishSession(session.id, prs);
    s.stopTimer();
    // ohne erledigten Satz wird nichts gespeichert (siehe finishSession)
    if (useStore.getState().sessions.some((x) => x.id === session.id)) useCompletion.getState().open(session.id, prs);
    else toast('Training ohne erledigte Sätze – nicht gespeichert');
    go('uebersicht');
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          'sticky top-0 z-20 -mx-4 border-b border-line/[0.06] bg-bg/90 px-4 pb-3 pt-[calc(env(safe-area-inset-top,0px)+8px)] backdrop-blur-xl sm:-mx-0 sm:rounded-b-2xl sm:px-1',
          SLIDE,
          headHidden && 'pointer-events-none -translate-y-[calc(100%+8px)] opacity-0',
        )}
        data-testid="training-head"
        data-hidden={headHidden ? 'true' : 'false'}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[calc(17px*var(--dt))] font-semibold">{session.title}</div>
            <div className="tnum text-[calc(12px*var(--dt))] text-muted">
              {session.backfill ? (
                <span className="font-medium text-accent" data-testid="backfill-label">Nachtragen für {WEEKDAYS_LONG[weekdayOf(session.date)]}, {fmtDate(session.date)}</span>
              ) : (
                `${fmtClock((now - session.startedAt) / 1000)} trainiert`
              )}
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                // aufgeklappte Übung nur, wenn dort noch Sätze offen sind – sonst die aktuelle (nächste offene) Übung
                const openSe = session.exercises.find((e) => e.uid === openUid);
                const cur = currentExercise(session);
                withTransition(() => setFocusUid((openSe && !openSe.skipped && openSe.sets.some((x) => !x.done) ? openSe.uid : cur?.uid) ?? session.exercises[0]?.uid ?? null));
              }}
              disabled={!session.exercises.length}
            >
              <Maximize2 size={14} /> Fokus
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDiscard(true)} aria-label="Training verwerfen">
              <Trash2 size={17} />
            </Button>
            <Button variant="primary" size="sm" onClick={() => setFinishOpen(true)}>
              Beenden
            </Button>
          </div>
        </div>
        <WorkoutProgress session={session} now={now} onJump={(uid) => setOpenUid(uid)} />
        <div className="mt-2">
          <TimeLeftButton session={session} onAdded={(uid) => setOpenUid(uid)} />
        </div>
      </div>

      {session.exercises.length === 0 && (
        <Card className="text-center text-[calc(13px*var(--dt))] text-muted">
          Noch keine Übungen. Füge unten deine erste Übung hinzu.
        </Card>
      )}

      {newbie && session.exercises.length > 0 && !session.exercises.some((e) => e.sets.some((x) => x.done)) && <p className="-mb-1 px-1 text-[calc(11.5px*var(--dt))] text-muted">Tipp: Übung nach links wischen, um sie zu entfernen, wenn du sie nicht schaffst.</p>}
      {/* Übungen gleiten beim Umsortieren, Austauschen oder Hinzufügen an ihren Platz */}
      <div ref={listRef} className="flex flex-col gap-3">
      {session.exercises.map((se, i) => {
        const ex = exMap.get(se.exerciseId);
        if (!ex) return null;
        return (
          <div key={se.uid} data-flip={se.uid}>
          <ExerciseCard
            index={i}
            session={session}
            se={se}
            ex={ex}
            open={openUid === se.uid}
            onToggle={() => {
              const opening = openUid !== se.uid;
              setOpenUid(opening ? se.uid : null);
              // bewusst aufgeklappt → das ist jetzt „dran“ (Pausen-Timer zeigt sie als Nächstes)
              if (opening && isOpenEx(se)) s.pickExercise(session.id, se.uid);
            }}
            onSwap={() => setPicker({ mode: 'swap', uid: se.uid })}
            onBusy={() => setBusyUid(se.uid)}
            onFocus={() => withTransition(() => setFocusUid(se.uid))}
            vt={!focusUid}
            onNext={() => {
              // von vorne suchen: eine vorher ausgelassene (besetzte) Übung kommt direkt danach wieder
              const nxt = nextExerciseAfter(useStore.getState().sessions.find((x) => x.id === session.id) ?? session, se.uid);
              if (nxt) setOpenUid(nxt.uid);
            }}
          />
          </div>
        );
      })}
      </div>

      {focusUid && <FocusPlayer session={session} startUid={focusUid} onClose={() => withTransition(() => setFocusUid(null))} />}
      {busyUid && session.exercises.find((e) => e.uid === busyUid) && (
        <BusySheet
          open
          session={session}
          se={session.exercises.find((e) => e.uid === busyUid)!}
          onClose={() => setBusyUid(null)}
          onOther={() => setPicker({ mode: 'swap', uid: busyUid })}
          onDone={(nu) => {
            if (nu) return void setOpenUid(nu);
            const fresh = useStore.getState().sessions.find((x) => x.id === session.id) ?? session;
            const nxt = currentExercise(fresh);
            if (nxt && nxt.uid !== busyUid) setOpenUid(nxt.uid);
            else {
              const other = nextExerciseAfter(fresh, busyUid);
              if (other) setOpenUid(other.uid);
            }
          }}
        />
      )}
      <Button variant="outline" size="lg" onClick={() => setPicker({ mode: 'add' })}>
        <Plus size={16} /> Übung hinzufügen
      </Button>
      {/* Platz unter der letzten Übung, damit der Pausen-Timer sie nicht verdeckt */}
      {hasTimer && <div className="h-20" aria-hidden />}

      <ExercisePicker
        open={!!picker}
        mode={picker?.mode ?? 'add'}
        current={picker?.uid ? exMap.get(session.exercises.find((e) => e.uid === picker.uid)?.exerciseId ?? '') : undefined}
        onClose={() => setPicker(null)}
        onPick={(ex, reason) => {
          if (picker?.mode === 'swap' && picker.uid) {
            const oldId = session.exercises.find((e) => e.uid === picker.uid)?.exerciseId;
            const nu = s.swapExercise(session.id, picker.uid, ex);
            setOpenUid(nu);
            if (reason && oldId) {
              const until = addDays(dateKey(), reason === 'pain' ? 14 : 7);
              s.mutate((d) => {
                const o = d.exercises.find((x) => x.id === oldId);
                if (o) {
                  o.pausedUntil = until;
                  o.pausedReason = reason;
                }
              });
              toast(`Ausgetauscht – ${exMap.get(oldId)?.name ?? 'Übung'} pausiert bis ${fmtShortDay(until)}`);
            } else toast(`Ausgetauscht gegen ${ex.name}`);
          } else {
            s.addExerciseToSession(session.id, ex);
            toast(`${ex.name} hinzugefügt`);
          }
          setPicker(null);
        }}
      />

      <Confirm
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        onConfirm={finish}
        title="Training beenden?"
        text={`${doneN} von ${total} Sätzen erledigt. Nicht abgehakte Sätze werden nicht gespeichert. Der Plan für die nächsten Tage wird danach neu berechnet.`}
        confirmLabel="Speichern & beenden"
      />
      <DoneSheet
        open={doneOpen && allDone}
        session={session}
        onClose={() => setDoneOpen(false)}
        onFinish={() => {
          setDoneOpen(false);
          finish();
        }}
        onAdded={(uid) => setOpenUid(uid)}
      />
      <Confirm
        open={discard}
        onClose={() => setDiscard(false)}
        onConfirm={() => {
          s.discardSession(session.id);
          toast('Training verworfen');
        }}
        title="Training verwerfen?"
        text="Alle Einträge dieser Einheit werden gelöscht."
        confirmLabel="Verwerfen"
        danger
      />
    </div>
  );
}

function ExerciseCard({
  index,
  session,
  se,
  ex,
  open,
  onToggle,
  onSwap,
  onBusy,
  onNext,
  onFocus,
  vt,
}: {
  /** Übungsbild gleitet beim Öffnen des Fokus-Modus in dessen große Medienfläche */
  vt?: boolean;
  index: number;
  session: Session;
  se: SessionExercise;
  ex: Exercise;
  open: boolean;
  onToggle: () => void;
  onSwap: () => void;
  onBusy: () => void;
  onNext: () => void;
  onFocus: () => void;
}) {
  const s = useStore();
  // Bedienhinweise nur in den ersten 3 Trainings – danach kennt man die Gesten
  const newbie = s.sessions.filter((x) => x.status === 'done').length < 3;
  const [showCues, setShowCues] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // kurze Animation am gerade abgehakten Satz / an der fertigen Übung
  const [justDone, setJustDone] = useState<string | null>(null);
  // abgehakter Satz gleitet nach oben weg und wird zur schmalen „erledigt“-Zeile; antippen klappt ihn wieder auf
  const [leaving, setLeaving] = useState<string | null>(null);
  const [openDone, setOpenDone] = useState<string | null>(null);
  const setsRef = useRef<HTMLDivElement>(null);
  useFlip(setsRef);
  const [exDone, setExDone] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const toast = useToast((t) => t.show);
  // gleiche Vorhistorie für alle Karten; Auswertungen je Datenstand nur einmal (Store ist unveränderlich, siehe memo.ts)
  const prior = useMemo(() => without(s.sessions, session.id), [s.sessions, session.id]);
  const last = useMemo(() => memoStore(() => exposures(ex.id, prior)[0]), [prior, ex.id]);
  const advice = useMemo(
    () => memoStore(() => adviseExercise(ex, prior, { settings: s.settings, checkIns: s.checkIns }, se.repMin, se.repMax, se.targetRir)),
    [ex, prior, s.settings, s.checkIns, se.repMin, se.repMax, se.targetRir],
  );
  const rec = se.recWeight ?? advice.weight;
  const painJ = painConflict(ex, s.checkIns[dateKey()]?.pain);
  const prIds = useMemo(() => memoStore(() => prSetIds(s.sessions, session, ex)), [s.sessions, session, ex]);
  // Ziel für den nächsten offenen Satz: was schlägt das letzte Mal?
  const activeIdx = se.sets.findIndex((x) => !x.done);
  const activeW = activeIdx >= 0 ? se.sets[activeIdx].weight ?? rec ?? 0 : 0;
  const beat = useMemo(
    () => (activeIdx >= 0 && !se.skipped ? beatInfo(ex, activeIdx, prior, s.sessions, session, activeW) : null),
    [ex, activeIdx, prior, s.sessions, session, activeW, se.skipped],
  );
  const incAdvice = (se.adviceType ?? advice.type) === 'increase';
  // Reduktionen bleiben immer übersteuerbar (vorsichtig oder deutlich)
  const decAdvice = (se.adviceType ?? advice.type) === 'decrease';
  const [askReason, setAskReason] = useState(false);
  const lastW = se.lastWeight ?? advice.lastWeight;
  const doneN = se.sets.filter((x) => x.done).length;
  const complete = doneN === se.sets.length && se.sets.length > 0;
  const muscles = Object.entries(ex.muscles).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const partner = se.superset ? session.exercises.find((e) => e.superset === se.superset && e.uid !== se.uid) : undefined;
  const isCurrent = currentExercise(session)?.uid === se.uid;

  const completeSet = (setId: string, idx: number) => {
    unlockAudio();
    const st = se.sets.find((x) => x.id === setId)!;
    if (st.done) {
      s.updateSet(session.id, se.uid, setId, { done: false });
      return;
    }
    const weight = st.weight ?? rec ?? null;
    const bodyweight = ex.equipment === 'bodyweight';
    if (!bodyweight && (weight == null || !(weight > 0))) {
      toast('Bitte zuerst das Gewicht eintragen');
      setMissing(setId);
      setTimeout(() => document.getElementById(`w-${setId}`)?.focus(), 50);
      return;
    }
    const uni = !!ex.unilateral;
    const repL = uni ? st.repsL ?? st.reps : st.reps;
    const repR = uni ? st.repsR ?? st.reps : st.reps;
    if ((repL != null && !(repL > 0)) || (repR != null && !(repR > 0))) {
      toast(uni ? 'Bitte die Wiederholungen für beide Arme eintragen' : 'Bitte die Wiederholungen eintragen');
      setTimeout(() => document.getElementById(`r-${setId}`)?.focus(), 50);
      return;
    }
    setMissing(null);
    // Einseitig: für Fortschritt & Progression zählt der schwächere Arm
    const doneReps = uni ? Math.min(repL ?? advice.repTarget, repR ?? advice.repTarget) : st.reps ?? advice.repTarget;
    // Vorauswahl MV (Einstellung), solange RIR nicht aktiv gewählt wurde
    const mvDefault = s.settings.defaultMv !== false && !st.rirSet;
    const doneFailure = st.failure || mvDefault;
    const doneRir = doneFailure ? 0 : st.rir ?? se.targetRir;
    // Pause: nur aktiv gewähltes Versagen verlängert (die Vorauswahl ist keine Angabe)
    const rest = restAfterSet(se, doneReps, st.rirSet ? doneRir : se.targetRir, st.rirSet ? doneFailure : false, { compound: ex.compound, weight });
    const pr = memoStore(() => setPR(s.sessions, session, ex, { id: setId, w: weight ?? 0, reps: doneReps, rir: doneRir }));
    if (pr) setTimeout(() => usePRCelebration.getState().show({ title: pr.title, sub: pr.sub, exercise: ex.name }), 150);
    else {
      const fb = setFeedback(ex, se, idx, { w: weight ?? 0, reps: doneReps, rir: doneRir }, prior, advice.repTarget);
      useSetPopup.getState().show({ ...fb, exercise: ex.name, set: idx + 1 });
    }
    haptic(pr ? [20, 30, 20] : 14);
    setJustDone(setId);
    setTimeout(() => setJustDone((x) => (x === setId ? null : x)), 1100);
    setOpenDone((x) => (x === setId ? null : x));
    if (!reducedMotion()) {
      setLeaving(setId);
      setTimeout(() => setLeaving((x) => (x === setId ? null : x)), 380);
    }
    if (se.sets.every((x) => x.done || x.id === setId)) {
      setExDone(true);
      setTimeout(() => setExDone(false), 1400);
    }
    s.updateSet(session.id, se.uid, setId, {
      done: true,
      weight,
      reps: doneReps,
      rir: doneRir,
      failure: doneFailure,
      rirSet: st.rirSet ?? false,
      // angezeigtes Satzziel festhalten – spätere Korrekturen anderer Sätze ändern es nicht mehr
      goal: setGoals(se, advice, lastSetsFor(ex.id, prior))[idx]?.goal,
      ...(uni ? { repsL: repL ?? advice.repTarget, repsR: repR ?? advice.repTarget, sides: ex.linkSides === false ? ('split' as const) : ('linked' as const) } : {}),
    });
    const isLast = idx === se.sets.length - 1;
    // Supersatz: kurzer Wechsel zur Partnerübung, sonst volle Pause – beim Nachtragen keine Pausen
    if (session.backfill) {
      /* nachgetragenes Training: kein Pausen-Timer */
    } else if (partner && partner.sets.some((x) => !x.done)) {
      s.startTimer(20, `Wechsel: ${s.exercises.find((e) => e.id === partner.exerciseId)?.name ?? 'Partnerübung'}`);
    } else {
      if (isLast) {
        const nextSe = nextExerciseAfter(session, se.uid, setId);
        const nextEx = nextSe ? s.exercises.find((e) => e.id === nextSe.exerciseId) : undefined;
        if (nextSe && nextEx) s.startTimer(Math.max(rest.sec, transitionRest(se.restSec, nextSe.restSec)), `Wechsel zu ${nextEx.name}`);
        // letzter Satz des Trainings: keine Pause mehr – alten Timer stoppen
        else if (!session.exercises.some((e) => !e.skipped && e.sets.some((x) => !x.done && x.id !== setId))) s.stopTimer();
      } else s.startTimer(rest.sec, `${ex.name} · Satz ${idx + 2}${rest.note ? ` · ${rest.note}` : ''}`);
    }
    if (isLast && !partner) setTimeout(onNext, 300);
  };

  const remove = () => {
    const open = se.sets.filter((x) => !x.done).length;
    s.missExercise(session.id, se.uid);
    toast(doneN ? `${ex.name}: ${open} ${open === 1 ? 'Satz' : 'Sätze'} entfernt – wird nachgeholt` : `${ex.name} entfernt – wird in den nächsten Tagen nachgeholt`);
    if (isCurrent) setTimeout(onNext, 250);
  };

  return (
    <SwipeRow onAction={remove} disabled={se.skipped || complete} label="Entfernen">
    <Card
      id={`ex-${se.uid}`}
      className={cn(
        'scroll-mt-24 p-0 transition-shadow sm:p-0',
        se.skipped && 'opacity-50',
        open && !isCurrent && 'ring-1 ring-line/10',
        isCurrent && 'border-fg/50 shadow-[0_0_0_1px_rgb(var(--fg)/0.4),0_0_24px_rgb(var(--fg)/0.2)]',
        exDone && 'animate-ex-done',
      )}
    >
      <button onClick={onToggle} className="flex w-full items-center gap-3 p-4 text-left">
        <div className="relative shrink-0">
          <ExerciseIcon id={ex.id} pattern={ex.pattern} muscles={ex.muscles} size={48} />
          <span
            className={cn(
              'tnum absolute -left-1 -top-1 grid h-5 w-5 place-items-center rounded-full text-[calc(11px*var(--dt))] font-semibold ring-1',
              complete ? 'bg-rec-green text-bg ring-rec-green' : 'bg-bg text-muted ring-line/10',
            )}
          >
            {complete ? <Check size={11} /> : index + 1}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[calc(15px*var(--dt))] font-semibold">{ex.name}</span>
            {isCurrent && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-fg/15 px-2 py-0.5 text-[calc(11px*var(--dt))] font-bold uppercase tracking-wide text-fg">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-fg shadow-[0_0_6px_rgb(var(--fg)/0.9)]" /> Jetzt
              </span>
            )}
            {se.superset && <Badge tone="accent">{se.superset}</Badge>}
          </div>
          <div className="tnum text-[calc(12px*var(--dt))] text-muted">
            {se.skipped && se.missed ? 'Nicht gemacht · wird nachgeholt' : se.skipped ? 'Übersprungen' : `${doneN}/${se.sets.length} Sätze${se.missed ? ` (${se.missed} entfernt)` : ''} · ${se.repMin}–${se.repMax} Wdh. · RIR ${se.targetRir}${rec != null ? ` · ${fmtNum(rec)} kg` : ''}`}
          </div>
        </div>
        <ChevronDown size={18} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      {!!se.missed && (
        <div className="-mt-2 flex items-center justify-between gap-2 px-4 pb-3 text-[calc(12px*var(--dt))] text-muted">
          <span>Entfernt – der Planer holt {se.skipped ? 'die Übung' : 'die Sätze'} in den nächsten Tagen nach.</span>
          <button
            data-noswiperow
            onClick={() => {
              s.missExercise(session.id, se.uid, true);
              toast('Wiederhergestellt');
            }}
            className="shrink-0 rounded-full bg-raised px-3 py-1 font-semibold text-fg"
          >
            Rückgängig
          </button>
        </div>
      )}

      {open && (
        <div className="flex flex-col gap-4 px-3 pb-4 sm:px-4">
          {/* Große Übungskarte */}
          <div
            className="relative h-[19vh] max-h-[170px] min-h-[130px] overflow-hidden rounded-[24px] bg-[radial-gradient(90%_70%_at_50%_40%,rgb(var(--raised)),rgb(var(--bg)))]"
            style={vt ? { viewTransitionName: 'ex-media' } : undefined}
          >
            <ExerciseVisual ex={ex} />
            <button
              onClick={onFocus}
              className="absolute left-3 top-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-bg/60 px-3 text-[calc(12.5px*var(--dt))] font-medium backdrop-blur"
              aria-label="Fokus-Modus öffnen"
            >
              <Maximize2 size={13} /> Fokus
            </button>
            <div className="absolute right-3 top-3 flex gap-1 rounded-2xl bg-bg/50 p-1.5 backdrop-blur">
              <BodyMap side="front" colors={{}} fills={targetFills(ex.muscles)} className="h-14 w-7" />
              <BodyMap side="back" colors={{}} fills={targetFills(ex.muscles)} className="h-14 w-7" />
            </div>
            <div className="absolute bottom-3 left-3 right-28 flex flex-wrap gap-1">
              {muscles.map(([m, c]) => (
                <span
                  key={m}
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium backdrop-blur',
                    (c ?? 0) >= 0.75 ? 'bg-[rgb(var(--hl)/0.2)] text-[rgb(var(--hl))]' : 'bg-bg/60 text-fg/70',
                  )}
                >
                  {MUSCLE[m as keyof typeof MUSCLE].short}
                  {(c ?? 0) < 0.75 && ' · indirekt'}
                </span>
              ))}
            </div>
          </div>

          {((incAdvice && lastW != null && rec != null && rec > lastW) || (decAdvice && lastW != null && rec != null && rec < lastW)) && !se.decision && doneN === 0 && (
            <div className={cn('flex flex-col gap-2.5 rounded-2xl border p-3', rec! > lastW! ? 'border-rec-green/30 bg-rec-green/[0.08]' : 'border-rec-orange/30 bg-rec-orange/[0.08]')}>
              <div className="flex items-start gap-2.5">
                <TrendingUp size={18} className={cn('mt-0.5 shrink-0', rec! > lastW! ? 'text-rec-green' : 'rotate-180 text-rec-orange')} />
                <div>
                  <div className="tnum text-[calc(15px*var(--dt))] font-semibold">
                    {rec! > lastW! ? 'Zeit für mehr Gewicht' : 'Vorschlag: etwas leichter'}: {fmtNum(lastW)} → {fmtNum(rec)} kg
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[calc(12px*var(--dt))] text-muted">{se.adviceText ?? advice.text}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" variant="primary" onClick={() => s.patchExercise(session.id, se.uid, { decision: 'accepted' })}>
                  <Check size={14} /> Übernehmen
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (rec! < lastW!) return setAskReason(true);
                    const first = se.sets.find((x) => !x.done);
                    if (first) s.setWeightFrom(session.id, se.uid, first.id, lastW);
                    s.patchExercise(session.id, se.uid, { decision: 'declined' });
                  }}
                >
                  Bei {fmtNum(lastW)} kg bleiben
                </Button>
              </div>
              {askReason && (
                <div className="flex flex-col gap-2 rounded-xl bg-bg/50 p-3">
                  <div className="text-[calc(12.5px*var(--dt))] text-muted">Warum bleibst du bei {fmtNum(lastW)} kg?</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['device', 'Anderes Gerät'],
                        ['typo', 'Eingabefehler'],
                        ['dayform', 'Schlechte Tagesform'],
                        ['other', 'Anderer Grund'],
                      ] as const
                    ).map(([k, l]) => (
                      <Chip
                        key={k}
                        active={false}
                        className="h-8"
                        onClick={() => {
                          const first = se.sets.find((x) => !x.done);
                          if (first) s.setWeightFrom(session.id, se.uid, first.id, lastW);
                          s.patchExercise(session.id, se.uid, { decision: 'declined', declineReason: k });
                          // Gerät/Eingabefehler: die letzte Einheit zählt nicht mehr für die Gewichtsempfehlung
                          if ((k === 'device' || k === 'typo') && advice.from) s.patchExercise(advice.from.sessionId, advice.from.uid, { excluded: true });
                          setAskReason(false);
                          toast(k === 'device' || k === 'typo' ? 'Letzte Einheit wird für die Empfehlung ignoriert' : `Du bleibst bei ${fmtNum(lastW)} kg`);
                        }}
                      >
                        {l}
                      </Chip>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {se.decision && (
            <div className="text-[calc(12.5px*var(--dt))] text-muted">
              {se.decision === 'accepted'
                ? `✓ ${rec != null && lastW != null && rec < lastW ? 'Reduktion' : 'Steigerung'} auf ${fmtNum(rec)} kg übernommen.`
                : rec != null && lastW != null && rec < lastW
                  ? se.declineReason === 'device' || se.declineReason === 'typo'
                    ? `Abgelehnt (${se.declineReason === 'device' ? 'anderes Gerät' : 'Eingabefehler'}) – die betroffene Einheit zählt nicht mehr für die Empfehlung. Du bleibst bei ${fmtNum(lastW)} kg.`
                    : `Abgelehnt – du bleibst bei ${fmtNum(lastW)} kg. Liegen die Wdh. wieder klar unter dem Ziel, empfiehlt die App die Reduktion deutlicher – du kannst sie aber immer übersteuern.`
                  : `Steigerung abgelehnt – du bleibst bei ${fmtNum(lastW)} kg. Lehnst du öfter ab, wartet die App künftig eine Wiederholung länger.`}{' '}
              <button className="text-accent" onClick={() => s.patchExercise(session.id, se.uid, { decision: undefined })}>
                ändern
              </button>
            </div>
          )}

          {/* Beschwerden aus dem heutigen Check-in */}
          {painJ.length > 0 && doneN === 0 && !se.skipped && (
            <div className="flex flex-col gap-2 rounded-2xl border border-rec-red/30 bg-rec-red/[0.08] p-3.5 text-[calc(13px*var(--dt))]">
              <div>
                <b>Belastet {painJ.map((j) => JOINT_LABEL[j]).join(' & ')}</b> – du hast heute dort Beschwerden angegeben.
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={onSwap}>
                  Alternative wählen
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    s.missExercise(session.id, se.uid);
                    toast(`${ex.name} heute ausgelassen – wird später nachgeholt`);
                  }}
                >
                  Heute auslassen
                </Button>
              </div>
            </div>
          )}

          {/* Vorgabe & Ziel – immer direkt über den Sätzen */}
          <div className="flex flex-col gap-2" data-testid="ex-targets">
            <GoalBanner ex={ex} se={se} advice={advice} prior={prior} />
            <div className="grid grid-cols-4 gap-2">
            <Big compact label="Sätze" value={String(se.sets.length)} />
            <Big compact label="Wdh." value={`${se.repMin}–${se.repMax}`} />
            <Big compact label={ex.homeLoad === 'oneDumbbell' ? 'Hantel' : ex.homeLoad === 'bottles' ? 'Flasche' : 'Gewicht'} value={ex.equipment === 'bodyweight' && !rec ? 'Körper' : rec != null ? fmtNum(rec) : 'frei'} unit={rec != null && !(ex.equipment === 'bodyweight' && !rec) ? (ex.equipment === 'dumbbell' && ex.homeLoad !== 'oneDumbbell' ? 'kg/Hand' : 'kg') : undefined} accent />
            <Big compact label="Pause" value={fmtClock(se.restSec)} />
          </div>
            {advice.increaseRule && (
              <div className="px-1 text-[calc(11.5px*var(--dt))] leading-snug text-muted">
                <span className="font-semibold text-fg/80">Erhöhen: </span>
                {advice.increaseRule}
              </div>
            )}
          </div>
          {/* Sätze – für iPhone: große Stepper */}
          <div ref={setsRef} className="flex flex-col gap-2">
            <div className="grid grid-cols-[1.75rem_1fr_1fr_3.25rem] gap-2 px-1 text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-muted">
              <span>#</span>
              <span className="text-center">{ex.equipment === 'bodyweight' ? 'Zusatz (kg)' : 'Gewicht (kg)'}</span>
              <span className="text-center">{ex.unilateral ? 'Wdh. L / R' : 'Wdh.'}</span>
              <span />
            </div>
            {ex.unilateral && (
              <p className="-mt-1 px-1 text-[calc(11px*var(--dt))] text-muted">Arme einzeln: mit dem schwächeren Arm beginnen, der andere macht gleich viele Wdh. Für den Fortschritt zählt der schwächere Arm.</p>
            )}
            {se.sets.map((st, i) => {
              const activeSet = !st.done && se.sets.findIndex((x) => !x.done) === i;
              // erledigt → schmale Zeile (außer gerade beim Wegfliegen oder bewusst aufgeklappt)
              if (st.done && leaving !== st.id && openDone !== st.id) {
                const reps = st.repsL != null && st.repsR != null ? (st.repsL === st.repsR ? `${st.repsL}` : `L ${st.repsL} / R ${st.repsR}`) : `${st.reps ?? '–'}`;
                return (
                  <button
                    key={st.id}
                    data-flip={st.id}
                    onClick={() => {
                      setOpenDone(st.id);
                      // nach kurzer Zeit wieder einklappen, solange der Satz erledigt bleibt
                      setTimeout(() => setOpenDone((x) => (x === st.id ? null : x)), 8000);
                    }}
                    className={cn('flex h-9 items-center gap-2.5 rounded-xl bg-rec-green/[0.08] px-2.5 text-left text-[calc(13px*var(--dt))]', justDone === st.id && 'animate-fade-up')}
                    aria-label={`Satz ${i + 1} erledigt – antippen zum Ändern`}
                    data-testid="set-done-row"
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-rec-green text-bg">
                      {justDone === st.id ? (
                        <svg viewBox="0 0 24 24" width={13} height={13} className="check-draw" aria-hidden>
                          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        <Check size={12} strokeWidth={3.5} />
                      )}
                    </span>
                    <span className="tnum font-medium text-muted">{i + 1}</span>
                    <span className="tnum min-w-0 flex-1 truncate font-semibold">
                      {st.weight ? `${fmtNum(st.weight)} kg × ` : ''}
                      {reps}
                      <span className="ml-1.5 font-normal text-muted">{st.failure ? 'MV' : st.rir != null ? `RIR ${st.rir}` : ''}</span>
                    </span>
                    {st.note && <MessageSquare size={13} className="shrink-0 text-accent" />}
                    <span className="shrink-0 text-[calc(11.5px*var(--dt))] text-muted">ändern</span>
                  </button>
                );
              }
              return (
                <div key={st.id} data-flip={st.id} className={cn(leaving === st.id && 'animate-set-out')}>
                <SwipeComplete disabled={st.done || se.skipped} onComplete={() => completeSet(st.id, i)}>
                <PressRow
                  onLong={() => setMenuFor(menuFor === st.id ? null : st.id)}
                  className={cn(
                    'flex flex-col gap-2 rounded-2xl p-1.5 transition',
                    st.done ? 'bg-rec-green/[0.08]' : activeSet ? 'bg-raised ring-1 ring-accent/30' : 'bg-raised/50',
                    justDone === st.id && 'animate-set-done',
                  )}
                >
                  <div className="grid grid-cols-[1.75rem_1fr_1fr_3.25rem] items-center gap-2">
                    <button
                      className="tnum select-none text-center text-[calc(14px*var(--dt))] font-semibold text-muted [-webkit-touch-callout:none]"
                      onClick={() => setMenuFor(menuFor === st.id ? null : st.id)}
                      aria-label={`Satz ${i + 1}: Optionen`}
                      aria-expanded={menuFor === st.id}
                    >
                      {st.note ? <MessageSquare size={14} className="mx-auto text-accent" /> : i + 1}
                    </button>
                    <NumStepper
                      invalid={missing === st.id && (st.weight == null || !(st.weight > 0))}
                      id={`w-${st.id}`}
                      value={st.weight}
                      placeholder={ex.equipment === 'bodyweight' ? '0' : rec != null ? fmtNum(rec) : 'kg'}
                      decimal
                      disabled={st.done}
                      onChange={(v) => s.setWeightFrom(session.id, se.uid, st.id, v)}
                      onStep={(d) => {
                        const base = st.weight ?? rec ?? 0;
                        s.setWeightFrom(session.id, se.uid, st.id, d > 0 ? nextWeight(base, ex, s.settings) : prevWeight(base, ex, s.settings));
                      }}
                      label="Gewicht"
                    />
                    {ex.unilateral ? (
                      <div className="relative flex min-w-0 flex-col gap-1.5">
                        {(['L', 'R'] as const).map((side) => {
                          const key = side === 'L' ? 'repsL' : 'repsR';
                          const otherKey = side === 'L' ? 'repsR' : 'repsL';
                          const other = st[otherKey] ?? st.reps;
                          const val = st[key] ?? st.reps;
                          const linked = ex.linkSides !== false;
                          // verknüpft: beide Seiten gleich; getrennt: nur diese Seite (für die Progression zählt die schwächere)
                          const set = (v: number | null) =>
                            linked
                              ? s.updateSet(session.id, se.uid, st.id, { repsL: v, repsR: v, reps: v, sides: 'linked' })
                              : s.updateSet(session.id, se.uid, st.id, { [key]: v, [otherKey]: other, reps: v == null ? other : other == null ? v : Math.min(v, other), sides: 'split' });
                          return (
                            <div key={side} className="relative min-w-0">
                              <span className="pointer-events-none absolute -left-1 -top-1 z-10 grid h-4 w-4 place-items-center rounded-full bg-accent text-[calc(11px*var(--dt))] font-bold text-on-accent">{side}</span>
                              <NumStepper
                                id={side === 'L' ? `r-${st.id}` : `rr-${st.id}`}
                                value={val}
                                placeholder={String(advice.repTarget)}
                                disabled={st.done}
                                onChange={(v) => set(v == null ? null : Math.round(v))}
                                onStep={(d) => set(Math.max(0, (val ?? advice.repTarget) + d))}
                                label={side === 'L' ? 'Wiederholungen links' : 'Wiederholungen rechts'}
                              />
                            </div>
                          );
                        })}
                        {!st.done && (
                          <button
                            onClick={() => s.mutate((d) => void (d.exercises.find((x) => x.id === ex.id)!.linkSides = ex.linkSides === false))}
                            className={cn(
                              'absolute right-1/2 top-1/2 z-20 grid h-6 w-6 -translate-y-1/2 translate-x-1/2 place-items-center rounded-full ring-2 ring-raised',
                              ex.linkSides !== false ? 'bg-accent text-on-accent' : 'bg-bg text-muted',
                            )}
                            aria-label={ex.linkSides !== false ? 'Links/Rechts getrennt eintragen' : 'Links/Rechts verknüpfen'}
                            title={ex.linkSides !== false ? 'Verknüpft: beide Seiten gleich' : 'Getrennt: Seiten einzeln'}
                          >
                            {ex.linkSides !== false ? <Link2 size={12} /> : <Unlink2 size={12} />}
                          </button>
                        )}
                      </div>
                    ) : (
                    <NumStepper
                      id={`r-${st.id}`}
                      value={st.reps}
                      placeholder={String(advice.repTarget)}
                      disabled={st.done}
                      onChange={(v) => s.updateSet(session.id, se.uid, st.id, { reps: v == null ? null : Math.round(v) })}
                      onStep={(d) => s.updateSet(session.id, se.uid, st.id, { reps: Math.max(0, (st.reps ?? advice.repTarget) + d) })}
                      label="Wiederholungen"
                    />
                    )}
                    <button
                      aria-label={st.done ? 'Satz zurücksetzen' : 'Satz abschließen'}
                      onClick={() => completeSet(st.id, i)}
                      className={cn(
                        'grid h-12 place-items-center rounded-xl transition-[background-color,color,transform] duration-300 active:scale-95',
                        st.done ? 'bg-rec-green text-bg' : activeSet ? 'bg-fg text-bg' : 'bg-bg text-muted',
                      )}
                    >
                      {justDone === st.id ? (
                        // gerade abgehakt: Häkchen zeichnet sich, danach „Zurücksetzen“-Symbol
                        <svg viewBox="0 0 24 24" width={24} height={24} className="check-draw animate-pop" aria-hidden>
                          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : st.done ? (
                        <Undo2 size={18} className="animate-fade-up" />
                      ) : (
                        <Check size={22} />
                      )}
                    </button>
                  </div>
                  {(activeSet || noteFor === st.id) && !st.done && (
                    <div className="flex items-center gap-1.5 pl-[2.25rem]">
                      <span className="w-8 text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-muted">RIR</span>
                      {[0, 1, 2, 3, 4].map((r) => (
                        <button
                          key={r}
                          onClick={() => s.updateSet(session.id, se.uid, st.id, { rir: r, rirSet: true, failure: false })}
                          className={cn('tnum h-9 min-w-9 flex-1 rounded-lg text-[calc(14px*var(--dt))] font-semibold', !(st.failure || (s.settings.defaultMv !== false && !st.rirSet)) && (st.rir ?? se.targetRir) === r ? 'bg-fg text-bg' : 'bg-bg text-muted')}
                        >
                          {r}
                        </button>
                      ))}
                      <button
                        aria-label="Muskelversagen"
                        aria-pressed={st.failure || (s.settings.defaultMv !== false && !st.rirSet)}
                        onClick={() => {
                          const on = st.failure || (s.settings.defaultMv !== false && !st.rirSet);
                          s.updateSet(session.id, se.uid, st.id, on ? { failure: false, rir: se.targetRir, rirSet: true } : { failure: true, rir: 0, rirSet: true });
                        }}
                        className={cn('h-9 rounded-lg px-2.5 text-[calc(12px*var(--dt))] font-semibold', st.failure || (s.settings.defaultMv !== false && !st.rirSet) ? 'bg-rec-red/20 text-rec-red' : 'bg-bg text-muted')}
                      >
                        MV
                      </button>
                    </div>
                  )}
                  {activeSet && beat && (
                    <BeatHint
                      className="ml-[2.25rem]"
                      info={beat}
                      reps={ex.unilateral ? Math.min(st.repsL ?? st.reps ?? 0, st.repsR ?? st.reps ?? 0) || null : st.reps}
                    />
                  )}
                  {st.done && (
                    <div className="tnum pl-[2.25rem] text-[calc(11.5px*var(--dt))] text-muted">
                      {prIds.has(st.id) && <span className="gold-text mr-1.5 font-semibold">🏆 Rekord</span>}
                      {(st.reps ?? 0) >= se.repMax && <span className="mr-1.5 font-semibold text-rec-green">✓ oberes Ende</span>}
                      {ex.unilateral && sideMeasured(st) && `Links ${st.repsL} · Rechts ${st.repsR} · `}
                      <span className={cn(st.rir != null && st.rir <= se.targetRir + 1 && 'font-semibold text-rec-green')}>RIR {st.rir ?? '–'}</span>
                      {st.failure && ' · Muskelversagen'}
                    </div>
                  )}
                  {menuFor === st.id && (
                    <div className="flex animate-unfold flex-wrap gap-1.5 pl-[2.25rem]" role="menu" aria-label={`Satz ${i + 1}: Optionen`}>
                      <Chip active={false} className="h-8" onClick={() => (setNoteFor(st.id), setMenuFor(null))}>
                        <MessageSquare size={13} /> Notiz
                      </Chip>
                      <Chip
                        active={!!st.failure}
                        className="h-8"
                        onClick={() => {
                          s.updateSet(session.id, se.uid, st.id, { failure: !st.failure, rir: !st.failure ? 0 : st.rir, rirSet: true });
                          setMenuFor(null);
                        }}
                      >
                        Muskelversagen
                      </Chip>
                      <Chip
                        active={false}
                        className="h-8 text-rec-red"
                        onClick={() => {
                          setMenuFor(null);
                          withUndo(`Satz ${i + 1} gelöscht`, ['sessions'], () => s.removeSet(session.id, se.uid, st.id));
                        }}
                      >
                        <Trash2 size={13} /> Löschen
                      </Chip>
                      <Chip active={false} className="h-8" onClick={() => setMenuFor(null)}>
                        Schließen
                      </Chip>
                    </div>
                  )}
                  {noteFor === st.id && (
                    <div className="flex gap-1.5 pl-[2.25rem]">
                      <Input
                        id={`n-${st.id}`}
                        autoFocus
                        placeholder="Notiz (z. B. Sitzposition 4)"
                        value={st.note}
                        onChange={(e) => s.updateSet(session.id, se.uid, st.id, { note: e.target.value })}
                      />
                      <Button size="icon" variant="ghost" className="h-10 w-10" onClick={() => withUndo('Satz gelöscht', ['sessions'], () => s.removeSet(session.id, se.uid, st.id))} aria-label="Satz löschen">
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  )}
                </PressRow>
                </SwipeComplete>
                </div>
              );
            })}
            <LiveAdjustBanner sessionId={session.id} se={se} ex={ex} />
            {newbie && (
              <p className="px-1 text-[calc(11px*var(--dt))] text-muted">
                Satz → wischen = erledigt · Zahl halten &amp; ziehen = ändern · Satz halten = Optionen
              </p>
            )}
          </div>

          {/* Aufwärmen: deutlich schwächer/stärker als erwartet? */}
          {isCurrent && doneN === 0 && !se.skipped && rec != null && rec > 0 && (
            <div className="rounded-2xl bg-raised px-3.5 py-3 text-[calc(13px*var(--dt))]">
              <div className="mb-2 text-muted">Wie fühlte sich das Aufwärmen an? (optional)</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['hard', 'schwerer als erwartet'],
                    ['ok', 'wie erwartet'],
                    ['easy', 'leichter als erwartet'],
                  ] as const
                ).map(([k, l]) => (
                  <Chip key={k} active={se.warmup === k} className="h-8" onClick={() => s.patchExercise(session.id, se.uid, { warmup: k })}>
                    {l}
                  </Chip>
                ))}
              </div>
              {se.warmup && se.warmup !== 'ok' && (() => {
                const first = se.sets.find((x) => !x.done);
                const cur = first?.weight ?? rec;
                const to = se.warmup === 'hard' ? prevWeight(cur, ex, s.settings) : nextWeight(cur, ex, s.settings);
                if (!first || to === cur) return null;
                return (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[calc(12.5px*var(--dt))]">
                      {se.warmup === 'hard' ? 'Vorschlag: Arbeitssätze eine Stufe leichter' : 'Vorschlag: eine Stufe schwerer'} – {fmtNum(to)} kg statt {fmtNum(cur)} kg.
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        s.setWeightFrom(session.id, se.uid, first.id, to);
                        s.patchExercise(session.id, se.uid, { warmup: 'ok' });
                        toast(`Arbeitssätze: ${fmtNum(to)} kg`);
                      }}
                    >
                      Übernehmen
                    </Button>
                  </div>
                );
              })()}
            </div>
          )}

          {complete && (
            <div className="flex items-center gap-2 rounded-xl bg-rec-green/10 px-3 py-2.5 text-[calc(13px*var(--dt))] text-rec-green">
              <Check size={15} className="shrink-0" /> Optimale Satzzahl erreicht ({se.sets.length}). Weitere Sätze bringen heute kaum Zusatznutzen – weiter zur nächsten Übung.
            </div>
          )}
          {doneN > 0 && (complete || !se.sets.some((x) => !x.done)) && (() => {
            // Bewertung durch die App anhand deiner Werte (Zielbereich, Reserve, Vergleich mit letztem Mal)
            const v = exerciseVerdict(ex, se, session, s.sessions, { settings: s.settings, checkIns: s.checkIns });
            if (!v) return null;
            const toneCls = { good: 'text-rec-green', mixed: 'text-rec-yellow', light: 'text-accent', heavy: 'text-rec-orange' };
            return (
              <div className="rounded-xl bg-raised px-3.5 py-3 text-[calc(13px*var(--dt))]">
                <div className={cn('text-[calc(14.5px*var(--dt))] font-semibold', toneCls[v.tone])}>{v.title}</div>
                <ul className="mt-1.5 flex flex-col gap-1 text-fg/80">
                  {v.points.map((pt) => (
                    <li key={pt}>· {pt}</li>
                  ))}
                </ul>
                <div className="mt-2 font-semibold">{v.next}</div>
                <div className="mt-2 flex items-center gap-2 text-[calc(12px*var(--dt))] text-muted">
                  Gefühlt anders?
                  {(['easy', 'hard'] as const).map((fv) => (
                    <button
                      key={fv}
                      onClick={() => s.patchExercise(session.id, se.uid, { feedback: se.feedback === fv ? undefined : fv })}
                      className={cn('rounded-full px-2.5 py-1 font-medium', se.feedback === fv ? 'bg-fg text-bg' : 'bg-bg text-muted')}
                    >
                      {fv === 'easy' ? 'war leichter' : 'war schwerer'}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          {/* Hick: 3 passende Hauptaktionen (je nach Stand), alles Weitere unter „Mehr“ */}
          <div className="flex flex-wrap gap-2" data-testid="ex-actions">
            <Button size="sm" variant={complete ? 'ghost' : 'secondary'} onClick={() => s.addSet(session.id, se.uid)} title="Zusätzlicher Satz (über der Empfehlung)">
              <Plus size={14} /> {complete ? 'Extra-Satz' : 'Satz'}
            </Button>
            {doneN > 0 && se.sets.some((x) => !x.done) ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  withUndo('Übung abgeschlossen', ['sessions'], () => se.sets.filter((x) => !x.done).forEach((x) => s.removeSet(session.id, se.uid, x.id)));
                  setTimeout(onNext, 200);
                }}
              >
                <Check size={14} /> Übung fertig ({doneN} Sätze)
              </Button>
            ) : (
              se.sets.some((x) => !x.done) && (
                <Button size="sm" variant="secondary" onClick={onBusy}>
                  <Clock size={14} /> Gerät besetzt
                </Button>
              )
            )}
            {doneN === 0 && (
              <Button size="sm" variant="secondary" onClick={onSwap}>
                <Repeat size={14} /> Austauschen
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} data-testid="ex-more">
              <MoreHorizontal size={15} /> Mehr
            </Button>
          </div>
          {moreOpen && (
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-raised p-2" data-testid="ex-more-menu">
              {se.sets.some((x) => !x.done) && se.sets.length > 1 && (
                <MenuItem
                  icon={<Minus size={14} />}
                  label="Satz entfernen"
                  onClick={() => {
                    const last = [...se.sets].reverse().find((x) => !x.done);
                    if (last) withUndo('Satz entfernt', ['sessions'], () => s.removeSet(session.id, se.uid, last.id));
                  }}
                />
              )}
              {doneN > 0 && se.sets.some((x) => !x.done) && <MenuItem icon={<Clock size={14} />} label="Gerät besetzt" onClick={onBusy} />}
              {doneN > 0 && <MenuItem icon={<Repeat size={14} />} label="Austauschen" onClick={onSwap} />}
              <MenuItem icon={<SkipForward size={14} />} label={se.skipped ? 'Wieder aufnehmen' : 'Überspringen'} onClick={() => s.patchExercise(session.id, se.uid, { skipped: !se.skipped })} />
              <MenuItem icon={<BookOpen size={14} />} label="Ausführung" onClick={() => setShowCues(!showCues)} />
              {ex.location !== 'home' && ex.equipment !== 'bodyweight' && <MenuItem icon={<Scale size={14} />} label="Gewichtsstufen" onClick={() => setStepsOpen(true)} />}
              <MenuItem icon={<StickyNote size={14} />} label="Notiz" onClick={() => setNoteOpen(true)} />
              <MenuItem icon={<ArrowUp size={14} />} label="Nach oben" onClick={() => s.moveExercise(session.id, se.uid, -1)} />
              <MenuItem icon={<ArrowDown size={14} />} label="Nach unten" onClick={() => s.moveExercise(session.id, se.uid, 1)} />
            </div>
          )}
          {showCues && (
            <div className="flex flex-col gap-2 rounded-xl bg-raised p-3 text-[calc(13px*var(--dt))]">
              <ul className="flex list-disc flex-col gap-1 pl-4">
                {ex.cues.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              {se.reason && <p className="text-muted">Warum: {se.reason}</p>}
              <a
                className="inline-flex items-center gap-1.5 text-accent"
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(ex.name + ' Ausführung')}`}
                target="_blank"
                rel="noreferrer"
              >
                Video-Anleitung suchen <ExternalLink size={13} />
              </a>
            </div>
          )}
          {/* Details & Begründung – eingeklappt, damit man sofort eintragen kann */}
          <details className="group rounded-2xl bg-raised/60" data-testid="ex-details">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-3 text-[calc(13px*var(--dt))] font-medium [&::-webkit-details-marker]:hidden">
              Details, Verlauf &amp; Begründung
              <ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-3 px-3 pb-3">
          <div className="flex flex-col gap-1 text-[calc(12.5px*var(--dt))] text-muted">
            <span>
              Ziel-RIR {se.targetRir}{last ? '' : ' · Erstes Mal – Gewicht frei wählen'}
            </span>
            {se.why && (
              <span className="rounded-xl bg-raised px-3 py-2 text-[calc(12.5px*var(--dt))] leading-relaxed text-fg/85">
                <span className="font-semibold">Warum diese Übung? </span>
                {se.why}
              </span>
            )}
            {se.setsReason && <span>{se.setsReason}</span>}
          </div>

          {!(((incAdvice && lastW != null && rec != null && rec > lastW) || (decAdvice && lastW != null && rec != null && rec < lastW)) && !se.decision && doneN === 0) && (
          <div className={cn('rounded-xl px-3 py-2.5 text-[calc(13px*var(--dt))]', advice.type === 'increase' ? 'bg-rec-green/10 text-rec-green' : advice.type === 'deload' || advice.type === 'decrease' ? 'bg-rec-orange/10 text-rec-orange' : 'bg-raised text-fg/85')}>
            <span className="flex gap-2">
              <Zap size={14} className="mt-0.5 shrink-0" />
              <span>
                {se.adviceText ?? advice.text}
                {advice.rangeNote && !(se.adviceText ?? advice.text).includes('Zielbereich') && <span className="mt-1 block text-[calc(12px*var(--dt))] opacity-80">{advice.rangeNote}</span>}
              </span>
            </span>
          </div>
          )}

          {/* Letztes Mal & Steigerungsvorschlag */}
          {last && (
            <div className="flex items-center gap-3 rounded-2xl bg-raised px-3.5 py-3">
              <History size={17} className="shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-muted">Letztes Mal · {fmtShortDay(last.date)}</div>
                <div className="tnum mt-0.5 text-[calc(15px*var(--dt))] font-semibold">
                  {new Set(last.sets.map((x) => x.weight)).size > 1 ? (
                    <span className="text-[calc(14px*var(--dt))]">{last.sets.map((x) => `${fmtNum(x.weight)} × ${x.reps}`).join(' · ')}</span>
                  ) : (
                    <>
                      {fmtNum(last.sets[0].weight)} kg <span className="font-normal text-muted">× {last.sets.map((x) => x.reps).join(' / ')} Wdh.</span>
                    </>
                  )}
                </div>
              </div>
              {last.feedback && (
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium', last.feedback === 'hard' ? 'bg-rec-orange/15 text-rec-orange' : last.feedback === 'easy' ? 'bg-accent/15 text-accent' : 'bg-rec-green/15 text-rec-green')}>
                  {last.feedback === 'hard' ? 'war zu schwer' : last.feedback === 'easy' ? 'war zu leicht' : 'war passend'}
                </span>
              )}
            </div>
          )}
          <ExerciseHistory ex={ex} sessions={s.sessions} excludeSessionId={session.id} />
              <p className="px-1 text-[calc(11px*var(--dt))] text-muted">Vorausgefüllt mit der Empfehlung. Ein geändertes Gewicht wird automatisch in die folgenden Sätze übernommen – meist musst du nur die Wiederholungen anpassen.</p>
            </div>
          </details>
          {(noteOpen || !!se.note) && (
            <Input
              id={`note-${se.uid}`}
              placeholder="Notiz zur Übung"
              autoFocus={noteOpen && !se.note}
              value={se.note}
              onChange={(e) => s.patchExercise(session.id, se.uid, { note: e.target.value })}
            />
          )}
        </div>
      )}
      {stepsOpen && <WeightStepsSheet ex={ex} open onClose={() => setStepsOpen(false)} />}
    </Card>
    </SwipeRow>
  );
}

/** Fortschrittsleiste: ein Segment pro Übung, Prozent, Sätze und geschätzte Restzeit */
function WorkoutProgress({ session, now, onJump }: { session: Session; now: number; onJump: (uid: string) => void }) {
  const exercises = useStore((s) => s.exercises);
  const tf = useStore((s) => s.settings.timeFactor || 1);
  const allSessions = useStore((s) => s.sessions);
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const list = session.exercises.filter((e) => !e.skipped && e.sets.length);
  const total = list.reduce((a, e) => a + e.sets.length, 0);
  const done = list.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const pct = total ? Math.round((done / total) * 100) : 0;
  // Gleiche Zeitschätzung wie die Planung (gelernte Satz-/Wechselzeiten, sonst Modell)
  const TE = timeEstimator({ sessions: allSessions, settings: { timeFactor: tf } });
  const remainingMin = Math.round(
    list.reduce((a, e) => {
      const ex = exMap.get(e.exerciseId);
      const open = e.sets.filter((x) => !x.done).length;
      if (!open || !ex) return a;
      const started = e.sets.some((x) => x.done);
      return a + open * TE.perSet(ex, { repMin: e.repMin, repMax: e.repMax, restSec: e.restSec }) + (started ? 0 : TE.setup(ex));
    }, 0),
  );
  const current = currentExercise(session);
  const curIdx = current ? list.indexOf(current) : list.length;
  const elapsedMin = Math.round((now - session.startedAt) / 60000);
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <div className="tnum text-[calc(22px*var(--dt))] font-semibold leading-none tracking-tight">
          {pct}
          <span className="text-[calc(14px*var(--dt))] text-muted">%</span>
        </div>
        <div className="tnum text-[calc(12.5px*var(--dt))] text-muted">
          Übung <span className="font-semibold text-fg">{Math.min(curIdx + 1, list.length)}</span>/{list.length} · Satz{' '}
          <span className="font-semibold text-fg">{done}</span>/{total}
        </div>
      </div>
      {/* Ein Balken: Gesamtfortschritt; feine Trennlinien = Übungen (antippen springt zur Übung).
          Die Knöpfe liegen als 44 pt hohe Schicht über dem 30 pt hohen Balken (volle Tippfläche, Balken bleibt schlank). */}
      <div className="relative">
        <GlowProgress
          height={30}
          value={total ? done / total : 0}
          label={
            done === total && total ? (
              'Geschafft – Training beenden'
            ) : (
              <>
                Noch&nbsp;<span className="font-semibold">{total - done}</span>&nbsp;{total - done === 1 ? 'Satz' : 'Sätze'} · ~{fmtMin(remainingMin)}
              </>
            )
          }
        >
          <div className="pointer-events-none absolute inset-0 flex" aria-hidden>
            {list.map((e, i) => {
              return (
                <div
                  key={e.uid}
                  className={cn('h-full', i < list.length - 1 && 'border-r border-line/[0.07]', e === current && 'bg-fg/[0.03]')}
                  style={{ flex: e.sets.length }}
                />
              );
            })}
          </div>
        </GlowProgress>
        <div className="absolute inset-x-0 -inset-y-[7px] flex">
          {list.map((e) => {
            const d = e.sets.filter((x) => x.done).length;
            return (
              <button
                key={e.uid}
                onClick={() => onJump(e.uid)}
                aria-label={`${exMap.get(e.exerciseId)?.name ?? 'Übung'}: ${d} von ${e.sets.length} Sätzen`}
                className="no-hit no-press h-full"
                style={{ flex: e.sets.length }}
              />
            );
          })}
        </div>
      </div>
      <div className="tnum flex justify-between text-[calc(11px*var(--dt))] text-muted">
        <span className="truncate">{current ? `Jetzt: ${exMap.get(current.exerciseId)?.name ?? ''}` : 'Alle Übungen erledigt – Training beenden'}</span>
        <span className="shrink-0">
          {session.backfill ? 'nachgetragen · Dauer wird geschätzt' : `${fmtMin(elapsedMin)} von ~${fmtMin(session.estMinutes ?? session.plannedMinutes)}`}
        </span>
      </div>
    </div>
  );
}

function Big({ label, value, unit, accent, compact }: { label: string; value: string; unit?: string; accent?: boolean; compact?: boolean }) {
  return (
    <div className={cn('min-w-0 rounded-2xl bg-raised px-2 text-center', compact ? 'py-1.5' : 'py-2.5')}>
      <div className="text-[calc(11px*var(--dt))] font-medium uppercase tracking-wider text-muted">{label}</div>
      <div className={cn('tnum truncate font-semibold leading-tight', compact ? 'text-[calc(16px*var(--dt))]' : 'mt-0.5 text-[calc(19px*var(--dt))]', accent && 'text-accent')}>
        {value}
        {unit && <span className="ml-0.5 text-[calc(12px*var(--dt))] font-medium text-muted">{unit}</span>}
      </div>
    </div>
  );
}

/** Satzzeile: gedrückt halten öffnet die Optionen (Notiz, Muskelversagen, Löschen) */
function PressRow({ onLong, className, children }: { onLong: () => void; className?: string; children: React.ReactNode }) {
  const ref = useLongPress<HTMLDivElement>(onLong);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

function NumStepper({
  invalid,
  id,
  value,
  placeholder,
  decimal,
  disabled,
  onChange,
  onStep,
  label,
}: {
  id: string;
  value: number | null;
  placeholder: string;
  decimal?: boolean;
  disabled?: boolean;
  onChange: (v: number | null) => void;
  onStep: (d: 1 | -1) => void;
  label: string;
  invalid?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value == null ? '' : decimal ? String(value).replace('.', ',') : String(value));
  const tap = (d: 1 | -1) => {
    haptic(8);
    onStep(d);
  };
  // gedrückt halten und hoch/runter ziehen = Wert ändern (ohne mehrfach zu tippen)
  const scrub = useScrub<HTMLDivElement>(onStep, { hold: 260, disabled });
  return (
    <div
      ref={scrub.ref}
      data-scrub
      className={cn(
        'flex h-12 min-w-0 items-center overflow-hidden rounded-xl bg-bg transition-shadow [-webkit-touch-callout:none]',
        disabled && 'opacity-70',
        invalid && 'ring-2 ring-rec-red/70',
        scrub.active && 'scale-[1.03] ring-2 ring-accent shadow-[0_0_16px_rgb(var(--accent)/0.35)]',
      )}
    >
      <RepeatButton disabled={disabled} onStep={() => tap(-1)} className="grid h-full w-9 shrink-0 place-items-center text-muted active:bg-raised disabled:opacity-40" label={`${label} verringern`}>
        <Minus size={16} />
      </RepeatButton>
      <input
        id={id}
        type="text"
        inputMode={decimal ? 'decimal' : 'numeric'}
        enterKeyHint="done"
        autoComplete="off"
        disabled={disabled}
        aria-label={label}
        className="tnum h-full min-w-0 flex-1 bg-transparent text-center text-[calc(18px*var(--dt))] font-semibold text-fg placeholder:text-muted focus:outline-none"
        placeholder={placeholder}
        value={shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
        onBlur={() => {
          if (draft != null) {
            const v = draft.trim().replace(',', '.');
            const n = Number(v);
            if (v === '') onChange(null);
            else if (Number.isFinite(n)) onChange(Math.round(n * 100) / 100);
          }
          setDraft(null);
        }}
      />
      <RepeatButton disabled={disabled} onStep={() => tap(1)} className="grid h-full w-9 shrink-0 place-items-center text-muted active:bg-raised disabled:opacity-40" label={`${label} erhöhen`}>
        <Plus size={16} />
      </RepeatButton>
    </div>
  );
}

function Info({ label, value, sub, accent }: { label: string; value: React.ReactNode; sub?: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-raised px-2.5 py-2">
      <div className="truncate text-[calc(11px*var(--dt))] text-muted">{label}</div>
      <div className={cn('tnum truncate text-[calc(14px*var(--dt))] font-semibold', accent && 'text-accent')}>{value}</div>
      {sub && <div className="tnum truncate text-[calc(11px*var(--dt))] text-muted">{sub}</div>}
    </div>
  );
}

export function ExercisePicker({
  open,
  mode,
  current,
  onClose,
  onPick,
}: {
  open: boolean;
  mode: 'add' | 'swap';
  current?: Exercise;
  onClose: () => void;
  onPick: (e: Exercise, pauseReason?: 'pain' | 'device') => void;
}) {
  const [pauseReason, setPauseReason] = useState<'pain' | 'device' | null>(null);
  const exercises = useStore((s) => s.exercises);
  const pain = useStore((s) => s.checkIns[dateKey()]?.pain);
  const homeSession = useStore((s) => s.sessions.find((x) => x.status === 'active')?.location === 'home');
  const [q, setQ] = useState('');
  const [where, setWhere] = useState<'gym' | 'home' | null>(null);
  const loc = where ?? (homeSession ? 'home' : 'gym');
  const list = exercises.filter(
    (e) => !e.locked && e.id !== current?.id && (q ? true : loc === 'home' ? e.location === 'home' : e.location !== 'home') && e.name.toLowerCase().includes(q.toLowerCase()),
  );
  const same = current ? list.filter((e) => e.primary === current.primary) : [];
  const rest = list.filter((e) => !same.includes(e));
  const groups = MUSCLES.map((m) => ({ m, items: rest.filter((e) => e.primary === m.id) })).filter((g) => g.items.length);
  const row = (e: Exercise) => (
    <button key={e.id} onClick={() => onPick(e, mode === 'swap' ? pauseReason ?? undefined : undefined)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-raised">
      <ExerciseIcon id={e.id} pattern={e.pattern} muscles={e.muscles} size={44} />
      <div className="min-w-0">
        <div className="truncate text-[calc(14px*var(--dt))] font-medium">
          {e.name}
          {painConflict(e, pain).length > 0 && <span className="ml-1.5 rounded-full bg-rec-red/15 px-1.5 py-0.5 text-[calc(11px*var(--dt))] font-semibold text-rec-red">belastet {painConflict(e, pain).map((j) => JOINT_LABEL[j]).join('/')}</span>}
        </div>
        <div className="truncate text-[calc(12px*var(--dt))] text-muted">
          {Object.keys(e.muscles)
            .map((m) => MUSCLE[m as keyof typeof MUSCLE].short)
            .join(', ')}
        </div>
      </div>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title={mode === 'swap' ? `${current?.name ?? 'Übung'} austauschen` : 'Übung hinzufügen'}>
      <Input id="picker-q" placeholder="Suchen…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
      {mode === 'swap' && (
        <div className="mb-3 rounded-xl bg-raised p-2.5">
          <div className="mb-1.5 text-[calc(12px*var(--dt))] text-muted">Grund (optional) – bestimmt, ob {current?.name ?? 'die Übung'} künftig wieder eingeplant wird:</div>
          <div className="flex flex-wrap gap-1.5">
            <Chip active={pauseReason === null} onClick={() => setPauseReason(null)} className="h-8">
              Nur heute
            </Chip>
            <Chip active={pauseReason === 'pain'} onClick={() => setPauseReason('pain')} className="h-8">
              Beschwerden (14 Tage pausieren)
            </Chip>
            <Chip active={pauseReason === 'device'} onClick={() => setPauseReason('device')} className="h-8">
              Gerät fehlt/belegt (7 Tage)
            </Chip>
          </div>
        </div>
      )}
      <div className="mb-3 flex gap-1.5">
        <Chip active={loc === 'gym'} onClick={() => setWhere('gym')} className="h-8">
          Studio
        </Chip>
        <Chip active={loc === 'home'} onClick={() => setWhere('home')} className="h-8">
          Ohne Gym
        </Chip>
      </div>
      {same.length > 0 && (
        <div className="mb-3">
          <div className="label mb-1 px-2">Gleicher Zielmuskel</div>
          {same.map(row)}
        </div>
      )}
      {groups.map((g) => (
        <div key={g.m.id} className="mb-3">
          <div className="label mb-1 px-2">{g.m.label}</div>
          {g.items.map(row)}
        </div>
      ))}
      {!list.length && <p className="py-6 text-center text-[calc(13px*var(--dt))] text-muted">Keine passende Übung. Lege eigene Übungen unter „Übungen“ an.</p>}
      <div className="hidden">
        <Dumbbell />
      </div>
    </Sheet>
  );
}

function MenuItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex h-10 items-center gap-2 rounded-xl bg-bg/60 px-3 text-left text-[calc(13px*var(--dt))] font-medium hover:bg-bg">
      <span className="text-muted">{icon}</span>
      {label}
    </button>
  );
}
