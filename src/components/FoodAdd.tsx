import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, KeyRound, Loader2, Package, ScanBarcode, Search, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { FoodItem, MealId } from '../lib/types';
import { fmtG, offByBarcode, offSearch, portion, searchBasics, searchMine, type OffSearchResult } from '../lib/foods';
import { AI_USAGE_EVENT, fmtUsd, loadUsage, summarizeUsage } from '../lib/aiUsage';
import { FoodAiError, analyzeFoodPhoto, analyzeFoodText, getAiKey, setAiKey, shrinkPhoto, type FoodGuess } from '../lib/foodAi';
import { cn, fmtNum } from '../lib/utils';
import { withUndo } from '../lib/undo';
import { Button, Card, Field, Input, Sheet } from './ui';

type NewFood = Omit<FoodItem, 'id' | 'uses' | 'lastUsed'> & { id?: string };

/* ───────────────────────── Menge wählen & eintragen ───────────────────────── */

/** Produktbild klein; ohne Bild ein neutrales Symbol */
export function FoodThumb({ src, size = 40, className }: { src?: string; size?: number; className?: string }) {
  const [bad, setBad] = useState(false);
  return (
    <div className={cn('grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white', className)} style={{ width: size, height: size }}>
      {src && !bad ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-full w-full object-contain" />
      ) : (
        <Package size={Math.round(size * 0.45)} className="text-neutral-400" />
      )}
    </div>
  );
}

export function PortionPicker({ food, day, source, onDone, meal }: { food: NewFood; day: string; source: 'barcode' | 'db' | 'recipe'; onDone: () => void; meal?: MealId }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [img, setImg] = useState(food.image);
  const fileRef = useRef<HTMLInputElement>(null);
  const onImg = async (f: File | undefined) => {
    if (!f) return;
    try {
      setImg((await shrinkPhoto(f, 240)).preview);
    } catch {
      toast('Bild konnte nicht gelesen werden');
    }
  };
  const [grams, setGrams] = useState<number>(food.servingG ?? 100);
  const [custom, setCustom] = useState('');
  const g = custom.trim() ? Number(custom.replace(',', '.')) || 0 : grams;
  const p = portion(food, g);
  const chips = [...new Set([food.servingG, 50, 100, 150, 200, 250].filter((x): x is number => !!x))];
  return (
    <div className="flex flex-col gap-3" data-testid="portion-picker">
      <div className="flex gap-3 rounded-2xl bg-raised p-3.5">
        <button className="relative shrink-0" onClick={() => fileRef.current?.click()} aria-label={img ? 'Bild ändern' : 'Bild hinzufügen'} data-testid="food-image">
          <FoodThumb src={img} size={64} />
          <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-fg text-bg shadow">
            <Camera size={12} />
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onImg(e.target.files?.[0])} />
        <div className="min-w-0 flex-1">
        <div className="text-[calc(16px*var(--dt))] font-semibold leading-tight">{food.name}</div>
        {food.brand && <div className="text-[calc(12.5px*var(--dt))] text-muted">{food.brand}</div>}
        <div className="tnum mt-1.5 text-[calc(12px*var(--dt))] text-muted">
          je 100 g: {food.kcal100} kcal · {fmtNum(food.protein100)} g Eiweiß
          {food.carbs100 != null && ` · ${fmtNum(food.carbs100)} g KH`}
          {food.fat100 != null && ` · ${fmtNum(food.fat100)} g Fett`}
        </div>
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-[calc(12px*var(--dt))] font-medium text-muted">Wie viel?</div>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c}
              onClick={() => {
                setGrams(c);
                setCustom('');
              }}
              className={cn('h-9 rounded-full px-3.5 text-[calc(13px*var(--dt))] font-medium', grams === c && !custom ? 'bg-fg text-bg' : 'bg-raised text-muted')}
            >
              {c === food.servingG ? `1 Portion (${fmtG(c)})` : fmtG(c)}
            </button>
          ))}
          <input
            inputMode="decimal"
            placeholder="g"
            aria-label="Menge in Gramm"
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="h-9 w-20 rounded-full border border-line/10 bg-raised px-2 text-center text-[calc(13px*var(--dt))]"
          />
        </div>
      </div>
      <div className="sheet-cta flex flex-col gap-2">
      <div className="tnum flex items-baseline justify-between rounded-2xl bg-accent/10 px-3.5 py-3">
        <span className="text-[calc(13px*var(--dt))] text-muted">{fmtG(g)}</span>
        <span className="text-[calc(17px*var(--dt))] font-semibold">
          {p.kcal} kcal <span className="text-[calc(13px*var(--dt))] font-normal text-muted">· {fmtNum(p.protein)} g Eiweiß</span>
        </span>
      </div>
      <Button
        variant="primary"
        size="lg"
        disabled={!(g > 0)}
        onClick={() => {
          s.logFood(day, { ...food, image: img }, g, source, meal);
          toast(`${food.name} eingetragen – ${p.kcal} kcal`);
          onDone();
        }}
      >
        Eintragen
      </Button>
      </div>
    </div>
  );
}

/** Lebensmittel ohne Datenbankeintrag selbst anlegen (z. B. unbekannter Barcode) */
function ManualFood({ barcode, onPick }: { barcode?: string; onPick: (f: NewFood) => void }) {
  const [f, setF] = useState({ name: '', kcal: '', protein: '', serving: '' });
  const n = (v: string) => Number(v.replace(',', '.'));
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-raised p-3.5" data-testid="manual-food">
      <div className="text-[calc(13px*var(--dt))] font-semibold">Selbst anlegen{barcode ? ` (Barcode ${barcode})` : ''}</div>
      <p className="text-[calc(11.5px*var(--dt))] text-muted">Werte von der Verpackung je 100 g – danach erkennt die App den Barcode beim nächsten Mal.</p>
      <Input id="mf-name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="grid grid-cols-3 gap-2">
        <Field label="kcal/100 g">
          <Input id="mf-kcal" inputMode="decimal" value={f.kcal} onChange={(e) => setF({ ...f, kcal: e.target.value })} />
        </Field>
        <Field label="Eiweiß/100 g">
          <Input id="mf-prot" inputMode="decimal" value={f.protein} onChange={(e) => setF({ ...f, protein: e.target.value })} />
        </Field>
        <Field label="Portion g">
          <Input id="mf-serv" inputMode="decimal" value={f.serving} onChange={(e) => setF({ ...f, serving: e.target.value })} />
        </Field>
      </div>
      <Button
        variant="secondary"
        disabled={!f.name.trim() || !(n(f.kcal) >= 0) || f.kcal === ''}
        onClick={() => onPick({ name: f.name.trim(), barcode, kcal100: Math.round(n(f.kcal)), protein100: n(f.protein) || 0, servingG: n(f.serving) || undefined, source: 'manual' })}
      >
        Weiter
      </Button>
    </div>
  );
}

/* ───────────────────────── Barcode ───────────────────────── */

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export function BarcodeSheet({ open, onClose, day, meal }: { open: boolean; onClose: () => void; day: string; meal?: MealId }) {
  const s = useStore();
  const video = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<NewFood | null>(null);
  const [state, setState] = useState<'scan' | 'loading' | 'unknown' | 'error' | 'found'>('scan');
  const [camErr, setCamErr] = useState<string | null>(null);
  const lookup = async (c: string) => {
    const clean = c.replace(/\D/g, '');
    if (clean.length < 6) return;
    setCode(clean);
    const mine = (s.foods ?? []).find((f) => f.barcode === clean);
    if (mine) {
      setFound(mine);
      setState('found');
      return;
    }
    setState('loading');
    try {
      const f = await offByBarcode(clean);
      if (f) {
        setFound(f);
        setState('found');
      } else setState('unknown');
    } catch {
      setState('error');
    }
  };
  // Kamera: native BarcodeDetector (Android/Chrome), sonst ZXing (z. B. iPhone/Safari)
  useEffect(() => {
    if (!open || state !== 'scan') return;
    let stop = () => {};
    let cancelled = false;
    (async () => {
      try {
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        if (BD) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          if (cancelled) return stream.getTracks().forEach((t) => t.stop());
          const v = video.current!;
          v.srcObject = stream;
          await v.play();
          const det = new BD({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
          let alive = true;
          stop = () => {
            alive = false;
            stream.getTracks().forEach((t) => t.stop());
          };
          const tick = async () => {
            if (!alive) return;
            try {
              const r = await det.detect(v);
              if (r[0]?.rawValue) {
                stop();
                void lookup(r[0].rawValue);
                return;
              }
            } catch {
              /* weiter versuchen */
            }
            setTimeout(tick, 250);
          };
          tick();
        } else {
          const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatOneDReader();
          const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (res) => {
            if (res) {
              controls.stop();
              void lookup(res.getText());
            }
          });
          if (cancelled) return controls.stop();
          stop = () => controls.stop();
        }
      } catch (e) {
        setCamErr((e as Error).name === 'NotAllowedError' ? 'Kamera nicht erlaubt – Barcode unten eintippen oder Zugriff in den Einstellungen erlauben.' : 'Kamera nicht verfügbar – Barcode unten eintippen.');
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const reset = () => {
    setFound(null);
    setCode('');
    setCamErr(null);
    setState('scan');
  };
  const close = () => {
    reset();
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} title="Barcode scannen">
      <div className="flex flex-col gap-3" data-testid="barcode-sheet">
        {state === 'scan' && (
          <>
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
              <video ref={video} className="h-full w-full object-cover" playsInline muted />
              <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-white/70" />
              {camErr && <div className="absolute inset-0 grid place-items-center p-4 text-center text-[calc(13px*var(--dt))] text-white/85">{camErr}</div>}
            </div>
            <p className="text-[calc(12px*var(--dt))] text-muted">Barcode in den Rahmen halten. Werte kommen aus Open Food Facts (frei) und werden in „Meine Lebensmittel“ gespeichert.</p>
          </>
        )}
        {state === 'loading' && (
          <div className="flex items-center gap-2 rounded-2xl bg-raised p-4 text-[calc(13px*var(--dt))]">
            <Loader2 size={16} className="animate-spin" /> Suche {code} …
          </div>
        )}
        {state === 'found' && found && <PortionPicker food={found} day={day} source="barcode" onDone={close} meal={meal} />}
        {(state === 'unknown' || state === 'error') && (
          <>
            <p className="rounded-xl bg-rec-yellow/10 px-3 py-2 text-[calc(13px*var(--dt))]">
              {state === 'unknown' ? `Barcode ${code} ist in Open Food Facts nicht bekannt.` : 'Keine Verbindung zu Open Food Facts.'}
            </p>
            <ManualFood
              barcode={code}
              onPick={(f) => {
                setFound(f);
                setState('found');
              }}
            />
          </>
        )}
        {state !== 'found' && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void lookup(code);
            }}
          >
            <Input id="bc-code" inputMode="numeric" placeholder="Barcode eintippen (EAN)" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button type="submit" variant="secondary">
              Suchen
            </Button>
          </form>
        )}
        {state !== 'scan' && (
          <button onClick={reset} className="text-[calc(13px*var(--dt))] font-medium text-muted">
            Neu scannen
          </button>
        )}
      </div>
    </Sheet>
  );
}

/* ───────────────────────── Suche: Meine Lebensmittel + Open Food Facts ───────────────────────── */

export function FoodSearchSheet({ open, onClose, day, meal }: { open: boolean; onClose: () => void; day: string; meal?: MealId }) {
  const s = useStore();
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<{ food: NewFood; source: 'db' | 'barcode' } | null>(null);
  const [res, setRes] = useState<(OffSearchResult & { q: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  // lokal (eigene + Grundnahrungsmittel) sofort beim Tippen; Open Food Facts erst per Enter/Knopf
  const mine = useMemo(() => searchMine(s.foods, q).slice(0, 30), [s.foods, q]);
  const basics = useMemo(() => searchBasics(q).filter((b) => !mine.some((m) => m.name.toLowerCase() === b.name.toLowerCase())), [q, mine]);
  const run = async () => {
    const t = q.trim();
    if (t.length < 2 || busy) return;
    setBusy(true);
    try {
      setRes({ ...(await offSearch(t)), q: t });
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setPick(null);
    setQ('');
    setRes(null);
    onClose();
  };
  const row = (f: NewFood, key: string, source: 'db' | 'barcode', del?: () => void) => (
    <li key={key} className="flex items-center gap-2 rounded-xl bg-raised px-3 py-2">
      <FoodThumb src={f.image} size={36} />
      <button className="min-w-0 flex-1 text-left" onClick={() => setPick({ food: f, source })}>
        <span className="block truncate text-[calc(13.5px*var(--dt))] font-medium">
          {f.name}
          {f.brand ? <span className="text-muted"> · {f.brand}</span> : null}
        </span>
        <span className="tnum block text-[calc(11.5px*var(--dt))] text-muted">
          {f.kcal100} kcal · {fmtNum(f.protein100)} g Eiweiß je 100 g{f.servingG ? ` · Portion ${fmtG(f.servingG)}` : ''}
        </span>
      </button>
      {del && (
        <button aria-label={`${f.name} löschen`} onClick={del} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-fg">
          <Trash2 size={13} />
        </button>
      )}
    </li>
  );
  const stale = res && res.q !== q.trim();
  return (
    <Sheet open={open} onClose={close} title={pick ? 'Menge wählen' : 'Lebensmittel suchen'}>
      {pick ? (
        <PortionPicker food={pick.food} day={day} source={pick.source} onDone={close} meal={meal} />
      ) : (
        <div className="flex flex-col gap-3" data-testid="food-search">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
          >
            <Input id="food-q" autoFocus enterKeyHint="search" placeholder="z. B. Skyr, Haferflocken, Snickers" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button type="submit" variant="primary" disabled={q.trim().length < 2 || busy} aria-label="Online suchen">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            </Button>
          </form>
          {mine.length > 0 && (
            <div>
              <div className="label mb-1.5">Meine Lebensmittel</div>
              <ul className="flex flex-col gap-1">{mine.map((f) => row(f, f.id, 'db', () => withUndo(`${f.name} entfernt`, ['foods'], () => s.removeFoodItem(f.id))))}</ul>
            </div>
          )}
          {basics.length > 0 && (
            <div data-testid="basic-results">
              <div className="label mb-1.5">Grundnahrungsmittel (Richtwerte)</div>
              <ul className="flex flex-col gap-1">{basics.map((f) => row(f, f.id, 'db'))}</ul>
            </div>
          )}
          {q.trim().length >= 2 && (
            <div data-testid="off-results">
              <div className="label mb-1.5 flex items-center gap-1.5">Open Food Facts (Markenprodukte)</div>
              {!res || stale ? (
                <p className="text-[calc(12.5px*var(--dt))] text-muted">{busy ? 'Suche läuft …' : 'Enter oder Lupe tippen, um online nach Markenprodukten zu suchen.'}</p>
              ) : res.status === 'ok' ? (
                <>
                  <ul className="flex flex-col gap-1">{res.items.map((f, i) => row(f, (f.barcode ?? '') + i, 'barcode'))}</ul>
                  <p className="mt-1 text-[calc(11px*var(--dt))] text-muted">
                    {res.items.length} von {res.total} Treffern{res.withoutKcal ? ` · ${res.withoutKcal} ohne Kalorienangabe ausgeblendet` : ''}
                    {res.cached ? ' · aus dem Zwischenspeicher' : ''}
                  </p>
                </>
              ) : (
                <p className="rounded-xl bg-raised px-3 py-2 text-[calc(12.5px*var(--dt))]" data-testid="off-status" data-status={res.status}>
                  {res.status === 'empty'
                    ? res.withoutKcal
                      ? `${res.withoutKcal} Produkte gefunden, aber keins mit Kalorienangabe – Barcode scannen oder von Hand eintragen.`
                      : 'Keine Treffer für diesen Begriff. Anders schreiben oder Barcode scannen.'
                    : res.status === 'rate'
                      ? `Open Food Facts erlaubt nur wenige Suchen pro Minute – bitte ${res.waitS} s warten und erneut suchen.`
                      : res.status === 'offline'
                        ? 'Keine Verbindung zu Open Food Facts – prüfe dein Internet. Eigene und Grundnahrungsmittel funktionieren offline.'
                        : res.status === 'timeout'
                          ? 'Open Food Facts antwortet gerade nicht (Zeitüberschreitung) – später erneut versuchen.'
                          : `Open Food Facts meldet einen Fehler (HTTP ${'httpStatus' in res ? res.httpStatus : '?'}) – der Dienst ist evtl. überlastet. Später erneut versuchen.`}
                </p>
              )}
            </div>
          )}
          {q.trim().length < 2 && <p className="text-[calc(12.5px*var(--dt))] text-muted">Eigene und Grundnahrungsmittel erscheinen beim Tippen. Markenprodukte: Begriff eingeben und Enter drücken – oder Barcode scannen.</p>}
        </div>
      )}
    </Sheet>
  );
}

/* ───────────────────────── Foto (KI) ───────────────────────── */

/** API-Schlüssel hinterlegen – auch im Profil verwendet */
export function AiKeySetup({ onSaved }: { onSaved?: () => void }) {
  const [key, setKey] = useState('');
  const [has, setHas] = useState(!!getAiKey());
  const toast = useToast((t) => t.show);
  const cur = getAiKey();
  return (
    <div className="flex flex-col gap-2" data-testid="ai-key">
      {has && cur ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-raised px-3 py-2.5 text-[calc(13px*var(--dt))]">
          <span className="flex items-center gap-2">
            <KeyRound size={15} className="text-rec-green" /> Schlüssel hinterlegt (…{cur.slice(-4)})
          </span>
          <button
            className="text-[calc(12.5px*var(--dt))] font-medium text-muted hover:text-fg"
            onClick={() => {
              setAiKey(null);
              setHas(false);
              toast('Schlüssel entfernt');
            }}
          >
            Entfernen
          </button>
        </div>
      ) : (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!key.trim().startsWith('sk-ant-')) return toast('Das sieht nicht nach einem Anthropic-Schlüssel aus (beginnt mit „sk-ant-“).');
              setAiKey(key);
              setKey('');
              setHas(true);
              toast('Schlüssel gespeichert');
              onSaved?.();
            }}
          >
            <Input id="ai-key-input" type="password" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
            <Button type="submit" variant="primary">
              Speichern
            </Button>
          </form>
          <p className="text-[calc(11.5px*var(--dt))] leading-snug text-muted">
            Schlüssel unter console.anthropic.com → „API Keys“ anlegen. Er bleibt nur auf diesem Gerät: nicht im Backup, nicht im Sync. Jede Foto-Auswertung kostet einen kleinen Betrag auf deinem
            Anthropic-Konto.
          </p>
        </>
      )}
    </div>
  );
}

type Row = FoodGuess & { on: boolean; g: number };

/**
 * Mahlzeit per Foto – oder als Beschreibung (mode „text“, z. B. „Schokocroissant“): die KI zerlegt sie in Bestandteile mit
 * Menge und Nährwerten; Mengen und Namen bleiben anpassbar, mehrere Bestandteile lassen sich als ein Gericht speichern.
 */
export function PhotoSheet({ open, onClose, day, meal, mode = 'photo', initialText = '' }: { open: boolean; onClose: () => void; day: string; meal?: MealId; mode?: 'photo' | 'text'; initialText?: string }) {
  const isText = mode === 'text';
  const [desc, setDesc] = useState(initialText);
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [hasKey, setHasKey] = useState(!!getAiKey());
  const [photo, setPhoto] = useState<{ data: string; mediaType: 'image/jpeg'; preview: string } | null>(null);
  const [hint, setHint] = useState('');
  const src: 'photo' | 'text' = isText ? 'text' : 'photo';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState('');
  const [cost, setCost] = useState<number | null>(null);
  // mehrere Bestandteile → standardmäßig als EIN Gericht speichern (taucht so auch unter „Häufig gegessen“ auf)
  const [asDish, setAsDish] = useState(true);
  const [dish, setDish] = useState('');
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) setHasKey(!!getAiKey());
  }, [open]);
  const reset = () => {
    setPhoto(null);
    setDesc('');
    setRows(null);
    setErr(null);
    setHint('');
    setNote('');
    setCost(null);
    setDish('');
    setAsDish(true);
  };
  const close = () => {
    reset();
    onClose();
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    reset();
    try {
      setPhoto(await shrinkPhoto(f));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const run = async () => {
    if (!isText && !photo) return;
    if (isText && !desc.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = isText ? await analyzeFoodText(desc) : await analyzeFoodPhoto(photo!, hint);
      setRows(r.items.map((i) => ({ ...i, on: true, g: i.grams })));
      setNote(r.note);
      setCost(r.usd);
      setDish(r.dish || r.items.slice(0, 3).map((i) => i.name.split(',')[0]).join(', '));
    } catch (e) {
      const fe = e as FoodAiError;
      if (fe.kind === 'nokey' || fe.kind === 'auth') setHasKey(!!getAiKey() && fe.kind !== 'auth');
      setErr(fe.message);
    } finally {
      setBusy(false);
    }
  };
  // Beschreibung schon mitgegeben (aus „Essen eintragen“) → direkt schätzen
  const autoRan = useRef(false);
  useEffect(() => {
    if (!open || !isText || autoRan.current || !initialText.trim() || !getAiKey()) return;
    autoRan.current = true;
    void run();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Menge geändert → Nährwerte anteilig mitrechnen
  const scaled = (r: Row) => {
    const k = r.grams > 0 ? r.g / r.grams : 1;
    return { kcal: Math.round(r.kcal * k), protein: Math.round(r.protein * k * 10) / 10, carbs: Math.round(r.carbs * k * 10) / 10, fat: Math.round(r.fat * k * 10) / 10 };
  };
  const total = (rows ?? []).filter((r) => r.on).reduce((a, r) => ({ kcal: a.kcal + scaled(r).kcal, protein: a.protein + scaled(r).protein }), { kcal: 0, protein: 0 });
  const save = () => {
    const sel = (rows ?? []).filter((r) => r.on && r.g > 0);
    if (asDish && sel.length >= 2) {
      // ganzes Gericht: ein Tagebuch-Eintrag mit der Summe; die Bestandteile bleiben als Rezept erhalten (bearbeitbar, erneut eintragbar)
      const parts = sel.map((r) => ({ name: r.name, grams: Math.round(r.g), ...scaled(r) }));
      const name = dish.trim() || parts.map((p) => p.name).join(', ');
      const totalG = parts.reduce((a, p) => a + p.grams, 0);
      const id = s.saveRecipe({ name, ingredients: parts, totalG, servings: 1 });
      const r1 = (x: number) => Math.round(x * 10) / 10;
      s.addFood(day, {
        name,
        kcal: parts.reduce((a, p) => a + p.kcal, 0),
        protein: r1(parts.reduce((a, p) => a + p.protein, 0)),
        carbs: r1(parts.reduce((a, p) => a + p.carbs, 0)),
        fat: r1(parts.reduce((a, p) => a + p.fat, 0)),
        grams: totalG,
        source: src,
        foodId: id,
        meal,
        parts,
      });
      toast(`${name} gespeichert – ${Math.round(total.kcal)} kcal`);
      close();
      return;
    }
    for (const r of sel) {
      const per = 100 / Math.max(1, r.grams);
      s.logFood(day, { name: r.name, kcal100: Math.round(r.kcal * per), protein100: Math.round(r.protein * per * 10) / 10, carbs100: Math.round(r.carbs * per * 10) / 10, fat100: Math.round(r.fat * per * 10) / 10, source: src }, r.g, src, meal);
    }
    toast(`${sel.length} ${sel.length === 1 ? 'Eintrag' : 'Einträge'} gespeichert – ${Math.round(total.kcal)} kcal`);
    close();
  };
  return (
    <Sheet open={open} onClose={close} title={isText ? 'Essen beschreiben' : 'Mahlzeit per Foto'}>
      <div className="flex flex-col gap-3" data-testid="photo-sheet">
        {!hasKey ? (
          <>
            <p className="text-[calc(13px*var(--dt))]">Für die {isText ? 'Schätzung aus der Beschreibung' : 'Foto-Erkennung'} brauchst du einmalig einen eigenen Anthropic-API-Schlüssel.</p>
            <AiKeySetup onSaved={() => setHasKey(true)} />
          </>
        ) : (
          <>
            <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            <input ref={gal} type="file" accept="image/*" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            {isText && (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run();
                }}
              >
                <textarea
                  id="food-desc"
                  autoFocus={!initialText}
                  rows={2}
                  enterKeyHint="go"
                  value={desc}
                  onChange={(e) => {
                    setDesc(e.target.value);
                    if (rows) setRows(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void run();
                    }
                  }}
                  placeholder="z. B. Schokocroissant · 2 Scheiben Vollkornbrot mit Butter und Gouda · großer Döner"
                  className="w-full resize-none rounded-2xl border border-line/10 bg-raised px-3.5 py-3 text-[calc(15px*var(--dt))] outline-none focus:ring-2 focus:ring-accent/50"
                  data-testid="food-desc"
                />
                {!rows && (
                  <Button type="submit" variant="primary" disabled={busy || !desc.trim()} data-testid="food-desc-run">
                    {busy ? (
                      <>
                        <Loader2 size={15} className="animate-spin" /> Wird geschätzt …
                      </>
                    ) : (
                      'Kalorien schätzen'
                    )}
                  </Button>
                )}
              </form>
            )}
            {!isText && !photo && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="primary" size="lg" onClick={() => cam.current?.click()}>
                  <Camera size={17} /> Foto aufnehmen
                </Button>
                <Button variant="secondary" size="lg" onClick={() => gal.current?.click()}>
                  <ImagePlus size={17} /> Aus Galerie
                </Button>
              </div>
            )}
            {!isText && photo && (
              <div className="flex gap-3">
                <img src={photo.preview} alt="Mahlzeit" className="h-24 w-24 shrink-0 rounded-2xl object-cover" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Input id="photo-hint" placeholder="Hinweis (optional), z. B. „mit Olivenöl“" value={hint} onChange={(e) => setHint(e.target.value)} />
                  {!rows && (
                    <Button variant="primary" onClick={run} disabled={busy}>
                      {busy ? (
                        <>
                          <Loader2 size={15} className="animate-spin" /> Wird geschätzt …
                        </>
                      ) : (
                        'Kalorien schätzen'
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )}
            {err && <p className="rounded-xl bg-rec-red/10 px-3 py-2 text-[calc(13px*var(--dt))] text-rec-red">{err}</p>}
            {rows && (
              <>
                {rows.length === 0 && <p className="text-[calc(13px*var(--dt))] text-muted">{note || 'Kein Essen erkannt.'}</p>}
                <ul className="flex flex-col gap-1.5" data-testid="photo-items">
                  {rows.map((r, i) => {
                    const v = scaled(r);
                    return (
                      <li key={i} className={cn('flex items-center gap-2 rounded-xl bg-raised px-2.5 py-2', !r.on && 'opacity-50')}>
                        <input type="checkbox" checked={r.on} aria-label={`${r.name} übernehmen`} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))} />
                        <div className="min-w-0 flex-1">
                          <input
                            aria-label="Name"
                            value={r.name}
                            onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))}
                            className="w-full bg-transparent text-[calc(13.5px*var(--dt))] font-medium outline-none"
                          />
                          <div className="tnum text-[calc(11.5px*var(--dt))] text-muted">
                            {v.kcal} kcal · {fmtNum(v.protein)} g Eiweiß{r.confidence !== 'hoch' ? ` · Sicherheit ${r.confidence}` : ''}
                          </div>
                        </div>
                        <input
                          aria-label={`${r.name} Gramm`}
                          inputMode="numeric"
                          value={r.g}
                          onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, g: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)))}
                          className="tnum h-8 w-16 rounded-lg border border-line/10 bg-bg text-center text-[calc(13px*var(--dt))]"
                        />
                        <span className="text-[calc(12px*var(--dt))] text-muted">g</span>
                      </li>
                    );
                  })}
                </ul>
                {note && rows.length > 0 && <p className="text-[calc(11.5px*var(--dt))] text-muted">{note}</p>}
                {rows.filter((r) => r.on).length >= 2 && (
                  <div className="rounded-2xl bg-raised p-3" data-testid="dish-box">
                    <label className="flex items-center gap-2 text-[calc(13px*var(--dt))] font-medium">
                      <input type="checkbox" checked={asDish} onChange={(e) => setAsDish(e.target.checked)} />
                      Als ein Gericht speichern
                    </label>
                    {asDish ? (
                      <>
                        <Input id="dish-name" className="mt-2" aria-label="Name des Gerichts" value={dish} onChange={(e) => setDish(e.target.value)} placeholder="Name des Gerichts" />
                        <p className="mt-1 text-[calc(11px*var(--dt))] text-muted">Ein Eintrag mit der Summe – erscheint so unter „Häufig gegessen“. Die Bestandteile bleiben im Rezept erhalten.</p>
                      </>
                    ) : (
                      <p className="mt-1 text-[calc(11px*var(--dt))] text-muted">Jeder Bestandteil wird einzeln eingetragen.</p>
                    )}
                  </div>
                )}
                {rows.length > 0 && (
                  <>
                    <div className="tnum flex items-baseline justify-between rounded-2xl bg-accent/10 px-3.5 py-3">
                      <span className="text-[calc(13px*var(--dt))] text-muted">Summe</span>
                      <span className="text-[calc(17px*var(--dt))] font-semibold">
                        {Math.round(total.kcal)} kcal <span className="text-[calc(13px*var(--dt))] font-normal text-muted">· {fmtNum(total.protein)} g Eiweiß</span>
                      </span>
                    </div>
                    <p className="text-[calc(11.5px*var(--dt))] text-muted">
                      {isText
                        ? 'Schätzung aus typischen Portionen – wenn du die Menge genauer weißt, Gramm anpassen.'
                        : 'Schätzung – Mengen und Namen kannst du anpassen. Fotos liegen oft 20–30 % daneben, vor allem bei Öl und Soßen.'}
                    </p>
                    <div className="sheet-cta">
                      <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!rows.some((r) => r.on && r.g > 0)}>
                        Eintragen
                      </Button>
                    </div>
                  </>
                )}
                {cost != null && (
                  <p className="tnum text-center text-[calc(11.5px*var(--dt))] text-muted" data-testid="photo-cost">
                    Kosten dieser Schätzung: ca. {fmtUsd(cost)}
                  </p>
                )}
                <button
                  onClick={() => {
                    reset();
                    if (isText) setTimeout(() => document.getElementById('food-desc')?.focus(), 50);
                  }}
                  className="text-[calc(13px*var(--dt))] font-medium text-muted"
                >
                  {isText ? 'Neu beschreiben' : 'Neues Foto'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** drei Wege zum Eintragen – für die Ernährungsseite */
export function FoodAddButtons({ day }: { day: string }) {
  const [sheet, setSheet] = useState<'photo' | 'barcode' | 'search' | null>(null);
  return (
    <>
      <div className="grid grid-cols-3 gap-2" data-testid="food-add-buttons">
        <Button variant="secondary" onClick={() => setSheet('photo')}>
          <Camera size={16} /> Foto
        </Button>
        <Button variant="secondary" onClick={() => setSheet('barcode')}>
          <ScanBarcode size={16} /> Barcode
        </Button>
        <Button variant="secondary" onClick={() => setSheet('search')}>
          <Search size={16} /> Suchen
        </Button>
      </div>
      <PhotoSheet open={sheet === 'photo'} onClose={() => setSheet(null)} day={day} />
      {sheet === 'barcode' && <BarcodeSheet open onClose={() => setSheet(null)} day={day} />}
      <FoodSearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} day={day} />
    </>
  );
}

/** Was die Foto-Erkennung bisher gekostet hat (nur auf diesem Gerät gezählt) */
export function AiCostCard() {
  const [entries, setEntries] = useState(loadUsage);
  useEffect(() => {
    const on = () => setEntries(loadUsage());
    window.addEventListener(AI_USAGE_EVENT, on);
    window.addEventListener('focus', on);
    return () => {
      window.removeEventListener(AI_USAGE_EVENT, on);
      window.removeEventListener('focus', on);
    };
  }, []);
  if (!entries.length && !getAiKey()) return null;
  const u = summarizeUsage(entries);
  const max = Math.max(...u.days.map((d) => d.usd), 0.0001);
  const photos = (n: number) => `${n} ${n === 1 ? 'Foto' : 'Fotos'}`;
  return (
    <Card data-testid="ai-cost">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-[calc(15px*var(--dt))] font-semibold tracking-tight">KI-Kosten</h3>
        <span className="text-[calc(11px*var(--dt))] text-muted">{u.total.n ? `Ø ${fmtUsd(u.avg)} pro Foto` : 'noch keine Fotos'}</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Heute', u.today],
          ['Diesen Monat', u.month],
          ['Gesamt', u.total],
        ].map(([l, v]) => {
          const x = v as { usd: number; n: number };
          return (
            <div key={l as string}>
              <div className="label">{l as string}</div>
              <div className="tnum mt-1 text-[calc(18px*var(--dt))] font-semibold">{fmtUsd(x.usd)}</div>
              <div className="text-[calc(11px*var(--dt))] text-muted">{photos(x.n)}</div>
            </div>
          );
        })}
      </div>
      {u.total.n > 0 && (
        <div className="mt-4 flex h-10 items-end gap-1" aria-label="Kosten der letzten 14 Tage">
          {u.days.map((d) => (
            <div
              key={d.day}
              title={`${d.day.slice(8)}.${d.day.slice(5, 7)}.: ${fmtUsd(d.usd)} · ${photos(d.n)}`}
              className={cn('flex-1 rounded-sm', d.usd > 0 ? 'bg-accent/70' : 'bg-line/10')}
              style={{ height: `${d.usd > 0 ? Math.max(12, (d.usd / max) * 100) : 6}%` }}
            />
          ))}
        </div>
      )}
      <p className="mt-3 text-[calc(11px*var(--dt))] leading-relaxed text-muted">
        Berechnet aus den Token-Zahlen jeder Antwort und den Listenpreisen (US-Dollar), nur Fotos von diesem Gerät. Verbindlich ist die Abrechnung unter{' '}
        <a href="https://console.anthropic.com/usage" target="_blank" rel="noreferrer" className="underline">
          console.anthropic.com → Usage
        </a>
        .
      </p>
    </Card>
  );
}
