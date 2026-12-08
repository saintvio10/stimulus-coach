# Audit: Übungen, Wiederholungs- und Progressionslogik

Stand: Dezember 2026. Diese Datei dokumentiert die Prüfung aller 49 Übungen und aller Algorithmen, die Wiederholungsziele,
Gewichte, RIR und Pausen festlegen oder dynamisch verändern, sowie die daraufhin umgesetzten Änderungen.
**Trainingshistorien werden nicht verändert:** Alle Änderungen betreffen nur Empfehlungen; gespeicherte Sätze bleiben
unverändert (automatisch geprüft, Testfall K).

## 1. Auslöser: Seitheben mit Kurzhanteln „12–23“

Letzte Einheit (Backup 30.11.): 8 kg × 12 (MV) · 7 × 13 · 7 × 10 · 6 × 13 · 6 × 11, Bewertung „zu schwer“.

| | Vorher | Nachher |
|---|---|---|
| Arbeitsgewicht | 7 kg (häufigstes; 8-kg-Satz ignoriert) | 7 kg – **8 kg × 12 (MV) fließt in die Leistungsschätzung ein** |
| Bereich | **12–23**: 20 + 2 (Sprung 7 → 8 kg = +14 %) + 1 („zu schwer“) | **12–20** (8 kg passt in den Bereich, keine Erweiterung nötig) |
| Steigerung | erst wenn **alle Sätze 23** Wdh. erreichen | wenn der **1. Satz bei 7 kg ~20 Wdh.** (1 RIR) schafft → mit 8 kg voraussichtlich ≥ 12 |
| Empfehlung | **6 kg** (Schnitt bei 7 kg unter 12 + „zu schwer“) | **7 kg halten**, Ziel ~18 im 1. Satz |

## 2. Befunde zur dynamischen Logik

| Frage | Befund (vorher) | Änderung |
|---|---|---|
| Werden Bereiche durch große Gewichtssprünge unnötig erweitert? | Ja. Pauschal +2 Wdh. ab > 12 % Sprung, zusätzlich +1 je Feedback/Ablehnung, Effekte addiert (z. B. 20 → 23). | Erweiterung nur, wenn selbst das obere Ende für die nächste Stufe nicht reicht, und nur so weit wie rechnerisch nötig (4 → 5 kg: 12–23; 7 → 8 kg: keine). Feedback erweitert den Bereich nie. |
| Werden Gewichte reduziert, obwohl höhere bereits effektiv bewältigt wurden? | Ja. Bei gemischten Gewichten zählte nur das häufigste; ein schwererer Satz im Bereich wurde ignoriert, „zu schwer“ + Schnitt unter dem Bereich → sofort −1 Stufe. | Leistung = bester Satz der Einheit (inkl. Reserve). Gesenkt wird nur, wenn du voraussichtlich auch frisch unter dem Bereich bleibst. Zwei vorherige Einheiten stützen den Wert (97 %, ≤ 6 Wochen). |
| Sind die Voraussetzungen für Steigerungen unnötig streng? | Ja. „Alle Sätze ≥ obere Grenze“ widerspricht dem normalen Wiederholungsabfall bei 0–2 RIR. In einer Monatssimulation mit steigender Leistung bot die alte Logik **0** Steigerungen an. | Steigern, sobald der 1. Satz mit der nächsten Stufe voraussichtlich das untere Ende erreicht (klassische doppelte Progression ohne „alle Sätze“-Hürde). Monatssimulation: **6** Steigerungen, gleich viele Reduktionen. |
| Werden Zielwiederholungen der restlichen Sätze an die tatsächliche Leistung angepasst? | Nein. Ziele standen vorab fest („letztes Mal +1“ bzw. Richtwert −1 je Satz). | Nach jedem Satz neu: aus der heutigen Leistung des vorigen Satzes (inkl. Reserve, umgerechnet auf das Gewicht des nächsten Satzes) minus normalem Abfall. |
| Werden Tagesschwankungen und Ermüdung berücksichtigt? | Teilweise (Check-in, schweres Aufwärmen). Ein einzelner schwacher Tag konnte dennoch eine Reduktion auslösen. | Stütze aus den Vor-Einheiten verhindert Reduktion nach einem Ausreißer. Steigerungen hängen nur an der letzten Einheit (kein Steigern „auf Kredit“ nach einem schwachen Tag). |
| Sind Wiederholungsziele mit dem RIR vereinbar? | Nein. „Letztes Mal +1“ auch dann, wenn letztes Mal bis zum Versagen trainiert wurde und heute 1 RIR gefordert ist. | Ziel = letztes Mal + (damalige Reserve − Ziel-RIR + 1), begrenzt auf 0–3. Damals MV, heute 1 RIR → gleiche Wdh.; damals 3 RIR → +3. |
| Feedback „zu schwer/zu leicht“, Ablehnungen | Verschoben die Bereichsgrenze. | Verschieben nur den Zeitpunkt der Steigerung (je ~1 Wdh., max. 2). „Zu leicht“ ohne bestätigten RIR rechnet mit 1 Wdh. mehr Reserve. |
| Mehr als eine Stufe auf einmal? | Nie (auch wenn schwerer bereits geschafft). | Normal eine Stufe; mehr nur, wenn das schwerere Gewicht in den letzten zwei Einheiten schon im Bereich geschafft wurde. |
| Ausreißer-Sätze weit außerhalb des Bereichs | e1RM aus z. B. 5 Wdh. wurde auf 12–20 Wdh. hochgerechnet. | Sätze weit außerhalb (unter Untergrenze −3 bzw. über Obergrenze +8) zählen nur, wenn es keine passenderen gibt. |
| Pausen | Ohne Gym teils 60 s (auch bei Mehrgelenksübungen). | Ohne Gym mind. 90 s (Isolation) bzw. 120 s (Mehrgelenk). Gym-Pausen und gelernte Pausen unverändert. |
| Live-Anpassung während der Einheit, Stagnation/Deload, Versagensstil | geprüft | unverändert. Sie arbeiten bereits gewichtsbereinigt, ignorieren schwache Tage bei Stagnation und bestrafen Versagenstraining nicht. |

## 3. Was belegt ist und was Modellannahme

**Belegt (Studien):**
- Muskelaufbau ist über einen breiten Lastbereich ähnlich (grob ~5–30 Wdh.), wenn Sätze nah ans Versagen gehen (Schoenfeld 2017, Lopez 2021). Es gibt keinen biologisch optimalen Bereich je Übung.
- Wiederholungs- und Lastprogression führten zu ähnlicher Hypertrophie (Plotkin 2022).
- Wie viele Wdh. bei einem bestimmten Anteil des Maximums möglich sind, hängt stark von der Übung ab und streut zwischen Personen (Nuzzo 2024). Allgemeine Tabellen eignen sich deshalb nicht für individuelle Vorgaben.
- Nähe zum Versagen: Hypertrophie nimmt tendenziell zu, je näher am Versagen, mit großer Unsicherheit (Robinson 2024). Versagen und 1–2 RIR wachsen ähnlich, Versagen erzeugt mehr Ermüdung (Refalo 2023/2024).
- RIR-Schätzungen liegen im Mittel ~1 Wdh. daneben, meist wird die Reserve unterschätzt (Halperin 2022).
- Tagesform: Maximalkraft-Tests schwanken typischerweise ~4 % (Grgic 2020).
- Pausen: kleiner Vorteil über 60 s; über ~90 s kein sicherer Unterschied mehr (Singer 2024). 3 min schlugen 1 min bei Grundübungen (Schoenfeld 2016).

**Praxisorientiert / Modellannahmen der App (bewusst als solche gekennzeichnet):**
- Konkrete Bereiche je Übung (Korridore für Technik, Gewichtsstufen, Ermüdung).
- Leistungsschätzung Gewicht × (1 + (Wdh. + RIR)/30) (Epley), nur für nah beieinander liegende Gewichte.
- Satzabfall ~8 % je Folgesatz (mind. 1 Wdh.).
- 97-%-Stütze aus den Vor-Einheiten (orientiert an ~4 % Tagesschwankung).
- Unbestätigter RIR gilt als „Ziel-RIR eingehalten“.

## 4. Alle Übungen

Bewertet wurden Bereich, Ziel-RIR und Pause je Übung, getrennt nach Mehrgelenk/Isolation und Maschine/Kabel/Freihantel/Körpergewicht. Die Gym-Standardbereiche entsprechen der Evidenz (breiter wirksamer Bereich) und praktischen Kriterien und bleiben unverändert. Geändert wurden nur zu kurze Pausen ohne Gym. Selbst angepasste Werte im Profil bleiben erhalten.

| Übung | Gerät | Typ | Wdh. | RIR | Pause | Einordnung | Ergebnis |
|---|---|---|---|---|---|---|---|
| Preacher Curls | Maschine | Isolation | 8–12 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Hammer Curls | Kurzhantel | Isolation | 8–12 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Bayesian Cable Curls | Kabel | Isolation | 10–15 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Kurzhantel-Curls | Kurzhantel | Isolation | 8–12 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Überkopf-Trizepsstrecken am Kabel | Kabel | Isolation | 10–15 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Trizepsdrücken am Kabel | Kabel | Isolation | 10–15 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Dip-Maschine | Maschine | Mehrgelenk | 8–12 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Schrägbank-Brustpresse | Maschine | Mehrgelenk | 6–10 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Horizontale Brustpresse | Maschine | Mehrgelenk | 6–10 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Butterfly | Maschine | Isolation | 10–15 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Latzug breit (Selection 900) | Maschine | Mehrgelenk | 8–12 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Latzug breit an der Stange (Selection 700) | Kabel | Mehrgelenk | 8–12 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Brustgestütztes Rudern | Maschine | Mehrgelenk | 8–12 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Enges Kabelrudern | Kabel | Mehrgelenk | 8–12 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Seitheben am Kabel | Kabel | Isolation | 12–20 | 1 | 90 s | kleiner Muskel, kleine Lasten → Sprünge relativ groß (1 kg = 10–25 %) → 12–20 | passt |
| Seitheben mit Kurzhanteln | Kurzhantel | Isolation | 12–20 | 1 | 90 s | kleiner Muskel, kleine Lasten → Sprünge relativ groß (1 kg = 10–25 %) → 12–20 | passt |
| Reverse Cable Flys | Kabel | Isolation | 12–20 | 1 | 90 s | kleiner Muskel, kleine Lasten → Sprünge relativ groß (1 kg = 10–25 %) → 12–20 | passt |
| Schulterpresse | Maschine | Mehrgelenk | 6–10 | 1 | 180 s | geführt, Versagen technisch unkritisch → 1 RIR; Bereich fasst Stufen von 5–10 % | passt |
| Beinpresse | Scheiben | Mehrgelenk | 8–12 | 2 | 180 s | schwere freie/axiale Last, hohe Gesamtermüdung → 2 RIR, 3 min | passt |
| Sitzender Beinbeuger | Maschine | Isolation | 8–12 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Beinstrecker | Maschine | Isolation | 10–15 | 1 | 120 s | Isolation, geringe Gesamtermüdung → 1 RIR (MV möglich), 2 min | passt |
| Rumänisches Kreuzheben | Langhantel | Mehrgelenk | 6–10 | 2 | 180 s | schwere freie/axiale Last, hohe Gesamtermüdung → 2 RIR, 3 min | passt |
| Wadenheben | Maschine | Isolation | 10–15 | 1 | 90 s | kleiner Muskel, wenig systemische Ermüdung → 90 s | passt |
| Cable Crunches | Kabel | Isolation | 10–15 | 1 | 90 s | kleiner Muskel, wenig systemische Ermüdung → 90 s | passt |
| Bauchmaschine | Maschine | Isolation | 10–15 | 1 | 90 s | kleiner Muskel, wenig systemische Ermüdung → 90 s | passt |
| Reverse Butterfly | Maschine | Isolation | 12–20 | 1 | 90 s | kleiner Muskel, kleine Lasten → Sprünge relativ groß (1 kg = 10–25 %) → 12–20 | passt |
| Liegestütze (ohne Gym) | Körpergewicht | Mehrgelenk | 10–30 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Breite Liegestütze (tief, z. B. zwischen Stühlen) (ohne Gym) | Körpergewicht | Mehrgelenk | 10–30 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Liegestütze, Füße erhöht (ohne Gym) | Körpergewicht | Mehrgelenk | 8–25 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Enge Liegestütze (Trizeps) (ohne Gym) | Körpergewicht | Mehrgelenk | 8–25 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Dips an Stuhl/Bank (ohne Gym) | Körpergewicht | Mehrgelenk | 10–25 | 1 | 90 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Pike-Liegestütze (Schulter) (ohne Gym) | Körpergewicht | Mehrgelenk | 6–20 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Klimmzüge (Stange/Spielplatz) (ohne Gym) | Körpergewicht | Mehrgelenk | 5–15 | 1 | 150 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Rudern unter Tisch/Stange (ohne Gym) | Körpergewicht | Mehrgelenk | 8–25 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Bulgarische Split Squats (ohne Gym) | Körpergewicht | Mehrgelenk | 8–20 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Ausfallschritte (ohne Gym) | Körpergewicht | Mehrgelenk | 10–25 | 1 | 120 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | Pause 90 → 120 s |
| Einbeiniger Hip Thrust (Sofa/Bett) (ohne Gym) | Körpergewicht | Isolation | 10–25 | 1 | 90 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | passt |
| Nordic Curls (Füße fixiert) (ohne Gym) | Körpergewicht | Isolation | 3–10 | 1 | 120 s | sehr schwere Exzentrik → niedriger Bereich sinnvoll | passt |
| Einbeiniges Wadenheben (Treppe) (ohne Gym) | Körpergewicht | Isolation | 10–25 | 1 | 90 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | Pause 60 → 90 s |
| Beinheben liegend (ohne Gym) | Körpergewicht | Isolation | 10–25 | 1 | 90 s | feste Last → Progression über Wdh.; bis ~25–30 Wdh. nah am Versagen wirksam | Pause 60 → 90 s |
| Bizeps-Curls einarmig (Hantel) (ohne Gym) | Kurzhantel | Isolation | 8–20 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 90 s |
| Hammer-Curls einarmig (Hantel) (ohne Gym) | Kurzhantel | Isolation | 8–20 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 90 s |
| Trizeps über Kopf einarmig (Hantel) (ohne Gym) | Kurzhantel | Isolation | 10–20 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 90 s |
| Seitheben (2 Flaschen) (ohne Gym) | Kurzhantel | Isolation | 12–30 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | passt |
| Seitheben einarmig (Hantel) (ohne Gym) | Kurzhantel | Isolation | 10–25 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 90 s |
| Einarmiges Rudern (Hantel) (ohne Gym) | Kurzhantel | Mehrgelenk | 8–20 | 1 | 120 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 120 s |
| Reverse Flys vorgebeugt (2 Flaschen) (ohne Gym) | Kurzhantel | Isolation | 12–30 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 90 s |
| Goblet Squats (Hantel) (ohne Gym) | Kurzhantel | Mehrgelenk | 10–25 | 1 | 90 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | passt |
| Einbeiniges Rumänisches Kreuzheben (Hantel) (ohne Gym) | Kurzhantel | Mehrgelenk | 8–20 | 1 | 120 s | feste Hantel/Flaschen, große Sprünge → breiter Bereich | Pause 60 → 120 s |

## 5. Tests mit realistischen Verläufen

`scripts/progression-audit-test.ts`, alle bestanden:
- **A:** dein Seitheben-Fall
- **B:** kleine Sprünge (7 → 8 kg)
- **C:** großer Sprung (4 → 5 kg, Bereich nur bis 23)
- **D:** Maschine mit 5-kg-Stufen
- **E:** schwacher Tag vs. echter Rückschritt
- **F:** höchstens eine Stufe, außer schon geschafft
- **G:** Ziel-Wdh. passend zum RIR
- **H:** Satzziele folgen der heutigen Leistung
- **I:** realistischer Abfall
- **J:** Simulation mit 24 Einheiten für 6 Übungstypen (Leistung +0,8 %/Einheit, Tagesform ±3 %). Der 1. Satz lag in 92–100 % der Einheiten im Bereich, 1–5 Steigerungen, höchstens 1 Reduktion, Bereich nie über 25.
- **K:** Historie bleibt unverändert
- **L:** Körpergewicht

Außerdem bestanden:
- alle bisherigen Tests
- 2.361 Szenario-Prüfungen
- 726 Prüfungen mit deinem echten Export
- Monatssimulation

## 6. Quellen

- Schoenfeld BJ et al. (2017). Strength and hypertrophy adaptations between low- vs. high-load resistance training: a systematic review and meta-analysis. J Strength Cond Res 31(12).
- Lopez P et al. (2021). Resistance training load effects on muscle hypertrophy and strength gain: systematic review and network meta-analysis. Med Sci Sports Exerc 53(6).
- Plotkin D et al. (2022). Progressive overload without progressing load? PeerJ 10:e14142. https://peerj.com/articles/14142
- Nuzzo JL et al. (2024). Maximal number of repetitions at percentages of the one repetition maximum. Sports Med 54:303–321. https://pmc.ncbi.nlm.nih.gov/articles/PMC10933212/
- Robinson ZP et al. (2024). Exploring the dose–response relationship between estimated resistance training proximity to failure, strength gain, and muscle hypertrophy. Sports Med 54(9).
- Refalo MC et al. (2023). Influence of resistance training proximity-to-failure on skeletal muscle hypertrophy. Sports Med 53. https://pubmed.ncbi.nlm.nih.gov/36334240/
- Refalo MC et al. (2024). Similar muscle hypertrophy following eight weeks of resistance training to momentary muscular failure or with repetitions-in-reserve in resistance-trained individuals. J Sports Sci. https://pubmed.ncbi.nlm.nih.gov/38393985/
- Halperin I et al. (2022). Accuracy in predicting repetitions to task failure in resistance exercise. Sports Med 52. https://pubmed.ncbi.nlm.nih.gov/34542869/
- Grgic J et al. (2020). Test–retest reliability of the one-repetition maximum (1RM) strength assessment. Sports Med Open 6:31. https://pubmed.ncbi.nlm.nih.gov/32681399/
- Singer A et al. (2024). Give it a rest: inter-set rest interval duration and muscle hypertrophy, Bayesian meta-analysis. Front Sports Act Living 6. https://www.frontiersin.org/articles/10.3389/fspor.2024.1429789/full
- Schoenfeld BJ et al. (2016). Longer interset rest periods enhance muscle strength and hypertrophy in resistance-trained men. J Strength Cond Res 30(7).
