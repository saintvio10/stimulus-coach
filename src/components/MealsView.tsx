import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, Check, ChefHat, ChevronDown, Info, Minus, Pencil, Plus, ScanBarcode, Search, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { AppData, FoodEntry, FoodItem, FoodPart, MealId, MealSplitId } from '../lib/types';
import { portion, searchBasics, searchMine } from '../lib/foods';
import { applyCalorieChange, calorieAdvice, startingCalories } from '../engine/stats';
import { cn, dateKey, fmtNum } from '../lib/utils';
import { Button, Card, Field, Input, Ring, Sheet, Switch } from './ui';
import { BarcodeSheet, FoodSearchSheet, FoodThumb, PhotoSheet, PortionPicker } from './FoodAdd';
import { withUndo } from '../lib/undo';
import { useLaunch } from '../lib/launch';
import { SwipeComplete } from './SwipeComplete';
import { useAppeared, useCountUp, useFlip } from '../lib/motion';
import { MEALS, MEAL_SPLITS, QUICK_FOODS, dayTargets, frequentFoods, groupByMeal, kcalStatus, mealByTime, mealSplitOf, mealSuggestions, mealTargets, optNum, proteinPerMealMin, scaleEntry, sumEntries, type DayTargets, type EntrySum, type MealTarget } from '../engine/meals';


const fmtK = (x: number) => fmtNum(Math.round(x), 0);

/* ───────────────────────── Tagesübersicht: Bogen + Makros ───────────────────────── */

export function DaySummary({ eaten, t }: { eaten: EntrySum; t: DayTargets }) {
  const logged = eaten.count > 0;
  const st = kcalStatus(eaten.kcal, t);
  // Bogen über 240° (unten offen); voll = Obergrenze des Zielkorridors, der Korridor ist als grünes Band markiert
  const R = 80;
  const SW = 9;
  const SWEEP = 240;
  const start = 90 + (360 - SWEEP) / 2; // links unten
  const pt = (deg: number) => [100 + R * Math.cos((deg * Math.PI) / 180), 100 + R * Math.sin((deg * Math.PI) / 180)];
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from);
    const [x2, y2] = pt(to);
    return `M ${x1} ${y1} A ${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const full = Math.max(1, t.kcalMax);
  const at = (k: number) => start + SWEEP * Math.max(0, Math.min(1, k / full));
  // Bogen und Zahlen zählen beim Öffnen bzw. nach einem Eintrag sanft zum neuen Stand
  const k = useCountUp(eaten.kcal);
  const end = at(k);
  const [dx, dy] = pt(end);
  const color = st.state === 'above' ? 'rgb(var(--rec-orange))' : st.state === 'in' ? 'rgb(var(--rec-green))' : 'rgb(var(--accent))';
  const [goalOpen, setGoalOpen] = useState(false);
  return (
    <Card className="px-4 pb-5 pt-3" data-testid="day-summary">
      {goalOpen && <GoalSheet onClose={() => setGoalOpen(false)} />}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center">
        <Stat value={logged ? fmtK(k) : '–'} label="Gegessen" />
        <div className="relative h-[150px] w-[176px]">
          <svg viewBox="0 0 200 175" className="h-full w-full" aria-hidden>
            <path d={arc(start, start + SWEEP)} fill="none" stroke="rgb(var(--line) / 0.12)" strokeWidth={SW} strokeLinecap="round" />
            {t.kcalMax > t.kcalMin && <path d={arc(at(t.kcalMin), at(t.kcalMax))} fill="none" stroke="rgb(var(--rec-green) / 0.28)" strokeWidth={SW} />}
            {logged && end - start > 1 && <path d={arc(start, end)} fill="none" stroke={color} strokeWidth={SW} strokeLinecap="round" />}
            {logged && <circle cx={dx} cy={dy} r={7} fill={color} />}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pb-3 text-center" data-testid="kcal-state" data-state={logged ? st.state : 'empty'}>
            {!logged ? (
              <>
                <div className="tnum text-[calc(30px*var(--dt))] font-bold leading-none tracking-tight">{fmtK(t.kcal)}</div>
                <div className="mt-1 text-[calc(12px*var(--dt))] text-muted">noch nichts eingetragen</div>
              </>
            ) : st.state === 'below' ? (
              <>
                <div className="tnum text-[calc(30px*var(--dt))] font-bold leading-none tracking-tight">{fmtK(t.kcal - k)}</div>
                <div className="mt-1 text-[calc(12px*var(--dt))] text-muted">Übrig · Zielbereich ab {fmtK(t.kcalMin)}</div>
              </>
            ) : st.state === 'in' ? (
              <>
                <div className="text-[calc(15px*var(--dt))] font-bold leading-tight text-rec-green">Im Zielbereich</div>
                <div className="tnum mt-1 max-w-[120px] text-[calc(11.5px*var(--dt))] leading-snug text-muted">{st.toMax > 0 ? `noch bis zu ${fmtK(st.toMax)} kcal` : 'Obergrenze erreicht'}</div>
              </>
            ) : (
              <>
                <div className="tnum text-[calc(30px*var(--dt))] font-bold leading-none tracking-tight text-rec-orange">+{fmtK(Math.max(0, k - t.kcalMax))}</div>
                <div className="mt-1 text-[calc(12px*var(--dt))] text-muted">über dem Zielbereich</div>
              </>
            )}
          </div>
        </div>
        <button onClick={() => setGoalOpen(true)} className="flex flex-col items-center text-center" data-testid="goal-open" aria-label="Ziel anpassen">
          <div className="tnum text-[calc(17px*var(--dt))] font-semibold leading-tight">
            {t.kcalMax > t.kcalMin ? (
              <>
                {fmtK(t.kcalMin)}–<br />
                {fmtK(t.kcalMax)}
              </>
            ) : (
              fmtK(t.kcal)
            )}
          </div>
          <div className="flex items-center gap-1 text-[calc(12.5px*var(--dt))] text-muted">
            Ziel <Pencil size={11} />
          </div>
        </button>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-4">
        <Macro label="Kohlenhydrate" sum={eaten} k="carbs" goal={t.carbs} />
        <Macro label="Eiweiß" sum={eaten} k="protein" goal={t.protein} />
        <Macro label="Fett" sum={eaten} k="fat" goal={t.fat} />
      </div>
      {logged && (eaten.unknown.carbs > 0 || eaten.unknown.fat > 0 || eaten.unknown.protein > 0) && (
        <p className="mt-3 text-center text-[calc(11px*var(--dt))] text-muted" data-testid="macro-incomplete">
          „≥“ / „?“ = unvollständig: bei {Math.max(eaten.unknown.carbs, eaten.unknown.fat, eaten.unknown.protein)} {Math.max(eaten.unknown.carbs, eaten.unknown.fat, eaten.unknown.protein) === 1 ? 'Eintrag' : 'Einträgen'} fehlen Werte – Eintrag antippen, um sie zu ergänzen.
        </p>
      )}
    </Card>
  );
}

function Stat({ value, label, hint }: { value: string; label: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-col items-center text-center">
      <div className="tnum text-[calc(20px*var(--dt))] font-semibold">{value}</div>
      <button className={cn('text-[calc(12.5px*var(--dt))] text-muted', hint && 'underline decoration-dotted underline-offset-2')} disabled={!hint} onClick={() => setShow(!show)}>
        {label}
      </button>
      {show && hint && <p className="mt-1 max-w-[7.5rem] text-[calc(11px*var(--dt))] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

/** Makro: bekannte Summe; fehlen Werte, „≥ x g“ (Untergrenze) und gestreifter Balken; ohne bekannten Wert „?“ */
function Macro({ label, sum, k, goal }: { label: string; sum: EntrySum; k: 'protein' | 'carbs' | 'fat'; goal: number }) {
  const value = sum[k];
  const unknown = sum.unknown[k];
  const allUnknown = sum.count > 0 && unknown === sum.count;
  const on = useAppeared();
  const v = on && goal > 0 ? Math.min(1, value / goal) : 0;
  return (
    <div className="flex flex-col items-center gap-1.5 text-center" data-testid={`macro-${k}`} data-unknown={unknown}>
      <div className="text-[calc(12.5px*var(--dt))] text-muted">{label}</div>
      <div className="relative h-1.5 w-full rounded-full bg-line/10">
        {!allUnknown && <div className={cn('absolute inset-y-0 left-0 rounded-full', value > goal * 1.1 ? 'bg-rec-orange' : 'bg-accent', unknown > 0 && 'opacity-60')} style={{ width: `${v * 100}%`, transition: 'width .8s cubic-bezier(.2,.8,.2,1)' }} />}
      </div>
      <div className="tnum text-[calc(12.5px*var(--dt))] font-semibold">
        {sum.count === 0 ? '–' : allUnknown ? '?' : `${unknown > 0 ? '≥ ' : ''}${fmtK(value)}`} / {fmtK(goal)} g
      </div>
    </div>
  );
}

/* ───────────────────────── Mahlzeiten-Liste ───────────────────────── */

type Open = { kind: 'add' | 'detail' | 'photo' | 'barcode' | 'search' | 'recipe'; meal: MealId | 'other' } | { kind: 'text'; meal: MealId; text: string } | { kind: 'split' } | null;

export function MealList({ day, targets }: { day: string; targets: DayTargets }) {
  const s = useStore();
  const n = s.nutrition[day] ?? { entries: [], creatine: false };
  const split = mealSplitOf(s.settings);
  const mt = mealTargets(targets, split);
  const groups = groupByMeal(n.entries);
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const meal = open && 'meal' in open && open.meal !== 'other' ? open.meal : undefined;
  // Mahlzeit nach Uhrzeit; fällt sie in der gewählten Aufteilung weg (z. B. kein Frühstück), dann Snack
  const byTime = mealByTime();
  const autoMeal: MealId = mt.find((x) => x.id === byTime)!.kcal > 0 ? byTime : 'snack';
  const rows = MEALS.filter((m) => mt.find((x) => x.id === m.id)!.kcal > 0 || groups[m.id].length);
  // Schnellaktion „Essen eintragen“ am App-Icon → direkt das Eintragen der aktuellen Mahlzeit
  useEffect(() => {
    if (useLaunch.getState().take('food')) setOpen({ kind: 'add', meal: autoMeal });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="mt-2 flex items-baseline justify-between px-1">
        <h2 className="text-[calc(20px*var(--dt))] font-bold tracking-tight">Mahlzeiten</h2>
        <button onClick={() => setOpen({ kind: 'split' })} className="text-[calc(13.5px*var(--dt))] font-semibold text-accent" data-testid="meal-split-open">
          {MEAL_SPLITS[split].label} <Info size={13} className="-mt-0.5 inline" />
        </button>
      </div>
      <Button variant="primary" size="lg" className="w-full" onClick={() => setOpen({ kind: 'add', meal: autoMeal })} data-testid="add-now">
        <Plus size={18} strokeWidth={2.6} /> Essen eintragen
        <span className="font-normal opacity-70">· {mealLabel(autoMeal)}</span>
      </Button>
      <Card className="overflow-hidden p-0" data-testid="meal-list">
        <ul className="divide-y divide-line/[0.08]">
          {rows.map((m) => {
            const t = mt.find((x) => x.id === m.id)!;
            const sum = sumEntries(groups[m.id]);
            return (
              <li key={m.id} className="flex items-center gap-3 px-4 py-3.5" data-testid={`meal-${m.id}`}>
                <button className="flex min-w-0 flex-1 items-center gap-3.5 text-left" onClick={() => setOpen({ kind: 'detail', meal: m.id })} aria-label={`${m.label} öffnen`}>
                  <Ring value={t.kcal ? sum.kcal / t.kcal : sum.kcal ? 1 : 0} size={54} stroke={4.5} color={sum.kcal > t.kcal * 1.15 && t.kcal > 0 ? 'rgb(var(--rec-orange))' : 'rgb(var(--accent))'}>
                    <span className="text-[calc(22px*var(--dt))] leading-none">{m.emoji}</span>
                  </Ring>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[calc(16px*var(--dt))] font-semibold">
                      {m.label} <ArrowRight size={15} strokeWidth={2.4} />
                    </div>
                    <div className="tnum text-[calc(13px*var(--dt))] text-muted">
                      {fmtK(sum.kcal)} / {fmtK(t.kcal)} kcal
                    </div>
                    <div className={cn('tnum text-[calc(11.5px*var(--dt))]', t.protein && sum.protein >= t.protein * 0.9 ? 'text-rec-green' : 'text-muted')}>
                      {sum.count && sum.unknown.protein === sum.count ? '?' : `${sum.unknown.protein ? '≥ ' : ''}${fmtK(sum.protein)}`} / {t.protein} g Eiweiß
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => setOpen({ kind: 'add', meal: m.id })}
                  aria-label={`${m.label} hinzufügen`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fg text-bg shadow-md transition active:scale-95"
                >
                  <Plus size={22} strokeWidth={2.6} />
                </button>
              </li>
            );
          })}
          {groups.other.length > 0 && (
            <li className="flex items-center gap-3 px-4 py-3">
              <button className="flex min-w-0 flex-1 items-center gap-3.5 text-left" onClick={() => setOpen({ kind: 'detail', meal: 'other' })}>
                <div className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-full bg-raised text-[calc(20px*var(--dt))]">🍽️</div>
                <div>
                  <div className="flex items-center gap-1.5 text-[calc(15px*var(--dt))] font-semibold">
                    Ohne Mahlzeit <ArrowRight size={14} />
                  </div>
                  <div className="tnum text-[calc(12.5px*var(--dt))] text-muted">
                    {groups.other.length} {groups.other.length === 1 ? 'Eintrag' : 'Einträge'} · {fmtK(sumEntries(groups.other).kcal)} kcal – antippen zum Zuordnen
                  </div>
                </div>
              </button>
            </li>
          )}
        </ul>
      </Card>
      <DayCompleteToggle day={day} />

      {open?.kind === 'add' && open.meal !== 'other' && (
        <MealAddSheet day={day} initial={open.meal} onClose={close} onPick={(kind, m) => setOpen({ kind, meal: m })} onDescribe={(text, m) => setOpen({ kind: 'text', meal: m, text })} />
      )}
      {open?.kind === 'text' && <PhotoSheet open mode="text" initialText={open.text} onClose={close} day={day} meal={open.meal} />}
      {open?.kind === 'recipe' && <RecipeSheet day={day} meal={meal} onClose={close} />}
      {open?.kind === 'detail' && <MealDetailSheet day={day} meal={open.meal} target={open.meal === 'other' ? undefined : mt.find((x) => x.id === open.meal)} onClose={close} onAdd={() => open.meal !== 'other' && setOpen({ kind: 'add', meal: open.meal })} />}
      <PhotoSheet open={open?.kind === 'photo'} onClose={close} day={day} meal={meal} />
      {open?.kind === 'barcode' && <BarcodeSheet open onClose={close} day={day} meal={meal} />}
      <FoodSearchSheet open={open?.kind === 'search'} onClose={close} day={day} meal={meal} />
      {open?.kind === 'split' && <SplitSheet targets={targets} onClose={close} />}
    </>
  );
}

const mealLabel = (m: MealId | 'other') => (m === 'other' ? 'Ohne Mahlzeit' : MEALS.find((x) => x.id === m)!.label);

function MealAddSheet({
  day,
  initial,
  onClose,
  onPick,
  onDescribe,
}: {
  day: string;
  initial: MealId;
  onClose: () => void;
  onPick: (k: 'photo' | 'barcode' | 'search' | 'recipe', meal: MealId) => void;
  /** Freitext → KI-Schätzung (z. B. „Schokocroissant“) */
  onDescribe: (text: string, meal: MealId) => void;
}) {
  const [desc, setDesc] = useState('');
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [meal, setMeal] = useState<MealId>(initial);
  const [form, setForm] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
  const freq = frequentFoods(s.nutrition, meal, dateKey());
  const imgOf = (id?: string) => (id ? s.foods?.find((f) => f.id === id)?.image : undefined);
  const list = freq.length >= 4 ? freq : [...freq, ...QUICK_FOODS.filter((q) => !freq.some((f) => f.name === q.name)).map((q) => ({ ...q, count: 0 }))].slice(0, 6);
  const add = (e: Omit<FoodEntry, 'id'>) => {
    s.addFood(day, { ...e, meal });
    toast(`${e.name} → ${mealLabel(meal)}`);
  };
  return (
    <Sheet open onClose={onClose} title="Essen eintragen">
      <div className="flex flex-col gap-4" data-testid="meal-add">
        <div className="grid grid-cols-4 gap-1 rounded-full bg-raised p-1" role="radiogroup" aria-label="Mahlzeit">
          {MEALS.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={meal === m.id}
              onClick={() => setMeal(m.id)}
              className={cn('h-9 rounded-full text-[calc(12.5px*var(--dt))] font-medium transition', meal === m.id ? 'bg-fg text-bg' : 'text-muted')}
            >
              {m.id === 'breakfast' ? 'Frühstück' : m.id === 'lunch' ? 'Mittag' : m.id === 'dinner' ? 'Abend' : 'Snack'}
            </button>
          ))}
        </div>
        {/* einfach hinschreiben, was es war – die KI schätzt Menge und Nährwerte */}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (desc.trim()) onDescribe(desc.trim(), meal);
          }}
          data-testid="describe-form"
        >
          <Input id="describe" enterKeyHint="go" placeholder="Beschreiben, z. B. Schokocroissant" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Essen beschreiben" />
          <Button type="submit" variant="primary" className="shrink-0 gap-1 px-3.5" disabled={!desc.trim()} aria-label="Mit KI schätzen">
            <Sparkles size={15} /> Schätzen
          </Button>
        </form>
        <div>
          <div className="label mb-1">{freq.length ? 'Häufig gegessen' : 'Vorschläge'}</div>
          <ul className="stagger flex flex-col divide-y divide-line/[0.06]" data-testid="frequent">
            {list.map((q) => (
              <li key={q.name}>
                <button onClick={() => add(Object.fromEntries(Object.entries(q).filter(([k]) => k !== 'count')) as Omit<FoodEntry, 'id'>)} className="flex w-full items-center gap-3 py-2.5 text-left">
                  {imgOf(q.foodId) && <FoodThumb src={imgOf(q.foodId)} size={38} />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[calc(14px*var(--dt))]">{q.name}</div>
                    <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                      {q.kcal} kcal · {q.protein != null ? `${fmtNum(q.protein)} g` : '? g'} Eiweiß{q.count > 1 ? ` · ${q.count}× gegessen` : ''}
                    </div>
                  </div>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-raised">
                    <Plus size={16} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-4 gap-1.5" data-testid="add-sources">
          <Button variant="secondary" className="h-10 gap-1 px-1 text-[calc(12px*var(--dt))]" onClick={() => onPick('photo', meal)}>
            <Camera size={15} className="shrink-0" /> Foto
          </Button>
          <Button variant="secondary" className="h-10 gap-1 px-1 text-[calc(12px*var(--dt))]" onClick={() => onPick('barcode', meal)}>
            <ScanBarcode size={15} className="shrink-0" /> Code
          </Button>
          <Button variant="secondary" className="h-10 gap-1 px-1 text-[calc(12px*var(--dt))]" onClick={() => onPick('search', meal)}>
            <Search size={15} className="shrink-0" /> Suche
          </Button>
          <Button variant="secondary" className="h-10 gap-1 px-1 text-[calc(12px*var(--dt))]" onClick={() => onPick('recipe', meal)}>
            <ChefHat size={15} className="shrink-0" /> Rezept
          </Button>
        </div>
        <details className="group rounded-2xl bg-raised/60" open={!list.length || undefined}>
          <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-3 text-[calc(13px*var(--dt))] font-medium [&::-webkit-details-marker]:hidden" data-testid="manual-toggle">
            Von Hand eintragen
            <ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
          </summary>
        <form
          className="flex flex-col gap-2 px-3 pb-3"
          data-testid="manual-form"
          onSubmit={(e) => {
            e.preventDefault();
            const kcal = optNum(form.kcal);
            if (!form.name.trim() || kcal == null) return toast('Name und Kalorien angeben');
            // leere Felder = unbekannt (nicht 0); eine eingetippte 0 bleibt 0
            add({ name: form.name.trim(), kcal: Math.round(kcal), protein: optNum(form.protein), carbs: optNum(form.carbs), fat: optNum(form.fat), source: 'manual' });
            setForm({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
          }}
        >
          <div className="grid grid-cols-[1fr_5rem] items-end gap-2">
            <Field label="Von Hand">
              <Input id="m-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="z. B. Müsli" />
            </Field>
            <Field label="kcal *">
              <Input id="m-kcal" inputMode="decimal" value={form.kcal} onChange={(e) => setForm({ ...form, kcal: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <Field label="Eiweiß g">
              <Input id="m-prot" inputMode="decimal" placeholder="?" value={form.protein} onChange={(e) => setForm({ ...form, protein: e.target.value })} />
            </Field>
            <Field label="KH g">
              <Input id="m-carbs" inputMode="decimal" placeholder="?" value={form.carbs} onChange={(e) => setForm({ ...form, carbs: e.target.value })} />
            </Field>
            <Field label="Fett g">
              <Input id="m-fat" inputMode="decimal" placeholder="?" value={form.fat} onChange={(e) => setForm({ ...form, fat: e.target.value })} />
            </Field>
            <Button type="submit" variant="primary" size="icon" className="h-10 w-10" aria-label="Eintragen">
              <Plus size={18} />
            </Button>
          </div>
          <p className="text-[calc(11px*var(--dt))] text-muted">Leer lassen, wenn unbekannt – das zählt nicht als 0 g. Eine eingetippte 0 heißt „enthält keins“.</p>
        </form>
        </details>
      </div>
    </Sheet>
  );
}

function MealDetailSheet({ day, meal, target, onClose, onAdd }: { day: string; meal: MealId | 'other'; target?: MealTarget; onClose: () => void; onAdd: () => void }) {
  const s = useStore();
  const entries = groupByMeal((s.nutrition[day] ?? { entries: [] }).entries)[meal];
  const sum = sumEntries(entries);
  const minP = proteinPerMealMin(s.profile.weight);
  const imgOf = (id?: string) => (id ? s.foods?.find((f) => f.id === id)?.image : undefined);
  const main = meal === 'breakfast' || meal === 'lunch' || meal === 'dinner';
  const entriesRef = useRef<HTMLUListElement>(null);
  useFlip(entriesRef);
  const [edit, setEdit] = useState<FoodEntry | null>(null);
  const shown = (k: 'protein' | 'carbs' | 'fat') => (!sum.count ? '–' : sum.unknown[k] === sum.count ? '?' : `${sum.unknown[k] ? '≥' : ''}${fmtK(sum[k])}`);
  if (edit) return <EntryEditSheet day={day} entry={edit} onClose={() => setEdit(null)} />;
  return (
    <Sheet open onClose={onClose} title={mealLabel(meal)}>
      <div className="flex flex-col gap-3" data-testid="meal-detail">
        <div className="tnum grid grid-cols-4 gap-2 rounded-2xl bg-raised px-3 py-3 text-center">
          {(
            [
              ['kcal', sum.count ? fmtK(sum.kcal) : '–', target?.kcal],
              ['Eiweiß', shown('protein'), target?.protein],
              ['KH', shown('carbs'), undefined],
              ['Fett', shown('fat'), undefined],
            ] as const
          ).map(([l, v, g]) => (
            <div key={l}>
              <div className="text-[calc(16px*var(--dt))] font-semibold">{v}</div>
              <div className="text-[calc(11px*var(--dt))] text-muted">
                {l}
                {g != null ? ` / ${fmtK(g)}` : ''}
              </div>
            </div>
          ))}
        </div>
        {main && entries.length > 0 && sum.unknown.protein === 0 && sum.protein < minP && (
          <p className="rounded-xl bg-rec-yellow/10 px-3 py-2 text-[calc(12.5px*var(--dt))]">
            Noch {fmtK(minP - sum.protein)} g Eiweiß bis {minP} g (0,4 g/kg) – ab da nutzt eine Mahlzeit den Muskelaufbau voll aus.
          </p>
        )}
        <ul ref={entriesRef} className="flex flex-col divide-y divide-line/[0.06]">
          {entries.map((e) => (
            <li key={e.id} data-flip={e.id}>
            {/* nach rechts wischen = dasselbe noch einmal eintragen (z. B. zweiter Kaffee) */}
            <SwipeComplete
              label="Noch einmal"
              icon={<Plus size={20} strokeWidth={3} />}
              innerClassName="bg-surface"
              onComplete={() => {
                const { id: _id, ...rest } = e;
                void _id;
                withUndo(`${e.name.split(',')[0]} noch einmal eingetragen`, ['nutrition'], () => s.addFood(day, rest));
              }}
            >
            <div className="flex items-center gap-2 py-2.5 text-[calc(14px*var(--dt))]">
              {imgOf(e.foodId) && <FoodThumb src={imgOf(e.foodId)} size={36} />}
              <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(e)} aria-label={`${e.name} bearbeiten`}>
                <div className="truncate">
                  {e.source === 'photo' ? '📷 ' : e.source === 'text' ? '✨ ' : e.source === 'barcode' ? '▥ ' : e.source === 'recipe' ? '🍲 ' : ''}
                  {e.name}
                </div>
                <div className="tnum text-[calc(12px*var(--dt))] text-muted">{macroLine(e)}</div>
                {(() => {
                  const ps = partsOf(e, s.foods);
                  return ps && ps.length > 1 ? (
                    <div className="mt-0.5 truncate text-[calc(11.5px*var(--dt))] text-fg/70" data-testid="entry-parts-line">
                      {ps.map((x) => `${x.name} ${x.grams} g`).join(' · ')}
                    </div>
                  ) : null;
                })()}
              </button>
              <select
                aria-label="Mahlzeit ändern"
                value={e.meal ?? ''}
                onChange={(ev) => s.moveFood(day, e.id, ev.target.value as MealId)}
                className="h-8 max-w-[6.5rem] rounded-lg border border-line/10 bg-raised px-1.5 text-[calc(12px*var(--dt))]"
              >
                {!e.meal && <option value="">Zuordnen …</option>}
                {MEALS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <Button size="icon" variant="ghost" onClick={() => withUndo(`${e.name.split(',')[0]} gelöscht`, ['nutrition'], () => s.removeFood(day, e.id))} aria-label="Löschen">
                <Trash2 size={14} />
              </Button>
            </div>
            </SwipeComplete>
            </li>
          ))}
          {!entries.length && <li className="py-6 text-center text-[calc(13px*var(--dt))] text-muted">Noch nichts eingetragen.</li>}
        </ul>
        {entries.length > 0 && <p className="text-[calc(11px*var(--dt))] text-muted">Eintrag antippen, um Name, Menge oder Nährwerte zu ändern. „?“ = unbekannt.</p>}
        {meal !== 'other' && (
          <Button variant="primary" size="lg" onClick={onAdd}>
            <Plus size={17} /> Hinzufügen
          </Button>
        )}
      </div>
    </Sheet>
  );
}

/** „412 kcal · 30 g E · ? KH · 12 g F“ – unbekannte Werte als „?“ */
export function macroLine(e: Pick<FoodEntry, 'kcal' | 'protein' | 'carbs' | 'fat'>) {
  const f = (v: number | undefined, l: string) => (v == null ? `? ${l}` : `${fmtNum(v)} g ${l}`);
  return `${e.kcal} kcal · ${f(e.protein, 'E')} · ${f(e.carbs, 'KH')} · ${f(e.fat, 'F')}`;
}

const numStr = (v?: number) => (v == null ? '' : String(Math.round(v * 10) / 10).replace('.', ','));

/** Bestandteile eines Eintrags: gespeichert am Eintrag oder (ältere Foto-Gerichte/Rezepte) aus dem Rezept auf die Menge umgerechnet */
export function partsOf(e: FoodEntry, foods: FoodItem[] | undefined): FoodPart[] | null {
  if (e.parts?.length) return e.parts;
  const r = e.foodId ? foods?.find((f) => f.id === e.foodId)?.recipe : undefined;
  if (!r?.ingredients.length) return null;
  const k = e.grams && r.totalG ? e.grams / r.totalG : 1;
  return r.ingredients.map((i) => scaleEntry({ ...i, grams: Math.round(i.grams * k) }, 1, k)).map((x, n) => ({ ...x, grams: Math.round(r.ingredients[n].grams * k) }));
}

/** Summe der Bestandteile; ein unbekannter Wert macht die Summe unbekannt (nicht zu niedrig) */
export function sumParts(parts: FoodPart[]) {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const sum = (k: 'protein' | 'carbs' | 'fat') => (parts.some((p) => p[k] == null) ? undefined : r1(parts.reduce((a, p) => a + (p[k] ?? 0), 0)));
  return { grams: parts.reduce((a, p) => a + p.grams, 0), kcal: Math.round(parts.reduce((a, p) => a + p.kcal, 0)), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') };
}

/** Eintrag bearbeiten: Name, Menge, Nährwerte – bei Gerichten die Bestandteile einzeln (Menge je Bestandteil rechnet mit). */
export function EntryEditSheet({ day, entry, onClose }: { day: string; entry: FoodEntry; onClose: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const baseName = entry.grams ? entry.name.replace(/ · \d+ g$/, '') : entry.name;
  const [f, setF] = useState({ name: baseName, grams: numStr(entry.grams), kcal: numStr(entry.kcal), protein: numStr(entry.protein), carbs: numStr(entry.carbs), fat: numStr(entry.fat) });
  // Bestandteile: Werte für die jeweilige Menge + Ausgangsmenge, damit eine Mengenänderung proportional umrechnet
  const initParts = partsOf(entry, s.foods);
  const [parts, setParts] = useState<(FoodPart & { base: FoodPart })[] | null>(initParts ? initParts.map((p) => ({ ...p, base: p })) : null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<FoodItem | null>(null);
  const [pg, setPg] = useState('');
  const setGrams = (g: string) => {
    const old = optNum(f.grams);
    const nu = optNum(g);
    const kcal = optNum(f.kcal);
    if (parts && old && nu) {
      // ganzes Gericht skalieren → alle Bestandteile anteilig
      setParts(parts.map((p) => ({ ...scaleEntry(p.base, p.base.grams || 1, Math.max(0, Math.round(((p.grams * nu) / old)))), name: p.name, grams: Math.round((p.grams * nu) / old), base: p.base })));
      setF({ ...f, grams: g });
    } else if (old && nu && kcal != null) {
      const sc = scaleEntry({ kcal, protein: optNum(f.protein), carbs: optNum(f.carbs), fat: optNum(f.fat) }, old, nu);
      setF({ ...f, grams: g, kcal: numStr(sc.kcal), protein: numStr(sc.protein), carbs: numStr(sc.carbs), fat: numStr(sc.fat) });
    } else setF({ ...f, grams: g });
  };
  const setPartGrams = (i: number, g: string) => {
    if (!parts) return;
    const nu = optNum(g) ?? 0;
    const next = parts.map((p, k) => (k === i ? { ...scaleEntry(p.base, p.base.grams || 1, nu), name: p.name, grams: Math.round(nu), base: p.base } : p));
    setParts(next);
    setF({ ...f, grams: numStr(next.reduce((a, p) => a + p.grams, 0)) });
  };
  const removePart = (i: number) => {
    if (!parts) return;
    const next = parts.filter((_, k) => k !== i);
    setParts(next.length ? next : null);
    if (next.length) setF({ ...f, grams: numStr(next.reduce((a, p) => a + p.grams, 0)) });
  };
  const addPart = () => {
    const g = optNum(pg);
    if (!pick || !g) return;
    const pr = portion(pick, g);
    const part: FoodPart = { name: pick.name, grams: Math.round(g), kcal: pr.kcal, protein: pr.protein, carbs: pr.carbs, fat: pr.fat };
    // noch keine Bestandteile: bisheriger Eintrag wird erster Bestandteil
    const cur = parts ?? [{ name: f.name.trim() || entry.name, grams: Math.round(optNum(f.grams) ?? 0), kcal: Math.round(optNum(f.kcal) ?? 0), protein: optNum(f.protein), carbs: optNum(f.carbs), fat: optNum(f.fat), base: undefined as unknown as FoodPart }].map((p) => ({ ...p, base: { ...p } as FoodPart }));
    // „Müsli mit Milch“ + Milch → erster Bestandteil heißt nur noch „Müsli“
    const word = pick.name.split(/[\s,]/)[0];
    if (!parts && word && cur[0]) {
      const re = new RegExp(`\\s+(mit|und|&|\\+)\\s+${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i');
      const stripped = cur[0].name.replace(re, '').trim();
      if (stripped && stripped !== cur[0].name) cur[0] = { ...cur[0], name: stripped, base: { ...cur[0].base, name: stripped } };
    }
    const next = [...cur, { ...part, base: part }];
    setParts(next);
    setF({ ...f, grams: numStr(next.reduce((a, p) => a + p.grams, 0)) });
    setPick(null);
    setQ('');
    setPg('');
    setAdding(false);
  };
  const found = q.trim().length >= 2 ? [...searchMine((s.foods ?? []).filter((x) => !x.recipe), q), ...searchBasics(q)].slice(0, 6) : [];
  const tot = parts ? sumParts(parts) : null;
  const save = () => {
    if (!f.name.trim()) return toast('Name angeben');
    if (parts && tot) {
      s.updateFood(day, entry.id, { name: f.name.trim(), grams: tot.grams || undefined, kcal: tot.kcal, protein: tot.protein, carbs: tot.carbs, fat: tot.fat, parts: parts.map(({ base: _b, ...p }) => p) });
      toast('Eintrag geändert');
      return onClose();
    }
    const kcal = optNum(f.kcal);
    if (kcal == null) return toast('Kalorien angeben');
    const grams = optNum(f.grams);
    s.updateFood(day, entry.id, {
      name: grams && entry.grams && / · \d+ g$/.test(entry.name) ? `${f.name.trim()} · ${Math.round(grams)} g` : f.name.trim(),
      grams: grams != null ? Math.round(grams) : undefined,
      kcal: Math.round(kcal),
      protein: optNum(f.protein),
      carbs: optNum(f.carbs),
      fat: optNum(f.fat),
      parts: undefined,
    });
    toast('Eintrag geändert');
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Eintrag bearbeiten"
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save}>
          Speichern
        </Button>
      }
    >
      <div className="flex flex-col gap-3" data-testid="entry-edit">
        <Field label="Name">
          <Input id="e-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={parts ? 'Menge gesamt in g (rechnet alle Bestandteile anteilig mit)' : entry.grams ? 'Menge in g (rechnet die Nährwerte mit)' : 'Menge in g (optional)'}>
          <Input id="e-grams" inputMode="decimal" placeholder="?" value={f.grams} onChange={(e) => setGrams(e.target.value)} />
        </Field>
        {parts && tot ? (
          <>
            <div data-testid="entry-parts">
              <div className="label mb-1">Bestandteile</div>
              <ul className="flex flex-col divide-y divide-line/[0.06] rounded-2xl bg-raised px-3">
                {parts.map((p, i) => (
                  <li key={i} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <input
                        aria-label="Name des Bestandteils"
                        value={p.name}
                        onChange={(e) => setParts(parts.map((x, k) => (k === i ? { ...x, name: e.target.value, base: { ...x.base, name: e.target.value } } : x)))}
                        className="w-full truncate bg-transparent text-[calc(14px*var(--dt))] font-medium outline-none"
                      />
                      <div className="tnum text-[calc(11.5px*var(--dt))] text-muted">{macroLine(p)}</div>
                    </div>
                    <Input aria-label={`${p.name} Menge in g`} inputMode="decimal" className="h-9 w-20 text-center text-[calc(14px*var(--dt))]" value={String(p.grams)} onChange={(e) => setPartGrams(i, e.target.value)} />
                    <span className="text-[calc(12px*var(--dt))] text-muted">g</span>
                    <Button size="icon" variant="ghost" aria-label={`${p.name} entfernen`} onClick={() => removePart(i)}>
                      <Trash2 size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="tnum rounded-2xl bg-accent/10 px-3.5 py-2.5 text-[calc(13px*var(--dt))]" data-testid="entry-parts-sum">
              <span className="font-semibold">Summe: </span>
              {macroLine(tot)}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                ['kcal', 'kcal'],
                ['protein', 'Eiweiß g'],
                ['carbs', 'KH g'],
                ['fat', 'Fett g'],
              ] as const
            ).map(([k, l]) => (
              <Field key={k} label={l}>
                <Input id={`e-${k}`} inputMode="decimal" placeholder="?" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
              </Field>
            ))}
          </div>
        )}
        {adding ? (
          <div className="rounded-2xl bg-raised p-3" data-testid="part-add">
            {pick ? (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1 text-[calc(13px*var(--dt))]">
                  <div className="truncate font-medium">{pick.name}</div>
                  <div className="text-[calc(11px*var(--dt))] text-muted">{pick.kcal100} kcal je 100 g</div>
                </div>
                <Field label="Menge g">
                  <Input id="part-g" inputMode="decimal" autoFocus className="w-20" value={pg} onChange={(e) => setPg(e.target.value)} />
                </Field>
                <Button variant="primary" size="icon" className="h-10 w-10" aria-label="Bestandteil übernehmen" onClick={addPart}>
                  <Plus size={17} />
                </Button>
              </div>
            ) : (
              <>
                <Input id="part-q" autoFocus placeholder="z. B. Milch, Haferflocken" value={q} onChange={(e) => setQ(e.target.value)} />
                {found.length > 0 && (
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {found.map((x) => (
                      <li key={x.id}>
                        <button className="w-full rounded-lg bg-bg/60 px-2.5 py-1.5 text-left text-[calc(12.5px*var(--dt))]" onClick={() => setPick(x)}>
                          {x.name}
                          {x.brand ? ` · ${x.brand}` : ''} <span className="text-muted">({x.kcal100} kcal/100 g)</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setAdding(true)} data-testid="part-add-open">
            <Plus size={15} /> {parts ? 'Bestandteil hinzufügen' : 'In Bestandteile aufteilen (z. B. + Milch)'}
          </Button>
        )}
        <p className="text-[calc(11px*var(--dt))] text-muted">
          {parts
            ? 'Die Summe ergibt sich aus den Bestandteilen. Fehlt bei einem Bestandteil ein Wert, gilt er in der Summe als unbekannt.'
            : 'Leer = unbekannt (zählt nicht als 0). Ohne bekannte Menge werden die Werte beim Ändern nicht umgerechnet. Beim Aufteilen wird der bisherige Eintrag zum ersten Bestandteil – dessen Menge dann anpassen.'}
        </p>
      </div>
    </Sheet>
  );
}

/** „Tag vollständig erfasst“ – nur bestätigte Tage zählen für Durchschnitte und die Bedarfsschätzung */
function DayCompleteToggle({ day }: { day: string }) {
  const s = useStore();
  const n = s.nutrition[day];
  const done = !!n?.complete;
  if (!n?.entries.length && !done) return null;
  return (
    <button
      onClick={() => s.setDayComplete(day, !done)}
      data-testid="day-complete"
      aria-pressed={done}
      className={cn('flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition', done ? 'border-rec-green/40 bg-rec-green/[0.08]' : 'border-line/10 bg-surface')}
    >
      <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border', done ? 'border-rec-green bg-rec-green text-bg' : 'border-line/30')}>{done && <Check size={14} strokeWidth={3} />}</span>
      <span className="min-w-0">
        <span className="block text-[calc(14px*var(--dt))] font-semibold">{done ? 'Tag vollständig erfasst' : 'Alles eingetragen?'}</span>
        <span className="block text-[calc(11.5px*var(--dt))] text-muted">
          {done ? 'Zählt für Durchschnitte und die Kalorienempfehlung.' : 'Antippen, wenn der Tag komplett ist – sonst zählt er nicht in Durchschnitte.'}
        </span>
      </span>
    </button>
  );
}

function SplitSheet({ targets, onClose }: { targets: DayTargets; onClose: () => void }) {
  const s = useStore();
  const cur = mealSplitOf(s.settings);
  const minP = proteinPerMealMin(s.profile.weight);
  return (
    <Sheet open onClose={onClose} title="Wie viel pro Mahlzeit?">
      <div className="flex flex-col gap-3" data-testid="meal-split">
        <p className="text-[calc(13px*var(--dt))] text-muted">
          Tagesziel {fmtK(targets.kcal)} kcal · {targets.protein} g Eiweiß · {targets.carbs} g KH · {targets.fat} g Fett. Wähle, wie du es über den Tag verteilen willst:
        </p>
        {(Object.keys(MEAL_SPLITS) as MealSplitId[]).map((id) => {
          const sp = MEAL_SPLITS[id];
          const mt = mealTargets(targets, id);
          return (
            <button
              key={id}
              onClick={() => s.mutate((d) => void (d.settings.mealSplit = id))}
              className={cn('rounded-2xl border px-3.5 py-3 text-left transition', id === cur ? 'border-accent bg-accent/10' : 'border-line/10 bg-raised')}
              aria-pressed={id === cur}
            >
              <div className="text-[calc(14.5px*var(--dt))] font-semibold">{sp.label}</div>
              <div className="text-[calc(12px*var(--dt))] text-muted">{sp.text}</div>
              <div className="tnum mt-2 grid grid-cols-4 gap-1 text-center text-[calc(11.5px*var(--dt))]">
                {MEALS.map((m, i) => (
                  <div key={m.id}>
                    <div>{m.emoji}</div>
                    <div className="font-semibold">{mt[i].kcal ? fmtK(mt[i].kcal) : '–'}</div>
                    <div className="text-muted">{mt[i].protein ? `${mt[i].protein} g` : ''}</div>
                  </div>
                ))}
              </div>
            </button>
          );
        })}
        <div className="rounded-2xl bg-raised px-3.5 py-3 text-[calc(12.5px*var(--dt))] leading-relaxed">
          <div className="mb-1 font-semibold">Was die Studien sagen</div>
          <p>
            <b>Kalorien:</b> Wie du sie über den Tag verteilst, ist für Muskelaufbau und Körperfett zweitrangig – entscheidend ist die Tagesmenge. Ein größeres Frühstück macht vielen über den Tag satter, verbrennt aber nicht
            mehr. Nimm die Aufteilung, die zu deinem Alltag passt.
          </p>
          <p className="mt-1.5">
            <b>Eiweiß:</b> Hier lohnt sich Gleichmäßigkeit: pro Hauptmahlzeit mindestens ~0,4 g/kg (bei dir {minP} g), verteilt auf 3–4 Mahlzeiten. Das schlägt „wenig mittags, viel abends“. Mehr auf einmal ist kein Verlust,
            wirkt nur länger. Abends vor dem Schlafen eignet sich eine eiweißreiche Mahlzeit (z. B. Quark).
          </p>
          <p className="mt-1.5">
            <b>Rund ums Training:</b> Eine Mahlzeit mit Eiweiß und Kohlenhydraten 1–3 h vorher und eine innerhalb einiger Stunden danach reichen – ein enges „anaboles Fenster“ gibt es nicht.
          </p>
          <p className="mt-1.5 text-[calc(11px*var(--dt))] text-muted">
            Quellen: Schoenfeld & Aragon 2018 (JISSN); Mamerow et al. 2014; Areta et al. 2013; Trommelen et al. 2023; Schoenfeld et al. 2015 (Mahlzeitenfrequenz); Ruddick-Collins et al. 2022; Aragon & Schoenfeld 2013; Helms et
            al. 2014.
          </p>
        </div>
      </div>
    </Sheet>
  );
}


/* ───────────────────────── Ziel anpassen (mit Empfehlung aus dem Gewichtsverlauf) ───────────────────────── */

function GoalSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const tg = s.settings.targets;
  const w = s.profile.weight;
  const width = Math.max(0, tg.kcalMax - tg.kcalMin);
  const mid = Math.round((tg.kcalMin + tg.kcalMax) / 2);
  const [kcal, setKcal] = useState(mid);
  const [protein, setProtein] = useState(tg.protein);
  const advice = calorieAdvice(s as unknown as AppData);
  const start = startingCalories(s as unknown as AppData);
  // Empfehlung: aus dem Gewichtstrend, solange der reicht – sonst Startwert aus Körperdaten und Training
  const recKcal = advice.status === 'unknown' ? start.rec : Math.round((mid + advice.delta) / 50) * 50;
  const recProtein = Math.round((1.8 * w) / 5) * 5;
  const derived = dayTargets({ ...tg, kcalMin: kcal - width / 2, kcalMax: kcal + width / 2, protein }, w);
  const changed = kcal !== mid || protein !== tg.protein;
  const isRec = kcal === recKcal && protein === recProtein;
  const save = () => {
    s.mutate((d) => {
      if (kcal !== mid) applyCalorieChange(d as unknown as AppData, kcal - mid, 'selbst eingestellt', false);
      d.settings.targets.protein = protein;
    });
    toast('Ziel gespeichert');
    onClose();
  };
  const tr = advice.trend;
  const sex = s.profile.sex;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Tagesziel"
      footer={
        <Button variant="primary" size="lg" className="w-full" disabled={!changed} onClick={save}>
          Speichern
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-testid="goal-sheet">
        <div className="rounded-2xl border border-accent/30 bg-accent/[0.07] px-4 py-3.5" data-testid="goal-rec">
          <div className="label">Für dich empfohlen</div>
          <div className="tnum mt-1 flex items-baseline gap-3">
            <span className="text-[calc(26px*var(--dt))] font-bold leading-none">{fmtK(recKcal)}</span>
            <span className="text-[calc(13px*var(--dt))] text-muted">kcal</span>
            <span className="text-[calc(26px*var(--dt))] font-bold leading-none">{recProtein}</span>
            <span className="text-[calc(13px*var(--dt))] text-muted">g Eiweiß</span>
          </div>
          <p className="mt-2 text-[calc(12.5px*var(--dt))] leading-relaxed text-muted">
            {advice.status === 'unknown' ? (
              <>
                Startwert für Muskelaufbau aus {fmtNum(start.weight, 1)} kg{start.basis === 'mifflin' ? `, ${s.profile.height} cm, ${s.profile.age} Jahre` : ''} und ~{fmtNum(start.perWeek, 0)} Trainings pro Woche: Erhalt ≈ {fmtK(start.maintenance)} kcal + {Math.round(start.surplusPct * 100)} %. Wiege dich 2 Wochen lang morgens – dann passt die App den Wert an deinen echten Verlauf an.
              </>
            ) : (
              <>
                Aus deinem Gewichtsverlauf{tr ? ` (Ø ${fmtNum(tr.mean, 1)} kg, ${tr.perWeek >= 0 ? '+' : ''}${fmtNum(tr.perWeek, 2)} kg/Woche)` : ''}: {advice.title}.{' '}
                {advice.delta !== 0 ? `${advice.delta > 0 ? '+' : '−'}${Math.abs(advice.delta)} kcal gegenüber jetzt.` : advice.status === 'adherence' ? 'Ziel bleibt – erst das Ziel einhalten.' : 'Dein Ziel passt.'}
                <span className="mt-1 block text-[calc(11.5px*var(--dt))]">{advice.text}</span>
              </>
            )}{' '}
            Eiweiß: 1,8 g pro kg Körpergewicht.
          </p>
          {advice.status === 'unknown' && start.basis !== 'mifflin' && (
            <div className="mt-2 flex items-center gap-1.5">
              <span className="text-[calc(12px*var(--dt))]">Genauer mit:</span>
              {(['m', 'f'] as const).map((x) => (
                <button
                  key={x}
                  onClick={() => s.mutate((d) => void (d.profile.sex = x))}
                  className={cn('h-8 rounded-full px-3.5 text-[calc(12.5px*var(--dt))] font-medium', sex === x ? 'bg-fg text-bg' : 'bg-raised')}
                >
                  {x === 'm' ? 'Mann' : 'Frau'}
                </button>
              ))}
            </div>
          )}
          <Button
            variant="primary"
            className="mt-3 w-full"
            disabled={isRec}
            onClick={() => {
              setKcal(recKcal);
              setProtein(recProtein);
            }}
          >
            {isRec ? 'Empfehlung ist eingestellt' : 'Empfehlung übernehmen'}
          </Button>
          {advice.status === 'unknown' && start.basis === 'mifflin' && (
            <button className="mt-2 w-full text-center text-[calc(11.5px*var(--dt))] text-muted underline-offset-2 hover:underline" onClick={() => s.mutate((d) => void (d.profile.sex = undefined))}>
              Berechnet als {sex === 'm' ? 'Mann' : 'Frau'} – ändern
            </button>
          )}
        </div>

        <div>
          <div className="label mb-1.5">Oder selbst einstellen: Kalorien pro Tag</div>
          <Stepper value={kcal} step={50} min={1200} max={6000} unit="kcal" onChange={setKcal} />
          {width > 0 && (
            <p className="tnum mt-1 text-center text-[calc(11.5px*var(--dt))] text-muted">
              Zielkorridor {fmtK(kcal - width / 2)}–{fmtK(kcal + width / 2)} kcal
            </p>
          )}
        </div>

        <label className="flex items-start gap-3 rounded-2xl bg-raised px-3.5 py-3" data-testid="kcal-auto">
          <div className="min-w-0 flex-1">
            <div className="text-[calc(13.5px*var(--dt))] font-semibold">Automatisch anpassen</div>
            <div className="text-[calc(11.5px*var(--dt))] leading-relaxed text-muted">
              Alle 2 Wochen prüft die App deinen Gewichtsverlauf: Nimmst du langsamer zu als geplant, steigen die Kalorien um 100–250 kcal, bei zu schneller Zunahme sinken sie. Du siehst jede Änderung und kannst sie rückgängig machen.
            </div>
          </div>
          <Switch id="kcal-auto" checked={s.settings.kcalAuto !== false} onChange={(v) => s.mutate((d) => void (d.settings.kcalAuto = v))} label="Automatisch anpassen" />
        </label>

        <div>
          <div className="label mb-1.5">Eiweiß pro Tag</div>
          <Stepper value={protein} step={5} min={40} max={400} unit="g" onChange={setProtein} />
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {[1.6, 1.8, 2.0, 2.2].map((k) => {
              const g = Math.round((k * w) / 5) * 5;
              return (
                <button key={k} onClick={() => setProtein(g)} className={cn('rounded-xl py-1.5 text-center text-[calc(12px*var(--dt))]', protein === g ? 'bg-fg text-bg' : 'bg-raised text-muted')}>
                  <div className="font-semibold">{k.toFixed(1).replace('.', ',')} g/kg</div>
                  <div className="tnum">{g} g</div>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[calc(11.5px*var(--dt))] leading-relaxed text-muted">
            Morton et al. 2018 (Meta-Analyse): Oberhalb von ~1,6 g/kg brachte mehr Eiweiß im Mittel keinen weiteren Muskelzuwachs. 2,2 g/kg ist die obere Grenze des 95-%-Konfidenzintervalls dieser Schwelle – also ein Sicherheitspuffer für Menschen, deren Bedarf höher liegt, kein belegter Zusatznutzen gegenüber 1,6 g/kg.
          </p>
        </div>

        <div className="tnum rounded-2xl bg-raised px-3.5 py-3 text-[calc(12.5px*var(--dt))]">
          <div className="mb-0.5 font-semibold">Daraus ergibt sich</div>
          {derived.protein} g Eiweiß · {derived.carbs} g Kohlenhydrate · {derived.fat} g Fett
          <div className="mt-0.5 text-[calc(11.5px*var(--dt))] text-muted">Fett ~27 % der Kalorien (mind. 0,8 g/kg), Kohlenhydrate der Rest.</div>
        </div>
      </div>
    </Sheet>
  );
}

function Stepper({ value, step, min, max, unit, onChange }: { value: number; step: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  return (
    <div className="flex items-center gap-2">
      <Button size="icon" variant="secondary" className="h-11 w-11" onClick={() => set(value - step)} aria-label={`${step} ${unit} weniger`}>
        <Minus size={18} />
      </Button>
      <div className="relative flex-1">
        <input
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
          onBlur={() => set(value)}
          aria-label={unit === 'kcal' ? 'Kalorien' : 'Eiweiß in Gramm'}
          className="tnum h-11 w-full rounded-xl border border-line/10 bg-raised text-center text-[calc(20px*var(--dt))] font-semibold"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[calc(12px*var(--dt))] text-muted">{unit}</span>
      </div>
      <Button size="icon" variant="secondary" className="h-11 w-11" onClick={() => set(value + step)} aria-label={`${step} ${unit} mehr`}>
        <Plus size={18} />
      </Button>
    </div>
  );
}

/* ───────────────────────── Eiweiß-Hinweis (ab dem Nachmittag) ───────────────────────── */

/** Vorschläge für den Rest des Tages – verbleibende kcal + Eiweiß, Tageszeit, Gewohnheit, Vorlieben/Ausschlüsse */
export function SuggestionsCard({ day, eaten, targets }: { day: string; eaten: EntrySum; targets: DayTargets }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const now = new Date();
  if (day !== dateKey() || now.getHours() < 15 || !eaten.count) return null;
  const kcalLeft = Math.round(targets.kcal - eaten.kcal);
  const proteinKnown = eaten.unknown.protein === 0;
  const proteinLeft = proteinKnown ? Math.max(0, Math.round(targets.protein - eaten.protein)) : 0;
  if (kcalLeft < 150 && proteinLeft < 15) return null;
  const ideas = mealSuggestions({ nutrition: s.nutrition, foods: s.foods, today: day, now, remaining: { kcal: Math.max(0, kcalLeft), protein: proteinLeft }, prefs: s.settings.foodPrefs });
  const meal = mealByTime(now) === 'dinner' ? 'dinner' : 'snack';
  return (
    <Card className="border-accent/25" data-testid="suggestions">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[calc(15px*var(--dt))] font-semibold">
            {kcalLeft > 0 ? `Noch ${fmtK(kcalLeft)} kcal` : 'Kalorien erreicht'}
            {proteinLeft >= 15 ? ` · ${proteinLeft} g Eiweiß offen` : ''}
          </div>
          {!proteinKnown && <div className="text-[calc(11.5px*var(--dt))] text-muted">Eiweiß unbekannt bei {eaten.unknown.protein} Einträgen – Vorschläge nur nach Kalorien.</div>}
        </div>
        <button onClick={() => setPrefsOpen(true)} className="flex shrink-0 items-center gap-1 text-[calc(12px*var(--dt))] text-accent" aria-label="Vorlieben">
          <SlidersHorizontal size={13} /> Vorlieben
        </button>
      </div>
      {ideas.length ? (
        <ul className="mt-2 flex flex-col gap-1.5">
          {ideas.map((q) => (
            <li key={q.name}>
              <button
                onClick={() => {
                  const { count: _c, score: _s, why: _w, ...e } = q;
                  s.addFood(day, { ...e, meal });
                  toast(`${q.name} eingetragen`);
                }}
                className="flex w-full items-center gap-3 rounded-xl bg-raised px-3 py-2 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[calc(13.5px*var(--dt))] font-medium">{q.name}</div>
                  <div className="tnum text-[calc(11.5px*var(--dt))] text-muted">{q.why}</div>
                </div>
                <Plus size={16} className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-[calc(12.5px*var(--dt))] text-muted">Nichts Passendes unter deinen Lebensmitteln – trag öfter Gegessenes ein oder lege ein Rezept an.</p>
      )}
      {now.getHours() >= 20 && proteinLeft >= 15 && <p className="mt-2 text-[calc(11.5px*var(--dt))] text-muted">Vor dem Schlafen eignet sich eine eiweißreiche Mahlzeit (z. B. Quark) – sie unterstützt den Muskelaufbau über Nacht.</p>}
      {prefsOpen && <PrefsSheet onClose={() => setPrefsOpen(false)} />}
    </Card>
  );
}

function PrefsSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const p = s.settings.foodPrefs ?? { like: [], exclude: [] };
  const [like, setLike] = useState(p.like.join(', '));
  const [excl, setExcl] = useState(p.exclude.join(', '));
  const split = (x: string) => x.split(/[,;\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Vorlieben für Vorschläge"
      footer={
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={() => {
            s.mutate((d) => void (d.settings.foodPrefs = { like: split(like), exclude: split(excl) }));
            onClose();
          }}
        >
          Speichern
        </Button>
      }
    >
      <div className="flex flex-col gap-3" data-testid="prefs">
        <Field label="Mag ich gern (wird bevorzugt)">
          <Input id="pref-like" placeholder="z. B. skyr, hähnchen, reis" value={like} onChange={(e) => setLike(e.target.value)} />
        </Field>
        <Field label="Nie vorschlagen">
          <Input id="pref-excl" placeholder="z. B. fisch, thunfisch, ei" value={excl} onChange={(e) => setExcl(e.target.value)} />
        </Field>
        <p className="text-[calc(11.5px*var(--dt))] text-muted">Stichwörter mit Komma trennen. Ein Vorschlag wird ausgeschlossen, sobald sein Name eines der Wörter enthält.</p>
      </div>
    </Sheet>
  );
}

/* ───────────────────────── Rezepte ───────────────────────── */

type Ing = NonNullable<FoodItem['recipe']>['ingredients'][number];

function RecipeSheet({ day, meal, onClose }: { day: string; meal?: MealId; onClose: () => void }) {
  const s = useStore();
  const recipes = (s.foods ?? []).filter((f) => f.recipe);
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'edit'; id?: string } | { kind: 'log'; food: FoodItem }>({ kind: 'list' });
  if (view.kind === 'edit') return <RecipeEditor id={view.id} onClose={() => setView({ kind: 'list' })} />;
  return (
    <Sheet open onClose={onClose} title={view.kind === 'log' ? 'Portion wählen' : 'Rezepte'}>
      {view.kind === 'log' ? (
        <PortionPicker food={view.food} day={day} source="recipe" meal={meal} onDone={onClose} />
      ) : (
        <div className="flex flex-col gap-3" data-testid="recipes">
          {recipes.length ? (
            <ul className="flex flex-col gap-1.5">
              {recipes.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-xl bg-raised px-3 py-2.5">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setView({ kind: 'log', food: r })}>
                    <div className="truncate text-[calc(14px*var(--dt))] font-medium">🍲 {r.name}</div>
                    <div className="tnum text-[calc(11.5px*var(--dt))] text-muted">
                      {r.recipe!.servings} Portionen à {r.servingG} g · {Math.round((r.kcal100 * (r.servingG ?? 100)) / 100)} kcal · {fmtNum(Math.round((r.protein100 * (r.servingG ?? 100)) / 10) / 10)} g Eiweiß pro Portion
                    </div>
                  </button>
                  <Button size="icon" variant="ghost" aria-label={`${r.name} bearbeiten`} onClick={() => setView({ kind: 'edit', id: r.id })}>
                    <Pencil size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[calc(13px*var(--dt))] text-muted">Noch keine Rezepte. Lege eins aus mehreren Zutaten an, z. B. deinen Meal-Prep-Topf, und trage später einzelne Portionen ein.</p>
          )}
          <Button variant="primary" size="lg" onClick={() => setView({ kind: 'edit' })}>
            <Plus size={17} /> Neues Rezept
          </Button>
        </div>
      )}
    </Sheet>
  );
}

function RecipeEditor({ id, onClose }: { id?: string; onClose: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const cur = id ? s.foods?.find((f) => f.id === id) : undefined;
  const [name, setName] = useState(cur?.name ?? '');
  const [ings, setIngs] = useState<Ing[]>(cur?.recipe?.ingredients ?? []);
  const [servings, setServings] = useState(String(cur?.recipe?.servings ?? 4));
  const sumG = ings.reduce((a, i) => a + i.grams, 0);
  const [total, setTotal] = useState(cur?.recipe ? String(cur.recipe.totalG) : '');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<FoodItem | null>(null);
  const [g, setG] = useState('');
  const [manual, setManual] = useState({ name: '', grams: '', kcal: '', protein: '', carbs: '', fat: '' });
  const found = q.trim().length >= 2 ? [...searchMine((s.foods ?? []).filter((f) => !f.recipe), q), ...searchBasics(q)].slice(0, 8) : [];
  const sum = sumEntries(ings.map((i, k) => ({ id: String(k), ...i })));
  const totalG = optNum(total) ?? sumG;
  const n = Math.max(1, Math.round(optNum(servings) ?? 1));
  const addPicked = () => {
    const grams = optNum(g);
    if (!pick || !grams) return;
    const p = portion(pick, grams);
    setIngs([...ings, { name: pick.name, grams: Math.round(grams), kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat }]);
    setPick(null);
    setQ('');
    setG('');
  };
  const addManual = () => {
    const grams = optNum(manual.grams);
    const kcal = optNum(manual.kcal);
    if (!manual.name.trim() || !grams || kcal == null) return toast('Name, Menge und kcal der Zutat angeben');
    setIngs([...ings, { name: manual.name.trim(), grams: Math.round(grams), kcal: Math.round(kcal), protein: optNum(manual.protein), carbs: optNum(manual.carbs), fat: optNum(manual.fat) }]);
    setManual({ name: '', grams: '', kcal: '', protein: '', carbs: '', fat: '' });
  };
  const save = () => {
    if (!name.trim() || !ings.length) return toast('Name und mindestens eine Zutat angeben');
    s.saveRecipe({ id, name, ingredients: ings, totalG: totalG || sumG, servings: n });
    toast(`Rezept „${name.trim()}“ gespeichert`);
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={cur ? 'Rezept bearbeiten' : 'Neues Rezept'}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim() || !ings.length}>
          Rezept speichern
        </Button>
      }
    >
      <div className="flex flex-col gap-3" data-testid="recipe-editor">
        <Field label="Name">
          <Input id="r-name" placeholder="z. B. Chili con Carne (Meal Prep)" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div>
          <div className="label mb-1">Zutaten</div>
          <ul className="flex flex-col divide-y divide-line/[0.06]" data-testid="recipe-ings">
            {ings.map((i, k) => (
              <li key={k} className="flex items-center gap-2 py-2 text-[calc(13px*var(--dt))]">
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {i.name} · {i.grams} g
                  </div>
                  <div className="tnum text-[calc(11.5px*var(--dt))] text-muted">{macroLine(i)}</div>
                </div>
                <Button size="icon" variant="ghost" aria-label={`${i.name} entfernen`} onClick={() => setIngs(ings.filter((_, x) => x !== k))}>
                  <Trash2 size={13} />
                </Button>
              </li>
            ))}
            {!ings.length && <li className="py-3 text-[calc(12.5px*var(--dt))] text-muted">Noch keine Zutaten.</li>}
          </ul>
        </div>
        <div className="rounded-2xl bg-raised p-3">
          <div className="mb-1.5 text-[calc(12.5px*var(--dt))] font-semibold">Zutat hinzufügen</div>
          {pick ? (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1 text-[calc(13px*var(--dt))]">
                <div className="truncate font-medium">{pick.name}</div>
                <div className="text-[calc(11px*var(--dt))] text-muted">
                  {pick.kcal100} kcal · {fmtNum(pick.protein100)} g E je 100 g
                </div>
              </div>
              <Field label="Menge g">
                <Input id="r-g" inputMode="decimal" autoFocus className="w-20" value={g} onChange={(e) => setG(e.target.value)} />
              </Field>
              <Button variant="primary" size="icon" className="h-10 w-10" aria-label="Zutat übernehmen" onClick={addPicked}>
                <Plus size={17} />
              </Button>
            </div>
          ) : (
            <>
              <Input id="r-q" placeholder="Zutat suchen (eigene + Grundnahrungsmittel)" value={q} onChange={(e) => setQ(e.target.value)} />
              {found.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {found.map((f) => (
                    <li key={f.id}>
                      <button className="w-full rounded-lg bg-bg/60 px-2.5 py-1.5 text-left text-[calc(12.5px*var(--dt))]" onClick={() => setPick(f)}>
                        {f.name}
                        {f.brand ? ` · ${f.brand}` : ''} <span className="text-muted">({f.kcal100} kcal/100 g)</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-2">
                <summary className="cursor-pointer text-[calc(12px*var(--dt))] text-muted">Oder von Hand (Werte für die Menge)</summary>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <Input id="r-mn" placeholder="Name" className="col-span-2" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} />
                  <Input id="r-mg" placeholder="g" inputMode="decimal" value={manual.grams} onChange={(e) => setManual({ ...manual, grams: e.target.value })} />
                  <Input id="r-mk" placeholder="kcal" inputMode="decimal" value={manual.kcal} onChange={(e) => setManual({ ...manual, kcal: e.target.value })} />
                  <Input id="r-mp" placeholder="Eiweiß ?" inputMode="decimal" value={manual.protein} onChange={(e) => setManual({ ...manual, protein: e.target.value })} />
                  <Input id="r-mc" placeholder="KH ?" inputMode="decimal" value={manual.carbs} onChange={(e) => setManual({ ...manual, carbs: e.target.value })} />
                  <Input id="r-mf" placeholder="Fett ?" inputMode="decimal" value={manual.fat} onChange={(e) => setManual({ ...manual, fat: e.target.value })} />
                  <Button variant="secondary" className="col-span-2" onClick={addManual}>
                    Zutat hinzufügen
                  </Button>
                </div>
              </details>
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label={`Gesamtgewicht fertig (g)`}>
            <Input id="r-total" inputMode="decimal" placeholder={String(sumG || '')} value={total} onChange={(e) => setTotal(e.target.value)} />
          </Field>
          <Field label="Portionen">
            <Input id="r-serv" inputMode="numeric" value={servings} onChange={(e) => setServings(e.target.value)} />
          </Field>
        </div>
        <p className="text-[calc(11px*var(--dt))] text-muted">Gesamtgewicht leer = Summe der Zutaten ({sumG} g). Nach dem Kochen gewogen ist genauer (Wasser verdampft oder kommt dazu).</p>
        {ings.length > 0 && (
          <div className="tnum rounded-2xl bg-accent/10 px-3.5 py-3 text-[calc(12.5px*var(--dt))]" data-testid="recipe-portion">
            <div className="font-semibold">
              1 Portion ≈ {Math.round(totalG / n)} g · {Math.round(sum.kcal / n)} kcal
            </div>
            <div className="text-muted">
              {sum.unknown.protein ? '≥ ' : ''}
              {fmtNum(Math.round((sum.protein / n) * 10) / 10)} g Eiweiß · {sum.unknown.carbs ? '? ' : `${fmtNum(Math.round((sum.carbs / n) * 10) / 10)} g `}KH · {sum.unknown.fat ? '? ' : `${fmtNum(Math.round((sum.fat / n) * 10) / 10)} g `}Fett
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Hinweis nach einer automatischen Kalorienänderung (10 Tage sichtbar) – mit Rückgängig */
export function AutoKcalNotice() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const log = s.settings.kcalLog ?? [];
  const last = log[log.length - 1];
  if (!last?.auto) return null;
  const age = Math.round((new Date(dateKey()).getTime() - new Date(last.date).getTime()) / 86400000);
  if (age > 10) return null;
  const up = last.to > last.from;
  return (
    <div className="mb-3 rounded-xl bg-accent/10 px-3 py-2.5 text-[calc(12.5px*var(--dt))]" data-testid="auto-kcal-notice">
      <div className="font-semibold">
        Automatisch angepasst: {fmtK(last.from)} → {fmtK(last.to)} kcal ({up ? '+' : '−'}
        {Math.abs(last.to - last.from)})
      </div>
      <div className="text-muted">
        {last.reason} · {age === 0 ? 'heute' : age === 1 ? 'gestern' : `vor ${age} Tagen`}
      </div>
      <button
        className="mt-1 text-[calc(12px*var(--dt))] font-medium text-accent"
        onClick={() => {
          s.mutate((d) => {
            const diff = last.from - last.to;
            d.settings.targets.kcalMin += diff;
            d.settings.targets.kcalMax += diff;
            // Zeitpunkt bleibt: die nächste automatische Prüfung kommt erst in 14 Tagen
            d.settings.kcalLog = [...(d.settings.kcalLog ?? []).slice(0, -1), { ...last, auto: false, reason: `${last.reason} (rückgängig gemacht)`, to: last.from }];
          });
          toast('Änderung rückgängig gemacht');
        }}
      >
        Rückgängig
      </button>
    </div>
  );
}
