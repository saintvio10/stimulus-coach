import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/utils';
import { SLIDE, useScrollHide } from '../lib/scrollHide';

/**
 * Leiste, die beim Scrollen oben haften bleibt (unter der Statusleiste) und – wie die Navigation – beim Runterscrollen
 * wegsgleitet und beim Hochscrollen wieder erscheint. Hintergrund nur, solange sie haftet; im Ruhezustand sieht sie aus wie vorher.
 */
export function StickyBar({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  const hidden = useScrollHide((x) => x.hidden);
  const ref = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const top = parseFloat(getComputedStyle(el).top) || 0;
      setStuck(window.scrollY > 0 && el.getBoundingClientRect().top <= top + 1);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  const away = stuck && hidden;
  return (
    <div
      ref={ref}
      data-testid={testId}
      data-stuck={stuck ? 'true' : 'false'}
      data-hidden={away ? 'true' : 'false'}
      className={cn(
        'sticky top-[env(safe-area-inset-top,0px)] z-20 -mx-4 px-4 sm:mx-0 sm:px-0',
        SLIDE,
        // statt Kante/Schatten: Inhalt läuft weich unter die Leiste (Scroll-Edge-Effekt)
        stuck && 'bg-bg/90 backdrop-blur-xl after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:from-bg/90 after:to-transparent after:content-[""] before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top,0px)] before:bg-bg/90 before:content-[""]',
        away && 'pointer-events-none -translate-y-[calc(100%+env(safe-area-inset-top,0px)+8px)] opacity-0',
        className,
      )}
    >
      {children}
    </div>
  );
}
