import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, PlayCircle } from 'lucide-react';
import type { Exercise } from '../lib/types';
import { exerciseImage, IMAGE_BG } from '../data/exerciseImages';
import { exerciseVideo } from '../data/exerciseVideos';
import { ExerciseAnimation } from './ExerciseAnimation';
import { cn } from '../lib/utils';

/**
 * Große Übungsdarstellung: Bewegungsvideo spielt automatisch, falls vorhanden; sonst 3D-Render mit Umschalter zur Animation.
 * Eigene Übungen ohne Bild zeigen direkt die Animation.
 */
export function ExerciseVisual({ ex, className, dark }: { ex: Exercise; className?: string; dark?: boolean }) {
  const src = exerciseImage(ex.id);
  const video = exerciseVideo(ex.id);
  // Mit Video: Bewegung startet sofort beim Öffnen (stumm, Schleife); „Bild“ schaltet aufs Standbild
  const [anim, setAnim] = useState(!!video);
  const showImg = src && !anim;
  const showVideo = anim && !!video;
  return (
    <div className={cn('absolute inset-0', className)} style={showImg || showVideo ? { background: IMAGE_BG } : undefined}>
      {showImg ? (
        <img src={src} alt={`${ex.name} – Ausführung`} className="h-full w-full object-contain" draggable={false} />
      ) : showVideo ? (
        <AutoVideo
          key={video}
          src={video}
          poster={src}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          label={`${ex.name} – Bewegung`}
          dark={dark}
        />
      ) : (
        <ExerciseAnimation pattern={ex.pattern} muscles={ex.muscles} className="h-full w-full p-5" />
      )}
      {src && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAnim(!anim);
          }}
          className={cn(
            'absolute bottom-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[calc(12px*var(--dt))] font-medium backdrop-blur',
            dark ? 'bg-fg/10 text-fg' : 'bg-bg/60 text-fg',
          )}
          aria-label={anim ? 'Bild anzeigen' : 'Bewegung als Animation anzeigen'}
        >
          {anim ? <ImageIcon size={13} /> : <PlayCircle size={13} />}
          {anim ? 'Bild' : 'Bewegung'}
        </button>
      )}
    </div>
  );
}

/**
 * Bewegungsvideo, das auch auf dem iPhone sicher startet: React setzt `muted` nicht als HTML-Attribut – ohne das
 * Attribut blockiert iOS Safari das automatische Abspielen (es bleibt beim Standbild). Deshalb hier gesetzt und
 * `play()` aktiv aufgerufen. Wird Autoplay trotzdem blockiert (z. B. Stromsparmodus), erscheint ein Abspielknopf.
 */
function AutoVideo({ src, poster, label, dark }: { src: string; poster?: string; label: string; dark?: boolean; autoPlay?: boolean; loop?: boolean; muted?: boolean; playsInline?: boolean; preload?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const start = () => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    v.defaultMuted = true;
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    const p = v.play();
    if (p && typeof p.then === 'function') p.then(() => setBlocked(false)).catch(() => setBlocked(true));
  };
  useEffect(() => {
    start();
    const onVis = () => document.visibilityState === 'visible' && start();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <video ref={ref} src={src} poster={poster} autoPlay loop muted playsInline preload="auto" aria-label={label} className="h-full w-full object-contain" onPlaying={() => setBlocked(false)} />
      {blocked && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            start();
          }}
          className={cn('absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full backdrop-blur', dark ? 'bg-fg/20 text-fg' : 'bg-bg/70 text-fg')}
          aria-label="Bewegung abspielen"
        >
          <PlayCircle size={28} />
        </button>
      )}
    </>
  );
}
