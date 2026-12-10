/**
 * Mahlzeit per Foto oder Beschreibung schätzen (Claude, Bild-/Texteingabe + strukturierte Ausgabe).
 *
 * Anbieter heute: eigener Anthropic-API-Schlüssel, nur auf diesem Gerät gespeichert (nicht im Backup, nicht im Sync).
 * Später erweiterbar auf Supabase: dann ruft `analyzeFoodPhoto` statt des SDKs eine Edge Function auf, die den
 * Schlüssel serverseitig hält – die Rückgabe bleibt gleich, eingetragene Mahlzeiten liegen ohnehin in den App-Daten
 * (Tagebuch + „Meine Lebensmittel“) und gehen dabei nicht verloren.
 */

import { recordUsage } from './aiUsage';

export const AI_KEY_STORAGE = 'stimulus-anthropic-key';
/** Modell für die Foto-Schätzung */
export const FOOD_AI_MODEL = 'claude-opus-5-5';

export function getAiKey(): string | null {
  try {
    return localStorage.getItem(AI_KEY_STORAGE);
  } catch {
    return null;
  }
}
export function setAiKey(k: string | null) {
  try {
    if (k) localStorage.setItem(AI_KEY_STORAGE, k.trim());
    else localStorage.removeItem(AI_KEY_STORAGE);
  } catch {
    /* ignore */
  }
}

export interface FoodGuess {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  confidence: 'hoch' | 'mittel' | 'niedrig';
}
export interface FoodAnalysis {
  items: FoodGuess[];
  /** kurzer Name für das ganze Gericht (z. B. „Hähnchen mit Kartoffeln und Rahmsauce“) */
  dish: string;
  note: string;
  /** Kosten dieser Anfrage in US-Dollar (geschätzt aus den Token-Zahlen) */
  usd: number;
}

export class FoodAiError extends Error {
  constructor(
    public kind: 'nokey' | 'auth' | 'rate' | 'offline' | 'refusal' | 'invalid' | 'other',
    message: string,
  ) {
    super(message);
  }
}

const SYSTEM = `Du schätzt Mahlzeiten auf Fotos für ein Ernährungstagebuch (Krafttraining, Muskelaufbau).
Zerlege das Gericht in seine sichtbaren Bestandteile und schätze für jeden die Menge in Gramm sowie kcal, Eiweiß, Kohlenhydrate und Fett in Gramm für genau diese Menge.
Getränke und Flüssigkeiten (Milch, Joghurt, Soße, Dressing, Öl) immer als eigenen Bestandteil aufführen – z. B. „Müsli“ und „Milch“ getrennt, nicht „Müsli mit Milch“.
Nutze Teller, Besteck und Verpackungen als Größenreferenz. Denke an typisch verwendetes Öl, Butter oder Soße, wenn das Gericht gebraten oder angemacht aussieht, und führe es als eigenen Bestandteil auf.
Schätze realistisch, nicht vorsichtig nach unten. Bewerte deine Sicherheit je Bestandteil (hoch, mittel, niedrig).
Namen auf Deutsch, kurz (z. B. „Reis, gekocht“, „Hähnchenbrust, gebraten“).
Ist auf dem Bild kein Essen zu erkennen, gib eine leere Liste zurück und erkläre es in note.
In dish ein kurzer deutscher Name für das ganze Gericht, wie man es nennen würde (z. B. „Hähnchenbrust mit Kartoffeln und Rahmsauce“, höchstens ~6 Wörter).
In note höchstens ein Satz, z. B. was unsicher ist.`;

const SYSTEM_TEXT = `Du schätzt Essen aus einer kurzen Beschreibung für ein Ernährungstagebuch (Krafttraining, Muskelaufbau).
Zerlege die Beschreibung in Bestandteile und schätze für jeden die Menge in Gramm sowie kcal, Eiweiß, Kohlenhydrate und Fett in Gramm für genau diese Menge.
Mengen und Größen aus der Beschreibung haben Vorrang („2 Scheiben“, „großer“, „300 g“). Fehlt eine Menge, nimm eine typische Portion in Deutschland (z. B. Schokocroissant vom Bäcker ~85 g, Brezel ~90 g, Döner ~400 g, Cappuccino ~200 ml).
Fertigprodukte und Markenartikel mit ihren typischen Nährwerten schätzen. Ein einzelnes Lebensmittel bleibt ein Bestandteil; ein Gericht mit mehreren Komponenten in seine Bestandteile zerlegen, Getränke und Flüssigkeiten (Milch, Soße, Öl) als eigenen Bestandteil.
Schätze realistisch, nicht vorsichtig nach unten. Bewerte deine Sicherheit je Bestandteil (hoch, mittel, niedrig).
Namen auf Deutsch, kurz (z. B. „Schokocroissant“, „Vollkornbrot“, „Butter“).
Ist die Beschreibung kein Essen oder Getränk, gib eine leere Liste zurück und erkläre es in note.
In dish ein kurzer deutscher Name für das Ganze (höchstens ~6 Wörter).
In note höchstens ein Satz, z. B. welche Portionsgröße du angenommen hast.`;

type ImageInput = { data: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' };

/** Foto (JPEG, base64 ohne Präfix) analysieren */
export function analyzeFoodPhoto(image: ImageInput, hint?: string): Promise<FoodAnalysis> {
  return estimateFood({ image, text: hint?.trim() ? `Hinweis vom Nutzer: ${hint.trim()}` : 'Was ist auf dem Teller, und wie viel?' });
}

/** Freitext schätzen, z. B. „Schokocroissant“ oder „2 Scheiben Vollkornbrot mit Butter und Gouda“ */
export function analyzeFoodText(text: string): Promise<FoodAnalysis> {
  const t = text.trim();
  if (!t) return Promise.reject(new FoodAiError('invalid', 'Bitte beschreiben, was du gegessen hast.'));
  return estimateFood({ text: `Gegessen: ${t}` });
}

async function estimateFood(input: { image?: ImageInput; text: string }): Promise<FoodAnalysis> {
  const key = getAiKey();
  if (!key) throw new FoodAiError('nokey', 'Kein API-Schlüssel hinterlegt.');
  // erst bei Bedarf laden – das SDK gehört nicht in den Startup der App
  const [{ default: Anthropic }, { betaZodOutputFormat }, z] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod'), import('zod/v4')]);
  const Schema = z.object({
    items: z.array(
      z.object({
        name: z.string(),
        grams: z.number(),
        kcal: z.number(),
        protein: z.number(),
        carbs: z.number(),
        fat: z.number(),
        confidence: z.enum(['hoch', 'mittel', 'niedrig']),
      }),
    ),
    dish: z.string(),
    note: z.string(),
  });
  // Der Schlüssel gehört dem Nutzer und bleibt auf seinem Gerät – daher ist der direkte Aufruf aus dem Browser hier vertretbar.
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  try {
    const res = await client.beta.messages.parse({
      model: FOOD_AI_MODEL,
      max_tokens: 16000,
      // bei einer (seltenen) Ablehnung übernimmt serverseitig ein passendes Ersatzmodell
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: input.image ? SYSTEM : SYSTEM_TEXT,
      messages: [
        {
          role: 'user',
          content: input.image
            ? [
                { type: 'image', source: { type: 'base64', media_type: input.image.mediaType, data: input.image.data } },
                { type: 'text', text: input.text },
              ]
            : input.text,
        },
      ],
      // Text ist eine einfache Schätzung → niedriger Aufwand (schneller, günstiger); Fotos brauchen mehr Hinsehen
      output_config: { format: betaZodOutputFormat(Schema), ...(input.image ? {} : { effort: 'low' as const }) },
    });
    // auch abgelehnte Anfragen werden abgerechnet – daher immer verbuchen
    const cost = recordUsage(res.model || FOOD_AI_MODEL, res.usage ?? {});
    if (res.stop_reason === 'refusal') throw new FoodAiError('refusal', input.image ? 'Das Bild konnte nicht ausgewertet werden.' : 'Die Beschreibung konnte nicht ausgewertet werden.');
    const out = res.parsed_output;
    if (!out) throw new FoodAiError('invalid', 'Die Antwort war unvollständig – bitte nochmal versuchen.');
    return {
      note: out.note,
      dish: out.dish?.trim() || '',
      usd: cost.usd,
      items: out.items
        .filter((i) => i.grams > 0 && i.kcal >= 0)
        .map((i) => ({ ...i, grams: Math.round(i.grams), kcal: Math.round(i.kcal), protein: Math.round(i.protein * 10) / 10, carbs: Math.round(i.carbs * 10) / 10, fat: Math.round(i.fat * 10) / 10 })),
    };
  } catch (e) {
    if (e instanceof FoodAiError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new FoodAiError('auth', 'Der API-Schlüssel wurde abgelehnt – bitte im Profil prüfen.');
    if (e instanceof Anthropic.RateLimitError) throw new FoodAiError('rate', 'Zu viele Anfragen – bitte kurz warten.');
    if (e instanceof Anthropic.APIConnectionError) throw new FoodAiError('offline', 'Keine Verbindung – bitte Internet prüfen.');
    if (e instanceof Anthropic.BadRequestError) throw new FoodAiError('other', `Anfrage abgelehnt: ${e.message}`);
    if (e instanceof Anthropic.APIError) throw new FoodAiError('other', `Fehler ${e.status ?? ''}: ${e.message}`);
    throw new FoodAiError('other', (e as Error).message || 'Unbekannter Fehler');
  }
}

/** Foto verkleinern (max. 1280 px, JPEG) – spart Datenvolumen und Kosten, reicht für die Erkennung */
export async function shrinkPhoto(file: File, max = 1280): Promise<{ data: string; mediaType: 'image/jpeg'; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, err) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => err(new Error('Bild konnte nicht gelesen werden'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL('image/jpeg', 0.82);
    return { data: preview.split(',')[1], mediaType: 'image/jpeg', preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}
