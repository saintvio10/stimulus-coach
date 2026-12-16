# Manueller Abnahmetest: Speichern und Synchronisation auf zwei echten Geräten

Dieser Test prüft, was automatisiert nicht prüfbar ist: echtes iPhone mit installierter Home-Bildschirm-App (PWA),
echte Supabase-Anmeldung, echtes Netz, zwei physische Geräte. Er ersetzt keine automatisierten Tests, sondern ergänzt sie.

## 0. Sicherheitsregeln (vor allem anderen)

1. **Nie mit dem echten Konto und nie mit echten Trainingsdaten.** Einen eigenen Supabase-Testbestand verwenden:
   - bevorzugt ein **separates Supabase-Projekt** „stimulus-test“ (kostenloser Plan genügt), eingerichtet wie in
     `docs/supabase-testprojekt.md` beschrieben (Tabelle, RLS-Regel und Löschschutz-Trigger aus Profil → Synchronisation);
   - sonst mindestens ein **separates Testkonto** (eigene E-Mail-Adresse). RLS trennt Konten vollständig
     (geprüft mit PostgreSQL, Abschnitt 11.3 des Prüfberichts), Option „Auf allen Geräten löschen“ betrifft nur das
     angemeldete Konto.
2. **Die produktive Home-Bildschirm-App nicht benutzen.** Gespeicherte Daten gehören zum Ursprung (Domain). Eine zweite
   Seite unter derselben Domain (z. B. `…github.io/andere-app`) teilt sich den Speicher und ist daher **nicht** getrennt.
   Für den Test eine eigene Installation von einem **anderen Ursprung** verwenden (z. B. eine Test-Bereitstellung unter
   einer anderen Domain) oder einen nachweislich getrennten Speicher wie in Abschnitt 0a (Safari-Tab auf dem iPhone,
   eigenes Browserprofil auf B). Zusätzlich gilt: Test erst durchführen, nachdem die produktive App gesichert wurde
   (Profil → Backup exportieren, Datei außerhalb des Geräts ablegen).
3. **Vorher und nachher prüfen:** In der produktiven App Anzahl der Trainings und das letzte Training notieren. Nach dem
   Test erneut prüfen – beides muss unverändert sein.

Geräte: **A** = iPhone, App über Safari → Teilen → „Zum Home-Bildschirm“ installiert und von dort gestartet.
**B** = zweites Gerät (Mac/PC mit Chrome oder Safari, oder ein zweites Mobilgerät).

Für jeden Schritt notieren: Datum/Uhrzeit, Ergebnis (bestanden / nicht bestanden / nicht durchführbar), Auffälligkeiten.

## 0a. Getrennte Testinstallation – Schritt für Schritt

Ziel: Auf beiden Geräten läuft die App mit **leerem eigenem Speicher** und ist mit dem **Testprojekt** verbunden.
Die produktive Home-Bildschirm-App bleibt unberührt.

**Vorbereitung (einmalig)**
1. Testprojekt nach `docs/supabase-testprojekt.md` anlegen (Schritte 1–3). Für den manuellen Test brauchst du nur die
   Project URL und den „anon public“-Schlüssel aus Settings → API. Beides trägst du direkt in der Test-App ein.
2. In der produktiven App: Profil → Backup exportieren, Datei in iCloud Drive/Dateien oder per Mail außerhalb ablegen.
   Anzahl der Trainings und Datum des letzten Trainings notieren (Prüfwert für 6.8).

**Gerät A (iPhone)**
1. Die App-Adresse in **Safari** öffnen (nicht über das Home-Bildschirm-Symbol). Auf dem iPhone haben
   Home-Bildschirm-Apps einen eigenen Speicher, getrennt von Safari.
2. **Kontrolle:** Die App muss mit der Ersteinrichtung starten. Siehst du deine eigenen Trainings, ist der Speicher
   **nicht** getrennt → abbrechen, nichts löschen, Test auf einem anderen Gerät oder Browser durchführen.
3. Ersteinrichtung durchlaufen. Profil → Synchronisation: URL und „anon public“-Schlüssel des **Testprojekts**
   eintragen, ein Testkonto registrieren (z. B. eine Zweitadresse; im Testprojekt ist keine E-Mail-Bestätigung nötig).
4. Für die Abschnitte 2 und 4 (Beenden aus dem App-Umschalter): Safari-Tab bzw. Safari selbst aus dem App-Umschalter
   wischen. Die installierte Home-Bildschirm-Variante prüfst du erst, wenn alle Tests bestanden sind, und dann mit der
   produktiven App nur lesend (6.8).

**Gerät B (Mac/PC oder zweites Mobilgerät)**
1. Chrome: neues **Profil** anlegen (Profilsymbol → Hinzufügen) – nicht das Gastfenster, weil dessen Speicher beim
   Schließen verschwindet. Safari auf dem Mac: nur verwenden, wenn du die App dort sonst nicht nutzt.
2. App-Adresse öffnen, **Kontrolle** wie bei A (Ersteinrichtung muss erscheinen).
3. Profil → Synchronisation: dieselbe URL und denselben Schlüssel des Testprojekts, mit **demselben** Testkonto anmelden.

**Nach dem Test:** In der Test-Installation Profil → „Daten löschen …“ → „Nur auf diesem Gerät“. Im Testprojekt
unter Authentication → Users die Testkonten löschen. Die produktive App nach 6.8 prüfen.

## 1. Einrichtung

| Nr. | Schritt | Erwartet |
|---|---|---|
| 1.1 | A: Test-App starten, Einrichtung abschließen, Synchronisation mit dem Test-Projekt/-Konto einrichten und anmelden | Profil → Synchronisation zeigt „Lokal gespeichert · Cloud: synchronisiert …“ |
| 1.2 | A: Trainingstage auf 4, Dauer auf 75 min stellen | wird übernommen |
| 1.3 | B: Test-App öffnen (frisch), Einrichtung durchlaufen, mit demselben Testkonto anmelden | B übernimmt 4 Tage / 75 min, **nicht** die Standardwerte von B (Befund N3) |
| 1.4 | A: App neu starten | weiterhin 4 Tage / 75 min |

## 2. Sofortiges Schließen und Absturz (N2)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 2.1 | A: Training starten, einen Satz abhaken, **sofort** im App-Umschalter nach oben wegwischen | – |
| 2.2 | A: App neu öffnen | Satz abgehakt, Werte unverändert |
| 2.3 | A: Satz korrigieren (Wdh. ändern), Telefon sofort sperren, 1 min warten, entsperren | Korrektur vorhanden |
| 2.4 | A: Gerät neu starten (Ausschalten), App öffnen | letzter Stand vorhanden |
| 2.5 | A: Erster Start nach dem Update auf die neue Speicherung (Einzeldatensätze): vorher Anzahl der Trainings notieren, App öffnen, 10 s warten, aus dem App-Umschalter beenden, erneut öffnen | Anzahl der Trainings und letztes Training unverändert (einmalige Umstellung des Speicherformats) |
| 2.6 | A mit langer Historie (6a.1): Satz abhaken, **sofort** wegwischen, neu öffnen | Satz abgehakt – auch wenn die Historie größer ist als der Sofortspeicher (Prüfbericht 14) |

## 3. Offline und Status (P1-2)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 3.1 | A: Flugmodus an, zwei Sätze abhaken | keine Warnung; Profil → Synchronisation: „Lokal gespeichert · Cloud: offline – lokal gespeichert, Abgleich folgt“ (nicht „Nicht angemeldet“, nicht „synchronisiert“) |
| 3.2 | A: Flugmodus aus, App in den Vordergrund | nach kurzer Zeit „synchronisiert“ |
| 3.3 | B: neu laden | beide Sätze auf B sichtbar |
| 3.4 | Supabase-Dashboard (Testprojekt): Sitzungen des Testkontos widerrufen bzw. Passwort ändern; danach auf A etwas ändern | Hinweis „Anmeldung abgelaufen“ mit Weg zur Anmeldung (Statuszeile: „Cloud: Anmeldung abgelaufen – bitte neu anmelden“); lokale Änderung bleibt erhalten; nach erneuter Anmeldung synchronisiert |

## 4. Mehrere Tabs und Hintergrund (P1-1)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 4.1 | B: App in zwei Tabs öffnen | älterer Tab zeigt „In einem anderen Tab geöffnet“ mit „Hier weiterarbeiten“; neuer Tab arbeitet normal |
| 4.2 | B: im älteren Tab „Hier weiterarbeiten“ | dieser Tab übernimmt, der andere zeigt den Hinweis; keine Eingabe geht verloren |
| 4.3 | B: übernehmenden Tab schließen, im verbliebenen „Hier weiterarbeiten“ | arbeitet normal (Sperre nicht hängen geblieben) |
| 4.4 | A: App 30 min im Hintergrund lassen, dann öffnen und einen Satz abhaken | kein Hinweis „anderer Tab“, Satz gespeichert |
| 4.5 | A: dieselbe Seite zusätzlich in Safari (nicht installiert) öffnen | auf dem iPhone ist das ein **getrennter Speicher** – Safari zeigt eigene Daten, kein Konflikt mit der App |

## 5. Löschen, Rückgängig, lange offline (P1-3, P1-4)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 5.1 | A: Training im Verlauf löschen, sofort „Rückgängig“ | Training wieder da; nach Abgleich auch auf B |
| 5.2 | A: Training löschen (ohne Rückgängig), abgleichen. B war vorher **mindestens einen Tag** im Flugmodus/geschlossen, dann online | Training bleibt auf beiden Geräten gelöscht |
| 5.3 | A und B: am selben vergangenen Tag je ein Training mit identischen Übungen und Werten nachtragen, abgleichen | **beide** Trainings bleiben erhalten (keine automatische Duplikatlöschung); ein sichtbares Doppel ist gewollt und kann von Hand gelöscht werden |
| 5.4 | A und B offline: auf beiden ein Training starten (noch nichts abhaken), online gehen | ein Training aktiv; das andere liegt mit seinen Werten im Papierkorb (Profil → Erweitert → Papierkorb) |

## 5a. Feldgenauer Abgleich (12.5)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 5a.1 | A und B: dasselbe Training geöffnet (abgeglichen). B Flugmodus an. A: Notiz an der Übung. B: Gewicht eines noch offenen Satzes ändern. B Flugmodus aus, beide abgleichen | Notiz von A **und** Gewicht von B auf beiden Geräten |
| 5a.2 | Erledigten Satz: auf A Wdh. korrigieren, auf B (offline) eine Satznotiz eintragen, dann abgleichen | Korrektur von A **und** Notiz von B erhalten |
| 5a.3 | Derselbe Satz: A hakt 100 kg × 5 ab; B (offline, sah den Satz offen) ändert das geplante Gewicht auf 80 kg, dann abgleichen | erledigter Satz bleibt 100 × 5 – nie eine Mischung wie 100 × 10 |
| 5a.4 | A tauscht eine Übung (noch nichts abgehakt); B (offline) hakt einen Satz der alten Übung ab, dann abgleichen | der abgehakte Satz bleibt bei der **alten** Übung, die neue Übung ist zusätzlich vorhanden |
| 5a.5 | Beide ändern dieselbe Notiz | die zuletzt geänderte gilt auf beiden Geräten |

## 6. Daten löschen (P1-5)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 6.1 | B: Profil → „Daten löschen …“ → „Nur auf diesem Gerät“ | B leer, abgemeldet; A und Cloud unverändert; B lädt nach Neustart **nichts** automatisch |
| 6.2 | B: bewusst wieder mit dem Testkonto anmelden | Daten aus der Cloud kommen zurück |
| 6.3 | A: Flugmodus an, „Auf allen Geräten“ wählen | Option nicht ausführbar bzw. klare Fehlermeldung; **nichts** gelöscht |
| 6.4 | B: Flugmodus an (B hat Daten) | – |
| 6.5 | A: online, „Auf allen Geräten“: Backup-Angebot annehmen, „LÖSCHEN“ eintippen | Erfolg erst nach Bestätigung durch den Server; A leer, Testkonto-Daten im Dashboard leer |
| 6.6 | B: Flugmodus aus, App öffnen | Hinweis „Auf einem anderen Gerät wurden alle Daten gelöscht.“ mit „Sichern“/„Verwerfen“; Cloud bleibt leer (B lädt nichts wieder hoch) |
| 6.7 | Nur mit eingerichtetem Löschschutz-Trigger: B mit einer **älteren App-Version** (falls verfügbar) nach 6.5 abgleichen lassen | Server bleibt leer (Upload wird abgewiesen) |
| 6.8 | Produktive App öffnen | Anzahl Trainings und letztes Training wie unter 0.3 notiert |

## 6a. Flüssige Eingabe mit großer Historie

| Nr. | Schritt | Erwartet |
|---|---|---|
| 6a.1 | A (Test-Installation): eine Sicherungsdatei mit langer Historie importieren (z. B. eine Kopie deines Backups – nur in der Test-Installation), Training starten, mehrere Sätze schnell hintereinander abhaken | kein Haken geht verloren, nach Neustart alle vorhanden; jeder Haken reagiert ohne spürbare Verzögerung (Messung Prüfbericht 14) |
| 6a.2 | A: App kalt starten (aus dem App-Umschalter beenden, neu öffnen), Zeit bis zur bedienbaren Startseite stoppen | notieren (Vergleichswert zu Prüfbericht 14) |

## 7. Nicht manuell sinnvoll prüfbar

- Speicher voll (LocalStorage/IndexedDB): auf dem iPhone praktisch nicht gezielt herbeizuführen; automatisiert geprüft.
- Uhrzeitabweichungen zwischen Geräten: automatisiert geprüft (Prüfbericht 11.2, C1–C4).
- Mehrere Tabs ohne Web Locks/BroadcastChannel, eingefrorene Tabs mit ausstehendem Schreibvorgang: automatisiert im Browser
  geprüft (Prüfbericht Abschnitt 13); auf dem iPhone ist die installierte App eine einzelne Instanz.
- Safari/WebKit: in der Prüfumgebung nicht verfügbar – deshalb sind die Abschnitte 2, 4 und 6a auf dem iPhone besonders wichtig.
