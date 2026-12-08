// Lebensmittel: Open-Food-Facts-Zuordnung, Portionen, eigene Datenbank, Zusammenführen; Foto-KI ohne Schlüssel
import { _resetSearchState, entryFrom, fromOff, offByBarcode, offSearch, portion, searchMine, upsertFood } from '../src/lib/foods';
import { analyzeFoodPhoto, FoodAiError } from '../src/lib/foodAi';
import { mergeData, syncMerge } from '../src/lib/merge';
import { defaultData } from './profile-fixture';
import type { AppData, FoodItem } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
(async () => {
  // Riegel aus Open Food Facts (je 100 g + Portion)
  const bar = fromOff({ code: '5000159461122', product_name: 'Snickers', brands: 'Mars, Inc', serving_quantity: 50, nutriments: { 'energy-kcal_100g': 481, proteins_100g: 8.6, carbohydrates_100g: 60, fat_100g: 23 } })!;
  ok(bar.name === 'Snickers' && bar.brand === 'Mars' && bar.kcal100 === 481 && bar.servingG === 50, `Open Food Facts → ${bar.name} (${bar.brand}), ${bar.kcal100} kcal/100 g, Portion ${bar.servingG} g`);
  const p = portion(bar, 50);
  ok(p.kcal === 241 && p.protein === 4.3, `1 Riegel (50 g): ${p.kcal} kcal, ${p.protein} g Eiweiß`);
  const withImg = fromOff({ product_name: 'Riegel', nutriments: { 'energy-kcal_100g': 400 }, image_front_small_url: 'https://images.openfoodfacts.org/images/products/1/front_de.200.jpg' })!;
  ok(withImg.image === 'https://images.openfoodfacts.org/images/products/1/front_de.200.jpg', 'Produktbild von Open Food Facts übernommen');
  ok(fromOff({ product_name: 'X', nutriments: { 'energy-kcal_100g': 1 }, image_front_small_url: 'http://evil.example/x.jpg' })!.image === undefined, 'nur https-Bilder von Open Food Facts');
  {
    const d: Pick<AppData, 'foods'> = { foods: [] };
    let n = 0;
    const id = upsertFood(d, { name: 'Eigener Riegel', kcal100: 400, protein100: 30, source: 'manual', barcode: '42', image: 'data:image/jpeg;base64,AAA' }, () => `f${++n}`);
    upsertFood(d, { name: 'Eigener Riegel', kcal100: 410, protein100: 30, source: 'off', barcode: '42' }, () => `f${++n}`);
    ok(d.foods![0].id === id && d.foods![0].image === 'data:image/jpeg;base64,AAA' && d.foods![0].kcal100 === 410, 'eigenes Foto bleibt beim erneuten Scannen erhalten');
  }
  const kj = fromOff({ product_name: 'Nur kJ', nutriments: { energy_100g: 1000 } })!;
  ok(kj.kcal100 === 239, `nur kJ angegeben → ${kj.kcal100} kcal`);
  ok(fromOff({ product_name: 'ohne Energie', nutriments: {} }) === null, 'ohne Energieangabe → nicht übernommen');
  ok(fromOff({ product_name: '', product_name_de: 'Skyr', nutriments: { 'energy-kcal_100g': '63', proteins_100g: '11' } })!.protein100 === 11, 'deutscher Name und Zahlen als Text');

  // Barcode und Suche (ohne Netz: Antwort nachgestellt)
  const fake = (body: unknown, okStatus = true) => (async () => ({ ok: okStatus, json: async () => body })) as unknown as typeof fetch;
  const byCode = await offByBarcode('5000159461122', fake({ status: 1, product: { product_name: 'Snickers', nutriments: { 'energy-kcal_100g': 481, proteins_100g: 8.6 } } }));
  ok(byCode?.barcode === '5000159461122' && byCode.kcal100 === 481, 'Barcode-Abfrage liefert Produkt mit Barcode');
  ok((await offByBarcode('123', fake({ status: 0 }))) === null, 'unbekannter Barcode → null');
  _resetSearchState();
  const found = await offSearch('skyr', fake({ products: [{ product_name: 'Skyr', nutriments: { 'energy-kcal_100g': 63, proteins_100g: 11 } }, { product_name: 'leer', nutriments: {} }] }));
  ok(found.status === 'ok' && found.items.length === 1 && found.items[0].name === 'Skyr' && found.withoutKcal === 1, 'Suche filtert Produkte ohne Kalorien (und zählt sie)');

  // eigene Datenbank: gleicher Barcode → kein Duplikat, Nutzung zählt hoch
  const d = { foods: [] as FoodItem[] };
  let n = 0;
  const id1 = upsertFood(d, bar, () => `f${++n}`, 1);
  const id2 = upsertFood(d, { ...bar, name: 'Snickers Riegel' }, () => `f${++n}`, 2);
  ok(id1 === id2 && d.foods.length === 1 && d.foods[0].uses === 2 && d.foods[0].name === 'Snickers Riegel', 'gleicher Barcode wird aktualisiert, nicht doppelt angelegt');
  upsertFood(d, { name: 'Reis, gekocht', kcal100: 130, protein100: 2.7, source: 'photo' }, () => `f${++n}`, 3);
  ok(searchMine(d.foods, 'snick')[0]?.id === id1 && searchMine(d.foods, 'reis').length === 1, 'Suche in „Meine Lebensmittel“');
  const e = entryFrom(d.foods[0], 50, 'barcode');
  ok(e.kcal === 241 && e.grams === 50 && e.foodId === id1 && e.name.includes('50 g'), `Tagebuch-Eintrag: „${e.name}“, ${e.kcal} kcal`);

  // Zusammenführen/Sync: eigene Lebensmittel bleiben erhalten
  const a = defaultData() as unknown as AppData;
  const b = defaultData() as unknown as AppData;
  a.foods = [d.foods[0]];
  b.foods = [d.foods[1], { ...d.foods[0], id: 'other', name: 'Doppelt per Barcode' }];
  const m = mergeData(a, b).data;
  ok(m.foods!.length === 2 && m.foods!.some((f) => f.id === d.foods[1].id), 'Import ergänzt eigene Lebensmittel, gleicher Barcode nicht doppelt');
  const sy = syncMerge(a, b);
  ok(sy.foods!.some((f) => f.id === d.foods[0].id) && sy.foods!.some((f) => f.id === d.foods[1].id), 'Geräte-Sync vereinigt eigene Lebensmittel');
  a.nutrition = { '2026-12-08': { creatine: false, entries: [{ id: 'x', ...e }] } };
  ok(mergeData(b, a).data.nutrition['2026-12-08'].entries[0].grams === 50, 'Tagebuch-Einträge mit Menge/Herkunft bleiben beim Import erhalten');

  // Foto-KI ohne hinterlegten Schlüssel: klare Fehlermeldung statt Anfrage
  try {
    await analyzeFoodPhoto({ data: 'x', mediaType: 'image/jpeg' });
    ok(false, 'ohne Schlüssel müsste ein Fehler kommen');
  } catch (err) {
    ok(err instanceof FoodAiError && err.kind === 'nokey', 'ohne Schlüssel: Fehler „nokey“, keine Anfrage');
  }
  console.log(fails ? `\n${fails} Fehler` : '\nalle Checks ok');
  if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
})();
