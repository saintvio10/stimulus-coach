/**
 * Bewegungsvideos der Übungen (KI-generiert aus den Übungsbildern, vor- und rückwärts als nahtlose Schleife).
 * Liegen als eigene Dateien unter public/videos/ und werden erst beim Antippen von „Bewegung“ geladen.
 * Im Einzeldatei-Build (Artifact) gibt es keine Videos – dort bleibt die gezeichnete Animation.
 */
import { VIDEO_IDS } from './exerciseVideoIds';

export function exerciseVideo(id: string | undefined): string | undefined {
  if (!id || import.meta.env.MODE === 'single' || !VIDEO_IDS.has(id)) return undefined;
  // helles Design: Variante mit hellem Hintergrund (gleiche Bewegung, freigestellt)
  const light = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
  return `${import.meta.env.BASE_URL}videos/${light ? 'light/' : ''}${id}.mp4`;
}
