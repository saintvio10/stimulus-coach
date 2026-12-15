# Manueller Abnahmetest: Speichern und Synchronisation auf zwei echten Geräten

Dieser Test prüft, was automatisiert nicht prüfbar ist: echtes iPhone mit installierter Home-Bildschirm-App (PWA),
echte Supabase-Anmeldung, echtes Netz, zwei physische Geräte. Er ersetzt keine automatisierten Tests, sondern ergänzt sie.

## 0. Sicherheitsregeln (vor allem anderen)

1. **Nie mit dem echten Konto und nie mit echten Trainingsdaten.** Einen eigenen Supabase-Testbestand verwenden:
   - bevorzugt ein **separates Supabase-Projekt** „stimulus-test“ (kostenloser Plan genügt) mit derselben Tabelle und
     RLS-Regel wie in der App (Profil → Synchronisation → Einrichtung);
   - sonst mindestens ein **separates Testkonto** (eigene E-Mail-Adresse). RLS trennt Konten vollständig
     (geprüft mit PostgreSQL, Abschnitt 11.3 des Prüfberichts), Option „Auf allen Geräten löschen“ betrifft nur das
     angemeldete Konto.
2. **Die produktive Home-Bildschirm-App nicht benutzen.** Gespeicherte Daten gehören zum Ursprung (Domain). Eine zweite
   Seite unter derselben Domain (z. B. `…github.io/andere-app`) teilt sich den Speicher und ist daher **nicht** getrennt.
   Für den Test eine eigene Installation von einem **anderen Ursprung** verwenden (z. B. eine Test-Bereitstellung unter
   einer anderen Domain). Wo das nicht möglich ist: Test erst durchführen, nachdem die produktive App gesichert wurde
   (Profil → Backup exportieren, Datei außerhalb des Geräts ablegen).
3. **Vorher und nachher prüfen:** In der produktiven App Anzahl der Trainings und das letzte Training notieren. Nach dem
   Test erneut prüfen – beides muss unverändert sein.

Geräte: **A** = iPhone, App über Safari → Teilen → „Zum Home-Bildschirm“ installiert und von dort gestartet.
**B** = zweites Gerät (Mac/PC mit Chrome oder Safari, oder ein zweites Mobilgerät).

Für jeden Schritt notieren: Datum/Uhrzeit, Ergebnis (bestanden / nicht bestanden / nicht durchführbar), Auffälligkeiten.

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

## 6. Daten löschen (P1-5)

| Nr. | Schritt | Erwartet |
|---|---|---|
| 6.1 | B: Profil → „Daten löschen …“ → „Nur auf diesem Gerät“ | B leer, abgemeldet; A und Cloud unverändert; B lädt nach Neustart **nichts** automatisch |
| 6.2 | B: bewusst wieder mit dem Testkonto anmelden | Daten aus der Cloud kommen zurück |
| 6.3 | A: Flugmodus an, „Auf allen Geräten“ wählen | Option nicht ausführbar bzw. klare Fehlermeldung; **nichts** gelöscht |
| 6.4 | B: Flugmodus an (B hat Daten) | – |
| 6.5 | A: online, „Auf allen Geräten“: Backup-Angebot annehmen, „LÖSCHEN“ eintippen | Erfolg erst nach Bestätigung durch den Server; A leer, Testkonto-Daten im Dashboard leer |
| 6.6 | B: Flugmodus aus, App öffnen | Hinweis „Auf einem anderen Gerät wurden alle Daten gelöscht.“ mit „Sichern“/„Verwerfen“; Cloud bleibt leer (B lädt nichts wieder hoch) |
| 6.7 | Produktive App öffnen | Anzahl Trainings und letztes Training wie unter 0.3 notiert |

## 7. Nicht manuell sinnvoll prüfbar

- Speicher voll (LocalStorage/IndexedDB): auf dem iPhone praktisch nicht gezielt herbeizuführen; automatisiert geprüft.
- Uhrzeitabweichungen zwischen Geräten: automatisiert geprüft (Prüfbericht 11.2, C1–C4).
- Gleichzeitige Änderung verschiedener Felder derselben Übung auf zwei Geräten (F1/F2): bekannte Einschränkung, Plan in
  Abschnitt 12 des Prüfberichts.
