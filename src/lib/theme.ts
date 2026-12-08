import { useEffect } from 'react';
import { useStore } from './store';

export type ThemePref = 'dark' | 'light' | 'system';
const KEY = 'stimulus-theme';

const effective = (pref: ThemePref): 'dark' | 'light' =>
  pref === 'system' ? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref;

/** Thema am <html> setzen (+ Statusleisten-/Browserfarbe) und für den nächsten Start merken (kein Aufblitzen) */
export function applyTheme(pref: ThemePref) {
  const eff = effective(pref);
  const root = document.documentElement;
  if (eff === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', eff === 'light' ? '#f2f2f7' : '#09090b');
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content', eff === 'light' ? 'default' : 'black-translucent');
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* ignore */
  }
}

/** folgt der Einstellung – bei „System“ auch dem Wechsel von Hell/Dunkel im Betriebssystem */
export function useTheme() {
  const pref = useStore((s) => (s.settings.theme ?? 'dark') as ThemePref);
  const hydrated = useStore((s) => s.hydrated);
  useEffect(() => {
    if (!hydrated) return;
    applyTheme(pref);
    if (pref !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    const on = () => applyTheme('system');
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, [pref, hydrated]);
}
