import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/geist-mono';
import './index.css';

/**
 * Dynamic Type (Apple: accessibility.md › Vision – „Support larger text sizes“): Safari kennt die systemweite Textgröße
 * als Schriftstil „-apple-system-body“ (Standard 17 pt). Daraus ein Faktor, mit dem alle Schriftgrößen der App skalieren;
 * begrenzt auf 0,85–1,5, damit Karten und Ringe mit fester Größe nicht zerfallen.
 */
function applyDynamicType() {
  try {
    if (!window.CSS?.supports?.('font', '-apple-system-body')) return;
    const probe = document.createElement('span');
    probe.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden;pointer-events:none';
    probe.textContent = 'x';
    document.body.appendChild(probe);
    const px = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    if (!px) return;
    const dt = Math.min(1.5, Math.max(0.85, px / 17));
    document.documentElement.style.setProperty('--dt', String(Math.round(dt * 100) / 100));
  } catch {
    /* ohne Unterstützung bleibt die Standardgröße */
  }
}
applyDynamicType();
// Textgröße kann sich ändern, während die App im Hintergrund ist
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && applyDynamicType());
// iOS Safari zeigt :active (Druck-Feedback) erst, wenn irgendwo ein touchstart-Listener hängt
document.addEventListener('touchstart', () => {}, { passive: true });
import App from './App';
import { startWriterLock } from './lib/tabLock';

// nur eine schreibende Instanz (mehrere Tabs/Fenster) – vor dem ersten Rendern
startWriterLock();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Service Worker nur im normalen (PWA-)Build registrieren
if (import.meta.env.MODE !== 'single' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}
