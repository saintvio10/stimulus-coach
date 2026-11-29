import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, TimerReset, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { fmtClock, fmtNum } from '../lib/utils';
import { LiveAdjustBanner } from './LiveAdjustBanner';
import { useFocusRequest, useRouter } from '../lib/hooks';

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

  useEffect(() => {
    if (!timer) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timer]);

  const left = timer ? (timer.pausedLeft != null ? timer.pausedLeft : (timer.endsAt - now) / 1000) : 0;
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
  const nextSe = activeSession?.exercises.find((e) => !e.skipped && e.sets.some((x) => !x.done));
  const nextEx = nextSe ? exercises.find((e) => e.id === nextSe.exerciseId) : undefined;
  const nextIdx = nextSe ? nextSe.sets.findIndex((x) => !x.done) : -1;
  const nextSet = nextSe && nextIdx >= 0 ? nextSe.sets[nextIdx] : null;
  const nw = nextSet ? nextSet.weight ?? nextSe!.recWeight : null;
  const bwEx = nextEx?.equipment === 'bodyweight';
  const frac = Math.max(0, Math.min(1, left / timer.total));
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom,0px))] z-40 flex justify-center px-4 lg:bottom-6 lg:left-64">
      <div
        className={`pointer-events-auto w-full max-w-md animate-fade-up overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl ${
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
          <TimerReset size={18} className={done ? 'text-rec-green' : 'text-accent'} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-muted" data-testid="rest-head">
              {done ? 'Pause vorbei' : `Satzpause · ${fmtClock(timer.total)} min`}
              {timer.pausedLeft != null && <span className="ml-1.5">· pausiert</span>}
            </div>
            <div className="tnum mt-1 text-[30px] font-semibold leading-none tracking-tight" data-testid="rest-left">{done ? 'Los geht’s' : fmtClock(left)}</div>
          </div>
          {hasActive && <Maximize2 size={15} className="shrink-0 text-muted" />}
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
          <button className="grid h-9 w-9 place-items-center rounded-full bg-bg/60 text-muted hover:text-fg" onClick={stop} aria-label="Timer beenden">
            <X size={16} />
          </button>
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
