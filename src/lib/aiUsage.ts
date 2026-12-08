/**
 * Kosten der Foto-Erkennung mitzählen – nur auf diesem Gerät (wie der Schlüssel; nicht im Backup, nicht im Sync).
 * Grundlage sind die Token-Zahlen, die die API bei jeder Antwort mitschickt, und die Listenpreise je Modell.
 * Verbindlich ist die Abrechnung in der Anthropic Console – dies ist eine sehr genaue Schätzung.
 */

export const AI_USAGE_STORAGE = 'stimulus-ai-usage';

export const AI_USAGE_EVENT = 'stimulus-ai-usage';

export interface AiUsageEntry {
  at: number;
  model: string;
  input: number;
  output: number;
  usd: number;
}

/** Listenpreise in US-Dollar je 1 Mio. Token [Eingabe, Ausgabe] */
const PRICES: [prefix: string, input: number, output: number][] = [
  ['claude-opus-5-5', 4, 20],
  ['claude-fable-5-2', 8, 40],
  ['claude-sonnet-5-5', 2, 10],
  ['claude-haiku-5-5', 0.1, 0.5],
];
const DEFAULT_PRICE: [number, number] = [4, 20];

export interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Kosten einer Antwort in US-Dollar */
export function costOf(model: string, u: UsageLike): number {
  const p = PRICES.find(([pre]) => model.startsWith(pre));
  const [pin, pout] = p ? [p[1], p[2]] : DEFAULT_PRICE;
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.05;
  return (input * pin + (u.output_tokens ?? 0) * pout) / 1e6;
}

export function loadUsage(): AiUsageEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(AI_USAGE_STORAGE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Antwort verbuchen; gibt den Eintrag zurück */
export function recordUsage(model: string, u: UsageLike, now = Date.now()): AiUsageEntry {
  const e: AiUsageEntry = {
    at: now,
    model,
    input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    output: u.output_tokens ?? 0,
    usd: costOf(model, u),
  };
  try {
    const all = loadUsage();
    all.push(e);
    localStorage.setItem(AI_USAGE_STORAGE, JSON.stringify(all.slice(-3000)));
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new Event(AI_USAGE_EVENT));
  } catch {
    /* ignore (z. B. in Tests ohne window) */
  }
  return e;
}

export interface UsageSummary {
  today: { usd: number; n: number };
  month: { usd: number; n: number };
  total: { usd: number; n: number; since?: number };
  avg: number;
  /** letzte 14 Tage, älteste zuerst */
  days: { day: string; usd: number; n: number }[];
}

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function summarizeUsage(entries: AiUsageEntry[], now = Date.now()): UsageSummary {
  const today = dayKey(now);
  const n = new Date(now);
  const monthStart = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
  const sum = (xs: AiUsageEntry[]) => ({ usd: xs.reduce((a, x) => a + x.usd, 0), n: xs.length });
  const days: UsageSummary['days'] = [];
  for (let i = 13; i >= 0; i--) {
    const k = dayKey(new Date(n.getFullYear(), n.getMonth(), n.getDate() - i, 12).getTime());
    days.push({ day: k, ...sum(entries.filter((e) => dayKey(e.at) === k)) });
  }
  const total = sum(entries);
  return {
    today: sum(entries.filter((e) => dayKey(e.at) === today)),
    month: sum(entries.filter((e) => e.at >= monthStart)),
    total: { ...total, since: entries.length ? Math.min(...entries.map((e) => e.at)) : undefined },
    avg: total.n ? total.usd / total.n : 0,
    days,
  };
}

/** US-Dollar lesbar: unter 1 $ in Cent */
export function fmtUsd(usd: number): string {
  if (usd < 1) {
    const c = usd * 100;
    return `${c.toLocaleString('de-DE', { maximumFractionDigits: c < 10 ? 1 : 0, minimumFractionDigits: c > 0 && c < 10 ? 1 : 0 })} ct`;
  }
  return `${usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}
