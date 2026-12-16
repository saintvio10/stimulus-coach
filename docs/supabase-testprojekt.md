# Separates Supabase-Testprojekt einrichten

Ziel: Abgleich, Anmeldung, Sicherheitsregeln und Löschen über die **echte** Supabase-Infrastruktur prüfen, ohne das
produktive Projekt oder produktive Daten zu berühren.

## Was du einrichtest (einmalig, ca. 10 Minuten)

1. **Neues Projekt anlegen**
   - Auf supabase.com: „New project“, Name z. B. `stimulus-test`, Region Frankfurt.
   - Das Datenbank-Passwort brauchst nur du. Gib es nicht weiter, auch nicht im Chat.
   - Wichtig: ein **eigenes** Projekt, nicht das produktive.
2. **Anmeldung per E-Mail ohne Bestätigung** (nur im Testprojekt)
   - Authentication → Sign In / Providers → Email: aktiv lassen.
   - „Confirm email“ **ausschalten**.
   - So kann der Test eigene Testkonten anlegen (Adressen der Form `stimulus-test-…@example.com`).
3. **Tabelle, Sicherheitsregel und Löschschutz anlegen**
   - SQL Editor öffnen.
   - Den Inhalt aus der App einfügen (Profil → Synchronisation → „SQL anzeigen“) und ausführen.
   - Das SQL legt die Tabelle `app_state` an, die Regel „jeder sieht nur seine Zeile“ (Row Level Security) und den Trigger, der Uploads mit veralteter Datengeneration abweist.
   - Es ist mehrfach ausführbar.
4. **Zugangsdaten für den Test**
   - Settings → API: „Project URL“ (z. B. `https://abcd1234.supabase.co`).
   - Die URL kannst du mir im Chat nennen.
   - Den „anon public“-Schlüssel gibst du über das sichere Eingabefeld ein, das ich dafür anzeige. Er ist zwar für Browser gedacht (öffentlich), wird aber nicht im Repository gespeichert.
   - **Niemals** den `service_role`-Schlüssel oder das Datenbank-Passwort weitergeben.
5. **Netzwerkfreigabe**
   - Ich beantrage die Freigabe genau dieses einen Hosts (`<projekt>.supabase.co`) für diese Arbeitsumgebung.
   - Du bestätigst das in einem Dialog.

## Was der Test prüft (`scripts/supabase-live.ts`)

Jedes „Gerät“ ist ein eigener Prozess mit der echten App-Logik und dem echten Supabase-Client.

| Nr. | Prüfung |
|---|---|
| L1 | Registrierung und Anmeldung zweier Testkonten |
| L2 | erster Abgleich, zweites Gerät desselben Kontos |
| L3 | Row Level Security: Konto 2 sieht und ändert nichts von Konto 1 |
| L4 | veralteter Schreibvorgang (bedingtes Schreiben) wird abgewiesen |
| L5 | vier Geräte laden gleichzeitig hoch – alle Änderungen erhalten |
| L6 | offline bearbeiten, Wiederverbindung |
| L7 | abgelaufene Anmeldung: Status, lokale Daten erhalten, erneute Anmeldung |
| L8 | Kontowechsel: automatischer Abgleich mit fremdem Konto abgelehnt |
| L9 | feldgenaue Konfliktauflösung über den Server |
| L10 | Löschen, Abgleich, Rückgängig |
| L11 | nur dieses Gerät löschen (Cloud unverändert) |
| L12 | auf allen Geräten löschen – Erfolg erst nach Serverbestätigung |
| L13 | veraltetes Gerät nach globaler Löschung lädt nichts wieder hoch |
| L14 | Upload ohne Datengeneration (wie alte App-Version) wird **serverseitig** abgewiesen; zusätzlich ein Durchlauf mit der echten alten App-Version |

Aufruf (nur gegen das Testprojekt):

```bash
REAL_SUPABASE=1 CONFIRM_TEST_PROJECT=1 SUPABASE_URL=https://<projekt>.supabase.co npx tsx scripts/supabase-live.ts
```

Jeder Lauf legt zwei neue Testkonten an. Du kannst sie danach im Testprojekt unter Authentication → Users löschen.

## Produktives Projekt (nach der Veröffentlichung)

Die serverseitige Absicherung der globalen Löschung wirkt erst, wenn das SQL auch im **produktiven** Projekt ausgeführt ist.
- Das SQL ändert keine Daten: Es legt nur die Regel und den Trigger neu an und ist mehrfach ausführbar.
- Bis dahin schützen die Datengeneration und die Löschmarken in der App.
