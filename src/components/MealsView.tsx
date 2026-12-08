import { useState } from 'react';
import { ArrowRight, Camera, Info, Minus, Pencil, Plus, ScanBarcode, Search, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { AppData, FoodEntry, MealId, MealSplitId } from '../lib/types';
import { applyCalorieChange, calorieAdvice, startingCalories } from '../engine/stats';
import { cn, dateKey, fmtNum } from '../lib/utils';
import { Button, Card, Field, Input, Ring, Sheet, Switch } from './ui';
import { BarcodeSheet, FoodSearchSheet, FoodThumb, PhotoSheet } from './FoodAdd';
import { MEALS, MEAL_SPLITS, QUICK_FOODS, dayTargets, frequentFoods, proteinIdeas, groupByMeal, mealByTime, mealSplitOf, mealTargets, proteinPerMealMin, sumEntries, type DayTargets, type MealTarget } from '../engine/meals';


const fmtK = (x: number) => fmtNum(Math.round(x), 0);

/* ───────────────────────── Tagesübersicht: Bogen + Makros ───────────────────────── */

export function DaySummary({ eaten, t }: { eaten: ReturnType<typeof sumEntries>; t: DayTargets }) {
  const left = t.kcal - eaten.kcal;
  const v = Math.max(0, Math.min(1, eaten.kcal / Math.max(1, t.kcal)));
  // Bogen über 240° (unten offen)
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
  const end = start + SWEEP * v;
  const [dx, dy] = pt(end);
  const over = left < 0;
  const [goalOpen, setGoalOpen] = useState(false);
  return (
    <Card className="px-4 pb-5 pt-3" data-testid="day-summary">
      {goalOpen && <GoalSheet onClose={() => setGoalOpen(false)} />}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center">
        <Stat value={fmtK(eaten.kcal)} label="Gegessen" />
        <div className="relative h-[150px] w-[176px]">
          <svg viewBox="0 0 200 175" className="h-full w-full" aria-hidden>
            <path d={arc(start, start + SWEEP)} fill="none" stroke="rgb(var(--line) / 0.12)" strokeWidth={SW} strokeLinecap="round" />
            {v > 0.005 && <path d={arc(start, end)} fill="none" stroke={over ? 'rgb(var(--rec-orange))' : 'rgb(var(--accent))'} strokeWidth={SW} strokeLinecap="round" />}
            <circle cx={dx} cy={dy} r={7} fill={over ? 'rgb(var(--rec-orange))' : 'rgb(var(--accent))'} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pb-3 text-center">
            <div className="tnum text-[30px] font-bold leading-none tracking-tight">{fmtK(Math.abs(left))}</div>
            <div className="mt-1 text-[13px] text-muted">{over ? 'zu viel' : 'Übrig'}</div>
          </div>
        </div>
        <button onClick={() => setGoalOpen(true)} className="flex flex-col items-center text-center" data-testid="goal-open" aria-label="Ziel anpassen">
          <div className="tnum text-[20px] font-semibold">{fmtK(t.kcal)}</div>
          <div className="flex items-center gap-1 text-[12.5px] text-muted">
            Ziel <Pencil size={11} />
          </div>
        </button>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-4">
        <Macro label="Kohlenhydrate" value={eaten.carbs} goal={t.carbs} />
        <Macro label="Eiweiß" value={eaten.protein} goal={t.protein} />
        <Macro label="Fett" value={eaten.fat} goal={t.fat} />
      </div>
    </Card>
  );
}

function Stat({ value, label, hint }: { value: string; label: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-col items-center text-center">
      <div className="tnum text-[20px] font-semibold">{value}</div>
      <button className={cn('text-[12.5px] text-muted', hint && 'underline decoration-dotted underline-offset-2')} disabled={!hint} onClick={() => setShow(!show)}>
        {label}
      </button>
      {show && hint && <p className="mt-1 max-w-[7.5rem] text-[10.5px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

function Macro({ label, value, goal }: { label: string; value: number; goal: number }) {
  const v = goal > 0 ? Math.min(1, value / goal) : 0;
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="relative h-1.5 w-full rounded-full bg-line/10">
        <div className={cn('absolute inset-y-0 left-0 rounded-full', value > goal * 1.1 ? 'bg-rec-orange' : 'bg-accent')} style={{ width: `${v * 100}%` }} />
      </div>
      <div className="tnum text-[12.5px] font-semibold">
        {fmtK(value)} / {fmtK(goal)} g
      </div>
    </div>
  );
}

/* ───────────────────────── Mahlzeiten-Liste ───────────────────────── */

type Open = { kind: 'add' | 'detail' | 'photo' | 'barcode' | 'search'; meal: MealId | 'other' } | { kind: 'split' } | null;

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
  return (
    <>
      <div className="mt-2 flex items-baseline justify-between px-1">
        <h2 className="text-[20px] font-bold tracking-tight">Mahlzeiten</h2>
        <button onClick={() => setOpen({ kind: 'split' })} className="text-[13.5px] font-semibold text-accent" data-testid="meal-split-open">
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
                    <span className="text-[22px] leading-none">{m.emoji}</span>
                  </Ring>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[16px] font-semibold">
                      {m.label} <ArrowRight size={15} strokeWidth={2.4} />
                    </div>
                    <div className="tnum text-[13px] text-muted">
                      {fmtK(sum.kcal)} / {fmtK(t.kcal)} kcal
                    </div>
                    <div className={cn('tnum text-[11.5px]', t.protein && sum.protein >= t.protein * 0.9 ? 'text-rec-green' : 'text-muted')}>
                      {fmtK(sum.protein)} / {t.protein} g Eiweiß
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
                <div className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-full bg-raised text-[20px]">🍽️</div>
                <div>
                  <div className="flex items-center gap-1.5 text-[15px] font-semibold">
                    Ohne Mahlzeit <ArrowRight size={14} />
                  </div>
                  <div className="tnum text-[12.5px] text-muted">
                    {groups.other.length} {groups.other.length === 1 ? 'Eintrag' : 'Einträge'} · {fmtK(sumEntries(groups.other).kcal)} kcal – antippen zum Zuordnen
                  </div>
                </div>
              </button>
            </li>
          )}
        </ul>
      </Card>

      {open?.kind === 'add' && open.meal !== 'other' && <MealAddSheet day={day} initial={open.meal} onClose={close} onPick={(kind, m) => setOpen({ kind, meal: m })} />}
      {open?.kind === 'detail' && <MealDetailSheet day={day} meal={open.meal} target={open.meal === 'other' ? undefined : mt.find((x) => x.id === open.meal)} onClose={close} onAdd={() => open.meal !== 'other' && setOpen({ kind: 'add', meal: open.meal })} />}
      <PhotoSheet open={open?.kind === 'photo'} onClose={close} day={day} meal={meal} />
      {open?.kind === 'barcode' && <BarcodeSheet open onClose={close} day={day} meal={meal} />}
      <FoodSearchSheet open={open?.kind === 'search'} onClose={close} day={day} meal={meal} />
      {open?.kind === 'split' && <SplitSheet targets={targets} onClose={close} />}
    </>
  );
}

const mealLabel = (m: MealId | 'other') => (m === 'other' ? 'Ohne Mahlzeit' : MEALS.find((x) => x.id === m)!.label);

function MealAddSheet({ day, initial, onClose, onPick }: { day: string; initial: MealId; onClose: () => void; onPick: (k: 'photo' | 'barcode' | 'search', meal: MealId) => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [meal, setMeal] = useState<MealId>(initial);
  const [form, setForm] = useState({ name: '', kcal: '', protein: '' });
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
              className={cn('h-9 rounded-full text-[12.5px] font-medium transition', meal === m.id ? 'bg-fg text-bg' : 'text-muted')}
            >
              {m.id === 'breakfast' ? 'Frühstück' : m.id === 'lunch' ? 'Mittag' : m.id === 'dinner' ? 'Abend' : 'Snack'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="secondary" size="lg" className="px-2" onClick={() => onPick('photo', meal)}>
            <Camera size={17} className="shrink-0" /> Foto
          </Button>
          <Button variant="secondary" size="lg" className="px-2" onClick={() => onPick('barcode', meal)}>
            <ScanBarcode size={17} className="shrink-0" /> Barcode
          </Button>
          <Button variant="secondary" size="lg" className="px-2" onClick={() => onPick('search', meal)}>
            <Search size={17} className="shrink-0" /> Suchen
          </Button>
        </div>
        <div>
          <div className="label mb-1">{freq.length ? 'Häufig gegessen' : 'Vorschläge'}</div>
          <ul className="flex flex-col divide-y divide-line/[0.06]" data-testid="frequent">
            {list.map((q) => (
              <li key={q.name}>
                <button onClick={() => add(Object.fromEntries(Object.entries(q).filter(([k]) => k !== 'count')) as Omit<FoodEntry, 'id'>)} className="flex w-full items-center gap-3 py-2.5 text-left">
                  {imgOf(q.foodId) && <FoodThumb src={imgOf(q.foodId)} size={38} />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px]">{q.name}</div>
                    <div className="tnum text-[12px] text-muted">
                      {q.kcal} kcal · {fmtNum(q.protein)} g Eiweiß{q.count > 1 ? ` · ${q.count}× gegessen` : ''}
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
        <form
          className="grid grid-cols-[1fr_4.5rem_4.5rem_auto] items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name || !form.kcal) return toast('Name und Kalorien angeben');
            add({ name: form.name, kcal: Number(form.kcal), protein: Number(form.protein || 0), source: 'manual' });
            setForm({ name: '', kcal: '', protein: '' });
          }}
        >
          <Field label="Von Hand">
            <Input id="m-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="z. B. Müsli" />
          </Field>
          <Field label="kcal">
            <Input id="m-kcal" inputMode="numeric" value={form.kcal} onChange={(e) => setForm({ ...form, kcal: e.target.value })} />
          </Field>
          <Field label="Eiweiß g">
            <Input id="m-prot" inputMode="numeric" value={form.protein} onChange={(e) => setForm({ ...form, protein: e.target.value })} />
          </Field>
          <Button type="submit" variant="primary" size="icon" className="h-10 w-10" aria-label="Eintragen">
            <Plus size={18} />
          </Button>
        </form>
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
  return (
    <Sheet open onClose={onClose} title={mealLabel(meal)}>
      <div className="flex flex-col gap-3" data-testid="meal-detail">
        <div className="tnum grid grid-cols-4 gap-2 rounded-2xl bg-raised px-3 py-3 text-center">
          {[
            ['kcal', sum.kcal, target?.kcal],
            ['Eiweiß', sum.protein, target?.protein],
            ['KH', sum.carbs, undefined],
            ['Fett', sum.fat, undefined],
          ].map(([l, v, g]) => (
            <div key={l as string}>
              <div className="text-[16px] font-semibold">{fmtK(v as number)}</div>
              <div className="text-[11px] text-muted">
                {l as string}
                {g != null ? ` / ${fmtK(g as number)}` : ''}
              </div>
            </div>
          ))}
        </div>
        {main && entries.length > 0 && sum.protein < minP && (
          <p className="rounded-xl bg-rec-yellow/10 px-3 py-2 text-[12.5px]">
            Noch {fmtK(minP - sum.protein)} g Eiweiß bis {minP} g (0,4 g/kg) – ab da nutzt eine Mahlzeit den Muskelaufbau voll aus.
          </p>
        )}
        <ul className="flex flex-col divide-y divide-line/[0.06]">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center gap-2 py-2.5 text-[14px]">
              {imgOf(e.foodId) && <FoodThumb src={imgOf(e.foodId)} size={36} />}
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  {e.source === 'photo' ? '📷 ' : e.source === 'barcode' ? '▥ ' : ''}
                  {e.name}
                </div>
                <div className="tnum text-[12px] text-muted">
                  {e.kcal} kcal · {fmtNum(e.protein)} g Eiweiß
                </div>
              </div>
              <select
                aria-label="Mahlzeit ändern"
                value={e.meal ?? ''}
                onChange={(ev) => s.moveFood(day, e.id, ev.target.value as MealId)}
                className="h-8 max-w-[7.5rem] rounded-lg border border-line/10 bg-raised px-1.5 text-[12px]"
              >
                {!e.meal && <option value="">Zuordnen …</option>}
                {MEALS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <Button size="icon" variant="ghost" onClick={() => s.removeFood(day, e.id)} aria-label="Löschen">
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
          {!entries.length && <li className="py-6 text-center text-[13px] text-muted">Noch nichts eingetragen.</li>}
        </ul>
        {meal !== 'other' && (
          <Button variant="primary" size="lg" onClick={onAdd}>
            <Plus size={17} /> Hinzufügen
          </Button>
        )}
      </div>
    </Sheet>
  );
}

function SplitSheet({ targets, onClose }: { targets: DayTargets; onClose: () => void }) {
  const s = useStore();
  const cur = mealSplitOf(s.settings);
  const minP = proteinPerMealMin(s.profile.weight);
  return (
    <Sheet open onClose={onClose} title="Wie viel pro Mahlzeit?">
      <div className="flex flex-col gap-3" data-testid="meal-split">
        <p className="text-[13px] text-muted">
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
              <div className="text-[14.5px] font-semibold">{sp.label}</div>
              <div className="text-[12px] text-muted">{sp.text}</div>
              <div className="tnum mt-2 grid grid-cols-4 gap-1 text-center text-[11.5px]">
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
        <div className="rounded-2xl bg-raised px-3.5 py-3 text-[12.5px] leading-relaxed">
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
          <p className="mt-1.5 text-[11px] text-muted">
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
            <span className="text-[26px] font-bold leading-none">{fmtK(recKcal)}</span>
            <span className="text-[13px] text-muted">kcal</span>
            <span className="text-[26px] font-bold leading-none">{recProtein}</span>
            <span className="text-[13px] text-muted">g Eiweiß</span>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {advice.status === 'unknown' ? (
              <>
                Startwert für Muskelaufbau aus {fmtNum(start.weight, 1)} kg{start.basis === 'mifflin' ? `, ${s.profile.height} cm, ${s.profile.age} Jahre` : ''} und ~{fmtNum(start.perWeek, 0)} Trainings pro Woche: Erhalt ≈ {fmtK(start.maintenance)} kcal + {Math.round(start.surplusPct * 100)} %. Wiege dich 2 Wochen lang morgens – dann passt die App den Wert an deinen echten Verlauf an.
              </>
            ) : (
              <>
                Aus deinem Gewichtsverlauf{tr ? ` (Ø ${fmtNum(tr.mean, 1)} kg, ${tr.perWeek >= 0 ? '+' : ''}${fmtNum(tr.perWeek, 2)} kg/Woche)` : ''}: {advice.title}.{' '}
                {advice.delta !== 0 ? `${advice.delta > 0 ? '+' : '−'}${Math.abs(advice.delta)} kcal gegenüber jetzt.` : 'Dein Ziel passt.'}
              </>
            )}{' '}
            Eiweiß: 1,8 g pro kg Körpergewicht.
          </p>
          {advice.status === 'unknown' && start.basis !== 'mifflin' && (
            <div className="mt-2 flex items-center gap-1.5">
              <span className="text-[12px]">Genauer mit:</span>
              {(['m', 'f'] as const).map((x) => (
                <button
                  key={x}
                  onClick={() => s.mutate((d) => void (d.profile.sex = x))}
                  className={cn('h-8 rounded-full px-3.5 text-[12.5px] font-medium', sex === x ? 'bg-fg text-bg' : 'bg-raised')}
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
            <button className="mt-2 w-full text-center text-[11.5px] text-muted underline-offset-2 hover:underline" onClick={() => s.mutate((d) => void (d.profile.sex = undefined))}>
              Berechnet als {sex === 'm' ? 'Mann' : 'Frau'} – ändern
            </button>
          )}
        </div>

        <div>
          <div className="label mb-1.5">Oder selbst einstellen: Kalorien pro Tag</div>
          <Stepper value={kcal} step={50} min={1200} max={6000} unit="kcal" onChange={setKcal} />
          {width > 0 && (
            <p className="tnum mt-1 text-center text-[11.5px] text-muted">
              Zielkorridor {fmtK(kcal - width / 2)}–{fmtK(kcal + width / 2)} kcal
            </p>
          )}
        </div>

        <label className="flex items-start gap-3 rounded-2xl bg-raised px-3.5 py-3" data-testid="kcal-auto">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold">Automatisch anpassen</div>
            <div className="text-[11.5px] leading-relaxed text-muted">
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
                <button key={k} onClick={() => setProtein(g)} className={cn('rounded-xl py-1.5 text-center text-[12px]', protein === g ? 'bg-fg text-bg' : 'bg-raised text-muted')}>
                  <div className="font-semibold">{k.toFixed(1).replace('.', ',')} g/kg</div>
                  <div className="tnum">{g} g</div>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            Ab ~1,6 g/kg ist der Zusatznutzen fürs Muskelwachstum gering, bis 2,2 g/kg gibt es noch einen kleinen Vorteil (Morton et al. 2018).
          </p>
        </div>

        <div className="tnum rounded-2xl bg-raised px-3.5 py-3 text-[12.5px]">
          <div className="mb-0.5 font-semibold">Daraus ergibt sich</div>
          {derived.protein} g Eiweiß · {derived.carbs} g Kohlenhydrate · {derived.fat} g Fett
          <div className="mt-0.5 text-[11.5px] text-muted">Fett ~27 % der Kalorien (mind. 0,8 g/kg), Kohlenhydrate der Rest.</div>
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
          className="tnum h-11 w-full rounded-xl border border-line/10 bg-raised text-center text-[20px] font-semibold"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">{unit}</span>
      </div>
      <Button size="icon" variant="secondary" className="h-11 w-11" onClick={() => set(value + step)} aria-label={`${step} ${unit} mehr`}>
        <Plus size={18} />
      </Button>
    </div>
  );
}

/* ───────────────────────── Eiweiß-Hinweis (ab dem Nachmittag) ───────────────────────── */

export function ProteinNudge({ day, eaten, targets }: { day: string; eaten: ReturnType<typeof sumEntries>; targets: DayTargets }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const now = new Date();
  const missing = Math.round(targets.protein - eaten.protein);
  if (day !== dateKey() || now.getHours() < 16 || missing < 15) return null;
  const ideas = proteinIdeas(s.nutrition, day, missing, targets.kcal - eaten.kcal);
  const meal = mealByTime(now) === 'dinner' ? 'dinner' : 'snack';
  return (
    <Card className="border-accent/25" data-testid="protein-nudge">
      <div className="text-[15px] font-semibold">Noch {missing} g Eiweiß offen</div>
      <p className="mt-0.5 text-[12.5px] text-muted">
        {now.getHours() >= 20 ? 'Eine eiweißreiche Mahlzeit vor dem Schlafen (z. B. Quark oder Skyr) hilft dem Muskelaufbau über Nacht.' : 'Mit einer dieser Portionen kommst du näher ran:'}
      </p>
      {ideas.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {ideas.map((q) => (
            <li key={q.name}>
              <button
                onClick={() => {
                  const { count: _c, score: _s, ...e } = q;
                  s.addFood(day, { ...e, meal });
                  toast(`${q.name} eingetragen`);
                }}
                className="flex w-full items-center gap-3 rounded-xl bg-raised px-3 py-2 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium">{q.name}</div>
                  <div className="tnum text-[11.5px] text-muted">
                    +{fmtNum(q.protein)} g Eiweiß · {q.kcal} kcal
                  </div>
                </div>
                <Plus size={16} className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
    <div className="mb-3 rounded-xl bg-accent/10 px-3 py-2.5 text-[12.5px]" data-testid="auto-kcal-notice">
      <div className="font-semibold">
        Automatisch angepasst: {fmtK(last.from)} → {fmtK(last.to)} kcal ({up ? '+' : '−'}
        {Math.abs(last.to - last.from)})
      </div>
      <div className="text-muted">
        {last.reason} · {age === 0 ? 'heute' : age === 1 ? 'gestern' : `vor ${age} Tagen`}
      </div>
      <button
        className="mt-1 text-[12px] font-medium text-accent"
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
