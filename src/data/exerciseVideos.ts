/**
 * Bewegungsvideos der Übungen (KI-generiert aus den Übungsbildern, vor- und rückwärts als nahtlose Schleife).
 * Liegen als eigene Dateien unter public/videos/ und werden erst beim Antippen von „Bewegung“ geladen.
 * Im Einzeldatei-Build (Artifact) gibt es keine Videos – dort bleibt die gezeichnete Animation.
 */
import { VIDEO_IDS } from './exerciseVideoIds';

/** alle Videos (aktuelles Design) vorab laden – landen über den Service Worker im Offline-Cache */
export async function cacheAllVideos(onProgress?: (done: number, total: number) => void): Promise<number> {
  const urls = [...VIDEO_IDS].map((id) => exerciseVideo(id)).filter((u): u is string => !!u);
  let ok = 0;
  for (const [i, u] of urls.entries()) {
    try {
      const r = await fetch(u);
      if (r.ok) {
        await r.arrayBuffer();
        ok++;
      }
    } catch {
      /* offline – später erneut */
    }
    onProgress?.(i + 1, urls.length);
  }
  return ok;
}

export function exerciseVideo(id: string | undefined): string | undefined {
  if (!id || import.meta.env.MODE === 'single' || !VIDEO_IDS.has(id)) return undefined;
  // helles Design: Variante mit hellem Hintergrund (gleiche Bewegung, freigestellt)
  const light = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
  return `${import.meta.env.BASE_URL}videos/${light ? 'light/' : ''}${id}.mp4`;
}
