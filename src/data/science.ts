export type Evidence = 'gut belegt' | 'moderat belegt' | 'praktische Empfehlung';

export interface Ref {
  label: string;
  url: string;
  note?: string;
}

export interface Topic {
  id: string;
  title: string;
  evidence: Evidence;
  finding: string;
  practice: string;
  app: string;
  refs: Ref[];
}

const pm = (q: string) => `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q)}`;

export const TOPICS: Topic[] = [
  {
    id: 'volume',
    title: 'Trainingsvolumen & abnehmender Zusatznutzen',
    evidence: 'gut belegt',
    finding:
      'Mehr wöchentliche Sätze pro Muskel führen im Mittel zu mehr Hypertrophie. Die Dosis-Wirkungs-Kurve flacht mit steigendem Volumen ab: Jeder zusätzliche Satz bringt weniger als der vorherige. Bei Kraft flacht sie noch früher ab.',
    practice:
      'Für Fortgeschrittene sind ca. 10–20 (fraktionale) Sätze pro Muskel und Woche ein sinnvoller Korridor. Prioritätsmuskeln eher oben, Erhaltungsmuskeln unten. Eine „optimale“ Satzzahl lässt sich individuell nicht exakt bestimmen.',
    app: 'Wochenziele je Muskel ergeben sich aus Basisvolumen × Prioritätsfaktor × Frequenzfaktor (1×/2×/3× pro Woche). Jeder weitere Satz in einer Einheit wird mit 1/(1+n/3) abgewertet; über 130 % des Wochenziels nur noch mit 30 %. Pro Einheit plant die App höchstens ~4–9 direkte Sätze je Muskel (je nach Muskel) – eine Modellgrenze; eine Meta-Regression (Preprint) sieht den Punkt deutlich abnehmenden Ertrags bei ~11 fraktionalen Sätzen pro Muskel und Einheit. Ist das Wochenziel erreicht, plant die App für diesen Muskel 0 Zusatzsätze; fügst du selbst eine Übung hinzu, schlägt sie 1 Satz vor.',
    refs: [
      { label: 'Pelland et al. (2025/26), Sports Medicine – Dose Response: Weekly Volume & Frequency', url: 'https://doi.org/10.1007/s40279-025-02344-w' },
      { label: 'Pelland et al. (2024), SportRxiv-Preprint (frei zugänglich)', url: 'https://sportrxiv.org/index.php/server/preprint/view/460' },
      { label: 'Schoenfeld, Ogborn & Krieger (2017), J Sports Sci – Volumen-Meta-Analyse', url: 'https://pubmed.ncbi.nlm.nih.gov/27433992/' },
      { label: 'Remmert et al. (2025), SportRxiv-Preprint – Volumen pro Einheit, abnehmender Ertrag', url: 'https://sportrxiv.org/index.php/server/preprint/view/537', note: 'Preprint, noch nicht begutachtet' },
    ],
  },
  {
    id: 'fractional',
    title: 'Direkte und indirekte Sätze',
    evidence: 'moderat belegt',
    finding:
      'Synergisten werden bei Mehrgelenksübungen mitbelastet (z. B. Trizeps beim Bankdrücken, Bizeps beim Rudern). In der Dosis-Wirkungs-Analyse von Pelland et al. wurde unter anderem eine fraktionale Zählweise (indirekter Satz = 0,5) verwendet, die Volumen-Effekte plausibel abbildet.',
    practice: 'Indirekte Sätze zählen, aber nicht voll. Die genaue Gewichtung ist eine Vereinfachung.',
    app: 'Jede Übung hat Muskelbeiträge (1 = direkt, 0,5 = indirekt, 0,25 = gering). Volumen, Ermüdung und Muskelkarte nutzen diese fraktionalen Werte; ab 0,75 gilt ein Satz als „direkt“.',
    refs: [{ label: 'Pelland et al. (2025/26), Sports Medicine', url: 'https://doi.org/10.1007/s40279-025-02344-w' }],
  },
  {
    id: 'frequency',
    title: 'Trainingsfrequenz & Volumen pro Einheit',
    evidence: 'moderat belegt',
    finding:
      'Pelland et al. (2026; 67 Studien, 2.058 Personen): Mehr Volumen hängt mit mehr Muskelaufbau zusammen, mit abnehmendem Zusatznutzen; ein eigenständiger Effekt der Frequenz auf Hypertrophie ist deutlich unklarer. Frequenz ist vor allem ein Werkzeug, um Volumen sinnvoll zu verteilen – entscheidend ist, welche Belastung regelmäßig bewältigt wird; eine einzelne volle Woche garantiert keinen langfristigen Fortschritt. Eine randomisierte Studie (30 Männer, 12 Wochen) fand ähnliche Verbesserungen mit drei aufeinanderfolgenden wie mit drei verteilten Trainingstagen (begrenzte Evidenz, v. a. für Fortgeschrittene). Die ACSM-Stellungnahme 2026 unterstützt höhere Wochenvolumina für Hypertrophie, nennt aber keine allgemeine Grenze für Sätze pro Einheit, wenn sie auf mehrere Muskeln verteilt sind. Pro Einheit flacht der Nutzen ab: Eine Meta-Regression (Preprint, noch nicht begutachtet) fand ab ca. 11 fraktionalen Sätzen pro Muskel und Einheit keinen sicher erkennbaren Zusatznutzen mehr – bei dünner Datenlage für sehr hohe Satzzahlen.',
    practice: 'Prioritätsmuskeln idealerweise 2× pro Woche reizen; pro Einheit und Muskel eher 6–10 fraktionale Sätze, nicht deutlich über ~11.',
    app: 'Modellregeln der App (keine Studienwerte, anhand deiner Ergebnisse anpassbar): Obergrenzen pro Muskel und Einheit (Prioritätsmuskeln 9, Rücken/Beine 6–7, Bauch/Waden 4); bei 1 Einheit/Woche Wochenziel ×0,55, bei 2 ×0,8 – Startannahmen, im Profil einstellbar; aus der Forschung lässt sich kein exakter Multiplikator ableiten. Alle Ansichten nutzen dasselbe Wochenziel; die Begründung steht in der Wochenbilanz. Aufeinanderfolgende Tage sind erlaubt – geplant wird nach der gemeinsamen direkten und indirekten Belastung, absolvierte Tage zählen für „max. Tage am Stück“ und das rollierende 7-Tage-Limit mit.',
    refs: [
      { label: 'Pelland et al. (2025/26), Sports Medicine', url: 'https://doi.org/10.1007/s40279-025-02344-w' },
      { label: 'ACSM Position Stand (2026) – Resistance Training', url: pm('American College of Sports Medicine position stand 2026 resistance training') },
      { label: 'Remmert et al. (2025), SportRxiv-Preprint – Volumen pro Einheit, Plateau ~11 fraktionale Sätze (nicht begutachtet)', url: 'https://sportrxiv.org/index.php/server/preprint/view/537' },
      { label: 'Schoenfeld et al. (2019), J Sports Sci – Frequenz-Meta-Analyse (volumengleich kein Unterschied)', url: 'https://pubmed.ncbi.nlm.nih.gov/30558493/' },
    ],
  },
  {
    id: 'failure',
    title: 'Nähe zum Muskelversagen (RIR)',
    evidence: 'gut belegt',
    finding:
      'Robinson et al. (2024): Hypertrophie nimmt tendenziell zu, je näher Sätze am Versagen beendet werden – die Autoren betonen aber die Unsicherheit des genauen Zusammenhangs; ein exakt optimaler RIR je Übung und Tag lässt sich daraus nicht ableiten. Kraftzuwächse sind über einen weiten RIR-Bereich ähnlich. Training bis zum tatsächlichen Versagen ist gegenüber 1–2 RIR nicht klar überlegen, erzeugt aber mehr Ermüdung und Leistungsverlust in Folgesätzen.',
    practice: 'Arbeitssätze mit 0–2 RIR. Training bis zum Versagen ist eine legitime Variante (ähnlich wirksam bei gleichem Volumen), eher bei Isolations- und Maschinenübungen als bei schweren freien Grundübungen. RIR-Schätzungen sind ungenau – die möglichen Wdh. werden im Mittel um ~1 unterschätzt (große Streuung), nahe am Versagen und in späteren Sätzen etwas genauer (Halperin 2022).',
    app: 'Standard: Ziel-RIR 1 bei Isolationsübungen, 1–2 bei schweren Mehrgelenksübungen. Die App erkennt deinen Stil je Übung automatisch aus BESTÄTIGTEN Angaben (aktiv gewählter RIR, MV-Taste, Versagen) – neuere Einheiten zählen stärker (Halbwertszeit 4 Einheiten), ein unverändert übernommener, vorausgefüllter Wert gilt als „unbekannt“, nicht als Versagen. Trainierst du eine geführte Übung (Maschine, Kabel, leichte Isolation) meist bis MV, wird MV dort zum Ziel; bei freien Grundübungen bleibt ~1 RIR als Sicherheitsempfehlung – ohne Abwertung. Geplantes Versagen löst keine „zu schwer“-Hinweise und keine automatische Pausenverlängerung aus. Fortschritt, Stagnation und Rekorde werden aus tatsächlich geschafften Wiederholungen berechnet; RIR fließt nur ein, wenn er bestätigt ist. Sätze mit > 4 RIR zählen nur halb, > 6 RIR zu 25 %. Versagen/RIR 0 erhöht die geschätzte Ermüdung (×1,25 bzw. ×1,15 – Modellannahme, kein Studienwert).',
    refs: [
      { label: 'Robinson et al. (2024), Sports Medicine – Proximity to Failure Meta-Regressions', url: 'https://rke.abertay.ac.uk/en/publications/exploring-the-dose-response-relationship-between-estimated-resist/' },
      { label: 'Refalo et al. (2023), Sports Medicine – Failure vs. Non-Failure Meta-Analyse', url: 'https://pubmed.ncbi.nlm.nih.gov/36334240/' },
      { label: 'Refalo et al. (2024), J Sports Sci – Versagen vs. 1–2 RIR bei Trainierten', url: 'https://pubmed.ncbi.nlm.nih.gov/38393985/' },
      { label: 'Refalo et al. (2025), Med Sci Sports Exerc – Einzelsätze bis Versagen vs. RIR (leichter Vorteil Versagen)', url: 'https://pubmed.ncbi.nlm.nih.gov/40249908/' },
      { label: '2026, Within-Participant-Studie Beinstrecker (19 Trainierte, 8 Wochen): Versagen vs. RIR – vernachlässigbare Unterschiede', url: 'https://pubmed.ncbi.nlm.nih.gov/42617172/' },
      { label: 'Halperin et al. (2022), Sports Medicine – Genauigkeit von RIR-Schätzungen (Meta-Analyse)', url: 'https://pubmed.ncbi.nlm.nih.gov/34542869/' },
    ],
  },
  {
    id: 'rest',
    title: 'Satzpausen',
    evidence: 'moderat belegt',
    finding:
      'In einer Studie mit trainierten Männern (8 Wochen, Ganzkörpertraining mit Grundübungen) brachten 3 Minuten Pause mehr Muskel- und Kraftzuwachs als 1 Minute (Schoenfeld 2016). Eine Bayes-Meta-Analyse über 9 Studien fand einen kleinen Vorteil für Pausen über 60 s; über ~90 s waren Unterschiede nicht mehr sicher erkennbar, die Schätzungen für Arme und Beine tendierten aber weiter zu längeren Pausen (Singer 2024). Der wahrscheinliche Mechanismus: Mit längerer Pause schafft man in den Folgesätzen mehr Wiederholungen – das Trainingsvolumen zählt (Longo 2022).',
    practice: 'Mehrgelenksübungen ca. 3 min, Isolationsübungen ca. 2 min, kleine, wenig ermüdende Muskeln (seitliche/hintere Schulter, Waden, Bauch) ca. 90 s. Faustregel: so lange, bis du im nächsten Satz annähernd dieselben Wiederholungen schaffst.',
    app: 'Mehrgelenk 180 s, Isolation 120 s, kleine Muskeln 90 s. Autoreguliert: +30 s, wenn die Wiederholungen ≥ 3 unter dem ersten Satz liegen – gewichtsbereinigt (nach einer Gewichtserhöhung sind weniger Wdh. erwartet und kein Zeichen von Ermüdung); +30 s nach UNGEPLANTEM Versagen (Satz härter als geplant – Versagen erhöht die akute Ermüdung der Folgesätze). Geplantes Versagen (Ziel MV, versagensorientierter Stil) verlängert nicht automatisch; dort zählt der tatsächliche Wiederholungsabfall. Aus deinem Verlauf (≥ 3 Einheiten mit gemessenen Pausen) lernt die App deine Pause: fallen die Wdh. trotz eingehaltener Pause in 2 der letzten 3 Einheiten um ≥ 3 vom 1. Satz ab, +30 bis +45 s; pausierst du regelmäßig kürzer und hältst die Wdh., übernimmt sie deinen Rhythmus – nie unter 2 min (Mehrgelenk) bzw. 75 s (Isolation). Ohne Gym: mind. 90 s (Isolation) bzw. 2 min (Mehrgelenk) – Pausen unter 60 s kosten laut Meta-Analyse eher Wachstum (Singer 2024). Beim Wechsel zur nächsten Übung mindestens 2 min (bzw. die Pause der nächsten Übung, z. B. 3 min vor einer Presse). Nur im Zeitmodus (≤ 50 min) werden Antagonisten als Supersatz gepaart. Die Zeitplanung rechnet mit diesen Pausen.',
    refs: [
      { label: 'Schoenfeld et al. (2016), J Strength Cond Res – 3 min vs. 1 min Pause bei Trainierten', url: 'https://pubmed.ncbi.nlm.nih.gov/26605807/' },
      { label: 'Singer et al. (2024), Front Sports Act Living – „Give it a rest“, Bayes-Meta-Analyse', url: 'https://www.frontiersin.org/articles/10.3389/fspor.2024.1429789/full' },
      { label: 'Longo et al. (2022), J Strength Cond Res – Volumenlast statt Pausenlänge entscheidend', url: 'https://pubmed.ncbi.nlm.nih.gov/35622106/' },
    ],
  },
  {
    id: 'stretch',
    title: 'Belastung in gedehnter Position',
    evidence: 'moderat belegt',
    finding:
      'Einzelne gut gemachte Studien zeigen Vorteile für Übungen mit Last in gedehnter Position: Überkopf-Trizepsstrecken > Pushdowns (Maeo 2023), sitzender > liegender Beinbeuger (+14 % vs. +9 % Volumen, Maeo 2021). Teilwiederholungen im gedehnten Bereich schlagen solche im verkürzten Bereich leicht (Meta-Analyse 2026). Im Vergleich zur vollen Bewegungsamplitude zeigen Meta-Analysen und Studien an Trainierten aber meist ähnliche Ergebnisse, und ein Effekt auf regionales Wachstum ist höchstens klein.',
    practice: 'Volle Bewegungsamplitude mit kontrollierter, tiefer Dehnung als Standard. Bei gleichwertigen Übungen die mit mehr Dehnungsbelastung wählen – das ist ein kleiner Vorteil, kein Muss.',
    app: 'Jede Übung hat einen Dehnungswert (0–2), der bis zu +12 % Auswahlbonus gibt – bewusst klein gehalten und kein Ausschlusskriterium.',
    refs: [
      { label: 'Maeo et al. (2023), Eur J Sport Sci – Trizeps überkopf vs. neutral', url: 'https://pubmed.ncbi.nlm.nih.gov/35819335/' },
      { label: 'Maeo et al. (2021), Med Sci Sports Exerc – Beinbeuger sitzend vs. liegend', url: 'https://pubmed.ncbi.nlm.nih.gov/33009197/' },
      { label: 'Wolf et al. (2023), Int J Strength Cond – Partial vs. Full ROM Meta-Analyse (23 RCTs, meist ähnlich)', url: 'https://doaj.org/article/99e86b317bec40f5abc2f0008358737e' },
      { label: 'Strey et al. (2026), Sport Sci Health – Teilwiederholungen lang vs. kurz, Meta-Analyse', url: 'https://link.springer.com/article/10.1007/s11332-025-01586-5' },
      { label: 'Varović et al. (2025), Meta-Analyse – Muskellänge & regionale Hypertrophie (Effekt höchstens klein)', url: 'https://sportrxiv.org/index.php/server/preprint/view/464' },
      { label: 'Wolf et al. (2025), Systematic Review – längere Muskellänge', url: 'https://journal.hep.com.cn/smhs/EN/1255452794816139817' },
      { label: 'PeerJ (2025) – Lengthened Partials vs. volle ROM bei Trainierten', url: 'https://peerj.com/articles/18904' },
    ],
  },
  {
    id: 'variation',
    title: 'Übungsauswahl, Variation & Muskelbereiche',
    evidence: 'moderat belegt',
    finding:
      'Larsen et al. (2025; 24 Trainierte, 8 Wochen): Kabel- und Kurzhantel-Seitheben führten bei angeglichener Bewegungsamplitude zu ähnlichem Wachstum der seitlichen Schulter – keine der beiden Varianten hat einen belegten Vorsprung, ein Zusatznutzen beider zusammen ist nicht nachgewiesen. Muskeln wachsen regional unterschiedlich – je nach Übung. Beispiele: Trizepsstrecken über Kopf ließ den Trizeps (v. a. den langen Kopf) deutlich stärker wachsen als Pushdowns (Maeo 2023). Beinstrecker trifft den Rectus femoris, den Kniebeuge/Beinpresse kaum trainiert (Ema 2013). Sitzender Beinbeuger (Hüfte gebeugt) brachte mehr Wachstum als liegend (Maeo 2021). Schrägbankdrücken betont die obere Brust (Chaves 2024). Hammer Curls treffen zusätzlich Brachialis und Brachioradialis. Reviews: gezielte Variation (z. B. über die Woche rotieren) fördert regionales Wachstum; zufälliges, ständiges Wechseln bringt dagegen nichts oder schadet der messbaren Progression.',
    practice:
      'Pro Muskel 2–3 sich ergänzende Übungen, die über die Woche rotieren und jede Woche wiederkehren. Bizeps: Preacher (unterer Bizeps in Dehnung), Bayesian (langer Kopf), Kurzhantel-Curls, Hammer Curls (Brachialis). Trizeps: Überkopf + Pushdown + Dips. Brust: Schrägbank + Brustpresse + Butterfly. Quads: Beinpresse + Beinstrecker. Beinbeuger: Beinbeuger-Maschine + RDL.',
    app: 'Jede Übung hat einen „Bereich“ des Zielmuskels (Seitheben ausgenommen, siehe Larsen 2025). Modellregel: Ist ein Bereich ≥ 8 Tage nicht dran, bekommt er einen kleinen Bonus (×1,1); ein gerade trainierter Bereich wird nur leicht abgewertet (×0,93) – nicht, wenn die Übung zuletzt Fortschritt gebracht hat: Erfolgreiche Übungen kehren bevorzugt wieder. Austauschbar bleiben sie trotzdem – beim Austauschen kannst du „Beschwerden“ (14 Tage pausieren) oder „Gerät fehlt/belegt“ (7 Tage) angeben; Zeitbudget und Wochenschwerpunkt können ebenfalls zu einem Wechsel führen. Zweite Übung für denselben Muskel in einer Einheit: anderer Bereich bevorzugt. Bekannte Übungen bekommen weiter einen kleinen Bonus – sie kehren wöchentlich wieder, damit Fortschritt messbar bleibt. Max. 4 Sätze pro Übung (5 nur bei Seitheben und Waden), keine fast identischen Varianten in einer Einheit.',
    refs: [
      { label: 'Kassiano et al. (2022), J Strength Cond Res – Variation von Übungen, systematischer Review', url: 'https://pubmed.ncbi.nlm.nih.gov/35438660/' },
      { label: 'Larsen et al. (2025) – Kabel- vs. Kurzhantel-Seitheben', url: pm('Larsen 2025 cable dumbbell lateral raise hypertrophy') },
      { label: 'Zabaleta-Korta et al. (2021), Eur J Sport Sci – Regionale Hypertrophie, Review', url: pm('Zabaleta-Korta regional hypertrophy review 2021') },
      { label: 'Maeo et al. (2023), Eur J Sport Sci – Trizeps über Kopf vs. Pushdown', url: pm('Maeo 2023 triceps overhead extension hypertrophy') },
      { label: 'Maeo et al. (2021), MSSE – Beinbeuger sitzend vs. liegend', url: pm('Maeo 2021 seated lying leg curl hypertrophy') },
      { label: 'Ema et al. (2013), Eur J Appl Physiol – Rectus femoris durch Beinstrecker', url: pm('Ema 2013 rectus femoris knee extension training hypertrophy') },
      { label: 'Chaves et al. (2024) – Schrägbank vs. Flachbank, regionale Brustmuskulatur', url: pm('Chaves 2024 incline bench press regional pectoralis hypertrophy') },
      { label: 'Fonseca et al. (2014), J Strength Cond Res – Variation vs. konstante Übungen', url: pm('Fonseca 2014 exercise variation quadriceps hypertrophy') },
    ],
  },
  {
    id: 'concurrent',
    title: 'Ausdauer/Skifahren & Krafttraining am selben Tag',
    evidence: 'moderat belegt',
    finding:
      'Ausdauerbelastung derselben Muskeln vor dem Krafttraining senkt die Leistung: Nach Radfahren war die Beinkraft-Ausdauer (Wdh. an der Beinpresse) bis zu ~8 h reduziert, Oberkörper nicht (Sporer & Wenger 2003). Skifahren belastet Quads und Gesäß stark exzentrisch – das erzeugt Muskelermüdung/Muskelkater. Über Wochen schmälert kombiniertes Training die Hypertrophie meist kaum (Schumann 2022), die einzelne Beineinheit direkt danach ist aber weniger produktiv.',
    practice: 'An Ski- oder langen Wandertagen Oberkörper trainieren, Beine frühestens 24–48 h danach (je nach Dauer und Intensität). Aktivitäten trotzdem eintragen – sie zählen als Ermüdung, nicht als Muskelaufbau-Sätze.',
    app: 'Eingetragene Aktivitäten (auch geplante, z. B. Skitag morgen) erzeugen Ermüdung in den belasteten Muskeln. Heute eingetragen zählt sofort. Der Planer lässt diese Muskeln aus, bis sie erholt sind, und legt stattdessen Oberkörper. Lange/intensive Aktivitäten zählen bei der Ruhetag-Regel als Trainingstag.',
    refs: [
      { label: 'Sporer & Wenger (2003), J Strength Cond Res – Kraftleistung nach Ausdauerbelastung', url: pm('Sporer Wenger 2003 aerobic exercise strength performance recovery') },
      { label: 'Schumann et al. (2022), Sports Med – Concurrent Training, Meta-Analyse', url: pm('Schumann 2022 compatibility concurrent aerobic strength training meta-analysis') },
      { label: 'Wilson et al. (2012), J Strength Cond Res – Interferenz-Effekt, Meta-Analyse', url: pm('Wilson 2012 concurrent training meta-analysis interference') },
    ],
  },
  {
    id: 'order',
    title: 'Übungsreihenfolge',
    evidence: 'moderat belegt',
    finding:
      'Kraftzuwächse sind bei Übungen am Anfang der Einheit am größten. Für Hypertrophie fand die Meta-Analyse keinen signifikanten Effekt der Reihenfolge (Mehrgelenk → Eingelenk vs. umgekehrt).',
    practice: 'Was dir am wichtigsten ist, an den Anfang. Sehr ermüdende Beinübungen früh, um sie nicht erschöpft auszuführen.',
    app: 'Standard: Prioritätsmuskeln zuerst (Bizeps, Trizeps, seitliche Schulter …), schwere Beinübungen früh, Bauch/Waden zuletzt. Alternativ im Profil: „Mehrgelenksübungen zuerst“.',
    refs: [{ label: 'Nunes et al. (2021), Eur J Sport Sci – Exercise Order Review & Meta-Analyse', url: 'https://pubmed.ncbi.nlm.nih.gov/32077380/' }],
  },
  {
    id: 'reps',
    title: 'Wiederholungsbereich & Last',
    evidence: 'gut belegt',
    finding:
      'Muskelaufbau ist über einen breiten Lastbereich ähnlich, solange die Sätze nah ans Muskelversagen gehen – grob von ~5 bis ~30 Wdh. (Meta-Analysen Schoenfeld 2017, Lopez 2021). Wie viele Wdh. bei einem bestimmten Anteil der Maximalkraft möglich sind, hängt stark von der Übung ab (z. B. Beinpresse deutlich mehr als Bankdrücken) und schwankt zwischen Personen (Nuzzo 2024).',
    practice:
      'Der Wiederholungsbereich einer Übung ist ein praktischer Korridor, kein biologisches Optimum: schwere freie Grundübungen eher 6–10, Maschinen/Kabel 8–15, kleine Muskeln mit kleinen Gewichten (Seitheben, Waden, Bauch) eher 10–20. Breit genug, damit der nächste Gewichtssprung noch hineinpasst; hohe Wdh. nur, wenn die Technik sauber bleibt.',
    app: 'Standardbereiche: Mehrgelenk an Maschinen 6–10/8–12, Isolation 8–12/10–15, Seitheben und hintere Schulter 12–20, ohne Gym breitere Bereiche (feste Lasten). Der Bereich wird nur erweitert, wenn der nächste verfügbare Gewichtssprung so groß ist, dass selbst das obere Ende nicht reicht – und nur so weit wie nötig (z. B. Kurzhantel 4 → 5 kg = +25 % → 12–23 statt 12–20), immer mit Begründung. Feedback („zu schwer“) erweitert den Bereich nicht mehr.',
    refs: [
      { label: 'Schoenfeld et al. (2017), J Strength Cond Res – niedrige vs. hohe Lasten, Meta-Analyse', url: pm('Schoenfeld 2017 strength and hypertrophy adaptations between low- vs high-load resistance training meta-analysis') },
      { label: 'Lopez et al. (2021), Med Sci Sports Exerc – Last und Hypertrophie, Netzwerk-Meta-Analyse', url: pm('Lopez 2021 resistance training load effects on muscle hypertrophy and strength gain network meta-analysis') },
      { label: 'Nuzzo et al. (2024), Sports Medicine – Wdh. je %1RM, Meta-Regression (Übung als Hauptfaktor)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10933212/' },
    ],
  },
  {
    id: 'progression',
    title: 'Progressive Overload & doppelte Progression',
    evidence: 'moderat belegt',
    finding:
      'Fortlaufende Steigerung von Last oder Wiederholungen ist Grundlage langfristiger Anpassung. Eine randomisierte Studie mit 43 Trainierten fand ähnliche Hypertrophie, egal ob die Last oder die Wiederholungen gesteigert wurden; Kraft profitierte minimal mehr von Laststeigerung (Plotkin 2022). Die Tagesleistung schwankt normal um einige Prozent (Maximalkraft-Tests: typischer Variationskoeffizient ~4 %, Grgic 2020).',
    practice:
      'Doppelte Progression: Gewicht halten und Wiederholungen steigern; zur nächsten Stufe wechseln, wenn du dort voraussichtlich noch im Bereich landest. Ein normaler Wiederholungsabfall in den Folgesätzen ist kein Grund, mit der Steigerung zu warten. Einzelne schwächere Tage nicht als Rückschritt werten.',
    app: 'Die App schätzt deine aktuelle Leistung aus dem besten Satz der letzten Einheit (Gewicht × (1 + (Wdh. + RIR)/30); unbestätigter RIR = Ziel-RIR; Sätze weit außerhalb des Bereichs zählen nur ohne Alternative). Gesteigert wird, sobald der 1. Satz mit der nächsten Stufe voraussichtlich das untere Ende des Bereichs erreicht – nicht erst, wenn alle Sätze oben sind. Meist eine Stufe; mehr nur, wenn du das schwerere Gewicht zuletzt schon im Bereich geschafft hast. „Zu schwer“/zweimal abgelehnt verschiebt die Steigerung um je ~1 Wdh. (max. 2), „zu leicht“ rechnet mit mehr Reserve. Gesenkt wird nur, wenn du voraussichtlich auch frisch unter dem Bereich bleibst – dabei stützen die beiden Einheiten davor (97 % ihrer Leistung, innerhalb von 6 Wochen) den Wert, damit ein einzelner schwacher Tag nichts senkt; Steigerungen hängen dagegen nur an der letzten Einheit. Satzziele: nach dem 1. Satz aus deiner heutigen Leistung (Abfall ~8 % je Satz, mind. 1 Wdh.), sonst „letztes Mal + 1“, angepasst an die damalige Reserve (damals Versagen, heute Ziel 1 RIR → gleiche Wdh.). Die 30er-Formel und die 8 % sind Modellannahmen, keine Studienwerte.',
    refs: [
      { label: 'Plotkin et al. (2022), PeerJ – Last- vs. Wiederholungs-Progression, 43 Trainierte: beide wirksam', url: 'https://peerj.com/articles/14142' },
      { label: 'Grgic et al. (2020), Sports Med Open – Test-Retest-Reliabilität 1RM (Median-CV 4,2 %)', url: 'https://pubmed.ncbi.nlm.nih.gov/32681399/' },
      { label: 'Nuzzo et al. (2024), Sports Medicine – Wdh. je %1RM übungsabhängig', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10933212/' },
    ],
  },
  {
    id: 'stagnation',
    title: 'Stagnation & Leistungsabfall',
    evidence: 'praktische Empfehlung',
    finding: 'Stagnation kann viele Ursachen haben: unzureichende Erholung, zu hohes oder zu niedriges Volumen, wenig Schlaf, Energiedefizit oder zu großer Abstand zum Versagen.',
    practice: 'Ursachen prüfen statt sofort mehr Volumen zu addieren. Bei Leistungsabfall kurzzeitig entlasten.',
    app: 'Stagnation = e1RM (aus tatsächlichen Wdh., RIR nur wenn bestätigt) über 3 Einheiten ohne Fortschritt (> 1 %). Leistungsabfall = letzte zwei Einheiten 5 % bzw. 2 % unter dem früheren Wert → 1 Stufe leichter, −1 Satz, +1 RIR – ausgelöst durch Leistung, nicht nach festem Kalender. Bevor bei Stagnation Volumen ergänzt wird (+10 %), prüft die App Ursachen: Sätze deutlich vor dem Ziel-RIR, Trainingslücken > 10 Tage oder wenig Schlaf → dann kein Mehrvolumen. Keine Doppel-Entlastung: wurde das Wochenvolumen eines Muskels in den letzten 14 Tagen schon gesenkt, entfällt der zusätzliche −1 Satz der Übungs-Entlastung.',
    refs: [],
  },
  {
    id: 'recovery',
    title: 'Regeneration, Ermüdung & Muskelkater',
    evidence: 'praktische Empfehlung',
    finding:
      'Die Erholungszeit hängt von Volumen, Nähe zum Versagen, Übungsauswahl, Muskelgruppe und individuellen Faktoren ab. Muskelkater ist nur ein schwacher Marker für Regeneration. Schon eine Nacht ohne Schlaf senkte in einer kleinen Studie die Muskelproteinsynthese um ~18 %.',
    practice: 'Ein Muskel ist meist nach 48–72 h wieder belastbar; große Muskeln und hohe Volumina eher länger.',
    app: 'Wichtig: Die Erholungsanzeige ist eine Modellannahme der App – keine Studie validiert diese konkrete Berechnung. Darum zeigt die App einen auf die volle Stunde gerundeten Zeitpunkt mit Reststunden („Morgen gegen 18 Uhr erholt · Noch 32 Std.“) und Begründung (Zeit seit Belastung, Satzmenge, gemeldeter Muskelkater) statt Prozentwerten; bis dahin gilt: frisch belastet → eher pausieren, noch belastet → weniger Sätze, weitgehend erholt → normal trainierbar. Check-in (Muskelkater, Schlaf, Energie) und die ersten Sätze (Live-Gewichtsanpassung) haben Vorrang. Check-in (optional): Muskelkater je Muskelgruppe, Schlaf, Energie, Stress und Beschwerden (Schulter, Ellbogen, Handgelenk, Knie, unterer Rücken). Beschwerden ersetzen heute Übungen, die den Bereich stark belasten (praktische Zuordnung, keine Diagnose). Ohne Check-in plant die App bei nicht sicher erholten Muskeln 1 Satz weniger (größere Unsicherheit – Modellregel). Aufwärmen „schwerer/leichter als erwartet“ und der erste Arbeitssatz können das Gewicht sofort um eine Stufe anpassen – als Vorschlag, nicht automatisch. Modell: Summe der effektiven Sätze, exponentiell abklingend mit muskelspezifischer Zeitkonstante (z. B. Seitl. Schulter 30 h, Bizeps 34 h, Brust 40 h, Beine 46–50 h). Muskelkater aus dem Check-in addiert 1,2 Punkte pro Stufe. Grün < 1,5 · Gelb ≥ 1,5 (oder in den ersten 24 h nach einer Belastung ≥ 0,8) · Orange ≥ 3 · Rot ≥ 5 · Grau = > 10 Tage kein Reiz. Farbe und angezeigter Zeitpunkt folgen derselben Regel. „Erholt“ heißt „wieder normal trainierbar“, nicht „alle Anpassungen abgeschlossen“. Alles Schätzungen, keine Messwerte. Eine automatische individuelle Kalibrierung der Erholungszeiten aus der Leistung nimmt die App bewusst nicht vor: bei 1–3 Einheiten pro Muskel und Woche ist das Signal zu sehr mit Fortschritt, Tagesform und Übungsreihenfolge vermischt – stattdessen wirken Muskelkater im Check-in, Tagesform und die ersten Sätze direkt.',
    refs: [{ label: 'Lamon et al. (2021), Physiol Rep – Schlafentzug & Muskelproteinsynthese', url: 'https://pubmed.ncbi.nlm.nih.gov/33400856/' }],
  },
  {
    id: 'superset',
    title: 'Supersätze bei wenig Zeit',
    evidence: 'moderat belegt',
    finding:
      'Supersätze verkürzen die Trainingszeit; langfristig wurden keine signifikanten Unterschiede bei Kraft und Hypertrophie gegenüber klassischen Sätzen gefunden. Agonist/Antagonist-Supersätze erhalten die Wiederholungsleistung am besten. Die innere Belastung und wahrgenommene Anstrengung können höher sein.',
    practice: 'Bei Zeitmangel Antagonisten paaren (Bizeps/Trizeps), keine Übungen für denselben Muskel.',
    app: 'Bei ≤ 50 Minuten werden Bizeps/Trizeps und seitliche/hintere Schulter automatisch gepaart; der Timer gibt zwischen den Partnerübungen 20 s Wechselzeit.',
    refs: [{ label: 'Zhang et al. (2025), Sports Medicine – Superset vs. traditionelle Sätze', url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12011898/' }],
  },
  {
    id: 'nutrition',
    title: 'Ernährung: Protein, Kalorienüberschuss, Kreatin',
    evidence: 'gut belegt',
    finding:
      'Protein: Zuwächse an fettfreier Masse steigen bis etwa 1,6 g/kg/Tag (obere Konfidenzgrenze ~2,2 g/kg). Ein großer Kalorienüberschuss erhöht bei Trainierten vor allem den Fettzuwachs, nicht nennenswert den Muskelzuwachs. Kreatin (3–5 g/Tag) bewirkt einen kleinen zusätzlichen Hypertrophie-Effekt.',
    practice: 'Ca. 1,6–2,2 g Protein/kg, moderater Überschuss (~10–20 % über Erhalt) mit einer Zunahme von etwa 0,25–0,5 % Körpergewicht pro Woche für Einsteiger und Fortgeschrittene, für sehr Erfahrene eher am unteren Ende (Iraki 2019). 5 g Kreatin täglich, 7–9 h Schlaf. Gewicht häufig messen und den Trend statt Einzelwerten bewerten.',
    app: 'Startwerte für neue Profile sind eine allgemeine Schätzung (~75 kg) und keine persönlichen Ziele – du passt sie an oder die App schlägt Anpassungen vor. Empfehlung aus einem robusten Gewichtstrend (Median der Steigungen, 28 Tage): erst ab 6 Messungen über ≥ 14 Tage und frühestens 14 Tage nach der letzten Anpassung (nur Messungen danach). Zielkorridor nach Trainingsstand im Profil: Einsteiger/Fortgeschrittene 0,25–0,5 %/Woche, Erfahrene 0,1–0,3 %/Woche (Modellannahme „unteres Ende“). Schrittgröße aus der Abweichung, 100–250 kcal – lieber kleine Schritte als Pendeln.',
    refs: [
      { label: 'Morton et al. (2018), Br J Sports Med – Protein-Meta-Analyse', url: 'https://pubmed.ncbi.nlm.nih.gov/28698222/' },
      { label: 'Helms et al. (2023), Sports Med Open – kleiner vs. großer Kalorienüberschuss', url: 'https://pubmed.ncbi.nlm.nih.gov/37914977/' },
      { label: 'Burke et al. (2023), Nutrients – Kreatin & regionale Hypertrophie', url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10180745/' },
      { label: 'Iraki et al. (2019), Sports – Ernährungsempfehlungen für Bodybuilder (Off-Season)', url: pm('Iraki 2019 nutrition recommendations bodybuilders off-season') },
    ],
  },
];

export const RULES: { title: string; body: string }[] = [
  {
    title: '1. Verfügbare Tage bestimmen (rollierend, 7 Tage)',
    body: 'Explizit als „Habe Zeit“ markierte Tage sind fest. Fehlen Tage bis zur erwarteten Wochenfrequenz, ergänzt die App „mögliche“ Tage (deine bevorzugten Wochentage) mit möglichst großem Abstand zueinander und zum letzten Training (vorläufig). Drei Größen werden getrennt: erwartete Einheiten pro Woche (für die Wochenziele), Obergrenze an Trainingstagen pro 7 Tage und max. Tage am Stück (Limits) sowie deine tatsächliche Verfügbarkeit. Gezählt werden Trainingstage – eine zweite Einheit am selben Tag zählt nicht doppelt, ein laufendes Training zählt einmal. Die Limits gelten in allen Planungsarten, auch bei „Weiß nicht, wann wieder“ (dann nur die nächste Einheit, die in die Limits passt – als Ganzkörper) und über Wochengrenzen hinweg (rollierend). „Diese Woche nur 1×“ begrenzt die Trainingstage bis Sonntag. Das Zeitbudget ist ein Rahmen, kein Ziel: ist der Wochenbedarf gedeckt, plant die App kürzer.',
  },
  {
    title: '2. Split wählen',
    body: '1 Einheit → Ganzkörper · 2 mit Pause → Ganzkörper A/B · 2 hintereinander → Push+Beine / Pull+Beinbeuger (oder OK/UK) · 3 am Stück → Push/Pull/Legs+ · 3 mit einem Doppeltag → OK/UK-Hybrid + Ganzkörper · 3 verteilt → Ganzkörper A/B/C. Für jeden Tag werden alle passenden Vorlagen durchgerechnet; die mit dem höchsten erwarteten Nutzen gewinnt (Wiederholung derselben Vorlage −20 %).',
  },
  {
    title: '3. Muskelbedarf bewerten',
    body: 'Score = Vorlagengewicht × Priorität × (Bedarf + Vernachlässigungsbonus) × Erholungsfaktor. Bedarf = 60 % Lücke zum 7-Tage-Ziel + 40 % Lücke zum 14-Tage-Ziel. Vernachlässigungsbonus: ab Tag 6 ohne direkten Reiz +0,1 pro Tag (max. +0,6) – so werden ausgelassene Beine automatisch nachgezogen. Erholungsfaktor: 1 bei geschätzter Ermüdung < 1,5, 0 bei ≥ 5.',
  },
  {
    title: '4. Einheit füllen (Nutzen pro Minute)',
    body: 'Schrittweise wird die Option mit dem höchsten Nutzen pro Minute hinzugefügt: neue Übung (2 Sätze + Rüstzeit/Aufwärmen) oder ein weiterer Satz (max. 4 pro Übung, 5 nur bei Seitheben und Waden – kleine, wenig ermüdende Muskeln; in Kurzeinheiten bis 50 min max. 4, und bei nur einem Termin in Sicht („Ganzkörper“ breit) max. 3 pro Übung, damit mehr Muskeln drankommen). Ein 4./5. Satz nur bei Top-2-Priorität oder wenn dem Muskel im 7-Tage-Fenster sonst Sätze fehlen. Nach harten Sätzen kannst du jede Übung mit einem Tipp beenden („Übung fertig“ bzw. im Fokusmodus „Übung hier beenden“) – der Plan rechnet mit den tatsächlich gemachten Sätzen. Der Nutzen eines Satzes ist die Summe der Muskelbeiträge × abnehmender Grenznutzen; Belastung ermüdeter Synergisten zieht Punkte ab. Bonus für Dehnungsbetonung, Favoriten und Übungen mit Historie, Malus für dieselbe Übung < 36 h. Max. 9 Übungen, max. 2 pro Zielmuskel.',
  },
  {
    title: '5. Simulation der Folgetage',
    body: 'Jede geplante Einheit wird als virtueller Reiz in das Ermüdungsmodell eingetragen, bevor der nächste Tag geplant wird. Deshalb überschneiden sich aufeinanderfolgende Tage kaum. Wird ein Tag verpasst, existiert dieser Reiz nie – der Plan wird beim nächsten Öffnen aus der echten Historie neu berechnet.',
  },
  {
    title: '6. Tagesform',
    body: 'Check-in-Bereitschaft < 45: Zeitbudget ×0,75 und +1 RIR; < 60: ×0,9. Ohne Check-in wird normal geplant.',
  },
  {
    title: '7. Lernt mit dir: Volumen & Tempo',
    body: 'Einmal pro Woche prüft die App je Muskel die Kraftentwicklung (e1RM aus tatsächlichen Wdh.) der letzten 4 Wochen: Fortschritt ≥ +1,5 % → Volumen bleibt; Stagnation bei guter Erholung und ohne andere erkennbare Ursache → Wochenziel +10 %; Leistung ≤ −2 % oder häufig starker Muskelkater → −15 % (Grenzen ±30 %; alle Schwellen sind Modellannahmen). Nach jedem Training wird die tatsächliche mit der geplanten Dauer verglichen (gleitender Mittelwert) – dadurch passen Pläne für eine bestimmte Zeit zu deinem echten Tempo.',
  },
  {
    title: '8. Prioritäten',
    body: 'Neue Profile starten mit gleich wichtigen Muskelgruppen – persönliche Schwerpunkte setzt du selbst im Profil (Reihenfolge per Pfeil, „=“ für gleich wichtig wie darüber). Gleich wichtige Gruppen teilen sich einen Rang (Mittelwert ihrer Positionen), dadurch bleibt das Gesamtvolumen gleich und nur die Verteilung ändert sich. Änderungen gelten sofort für künftige Pläne; absolvierte Trainings und deren Bewertung bleiben unverändert. Bei wenig Zeit oder 1×/Woche sorgt die Grundabdeckung dafür, dass niedrig priorisierte Muskeln nicht ganz herausfallen.',
  },
  {
    title: '9. Trainingsstil & Rekorde',
    body: 'Stil je Übung aus bestätigten RIR-Angaben (siehe „Nähe zum Muskelversagen“). Rekorde zählen nur tatsächliche Leistung: neues Höchstgewicht, mehr Wiederholungen als je zuvor bei diesem oder einem schwereren Gewicht (bei jedem Gewicht möglich) oder höhere aus den geschafften Wdh. berechnete Maximalkraft. Eine RIR-Schätzung allein ist kein Rekord. Ein Wiederholungsziel ist eine Hilfe zur Gewichtswahl: schaffst du deutlich mehr (z. B. 14 Wdh. bei 10–12), wird gesteigert.',
  },
  {
    title: '10. Daten, Offline & Geräte-Sync',
    body: 'Alles wird zuerst lokal gespeichert (auch laufendes Training und Pausentimer, mit absoluter Endzeit – übersteht Neustart, Sperre und Hintergrund). Der optionale Sync führt pro Datensatz zusammen: Trainings, Sätze, Körperdaten, Aktivitäten und Mahlzeiten per ID, Gelöschtes bleibt über Löschmarkierungen gelöscht, gleiche Einheiten auf zwei Geräten werden Satz für Satz vereint, höchstens ein Training läuft. Nur Einstellungen folgen dem neueren Gesamtstand. Hochgeladen wird mit optimistischer Sperre (kein Gerät überschreibt ein anderes); fehlgeschlagene Uploads werden beim Zurückkehren in die App, bei wiederhergestellter Verbindung und mit wachsendem Abstand erneut versucht. Daten eines anderen Kontos werden nie automatisch zusammengeführt.',
  },
];
