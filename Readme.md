# EinkaufsApp (Offline-PWA)

Eine schnelle, **100 % lokale und offline-fähige Einkaufslisten-PWA** für den österreichischen Supermarktalltag — gebaut in reinem Vanilla HTML5, CSS3 und ES-Modulen (Zero-Build, kein Framework, keine Cloud, kein Konto).

## Highlights
- **Übersicht-Startbildschirm & Klienten-Tagesfilter:** Beim Start zeigt die App alle Klienten alphabetisch geordnet mit kompakten, einzeiligen Geschäfts-Kacheln (offene Listen inkl. Foto-Zettel zuerst grün hervorgehoben). Über den Filter links oben (*Alle Klienten ▾* / *Klienten (X/Y) ▾*) lassen sich gezielt einzelne Klienten oder per 1-Tap *Nur offene* einblenden.
- **Mandanten & Geschäfte:** Beliebig viele Klienten (z. B. *Privat*, *Oma*, *Familie*) mit eigenen Geschäfts-Listen (*Billa, Spar, Hofer, Lidl, Bipa, DM, Apotheke …*) und individuellem Supermarkt-Laufweg pro Geschäft.
- **Dreistufige Auswahllisten:** Gemeinsamer Grundkatalog + klientenspezifische Overrides + kuratierte Auswahllisten pro Klient & Geschäft inkl. 1-Tap-Bestückungsmodus.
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
| **Wischen nach links** *(Auswahlliste Geschäft/Klient)* | Artikel nur aus dieser Auswahlliste entfernen (Gesamtkatalog bleibt) |
| **Gedrückt halten auf Chips** | Geschäfts-Chips sortieren sich in der Einkaufsliste automatisch nach offenen Einträgen; feste Reihenfolge in der Auswahlliste sowie Kategorie-Chips per Long-Press umsortieren |
| **`⋮⋮`-Griff ziehen** | Laufweg pro Geschäft sowie Klienten und Geschäfte vertikal sortieren |
| **Schnelleingabe & Liste einfügen** | Versteht Mengen, Einheiten & Notizen, z. B. `250 g Faschiertes` oder `2x Milch (laktosefrei)` (Grundkatalog bleibt sauber); über das Clipboard-Icon neben der Kamera lässt sich in Einkaufsliste und Auswahlliste eine Textliste per 1-Tap einfügen |
| **Foto-Zettel (Durchstreichen)** | Tippen = rote Linie setzen · Mitte ziehen = verschieben · Linienenden ziehen = Länge anpassen · kurzer Tap = Linie entfernen |
| **Sonnen-Icon im Header** | Hält das Display beim Einkaufen aktiv (Screen Wake Lock, auf unterstützten Browsern) |
| **Android-Zurück-Geste** | Schließt der Reihe nach Foto-Zettel, offene Menüs/Sheets und Bestückungsmodus |
