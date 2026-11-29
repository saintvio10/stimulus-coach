/** 3D-Render-Bilder der Standardübungen (erzeugt mit Higgsfield / GPT Image), als WebP gebündelt */
const files = import.meta.glob('../assets/exercises/*.webp', { eager: true, import: 'default' }) as Record<string, string>;

const byId: Record<string, string> = {};
for (const [path, url] of Object.entries(files)) {
  const id = path.split('/').pop()!.replace('.webp', '');
  byId[id] = url;
}

/** Übungen ohne eigenes Rendering, die das Bild einer gleichen Bewegung nutzen */
const ALIAS: Record<string, string> = { 'lat-pulldown-bar': 'lat-pulldown' };

/** Vorschaubilder für kleine Quadrate: Motiv freigestellt und mittig mit gleichem Rand (scripts/make-thumbs.py) */
const thumbFiles = import.meta.glob('../assets/exercises/thumb/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const thumbById: Record<string, string> = {};
for (const [path, url] of Object.entries(thumbFiles)) thumbById[path.split('/').pop()!.replace('.webp', '')] = url;

export function exerciseThumb(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const k = thumbById[id] ? id : ALIAS[id];
  return (k && thumbById[k]) || exerciseImage(id);
}

export function exerciseImage(id: string | undefined): string | undefined {
  return id ? byId[id] ?? (ALIAS[id] ? byId[ALIAS[id]] : undefined) : undefined;
}

/** Hintergrundfarbe der Renderings, damit Kacheln nahtlos wirken */
export const IMAGE_BG = '#262628';
