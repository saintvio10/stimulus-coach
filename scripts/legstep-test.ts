// P16: Beinstrecker, Beinbeuger, Beinpresse in 2,5-kg-Schritten – Migration bestehender Daten.
// Neue Profile starten neutral (Geräte-Standard 5 kg) – persönliche Gerätestufen sind kein Standardwert.
import { defaultData, migrate } from '../src/lib/store';
import { nextWeight, prevWeight, snapWeight } from '../src/lib/utils';
let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const IDS = ['leg-extension', 'seated-leg-curl', 'leg-press'];
const fresh = defaultData();
for (const id of IDS) ok(fresh.exercises.find((e) => e.id === id)!.increment == null, `Neues Profil: ${id} ohne persönliche Schrittweite`);
ok(migrate({}).exercises.every((e) => !IDS.includes(e.id) || e.increment == null), 'Neues Profil nach Migration: keine 2,5-kg-Vorgabe');
const d = defaultData();
d.version = 3;
const dm = migrate(JSON.parse(JSON.stringify(d)));
d.exercises = dm.exercises;
for (const id of IDS) {
  const ex = d.exercises.find((e) => e.id === id)!;
  const up1 = nextWeight(40, ex, d.settings);
  const up2 = nextWeight(up1, ex, d.settings);
  const dn1 = prevWeight(up2, ex, d.settings);
  const dn2 = prevWeight(dn1, ex, d.settings);
  ok(up1 === 42.5 && up2 === 45 && dn1 === 42.5 && dn2 === 40, `${ex.name}: 40 → ${up1} → ${up2} → ${dn1} → ${dn2}`);
  ok(snapWeight(42.5, ex, d.settings) === 42.5, `${ex.name}: 42,5 bleibt 42,5 (kein Runden auf 40/45)`);
}
// andere Maschinen bleiben bei 5 kg
const lat = d.exercises.find((e) => e.id === 'chest-press') ?? d.exercises.find((e) => e.equipment === 'machine' && !IDS.includes(e.id))!;
ok(nextWeight(40, lat, d.settings) === 45, `${lat.name}: weiterhin 5-kg-Schritte (40 → 45)`);

// Migration: alter Stand (v3) ohne increment → 2,5; eigene Schrittweite bleibt
const old = defaultData();
old.version = 3;
old.exercises = old.exercises.map((e) => (IDS.includes(e.id) ? { ...e, increment: e.id === 'leg-press' ? 10 : undefined } : e));
const m = migrate(JSON.parse(JSON.stringify(old)));
ok(m.exercises.find((e) => e.id === 'leg-extension')!.increment === 2.5, 'Migration v3→v4: Beinstrecker ohne eigene Schrittweite → 2,5');
ok(m.exercises.find((e) => e.id === 'seated-leg-curl')!.increment === 2.5, 'Migration v3→v4: Beinbeuger → 2,5');
ok(m.exercises.find((e) => e.id === 'leg-press')!.increment === 10, 'Migration: eigene Schrittweite (10) bleibt erhalten');
// nach der Migration (v4) wird ein bewusst gelöschter Wert nicht erneut gesetzt
const v4 = JSON.parse(JSON.stringify(m));
v4.exercises = v4.exercises.map((e: { id: string }) => (e.id === 'leg-extension' ? { ...e, increment: undefined } : e));
ok(migrate(v4).exercises.find((e) => e.id === 'leg-extension')!.increment == null, 'v4: selbst entfernte Schrittweite bleibt entfernt');

console.log(fails ? `${fails} Fehler` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
