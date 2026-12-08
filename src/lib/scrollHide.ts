import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * Leisten beim Runterscrollen ausblenden, beim Hochscrollen sofort wieder zeigen (mehr Fläche für Inhalte).
 * Nahe am Seitenanfang immer sichtbar. Ein gemeinsamer Zustand, damit Navigation, Trainingskopf und Timer
 * sich gleich verhalten.
 */
export const useScrollHide = create<{ hidden: boolean; set: (v: boolean) => void }>((set) => ({ hidden: false, set: (hidden) => set({ hidden }) }));

const TOP_ZONE = 64; // px: hier immer sichtbar
const DOWN = 8; // px Richtung runter, bevor ausgeblendet wird
const UP = 6; // px Richtung hoch, bevor wieder eingeblendet wird

/** einmal in der App: Scroll-Richtung beobachten */
export function useScrollHideListener() {
  useEffect(() => {
    let last = window.scrollY;
    let acc = 0;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        const d = y - last;
        last = y;
        const st = useScrollHide.getState();
        // ganz oben, oder Seite zu kurz zum Scrollen → immer zeigen
        if (y < TOP_ZONE || document.documentElement.scrollHeight - window.innerHeight < 160) {
          acc = 0;
          if (st.hidden) st.set(false);
          return;
        }
        // Richtungswechsel setzt den Zähler zurück; kleine Wackler (iOS) zählen nicht
        acc = Math.sign(d) === Math.sign(acc) ? acc + d : d;
        if (acc > DOWN && !st.hidden) st.set(true);
        else if (acc < -UP && st.hidden) st.set(false);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}

/** weiche Kurve für alle ein-/ausgleitenden Leisten (schnell los, sanft auslaufen) */
export const SLIDE = 'transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform';
