import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, Cloud, Copy, Download, Equal, Upload } from 'lucide-react';
import { defaultData, exportData, migrate, useStore } from '../lib/store';
import { backupNow } from '../lib/backup';
import { usePlan, useRouter, useToast } from '../lib/hooks';
import { personalTarget } from '../engine/planner';
import { Button, Card, Chip, Confirm, Field, Input, PageHeader, SectionTitle, Segmented, Select, Sheet, Switch } from '../components/ui';
import { GROUP_LABEL, MUSCLES, allEqualPriority, movePriority, prioPlace } from '../lib/muscles';
import { WEEKDAYS_SHORT, dateKey, downloadFile, fmtNum, fmtMin } from '../lib/utils';
import { clearDemo, hasDemo } from '../lib/demo';
import { REAL_KEY, enterDemo, exitDemo } from '../lib/demoMode';
import { idbStorage } from '../lib/store';
import { mergeData, parseExport } from '../lib/merge';
import type { AppData } from '../lib/types';
import { requestNotify } from '../components/RestTimer';
import { SUPABASE_SQL, currentUser, pullState, pushState, signIn, signOut } from '../lib/sync';
import { AiKeySetup } from '../components/FoodAdd';
import { RecoveryCard } from '../components/Recovery';
import { cacheAllVideos } from '../data/exerciseVideos';

export default function ProfilePage() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const go = useRouter((r) => r.go);
  const [reset, setReset] = useState(false);
  const p = s.profile;
  const st = s.settings;
  const setP = (patch: Partial<typeof p>) => s.mutate((d) => Object.assign(d.profile, patch));
  const setS = (patch: Partial<typeof st>) => s.mutate((d) => Object.assign(d.settings, patch));
  const numIn = (v: string) => Number(v.replace(',', '.')) || 0;
  const plan = usePlan();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Profil" sub="Einstellungen" />

      <Card>
        <SectionTitle>Training</SectionTitle>
        <div className="flex flex-col gap-4">
          <Field label="Standard-Trainingstage (werden als „möglich“ eingeplant)">
            <div className="flex flex-wrap gap-x-1.5 gap-y-2">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <Chip
                  key={d}
                  active={st.preferredDays.includes(d)}
                  onClick={() => setS({ preferredDays: st.preferredDays.includes(d) ? st.preferredDays.filter((x) => x !== d) : [...st.preferredDays, d] })}
                >
                  {WEEKDAYS_SHORT[d]}
                </Chip>
              ))}
            </div>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Erwartete Einheiten pro Woche">
              <Segmented value={String(st.sessionsPerWeek)} onChange={(v) => setS({ sessionsPerWeek: +v })} options={['1', '2', '3'].map((v) => ({ value: v, label: `${v}×` }))} />
            </Field>
            <Field label="Standarddauer">
              <Select
                id="s-min"
                value={st.autoMinutes === true ? 'auto' : String(st.defaultMinutes)}
                onChange={(e) => (e.target.value === 'auto' ? setS({ autoMinutes: true }) : setS({ autoMinutes: false, defaultMinutes: +e.target.value }))}
              >
                <option value="auto">Empfohlen (automatisch)</option>
                {[45, 60, 75, 90, 105, 120].map((m) => (
                  <option key={m} value={m}>
                    {fmtMin(m)}
                  </option>
                ))}
              </Select>
            </Field>
            {st.autoMinutes === true && (
              <Field label="Höchstens (bei „Empfohlen“)" hint="Die automatische Planung wählt Übungen und Sätze innerhalb dieser Zeit. Eine für einen Tag fest gewählte Zeit geht vor.">
                <Select id="s-maxmin" value={String(st.maxMinutes ?? 0)} onChange={(e) => setS({ maxMinutes: +e.target.value || undefined })}>
                  <option value="0">Keine Grenze</option>
                  {[60, 75, 90, 105, 120, 150].map((m) => (
                    <option key={m} value={m}>
                      {fmtMin(m)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Übungsreihenfolge">
              <Select id="s-order" value={st.orderMode} onChange={(e) => setS({ orderMode: e.target.value as typeof st.orderMode })}>
                <option value="priority">Prioritätsmuskeln zuerst</option>
                <option value="compound">Mehrgelenksübungen zuerst</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Max. Trainingstage pro 7 Tage" hint="Weitere Tage mit Zeit werden zu Ruhetagen · zwei Einheiten an einem Tag zählen als ein Tag">
              <Segmented value={String(st.maxSessionsPerWeek ?? 4)} onChange={(v) => setS({ maxSessionsPerWeek: +v })} options={['2', '3', '4', '5', '6'].map((v) => ({ value: v, label: `${v}×` }))} />
            </Field>
            <Field label="Max. Trainingstage am Stück" hint="Danach plant die App einen Ruhetag">
              <Segmented value={String(st.maxConsecutive ?? 3)} onChange={(v) => setS({ maxConsecutive: +v })} options={['1', '2', '3', '4'].map((v) => ({ value: v, label: v === '1' ? '1 Tag' : `${v} Tage` }))} />
            </Field>
          </div>
          <div className="rounded-xl bg-raised p-3">
            <div className="text-[calc(13.5px*var(--dt))] font-medium">Wochenziel bei wenigen Einheiten (Annahme)</div>
            <p className="mt-0.5 text-[calc(11.5px*var(--dt))] text-muted">
              Startannahme der App, kein Studienwert: Bei 1 oder 2 Einheiten pro 7 Tagen wird das Wochenziel verkleinert, weil pro Einheit nur begrenzt sinnvolles Volumen möglich ist. Prüfe im
              Wochenrückblick, ob du das Ziel erreichst und trotzdem Fortschritt machst – und passe den Faktor dann an.
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  ['freqFactor1', '1 Einheit', 0.55],
                  ['freqFactor2', '2 Einheiten', 0.8],
                ] as const
              ).map(([k, l, def]) => {
                const v = (st[k] as number | undefined) ?? def;
                return (
                  <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-bg px-2.5 py-2">
                    <span className="text-[calc(12.5px*var(--dt))]">{l}</span>
                    <span className="flex items-center gap-1.5">
                      <button className="grid h-7 w-7 place-items-center rounded-full bg-raised" aria-label={`${l} Faktor verringern`} onClick={() => setS({ [k]: Math.max(0.3, Math.round((v - 0.05) * 100) / 100) })}>
                        −
                      </button>
                      <span className="tnum w-11 text-center text-[calc(13px*var(--dt))] font-semibold">×{fmtNum(v, 2)}</span>
                      <button className="grid h-7 w-7 place-items-center rounded-full bg-raised" aria-label={`${l} Faktor erhöhen`} onClick={() => setS({ [k]: Math.min(1, Math.round((v + 0.05) * 100) / 100) })}>
                        +
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <Row label="Supersätze bei wenig Zeit (≤ 50 min)" hint="Bizeps/Trizeps und seitliche/hintere Schulter im Wechsel">
            <Switch id="s-ss" checked={st.autoSuperset} onChange={(v) => setS({ autoSuperset: v })} label="Supersätze" />
          </Row>
          <Row label="Reihenfolge stabil halten" hint="Übungen mit gleichem Rang bleiben an ähnlicher Stelle wie beim letzten Mal – „letztes Mal“-Vergleiche werden fairer. Prioritäten und die gewählte Reihenfolge gehen immer vor.">
            <Switch id="s-stable" checked={st.stableOrder !== false} onChange={(v) => setS({ stableOrder: v })} label="Reihenfolge stabil halten" />
          </Row>
          <Row label="Beim Eintragen MV vorauswählen" hint="Sonst ist der Ziel-RIR vorausgewählt. Eine nicht angetippte Vorauswahl gilt nicht als bestätigt (zählt nicht für die Stilerkennung).">
            <Switch id="s-mv" checked={st.defaultMv !== false} onChange={(v) => setS({ defaultMv: v })} label="MV vorauswählen" />
          </Row>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>Muskelprioritäten</SectionTitle>
          <button
            className="mb-3 text-[calc(13px*var(--dt))] font-medium text-accent"
            onClick={() =>
              s.mutate((d) => {
                d.profile.priorityTies = allEqualPriority(d.profile) ? [] : d.profile.priorities.slice(1);
              })
            }
          >
            {allEqualPriority(p) ? 'Reihenfolge festlegen' : 'Alle gleich wichtig'}
          </button>
        </div>
        <ol className="flex flex-col gap-1.5">
          {p.priorities.map((g, i) => {
            const ms = MUSCLES.filter((m) => m.group === g);
            const tied = i > 0 && (p.priorityTies ?? []).includes(g);
            return (
              <li key={g} className="flex items-center gap-2 rounded-xl bg-raised px-3 py-2">
                <span className="tnum w-5 text-[calc(13px*var(--dt))] font-semibold text-muted">{tied ? '' : prioPlace(g, p)}</span>
                <span className="flex-1 text-[calc(14px*var(--dt))] font-medium">{GROUP_LABEL[g]}</span>
                <span className="tnum text-[calc(12px*var(--dt))] text-muted" data-testid={`prio-target-${g}`}>
                  {ms.map((m) => fmtNum(personalTarget(s as unknown as AppData, m.id, plan.spw))).join(' / ')} Sätze
                </span>
                {i > 0 && (
                  <button
                    className={`grid h-8 min-w-8 place-items-center rounded-full px-2 text-[calc(12px*var(--dt))] font-semibold ${tied ? 'bg-accent/15 text-accent' : 'text-muted'}`}
                    aria-pressed={tied}
                    aria-label={`${GROUP_LABEL[g]} gleich wichtig wie ${GROUP_LABEL[p.priorities[i - 1]]}`}
                    onClick={() =>
                      s.mutate((d) => {
                        const t = new Set(d.profile.priorityTies ?? []);
                        if (t.has(g)) t.delete(g);
                        else t.add(g);
                        d.profile.priorityTies = d.profile.priorities.filter((x) => t.has(x));
                      })
                    }
                  >
                    <Equal size={15} />
                  </button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={i === 0 && !(p.priorityTies ?? []).includes(p.priorities[1])}
                  onClick={() => s.mutate((d) => Object.assign(d.profile, movePriority(d.profile, g, -1)))}
                  aria-label={`${GROUP_LABEL[g]} höher priorisieren`}
                >
                  <ArrowUp size={15} />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={i === p.priorities.length - 1 && !tied}
                  onClick={() => s.mutate((d) => Object.assign(d.profile, movePriority(d.profile, g, 1)))}
                  aria-label={`${GROUP_LABEL[g]} niedriger priorisieren`}
                >
                  <ArrowDown size={15} />
                </Button>
              </li>
            );
          })}
        </ol>
        <p className="mt-2 text-[calc(11.5px*var(--dt))] leading-relaxed text-muted" data-testid="prio-target-note">
          Sätze = aktuell wirksames Wochenziel je Muskel (letzte 7 Tage): ausgelegt auf {fmtNum(plan.spw)} Einheit{plan.spw === 1 ? '' : 'en'} pro 7 Tage laut Plan, inklusive gelernter Volumen-Anpassung – dieselbe Zahl wie in Heute, Muskelanalyse und Plan. Ändert sich deine Verfügbarkeit, ändert sich das Ziel mit.
        </p>
        <p className="mt-3 text-[calc(12px*var(--dt))] text-muted">
          Höhere Priorität = höheres Wochenziel, früher in der Einheit und mehr Gewicht bei der Auswahl. <Equal size={11} className="inline" /> = gleich wichtig wie darüber. Kein Muskel fällt dabei komplett heraus; Änderungen gelten für künftige Pläne, absolvierte Trainings bleiben unverändert.
        </p>
      </Card>

      <Card>
        <SectionTitle>Persönliche Daten</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Name (optional)" className="col-span-2 sm:col-span-1">
            <Input id="p-name" value={p.name} onChange={(e) => setP({ name: e.target.value })} />
          </Field>
          <Field label="Alter">
            <Input id="p-age" inputMode="numeric" value={p.age} onChange={(e) => setP({ age: numIn(e.target.value) })} />
          </Field>
          <Field label="Gewicht (kg)" hint="wird durch Messungen aktualisiert">
            <Input id="p-w" inputMode="decimal" value={p.weight} onChange={(e) => setP({ weight: numIn(e.target.value) })} />
          </Field>
          <Field label="Größe (cm)">
            <Input id="p-h" inputMode="numeric" value={p.height} onChange={(e) => setP({ height: numIn(e.target.value) })} />
          </Field>
          <Field label="Erfahrung">
            <Select id="p-exp" value={p.experience} onChange={(e) => setP({ experience: e.target.value as typeof p.experience })}>
              <option value="beginner">Einsteiger</option>
              <option value="intermediate">Fortgeschritten (1–3 J.)</option>
              <option value="advanced">Fortgeschritten (3+ J.)</option>
            </Select>
          </Field>
          <Field label="Fitnessstudio">
            <Input id="p-gym" value={p.gym} onChange={(e) => setP({ gym: e.target.value })} />
          </Field>
          <Field label="Ziel" className="col-span-2">
            <Input id="p-goal" value={p.goal} onChange={(e) => setP({ goal: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card>
        <SectionTitle>Darstellung</SectionTitle>
        <Segmented
          value={st.theme ?? 'dark'}
          onChange={(v) => setS({ theme: v as 'dark' | 'light' | 'system' })}
          options={[
            { value: 'dark', label: '🌙 Dunkel' },
            { value: 'light', label: '☀️ Hell' },
            { value: 'system', label: 'Wie System' },
          ]}
        />
        <p className="mt-2 text-[calc(11.5px*var(--dt))] text-muted">Gilt für die ganze App inkl. Übungsbilder und Videos. Nur die Rückblick-Story bleibt farbig.</p>
      </Card>

      <Card>
        <SectionTitle>Ernährungsziele</SectionTitle>
        <Row label="Ernährungstagebuch anzeigen">
          <Switch id="n-en" checked={st.nutritionEnabled} onChange={(v) => setS({ nutritionEnabled: v })} label="Ernährung" />
        </Row>
        <div className="mt-3 rounded-xl bg-raised/50 p-3">
          <div className="mb-1 text-[calc(13.5px*var(--dt))] font-medium">Foto-Erkennung (KI)</div>
          <p className="mb-2 text-[calc(11.5px*var(--dt))] text-muted">Mahlzeit fotografieren → Claude schätzt Bestandteile, Mengen, kcal und Eiweiß. Barcode-Scan und Suche funktionieren ohne Schlüssel.</p>
          <AiKeySetup />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
          {(
            [
              ['kcalMin', 'kcal min'],
              ['kcalMax', 'kcal max'],
              ['protein', 'Protein g'],
              ['creatine', 'Kreatin g'],
              ['sleepMin', 'Schlaf min h'],
              ['sleepMax', 'Schlaf max h'],
            ] as const
          ).map(([k, l]) => (
            <Field key={k} label={l}>
              <Input id={`t-${k}`} inputMode="decimal" value={st.targets[k]} onChange={(e) => s.mutate((d) => void (d.settings.targets[k] = numIn(e.target.value)))} />
            </Field>
          ))}
        </div>
      </Card>

      {/* Hick: Seltenes eingeklappt – oben nur, was man regelmäßig ändert */}
      <details className="group" data-testid="settings-advanced">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-2xl border border-line/[0.08] bg-surface px-4 py-3.5 text-[calc(14.5px*var(--dt))] font-semibold [&::-webkit-details-marker]:hidden">
          <span>
            Erweitert
            <span className="block text-[calc(12px*var(--dt))] font-normal text-muted">Gewichtsstufen, Pausen-Timer, Lernen, Daten & Backup, Cloud-Sync</span>
          </span>
          <ChevronDown size={18} className="text-muted transition group-open:rotate-180" />
        </summary>
        <div className="mt-4 flex flex-col gap-4">
      <OfflineVideosCard />
      <Card>
        <SectionTitle>Gewichtsstufen der Geräte</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Kabelzug-Schritt (kg)">
            <Input id="g-cable" inputMode="decimal" value={st.cableStep} onChange={(e) => setS({ cableStep: numIn(e.target.value) || 2.5 })} />
          </Field>
          <Field label="Maschinen-Schritt (kg)">
            <Input id="g-mach" inputMode="decimal" value={st.machineStep} onChange={(e) => setS({ machineStep: numIn(e.target.value) || 5 })} />
          </Field>
          <Field label="Scheiben (Beinpresse)">
            <Input id="g-plate" inputMode="decimal" value={st.plateStep} onChange={(e) => setS({ plateStep: numIn(e.target.value) || 5 })} />
          </Field>
          <Field label="Langhantel/EZ (kg)">
            <Input id="g-bar" inputMode="decimal" value={st.barbellStep} onChange={(e) => setS({ barbellStep: numIn(e.target.value) || 2.5 })} />
          </Field>
        </div>
        <DumbbellList />
        <p className="mt-2 text-[calc(12px*var(--dt))] text-muted">Pro Übung lassen sich unter „Übungen“ eigene Stufen festlegen (z. B. Zusatzgewichte am Kabel).</p>
      </Card>

      <Card>
        <SectionTitle>Satzpausen-Timer</SectionTitle>
        <div className="flex flex-col gap-3">
          <Row label="Ton am Ende der Pause">
            <Switch id="t-sound" checked={st.sound} onChange={(v) => setS({ sound: v })} label="Ton" />
          </Row>
          <Row label="Vibration (Android)">
            <Switch id="t-vib" checked={st.vibrate} onChange={(v) => setS({ vibrate: v })} label="Vibration" />
          </Row>
          <Row label="Mitteilung" hint="Auf dem iPhone nur, wenn die App zum Home-Bildschirm hinzugefügt ist (iOS 16.4+).">
            <Switch
              id="t-notif"
              checked={st.notifications}
              onChange={async (v) => {
                if (v) {
                  const ok = await requestNotify();
                  if (!ok) return toast('Mitteilungen wurden nicht erlaubt');
                }
                setS({ notifications: v });
              }}
              label="Mitteilungen"
            />
          </Row>
        </div>
      </Card>
      <LearningCard />
      <DataCard onReset={() => setReset(true)} />
      <RecoveryCard />
      <SyncCard />
        </div>
      </details>

      <Confirm
        open={reset}
        onClose={() => setReset(false)}
        onConfirm={() => {
          void idbStorage.removeItem(REAL_KEY);
          s.replaceAll(defaultData());
          toast('Alle Daten zurückgesetzt');
        }}
        title="Alle Daten löschen?"
        text="Trainings, Körperdaten, Ernährung und Einstellungen werden gelöscht. Exportiere vorher ein Backup."
        confirmLabel="Alles löschen"
        danger
      />
    </div>
  );
}

function OfflineVideosCard() {
  const [st, setSt] = useState<{ done: number; total: number; ok?: number } | null>(null);
  if (import.meta.env.MODE === 'single' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return (
    <Card>
      <SectionTitle>Offline im Studio</SectionTitle>
      <p className="mb-3 text-[calc(12.5px*var(--dt))] text-muted">
        Übungsbilder sind automatisch offline verfügbar. Bewegungsvideos werden nach dem ersten Ansehen gespeichert – oder hier alle auf einmal (~18 MB, am besten im WLAN).
      </p>
      <Button
        variant="outline"
        disabled={!!st && st.ok == null}
        onClick={async () => {
          setSt({ done: 0, total: 1 });
          const ok = await cacheAllVideos((done, total) => setSt({ done, total }));
          setSt((x) => ({ ...(x ?? { done: 0, total: 0 }), ok }));
        }}
      >
        {!st ? 'Alle Videos offline speichern' : st.ok == null ? `Lade … ${st.done}/${st.total}` : `${st.ok} Videos gespeichert`}
      </Button>
    </Card>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-[calc(14px*var(--dt))]">{label}</div>
        {hint && <div className="text-[calc(12px*var(--dt))] text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function DumbbellList() {
  const s = useStore();
  const [txt, setTxt] = useState(s.settings.dumbbellWeights.join(', '));
  return (
    <Field label="Verfügbare Kurzhanteln (kg, kommagetrennt)" className="mt-3">
      <Input
        id="g-db"
        value={txt}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={() => {
          const list = txt
            .split(/[;,\s]+/)
            .map((x) => Number(x.replace(',', '.')))
            .filter((x) => x > 0)
            .sort((a, b) => a - b);
          if (list.length) s.mutate((d) => void (d.settings.dumbbellWeights = [...new Set(list)]));
        }}
      />
    </Field>
  );
}

function DataCard({ onReset }: { onReset: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const fileRef = useRef<HTMLInputElement>(null);
  const [showJson, setShowJson] = useState(false);
  const [paste, setPaste] = useState('');
  const [pending, setPending] = useState<AppData | null>(null);
  const [replaceConfirm, setReplaceConfirm] = useState(false);
  // Abweichungen ohne Änderungszeitpunkt (ältere Backups): ausdrücklich entscheiden
  const [policy, setPolicy] = useState<'incoming' | 'local' | null>(null);
  const json = () => JSON.stringify({ app: 'stimulus', exportedAt: new Date().toISOString(), data: exportData() });
  const filename = () => `stimulus-backup-${dateKey()}.json`;

  const prepare = (t: string) => {
    try {
      setPending(parseExport(t));
    } catch (e) {
      toast(`Import fehlgeschlagen: ${(e as Error).message}`);
    }
  };
  const doMerge = () => {
    if (!pending) return;
    if (s.demoMode) return toast('Bitte zuerst den Beispielmodus beenden – Importe gehören zu deinen echten Daten.');
    // Beispieldaten aktiv → vorher vollständig entfernen, damit sich echte und Beispiel-Trainings nicht mischen
    const local = hasDemo(exportData() as AppData) ? clearDemo(exportData()) : exportData();
    const { data, report } = mergeData(local, migrate(pending), policy ?? 'local');
    s.replaceAll(data);
    setPolicy(null);
    s.runAdaptation();
    setPending(null);
    setPaste('');
    setShowJson(false);
    toast(
      `Zusammengeführt: ${report.added} neue Trainings${report.updated ? `, ${report.updated} aktualisiert` : ''}${report.conflicts.filter((c) => c.pick === 'incoming').length ? `, ${report.conflicts.filter((c) => c.pick === 'incoming').length} Korrekturen übernommen` : ''}${report.activeImported === 'active' ? ', laufendes Training übernommen' : report.activeImported === 'closed' ? ', importiertes Training abgeschlossen' : ''}`,
    );
  };
  const doReplace = () => {
    if (!pending) return;
    if (s.demoMode) return toast('Bitte zuerst den Beispielmodus beenden – Importe gehören zu deinen echten Daten.');
    s.replaceAll(migrate(pending));
    s.runAdaptation();
    toast(`Ersetzt: ${pending.sessions.length} Trainings`);
    setPending(null);
    setPaste('');
  };
  const share = async () => {
    const r = await backupNow();
    if (r === 'shared' || r === 'downloaded') toast(r === 'shared' ? 'Gesichert' : 'Backup gespeichert');
    else if (r === 'failed') setShowJson(true);
  };
  const preview = pending
    ? (() => {
        const ids = new Set(s.sessions.map((x) => x.id));
        const newOnes = pending.sessions.filter((x) => !ids.has(x.id)).length;
        const act = pending.sessions.find((x) => x.status === 'active');
        const base = hasDemo(exportData() as AppData) ? clearDemo(exportData()) : exportData();
        const { report } = mergeData(base, migrate(structuredClone(pending)), 'ask');
        return { total: pending.sessions.length, newOnes, act, conflicts: report.conflicts };
      })()
    : null;
  const demo = !!s.demoMode || hasDemo(s as unknown as AppData);
  return (
    <Card>
      <SectionTitle>Daten & Backup</SectionTitle>
      <p className="mb-3 text-[calc(13px*var(--dt))] text-muted">
        Alle Daten liegen lokal auf diesem Gerät (IndexedDB) und überstehen Neuladen, Schließen und App-Updates unter derselben Adresse. Zum Umziehen (z. B. Safari → Home-Bildschirm,
        neues Gerät): hier sichern und in der anderen App „Importieren“ → „Zusammenführen“.
      </p>
      <p className="text-[calc(12.5px*var(--dt))] text-muted">
        Letzte Sicherung:{' '}
        <span className="font-medium text-fg">
          {s.settings.lastBackupAt ? new Date(s.settings.lastBackupAt).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'noch nie'}
        </span>{' '}
        · Nach jedem Training kannst du direkt sichern; ist die letzte Sicherung ≥ 7 Tage alt, erinnert dich die Übersicht.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={share}>
          <Download size={15} /> Backup teilen / speichern
        </Button>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(json());
              toast('Backup in Zwischenablage kopiert');
            } catch {
              setShowJson(true);
            }
          }}
        >
          <Copy size={15} /> Kopieren
        </Button>
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          <Upload size={15} /> Aus Datei importieren
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) prepare(await f.text());
            e.target.value = '';
          }}
        />
        <Button variant="secondary" onClick={() => setShowJson(!showJson)}>
          Text einfügen
        </Button>
      </div>
      {showJson && (
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            id="paste-json"
            placeholder="Kopiertes Backup hier einfügen (lange tippen → Einsetzen)"
            className="h-28 w-full rounded-xl border border-line/10 bg-bg p-3 font-mono text-[calc(11px*var(--dt))]"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={!paste.trim()} onClick={() => prepare(paste)}>
              Prüfen & importieren
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                try {
                  setPaste(await navigator.clipboard.readText());
                } catch {
                  toast('Bitte manuell einfügen (lange tippen → Einsetzen)');
                }
              }}
            >
              Aus Zwischenablage
            </Button>
          </div>
          <details className="text-[calc(12px*var(--dt))] text-muted">
            <summary className="cursor-pointer">Eigenes Backup als Text anzeigen</summary>
            <textarea readOnly className="mt-2 h-28 w-full rounded-xl border border-line/10 bg-bg p-3 font-mono text-[calc(11px*var(--dt))]" value={json()} onFocus={(e) => e.target.select()} />
          </details>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line/[0.06] pt-4">
        {demo ? (
          <Button
            variant="outline"
            onClick={async () => {
              const r = await exitDemo();
              toast(r === 'restored' ? 'Beispielmodus beendet – deine Daten sind wieder da' : 'Beispieldaten entfernt');
            }}
          >
            Beispielmodus beenden
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await enterDemo();
                toast('Beispielmodus: 6 Wochen Beispieldaten – deine Daten sind gesichert');
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          >
            Beispieldaten ansehen
          </Button>
        )}
        <Button variant="danger" onClick={onReset}>
          Alle Daten löschen
        </Button>
      </div>

      <Sheet
        open={!!pending}
        onClose={() => {
          setPending(null);
          setPolicy(null);
        }}
        title="Backup importieren"
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="primary" size="lg" onClick={doMerge} disabled={!!preview?.conflicts.some((c) => !c.auto) && !policy}>
              Zusammenführen (empfohlen)
            </Button>
            <Button variant="ghost" onClick={() => setReplaceConfirm(true)}>
              Alles ersetzen
            </Button>
          </div>
        }
      >
        {preview && (
          <div className="flex flex-col gap-3 text-[calc(14px*var(--dt))]">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-raised p-3">
                <div className="label">Trainings im Backup</div>
                <div className="tnum mt-1 text-[calc(22px*var(--dt))] font-semibold">{preview.total}</div>
              </div>
              <div className="rounded-2xl bg-raised p-3">
                <div className="label">Davon neu</div>
                <div className="tnum mt-1 text-[calc(22px*var(--dt))] font-semibold text-rec-green">{preview.newOnes}</div>
              </div>
            </div>
            {preview.act && (
              <p className="rounded-xl bg-accent/10 px-3 py-2 text-[calc(13px*var(--dt))]">
                Enthält ein laufendes Training „{preview.act.title}“ ({preview.act.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0)} Sätze erledigt). Es wird übernommen
                und du kannst direkt weitermachen{s.sessions.some((x) => x.status === 'active') ? ' – da hier schon eines läuft, wird es als abgeschlossen gespeichert' : ''}.
              </p>
            )}
            {demo && (
              <p className="rounded-xl bg-accent/10 px-3 py-2 text-[calc(13px*var(--dt))]" data-testid="merge-demo">
                Beispieldaten sind aktiv – sie werden beim Zusammenführen entfernt, damit Statistik, Rekorde und Planung nur deine echten Trainings nutzen.
              </p>
            )}
            {preview.conflicts.length > 0 && (
              <div className="flex flex-col gap-2 rounded-2xl bg-rec-yellow/10 p-3 ring-1 ring-rec-yellow/30" data-testid="merge-conflicts">
                <div className="text-[calc(13.5px*var(--dt))] font-semibold">
                  {preview.conflicts.length} {preview.conflicts.length === 1 ? 'Abweichung' : 'Abweichungen'} zu deinen Daten
                </div>
                <ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto text-[calc(12.5px*var(--dt))]">
                  {preview.conflicts.map((c, i) => (
                    <li key={i} className="rounded-xl bg-surface px-2.5 py-1.5">
                      <div className="font-medium">{c.label}</div>
                      <div className="tnum text-muted">
                        hier: <span className="text-fg">{c.local}</span> · Backup: <span className="text-fg">{c.incoming}</span>
                        {c.auto && <span> · {c.pick === 'incoming' ? 'Backup ist neuer' : 'hier ist neuer'}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
                {preview.conflicts.some((c) => !c.auto) && (
                  <>
                    <p className="text-[calc(12px*var(--dt))] text-muted">Bei {preview.conflicts.filter((c) => !c.auto).length} Abweichungen ist nicht erkennbar, welcher Stand neuer ist (älteres Backup). Was soll gelten?</p>
                    <Segmented
                      value={policy ?? ''}
                      onChange={(v) => setPolicy(v as 'incoming' | 'local')}
                      options={[
                        { value: 'incoming', label: 'Werte aus Backup' },
                        { value: 'local', label: 'Meine Werte behalten' },
                      ]}
                    />
                  </>
                )}
              </div>
            )}
            <p className="text-[calc(13px*var(--dt))] text-muted">
              <b className="text-fg">Zusammenführen</b> ergänzt Trainings, Körperdaten, Check-ins und Ernährung aus dem Backup und erkennt korrigierte Sätze und Messungen. Nichts Vorhandenes wird gelöscht, Doppelte werden erkannt; Profil und
              Einstellungen dieser App bleiben. <b className="text-fg">Alles ersetzen</b> überschreibt alle Daten hier mit dem Backup.
            </p>
          </div>
        )}
      </Sheet>
      <Confirm
        open={replaceConfirm}
        onClose={() => setReplaceConfirm(false)}
        onConfirm={doReplace}
        title="Alle Daten ersetzen?"
        text="Alle Daten in dieser App werden durch das Backup überschrieben. Zusammenführen ist meist die bessere Wahl."
        confirmLabel="Ersetzen"
        danger
      />
    </Card>
  );
}

function SyncCard() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const sb = s.settings.supabase;
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [user, setUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSql, setShowSql] = useState(false);
  useEffect(() => {
    if (!sb.url || !sb.anonKey) return setUser(null);
    currentUser()
      .then((u) => setUser(u?.email ?? null))
      .catch(() => setUser(null));
  }, [sb.url, sb.anonKey]);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await fn());
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setSb = (p: Partial<typeof sb>) => s.mutate((d) => Object.assign(d.settings.supabase, p));
  return (
    <Card>
      <SectionTitle>
        <span className="flex items-center gap-2">
          <Cloud size={16} /> Cloud-Synchronisation (optional)
        </span>
      </SectionTitle>
      <p className="mb-3 text-[calc(13px*var(--dt))] text-muted">
        Für geräteübergreifende Daten: eigenes kostenloses Supabase-Projekt anlegen, die Tabelle per SQL erstellen und hier URL und „anon public“-Key eintragen.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Supabase-URL">
          <Input id="sb-url" placeholder="https://xyz.supabase.co" value={sb.url} onChange={(e) => setSb({ url: e.target.value.trim() })} />
        </Field>
        <Field label="Anon-Key">
          <Input id="sb-key" placeholder="eyJ…" value={sb.anonKey} onChange={(e) => setSb({ anonKey: e.target.value.trim() })} />
        </Field>
      </div>
      <button className="mt-2 text-[calc(12px*var(--dt))] text-accent" onClick={() => setShowSql(!showSql)}>
        {showSql ? 'SQL ausblenden' : 'Benötigtes SQL anzeigen'}
      </button>
      {showSql && <pre className="mt-2 overflow-x-auto rounded-xl bg-bg p-3 font-mono text-[calc(11px*var(--dt))] text-muted">{SUPABASE_SQL}</pre>}
      {sb.url && sb.anonKey && (
        <div className="mt-4 flex flex-col gap-3 border-t border-line/[0.06] pt-4">
          {user ? (
            <>
              <div className="text-[calc(13px*var(--dt))]">
                Angemeldet als <span className="font-medium">{user}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => run(async () => (await pushState(), 'Hochgeladen'))}>
                  Hochladen
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const r = await pullState();
                      return r === 'updated' ? 'Neuere Serverdaten übernommen' : r === 'empty' ? 'Noch keine Daten auf dem Server' : 'Lokale Daten sind aktuell';
                    })
                  }
                >
                  Herunterladen
                </Button>
                <Button size="sm" variant="ghost" onClick={() => run(async () => (await signOut(), setUser(null), 'Abgemeldet'))}>
                  Abmelden
                </Button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[calc(13px*var(--dt))]">Automatisch synchronisieren</span>
                <Switch id="sb-auto" checked={sb.autoSync} onChange={(v) => setSb({ autoSync: v })} label="Auto-Sync" />
              </div>
            </>
          ) : (
            <form
              className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const u = await signIn(email, pw);
                  setUser(u?.email ?? email);
                  return 'Angemeldet';
                });
              }}
            >
              <Input id="sb-email" type="email" autoComplete="email" placeholder="E-Mail" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Input id="sb-pw" type="password" autoComplete="current-password" placeholder="Passwort" value={pw} onChange={(e) => setPw(e.target.value)} />
              <Button type="submit" variant="primary" disabled={busy}>
                Anmelden
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await signIn(email, pw, true);
                    return 'Registriert – ggf. E-Mail bestätigen';
                  })
                }
              >
                Registrieren
              </Button>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}

function LearningCard() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const tf = s.settings.timeFactor || 1;
  const adj = MUSCLES.filter((m) => !m.indirectOnly).map((m) => ({ m, a: s.volumeAdjust?.[m.id] }));
  return (
    <Card>
      <SectionTitle>Lernt mit dir</SectionTitle>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl bg-raised p-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[calc(14px*var(--dt))] font-medium">Dein Trainingstempo</span>
            <span className="tnum text-[calc(17px*var(--dt))] font-semibold">
              {s.settings.timeSamples ? `${tf >= 1 ? '+' : '−'}${Math.round(Math.abs(tf - 1) * 100)} %` : '–'}
            </span>
          </div>
          <p className="mt-1 text-[calc(12.5px*var(--dt))] text-muted">
            {s.settings.timeSamples
              ? `Aus ${s.settings.timeSamples} Einheit${s.settings.timeSamples === 1 ? '' : 'en'} gelernt: Deine Sätze inkl. Pausen dauern ${tf >= 1 ? 'länger' : 'kürzer'} als geschätzt. Pläne für „60 Minuten“ passen sich daran an.`
              : 'Nach deinem ersten vollständigen Training vergleicht die App geplante und tatsächliche Dauer und passt die Zeitplanung an.'}
          </p>
          {s.settings.timeSamples > 0 && (
            <button
              className="mt-2 text-[calc(12px*var(--dt))] text-accent"
              onClick={() => {
                s.mutate((d) => {
                  d.settings.timeFactor = 1;
                  d.settings.timeSamples = 0;
                });
                toast('Tempo zurückgesetzt');
              }}
            >
              Zurücksetzen
            </button>
          )}
        </div>
        <div>
          <div className="mb-2 text-[calc(14px*var(--dt))] font-medium">Volumen je Muskel</div>
          <ul className="flex flex-col divide-y divide-line/[0.06]">
            {adj.map(({ m, a }) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2 text-[calc(13px*var(--dt))]">
                <span className="min-w-0">
                  <span className="font-medium">{m.label}</span>
                  <span className="block text-[calc(12px*var(--dt))] text-muted">{a?.reason ?? 'Noch zu wenig Daten'}</span>
                </span>
                <span className={'tnum shrink-0 font-semibold ' + ((a?.factor ?? 1) > 1 ? 'text-rec-green' : (a?.factor ?? 1) < 1 ? 'text-rec-yellow' : 'text-muted')}>
                  {(a?.factor ?? 1) === 1 ? '±0 %' : `${a!.factor > 1 ? '+' : '−'}${Math.round(Math.abs(a!.factor - 1) * 100)} %`}
                </span>
              </li>
            ))}
          </ul>
          <button
            className="mt-2 text-[calc(12px*var(--dt))] text-accent"
            onClick={() => {
              s.mutate((d) => {
                d.volumeAdjust = {};
              });
              toast('Volumen-Anpassungen zurückgesetzt');
            }}
          >
            Alle Anpassungen zurücksetzen
          </button>
          <p className="mt-2 text-[calc(11.5px*var(--dt))] text-muted">
            Wöchentliche Prüfung je Muskel anhand der Kraftentwicklung (e1RM) der letzten 4 Wochen, Muskelkater und Bereitschaft: Fortschritt → gleich lassen, Stagnation bei guter
            Erholung → +10 %, Leistungsabfall oder viel Muskelkater → −15 % (Grenzen −30 % bis +30 %). Diese Prozentwerte sind Modellregeln der App, keine Studienwerte – sie werden anhand deiner Ergebnisse überprüft und können angepasst werden.
          </p>
        </div>
      </div>
    </Card>
  );
}
