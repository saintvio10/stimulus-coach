import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Minus, Plus, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { fmtClock, fmtNum } from '../lib/utils';
import { LiveAdjustBanner } from './LiveAdjustBanner';
import { useFocusRequest, useRouter } from '../lib/hooks';
import { haptic, useSwipeAdjust } from '../lib/gestures';
import { RestRing } from './RestRing';
import { cn } from '../lib/utils';
import { currentExercise } from '../engine/current';

let audioCtx: AudioContext | null = null;
export function unlockAudio() {
  try {
    audioCtx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
  } catch {
    /* kein Audio */
  }
}
function beep() {
  try {
    unlockAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    [0, 0.22, 0.44].forEach((d, i) => {
      const o = audioCtx!.createOscillator();
      const g = audioCtx!.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      o.connect(g).connect(audioCtx!.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.2);
    });
  } catch {
    /* ignore */
  }
}

/** kurzer Tick für den Countdown der letzten Sekunden */
export function tick(high = false) {
  try {
    unlockAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = high ? 1046 : 660;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0);
    o.stop(t0 + 0.1);
  } catch {
    /* ignore */
  }
}

/** Countdown der letzten 3 Sekunden: je ein kurzer Ton + Vibration (einmal pro Sekunde und Timer) */
export function useCountdownCue(left: number, key: number | null, settings: { sound?: boolean; vibrate?: boolean }, paused: boolean) {
  const last = useRef<string>('');
  const sec = Math.ceil(left);
  useEffect(() => {
    if (key == null || paused || sec < 1 || sec > 3) return;
    const k = `${key}:${sec}`;
    if (last.current === k) return;
    last.current = k;
    if (settings.sound) tick();
    if (settings.vibrate) haptic(35);
  }, [sec, key, paused, settings.sound, settings.vibrate]);
}

export async function requestNotify(): Promise<boolean> {
  try {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    const r = await Notification.requestPermission();
    return r === 'granted';
  } catch {
    return false;
  }
}

function notify(label: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const body = `Pause vorbei – nächster Satz: ${label}`;
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.ready.then((r) => r.showNotification('Stimulus', { body, tag: 'rest', icon: './icon-192.png' })).catch(() => {});
    } else new Notification('Stimulus', { body, tag: 'rest' });
  } catch {
    /* ignore */
  }
}

export function RestTimer() {
  const timer = useStore((s) => s.timer);
  const settings = useStore((s) => s.settings);
  const stop = useStore((s) => s.stopTimer);
  const adjust = useStore((s) => s.adjustTimer);
  const activeSession = useStore((s) => s.sessions.find((x) => x.status === 'active'));
  const exercises = useStore((s) => s.exercises);
  const hasActive = !!activeSession;
  const go = useRouter((r) => r.go);
  const requestFocus = useFocusRequest((f) => f.request);
  const openFocus = () => {
    if (!hasActive) return;
    if (useRouter.getState().route !== 'training') go('training');
    requestFocus();
  };
  const [now, setNow] = useState(Date.now());
  const fired = useRef<number | null>(null);
  // ausgeblendet (läuft weiter als kleine Anzeige) – gilt nur für diese Pause; die nächste Pause erscheint wieder groß
  const startKey = timer ? timer.endsAt - timer.total * 1000 : null;
  const [hiddenFor, setHiddenFor] = useState<number | null>(null);
  const minimized = startKey != null && hiddenFor === startKey;

  useEffect(() => {
    if (!timer) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timer]);

  const left = timer ? (timer.pausedLeft != null ? timer.pausedLeft : (timer.endsAt - now) / 1000) : 0;
  useCountdownCue(left, timer ? timer.endsAt - timer.total * 1000 : null, settings, timer?.pausedLeft != null);
  // auf der Karte waagerecht wischen: ±15 s je Schritt
  const swipe = useSwipeAdjust<HTMLDivElement>((d) => adjust(d), { step: 15, disabled: !timer || left <= 0 });
  useEffect(() => {
    if (!timer || left > 0 || fired.current === timer.endsAt) return;
    fired.current = timer.endsAt;
    if (settings.sound) beep();
    if (settings.vibrate) {
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {
        /* ignore */
      }
    }
    if (settings.notifications && document.visibilityState !== 'visible') notify(timer.label);
    else if (settings.notifications) notify(timer.label);
    const t = setTimeout(() => stop(), 6000);
    return () => clearTimeout(t);
  }, [left, timer, settings, stop]);

  if (!timer) return null;
  const done = left <= 0;
  // Satzvorschau: was kommt als Nächstes?
  const nextSe = activeSession ? currentExercise(activeSession) : undefined;
  const nextEx = nextSe ? exercises.find((e) => e.id === nextSe.exerciseId) : undefined;
  const nextIdx = nextSe ? nextSe.sets.findIndex((x) => !x.done) : -1;
  const nextSet = nextSe && nextIdx >= 0 ? nextSe.sets[nextIdx] : null;
  const nw = nextSet ? nextSet.weight ?? nextSe!.recWeight : null;
  const bwEx = nextEx?.equipment === 'bodyweight';
  const frac = Math.max(0, Math.min(1, left / timer.total));
  if (minimized)
    return (
      <div className="pointer-events-none fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] right-3 z-40 lg:bottom-6" data-testid="rest-mini">
        <div className={cn('pointer-events-auto flex animate-fade-up items-center rounded-full border py-1 pl-1 pr-1 shadow-xl backdrop-blur-xl', done ? 'border-rec-green/40 bg-rec-green/20' : 'border-line/10 bg-raised/90')}>
          <button type="button" onClick={() => setHiddenFor(null)} aria-label="Pausen-Timer wieder einblenden" className="flex items-center gap-2 pr-2">
            <RestRing frac={frac} left={left} done={done} size={34} stroke={3.5}>
              <span className={cn('text-[9px] font-bold', done ? 'text-rec-green' : 'text-muted')}>{done ? '✓' : ''}</span>
            </RestRing>
            <span className={cn('tnum text-[15px] font-semibold', done && 'text-rec-green')} data-testid="rest-mini-left">
              {done ? 'Los' : fmtClock(left)}
            </span>
          </button>
          <button type="button" onClick={stop} aria-label="Timer beenden" className="grid h-7 w-7 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg">
            <X size={13} />
          </button>
        </div>
      </div>
    );
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom,0px))] z-40 flex justify-center px-4 lg:bottom-6 lg:left-64">
      <div
        ref={swipe.ref}
        style={{ touchAction: 'pan-y', transform: swipe.dragX ? `translateX(${swipe.dragX}px)` : undefined }}
        className={`pointer-events-auto w-full max-w-md animate-fade-up overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl transition-transform ${
          done ? 'border-rec-green/40 bg-rec-green/15' : 'border-line/10 bg-raised/90'
        }`}
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            type="button"
            onClick={openFocus}
            aria-label="Fokus-Modus der aktuellen Übung öffnen"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
          <RestRing frac={frac} left={left} done={done} size={58} stroke={5}>
            <span className={cn('tnum text-[11px] font-bold', done ? 'text-rec-green' : 'text-muted')}>{done ? '✓' : `${Math.round(frac * 100)}%`}</span>
          </RestRing>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-muted" data-testid="rest-head">
              {done ? 'Pause vorbei' : `Satzpause · ${fmtClock(timer.total)} min`}
              {timer.pausedLeft != null && <span className="ml-1.5">· pausiert</span>}
            </div>
            <div className="tnum mt-1 flex items-baseline gap-2 text-[30px] font-semibold leading-none tracking-tight" data-testid="rest-left">
              {done ? 'Los geht’s' : fmtClock(left)}
              {swipe.sum !== 0 && (
                <span className={cn('animate-fade-up text-[14px] font-bold', swipe.sum > 0 ? 'text-accent' : 'text-rec-orange')} data-testid="rest-delta">
                  {swipe.sum > 0 ? '+' : '−'}
                  {Math.abs(swipe.sum)} s
                </span>
              )}
            </div>
            {!done && <div className="mt-1 truncate whitespace-nowrap text-[10.5px] text-muted/80">↔ wischen: ±15 s</div>}
          </div>
          </button>
          {!done && (
            <>
              <button className="grid h-9 w-9 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg" onClick={() => adjust(-15)} aria-label="15 Sekunden weniger">
                <Minus size={16} />
              </button>
              <button className="grid h-9 w-9 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg" onClick={() => adjust(15)} aria-label="15 Sekunden mehr">
                <Plus size={16} />
              </button>
            </>
          )}
          {done ? (
            <button className="grid h-9 w-9 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg" onClick={stop} aria-label="Timer beenden">
              <X size={16} />
            </button>
          ) : (
            <button
              className="grid h-9 w-9 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg"
              onClick={() => {
                haptic(8);
                setHiddenFor(startKey);
              }}
              aria-label="Timer ausblenden – läuft weiter"
              data-testid="rest-hide"
            >
              <ChevronDown size={18} />
            </button>
          )}
        </div>
        {nextSe && nextEx && nextSet && (
          <button onClick={openFocus} className="flex w-full items-center gap-2 border-t border-line/[0.06] px-4 py-2.5 text-left text-[12.5px]">
            <span className="shrink-0 text-muted">Als Nächstes</span>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold">{nextEx.name}</span> <span className="text-muted">· Satz {nextIdx + 1}/{nextSe.sets.length}</span>
            </span>
            <span className="tnum shrink-0 rounded-full bg-fg/10 px-2 py-0.5 font-semibold">
              {bwEx && !nw ? 'KG' : nw != null ? `${fmtNum(nw)} kg` : '– kg'} × {nextSet.reps ?? nextSe.repMin}
              {nextEx.unilateral ? ' je Arm' : ''}
            </span>
            <span className="tnum shrink-0 text-muted">RIR {nextSet.rir ?? nextSe.targetRir}</span>
          </button>
        )}
        {activeSession && nextSe && nextEx && (
          <div className="px-3 pb-3 empty:hidden">
            <LiveAdjustBanner sessionId={activeSession.id} se={nextSe} ex={nextEx} compact />
          </div>
        )}
        <div className="h-[3px] bg-line/[0.06]" aria-hidden>
          <div
            data-testid="rest-line"
            className={`h-full ${done ? 'bg-rec-green' : 'bg-accent'} transition-[width] duration-300 ease-linear`}
            style={{ width: `${(done ? 0 : frac) * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
}
