/** 3D-Render-Bilder der Standardübungen (erzeugt mit Higgsfield / GPT Image), als WebP gebündelt */
const files = import.meta.glob('../assets/exercises/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
/** helle Varianten (Hintergrund freigestellt, scripts/light-images.py) für das helle Design */
const lightFiles = import.meta.glob('../assets/exercises/light/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const lightThumbFiles = import.meta.glob('../assets/exercises/light/thumb/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const byName = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([p, u]) => [p.split('/').pop()!.replace('.webp', ''), u]));
const lightById = byName(lightFiles);
const lightThumbById = byName(lightThumbFiles);
/** helles Design aktiv? (am <html> gesetzt, siehe lib/theme.ts) */
export const isLightTheme = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';

const byId: Record<string, string> = {};
for (const [path, url] of Object.entries(files)) {
  const id = path.split('/').pop()!.replace('.webp', '');
  byId[id] = url;
}

/** Übungen ohne eigenes Rendering, die das Bild einer gleichen Bewegung nutzen */
const ALIAS: Record<string, string> = {};

/** Vorschaubilder für kleine Quadrate: Motiv freigestellt und mittig mit gleichem Rand (scripts/make-thumbs.py) */
const thumbFiles = import.meta.glob('../assets/exercises/thumb/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const thumbById: Record<string, string> = {};
for (const [path, url] of Object.entries(thumbFiles)) thumbById[path.split('/').pop()!.replace('.webp', '')] = url;

export function exerciseThumb(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const k = thumbById[id] ? id : ALIAS[id];
  if (k && isLightTheme() && lightThumbById[k]) return lightThumbById[k];
  return (k && thumbById[k]) || exerciseImage(id);
}

export function exerciseImage(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const k = byId[id] ? id : ALIAS[id];
  if (k && isLightTheme() && lightById[k]) return lightById[k];
  return k ? byId[k] : undefined;
}

/** Hintergrundfarbe der Renderings, damit Kacheln nahtlos wirken */
export const IMAGE_BG = 'rgb(var(--img-bg))';
