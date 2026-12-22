# Handbuch für Vorstände

Dieses Handbuch führt durch die Einrichtung und laufende Verwaltung einer Courtside-Instanz. Die
Namen von Menüpunkten und Schaltflächen stehen *kursiv*. Öffnungszeiten, Fristen und Obergrenzen
bestimmt jeder Verein selbst.

## Wer die Verwaltung sieht

Aktive Konten mit der Rolle **Administrator** können die vollständige Verwaltung öffnen. Andere
Konten sehen dort ausschließlich die *Vereinstermine*, und nur dann, wenn eine aktive Buchungskarte
eine ihrer Rollen außer *Mitglied* als verwaltende Rolle nennt oder einer ihrer Rollen das Buchen
ohne Spielerliste erlaubt. Die Liste zeigt, wofür die verwaltenden Rollen zuständig sind, das Serienformular, was die
buchenden Rollen erlauben. Ein Konto, dem keine Karte etwas davon gibt, erhält auch über eine direkt
eingegebene Adresse keinen Zugriff. Das ändern Vorstände an den Buchungskarten. Konten mit der
Rolle **Kassenwart** sehen in der Verwaltung außerdem die *Gastgebühren* und das *Guthaben*. Konten
mit der Rolle **Platzwart** sehen dort die *Türcodes*, auch wenn ihnen keine Karte etwas gibt.

Die Seitenleiste führt oben zur Übersicht und ordnet die Verwaltung darunter in vier Bereiche:

| Bereich | Inhalt |
|---|---|
| **Verein** | Einrichtung, Vereinsprofil, Fristen und Erinnerungen, Buchungsregeln, Nachrichtentexte |
| **Anlage** | Plätze, Zugänge, Türcodes, Öffnungszeiten, Buchungskarten und Platzfüller |
| **Mitglieder** | Personen, Konten, Mitgliedsarten, Import und Guthaben |
| **Nachweise** | Statistik, Nutzung, Datenexport, Aufbewahrung, Änderungsprotokoll und Nachrichtenprotokoll |

Über dieselbe Leiste kehrst du zum Platzplan zurück.

![Die Verwaltungsnavigation mit den vier Bereichen und dem Link zum Platzplan.](screenshots/de/admin-navigation.png)

### Vereinstermine

Unter *Vereinstermine* stehen zunächst höchstens 20 anstehende Termine, der nächste zuerst. Mit
*Verlauf* wechselst du zu vergangenen und stornierten Terminen. Filtere bei Bedarf nach Platz oder
Buchungsart und lade weitere Treffer seitenweise nach. Geladene Termine derselben Serie sind
eingeklappt zusammengefasst. Der Kopf einer Serie nennt ihren ersten und letzten Termin und zählt
alle ihre Termine, auch die vergangenen und abgesagten, unabhängig davon, wie viele geladen sind.
*Details* bleibt direkt erreichbar; *Stornieren* und *Ändern* liegen unter *Aktionen*. *Ändern* korrigiert
die Notiz, die Art der Buchung und die Namen der Gäste, auch nach dem Termin. Änderst du die Buchungsart
einer anderen Person, erhalten sie und ihre Mitspieler eine Nachricht. Gäste zahlen dann die Gastgebühr
der neuen Buchungsart. Solange ein Termin läuft, wechselt er nicht auf eine Buchungsart, die gegen
Buchungslimits zählt. Eine Buchung, die noch auf
ihre PayPal-Zahlung wartet, ist als solche markiert und hat keine Aktionen, ihre Reservierung endet
von selbst. Neue Serien legst du am Anfang der Seite an.

Stornierst du den Termin einer anderen Person, kannst du einen Grund wählen: Zustand des Platzes,
Wetter, Veranstaltung des Vereins, Wartungsarbeiten oder ein anderer Grund. Die Person, die gebucht
hat, und die Mitspieler erfahren den Grund. Ein Freitext ist nicht vorgesehen. Hat der Termin schon
begonnen, bleiben Gastgebühr und Stunden bei der Person stehen, die gebucht hat. Nennst du einen Grund,
entfällt beides. Stornierst oder
verlegst du Termine einer fremden Serie, bekommt die Person, der die Serie gehört, eine einzige
Nachricht über alle betroffenen Termine.

## Die Übersicht

Die Verwaltung öffnet mit der *Übersicht*. Sie zeigt die heutigen Buchungen und die, die noch
anstehen, die Personen ohne eigenes Passwort, abgelehnte oder fehlgeschlagene Nachrichten und die
letzten Änderungen. Jeder Teil führt zu der Seite, auf der du weiterarbeitest, schon passend
gefiltert.

Darüber stehen vier Kennzahlen: die Auslastung der letzten 7 Tage, die Buchungen dieser Woche, die
aktiven Mitglieder der letzten 30 Tage mit ihrem Anteil an allen Mitgliedern und die Mitglieder
insgesamt mit den Eintritten der letzten 30 Tage. Jede zeigt, wie sie sich gegenüber dem gleich
langen Zeitraum davor verändert hat. Diese Woche reicht von Montag bis Sonntag und zählt auch schon
gebuchte Termine der kommenden Tage mit. Früh in der Woche liegt sie deshalb meist unter der ganzen
Vorwoche. Ein Klick auf eine Kennzahl öffnet die Statistik für ihren Zeitraum.

Solange ein erforderlicher Schritt der Einrichtung offen ist, steht die Einrichtung aufgeklappt
ganz oben. Sind alle erledigt, fasst die Übersicht sie in einer Zeile zusammen. Ein Klick darauf
klappt die Schritte wieder auf.

![Die Übersicht mit den Kennzahlen, den heutigen Buchungen, Konten ohne eigenes Passwort, Nachrichten und Änderungen.](screenshots/de/admin-overview.png)

## Änderungen speichern

Jede Seite der Verwaltung speichert auf dieselbe Weise. Sobald du ein Feld änderst, erscheint am
unteren Rand eine Leiste. Sie nennt die Seite oder den Eintrag, dessen Änderungen noch nicht
gespeichert sind. *Speichern* übernimmt alle Änderungen der Seite auf einmal. *Änderungen
verwerfen* stellt den gespeicherten Stand wieder her.

Courtside speichert die Teile einer Seite in der Reihenfolge, in der sie dort stehen. Lehnt es
einen Teil ab, nennt die Meldung diesen Teil. Alles davor ist gespeichert, der abgelehnte Teil und
alles danach bleiben in der Leiste, bis du korrigierst und erneut speicherst.

Verlässt du eine Seite mit ungespeicherten Änderungen, fragt Courtside vorher nach. Das gilt auch
beim Neuladen oder Schließen des Tabs.

Eine eigene Schaltfläche haben nur Aktionen, die unabhängig vom Rest der Seite wirken, zum Beispiel
etwas neu anlegen, ein Logo hochladen oder entfernen, etwas deaktivieren oder Zugangsdaten senden.
Ihre Beschriftung sagt, was sie tut.

![Die Leiste mit ungespeicherten Änderungen der Plätze, Speichern und Verwerfen.](screenshots/de/save-bar.png)

## Der geführte Weg: Einrichtung

Öffne *Verein → Einrichtung*. Die Checkliste prüft den aktuellen Stand und kennzeichnet jeden
Schritt als abgeschlossen, offen oder optional. Ein Haken steht für abgeschlossen, ein Pfeil für
offen und ein Kreis für optional.

Arbeite die Schritte in dieser Reihenfolge ab:

1. **Verein konfigurieren.** Hinterlege Name, Farben, Logo, Sprache und Zeitzone.
2. **Anlage vorbereiten.** Lege mindestens einen aktiven Platz und einen geöffneten Wochentag
   an.
3. **Mitgliedsarten anbieten.** Verbinde Mitgliedsarten mit Buchungsregeln und Kontorechten.
4. **Mitglieder aufnehmen.** Erfasse mindestens eine laufende Mitgliedschaft.
5. **Mitglieder importieren.** Dieser Schritt ist nur nötig, wenn eine andere
   Mitgliederverwaltung die führende Liste enthält.

Du kannst die Checkliste jederzeit verlassen. Beim nächsten Öffnen ermittelt Courtside den Stand
neu.

![Die Checkliste der Einrichtung mit fünf Schritten und deren Status.](screenshots/de/admin-setup.png)

## Verein → Vereinsprofil

Öffne *Verein → Vereinsprofil* und bearbeite, wer der Verein ist und wie Courtside ihn zeigt.

### Verein und Darstellung

Trage Vereinsname, Primärfarbe, Akzentfarbe und Logo ein. Courtside zeigt für jede Farbe den
Kontrast zu hellem und dunklem Text. Für normalen Text gilt ein Verhältnis von mindestens 4,5 zu 1.

Logos müssen als PNG oder JPEG vorliegen. Die Datei darf höchstens 1 MiB groß sein und 2048 mal
2048 Pixel messen. Eine hochgeladene Datei ersetzt die Logo-URL, bis du die Datei entfernst.

Wer Courtside auf dem Smartphone zum Startbildschirm hinzufügt, bekommt ein App-Symbol aus dem
hochgeladenen Logo. Ein Logo, das nur als URL eingetragen ist, reicht dafür nicht: Dann zeigt das
Symbol die Courtside-Marke. Unter dem Symbol stehen etwa zwölf Zeichen. Trage dafür einen
**Kurznamen** ein, sonst kürzt Courtside den Vereinsnamen auf seine ersten Wörter. Die
Statusleiste der installierten App übernimmt die Primärfarbe beim nächsten Öffnen.

![Primär- und Akzentfarbe mit Kontrastwert, Vorschau und Vereinslogo.](screenshots/de/club-appearance.png)

### Links, Sprache und Zeit

* Hinterlege unter **Impressum** und **Datenschutz** die Seiten des Vereins.
* Unter **Dokumentation** kannst du eine eigene Anleitung verlinken. Bleibt das Feld leer,
  führt der Link in der Fußzeile zur Courtside-Dokumentation. Der Link ist immer sichtbar, und
  die eingetragene Adresse ist wie Impressum und Datenschutz ohne Anmeldung abrufbar. Trage dort
  also nichts ein, das nicht jeder sehen soll.
* Die **Standardsprache** gilt für Personen ohne eigene Sprachauswahl.
* Gib eine gültige IANA-Zeitzone ein, zum Beispiel `Europe/Berlin`. Du kannst die Zeitzone
  nur ändern, solange keine zukünftige Buchung vorhanden ist.
* Das **Buchungsraster** bestimmt die Zeilen im Platzplan und die zulässigen Startzeiten.
* Die **Währung** ist ein dreistelliger ISO-Code wie `EUR` oder `CHF`. In ihr gelten Gastgebühren und Preise für Externe.
  Ein Wechsel rechnet nichts um: Die Gebühren der Buchungsarten behalten ihre Zahl, und bereits
  gebuchte Gäste behalten ihren Betrag. Solange ein Konto Guthaben hat oder eine bezahlte Buchung
  noch nicht vorbei ist, lehnt Courtside den Wechsel ab. Zahle das Guthaben vorher aus.
* **Externe Buchungen zulassen** öffnet Buchungskarten, die die Rolle *Extern* nennen, für Personen
  außerhalb des Vereins. Ohne diesen Haken bucht niemand mit dieser Rolle, auch wenn eine Karte sie
  nennt. Solange er gesetzt ist, bietet die Anmeldeseite eine Registrierung an, und zwei Felder
  nehmen den **Registrierungstext** auf Deutsch und Englisch auf. Die Registrierungsseite zeigt ihn als
  einfachen Text, etwa wie Gäste bezahlen. Die Registrierung bleibt geschlossen, bis der Betreiber
  der Instanz ihre öffentliche Adresse eingetragen hat, denn die Bestätigungsmail verlinkt darauf.

## Verein → Fristen und Erinnerungen

Öffne *Verein → Fristen und Erinnerungen*.

* Der Wert 0 bei **Erinnerung vor einer Buchung** schaltet Erinnerungen aus. Ein anderer Wert legt
  den Abstand in Stunden fest.
* Stelle getrennt ein, wie lange Einmalpasswörter für neue und zurückgesetzte Konten gelten.
* Der Code zum Zurücksetzen darf zwischen 15 Minuten und einem Tag gültig sein. Nach Ablauf muss das
  Mitglied einen neuen Code anfordern.
* **Angebotsfrist der Warteliste** legt fest, wie viele Minuten ein frei gewordener Platz für das
  Mitglied reserviert bleibt, das auf der Warteliste an der Reihe ist. Vorgeschlagen sind 15 Minuten.
  Das Angebot endet spätestens mit dem Beginn der Zeit. Während es gilt, können andere Mitglieder und
  Trainer den Platz nicht buchen, und ihre Serien überspringen diesen Termin. Der Vorstand und eine
  Sperrung gehen vor: Bucht ein Admin den Platz, legt eine Serie darüber oder verschiebt eine dorthin,
  oder sperrt jemand den Platz, endet das Angebot. Das Mitglied sieht das unter *Meine Buchungen*.
* Unter **Anwesenheit** schaltest du die Erfassung ein. Mitglieder checken dann ab 15 Minuten vor
  Beginn bis zum Ende ihrer Buchung unter *Meine Buchungen* ein, und in einem begonnenen Termin unter
  *Termine* hältst du fest, ob die Spieler erschienen sind. Eine Buchung, für die nichts erfasst ist,
  zählt nie als Nichterscheinen. **Platz freigeben nach** storniert eine Mitgliederbuchung, für die 5
  bis 120 Minuten nach Beginn niemand eingecheckt hat, und gibt den Platz frei. Leer gelassen gibt
  Courtside keinen Platz frei. Bucher und Mitspieler bekommen bei einer Freigabe eine Nachricht. Eine
  Freigabe zählt nicht als Nichterscheinen, aber Gastgebühr und Stunden bleiben stehen.
  Hatte der Verein den Platz gesperrt, entfällt beides.

![Die Fristen für Einmalpasswörter und Codes und die Erinnerung vor einer Buchung.](screenshots/de/deadlines.png)

## Anlage → Plätze

Ein Platz braucht eine eindeutige Nummer und einen Namen. Beides änderst du direkt in der Liste
und speicherst alle geänderten Plätze gemeinsam.

Deaktiviere einen Platz, den der Verein nicht mehr nutzt. Der Platz verschwindet aus dem
Platzplan, bleibt aber in vergangenen Buchungen und Auswertungen erhalten. Courtside benachrichtigt
Mitglieder mit betroffenen zukünftigen Buchungen. Diese Buchungen bleiben bestehen. Eine Buchung, die ein externer Spieler bezahlt hat, storniert Courtside stattdessen und bucht den Betrag auf sein Guthaben zurück.

![Die Platzliste mit Nummer, Name, Status und dem Formular für einen neuen Platz.](screenshots/de/courts.png)

## Anlage → Zugänge

Ein Zugang ist eine Tür oder ein Tor auf dem Weg zu den Plätzen. Gib ihm einen Namen und wähle die
Plätze, zu denen er führt. Mehrere Plätze können sich einen Zugang teilen, und ein Platz kann über
mehrere Zugänge erreichbar sein. Hat der Zugang ein Tastenfeld, trage seinen Code ein. Er besteht nur
aus Ziffern und hat so viele Stellen, wie **Stellen eines Zugangscodes** auf derselben Seite festlegt.

Unter **Zugangszeiten und Codes** legen **Zugang vor Spielbeginn** und **Zugang nach Spielende**
fest, wie viele Minuten vor und nach einer Buchung ihr Zugangscode gilt, je 0 bis 240, vorgeschlagen
sind 15. **Stellen eines Zugangscodes** bestimmt, wie viele Ziffern ein neuer Code hat, 4 bis 8.
Codes, die schon gespeichert sind, gelten nach einer Änderung weiter.

Name, Plätze und Code änderst du jederzeit mit *Bearbeiten*. Ein leeres Codefeld entfernt den Code.
Einen Zugang, den es nicht mehr gibt, deaktivierst du. Im Protokoll steht, dass sich der Code
geändert hat, aber nie der Code selbst.

Erreicht ein Code eine Buchung neu, erhalten Bucher und Mitspieler mit eigenem Konto eine Nachricht
mit den Codes, die jetzt gelten. Das geschieht, wenn du einen Code änderst, einen Zugang mit Code
anlegst oder wieder aktivierst, einem Zugang mit Code einen Platz hinzufügst oder eine
Buchungskarte auf *Buchungen erhalten den Zugangscode* stellst. Einen Code oder Platz entfernen und
einen Zugang deaktivieren verschickt nichts.

**Für alle Mitglieder offen** zeigt den Code eines Zugangs allen aktuellen Mitgliedern oben in
*Meine Buchungen*, auch ohne Buchung, etwa für die Tür zum Clubhaus. Das Häkchen braucht einen Code,
und solange es gesetzt ist, lässt sich der Code nicht leeren. Änderst du den Code, setzt du das
Häkchen oder aktivierst du den Zugang wieder, bekommt jedes aktuelle Mitglied eine Nachricht mit dem
Code. Wer nicht mehr Mitglied ist, sieht den Code nicht mehr, kennt ihn aber, bis du ihn änderst.

Eine Platzsperre öffnet keine Tür und vergibt keinen Code. Damit der Platzwart trotzdem auf einen
gesperrten Platz kommt, zeigt ihm *Anlage → Türcodes* den festen Code und den Notfallcode jeder
aktiven Tür. Mit der Rolle Platzwart öffnet er dort die Verwaltung und sieht diese Seite, dazu die Vereinstermine, wenn eine Buchungskarte den Platzwart als verwaltende Rolle nennt. Ändern
kann er nichts, die Codes änderst du weiter hier unter *Zugänge*. Jeder Aufruf der Türcodes steht
mit seinem Konto im Protokoll. Nimmst du ihm die Rolle, wird er abgemeldet und sieht die Codes nicht
mehr, kennt sie aber, bis du sie änderst.

![Die Zugangszeiten und die Stellen eines Codes, das Formular für einen neuen Zugang und ein Zugang mit seinen Plätzen und seinem Code.](screenshots/de/access-points.png)

Ob die Bucher einer Buchung den Code erhalten, legt ihre Buchungskarte fest.

Ein Zugang ohne festen Code, dessen Codes ein angebundenes Zutrittssystem vergibt, kann einen
**Notfallcode** haben. Richte ihn am Tastenfeld dauerhaft ein. Er hat so viele Stellen wie ein
Zugangscode und darf keinem festen Code gleichen. Courtside verschickt ihn nie mit einer Buchung.
Bucher und Mitspieler fragen ihn in *Meine Buchungen* ab, wenn ihr eigener Code fehlt oder nicht
funktioniert, und nur, solange der Zugangscode ihrer Buchung gilt. Jede Abfrage steht im Protokoll
mit dem Konto, der Buchung und dem Zugang, nie mit dem Code. Wer ihn einmal abgefragt hat, kennt ihn,
bis du ihn änderst. Ändere ihn deshalb von Zeit zu Zeit und nach einem Missbrauch.

Ist ein Loxone Miniserver als Zutrittssystem angebunden, wählst du für jeden Zugang ohne festen Code
eine **Loxone-Gruppe**. Der Miniserver-Benutzer einer Buchung tritt dieser Gruppe bei, die Gruppe
entscheidet also, welche Tür sein Code öffnet. Die Auswahl zeigt die Gruppen, die Courtside bei der
letzten Prüfung des Miniservers gelesen hat. Ist sie leer, steht an ihrer Stelle ein Hinweis. Drücke
dann unter *Zugangsberechtigungen* auf **Verbindung prüfen**, nach der Prüfung erscheinen die Gruppen. Eine
gespeicherte Gruppe, die der Miniserver nicht mehr kennt, steht als *Unbekannte Gruppe* in der
Auswahl. Wähle dann eine andere oder entferne sie. Ein Zugang ohne Gruppe öffnet sich mit keinem
Buchungscode. Seine Berechtigungen scheitern mit dem Grund *access point has no Loxone group*, bis du
eine Gruppe wählst.

### Gebäudesteuerung

Flutlicht und Bewässerung bleiben in eurer Gebäudesteuerung. Sie fragt Courtside regelmäßig, ob ein
Platz belegt ist und wie viele Minuten bis zur nächsten Buchung bleiben. Courtside schaltet selbst
nichts. Unter **Gebäudesteuerung** am Ende dieser Seite legst du mit **Schlüssel anlegen** einen
Schlüssel an. Courtside zeigt ihn und die fertige Adresse genau einmal, kopiere beides sofort. Mit
**Neuen Schlüssel anlegen** ersetzt du ihn, mit **Schlüssel widerrufen** sperrst du jede Abfrage.
Beides wirkt bei der nächsten Abfrage. Ohne Schlüssel weist Courtside jede Abfrage ab. Trage nach
einem neuen Schlüssel die neue Adresse sofort in Loxone ein: Bis dahin behält Loxone den letzten Wert,
ein belegter Platz bleibt dort also belegt.

Die Adresse liefert zwei Zeilen je aktivem Platz, benannt nach seiner Platznummer:

```
court1.occupied=1
court1.minutes=0
court2.occupied=0
court2.minutes=37
```

`occupied` ist 1, solange eine Buchung läuft, deren Karte *Buchungen gelten für die Gebäudesteuerung
als belegt* trägt, sonst 0. `minutes` zählt die ganzen Minuten bis zum Beginn der nächsten solchen
Buchung, abgerundet. Während der Platz belegt ist, steht dort 0, und beginnt in den nächsten 24 Stunden
nichts, steht dort 1440. Eine Platzsperrung gilt nie als belegt. Ein deaktivierter Platz fehlt in der
Antwort, die Nummern der anderen bleiben. Änderst du die Nummer eines Platzes, gehören seine Werte
in Loxone zu einem anderen Befehl.

In Loxone Config legst du dafür an:

1. einen **Virtuellen HTTP Eingang** mit der Adresse aus Courtside als **URL**, zum Beispiel
   `https://courts.example.org/api/public/occupancy?key=…`, und **Abfragezyklus** 60 Sekunden;
2. darunter je Platz und Wert einen **Virtuellen HTTP Eingang Befehl**, etwa für Platz 1 mit der
   **Befehlserkennung** `\icourt1.occupied=\i\v` und einen zweiten mit `\icourt1.minutes=\i\v`.

Die Referenz-Installation nimmt Abfragen nur über HTTPS an, euer Miniserver muss dann HTTPS-Adressen
abfragen können. Betreibt ihr Courtside hinter eurem eigenen Proxy, entscheidet ihr selbst, ob ihr
diese Adresse auch über HTTP erreichbar macht. Der Schlüssel geht dann unverschlüsselt durchs Netz
und verrät die Belegung und welche Türen offen gehalten werden, nie wer gebucht hat.

Ein Abfragezyklus von 60 Sekunden genügt. Kürzer bringt nichts, weil `minutes` sich nur einmal pro
Minute ändert. Fällt Courtside oder das Netz aus, behält Loxone den letzten Wert, bis die nächste
Abfrage wieder antwortet.

Was die Werte auslösen, entscheidet ihr in Loxone:

- **Flutlicht**: an, solange ein Platz belegt ist oder seine Minuten höchstens eure Vorlaufzeit
  betragen, etwa 10, und es dunkel genug ist, zum Beispiel über einen Helligkeitssensor oder die
  Dämmerung.
- **Bewässerung** je Platz oder Platzpaar: gesperrt, solange einer der Plätze belegt ist oder seine
  Minuten kleiner sind als Laufzeit plus Trockenzeit. Meldet der Loxone Wetterdienst Regen, fällt der
  Lauf aus.

Für jeden aktiven Zugang folgen zwei weitere Zeilen, benannt nach seiner Kennung:
`door.<Kennung>.open` ist 1, solange jemand auf einer Buchung eines seiner Plätze eingecheckt ist und
die Türen offen hält, bei einem Zugang für alle Mitglieder bei jedem laufenden Offenhalten.
`door.<Kennung>.expires` nennt in Unix-Sekunden, bis wann diese Antwort gilt, zwei Minuten nach der
Abfrage. Eine Steuerung, die ein Schloss danach offen hält, darf `open` nur glauben, solange die
Abfragen ankommen: Loxone behält bei einer gescheiterten Abfrage oder einem widerrufenen Schlüssel den
letzten Wert, und der Fehlerausgang eines Befehls meldet das nicht. In Loxone Config geht das so:

1. Beim Virtuellen HTTP Eingang **Diagnose-Eingänge anzeigen** einschalten und **Anzahl erlaubte
   Timeouts** auf 2 setzen. Darunter erscheint **Onlinestatus**, der auf 0 fällt, sobald die
   Abfragen scheitern.
2. Je Tür einen Befehl mit `\idoor.<Kennung>.open=\i\v` und ein **UND** mit diesem Befehl an I1
   und dem Onlinestatus an I2.
3. Die Linie vom Code-Touch-Baustein zum Türausgang durch ein **ODER** führen: Code-Touch-Ausgang an
   I1, das UND an I2, das ODER an den Türausgang. Dann öffnen Codes wie bisher, und das Offenhalten
   kommt dazu.

Steht der Onlinestatus auf 0, ist jedes UND aus und die Tür zu, auch wenn `open` noch 1 zeigt. Prüft
das vor dem Anschluss an ein Schloss: Hängt ein Zeichen an den Schlüssel in der URL, muss der
Onlinestatus nach spätestens drei Minuten auf 0 stehen. Klärt außerdem mit eurem Elektriker, ob der
Türausgang eine Stunde und länger eingeschaltet bleiben darf, denn manche Türöffner sind nur für
kurze Impulse gebaut. Darf er das nicht, hält das Offenhalten die Tür nicht offen, sondern schaltet
die Klingel frei: Ein zweites **UND** bekommt das UND der Tür an I1 und den Ausgang **Bell** des Code
Touch an I2 und geht statt des ersten an I2 des ODER. Während der Buchung öffnet dann ein Druck auf
die Klingel die Tür so lange wie ein Code. Weil ein Tastendruck kürzer ist als der Impuls, den ein
aktives Schloss zum Entriegeln braucht, kommt zwischen das zweite UND und das ODER eine
**Ausschaltverzögerung** mit derselben Dauer wie `Don` des Code Touch, etwa 3 Sekunden. Andere Steuerungen ohne einen solchen Status vergleichen `expires` mit ihrer
Uhr. Fragt mindestens einmal pro Minute ab. Bevor ihr ein Schloss an diese Zeilen hängt,
stellt einen neuen Schlüssel aus und fragt nur noch über HTTPS mit Zertifikatsprüfung ab: Wer die
Antwort unterwegs verändern kann, hält die Tür sonst offen. Die Codes funktionieren auch ohne dieses
Signal.

Erreicht Courtside den Miniserver nicht, um Codes anzulegen, öffnet das Einchecken allein die Türen.
Dafür bleibt `COURTSIDE_ACCESS_CONTROL_CONNECTOR` auf `none`, an allen Buchungskarten ist *Buchungen
erhalten den Zugangscode* aus und *Türen dürfen beim Einchecken offen gehalten werden* an, auch für
Mitgliederspiel und Gastbuchung. Dann checkt ein Spieler der Buchung ab *Zugang vor Spielbeginn* ein,
und die Tür seiner Plätze bleibt bis zum Auschecken oder zum Ende der Buchung offen. Ein Zugang für
alle Mitglieder bleibt offen, solange irgendwer eingecheckt ist, an einem vollen Abend also
durchgehend. Courtside prüft nicht, ob jemand vor Ort ist: Einchecken geht auch von unterwegs.

Wer den Schlüssel kennt, erfährt Belegung und Minuten je Platz und welche Türen gerade offen gehalten
werden, nie wer gebucht hat oder mit welcher Karte. Der Schlüssel steht in der Adresse und kann deshalb im Protokoll eines Routers oder
Proxys auftauchen. Ersetze ihn, wenn er in falsche Hände geraten ist.

## Loxone Miniserver anbinden

Ist ein Loxone Miniserver das Zutrittssystem, legt Courtside für jede Buchung mit Zugangscode einen
eigenen Benutzer auf dem Miniserver an. Er gilt nur im Zeitfenster der Buchung, trägt ihren Code und
gehört zur Gruppe ihres Zugangs. Am Ende des Fensters löscht der Miniserver ihn selbst. Die
Einrichtung machst du einmal, danach prüft Courtside die Verbindung, wenn du es verlangst.

In Loxone Config richtest du ein:

1. eine Benutzergruppe für Courtside mit den Gruppenrechten **Benutzer und Berechtigungen verwalten**
   und **Webseite/Apps**. Gib ihr keinen **Vollzugriff** und keine Berechtigung für ein Tastenfeld.
   Ohne **Webseite/Apps** gibt der Miniserver kein Token aus. Courtside braucht außerdem das Recht,
   Benutzer zu verwalten, und das Recht, ihre Codes zu ändern, und prüft beide. Fehlt eines dieser
   Rechte, meldet die Prüfung **Anmeldung** das fehlende Recht.
2. einen technischen Benutzer mit eigenem Passwort, der nur in dieser Gruppe ist. Er ist kein
   Administrator.
3. je Tür oder Tastenfeld eine normale Gruppe, die in den Rechten dieses Tastenfelds die
   Berechtigung für den Zugang hat. Diese Gruppe wählst du in Courtside unter *Anlage → Zugänge* als
   **Loxone-Gruppe**.
4. keine Tastenfeld-Berechtigung für die Gruppe **Alle**. Sonst öffnet dort jeder Code, den der
   Miniserver kennt.

Dein Betrieb trägt in die Umgebung der Instanz ein: `COURTSIDE_ACCESS_CONTROL_CONNECTOR=loxone`,
eine feste Adresse des Miniservers in `COURTSIDE_ACCESS_CONTROL_LOXONE_URL`, dazu Benutzername und
Passwort des technischen Benutzers in `COURTSIDE_ACCESS_CONTROL_LOXONE_USER` und
`COURTSIDE_ACCESS_CONTROL_LOXONE_PASSWORD`. Nach einem Neustart der Instanz gilt die Verbindung.

Die feste Adresse hat die Form `https://192-168-1-47.<Seriennummer>.dyndns.loxonecloud.com:<Port>`,
mit der lokalen Adresse des Miniservers in Bindestrichen. Die Instanz muss sie über HTTPS erreichen,
per Portweiterleitung im Clubhaus oder über einen Tunnel ins Vereinsnetz. Hat das Clubhaus nur eine
IPv6-Adresse, wie bei DS-Lite, braucht die Instanz IPv6 nach außen. Die Betriebsanleitung beschreibt
das unter *IPv6 egress*, und `courtside doctor` zeigt, ob Server und Anwendung IPv6 erreichen. Den
Weg über die Seriennummer in `COURTSIDE_ACCESS_CONTROL_LOXONE_SERIAL` lehnt die Loxone Cloud seit
November 2026 für Programme außer der Loxone App und Loxone Config ab. Die Verbindungsprüfung meldet
das dann. Eine Relay-Adresse aus der Loxone App oder dem Browser taugt nicht als feste Adresse:
Loxone vergibt ihren Port neu, sobald der Miniserver sich neu verbindet, und dann kann sie zu einem
fremden Miniserver führen. Kommt keine Verbindung zustande, öffnet auf Karten, die die Türen offen
halten, das Einchecken allein die Türen, wie unter *Gebäudesteuerung* beschrieben.

Drücke dann unter *Nachweise → Zugangsberechtigungen* auf **Verbindung prüfen**. Courtside prüft
beim nächsten Durchgang fünf Punkte und liest dabei die Gruppen neu. Lade die Seite kurz danach neu,
dann steht jeder Punkt mit seinem Ergebnis unter dem Knopf:

* **Miniserver**: Courtside erreicht den Miniserver über die feste Adresse oder die Loxone Cloud, sein
  Zertifikat ist gültig und seine Version ist mindestens 14.2.5.16.
* **Anmeldung**: Der technische Benutzer meldet sich an und darf Benutzer verwalten und Codes ändern.
* **Gruppen**: Jeder aktive Zugang ohne festen Code hat eine Loxone-Gruppe, und der Miniserver
  kennt sie als normale Gruppe. Die Meldung nennt jeden Zugang, bei dem das nicht stimmt.
* **Testbenutzer**: Courtside legt einen Benutzer ohne Gruppe und ohne Code für zwei Minuten an,
  liest ihn zurück und löscht ihn wieder. Bleibt er hängen, löscht der Miniserver ihn nach zwei
  Minuten selbst.
* **Tastatur** steht immer auf *vor Ort prüfen*. Ob ein Tastenfeld einen Code annimmt, zeigt die
  Schnittstelle des Miniservers nicht. Das prüfst du mit der Abnahme an der Tür.

Gruppen und Testbenutzer prüft Courtside nur nach einer erfolgreichen Anmeldung, sonst stehen sie auf
*übersprungen*.

![Die Zugangsberechtigungen mit Verbindung prüfen, den fünf Prüfungen eines Miniservers, einer gescheiterten Berechtigung mit ihrem Grund und einer eingerichteten.](screenshots/de/access-grants.png)

### Abnahme an der Tür

Mach die Abnahme nach der Einrichtung und nach jeder Änderung an Gruppen oder Tastenfeldern. Du
brauchst dafür eine Buchung, deren Karte Zugang gewährt, auf einem Platz hinter dem Zugang. Den
Code der Buchung siehst du unter *Meine Buchungen*. Notiere ihn vorher: Nach dem Zeitfenster und
nach einer Stornierung zeigt Courtside ihn nicht mehr. Setzt du **Zugang vor Spielbeginn** und
**Zugang nach Spielende** für die Abnahme auf wenige Minuten, wartest du nicht je eine Viertelstunde.
Stelle sie danach zurück.

1. Die Uhrzeit in der Loxone App stimmt mit der Uhr im Clubhaus überein, und der Benutzer der
   Buchung zeigt in der App dasselbe Zeitfenster wie Courtside unter *Zugangsberechtigungen*.
2. Vor dem Zeitfenster weist das Tastenfeld den Code ab, im Zeitfenster öffnet er, danach weist es
   ihn wieder ab. Ein Zugang, der nicht zu den Plätzen der Buchung führt, weist ihn auch im
   Zeitfenster ab.
3. Nach einer Stornierung weist das Tastenfeld den Code innerhalb einer Minute ab.
4. Verschiebst du einen Serientermin auf einen Platz hinter einem anderen Zugang, öffnet der Code
   den neuen Zugang und nicht mehr den alten. Eine einzelne Buchung lässt sich nicht verschieben.
   Lege dafür unter *Verwaltung → Vereinstermine* eine Serie mit einem Termin an.
5. Der feste Code eines Zugangs mit festem Code öffnet weiter wie vorher.
6. Die Gebäudesteuerung: Der **Virtuelle HTTP Eingang Befehl** für `occupied` zeigt 1, solange eine
   Buchung läuft, deren Karte als belegt gilt, und sonst 0. Der Befehl für `minutes` zählt bis zur
   nächsten solchen Buchung herunter. Eine Platzsperrung zeigt 0. Nach **Schlüssel widerrufen**
   behält Loxone den letzten Wert, weil Courtside jede Abfrage abweist.

Die Berechtigung des Tastenfelds lässt sich über die Schnittstelle nicht lesen. Deshalb prüft
Courtside sie nie selbst, und die Punkte 2 bis 5 sind ihr einziger Nachweis.

## Anlage → Öffnungszeiten

1. Trage für jeden geöffneten Wochentag eine Öffnungs- und eine Schließzeit ein.
2. Markiere Tage ohne Spielbetrieb als geschlossen.
3. Nutze *Gleiche Zeiten übernehmen*, um ein Zeitfenster auf mehrere Tage anzuwenden.
4. Wähle unter *Gilt ab* den ersten Tag, für den die Woche gilt. Vorbelegt ist heute.
5. Speichere die Woche mit der Leiste am unteren Rand.

Liegt der Tag in der Zukunft, plant Courtside die Woche im Voraus, etwa Winterzeiten ab dem
1. November. Bis dahin gelten die bisherigen Zeiten. Vergangene Wochen behalten immer die Zeiten,
die an ihnen galten. Unter *Wochen* stehen die geltende Woche und alle geplanten. Eine geplante
Woche kannst du bearbeiten, auf einen anderen Tag verschieben oder entfernen. Die geltende Woche
entfernst du nicht, du ersetzt sie ab einem Tag durch eine neue.

Für eine vorübergehende Schließung ist *Geschlossen* das falsche Werkzeug. Dafür gibt es unter
*Saisons, Feiertage und Platzsperrungen* eigene Einträge, siehe den nächsten Abschnitt.

Courtside speichert keinen Tag, bei dem eine der beiden Zeiten fehlt. Außerhalb der Öffnungszeiten
sind keine Buchungen möglich. Wenn du Öffnungszeiten später verkürzt, benachrichtigt Courtside
die Mitglieder mit betroffenen Buchungen. Diese Buchungen bleiben bestehen und im Platzplan
sichtbar. Eine Buchung, die ein externer Spieler bezahlt hat, storniert Courtside stattdessen und bucht den Betrag auf sein Guthaben zurück.

![Winterzeiten ab dem 2. November, geplant neben der geltenden Woche und zum Bearbeiten geöffnet.](screenshots/de/opening-hours.png)

## Anlage → Öffnungszeiten → Saisons, Feiertage und Platzsperrungen

Der Link unter *Wochen* führt zu Einträgen, die für eine Zeitspanne gelten.

- Eine **Saison** ersetzt vom ersten bis zum letzten Tag die Wochenzeiten, mit eigenen Zeiten je
  Wochentag. Saisons überschneiden sich nicht.
- Ein **Feiertag** gilt vor Saison und Wochenzeiten. Er hat ein eigenes Zeitfenster oder ist
  ganz geschlossen. Ein neuer Feiertag übernimmt die Wochenzeiten seines ersten Tages, geschlossen
  ist er erst, wenn du *Geschlossen* ankreuzt. Ein Feiertag darf in einer Saison liegen, zwei
  Feiertage überschneiden sich nicht.
- Eine **Platzsperrung** nimmt einen Platz für ganze Tage aus dem Plan, etwa für eine Sanierung.
  Die anderen Plätze bleiben offen. Zwei Sperrungen desselben Platzes überschneiden sich nicht.

Ein Eintrag beginnt frühestens heute. Bis zu seinem ersten Tag kannst du alles ändern oder ihn
entfernen. Hat er begonnen, bleiben erster Tag und Zeiten fest, umbenennen oder früher beenden geht
weiterhin. Beendete Einträge bleiben unverändert, damit vergangene Tage ihre Zeiten behalten.

Buchungen, die schon auf einem gesperrten Tag liegen, bleiben bestehen, außer einer Buchung, die ein
externer Spieler bezahlt hat: Courtside storniert sie und bucht den Betrag auf sein Guthaben zurück. Neue Buchungen und
Verschiebungen dorthin lehnt Courtside ab. Im Platzplan steht ein Feiertag mit seinem Namen, ein
gesperrter Platz zeigt *Gesperrt*.

Trifft ein Eintrag bestehende Buchungen, nennt das Formular ihre Zahl, bevor du speicherst. Beim
Speichern bekommen Bucher und Mitspieler eine Nachricht in Courtside und per Mail. Sie erfahren den
Tag, den Platz und ob ein Feiertag, eine Saison oder eine Sperrung der Grund ist, nicht aber den
Namen, den du dem Eintrag gegeben hast. Wer schon benachrichtigt wurde, hört beim Verlängern
desselben Eintrags nichts zum zweiten Mal.

![Weihnachtspause als geschlossener Feiertag und eine Woche Sperrung für einen Platz.](screenshots/de/availability.png)

## Anlage → Buchungskarten

Buchungskarten unterscheiden die Arten einer Platzbelegung, etwa Mitgliederspiel, Training,
Punktspiel oder Sperrung. Lege für jede benötigte Art eine Karte an.

| Einstellung | Wirkung |
|---|---|
| **Bezeichnung und Farbe** | Darstellung im Platzplan. Courtside zeigt den Kontrast der Beschriftung zur Farbe und warnt unter 4,5 zu 1 |
| **Berechtigte Rollen** | Rollen, die mit der Karte buchen dürfen. Ohne Auswahl dürfen alle buchen, deren Mitgliedschaft heute läuft. Wer keine Mitgliedschaft hat, bucht nur Karten, die eine seiner Rollen nennen. **Extern** öffnet die Karte für Personen außerhalb des Vereins, aber nur, solange im Vereinsprofil *Externe Buchungen zulassen* gesetzt ist. Als verwaltende Rolle gibt es Extern nicht |
| **Verantwortliche Rollen** | Rollen, die jede Buchung dieser Karte öffnen, einsehen, ändern und stornieren dürfen |
| **Erlaubte Spielerzahlen** | Zulässige Zahl von Teilnehmenden. Ohne Wert erfasst die Karte keine Teilnehmenden |
| **Zählt gegen Buchungslimits** | Rechnet die Buchung auf die Obergrenze offener Buchungen an |
| **Gäste erlaubt** | Erlaubt namentlich erfasste Gäste |
| **Gastgebühr pro Gast** | Betrag in der Vereinswährung, den ein Gastplatz kostet. 0 erhebt nichts. Jeder Gast behält die Gebühr, die beim Buchen galt, außer die Buchung wechselt die Buchungsart |
| **Preis pro Platz und Stunde für Externe** | Erscheint, sobald *Extern* zu den berechtigten Rollen gehört. Betrag in der Vereinswährung, den eine externe Person für einen Platz und eine Stunde zahlt. Andere Dauern kosten anteilig, auf den Cent gerundet. 0 erhebt nichts. Jede Buchung behält den Betrag, der beim Buchen galt |
| **Neutral anzeigen** | Zeigt im öffentlichen Platzplan *Belegt* statt der Kartenbezeichnung |
| **Buchungen erhalten den Zugangscode** | Buchungen mit dieser Karte gehören zu den Buchungen, für die der Code der Zugänge ihrer Plätze gilt. Die Karte *Platz gesperrt* bietet das nicht an |
| **Buchungen gelten für die Gebäudesteuerung als belegt** | Buchungen mit dieser Karte melden ihren Platz der Gebäudesteuerung als belegt, siehe *Gebäudesteuerung* unter *Zugänge*. Neue Karten tragen es, die Karte *Platz gesperrt* bietet es nicht an |
| **Türen dürfen beim Einchecken offen gehalten werden** | Wer gebucht hat, ein eingetragener Mitspieler, die Administration oder eine verwaltende Rolle der Karte checkt in *Meine Buchungen* oder im verwalteten Termin ein, und Courtside führt die Türen der Buchung als offen gehalten, bis zum Auschecken oder zum Ende der Buchung. Gäste checken bei ihrer eigenen Buchung ein. Wer eingecheckt hat, kann die Buchung in Schritten von 30 Minuten verlängern, bei längeren Slots um einen Slot, solange diese Zeit frei ist. Gäste verlängern nicht. Neue Karten tragen es nicht, die Karte *Platz gesperrt* bietet es nicht an |

Administratoren dürfen jede Karte verwenden und verwalten. Eine Buchung mit der Karte *Platz
gesperrt* geht einer Reservierung von der Warteliste vor. Leerst du ihre berechtigten Rollen, darf
jedes Mitglied sperren und damit jedes Angebot auf der Warteliste beenden.

Eine neutrale Anzeige schützt die
Bezeichnung nicht vor technischem Zugriff, da die öffentliche Schnittstelle sie weiterhin liefert.
Verwende deshalb keine vertraulichen Bezeichnungen.

Deaktiviere nicht mehr benötigte Karten. Bestehende Buchungen bleiben erhalten. Eine Buchung, die ein externer Spieler bezahlt hat, storniert Courtside stattdessen und bucht den Betrag auf sein Guthaben zurück.

![Eine Buchungskarte mit Bezeichnung, Farbe, Rollen, Spielerzahlen und weiteren Optionen.](screenshots/de/booking-card.png)

## Anlage → Platzfüller

Platzfüller belegen einen Spielerplatz, ohne eine Person zu sein. Beispiele sind eine Ballmaschine
oder der Eintrag "Spielpartner gesucht".

Gib eine Bezeichnung und optional die verfügbare Anzahl ein. Ein leeres Anzahlfeld erlaubt
beliebig viele gleichzeitige Verwendungen. Ist die begrenzte Anzahl belegt, lehnt Courtside weitere
Auswahlen für denselben Zeitraum ab.

![Die Liste der Platzfüller mit Bezeichnung, Anzahl und Formular.](screenshots/de/slot-fillers.png)

## Buchungsregeln

Öffne *Verein → Buchungsregeln*. Eine Mitgliedsart verweist auf ein Regelwerk. Die Übersicht
zeigt jedes Regelwerk mit seinem Status und den Mitgliedsarten, für die es gilt. Wähle dort ein
Regelwerk, um seine Regeln zu bearbeiten. Das Kästchen *In diesem Regelwerk* neben jeder Regel legt
fest, ob das Regelwerk sie enthält. Jedes Regelwerk kann diese Regeln höchstens einmal enthalten:

| Regel | Einstellung |
|---|---|
| Buchungsvorlauf | Höchste Zahl von Tagen im Voraus |
| Offene Buchungen | Höchste Zahl gleichzeitig offener Buchungen |
| Maximale Buchungsdauer | Höchste Dauer in Minuten |
| Stornierungsfrist | Mindestabstand zur Buchung in Minuten |
| Buchen gesperrt | Verbietet Mitgliedern das Buchen und Verschieben ohne weitere Einstellung |
| Buchungszeiten | Frühester Beginn und spätestes Ende einer Buchung an jedem Wochentag |
| Gebuchte Stunden pro Woche | Höchste Zahl von Stunden, die ein Mitglied von Montag bis Sonntag gebucht haben darf |
| Mindestdauer einer Buchung | Kürzeste Dauer in Minuten |
| Nichterscheinen | Ab dieser Zahl erfasster Nichterscheinen in den letzten Tagen nimmt Courtside keine Buchung des Mitglieds mehr an |

Öffnungszeiten und Buchungsraster gelten für den ganzen Verein. Sie stehen deshalb außerhalb der
Regelwerke. Buchungszeiten engen die Öffnungszeiten für eine Mitgliedsart ein, erweitern sie aber
nie. Hat die Anlage zum Beispiel bis 23:00 Uhr geöffnet, kann ein Jugendregelwerk Buchungen bis
20:00 Uhr erlauben. Wie die Öffnungszeiten enden Buchungszeiten spätestens um 23:59 Uhr. Gilt ein
Fenster bis Betriebsschluss, trage die Schließzeit der Anlage als spätestes Ende ein.
Die gebuchten Stunden pro Woche zählen die bestätigten und die noch auf Zahlung wartenden Buchungen,
die ein Mitglied selbst gebucht hat, nach der Woche ihres Beginns. Buchungsarten, die nicht gegen Limits
zählen, wie Training oder Sperrungen, bleiben außen vor, ebenso stornierte Buchungen. Wurde eine
Buchung erst nach dem Beginn storniert oder freigegeben, zählt sie weiter, außer der Verein nannte einen Grund. Administratoren können das Buchungsverbot,
die Buchungszeiten, die gebuchten Stunden pro Woche und die Mindestdauer für Verwaltungsaufgaben
übergehen. Das Zeit- und Platzraster gilt auch für sie.

Beim Stilllegen bleibt ein Regelwerk für bereits zugeordnete Mitgliedsarten wirksam. Es steht nur
nicht mehr für neue Zuordnungen bereit. Weise den betroffenen Mitgliedsarten zuerst ein anderes
Regelwerk zu, wenn sich ihre Regeln ändern sollen.

Wähle unter der Übersicht ein Regelwerk für Personen ohne aktuelle Mitgliedsart, wenn auch für
diese Gruppe mitgliedschaftsbezogene Regeln gelten sollen. Ohne Auswahl gelten weiterhin
Öffnungszeiten und Buchungsraster.

Name und Regeln des gewählten Regelwerks und das Regelwerk für Personen ohne Mitgliedsart speicherst
du gemeinsam. Wählst du ein anderes Regelwerk, bevor du gespeichert hast, fragt Courtside nach,
weil Name und Regeln zum gewählten Regelwerk gehören.

![Die Buchungsregeln mit der Übersicht der Regelwerke, erlaubten Bereichen und Verweisen auf globale Einstellungen.](screenshots/de/booking-rules.png)

## Verein → Nachrichtentexte

Öffne *Verein → Nachrichtentexte*. Courtside liefert jede Nachricht auf Deutsch und Englisch aus.
Hier gibst du einer Nachricht den Betreff und Text deines Vereins.

* Wähle die **Nachricht** und die **Sprache**. Die Seite zeigt, ob der mitgelieferte oder dein
  eigener Text gilt.
* Die Liste darunter nennt die Platzhalter, die diese Nachricht füllt, etwa `{firstName}` oder
  `{instanceLink}` für die Adresse eures Courtside. Mit *(Pflicht)* markierte Platzhalter muss der
  Text enthalten: Benutzername und Einmalpasswort, Benutzername und Code. Ein Einmalpasswort oder
  Code darf nicht im Betreff stehen und muss im Text für sich stehen, durch Leerzeichen getrennt, damit
  er nie Teil eines Links wird. Der Betreff bleibt einzeilig.
* *Vorschau* füllt deinen Entwurf mit Beispielwerten und speichert nichts.
* *Text speichern* fragt bei Bedarf noch einmal nach deinem Passwort, weil der Text auch Nachrichten
  mit Zugangsdaten betrifft. Die nächste Nachricht dieser Art und Sprache verwendet ihn.
* *Mitgelieferten Text wiederherstellen* löscht deinen Text für diese Sprache.

Der Text ändert nur, was eine Nachricht sagt. Wer sie erhält, ob sie verschickt wird und ob ein
Mitglied sie abbestellen kann, bleibt gleich. Kann Courtside einen gespeicherten Text beim Versand
nicht füllen, geht der mitgelieferte Text hinaus. Jede Änderung steht im Änderungsprotokoll.

![Die Nachrichtentexte mit Auswahl von Nachricht und Sprache, Platzhaltern, Betreff und Text.](screenshots/de/message-wording.png)

## Mitglieder → Mitgliedsarten

Eine Mitgliedsart hat eine Bezeichnung, ein Regelwerk und eine Einstellung für den Import. Die
Übersicht zeigt jede Art in einer Zeile, am Handy als eigene Karte, sodass du die Regelwerke
aller Arten untereinander vergleichst. *Regeln bearbeiten* öffnet genau das Regelwerk der Art.

Aktiviere **Zugang beim Import anlegen**, wenn importierte Mitglieder dieser Art automatisch
ein Konto erhalten sollen. Courtside sendet eine Willkommensnachricht und danach das Einmalpasswort
an die hinterlegte E-Mail-Adresse.
Begrenzt deine Instanz die ausgehenden Mails pro Stunde, verteilen sich die Nachrichten eines großen
Imports über mehrere Stunden, und die Nachrichtenstatistik zeigt, wie viele noch warten. Wer in der
Zeit ein neues Passwort anfordert, bekommt den Code vor den wartenden Importnachrichten.
Bestehende Konten bleiben unverändert.

Beim Stilllegen bleiben bestehende Zuordnungen und deren Buchungsregeln erhalten. Die Mitgliedsart
kann danach nicht mehr neu vergeben werden.

![Die Mitgliedsarten mit Regelwerk, Status und der Kontoeinstellung für Importe.](screenshots/de/membership-types.png)

## Mitglieder → Personen und Konten

Oben legst du eine neue Person an. Darunter zeigt die Übersicht Name, Benutzername, Kontostatus,
Zugang, Mitgliedsart und Rollen, dazu die Zahl der Personen, auf die Suche und Filter passen. Ein
gesperrtes Konto ist farbig und mit eigenem Zeichen markiert. Die Spalte Zugang sagt, ob Zugangsdaten
noch nicht ausgestellt, ausgestellt oder abgelaufen sind oder ob das Mitglied ein eigenes Passwort
gewählt hat. Der Filter **Zugang** mit **Noch kein eigenes Passwort** listet alle, die noch kein
eigenes Passwort gewählt haben. Auf dem Smartphone sortierst du über **Sortieren nach** und **Reihenfolge**.
Vorname, Nachname und E-Mail-Adresse kannst du später korrigieren. Die Suche findet Personen über den
Namen oder die E-Mail-Adresse. Gibt es zu einer neuen Person schon jemanden mit derselben E-Mail-Adresse,
nennt Courtside diese Person vor dem Anlegen. Ein zweiter Klick auf **Anlegen** legt die neue Person
trotzdem an.

![Die Personenliste mit Suche, Filter und den wichtigsten Kontodaten.](screenshots/de/admin-roster.png)

Nach dem Öffnen einer Person stehen diese Bereiche bereit:

* Unter **Person** bearbeitest du Vorname, Nachname und E-Mail-Adresse.
* Unter **Mitgliedschaft** bearbeitest du Mitgliedsart, Beginn und Ende. Beende eine
  Mitgliedschaft, statt sie zu löschen. Das Enddatum bleibt korrigierbar. Das Ende ist der erste
  Tag, an dem die Person nicht mehr Mitglied ist.
* Unter **Zeiträume der Mitgliedschaft** stehen alle Zeiträume dieser Person, auch ein Wechsel der
  Mitgliedsart oder ein Wiedereintritt. Ein Zeitraum darf in der Zukunft beginnen und gilt erst ab
  seinem ersten Tag. Zwei Zeiträume dürfen sich nicht überschneiden. Einen falsch erfassten
  Zeitraum korrigierst oder entfernst du dort.
* Unter **Konto** verwaltest du Benutzername, Sprache der Benachrichtigungen, Rollen, Status und
  Zugangsdaten. Für ein Konto ist eine E-Mail-Adresse erforderlich.

### Zugangsdaten senden

Vor dem Senden zeigt Courtside die Zieladresse und weist auf gemeinsam verwendete Adressen hin. Das
Einmalpasswort geht direkt an das Mitglied und wird dem Vorstand nicht angezeigt. Ein neues Konto
erhält vorher eine Willkommensnachricht, neue Zugangsdaten für ein bestehendes Konto nicht.

Neue Zugangsdaten ersetzen ein bereits gesetztes Passwort und beenden alle Sitzungen des Kontos.
Verwende diese Funktion nur, wenn das Mitglied sein Konto nicht selbst wiederherstellen kann.

Administratoren können die E-Mail-Adresse ändern und anschließend neue Zugangsdaten anfordern.
Courtside benachrichtigt danach die bisherige Adresse über die Änderung, ohne die neue zu nennen.
Wer eine vertippte Adresse korrigiert, schickt diesen Hinweis also auch an das vertippte Postfach. Das
Änderungsprotokoll hält beide Vorgänge mit Zeitpunkt und ausführendem Konto fest, aber weder die
Adresse noch das Passwort. Organisatorische Kontrolle, etwa mehrere verantwortliche Personen,
bleibt Aufgabe des Vereins.

### Nichterscheinen aufheben

Bei einer Person mit Konto zeigt der Abschnitt **Nichterscheinen**, welche erfassten Nichterscheinen
noch zählen. **Nichterscheinen aufheben** lässt sie erfasst, aber nicht mehr zählen. Damit endet die
Sperre der Regel *Nichterscheinen*. Ein später erfasstes Nichterscheinen zählt wieder.

### Externe Person wird Mitglied

Wird jemand Mitglied, der sich bisher als externe Person registriert hat, legst du keine neue Person an.
Suche die Person über Name oder E-Mail-Adresse, öffne sie und trage unter **Zeiträume der
Mitgliedschaft** oder **Mitgliedschaft** die neue Mitgliedschaft ein. Benutzername, Passwort und
Buchungen bleiben erhalten. Courtside ergänzt dabei die Rolle *Mitglied*, sofern die
Mitgliedschaft noch nicht vorbei ist. Die Rolle *Extern* bleibt, bis du sie unter **Konto** abwählst.
Das Änderungsprotokoll hält den neuen Zeitraum und die ergänzte Rolle fest. Der Import verknüpft nie
von selbst mit einer bestehenden Person.

### Konto deaktivieren

Deaktiviere das Konto, wenn eine Person keinen Zugriff mehr erhalten soll. Courtside beendet
alle Sitzungen. Buchungen und Auswertungen bleiben erhalten. Das Konto kann später wieder aktiviert
werden.

### Daten einer Person ausgeben

*Auskunft über gespeicherte Daten* erstellt eine Datei mit den Daten dieser Person. Sie enthält
Personen- und Kontodaten, Mitgliedschaft, Buchungen mit dem Zeitpunkt, zu dem ein offener Platz
angeboten wurde, Serien, eigene Wartelisteneinträge und Wartelisten, in denen die Person eingetragen
ist, Nachrichten, Einträge der Benachrichtigungen mit der jeweils betroffenen Buchung oder dem
Wartelisteneintrag, Abwahlen, Importreferenzen und zugehörige Einträge im Änderungsprotokoll. Dazu
kommen Guthabenbuchungen mit ihrem Grund, PayPal-Zahlungen und Rückzahlungen, erfasste Anwesenheit,
offen gehaltene Türen sowie Name und Zeitpunkte der zweiten Faktoren. Nicht enthalten sind Passwörter,
Codes und Schlüssel, laufende Sitzungen und Importvorschauen, die von selbst enden. Der Grund einer
Guthabenbuchung ist freier Text und kann andere Personen nennen. Prüfe die Datei vor der
Weitergabe. Die Erstellung selbst erscheint danach im Änderungsprotokoll.

Die gesamte Personenliste kannst du als CSV exportieren. Optional enthält sie die
Mitgliedsnummern einer Importquelle.

## Mitglieder → Import

Nutze den Import, wenn eine andere Mitgliederverwaltung die führende Liste des Vereins
enthält. Der Ablauf besteht aus Quelle, Vorschau und Ausführung.

### Beispiel für einen Probelauf

Die [vollständige Beispieldatei](/examples/roster-import-example.csv) enthält 24 erfundene
Personen: 18 Erwachsene und 6 Jugendliche. Die
[geänderte Beispieldatei](/examples/roster-import-example-update.csv) enthält 23 dieser Personen.
Sie ändert die E-Mail-Adresse von `EX-1001`, ordnet `EX-1002` der Kategorie `Junior` zu und lässt
`EX-2006` weg. Alle Adressen verwenden die reservierte Domain `example.org`.

Bereite für einen reproduzierbaren Probelauf eine frische Testinstanz so vor:

1. Lege aktive Mitgliedsarten namens `Adult` und `Junior` an. Aktiviere bei beiden
   *Zugang beim Import anlegen*, wenn der Probelauf auch die Kontoerstellung prüfen soll.
2. Lege eine Importquelle namens `Acceptance example` mit UTF-8 und dem Trennzeichen Semikolon an.
3. Ordne die Spalten wie folgt zu:

| CSV-Spalte | Courtside-Feld |
|---|---|
| `Member number` | Mitgliedsnummer |
| `First name` | Vorname |
| `Last name` | Nachname |
| `Email` | E-Mail-Adresse |
| `Category` | Kategorie |

4. Ordne den Wert `Adult` der gleichnamigen Mitgliedsart und `Junior` der gleichnamigen
   Mitgliedsart zu. Markiere Vorname, Nachname, E-Mail-Adresse und Kategorie als von der Quelle
   geführte Felder.

Spiele die Dateien in dieser Reihenfolge durch:

| Schritt | Datei und Modus | Erwartetes Ergebnis |
|---|---|---|
| Erstimport | vollständige Datei, vollständige Liste | Die Vorschau zeigt 24 neue Personen, davon 18 `Adult` und 6 `Junior`. Bei aktivierter Kontoerstellung plant sie 24 Konten. Nach der Ausführung enthält eine Personenliste, die vorher nur das Administratorkonto enthielt, zusätzlich 24 Personen. |
| Wiederholung | vollständige Datei, vollständige Liste | Die Vorschau enthält keine Personenänderung, keine neue Mitgliedschaft und kein neues Konto. |
| Teilliste | geänderte Datei, Teilliste | Die Vorschau ändert zwei Personen. `EX-2006` bleibt mit laufender Mitgliedschaft erhalten, weil eine Teilliste fehlende Zeilen ignoriert. |
| Ausgangsdaten wiederherstellen | vollständige Datei, Teilliste | Die beiden geänderten Werte werden zurückgesetzt. Alle 24 importierten Mitgliedschaften laufen wieder im Ausgangszustand. |
| Vollständige Liste | geänderte Datei, vollständige Liste | Die Vorschau ändert zwei Personen und warnt vor einer endenden Mitgliedschaft. Nach der Ausführung bleiben 24 Personen gespeichert, davon haben 23 eine laufende Mitgliedschaft. Das reine Mitgliedskonto von `EX-2006` wird deaktiviert. |

Führe den letzten Schritt nur in einer Testinstanz aus. Ein späterer Import aktiviert ein dadurch
deaktiviertes Konto oder eine entfernte Mitgliedsrolle nicht automatisch wieder.

### 1. Quelle beschreiben

Hinterlege Bezeichnung, Trennzeichen, Zeichensatz und Spaltenzuordnung. Ordne externe
Kategorien den Mitgliedsarten in Courtside zu.

Enthält dein Export auch ausgetretene oder verstorbene Mitglieder, wähle für deren Kategorie
*Nicht übernehmen*. Courtside liest von solchen Zeilen nur die Kategorie, speichert nichts von ihnen
und nennt in der Vorschau nur ihre Anzahl. Wer schon importiert ist und im nächsten vollständigen
Bestand eine solche Kategorie trägt, verliert seine Mitgliedschaft wie jemand, der in der Datei
fehlt. Eine Kategorie, die weder zugeordnet noch ausgelassen ist, hält den Import weiterhin an.

Trägt dein Export für Jugendliche und Erwachsene dieselbe Kategorie, kannst du sie *Nach Geburtsjahr
aufteilen*. Ordne dafür eine Spalte dem *Geburtsdatum* zu. Courtside liest `TT.MM.JJJJ`,
`JJJJ-MM-TT` oder nur das Jahr. Jedes Altersband beginnt bei einem Alter, das erste bei 0, und nennt
eine Mitgliedsart. Es zählt das Alter, das jemand im laufenden Kalenderjahr erreicht. Wer im
nächsten Jahr eine Grenze erreicht, wechselt daher mit dem ersten Import dieses Jahres. Eine Zeile
ohne lesbares Geburtsdatum erhält die Mitgliedsart, die der Kategorie selbst zugeordnet ist, und die
Vorschau zählt solche Zeilen. Courtside speichert weder Geburtsdatum noch Geburtsjahr und zeigt in
der Vorschau nur, dass eine Mitgliedsart aus einem Altersband stammt. Eine Aufteilung setzt voraus,
dass die Quelle die Mitgliedsart führt. Elternbeziehungen beendet weiterhin der Vorstand.

Markiere außerdem die Felder, die die Quelle künftig führen soll. Bei bestehenden Personen
überschreibt jeder Import diese Felder. Nicht markierte Felder bleiben unverändert. Neue Personen
erhalten beim ersten Import trotzdem alle zugeordneten Werte aus der Datei.

Prüfe diese Entscheidung besonders für die E-Mail-Adresse. An diese Adresse gehen
Einmalpasswörter und Codes zur Kontowiederherstellung.

Die Beispieldatei für die Spaltenzuordnung bleibt im Browser und wird nicht hochgeladen.

Hat dein Export keine Kopfzeile, wähle *Nach Position*. Courtside zeigt dann die ersten Zeilen der
Beispieldatei in nummerierten Spalten, und du ordnest jedem Feld eine Spaltennummer zu. Die
Spaltenzahl übernimmt das Formular aus der Beispieldatei. Kann der Browser den Zeichensatz nicht
anzeigen, trägst du sie selbst ein. Sieht die erste Zeile wie eine Kopfzeile aus, weist das
Formular darauf hin, denn nach Position gelesen würde sie als Mitglied importiert.

Eine Datei mit anderer Spaltenzahl lehnt Courtside ab, bevor eine Zeile gelesen wird. So landet
kein Wert in einem falschen Feld, wenn das Vereinsprogramm eine Spalte ergänzt oder entfernt.
Wechselst du die Lesart einer gespeicherten Quelle, fragt das Formular vor dem Speichern nach.
Die nächste Datei wird dann auf die neue Art gelesen.

![Die Importquelle mit Dateiformat, Spaltenzuordnung und den von der Quelle geführten Feldern.](screenshots/de/import-source.png)

### 2. Datei prüfen

Der Upload erzeugt zuerst eine Vorschau. Noch ändert sich keine Person. Die Vorschau zeigt
Dateiname, Zeilenzahl, Prüfsumme, Änderungen, übersprungene Zeilen, mögliche Dubletten, gemeinsam
verwendete E-Mail-Adressen und geplante Konten.

Lehnt Courtside die Datei ab, steht der Grund direkt unter dem Knopf. Eine Vorschau der vorigen
Datei verschwindet dann, damit niemand sie für das Ergebnis der neuen hält.

Die Datei selbst wird nicht gespeichert. Die ermittelte Änderungsmenge mit Namen, Adressen und
Mitgliedsnummern bleibt bis zum Ende ihrer Aufbewahrungsfrist in der Instanz.

Wähle den passenden Modus:

* Eine **Teilliste** ändert nur enthaltene Personen.
* Eine **vollständige Liste** beendet Mitgliedschaften, deren Zeilen fehlen. Reine Mitgliedskonten
  werden deaktiviert. Konten mit zusätzlichen Rollen bleiben aktiv, verlieren aber die
  Mitgliedsrolle. In beiden Fällen enden die Sitzungen.

Ein Import erkennt Personen nur an Mitgliedsnummer und Quelle. Verknüpfe bereits erfasste
Personen vor der Ausführung, sonst entstehen Dubletten. Prüfe gleichnamige Personen und
gemeinsam verwendete E-Mail-Adressen von Hand.

### 3. Import ausführen

Prüfe die Zusammenfassung und wähle *Import ausführen*. Überschreitet der Anteil
endender Mitgliedschaften die eingestellte Schwelle, verlangt Courtside eine zusätzliche
Bestätigung. Die gesamte Änderungsmenge wird in einer Datenbanktransaktion gespeichert.

Ein späterer korrekter Import stellt deaktivierte Konten oder entfernte Mitgliedsrollen nicht
automatisch wieder her. Nach einer versehentlich unvollständigen Liste musst du betroffene Konten
aktivieren und Mitgliedsrollen neu vergeben.

## Mitglieder → Guthaben

Externe Spieler können beim Verein Guthaben haben, zum Beispiel nach einer Barzahlung im Clubhaus.
Die Seite *Guthaben* steht Administratoren und der Rolle **Kassenwart** offen. Ohne Suche listet sie
jedes Konto mit Guthaben. Die Suche findet externe Konten nach Name, E-Mail-Adresse oder
Benutzername. Administratoren finden die Seite unter *Mitglieder*, Kassenwarte direkt in der
Seitenleiste.

![Das Guthaben eines externen Spielers mit Stand, Einträgen, einer stornierten PayPal-Zahlung zum Zurückzahlen und dem Formular für Gutschrift und Auszahlung.](screenshots/de/credit.png)

Ein gewähltes Konto zeigt seine Einträge, die neuesten zuerst, mit dem Stand nach jedem Eintrag.
Mit **Gutschrift** buchst du Geld auf ein externes Konto, mit **Auszahlung** gibst du Guthaben
zurück. Ein Eintrag liegt zwischen 0,01 und 10.000,00 in der Vereinswährung und braucht eine
Begründung von höchstens 200 Zeichen. Der Spieler sieht sie in seinem Konto, schreib also nichts
hinein, was er nicht lesen soll. Eine Auszahlung über den Stand hinaus lehnt Courtside ab. Fehlt
eine frische Passwortbestätigung, fragt Courtside dein Passwort ab.

Einträge lassen sich weder ändern noch löschen. Einen Fehler korrigierst du mit einem Eintrag in die
andere Richtung. Das Änderungsprotokoll hält jeden Eintrag mit Betrag und Art fest, ohne die
Begründung. Ein Spieler mit Guthaben kann sein Konto nicht schließen, bis du es ausgezahlt hast.

Bucht ein externer Spieler eine Buchungsart mit Preis, zieht Courtside den Betrag von seinem Guthaben
ab. Reicht es nicht, bezahlt er den ganzen Betrag per PayPal, wenn ihr PayPal eingeschaltet habt,
sonst lehnt Courtside die Buchung ab. Ein Storno vor der Stornofrist bucht den Betrag
zurück, ein Storno durch den Verein bis zum Beginn der Buchung immer. Beide Einträge erscheinen im Verlauf als *Buchung bezahlt*
und *Erstattung nach Storno*. Von Hand kannst du sie nicht anlegen. Eine PayPal-Zahlung steht im Verlauf
als *Per PayPal bezahlt* und daneben als *Buchung bezahlt*, der Stand bleibt also gleich. Kommt eine
PayPal-Zahlung erst an, nachdem Courtside den Platz wieder freigegeben hat, wird sie zu Guthaben und
steht als *Späte PayPal-Zahlung als Guthaben* im Verlauf.

### Eine PayPal-Zahlung zurückzahlen

Möchte ein Spieler das Geld einer stornierten PayPal-Buchung auf seinem PayPal-Konto statt als
Guthaben, zahlst du die ganze Zahlung über PayPal zurück. Neben einer solchen Zahlung steht im Verlauf
**An PayPal zurückzahlen**. Courtside nennt dir vorher den Betrag und bucht das Guthaben aus der
Zahlung im selben Schritt ab, im Verlauf als *PayPal-Erstattung*. Fehlt eine frische
Passwortbestätigung, fragt Courtside dein Passwort ab.

Zurückzahlen kannst du nur eine Zahlung, deren Buchung storniert und erstattet wurde, oder eine späte
PayPal-Zahlung, die zu Guthaben wurde. Teilbeträge gibt es nicht. Hat der Spieler das Guthaben schon
wieder ausgegeben, zeigt der Verlauf statt der Schaltfläche den Grund. Dasselbe gilt, wenn PayPal
ausgeschaltet ist oder die Zahlung aus der anderen Umgebung oder von einem anderen PayPal-Konto
stammt. Jede Zahlung lässt sich nur
einmal zurückzahlen.

Neben der Erstattung steht, wie es ausging. *Über PayPal zurückgezahlt* heißt, das Geld ist
unterwegs, und der Spieler bekommt eine Nachricht. Lehnt PayPal ab, steht der Grund daneben, und
Courtside bucht das Guthaben als *PayPal-Erstattung zurückgebucht* wieder auf. Ein zweiter Versuch
über PayPal geht dann nicht mehr, zahl in diesem Fall von Hand aus. *Unklar, im PayPal-Konto prüfen*
heißt, PayPal hat nicht eindeutig geantwortet. Courtside fragt alle paar Minuten nach und lässt das
Guthaben so lange abgebucht. Bleibt es unklar, sieh im PayPal-Konto des Vereins nach. Ist das Geld
nicht zurückgegangen, buchst du den Betrag mit einer **Gutschrift** wieder auf.

## PayPal

Die Seite *PayPal* steht Administratoren und der Rolle **Kassenwart** offen und liegt neben
*Guthaben*. Dort trägst du die Client-ID und das Secret aus dem PayPal-Entwicklerkonto des Vereins
ein, wählst zwischen **Sandbox** zum Ausprobieren und **Live** und schaltest die Zahlung per PayPal
ein oder aus.

![Die PayPal-Einstellungen mit Sandbox-Warnung, Client-ID, Umgebung, Schalter, Secret-Stand und geprüfter Verbindung.](screenshots/de/paypal.png)

Das Secret kannst du nur eintragen, nie wieder lesen. Courtside verschlüsselt es mit dem
Instanzschlüssel und zeigt nur, seit wann eines gespeichert ist. Lässt du das Feld beim Speichern
leer, bleibt das gespeicherte Secret. Einschalten kannst du PayPal erst, wenn eines gespeichert ist. Änderst du Client-ID oder Umgebung,
gib auch das passende Secret neu ein. Speichern und
Entfernen verlangen eine frische Passwortbestätigung. Das Änderungsprotokoll hält fest, was sich
geändert hat, ohne Client-ID und Secret.

Solange Sandbox-Zugangsdaten gespeichert sind, warnt die Seite: In der Sandbox bestätigt Courtside
Buchungen mit Testgeld, und der Verein bekommt dafür kein echtes Geld. Schalte für echte Zahlungen auf
**Live** um.

Während ein Spieler bei PayPal zahlt, hält Courtside seinen Platz 15 Minuten, höchstens bis zum
Beginn der Buchung. Stornierst du eine solche Buchung oder sperrst den Platz, wird die Reservierung
ohne Nachricht beendet. Änderst du
Client-ID oder Umgebung, schaltest PayPal aus oder entfernst die Zugangsdaten, beendet Courtside die
offenen Zahlungen der alten Zugangsdaten und gibt ihre Plätze frei. Hat PayPal dabei schon Geld
eingezogen, bekommt der Spieler meist seine Buchung oder Guthaben, sobald PayPal die Zahlung zeigt.
In seltenen Fällen erscheint die Zahlung nur im PayPal-Konto des Vereins, und der Verein gibt sie
dort zurück.

**Verbindung prüfen** fragt PayPal mit den gespeicherten Zugangsdaten, nicht mit dem, was gerade im
Formular steht. Speichere also zuerst. Lehnt PayPal ab, zeigt Courtside den Grund, den PayPal
nennt. Ist PayPal nicht erreichbar, sagt Courtside auch das.

Der Instanzschlüssel liegt nicht in der Datenbank. Wer den Verein betreibt, sichert ihn mit dem
Datenbank-Backup. Fehlt er nach einer Wiederherstellung, startet Courtside nicht.

## Nachweise

Unter **Nachweise** findest du neun Ansichten. Die *Aufbewahrung* beschreibt der nächste Abschnitt.

* **Statistik** zeigt beim Öffnen den letzten vollen Monat. Oben wählst du einen anderen Zeitraum:
  7 Tage, 1, 3, 6 oder 12 Monate bis heute, alles seit der ersten Buchung, das letzte Kalenderjahr
  oder zwei Daten deiner Wahl. Der Zeitraum steht in der Adresse der Seite, ein Lesezeichen öffnet
  also dieselbe Auswertung. Jede Kennzahl nennt ihre Veränderung gegenüber dem gleich langen
  Zeitraum davor. Alle Zahlen sind Summen und nennen niemanden.
  * Die Auslastung zeigt Belegung, gebuchte und gesperrte Zeit, den Verlauf je Woche oder Monat,
    eine Tabelle nach Wochentag und Uhrzeit und die Werte je Platz und je Buchungskarte. Belegung
    ist gebuchte Zeit geteilt durch die Öffnungszeit ohne Sperrungen. Jeder Tag rechnet mit den
    Öffnungszeiten, die an ihm galten. Spielzeit außerhalb der Öffnungszeiten zählt nicht.
  * Das Buchungsverhalten zeigt bestätigte und stornierte Buchungen, die Stornoquote, Serien und
    Einzelbuchungen, Gäste und genutzte Platzfüller.
  * Bei den Mitgliedern stehen Bestand am Ende des Zeitraums, Eintritte, Austritte, aktive Mitglieder,
    Mitgliedsarten und Konten. Aktiv ist, wer am Ende des Zeitraums Mitglied ist und im Zeitraum
    eine bestätigte Buchung angelegt hat oder darin eingetragen war. Für Zeiträume, deren Buchungen
    schon pseudonymisiert sind, fehlt diese Zahl.
  * Die Nachrichten zählen je Art, wie viele in Arbeit, übergeben, abgelehnt oder fehlgeschlagen sind.
* **Nutzung** beantwortet vier Fragen für einen Zeitraum, ohne Angabe den letzten vollen Monat,
  oder für zwei Daten deiner Wahl. Gezählt werden die Buchungen, die im Zeitraum beginnen, und
  niemand wird genannt.
  * Die Kapazität zeigt, welche Buchungskarte und Mitgliedsart wie viel der offenen Platzzeit belegt
    hat.
  * Die Stornierungen teilen sich auf in die durch das Mitglied, die durch den Verein und die ohne
    Check-in freigegebenen Buchungen. Die Stornierungen des Vereins stehen nach seinem Grund.
  * Die Anwesenheit zählt erschienene Buchungen, zählende und aufgehobene No-Shows. Eine Buchung
    ohne Erfassung zählt nirgends mit.
  * Von den Regeln abgelehnt zählt die Buchungs-, Serien- und Stornoversuche, die die Regeln
    abgelehnt haben, je Regel.

  Eine Karte oder Mitgliedsart, hinter der weniger als drei Mitglieder stehen, erscheint nie in
  einer eigenen Zeile. Sie geht in *Sonstige* auf, die Summen bleiben vollständig, und aus einer
  kleinen Gruppe lässt sich niemand ablesen.
* **Datenexport** erstellt CSV-Dateien für Buchungen, Mitglieder, das Änderungsprotokoll und das
  Nachrichtenprotokoll. Trennzeichen und Zeichensatz wählst du bei jedem Download, die Einstellungen
  der Importquelle bleiben dabei unverändert. Der Buchungsexport enthält keine buchende Person. Der
  Mitgliederexport enthält personenbezogene Daten und erzeugt keinen Eintrag im Änderungsprotokoll.
  Die beiden Protokollexporte enthalten ohne Zeitraum alle Einträge bis zum Moment des Downloads,
  mit Namen wie in den Protokollansichten. Jeder Protokollexport erscheint im Änderungsprotokoll mit
  "Ganze Instanz" als Gegenstand. Beginnt ein Wert mit `=`, `+`, `-` oder `@`, steht ein Apostroph
  davor, damit die Tabellenkalkulation ihn als Text liest und keine Formel ausführt.
* **Änderungsprotokoll** zeigt administrative Änderungen mit Zeitpunkt, Gegenstand und
  ausführendem Konto. Eine Buchung erscheint mit ihren Plätzen und ihrem aktuellen Termin, eine
  Serie mit ihren Plätzen und ihrem aktuellen ersten Termin, auch bei einem Eintrag von vor einer
  späteren Verschiebung. Suche nach dem Namen eines Gegenstands, eines Platzes oder einem
  Benutzernamen und grenze die Treffer bei Bedarf nach der Art der Änderung und dem Zeitraum ein.
  *Weitere laden* behält die aktiven Filter bei; *Filter zurücksetzen* zeigt wieder das
  vollständige Protokoll.
* **Nachrichtenprotokoll** zeigt den Versandstatus. *Übergeben* bedeutet nur, dass der Mailserver
  die Nachricht angenommen hat. Die endgültige Zustellung steht allein in dessen Protokoll.
* **Betriebsprotokoll** zeigt jüngste, vor der Speicherung bereinigte Meldungen aus Anwendung,
  Datenbank und Reverse-Proxy. Filtere nach gemeldeter Quelle, Schweregrad, Vereinszeit, Meldung oder Trace-ID.
  Hinweise über fehlende, entfernte oder unvollständige Daten gehören zum Ergebnis. Die Ansicht ist
  kein dauerhaftes Logarchiv und zeigt keine beliebigen Container des Servers. Die Quelle ist nicht
  authentifiziert: Ein lokaler Prozess auf dem Server kann einen der festen Quellnamen nachahmen.
* **Betriebsübersicht** zeigt, was die Instanz über sich selbst nachweisen kann: Version,
  Datenbankschema, Mailversand, öffentliche Adresse und letzte Sicherung. Jeder Punkt ist
  *In Ordnung*, *Gestört* mit dem Ort der Störung oder *Nicht belegt*. Nicht belegt heißt nicht in
  Ordnung. Courtside hat für diesen Punkt keinen Nachweis. Die letzte Sicherung bleibt nicht belegt,
  bis der Betrieb ihren Zeitpunkt einträgt. Die Ansicht prüft beim Öffnen und wenn du **Neu
  prüfen** drückst. Sie meldet nichts von selbst. Eine Warnung bei einer zu alten Sicherung
  richtet der Betrieb in seinem eigenen Monitoring ein.

![Die Betriebsübersicht mit einem Punkt in Ordnung, einem gestörten mit seinem Mailserver und einer nicht belegten Sicherung.](screenshots/de/operator-health.png)

* **Zugangsberechtigungen** zeigt, welche Codes ein angebundenes Zutrittssystem pro Buchung hält.
  Jede Buchung, deren Karte Zugang gewährt, erhält dort einen eigenen Code für die Zugänge ihrer
  Plätze. Ein Zugang mit festem Code bekommt keine Einzelcodes je Buchung: Für ihn gilt weiter nur
  sein fester Code. Courtside richtet den Code ein, sobald die Buchung so nah ist, wie Mitglieder im
  Voraus buchen dürfen. Weiter entfernte Termine einer Serie folgen später. Eine Berechtigung
  *Wartet*, ist *Eingerichtet*, *Wird entfernt* oder ist *Gescheitert*. Gescheiterte stehen oben, mit
  der letzten Antwort des Zutrittssystems. Courtside versucht es nach einer, fünf, fünfzehn und
  sechzig Minuten erneut. Nach dem fünften Fehlschlag oder einer Ablehnung gilt die Berechtigung als
  gescheitert. Behebe dann die Ursache im Zutrittssystem und drücke **Erneut senden**. Ein Entfernen
  versucht Courtside ohne Ende weiter. Über der Liste steht, was das Zutrittssystem bei der letzten
  Prüfung geantwortet hat. **Verbindung prüfen** prüft die Verbindung Schritt für Schritt, wie
  *Loxone Miniserver anbinden* es beschreibt. Den Code selbst zeigt die Ansicht nie. Ohne
  angebundenes Zutrittssystem bleibt die Liste leer und die Buchungen laufen wie bisher.

![Die Statistik mit Zeitraumwahl, Kennzahlen zur Auslastung und ihrer Veränderung.](screenshots/de/utilisation.png)

## Nachweise → Gastgebühren

Die Seite *Gastgebühren* zeigt, welches Mitglied in einem Zeitraum wie viele Gäste mitgebracht hat
und was dafür fällig ist. Sie steht Administratoren und der Rolle **Kassenwart** offen. Administratoren
erreichen sie über *Datenexport*, Kassenwarte direkt über die Seitenleiste.

![Die Gastgebühren eines Jahres mit Mitgliedsnummer, Gastplätzen und Betrag je Mitglied.](screenshots/de/guest-fees.png)

Ohne eigene Auswahl gilt das laufende Kalenderjahr, ein Zeitraum darf höchstens 366 Tage umfassen.
Es zählt jeder Gastplatz mit einer Gebühr über null aus einer bestätigten Buchung, die im Zeitraum
begonnen hat und vorbei ist. Stornierte und noch nicht gespielte Buchungen zählen nicht, außer sie
wurden erst nach dem Beginn storniert oder freigegeben. Soll eine solche Buchung nichts kosten, nenne
beim Stornieren einen Grund. Ist sie schon storniert, lass den Betrag bei der Abrechnung weg. Die Gebühr
gehört dem Konto, für das gebucht wurde, auch wenn ein Elternteil für sein Kind gebucht hat. Hat
der Verein die Währung gewechselt, steht ein Mitglied für jede Währung in einer eigenen Zeile.
Gastplätze aus Buchungen, die nach der Aufbewahrungsfrist kein Mitglied mehr nennen oder deren Konto
geschlossen und anonymisiert ist, nennt die Seite nur als Anzahl.

*Datei herunterladen* speichert die Liste als CSV-Datei mit einer Spalte Mitgliedsnummer je Importquelle,
Vorname, Nachname, E-Mail-Adresse, Gastplätzen, Betrag und Währung. Mit Semikolon als Trennzeichen
steht im Betrag ein Dezimalkomma (`25,00`), sonst ein Dezimalpunkt (`25.00`). Courtside markiert nichts als
abgerechnet. Jedes Öffnen und jeder Download steht im Änderungsprotokoll, mit dem Zeitraum, ohne
Namen oder Beträge.

## Nachweise → Aufbewahrung

Hier legt der Verein fest, wie lange er personenbezogene Daten nach ihrem Ende aufbewahrt. Courtside
gibt keine Frist vor. Eine Kategorie ohne Frist bleibt unberührt, ganz gleich, wie alt ihre Daten
sind. Welche Frist rechtmäßig ist, entscheidet der Verein als Verantwortlicher. Das
[Datenschutz-Kit](privacy-kit.md) hilft beim Dokumentieren dieser Entscheidung, ersetzt aber keine
Rechtsberatung.

Es gibt drei Kategorien, jede mit einer Frist in Monaten von 1 bis 1200:

* **Buchungen** pseudonymisiert Buchungen und Serien, die vor der Frist endeten. Bucher, stornierende
  und verschiebende Konten, Notizen, mitspielende Mitglieder und die Namen von Gästen verschwinden.
  Karte, Plätze, Zeiten, Status und die Zahl der Gastplätze bleiben, deshalb rechnen Auslastung,
  Nutzung und Buchungszahlen weiter mit diesen Buchungen.
* **Ehemalige Mitglieder** entfernt eine Person, deren Mitgliedschaft vor der Frist endete und deren
  Konten sich seither nicht angemeldet haben und nicht neu angelegt wurden. Mit ihr verschwinden
  ihre Konten und alles, was an ihnen hängt.
* **Externe Konten** anonymisiert das Konto eines externen Spielers ohne jede Mitgliedschaft, das
  seit der Frist weder angelegt noch angemeldet wurde und keine eigene Buchung ab diesem Tag hat,
  auch keine anstehende. Name, E-Mail-Adresse, Benutzername und Passwort entfallen, seine Buchungen
  bleiben ohne Namen. Ein Konto, das der Spieler selbst geschlossen hat, ist schon anonym und zählt
  nicht mit. Ein Konto mit Guthaben bleibt, bis du es ausgezahlt hast. Die Einträge seines
  Guthabens bleiben ohne Begründung erhalten.

Lies vor dem Setzen einer Buchungsfrist, was dir danach fehlt: Für pseudonymisierte Zeiträume zählt
die Statistik keine aktiven Mitglieder mehr, und die Nutzung kann die Kapazität dieser Zeit keiner
Mitgliedsart mehr zuordnen. Eine Austrittsmeldung erledigt nicht die
Aufbewahrung: Wer geht, wird mit *Mitgliedschaft beenden* ausgetragen, und erst die Frist entfernt
die Person später.

Ein Lauf beginnt immer mit *Vorschau erstellen*. Die Vorschau ändert nichts. Sie zählt, wie viele
Buchungen, Serien, ehemalige Mitglieder, Konten und externe Konten ein Lauf jetzt erfassen würde, und nennt die
Personen, die er noch nicht erreicht, mit dem Grund:

* Ein Konto der Person hat die Rolle *Administrator*.
* Eine Buchung oder Serie, die bleibt, nennt die Person noch.
* Die Person wartet auf einen Platz.
* Ein Konto der Person hat Einträge im Guthaben. Sie werden nie gelöscht, deshalb bleibt die Person.

Über *Person öffnen* erreichst du die Person und kannst den Grund beheben. Erst wenn du im Formular
bestätigst, dass der Lauf nicht rückgängig zu machen ist, startet *Endgültig ausführen* genau diese
Vorschau. Fehlt eine frische Passwortbestätigung, fragt Courtside dein Passwort ab. Eine Vorschau
gilt 30 Minuten, nur das Konto, das sie erstellt hat, kann sie ausführen, und sie läuft höchstens
einmal. Wer sich seit der Vorschau wieder angemeldet hat, wird übersprungen und gezählt. Das
Änderungsprotokoll hält die gesetzten Fristen und die Zahlen eines Laufs fest, nie die Namen.

![Die Aufbewahrung mit ihren drei Kategorien und einer Frist je Kategorie.](screenshots/de/retention.png)

## Zwei Regeln, die überall gelten

Courtside bewahrt fachliche Historie auf. Deaktiviere Plätze, Buchungskarten und Konten oder lege
Regelwerke und Mitgliedsarten still. Beende Mitgliedschaften. Lösche diese Daten
nicht, wenn die Vergangenheit weiterhin nachvollziehbar bleiben soll. Personenbezogene Daten nach
Ablauf einer Frist entfernt allein die *Aufbewahrung*.

Eingabefehler bleiben korrigierbar. Ändere Namen, Benutzernamen und Datumsangaben in der
jeweiligen Verwaltung. Dafür ist kein direkter Datenbankzugriff nötig.

![Die bearbeitbare Mitgliedschaft mit Typ, Beginn, Ende und der Funktion zum Beenden.](screenshots/de/person-membership.png)
