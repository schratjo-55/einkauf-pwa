# EinkaufsApp (Offline-PWA)

Eine schnelle, **100 % lokale und offline-fähige Einkaufslisten-PWA** für den österreichischen Supermarktalltag — gebaut in reinem Vanilla HTML5, CSS3 und ES-Modulen (Zero-Build, kein Framework, keine Cloud, kein Konto).

## Highlights
- **Ein-Seiten-Einkaufszettel im Notizblatt-Design (v36–v37):** Im Alltag gibt es nur noch eine einzige, ruhige Hauptansicht – oben **Personen-** & **Geschäfts-Umschalter** neben dem `⋮`-Menü, in der Mitte ein durchgehendes **Notizblatt** mit feinen Schreiblinien, farbiger Personen-Randlinie und kompakter Mengen-Anzeige (`1×`, `300 g`, 1 Tap zum Ändern) statt Einzelkästen – im `⋮`-Menü per 1 Tap umschaltbar zwischen **Dunkles Notizbuch** und **Warmes Papier**. Ein Tap in **+ Artikel hinzufügen…** öffnet sofort die mitwachsende Auswahlliste des aktiven Geschäfts direkt darüber; die Katalog-Verwaltung liegt sauber unter **`⋮ → Katalog`**.
- **Automatische Kategorisierung ohne „Sonstiges“-Flut (v36):** Umfassendes österreichisches Offline-Wörterbuch (Supermarkt, DM/Drogerie, Apotheke) plus stille automatische KI-Nachsortierung im Hintergrund (`Gemini 4 Hydrogen`, falls API-Key aktiv) mit dauerhaftem Offline-Lernen in `learnedCategories`.
- **Optionaler KI-Zettel-Scan & Spracheingabe (Google AI Studio / Gemini API, BYOK, v31–v34):** Unter `⋮ → KI-Zettel-Scan (Gemini)` kann lokal ein eigener Gemini API-Key samt Modell (Standard: **Gemini 4 Neon** mit Denktiefe **Mittel**) hinterlegt und live getestet werden. Unten rechts bündelt ein einziger **📷-Button** das komplette Zettel-Erfassen (*Foto mit KI auslesen*, *Mit KI auslesen & Foto behalten*, *Nur als Foto-Zettel speichern* sowie *Textliste einfügen*); sind bereits Fotos gespeichert, öffnet 📷 direkt den Foto-Viewer. Zusätzlich sitzt rechts im Eingabefeld ein kompaktes **🎤-Symbol** für natürliche österreichische Sprachbefehle mit direktem Eintrag auf die Liste inkl. 4,5-s-Rückgängig. Der Key bleibt 100 % lokal auf dem Gerät (nie im JSON-Backup).
- **Personen & Geschäfte:** Beliebig viele Personen (z. B. *Privat*, *Oma*, *Familie*) mit eigenen Geschäfts-Listen (*Billa, Spar, Hofer, Lidl, Bipa, DM, Apotheke …*), individuellem Supermarkt-Laufweg pro Geschäft und direktem **Geschäft wechseln** im Artikel-Detail.
- **Handzettel-Turbo bei der Schnelleingabe:** Komma- oder semikolongetrennte Mehrfacheingaben wie `2x Milch, Brot, 250 g Äpfel` oder `1,5 l Milch, 0,5 kg Topfen, Brot` (mit Dezimalkomma-Schutz) werden in einem Schritt angelegt; Vorschläge funktionieren auch mit Mengenpräfix (z. B. `2x Mil`).
- **Offline-Foto-Zettel:** Handgeschriebene Einkaufszettel fotografieren oder aus der Galerie laden, heranzoomen und Artikel direkt mit verschiebbaren roten Durchstreich-Linien abstreichen.
- **100 % lokal & datensparsam:** Alle Daten liegen ausschließlich im Browser (`IndexedDB`). Export und Wiederherstellung erfolgen jederzeit per lokalem JSON-Backup (`⋮ → JSON-Export / JSON-Import`).

---

## Installation am Smartphone

### Android (Chrome)
1. App-Link in **Google Chrome** öffnen.
2. Oben rechts auf **`⋮`** tippen und **„App installieren“** (oder *„Zum Startbildschirm hinzufügen“*) wählen.
3. Bestätigen — die App startet anschließend im Vollbild-Modus und funktioniert vollständig offline.

### iOS / iPhone (Safari)
1. App-Link in **Safari** öffnen.
2. Unten in der Leiste auf das **Teilen-Symbol** (`↑`) tippen.
3. **„Zum Home-Bildschirm“** wählen und oben rechts mit **„Hinzufügen“** bestätigen.

> **Tipp zur Datensicherung:** Da alle Listen lokal am Gerät gespeichert sind, empfiehlt sich gelegentlich ein **JSON-Export** über `⋮ → JSON-Export` (Foto-Zettel bleiben lokal am Gerät).

---

## Automatische Updates
Sobald eine neue Version bereitsteht, erscheint oben automatisch ein unaufdringliches Banner **„Neue Version verfügbar – Aktualisieren“**. Ein Tap lädt die neue Version sauber nach — laufende Einkäufe werden niemals unerwartet unterbrochen.

---

## Gesten & Alltags-Tipps

| Aktion / Geste | Wirkung |
|---|---|
| **Wischen nach rechts** *(Einkaufsliste)* | Artikel als **Erledigt** abhaken (oder wieder auf *Offen* setzen) |
| **Wischen nach links** *(Einkaufsliste)* | Artikel als **Ausverkauft** markieren (mit 4,5-s-Rückgängig) |
| **Wischen nach links** *(Auswahlliste Geschäft/Person)* | Artikel nur aus dieser Auswahlliste entfernen (Gesamtkatalog bleibt) |
| **Person & Geschäft oben** | Personen- und Geschäfts-Dropdown sitzen kompakt nebeneinander im Header; beide öffnen sortierte Schnell-Umschalter (offene Einträge automatisch ganz oben); der Button links neben `⋮` schaltet direkt zwischen *Einkaufsliste* und *Auswahlliste* hin und her |
| **`⋮⋮`-Griff ziehen** | Laufweg pro Geschäft sowie Personen und Geschäfte vertikal sortieren |
| **Schnelleingabe, Sprache & Kamera** | Versteht Mengen, Einheiten, Notizen & Kommas (`2x Milch, Brot, 250 g Äpfel`); über **🎤** im Feld diktierst du Artikel (auch über Personen & Geschäfte) direkt auf die Liste; über das einzelne **📷**-Symbol rechts liest du Zettel per KI ein (wahlweise mit oder ohne Originalfoto), speicherst offline Foto-Zettel oder fügst Textlisten ein |
| **Foto-Zettel (Durchstreichen)** | Tippen = rote Linie setzen · Mitte ziehen = verschieben · Linienenden ziehen = Länge anpassen · kurzer Tap = Linie entfernen |
| **Display wach halten** *(im `⋮`-Menü)* | Hält das Display beim Einkaufen aktiv (Screen Wake Lock, auf unterstützten Browsern) |
| **Android-Zurück-Geste** | Schließt der Reihe nach Foto-Zettel, offene Menüs/Sheets, Personen-Filter und Artikel-Auswahl |
