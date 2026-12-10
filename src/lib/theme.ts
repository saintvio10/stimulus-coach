import { useEffect, useState } from 'react';
import { useStore } from './store';

export type ThemePref = 'dark' | 'light' | 'system';
const KEY = 'stimulus-theme';
let fadeTimer: ReturnType<typeof setTimeout> | undefined;

const effective = (pref: ThemePref): 'dark' | 'light' =>
  pref === 'system' ? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref;

/** Thema am <html> setzen (+ Statusleisten-/Browserfarbe) und für den nächsten Start merken (kein Aufblitzen) */
export function applyTheme(pref: ThemePref) {
  const eff = effective(pref);
  const root = document.documentElement;
  // Wechsel Hell ↔ Dunkel weich überblenden statt hart umzuschalten (kein greller Helligkeitssprung)
  if ((root.dataset.theme === 'light') !== (eff === 'light') && document.visibilityState === 'visible') {
    root.classList.add('theme-fade');
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), 400);
  }
  if (eff === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', eff === 'light' ? '#f2f2f7' : '#000000');
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content', eff === 'light' ? 'default' : 'black-translucent');
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* ignore */
  }
}

/** folgt der Einstellung – bei „System“ auch dem Wechsel von Hell/Dunkel im Betriebssystem.
 * Setzt das Thema schon beim Rendern (idempotent), damit Bilder/Videos sofort die passende Variante wählen. */
export function useTheme(): 'dark' | 'light' {
  const pref = useStore((s) => (s.settings.theme ?? 'dark') as ThemePref);
  const hydrated = useStore((s) => s.hydrated);
  const [, force] = useState(0);
  useEffect(() => {
    if (pref !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    const on = () => force((x) => x + 1);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, [pref]);
  const eff = effective(pref);
  if (hydrated && (document.documentElement.dataset.theme === 'light') !== (eff === 'light')) applyTheme(pref);
  else if (hydrated) {
    try {
      if (localStorage.getItem(KEY) !== pref) localStorage.setItem(KEY, pref);
    } catch {
      /* ignore */
    }
  }
  return eff;
}
