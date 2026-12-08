import { useEffect } from 'react';
import { useStore } from './store';

/**
 * Produktbilder lokal speichern: Open-Food-Facts-Links werden einmal geladen, auf 160 px verkleinert und als kleines JPEG
 * (data-URL, ~5–10 KB) im Lebensmittel abgelegt. Danach sind sie offline da, im Backup enthalten und auf anderen Geräten
 * sichtbar. Klappt das Laden nicht (offline, CORS), bleibt der Link – der Service Worker hält das Bild dann im Cache.
 */
export async function localizeImage(url: string, max = 160, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetcher(url, { mode: 'cors' });
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

const tried = new Set<string>();

/** im Hintergrund: alle Lebensmittel mit Bild-Link nach und nach lokal speichern */
export function useLocalizeFoodImages() {
  const foods = useStore((s) => s.foods);
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const todo = (foods ?? []).filter((f) => f.image?.startsWith('https://') && !tried.has(f.id));
    if (!todo.length) return;
    let live = true;
    (async () => {
      for (const f of todo.slice(0, 20)) {
        if (!live) return;
        tried.add(f.id);
        const d = await localizeImage(f.image!);
        if (d && live) useStore.getState().setFoodImage(f.id, d);
      }
    })();
    return () => {
      live = false;
    };
  }, [foods]);
}
