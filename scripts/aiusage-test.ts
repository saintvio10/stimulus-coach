// KI-Kosten: Preis je Antwort, Verbuchen nur lokal, Zusammenfassung heute/Monat/gesamt
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
import { AI_USAGE_STORAGE, costOf, fmtUsd, loadUsage, recordUsage, summarizeUsage } from '../src/lib/aiUsage';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// Opus 5.5: 4 $ / 20 $ je Mio. Token
const c = costOf('claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 });
ok(near(c, 0.028), `Opus 5.5: 2000 rein + 1000 raus = ${c.toFixed(4)} $`);
ok(near(costOf('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 0 }), 2), 'Ersatzmodell Sonnet 5.5 mit eigenem Preis');
ok(near(costOf('unbekannt', { input_tokens: 1e6 }), 4), 'unbekanntes Modell → Opus-Preis (eher zu hoch als zu niedrig)');

const day = new Date(2026, 11, 8, 12).getTime();
recordUsage('claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 }, day - 40 * 86400e3); // Vormonat
recordUsage('claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 }, day - 3 * 86400e3);
recordUsage('claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 }, day - 3600e3);
recordUsage('claude-opus-5-5', { input_tokens: 2000, output_tokens: 1000 }, day);
ok(loadUsage().length === 4 && mem.has(AI_USAGE_STORAGE), '4 Anfragen lokal verbucht');
const u = summarizeUsage(loadUsage(), day);
ok(u.today.n === 2 && near(u.today.usd, 0.056), `heute: ${u.today.n} Fotos, ${fmtUsd(u.today.usd)}`);
ok(u.month.n === 3 && u.total.n === 4, `Monat ${u.month.n}, gesamt ${u.total.n}`);
ok(near(u.avg, 0.028) && u.days.length === 14 && u.days[13].n === 2 && u.days[10].n === 1, `Ø ${fmtUsd(u.avg)} pro Foto, 14-Tage-Verlauf`);
ok(fmtUsd(0.028) === '2,8 ct' && fmtUsd(0.42) === '42 ct' && fmtUsd(1.5) === '1,50 $' && fmtUsd(0) === '0 ct', `Format: ${fmtUsd(0.028)}, ${fmtUsd(0.42)}, ${fmtUsd(1.5)}, ${fmtUsd(0)}`);
mem.set(AI_USAGE_STORAGE, 'kaputt');
ok(loadUsage().length === 0, 'kaputter Speicher → leer statt Absturz');

console.log(fails ? `\n${fails} Fehler` : '\nalle ok');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
