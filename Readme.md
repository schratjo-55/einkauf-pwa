# EinkaufsApp (Offline-PWA)

Eine schnelle, **100 % lokale und offline-fähige Einkaufslisten-PWA** für den österreichischen Supermarktalltag — gebaut in reinem Vanilla HTML5, CSS3 und ES-Modulen (Zero-Build, kein Framework, keine Cloud, kein Konto).

## Highlights
- **Schlanke 2-Tab-Navigation & smarter Personen-Umschalter:** Die App startet immer direkt in der **Einkaufsliste** (2 Tabs: *Einkaufsliste* & *Auswahlliste*). Bei mehreren Personen zeigt der Header-Umschalter einen grünen Hinweis (`+N`), sobald bei anderen Personen noch Artikel offen sind; im Umschalter selbst stehen Personen mit offenen Einkäufen (inkl. klickbarer Geschäfts-Vorschau) automatisch ganz oben, während die Personenverwaltung sauber unter `⋮ → Personen` liegt.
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
| **Gedrückt halten auf Chips** | Geschäfts-Chips sortieren sich beim Öffnen der Einkaufsliste automatisch nach offenen Einträgen und bleiben beim Abhaken ruhig stehen; feste Reihenfolge in der Auswahlliste sowie Kategorie-Chips per Long-Press umsortieren |
| **`⋮⋮`-Griff ziehen** | Laufweg pro Geschäft sowie Personen und Geschäfte vertikal sortieren |
| **Schnelleingabe & Mehrfacheingabe** | Versteht Mengen, Einheiten, Notizen & Kommas, z. B. `2x Milch, Brot, 250 g Äpfel` oder `1,5 l Milch (laktosefrei)` (Grundkatalog bleibt sauber); über das Clipboard-Icon neben der Kamera lassen sich ganze Textlisten einfügen – auch über mehrere Personen & Geschäfte gleichzeitig mit `@ Frau Huber`, `# Billa Plus`, `# Spar`, `# Apotheke` (fehlende Personen/Geschäfte werden automatisch angelegt); in *Personen verwalten* lassen sich zusätzlich ganze Personenlisten in einem Schritt anlegen |
| **Foto-Zettel (Durchstreichen)** | Tippen = rote Linie setzen · Mitte ziehen = verschieben · Linienenden ziehen = Länge anpassen · kurzer Tap = Linie entfernen |
| **Display wach halten** *(im `⋮`-Menü)* | Hält das Display beim Einkaufen aktiv (Screen Wake Lock, auf unterstützten Browsern) |
| **Android-Zurück-Geste** | Schließt der Reihe nach Foto-Zettel, offene Menüs/Sheets, Personen-Filter und Artikel-Auswahl |
