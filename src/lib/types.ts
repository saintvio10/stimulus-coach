export type MuscleId =
  | 'chest'
  | 'lats'
  | 'upperBack'
  | 'frontDelts'
  | 'sideDelts'
  | 'rearDelts'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'abs'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves';

export type PriorityGroup = 'biceps' | 'triceps' | 'sideDelts' | 'chest' | 'back' | 'rearDelts' | 'legs' | 'absCalves';

export type Equipment = 'dumbbell' | 'cable' | 'machine' | 'barbell' | 'plate' | 'bodyweight';

export type AnimPattern =
  | 'curl'
  | 'preacher'
  | 'bayesian'
  | 'overheadExt'
  | 'pushdown'
  | 'dip'
  | 'chestPress'
  | 'inclinePress'
  | 'fly'
  | 'pulldown'
  | 'row'
  | 'cableRow'
  | 'lateralRaise'
  | 'reverseFly'
  | 'shoulderPress'
  | 'legPress'
  | 'legCurl'
  | 'legExtension'
  | 'rdl'
  | 'calfRaise'
  | 'cableCrunch'
  | 'abMachine';

export interface Exercise {
  id: string;
  name: string;
  /** Muskelbeitrag pro Satz: 1 = direkt, 0.5 = indirekt (fraktionale Zählung) */
  muscles: Partial<Record<MuscleId, number>>;
  primary: MuscleId;
  /** Arme einzeln erfassen (z. B. Seitheben): Wdh. für links und rechts */
  unilateral?: boolean;
  /** einseitig: links/rechts verknüpft (eine Änderung gilt für beide Seiten) – Standard: verknüpft */
  linkSides?: boolean;
  /**
   * Last zu Hause: 'bottles' = je eine Flasche pro Hand (nur Flaschengewicht), 'oneDumbbell' = beide Hände an deiner einen Hantel
   * (nur Hantelgewicht), 'none' = Körpergewichtsübung ohne sinnvolle Zusatzlast (z. B. Pike-Liegestütze).
   * Sonst: Flasche(n) oder Hantel in einer Hand; Körpergewichtsübungen: ohne oder mit deiner Hantel als Zusatzgewicht.
   */
  homeLoad?: 'bottles' | 'oneDumbbell' | 'none';
  /** schwerere Variante, wenn diese Übung ausgereizt ist (z. B. Flaschen → einarmig mit Hantel) */
  upgradeTo?: string;
  /** 'home' = Übung für Training ohne Gym (wird im Studio-Plan nie eingeplant) */
  location?: 'home';
  /** vorübergehend nicht einplanen (z. B. Beschwerden, Gerät fehlt) – bis einschließlich Datum */
  pausedUntil?: string;
  pausedReason?: 'pain' | 'device';
  /** Bereich des Zielmuskels (z. B. Bizeps: 'brachialis'), für Rotation über die Woche */
  region?: string;
  equipment: Equipment;
  pattern: AnimPattern;
  compound: boolean;
  repMin: number;
  repMax: number;
  restSec: number;
  /** Ziel-RIR (Wiederholungen im Tank) */
  targetRir: number;
  /** 0 = kaum Dehnungsbelastung, 2 = hohe Belastung in gedehnter Position */
  stretch: 0 | 1 | 2;
  /** Systemische Ermüdung 1–3 */
  fatigue: 1 | 2 | 3;
  cues: string[];
  /** Kurz: was diese Übung besonders macht */
  benefit?: string;
  /** Eigene Gewichtsstufen (überschreibt Geräte-Standard) */
  weights?: number[];
  /** Eigene Steigerung in kg (überschreibt Geräte-Standard) */
  increment?: number;
  locked: boolean;
  favorite: boolean;
  custom?: boolean;
  note?: string;
}

export interface SetLog {
  id: string;
  weight: number | null;
  reps: number | null;
  rir: number | null;
  /** RIR vom Nutzer aktiv gewählt/bestätigt (true) oder nur vorausgefüllt übernommen (false); fehlt bei älteren Einträgen */
  rirSet?: boolean;
  failure: boolean;
  done: boolean;
  note: string;
  /** nur bei einseitigen Übungen: Wdh. links / rechts (reps = schwächere Seite) */
  repsL?: number | null;
  repsR?: number | null;
  /** Zeitpunkt des Abhakens (für Pausen-Statistik) */
  doneAt?: number;
  /** letzte Änderung (Abhaken oder nachträgliche Korrektur) – entscheidet beim Import, welcher Stand neuer ist */
  editedAt?: number;
  /** einseitige Übung: Seiten getrennt gemessen ('split') oder gemeinsam eingetragen ('linked'); fehlt bei älteren Sätzen */
  sides?: 'linked' | 'split';
  /** beim Abhaken angezeigtes Satzziel (Wdh.) – bleibt fest, auch wenn später andere Sätze korrigiert werden */
  goal?: number;
  /** letzte Änderung der Satznotiz (feldgenauer Abgleich: Notiz unabhängig von den Leistungswerten) */
  noteAt?: number;
  /** letzte Änderung der geplanten Werte eines noch offenen Satzes (zählt nie gegen „erledigt“) */
  planAt?: number;
}

export type AdviceType = 'new' | 'increase' | 'extend' | 'hold' | 'decrease' | 'deload';

export interface ProgressionAdvice {
  type: AdviceType;
  weight: number | null;
  repTarget: number;
  text: string;
  causes: string[];
  setDelta: number;
  rirDelta: number;
  lastWeight: number | null;
  lastReps: number[];
  lastDate: string | null;
  stalled: boolean;
  /** Obergrenze des Wiederholungsziels, die für die nächste Steigerung gilt (kann bei großen Gewichtssprüngen über ex.repMax liegen) */
  repMax?: number;
  /** Erklärung, warum der Zielbereich vom Standard abweicht */
  rangeNote?: string;
  /** vorsichtige Empfehlung (einzelne schwache Einheit) – Nutzer kann ablehnen */
  cautious?: boolean;
  /** letzte Einheit bei gemischten Gewichten, z. B. „10 × 9 · 12,5 × 5“ */
  lastDetail?: string;
  /** Herkunft der Empfehlung (letzte gewertete Einheit) */
  from?: { sessionId: string; uid: string };
  /** „Wann erhöhen?“ – aus derselben Regel wie Zielbereich und Text */
  increaseRule?: string;
  /** geschätzte aktuelle Leistungsfähigkeit (e1RM inkl. Reserve, robust über die letzten Einheiten) – für Satzziele */
  capacity?: number;
}

export interface SessionExercise {
  uid: string;
  exerciseId: string;
  sets: SetLog[];
  repMin: number;
  repMax: number;
  targetRir: number;
  restSec: number;
  recWeight: number | null;
  skipped: boolean;
  note: string;
  superset?: string;
  reason?: string;
  adviceText?: string;
  setsReason?: string;
  why?: string;
  /** Empfehlungstyp beim Start (z. B. 'increase') */
  adviceType?: AdviceType;
  /** Gewicht der letzten Einheit (beim Start) */
  lastWeight?: number | null;
  /** Entscheidung zur vorgeschlagenen Steigerung */
  decision?: 'accepted' | 'declined';
  /** Im Training per Wischen entfernt (nicht geschafft) – Anzahl nicht gemachter Sätze; wird in den nächsten Tagen nachgeholt */
  missed?: number;
  /** für die Gewichtsempfehlung ignorieren (z. B. anderes Gerät, Eingabefehler) */
  excluded?: boolean;
  /** Grund, warum eine Gewichtsempfehlung abgelehnt wurde */
  declineReason?: 'device' | 'typo' | 'dayform' | 'other';
  /** Rückmeldung vom Aufwärmen */
  warmup?: 'easy' | 'ok' | 'hard';
  /** Live-Gewichtsvorschlag nach diesem Satz ausgeblendet */
  liveDismissed?: string;
  /** Bewertung nach der Übung */
  feedback?: 'easy' | 'ok' | 'hard';
  /** letzte Änderung an dieser Übung (Sätze, Werte, Notiz …) – entscheidet beim Abgleich zwischen Geräten, welche Fassung neuer ist */
  modifiedAt?: number;
  /** Änderungszeitpunkte je Feldgruppe (feldgenauer Abgleich, siehe merge.ts: EX_GROUPS; „s“ = Aufbau) */
  fa?: Record<string, number>;
  /** laufendes Training: entfernte offene Sätze (unsichtbar mitgeführt, siehe Session.rm) */
  gone?: SetLog[];
}

export interface Session {
  id: string;
  date: string; // YYYY-MM-DD
  /** nachträglich für einen vergangenen Tag eingetragen (keine Pausen-Timer, Dauer geschätzt) */
  backfill?: boolean;
  startedAt: number;
  endedAt?: number;
  status: 'active' | 'done';
  title: string;
  split: string;
  plannedMinutes: number;
  exercises: SessionExercise[];
  readiness?: number | null;
  notes?: string;
  prs?: string[];
  /** „Wie war's?“ – Session-RPE nach Foster (CR-10-Skala 0–10), nach dem Training bewertet */
  rpe?: number;
  /** Zeitpunkt der Bewertung (für den Geräte-Sync) */
  rpeAt?: number;
  demo?: boolean;
  /** geschätzte Dauer laut Plan beim Start (min) */
  estMinutes?: number;
  /** geplante Arbeitssätze beim Start */
  plannedSets?: number;
  /** Training ohne Gym (unterwegs/zu Hause) */
  location?: 'home';
  /** zuletzt bewusst gewählte Übung (uid) und wann – „was mache ich gerade?“, unabhängig von der Reihenfolge */
  pickUid?: string;
  pickAt?: number;
  /** letzte Änderung an diesem Training (jede Art) – entscheidet beim Abgleich zwischen Geräten, welche Fassung neuer ist */
  modifiedAt?: number;
  /** Änderungszeitpunkte je Feldgruppe (Notizen, Reihenfolge). Vorhanden = mit feldgenauen Zeitpunkten erfasst. */
  fa?: Record<string, number>;
  /** laufendes Training: entfernte OFFENE Sätze bzw. Übungen ohne erledigten Satz (Kennung → Zeitpunkt; negativ = wieder
   *  hinzugefügt, z. B. „Rückgängig“). Erledigtes wird nur über Löschmarken entfernt. Beim Abschließen geleert. */
  rm?: Record<string, number>;
  /** laufendes Training: entfernte Übungen (unsichtbar mitgeführt, damit der Abgleich unabhängig von der Reihenfolge ist) */
  gone?: SessionExercise[];
}

export type Availability = 'yes' | 'no' | 'maybe';

export interface PlanOptions {
  uncertain: boolean;
  weekCap: { count: number; until: string } | null;
  todayMinutes: { date: string; minutes: number } | null;
  /** eigene Trainingsdauer je Tag (Minuten), sonst Standarddauer */
  dayMinutes?: Record<string, number>;
  /** Tage, die der Nutzer bei einem Konflikt (Wochenlimit/Tage am Stück) ausdrücklich bevorzugt */
  preferDates?: string[];
  /** Datum, an dem zuletzt nach der Verfügbarkeit gefragt wurde */
  askedOn?: string;
  /** Schwerpunkt für Training ohne Gym je Tag: gewählte Muskelgruppen (fehlt/leer = Ganzkörper) */
  homeFocus?: Record<string, HomeFocusValue>;
}

/** Muskelgruppen, die beim Training ohne Gym einzeln wählbar sind */
export type HomeGroup = 'chest' | 'back' | 'biceps' | 'triceps' | 'shoulders' | 'abs' | 'legs';
/** gespeicherter Schwerpunkt: Liste der Gruppen (ältere Versionen: 'all' | 'upper' | 'arms' | 'lower') */
export type HomeFocusValue = HomeGroup[] | 'all' | 'upper' | 'arms' | 'lower';

export interface CheckIn {
  sleepHours: number;
  sleepQuality: number; // 1–5
  energy: number; // 1–5
  stress: number; // 1–5
  soreness: Partial<Record<MuscleId, number>>; // 0–3
  /** Beschwerden (Gelenke/Bereiche) – belastende Übungen werden heute ersetzt oder ausgelassen */
  pain?: Joint[];
}

/** Beschwerde-Bereich: Gelenk oder Körperregion */
export type Joint =
  | 'neck'
  | 'shoulder'
  | 'chest'
  | 'upperBack'
  | 'lowerBack'
  | 'abs'
  | 'upperArm'
  | 'elbow'
  | 'forearm'
  | 'wrist'
  | 'hip'
  | 'glutes'
  | 'thigh'
  | 'knee'
  | 'calf'
  | 'ankle';

export interface BodyEntry {
  id: string;
  date: string;
  weight?: number;
  arm?: number;
  chest?: number;
  waist?: number;
  demo?: boolean;
  /** letzte Änderung – entscheidet beim Import, welcher Stand neuer ist */
  editedAt?: number;
}

export interface Activity {
  id: string;
  date: string;
  type: string; // ActivityType
  minutes?: number;
  steps?: number;
  km?: number;
  intensity: 'light' | 'medium' | 'hard';
  note?: string;
  /** vorausgeplant (z. B. Skitag nächste Woche) – zählt für die Planung, aber erst nach Bestätigung als absolviert */
  planned?: boolean;
}

/** Trainingsmöglichkeit unterwegs */
export type TripGear = 'gym' | 'otherGym' | 'dumbbells' | 'none';

/** Reise als Zeitraum – beeinflusst, welche Übungen an diesen Tagen geplant werden (nicht die Verfügbarkeit) */
export interface Trip {
  id: string;
  name: string;
  from: string;
  to: string;
  gear: TripGear;
}

export interface FoodEntry {
  id: string;
  name: string;
  kcal: number;
  /** Eiweiß, Kohlenhydrate, Fett in g – fehlt = unbekannt (nicht 0!); 0 = tatsächlich keins */
  protein?: number;
  /** optional: Menge, Kohlenhydrate, Fett und Herkunft (Barcode, Foto, Datenbank, Rezept) */
  grams?: number;
  carbs?: number;
  fat?: number;
  source?: 'manual' | 'barcode' | 'photo' | 'text' | 'db' | 'recipe';
  /** Lebensmittel aus „Meine Lebensmittel“ */
  foodId?: string;
  /** Mahlzeit (ältere Einträge haben keine) */
  meal?: MealId;
  /** Bestandteile eines Gerichts (z. B. Müsli + Milch) – Werte jeweils für die Menge; die Summe steht im Eintrag */
  parts?: FoodPart[];
  /** zuletzt bearbeitet (ms) – beim Zusammenführen gewinnt die neueste Fassung */
  editedAt?: number;
}

export type MealId = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export interface FoodPart {
  name: string;
  grams: number;
  kcal: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}
export type MealSplitId = 'balanced' | 'bigBreakfast' | 'bigDinner' | 'noBreakfast';

/** Eintrag in „Meine Lebensmittel“ – Nährwerte je 100 g (aus Barcode/Open Food Facts, Foto-Schätzung oder selbst angelegt) */
export interface FoodItem {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  kcal100: number;
  protein100: number;
  carbs100?: number;
  fat100?: number;
  /** Portionsgröße in g (z. B. 1 Riegel = 50 g) */
  servingG?: number;
  /** Produktbild: Link von Open Food Facts oder eigenes Foto (kleines JPEG als data-URL) */
  image?: string;
  source: 'off' | 'photo' | 'text' | 'manual' | 'recipe' | 'basic';
  /** Rezept: Zutaten (Mengen und Nährwerte der jeweiligen Menge) und Anzahl Portionen; Gesamtgewicht = 100 g-Basis */
  recipe?: { ingredients: { name: string; grams: number; kcal: number; protein?: number; carbs?: number; fat?: number }[]; totalG: number; servings: number };
  uses: number;
  lastUsed: number;
}

export interface NutritionDay {
  entries: FoodEntry[];
  creatine: boolean;
  /** Zeitpunkt der letzten Kreatin-Änderung (für das Zusammenführen) */
  creatineAt?: number;
  sleep?: number;
  /** vom Nutzer bestätigt: an diesem Tag ist alles eingetragen – nur solche Tage zählen für Durchschnitte und Bedarfsschätzung */
  complete?: boolean;
}

export interface Profile {
  name: string;
  age: number;
  weight: number;
  height: number;
  experience: 'beginner' | 'intermediate' | 'advanced';
  gym: string;
  goal: string;
  priorities: PriorityGroup[];
  /** Gruppen, die genauso wichtig sind wie die Gruppe direkt darüber (Gleichstand). Fehlt = strenge Reihenfolge. */
  priorityTies?: PriorityGroup[];  /** nur für die Kalorienschätzung (Grundumsatz) – optional */
  sex?: 'm' | 'f';
}

export interface Settings {
  preferredDays: number[]; // 0 = So … 6 = Sa
  sessionsPerWeek: number; // 1–3 (erwartet)
  /** Obergrenze Einheiten pro 7 Tage (Rest wird zu Ruhetagen) */
  maxSessionsPerWeek: number;
  /** max. Trainingstage am Stück */
  maxConsecutive: number;
  defaultMinutes: number;
  orderMode: 'priority' | 'compound';
  autoSuperset: boolean;
  dumbbellWeights: number[];
  /** Unterwegs dabei: Gewicht deiner Hantel (kg) */
  homeDumbbell: number;
  /** Anzahl Hanteln unterwegs/zu Hause (0–2, Standard 1) */
  homeDumbbellCount?: number;
  /** Anzahl Wasserflaschen (0–2, Standard 2); homeBottle = Liter je Flasche ≈ kg */
  homeBottleCount?: number;
  /** Hantelgewicht für zu Hause bestätigt (einmalige Korrektur des alten Standards 10 kg → 7,5 kg) */
  homeDumbbellSet?: boolean;
  /** Annahme: Wochenziel-Faktor bei 1 bzw. 2 Einheiten pro Woche (Standard 0,55 / 0,8) – einstellbar */
  freqFactor1?: number;
  freqFactor2?: number;
  /** Unterwegs dabei: Gewicht einer Flasche (kg, 1 l Wasser ≈ 1 kg) */
  homeBottle: number;
  cableStep: number;
  machineStep: number;
  plateStep: number;
  barbellStep: number;
  sound: boolean;
  vibrate: boolean;
  /** Vorauswahl beim Eintragen eines Satzes: MV (Muskelversagen) statt Ziel-RIR – nicht angetippt zählt sie nicht als bestätigt */
  defaultMv?: boolean;
  /** Reihenfolge stabil halten: gleichrangige Übungen bleiben an ähnlicher Stelle wie beim letzten Mal (Standard an) */
  stableOrder?: boolean;
  /** Dauer automatisch: jede Einheit bekommt die empfohlene Zeit (alles Sinnvolle), außer ein Tag ist fest eingestellt */
  autoMinutes?: boolean;
  /** Obergrenze für die automatische Dauer (min) – „Empfohlen“ plant höchstens so lang; fehlt = keine Grenze */
  maxMinutes?: number;
  /** Darstellung: dunkel (Standard), hell oder wie das System */
  theme?: 'dark' | 'light' | 'system';
  notifications: boolean;
  nutritionEnabled: boolean;
  onboarded: boolean;
  /** persönlicher Tempo-Faktor (tatsächliche / geschätzte Zeit), aus abgeschlossenen Einheiten gelernt */
  timeFactor: number;
  timeSamples: number;
  /** Zeitpunkt der letzten Sicherung (Datei geteilt/gespeichert) */
  lastBackupAt?: number;
  /** Erinnerung an die Sicherung bis dahin ausgeblendet */
  backupSnoozeUntil?: number;
  /** Datum der letzten übernommenen Kalorienanpassung (Mindestabstand, Bewertung nur mit Messungen danach) */
  kcalChangedOn?: string;
  /** Kalorienziel automatisch aus dem Gewichtstrend nachstellen (fehlt = an) */
  kcalAuto?: boolean;
  /** letzte Änderungen am Kalorienziel (Mitte des Korridors), neueste zuletzt */
  kcalLog?: { date: string; from: number; to: number; reason: string; auto: boolean }[];
  targets: { kcalMin: number; kcalMax: number; protein: number; creatine: number; sleepMin: number; sleepMax: number };
  /** Vorlieben/Ausschlüsse für Essensvorschläge (Stichwörter) */
  foodPrefs?: { like: string[]; exclude: string[] };
  /** Aufteilung der Kalorien auf die Mahlzeiten (fehlt = ausgewogen) */
  mealSplit?: MealSplitId;
  supabase: { url: string; anonKey: string; autoSync: boolean };
}

export interface RestTimer {
  endsAt: number;
  total: number;
  label: string;
  /** Restsekunden, wenn pausiert */
  pausedLeft?: number;
}

export interface AppData {
  version: number;
  profile: Profile;
  settings: Settings;
  exercises: Exercise[];
  sessions: Session[];
  availability: Record<string, Availability>;
  planOptions: PlanOptions;
  checkIns: Record<string, CheckIn>;
  body: BodyEntry[];
  nutrition: Record<string, NutritionDay>;
  timer: RestTimer | null;
  /** Aktivitäten außerhalb des Krafttrainings (Ski, Spazieren …) */
  activities: Activity[];
  /** Tage ohne Gym (unterwegs) – dort plant der Coach nur Körpergewicht/Hantel/Flaschen */
  awayDays: string[];
  /** persönliche, gelernte Volumenanpassung je Muskel */
  volumeAdjust: Partial<Record<MuscleId, VolumeAdjust>>;
  /** Löschmarkierungen für den Geräte-Sync (ID → Zeitpunkt) */
  deleted?: Record<string, number>;
  updatedAt: number;
  /** Änderungszeitpunkt je Einstellung bzw. Eintrag (z. B. „settings.defaultMinutes“, „availability:2026-12-20“) – für den Abgleich */
  fieldAt?: Record<string, number>;
  /** Datengeneration des Kontos: steigt bei „Auf allen Geräten löschen“; ältere Stände werden danach nicht mehr hochgeladen */
  generation?: number;
  /** Stand vor dem Laden der Beispieldaten – „Beispieldaten entfernen“ stellt ihn wieder her */
  /** Beispielmodus: getrennter Datenbestand; deine echten Daten liegen gesichert unter einem eigenen Speicherschlüssel */
  demoMode?: boolean;
  demoBackup?: { timeFactor?: number; timeSamples?: number; volumeAdjust?: AppData['volumeAdjust']; nutritionDays: string[] };
  /** Tagespläne der letzten Wochen (was war an dem Tag geplant?) – für Rückblick und Nachtragen */
  planLog?: Record<string, import('../engine/planHistory').PlanLogEntry>;
  /** Papierkorb: entfernte Trainings (30 Tage wiederherstellbar) */
  trash?: { session: Session; at: number }[];
  /** Wochenziele je Kalenderwoche (Montag), festgehalten solange die Woche läuft – abgeschlossene Wochen werden damit nicht nachträglich neu benotet */
  weekTargets?: Record<string, WeekTargetSnapshot>;
  /** Reisen (Zeiträume mit anderer Trainingsmöglichkeit) */
  trips?: Trip[];
  /** eigene Lebensmittel-Datenbank (gescannt, per Foto erkannt oder angelegt) */
  foods?: FoodItem[];
}

export interface VolumeAdjust {
  factor: number;
  updatedOn: string;
  reason: string;
  trend: number | null;
  /** letzte tatsächliche Änderung des Faktors (Datum, Betrag) – damit Entlastungen nicht doppelt greifen */
  changedOn?: string;
  change?: number;
}

export interface WeekTargetSnapshot {
  /** Einheiten pro 7 Tage, auf die die Ziele ausgelegt waren */
  spw: number;
  targets: Partial<Record<MuscleId, number>>;
}
