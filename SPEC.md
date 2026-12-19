# Spezifikation: EinkaufsApp (Offline-First Android-PWA)

## 1. Projektziel & Rahmenbedingungen

Die **EinkaufsApp** ist eine rein lokale, offline-fähige Android-PWA zum Erstellen und Abarbeiten von Einkaufslisten im Einzelkauf für einen oder mehrere Klienten (Mandanten).

### Kernprinzipien
- **Tech-Stack:** Vanilla HTML5, CSS3, native ES-Module (`<script type="module">`), **Zero-Build**, kein Framework, keine externen Laufzeit-Abhängigkeiten oder CDNs (System-Font-Stack, Inline-SVGs).
- **Datenhaltung:** 100 % lokal im Browser via **IndexedDB** (`navigator.storage.persist()`). Kein Backend, keine Cloud-Synchronisation, kein Tracking.
- **Einzige optionale Netzwerkverbindung:** Direkter clientseitiger `fetch()`-Aufruf an die Google Gemini API beim Zettel-Scan (BYOK — Bring Your Own Key).
- **Hosting:** GitHub Pages (Repository `schratjo-55/einkauf-pwa`, voraussichtlicher Subpath `/einkauf-pwa/`). Alle Pfade in HTML, CSS, JS, Manifest und Service Worker müssen strikt **relativ** (`./...`) sein.

### Explizite Nicht-Ziele
- Kein Sammel-Einkauf über mehrere Klienten hinweg (immer strikter Einzelkauf pro aktivem Klienten).
- Keine Preise, Budgets, Kassabons oder Abrechnungsfunktionen.
- Keine Benutzerkonten, keine Multi-Device-Synchronisation.

---

## 2. Modularisierung & Dateistruktur

```text
/
├── SPEC.md                    # Diese technische Spezifikation
├── index.html                 # App-Shell, PWA-Meta-Tags, Grundstruktur & Modals
├── styles.css                 # Dark-Mode-Designsystem, Mobile-First-Layout, Gesten-Styles
├── manifest.webmanifest       # PWA-Manifest (relative Pfade, Standalone, Icons)
├── sw.js                      # Service Worker (App-Shell-Caching, Offline-Fähigkeit)
├── icons/                     # Statische PWA-Icons (Android Installierbarkeit)
│   ├── icon-192.png           # 192x192 PNG (any & apple-touch-icon)
│   ├── icon-512.png           # 512x512 PNG (any)
│   └── maskable-512.png       # 512x512 PNG (maskable, Safe-Zone)
└── js/
    ├── categories.js          # 10 Laufweg-Kategorien, AT-Wörterbuch, Matching, Collator
    ├── store.js               # IndexedDB (appState + scanPhotos), State-Logik, Import/Export
    ├── photoViewer.js         # Offline-Foto-Zettel: Canvas-Skalierung (1600 px), Zoom, Pan & rote Durchstreich-Linien
    ├── scanner.js             # Optionaler BYOK Gemini-2.5-Flash API-Client (M4)
    ├── ui.js                  # DOM-Rendering, Bottom-Sheets, Swipe-Gesten, Snackbar
    └── app.js                 # Bootstrap, Event-Orchestrierung, Wake Lock, SW-Registrierung
```

### Modul-Abhängigkeiten (zyklenfrei)

```mermaid
graph TD
    app["js/app.js (Orchestrator & Wake Lock)"] --> store["js/store.js (IndexedDB & State)"]
    app --> ui["js/ui.js (DOM, Gesten & Dialoge)"]
    app --> photoViewer["js/photoViewer.js (Zoom & Durchstreich-Linien)"]
    app --> scanner["js/scanner.js (Gemini API)"]
    app --> categories["js/categories.js (Kategorien & AT-Dict)"]
    store --> categories
    scanner --> categories
    ui --> categories
```

---

## 3. Datenhaltung & IndexedDB-Schema

- **Datenbankname:** `einkaufsapp-db`
- **Datenbankversion:** `1`
- **Speicher-Persistenz:** Beim Start fragt `store.init()` über `navigator.storage?.persisted()` den Status ab und ruft bei Bedarf `navigator.storage?.persist()` auf. Der Persistenzstatus sowie die geschätzte Speichernutzung (`navigator.storage?.estimate()`) werden im Einstellungsmenü angezeigt.
- **Schreib-Synchronisierung:** Alle Schreibzugriffe auf `appState` laufen in `js/store.js` über eine serialisierte Promise-Queue, damit schnelle Interaktionen (z. B. schnelles Tippen auf `+`/`–` oder mehrfaches Abhaken) keine IndexedDB-Race-Conditions verursachen.

### Object Stores

#### 1. `appState` (Key-Value Store ohne `keyPath`)
Enthält zwei getrennte Records:
- Key `"root"`: Der gesamte anwendungsrelevante Zustand (`AppState`) als atomares Objekt (ideal für konsistente Transaktionen und 1:1 JSON-Backups).
- Key `"secrets"`: Sensible lokale Zugangsdaten (`{ geminiApiKey: string }`), bewusst getrennt vom `"root"`-Record, damit der API-Key niemals versehentlich in ein JSON-Backup gelangt.

#### 2. `scanPhotos` (`keyPath: "id"`, Index `by_clientId` auf `clientId`)
Speichert echte, clientseitig auf max. **1600 px** längste Kante skalierte JPEG-`Blob`-Dateien (`quality: 0.82`) für Offline-Foto-Zettel pro `(clientId, shopId)` (inkl. mehrerer Seiten wie Vorder- und Rückseite) getrennt vom App-State:

```js
/**
 * @typedef {Object} PhotoMarker
 * @property {string} id // z. B. "mk_<uuid>"
 * @property {number} x  // Normalisierte X-Koordinate der Linienmitte (0.0–1.0, Enden geclampt auf 0.02–0.98)
 * @property {number} y  // Normalisierte Y-Koordinate der Linienmitte (0.0–1.0)
 * @property {number} w  // Normalisierte Linienbreite relativ zur Bildbreite (Default: 0.40, geclampt auf 0.12–0.92)
 *
 * @typedef {Object} ScanPhotoRecord
 * @property {string}        id         // z. B. "photo_<uuid>"
 * @property {string}        clientId   // Zugehöriger Klient
 * @property {string}        shopId     // Zugehöriges Geschäft dieses Klienten
 * @property {Blob}          blob       // Skaliertes JPEG-Blob (image/jpeg, max. 1600 px, unverändert bei Markern)
 * @property {number}        width      // Breite in px (<= 1600)
 * @property {number}        height     // Höhe in px (<= 1600)
 * @property {PhotoMarker[]} markers    // Verschiebbare & längenveränderbare rote Durchstreich-Linien (sofort persistiert)
 * @property {number}        createdAt  // Unix-Timestamp (ms)
 */
```

- **Abwärtskompatibilität:** Bestehende ältere Marker `{ id, x, y }` ohne `w` werden von `normalizePhotoMarkers` fehlerfrei mit `w: 0.40` (und Rand-Clamping auf `0.02–0.98`) übernommen; Alt-Datensätze ohne `markers` (oder mit altem `strokes`-Feld) werden weiterhin fehlerfrei mit `markers: []` behandelt.

- Anzeige im Vollbild-Viewer (`js/photoViewer.js`) über `URL.createObjectURL(blob)` mit sauberem `URL.revokeObjectURL(...)` beim Seitenwechsel und Schließen.
- **Kaskaden-Bereinigung:** Werden ein Klient oder ein Geschäft gelöscht (oder die Einkaufsliste des Geschäfts geleert), werden alle zugehörigen `scanPhotos` sauber aus IndexedDB entfernt.

### Datenmodell (`appState["root"]`)

```js
/**
 * @typedef {""|"dag"|"g"|"kg"|"Pkg."|"l"} UnitId
 *
 * @typedef {Object} Shop
 * @property {string}        id             // "shop_default" oder "shop_<uuid>"
 * @property {string}        name           // z. B. "Allgemein", "Billa", "Hofer"
 * @property {string[]}      selectionIds   // Kuratierte Auswahlliste für dieses Geschäft (baseId / clientItemId)
 * @property {CategoryId[]} [categoryOrder] // Optional: individuelle Laufweg-Reihenfolge für dieses Geschäft (Fallback: settings.categoryOrder -> DEFAULT_CATEGORY_ORDER)
 *
 * @typedef {Object} AppState
 * @property {number} schemaVersion                              // Aktuell: 3 (verlustfreie Migration von v1/v2)
 * @property {string} activeClientId                             // ID des aktiven Klienten
 * @property {Client[]} clients                                  // Mindestens 1 Klient
 * @property {BaseCatalogItem[]} baseCatalog                     // Gemeinsamer Grundkatalog
 * @property {ClientCatalogItem[]} clientCatalog                 // Klienten-Overrides & eigene Artikel
 * @property {Record<string, ShoppingListItem[]>} shoppingLists  // Key = clientId
 * @property {Record<string, CategoryId>} learnedCategories      // Key = normalizeItemName(name)
 * @property {AppSettings} settings                              // UI-/Geräteeinstellungen
 */

/**
 * @typedef {Object} Client
 * @property {string}   id           // "client_<uuid>"
 * @property {string}   name         // z. B. "Privat", "Frau Huber"
 * @property {string}   color        // Hex-Farbe für Farbpunkt aus kuratierter Dark-Mode-Palette
 * @property {Shop[]}   shops        // Standard: [{ id: "shop_default", name: "Allgemein", selectionIds: [] }]
 * @property {string}   activeShopId // Aktuell gewähltes Geschäft dieses Klienten
 * @property {string[]} selectionIds // Allgemeine kuratierte Auswahlliste dieses Klienten
 * @property {number}   createdAt
 */

/**
 * @typedef {Object} BaseCatalogItem
 * @property {string}     id         // "base_<uuid>"
 * @property {string}     name       // Artikelname
 * @property {CategoryId} category   // Eine der 10 festen Kategorie-IDs
 * @property {number}     defaultQty // Standardmenge (> 0, Dezimalwerte erlaubt, Default: 1)
 * @property {UnitId}     unit       // Einheit ("" = Stück, "dag", "g", "kg", "Pkg.", "l")
 * @property {string}     note       // Allgemeine Basis-Notiz (Default: "")
 * @property {number}     createdAt
 * @property {number}     updatedAt
 */

/**
 * @typedef {Object} ClientCatalogItem
 * @property {string}          id         // "cli_<uuid>"
 * @property {string}          clientId   // Zugehöriger Klient
 * @property {string|null}     baseRefId  // Referenz auf BaseCatalogItem.id (Override) oder null (rein klientenspezifisch)
 * @property {string|null}     name       // Bei Override: null = erbt Basisnamen; bei eigenem Artikel: Pflicht
 * @property {CategoryId|null} category   // Bei Override: null = erbt Basiskategorie
 * @property {number|null}     defaultQty // Bei Override: null = erbt Basis-Standardmenge
 * @property {UnitId|null}     unit       // Bei Override: null = erbt Basiseinheit; bei eigenem Artikel: Default ""
 * @property {string|null}     note       // null = erbt Basis-Notiz; string (auch "") überschreibt Basis-Notiz!
 * @property {boolean}         hidden     // Optional: Basisartikel für diesen Klienten ausblenden
 * @property {number}          updatedAt
 */

/**
 * @typedef {"open"|"done"|"out_of_stock"} ItemStatus
 *
 * @typedef {Object} ShoppingListItem
 * @property {string}     id         // "item_<uuid>"
 * @property {string}     shopId     // Geschäft dieses Klienten (Standard/Migration: "shop_default")
 * @property {{ baseId: string|null, clientItemId: string|null }|null} catalogRef
 * @property {string}     name
 * @property {number}     qty        // Positive Zahl (auch Dezimalwerte, z. B. 0.5 kg)
 * @property {UnitId}     unit       // "" = Stück, "dag", "g", "kg", "Pkg.", "l"
 * @property {string}     note       // Kurze Notiz (Default: "")
 * @property {CategoryId} category
 * @property {ItemStatus} status     // "open" | "done" | "out_of_stock"
 * @property {number}     addedAt
 * @property {number}     updatedAt
 */

/**
 * @typedef {Object} AppSettings
 * @property {boolean}      wakeLockEnabled         // Default: true
 * @property {boolean}      doneSectionOpen         // Default: true (einklappbar)
 * @property {CategoryId[]} categoryOrder           // Globaler Standard-Laufweg (Default: Standard-Reihenfolge aller 10 Kategorien; abwärtskompatibel migriert)
 * @property {boolean}      selectionBackfillV10Done // Einmaliges Migrations-Flag für den v10-Backfill bestehender Einkaufslisten in selectionIds
 * @property {string[]}     homeHiddenClientIds     // Ausgeblendete Klienten-IDs im Tagesfilter der Übersicht (v20; bei Migration & Klienten-Löschung bereinigt)
 */
```

---

## 4. Mandanten (Einzelkauf)

- **Schneller Klienten-Umschalter im Header:** Zeigt den aktiven Klienten mit farbigem Punkt (12 px) + Namen + Chevron.
- **Umschalt-Sheet:** 1 Tap auf den Header-Umschalter öffnet ein Bottom-Sheet mit:
  - allen Klienten (Farbpunkt, Name, Zähler offener Artikel),
  - sofortigem Wechsel per 1 Tap (`activeClientId` wird persistiert, Einkaufsliste, Auswahlliste und Scan-Foto-Button wechseln unmittelbar),
  - Aktionen zum Anlegen, Umbenennen, Farbwechsel, Löschen sowie Umsortieren von Klienten (`reorderClients` über ein links sitzendes `⋮⋮`-Griff-Icon mit `touch-action: none` nur am Griff).
- **Farbpalette (Dark-Mode-optimiert):** 8 gut unterscheidbare Farben (z. B. `#34d399`, `#60a5fa`, `#f472b6`, `#fbbf24`, `#a78bfa`, `#fb7185`, `#2dd4bf`, `#fb923c`).
- **Löschschutz:** Der letzte verbleibende Klient kann nicht gelöscht werden. Beim Löschen eines Klienten (mit Bestätigung) werden dessen `shoppingLists[clientId]`, alle `clientCatalog`-Einträge dieses Klienten und alle zugehörigen `scanPhotos` entfernt.
- **Erststart:** Startet mit dem Standard-Klienten („Privat“, `#34d399`), dem Standard-Geschäft „Allgemein“ (`shop_default`) sowie dem kuratierten österreichischen Standard-Grundkatalog (`DEFAULT_BASE_CATALOG_SEED`, 43 Alltagsartikel über alle Produkt-Kategorien) — über „Daten zurücksetzen → Grundkatalog komplett leeren“ ist jederzeit auch ein Start bei 0 möglich.
- **Geschäfts-Listen pro Klient:** Jeder Klient besitzt ein eigenes `shops`-Array (Standard/Migration: `[{ id: "shop_default", name: "Allgemein" }]`) sowie `activeShopId`. Direkt rechts neben dem Personen-Umschalter im Header sitzt (sobald außerhalb von `isSimpleMode`) der kompakte **Geschäfts-Umschalter** (`#shop-switcher-btn`: Name des aktiven Geschäfts, grüner Offen-Zähler aus `offene Artikel + Foto-Zettel` über `getAllScanPhotoCounts()` sowie dezenter grüner Indikatorpunkt, wenn bei der aktuellen Person noch weitere Geschäfte offen sind). Ein Tap öffnet den ruhigen Geschäfts-Umschalter (`openShopSwitcherSheet` via `buildShopSwitcherData`), der offene Geschäfte stabil absteigend nach Offen-Anzahl ganz oben und leere Geschäfte in manueller Reihenfolge darunter auflistet (inkl. „Geschäfte verwalten …“-Link). Einkaufsliste und Auswahlliste beziehen sich stets auf den aktiven Klienten und das aktuell gewählte Geschäft.

---

## 5. Katalog-System, Overrides & Suche (`de-AT`)

### Merge-Logik (`getMergedCatalog(clientId)`)
Für den aktiven Klienten wird dynamisch ein gemergter Katalog berechnet:
1. Für jeden Artikel in `baseCatalog` wird geprüft, ob ein Eintrag in `clientCatalog` mit `clientId === activeClientId && baseRefId === baseItem.id` existiert:
   - Falls `override.hidden === true`: Artikel wird für diesen Klienten ausgeblendet.
   - Falls Override vorhanden: Jedes Feld (`name`, `category`, `defaultQty`, `unit`, `note`) nutzt den Override-Wert, sofern dieser `!== null && !== undefined` ist; andernfalls wird der Basiswert geerbt. Insbesondere überschreibt eine Klienten-Notiz (`override.note`, inklusive leerem String `""`) die Basis-Notiz.
   - Ergebnis trägt `source: "override"` (sonst `"base"`).
2. Alle rein klientenspezifischen Artikel (`clientId === activeClientId && baseRefId === null && !hidden`) werden mit `source: "client"` ergänzt.

### Bearbeitungsverhalten
- Wird ein Basisartikel aus der Auswahlliste heraus für den aktiven Klienten angepasst (z. B. klientenspezifische Notiz „laktosefrei“), legt das System standardmäßig einen **Klienten-Override** (`baseRefId`) an, sodass andere Klienten unbeeinflusst bleiben.
- Im Bearbeiten-Sheet gibt es zusätzlich einen klaren Umschalter / Button **„Für alle Klienten (Grundkatalog) speichern“** sowie bei bestehenden Overrides **„Override zurücksetzen“**.
### Dreistufige kuratierte Auswahllisten
Um auch bei großen Grundkatalogen (75+ Artikel) im Alltag übersichtlich zu bleiben, unterstützt die App drei Ebenen:
1. **`<Geschäft>` (geschäftsspezifische Auswahlliste, nur bei `activeShopId !== "shop_default"`):** Zeigt nur Artikel, deren Katalog-ID (`baseId` bzw. `clientItemId`) in `activeShop.selectionIds` enthalten ist.
2. **`<Klient>` (Klienten-Auswahlliste):** Zeigt die Vereinigungsmenge aus `activeClient.selectionIds`, allen `shop.selectionIds` dieses Klienten sowie allen rein klientenspezifischen Artikeln (`baseId === null`).
3. **`Gesamt` (Gesamtkatalog):** Zeigt den kompletten gemergten Katalog (`baseCatalog` + rein klientenspezifische Artikel des aktiven Klienten).

- **Automatisches Lernen in die Auswahlliste (`ensureItemInSelection`):** Jeder Weg, der einen Artikel auf eine Einkaufsliste legt (Bulk-Text-Import mit Ziel `shopping_list`, Schnelleingabe über das untere Such-/Hinzufügen-Feld, 1-Tap auf einen Artikel in der Auswahlliste auch aus `Gesamt`, sowie Neuanlage `+ Neu` mit aktivierter Checkbox „Direkt auf Einkaufsliste legen“), prüft case-insensitiv (`de-AT`), ob der Artikel bereits in `baseCatalog` oder `clientCatalog` existiert (sonst einmalige Neuanlage in `baseCatalog` mit `detectCategory` inkl. `learnedCategories`), und ergänzt dessen ID automatisch in `shop.selectionIds` (bei `shop_default` in `client.selectionIds`). Bestehende Einkaufslisten werden in `migrateState` einmalig über `settings.selectionBackfillV10Done` abgeglichen, sodass manuell später wieder entfernte Einträge nicht erneut hineingezogen werden.
- **Automatischer Fallback:** Beim Wechsel des Klienten oder Geschäfts (und beim Start/Import) wählt die App automatisch die spezifischste nicht-leere Ebene (`<Geschäft>` → sonst `<Klient>` → sonst `Gesamt`).
- **Ungenutzte Gesamtkatalog-Artikel erkennen & bereinigen (`getUnusedBaseCatalogItems`, `purgeUnusedBaseCatalogItems`):** Identifiziert alle `baseCatalog`-Artikel, die weder in einer `client.selectionIds` noch in einer `shop.selectionIds` irgendeines Klienten vorkommen und nicht aktiv (`open` oder `out_of_stock`) auf einer Einkaufsliste referenziert sind (per ID oder normalisiertem Namen), und entfernt sie auf Wunsch in einem Schritt inkl. 4,5-s-Undo-Snackbar.
- **Gezieltes Entfernen aus Geschäfts- & Klienten-Auswahlliste (ohne Einfluss auf den Gesamtkatalog):**
  - `removeItemFromShopSelection(clientId, shopId, itemId)`: Entfernt den Artikel ausschließlich aus `shop.selectionIds` dieses einen Geschäfts; `baseCatalog`, `client.selectionIds` sowie alle anderen Geschäfte und Klienten bleiben unberührt (inkl. 4,5-s-Undo-Snackbar).
  - `removeItemFromClientSelection(clientId, itemId)`: Entfernt den Artikel aus `client.selectionIds` sowie aus allen `shop.selectionIds` dieses Klienten; `baseCatalog` und andere Klienten bleiben unberührt. Rein klientenspezifische Artikel (`baseId === null`) werden vor dem Entkoppeln duplikatfrei in `baseCatalog` übernommen, sodass sie im Gesamtkatalog erhalten bleiben (inkl. 4,5-s-Undo-Snackbar).
- **Endgültiges globales Löschen (`deleteBaseItem` / `deleteClientItem`, 2-Tap + Undo + Kaskade):** Im Bearbeiten-Sheet (`✎`) bleibt das endgültige Löschen aus dem Gesamtkatalog als klar abgesetzte Gefahrenaktion per 2-Tap-Bestätigung (**„Endgültig aus Gesamtkatalog löschen“** → **„Wirklich für alle löschen?“**) erhalten — inklusive **4,5-s-Undo-Snackbar** mit vollständiger Snapshot-Wiederherstellung (`baseCatalog`, `clientCatalog`, `shoppingLists`, `clients` inkl. aller `selectionIds`). Bei Grundkatalog-Artikeln werden der Eintrag aus `baseCatalog`, alle zugehörigen Overrides in `clientCatalog` sowie die ID aus allen `client.selectionIds` und `shop.selectionIds` bereinigt und bestehende Einkaufslisten-Einträge sauber von `catalogRef` entkoppelt, sodass sie fehlerfrei als eigenständige Posten erhalten bleiben; bei rein klientenspezifischen Artikeln wird nur der jeweilige Eintrag aus `clientCatalog` sowie aus `selectionIds` entfernt und entkoppelt.
- Neue Artikel können wahlweise nur zur aktuellen Einkaufsliste, in den Grundkatalog oder als rein klientenspezifischer Artikel gespeichert werden (beim Schnellanlegen über die Eingabeleiste: direkt auf Einkaufsliste + optional per Toggle/Default im Katalog).

### Suche & Sortierung
- Sortierung erfolgt konsistent über `new Intl.Collator('de-AT', { sensitivity: 'base', numeric: true })`.
- Suche matcht normalisiert gegen `name` und `note`:
  1. Prefix-Treffer im Artikelnamen (sortiert nach `de-AT`),
  2. Substring-Treffer im Artikelnamen (sortiert nach `de-AT`),
  3. Treffer in der (gemergten) Notiz (sortiert nach `de-AT`).
- Gibt es keinen exakten Namenstreffer, erscheint eine direkte Schnell-Aktion **„+ `<Eingabe>` hinzufügen“** inkl. automatisch vorgeschlagener Kategorie.

---

## 6. Supermarkt-Kategorien & Offline-Klassifizierung (`js/categories.js`)

### 11 Kategorien in individueller Laufweg-Reihenfolge pro Klient & Geschäft (`shop.categoryOrder`)
Die Standard-Laufweg-Reihenfolge ist fest definiert und kann pro `(Klient, Geschäft)` individuell per touch-sicherem Drag & Drop umsortiert, auf den globalen Standard zurückgesetzt oder als Standard für alle übernommen werden. `getOrderedCategories(state, clientId, shopId)` wertet kaskadierend aus: `shop.categoryOrder` → `settings.categoryOrder` → `DEFAULT_CATEGORY_ORDER`. Sowohl die Einkaufsliste als auch die Kategorie-Filterchips in der Auswahlliste nutzen durchgängig `getOrderedCategories(state, activeClientId, activeShopId)`. Fehlende/neue Kategorie-IDs werden automatisch am Ende in Standardreihenfolge ergänzt, ungültige IDs ignoriert.

| # | `CategoryId` | Anzeigename | Beispielbegriffe (AT) |
|---|---|---|---|
| 1 | `produce` | Obst & Gemüse | Paradeiser, Erdäpfel, Karfiol, Melanzani, Marillen, Vogerlsalat, Kren, Schwammerl |
| 2 | `bakery` | Brot & Gebäck | Semmeln, Kornspitz, Salzstangerl, Weckerl, Kipferl, Schwarzbrot, Topfengolatsche |
| 3 | `dairy` | Kühlregal & Milch | Vollmilch, Topfen, Schlagobers, Sauerrahm, Teebutter, Bergkäse, Liptauer, Eier, Germ |
| 4 | `meat_fish` | Fleisch/Wurst/Fisch | Faschiertes, Extrawurst, Leberkäse, Käsekrainer, Frankfurter, Beinschinken, Hendl, Lachs |
| 5 | `service_counter` | In Bedienung | Alle Feinkost-/Bedienungstheken-Artikel (automatisch erkannt bei „In Bedienung“ / „Feinkost“ in Name oder Notiz) |
| 6 | `frozen` | Tiefkühl | TK-Spinat, TK-Erbsen, Pommes, Fischstäbchen, Speiseeis, TK-Pizza, Germknödel |
| 7 | `dry_baking` | Trockensortiment & Backen | Glattes/Griffiges Mehl, Staubzucker, Grieß, Fleckerl, Semmelbrösel, Reis, Kaffee, Müsli |
| 8 | `canned_oils_spices` | Konserven/Öle/Gewürze | Kürbiskernöl, Olivenöl, Essig, Estragonsenf, Paradeismark, Essiggurkerl, Suppenwürfel |
| 9 | `beverages` | Getränke | Mineralwasser, Almdudler, Holundersirup, Apfelsaft, Bier, Grüner Veltliner, Eistee |
| 10 | `drugstore_household` | Drogerie & Haushalt | Klopapier, Küchenrolle, Wettex, Spülmittel, Waschmittel, Müllsäcke, Zahnpasta, Shampoo |
| 11 | `other` | Sonstiges | Fallback für nicht zuordenbare Artikel |

### Normalisierung & Offline-Zuordnung (`categorizeItem` / `detectCategory`)
1. **Normalisierung (`normalizeItemName`):** Trim, Kleinschreibung (`toLocaleLowerCase('de-AT')`), Mehrfach-Leerzeichen kollabieren, führende/nachgestellte Satzzeichen entfernen.
2. **Priorität 1 — Selbstlernend (`learnedCategories`):** Exakter Treffer für `normalizeItemName(name)` gewinnt immer.
3. **Priorität 2 — Österreichisches Keyword-Wörterbuch:**
   - Exakter Match gegen Wörterbuch-Einträge.
   - Mehrwort-Phrasen-Match (z. B. `"tk pizza"`, `"grüner veltliner"`, `"glattes mehl"`).
   - Wortgrenzen- bzw. Komposita-Match (z. B. Präfix-/Suffix-sicher, sodass kurze Wörter wie `"eis"` **nicht** fälschlich `"reis"` oder `"fleisch"` treffen!). Bei mehreren Treffern gewinnt das spezifischste (längste) Keyword.
4. **Priorität 3 — Fallback:** `'other'`.
5. **Live-Auto-Kategorisierung im Artikel-Dialog:** Beim Tippen im Namensfeld von „Neuer Katalog-Artikel“ ermittelt `detectCategory(name, learnedCategories)` (Alias für `categorizeItem`) live die passende Kategorie (`Kategorie: … (Auto)`). Sobald der Nutzer im Dropdown eine Kategorie manuell auswählt, stoppt das automatische Überschreiben für diesen Dialog-Durchlauf (`manualCategorySelected = true`).

### Selbstlern-Mechanismus
- Ändert der Nutzer manuell die Kategorie eines Artikels (im Artikel-Detail-Sheet, im Katalog-Editor oder im Zettel-Scan-Vorschau-Dialog), wird `learnedCategories[normalizeItemName(name)] = categoryId` dauerhaft in `appState` gespeichert.
- Bei künftigen Eingaben, Bulk-Importen und Zettel-Scans wird diese gelernte Kategorie automatisch angewendet.

---

## 7. Backup, JSON-Import & Bulk-Text-Import

### JSON-Backup & Import
- **Export:** Erzeugt `einkaufsapp-backup-YYYY-MM-DD.json` mit:
  ```json
  {
    "app": "EinkaufsApp",
    "schemaVersion": 3,
    "exportedAt": "2026-12-10T18:00:00.000Z",
    "data": { "...": "Inhalt von appState['root'] (Klienten & Geschäfte inkl. selectionIds, Katalog, Listen, gelernte Kategorien, Einstellungen)" }
  }
  ```
  - **Sicherheit & Größe:** `secrets` (`geminiApiKey`) und binäre `scanPhotos`-Blobs werden bewusst **nicht** exportiert (Hinweis im Menü, dass Fotos lokal am Gerät bleiben).
- **Import:** Liest eine `.json`-Datei, validiert Struktur (`app === "EinkaufsApp"`, unterstützte `schemaVersion`, Pflichtfelder), migriert abwärtskompatibel (v1/v2/v3) über `migrateState` (inkl. verlustfreier Ergänzung von `selectionIds`) und zeigt vor dem Überschreiben eine Vorschau/Bestätigung (Anzahl Klienten, Katalogartikel, offene Posten).
  - Der lokal gespeicherte `geminiApiKey` in `appState["secrets"]` bleibt unverändert erhalten; verwaiste `scanPhotos` nicht mehr vorhandener Klienten werden bereinigt.

### Bulk-Text-Import (kontextsensitiv, ein Artikel pro Zeile)
- Erreichbar über das `⋮`-Menü sowie direkt über den **„Liste einfügen“**-Icon-Button (`#bulk-import-btn`) neben dem unteren Eingabefeld in Einkaufsliste und Auswahlliste (öffnet exakt denselben Handler mit kontextsensitiv vorausgewähltem Ziel).
- Mehrzeiliges Textfeld zum Einfügen beliebiger Listen (z. B. aus WhatsApp/Notizen), ein Artikel pro Zeile — inkl. **1-Tap-Button „Einfügen“** (`navigator.clipboard.readText()`) direkt rechts in der Label-Zeile über dem Textfeld (hängt bei bestehendem Inhalt mit Zeilenumbruch an; bei fehlender Berechtigung kurzer Toast).
- **Kontext-Automatik & klare Ziel-Steuerung (v29):**
  - Aktiver Tab *Einkaufsliste* → festes Ziel `shopping_list` (`Einkaufsliste · {Klient} / {Geschäft}`, dynamisch aktualisiert bei `@ Person` / `# Geschäft`) – ohne ablenkende `Gesamtkatalog`-Auswahl.
  - Aktiver Tab *Auswahlliste* mit Scope *Geschäft* → Standardziel `shop_selection` (`Auswahlliste · {Klient} / {Geschäft}`) + Option `Gesamtkatalog`.
  - Aktiver Tab *Auswahlliste* mit Scope *Klient* → Standardziel `client_selection` (`Auswahlliste · {Klient}`) + Option `Gesamtkatalog`.
  - Aktiver Tab *Auswahlliste* mit Scope *Gesamt* → festes Ziel `base_catalog` (`Ziel: Gesamtkatalog (alle Personen)`).
- **Preisfreie Auswahlliste (`stripPricesFromNote`, v29):** Preis- und Aktionspreis-Angaben (z. B. `Aktion 2,99 €`, `ab 2 Pkg. 2,89 €`, `0,75 €`, `1+1 Aktion 3,99 €`) bleiben auf der aktuellen **Einkaufsliste** vollständig erhalten, werden aber beim automatischen Übernehmen in den Grundkatalog bzw. die Auswahlliste (`ensureItemInSelection`, Katalog-Bulk-Import sowie Migration bestehender Katalogeinträge) automatisch aus der Notiz entfernt – dauerhafte Produktinfos (`500 g Tasse`, `In Bedienung`, `Clever · 125 g`, `0,5 l`) bleiben bestehen.
- **Sprechender Primär-Button & 4,5-s-Undo:** Der Submit-Button im Sticky-Footer nennt dynamisch Anzahl und Ziel (z. B. `5 Artikel → Einkaufsliste „Lidl“`, `4 Artikel → Auswahlliste „Lidl“`, `15 Artikel → Gesamtkatalog`); jeder Bulk-Import bietet eine **4,5-s-Undo-Snackbar** mit vollständiger Snapshot-Wiederherstellung.
- **Zeilen-Parser & duplikatfreie Import-Logik (offline, `de-AT`):**
  - Bereinigt Leerzeilen, führende Aufzählungszeichen (`- `, `• `, `* `, `1. `, `[ ] `, `[x] `) und überflüssige Leerzeichen; extrahiert Mengen/Einheiten (`dag`, `g`, `kg`, `l`, `Pkg.`) sowie Klammer-Notizen.
  - **Multi-Personen- & Multi-Geschäfts-Abschnitte (`@ Person` & `# Geschäft`, v25–v27):** Überschriften im Format `@ <Name>` (oder `Person: <Name>`) ordnen alle nachfolgenden Geschäfte und Artikel automatisch genau dieser Person zu – unabhängig davon, welche Person aktuell in der App ausgewählt ist. Noch nicht vorhandene Personen werden dabei automatisch mit eigener Farbe angelegt; reine `@ <Name>`-Zeilen oder der dedizierte Dialog **„Mehrere Personen aus Liste einfügen“** im Sheet *Personen verwalten* legen beliebig viele Personen direkt aus einer Namensliste duplikatfrei an. Überschriften im Format `# Geschäft` (auch `##`/`###`, optional mit `:`) gruppieren nachfolgende Artikel innerhalb eines einzigen Einfügevorgangs nach Geschäft (für `shopping_list`, `shop_selection` und `client_selection`; bei `base_catalog` werden Personen- und Geschäfts-Überschriften ignoriert). Bestehende Personen & Geschäfte werden case-insensitiv (`de-AT`) zugeordnet, identische Abschnitte über mehrere Seiten automatisch zusammengeführt und noch fehlende Personen/Geschäfte direkt mit angelegt – vollständig rückgängig machbar über die 4,5-s-Undo-Snackbar (inkl. Wiederherstellung von `activeClientId`). Duplikate werden pro `(Person, Geschäft)` geprüft.
  - **`base_catalog`:** Legt nur fehlende Artikel im `baseCatalog` an (`detectCategory` inkl. `learnedCategories`); bestehende werden gezählt und übersprungen.
  - **`shop_selection` / `client_selection`:** Prüft gegen `baseCatalog` und `clientCatalog`; existierende Artikel werden **ohne** neuen Katalog-Eintrag direkt per bestehender ID in `activeShop.selectionIds` bzw. `activeClient.selectionIds` ergänzt; fehlende werden einmalig im `baseCatalog` angelegt und sofort zugeordnet.
  - **`shopping_list`:** Überspringt bereits offene Einträge derselben `(clientId, shopId)`-Liste (reaktiviert erledigte/ausverkaufte sauber), nutzt vorhandene Katalog-Kategorien und übernimmt jeden importierten Artikel automatisch via `ensureItemInSelection` duplikatfrei in `baseCatalog` (falls neu) und `shop.selectionIds` (bzw. `client.selectionIds` bei `shop_default`).

---

## 8. Offline-Foto-Zettel & optionaler KI-Zettel-Scan

### 8.1 Offline-Foto-Zettel mit Zoom & roten Durchstreich-Linien (100 % lokal, ohne API)
- **Kamera- & Galerie-Auswahl:** Ein `<input type="file" accept="image/*">` bewusst **ohne** starres `capture`-Attribut, damit Android Chrome sowohl direkte Kameraaufnahme als auch bereits empfangene Galerie-/WhatsApp-Fotos anbietet.
- **Kamera-Button & Schnellzugriff:**
  - Sind für `(activeClientId, activeShopId)` noch keine Fotos gespeichert, öffnet ein Tap direkt die Foto-Auswahl und zeigt das gespeicherte Bild sofort im Vollbild-Viewer.
  - Existieren bereits Fotos, zeigt der Kamera-Button ein Zähler-Badge (z. B. `1` oder `2`) und öffnet direkt den Vollbild-Viewer (inkl. `+ Foto`-Button für weitere Seiten). Zusätzlich erscheint oben in der Einkaufsliste ein kompakter Zettel-Chip (`Foto-Zettel (N)`), und die gespeicherte Foto-Anzahl wird über `getAllScanPhotoCounts()` im Geschäfts-Chip, im unteren Einkaufsliste-Tab-Badge sowie in der Klienten-/Geschäfte-Übersicht zu den offenen Artikeln hinzugezählt (`offene Artikel + photoCount`).
- **Clientseitige Skalierung (`js/photoViewer.js`):** EXIF-korrektes Laden via `createImageBitmap`, proportionale Canvas-Skalierung auf maximal **1600 px** längste Kante (kein Upscaling) und Speicherung als JPEG-`Blob` (`quality: 0.82`) in `scanPhotos`.
- **Vollbild-Zettel-Viewer (`js/photoViewer.js`):**
  - **Zwei Modi in einhandbedienbarer Bottom-Toolbar:**
    - **Lesen / Zoomen (Standard beim Öffnen):** Pinch-to-Zoom (2 Finger, `1×`–`4×`), Doppeltipp (`1×` ↔ `2,5×`) und flüssiges 1-Finger-Panning ohne versehentliche Markierungen.
    - **Durchstreichen (vektor-scharfe rote SVG-Linien):**
      - 2-Finger-Pinch-to-Zoom und 2-Finger-Panning bleiben jederzeit aktiv und brechen laufende 1-Finger-Gesten sauber ab.
      - **Darstellung:** Horizontale, vektor-scharfe SVG-Linie mit abgerundeten Enden (`stroke-linecap="round"`), Farbe `#ef4444` bei ~88 % Deckkraft (Text bleibt lesbar), dunkler Kontrastrand (`rgba(0, 0, 0, 0.55)`), proportionale Strichstärke (~1,0 % der Bildbreite, in Basis-SVG-Einheiten auf `3–6 px` geclampt) sowie dezente Endpunkte (plus Fokus-Glow beim Ziehen/Resizen).
      - **1-Finger-Tap auf freie Bildfläche:** Setzt eine neue rote Durchstreich-Linie mit Standardbreite `0.40` zentriert auf die exakt umgerechnete Bildkoordinate (`x` automatisch so geclampt, dass die Linie innerhalb `0.02–0.98` bleibt).
      - **Hit-Testing:** Großzügige Touch-Trefferzone entlang der gesamten Linie (`>= 24 px` vertikaler Radius in Bildschirmkoordinaten).
      - **1-Finger-Drag im mittleren Bereich (`> 6 px`):** Verschiebt die gesamte Linie flüssig mit Rand-Clamping innerhalb des Bildes (`0.02–0.98`).
      - **1-Finger-Drag an den äußeren Enden (`~18 px` Bildschirmradius um linkes/rechtes Ende, aktiv ab `>= 72 px` Bildschirmlänge):** Verändert die Linienlänge (`w` zwischen `0.12` und `0.92`) unter Verankerung des gegenüberliegenden Endes.
      - **Kurzer 1-Finger-Tap (`<= 6 px`) auf bestehender Linie:** Entfernt genau diese Linie.
  - **Persistenz:** Alle Marker `{ id, x, y, w }` werden sofort nach jeder Änderung (Setzen, Verschieben, Länge ändern, Entfernen, Leeren) seriell über `photoWriteQueue` (`updateScanPhotoMarkers`) in IndexedDB gespeichert; das Original-`Blob` bleibt unverändert.
  - **Aktionen:** Rückgängig (stellt vorherigen `markers`-Snapshot für Setzen, Verschieben, Länge ändern, Entfernen & Leeren wieder her), Alle entfernen (2-Tap-Bestätigung), `+ Foto`, Foto löschen (2-Tap-Bestätigung), Seiten-Navigation (`1 / 2`) bei mehreren Fotos sowie striktes `URL.revokeObjectURL(...)` beim Schließen/Wechseln.

### 8.2 Optionaler KI-Zettel-Scan (BYOK über Google AI Studio / Gemini API, umgesetzt in v31)
- **Zugangsdaten & Sicherheit (`appState["secrets"]`):** Unter `⋮ → KI-Zettel-Scan (Gemini)` (`openAiSettingsSheet`) werden `geminiApiKey`, `geminiModel` (Standard: `gemini-4-neon`, weitere kuratierte Optionen inkl. `gemini-4-hydrogen`, `gemini-4-carbon`, `gemini-3-flash-preview`, `gemini-3.1-pro-preview`, `gemini-2.5-flash` plus Live-Abruf über `GET /v1beta/models`) sowie `geminiThinkingLevel` (`low` / `medium` / `high`, Standard: `medium`) ausschließlich im getrennten IndexedDB-Record `appState["secrets"]` gespeichert — **niemals** im JSON-Backup und **niemals** als URL-Parameter (`x-goog-api-key`-Header).
- **Live-Verbindungstest:** `testGeminiConnection()` sendet einen minimalen Testaufruf (`Antworte nur mit OK.`) und zeigt sofort Latenz & Status (oder konkrete deutsche HTTP-Fehlerhinweise inkl. Referrer-/Prepaid-Tipp).
- **Mehrseitiger Zettel-Scan (`js/scanner.js`):** Über **„Foto-Scan“** direkt in *Liste einfügen* (Multi-Select für Vorder- & Rückseite) oder **„KI-Scan“** im Vollbild-Foto-Viewer werden die Bilder clientseitig auf max. `1600 px` JPEG (`quality: 0.82`) skaliert und in einem einzigen `generateContent`-Aufruf ausgelesen (`thinkingLevel` bei Gemini 3/3.1/4, `thinkingBudget` bei Gemini 2.5). Das Modell liefert direkt bereinigten Bulk-Text (`@ Person`, `# Geschäft`, `Menge Einheit Artikel (Notiz)` inkl. `In Bedienung`, durchgestrichene Zeilen ignoriert), der sofort in die Live-Vorschau von *Liste einfügen* geladen wird (1 Tap zum Übernehmen, 4,5-s-Undo).
- **Spracheingabe per Mikrofon (v33):** Rechts im unteren Eingabefeld der *Einkaufsliste* sitzt (solange kein Text getippt wird) das kompakte Mikrofon-Icon `#voice-input-btn`. 1× Tippen startet eine `MediaRecorder`-Aufnahme (`audio/webm;codecs=opus` bzw. `audio/mp4`, max. 60 s, roter Puls + Sekundenzähler); ein zweiter Tap stoppt die Aufnahme, schließt alle Mikrofon-Tracks sofort und sendet das Audio über `transcribeVoiceShoppingAudio()` direkt an das konfigurierte Gemini-Modell (`resolveVoiceThinkingLevel()` für ~1–2 s Antwortzeit). Erkannte Artikel (inkl. optional angesagter `@ Person`, `# Geschäft` und `In Bedienung`) werden sofort per `importBulkEntries(..., 'shopping_list')` auf die Einkaufsliste übernommen – inkl. 4,5-s-Undo-Snackbar.

### Ablauf
1. **Kamera-Upload:** Tippen auf den Kamera-Button in der Daumenzone:
   - Prüft zuerst, ob ein lokaler API-Key gespeichert ist (falls nicht: Hinweis-Dialog mit Direkt-Sprung zum API-Key-Feld in den Einstellungen) und ob `navigator.onLine === true`.
   - Öffnet `<input type="file" accept="image/*" capture="environment">` für die Rückkamera (zusätzlich Option „Aus Galerie wählen“ ohne `capture`, z. B. für per Messenger erhaltene Zettel-Fotos).
2. **Clientseitige Canvas-Skalierung (`js/scanner.js`):**
   - Lädt das Bild EXIF-orientierungskorrekt via `createImageBitmap(file)` (Fallback: `HTMLImageElement`).
   - Skaliert proportional auf maximal **1280 px** längste Kante (keine Hochskalierung kleinerer Bilder).
   - Exportiert via `canvas.toBlob(..., 'image/jpeg', 0.82)` als JPEG-`Blob` (für `scanPhotos`) und erzeugt daraus die Base64-Daten für die API.
   - Gibt Bitmap-/ObjectURL-Speicher sofort wieder frei.
3. **Direkter API-Aufruf (`fetch()`):**
   - URL: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`
   - Authentifizierung: HTTP-Header `x-goog-api-key: <localApiKey>` (niemals als URL-Parameter, niemals im Repo).
   - Timeout: `AbortController` mit 30 Sekunden Limit + sichtbarer „Abbrechen“-Button im Lade-Overlay.
   - `generationConfig`:
     - `temperature: 0.1`
     - `thinkingConfig: { thinkingBudget: 0 }` (geringe Latenz & Kosten bei strukturierter Extraktion)
     - `responseMimeType: "application/json"`
     - `responseSchema`:
       ```json
       {
         "type": "ARRAY",
         "items": {
           "type": "OBJECT",
           "properties": {
             "name": { "type": "STRING" },
             "qty": { "type": "INTEGER" },
             "note": { "type": "STRING" },
             "category": {
               "type": "STRING",
               "enum": [
                 "produce",
                 "bakery",
                 "dairy",
                 "meat_fish",
                 "frozen",
                 "dry_baking",
                 "canned_oils_spices",
                 "beverages",
                 "drugstore_household",
                 "other"
               ]
             }
           },
           "required": ["name", "qty", "note", "category"]
         }
       }
       ```
   - **Prompt-Instruktion:** Österreichische Artikelnamen beibehalten, **durchgestrichene Einträge auf dem Zettel strikt ignorieren**, `qty` als positive Ganzzahl (Default `1`; Gewichts-/Packungsangaben wie `"500g"` oder `"1 Pkg."` in `note`), `category` strikt aus den 10 IDs wählen, unleserliches mit `?` in `note` markieren.
   - **Lokale Nachbearbeitung:** Validierung des JSON-Arrays, `qty = Math.max(1, Math.round(qty) || 1)`, Abgleich gegen `learnedCategories` (gelernte Kategorie überschreibt unsichere Zuordnung) und Katalog-Hinweise.
   - **Fehlerbehandlung:** Klare deutsche Fehlermeldungen für Offline, Timeout, 400/401/403 (ungültiger API-Key), 429 (Limit erreicht) und sonstige Netzwerk-/Parse-Fehler.
4. **Vorschau- & Editier-Dialog:**
   - Zeigt oben ein aufklappbares Vorschaubild des gescannten Zettels (Tap öffnet Vollbild-Zoom).
   - Listet alle erkannten Artikel mit Checkbox, editierbarem Namen, `–`/`+` Menge, editierbarer Notiz und Kategorie-Select.
   - Button **„+ Artikel hinzufügen“** für ggf. übersehene Zeilen.
   - **Zielauswahl für markierte Artikel:** Im Vorschau-Dialog ist wählbar, ob die markierten Artikel übernommen werden in:
     - **Nur Einkaufsliste** (Standard),
     - **Nur Klienten-Katalog**, oder
     - **Einkaufsliste & Klienten-Katalog** (beides).
   - **„Übernehmen“**: Übernimmt alle angehakten Artikel in das gewählte Ziel für den aktiven Klienten (bei manuellem Ändern einer Kategorie wird diese in `learnedCategories` gelernt). Sofern Artikel auf die Einkaufsliste übernommen werden, wird das skalierte JPEG-`Blob` temporär in `scanPhotos` für diesen Klienten gespeichert.
   - **„Abbrechen“**: Verwirft Scan-Ergebnis und Foto ohne Speicherung.
5. **Temporäre Originalfoto-Anzeige:**
   - Solange mindestens ein Foto in `scanPhotos` für `activeClientId` existiert, zeigt der Header ein Foto-/Zettel-Symbol (mit Badge bei mehreren Fotos).
   - Tap öffnet eine dunkle Vollbild-Lightbox (Zoom per Doppeltipp / `–`/`+`, Blättern bei mehreren Fotos, Button „Foto löschen“).
   - Beim **Leeren der Einkaufsliste** des Klienten werden alle zugehörigen `scanPhotos` automatisch gelöscht.

---

## 9. UI/UX-Spezifikation

### Farbpalette (Ruhiger Dark Mode)

| Rolle | Token | Wert |
|---|---|---|
| Hintergrund | `--bg-base` | `#111315` |
| Cards / Zeilen | `--bg-surface` | `#1a1d21` |
| Erhöhte Flächen / Inputs / Modals | `--bg-elevated` | `#23272d` |
| Rahmen / Trennlinien | `--border-subtle` | `#2c3138` |
| Primärtext | `--text-primary` | `#f3f4f6` |
| Sekundärtext / Notizen | `--text-secondary` | `#9ca3af` |
| Primärakzent / Aktiv / Erledigt | `--accent-primary` | `#34d399` |
| Status Ausverkauft / Warnung | `--accent-warn` | `#f59e0b` |
| Destruktiv (Löschen) | `--accent-danger` | `#ef4444` |

### Ergonomie & Layout
- **Zeilenhöhe:** Mindestens **48 px** (`min-height: 52px` für Artikelzeilen), Touch-Targets auf **40–44 px** optimiert (wo sichtbare Breite auf 360 px Artikelnamen kürzen würde — insbesondere `.qty-btn` und `.drag-handle.is-compact` — über unsichtbare `::after`-Hit-Area-Erweiterung auf 44 px gelöst).
- **Safe Areas & iOS-Isolation:** Das Android-Basislayout verzichtet bewusst auf `viewport-fit=cover` und globale `env(safe-area-inset-*)`-Paddings; iOS-Safari-Schutz (Home-Indicator-Padding auf `.thumb-zone` und `.pv-toolbar` sowie vertikaler Tastatur-Offset `--app-offset-top` auf `.app-shell`) ist strikt in `@supports (-webkit-touch-callout: none)` isoliert, sodass Android Chrome zu 100 % unverändert bleibt.
- **Vertikale Struktur (exakte `--app-height`-Viewport-Synchronisierung, kein `viewport-fit=cover`):**
  - `index.html` nutzt `width=device-width, initial-scale=1.0, interactive-widget=resizes-content` (ohne `viewport-fit=cover`, sodass Android Status- und Navigationsleiste sauber außerhalb des WebViews belässt) sowie iOS-Standalone-Meta-Tags (`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, `apple-touch-icon` 180×180).
  - `syncViewportHeight()` in `js/app.js` misst beim Start sowie bei `resize`, `orientationchange` und `window.visualViewport` (`resize`/`scroll`) die exakte Pixelhöhe (`--app-height`) samt `--app-offset-top` und ruft `window.scrollTo(0, 0)` auf.
  - `html, body` sind mit `margin: 0; padding: 0; width: 100%; height: var(--app-height, 100%); overflow: hidden; position: fixed; inset: 0; overscroll-behavior: none;` gesperrt.
  - `.app-shell` ist über `position: fixed; top: 0; left: 0; width: 100%; height: var(--app-height, 100%); max-height: var(--app-height, 100%); display: flex; flex-direction: column; overflow: hidden;` fixiert (ohne `vh`/`dvh`/`svh` oder globale `env(safe-area-inset-*)`-Paddings).
  - Alle festen Chrome-Elemente (`Header`, `Update-Banner`, `Daumenzone` mit `Input-Bar`) tragen `flex: 0 0 auto; position: relative;`; ausschließlich `<main class="app-main">` scrollt (`flex: 1 1 0; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;`).
  1. **Kompakter Ein-Zeilen-Header (oben, fixiert) & Adaptives UI (v30):** Keine separate Geschäfts-Chip-Leiste und keine untere Bottom-Tab-Leiste mehr — die gesamte Navigation sitzt ruhig in einer einzigen Header-Zeile, sodass unten nur noch die Eingabeleiste bleibt und die Einkaufsliste maximalen vertikalen Raum erhält. Über `getUiComplexityState(state)` (`hasMultiplePersons`, `hasMultipleShopsGlobal`, `hasMultipleShopsActive`, `isSimpleMode = !hasMultiplePersons && !hasMultipleShopsGlobal`) passt sich die Oberfläche automatisch an; die App startet stets direkt in der *Einkaufsliste* (`resolveInitialTab() === 'list'`):
     - Im **`isSimpleMode`** (1 Person, 1 Geschäft): links im Header steht schlicht der Ansichtstitel (`Einkaufsliste` / `Auswahlliste`, `#header-simple-title`), Personen- und Geschäfts-Dropdown sind ausgeblendet, und die *Auswahlliste* zeigt direkt die flache Artikelliste ohne Scope-Pills. Sobald unter `⋮ → Personen` oder `⋮ → Geschäfte` eine zweite Person oder ein zweites Geschäft angelegt wird, blenden sich die Dropdowns nahtlos ein.
     - Außerhalb von `isSimpleMode`: Links im Header sitzen im flexiblen Container `.header-switchers` kompakt nebeneinander der **Personen-Umschalter** (`#client-switcher-btn`, sichtbar bei `hasMultiplePersons`: Farbpunkt, Name, Chevron — bewusst ohne `+N`-Badge) und direkt rechts daneben der **Geschäfts-Umschalter** (`#shop-switcher-btn`: aktiver Geschäftsname, grüner Offen-Zähler, dezenter grüner Punkt bei weiteren offenen Geschäften, Chevron). Beide öffnen jeweils ein ruhiges, nach offenen Einträgen sortiertes Umschalt-Bottom-Sheet (`openClientSwitcherSheet` via `buildClientSwitcherData`, `openShopSwitcherSheet` via `buildShopSwitcherData`); die Verwaltung liegt gebündelt unter `⋮ → Personen` bzw. `⋮ → Geschäfte` sowie am unteren Ende jedes Umschalters.
     - Kategorie-Überschriften in der Einkaufsliste nutzen einen kompakten Inline-Trennstrich (`.section-divider`, v31) zwischen Kategoriename und Artikelanzahl (~26 px Gesamthöhe bei unverändert großer unsichtbarer `::after`-Touchfläche am `⋮⋮`-Griff).
     - Rechts im Header sitzen direkt nebeneinander der **Ansichts-Umschalter** (`#view-toggle-btn`, schaltet mit 1 Tap zwischen *Einkaufsliste* und *Auswahlliste*; zeigt in der Einkaufsliste das ruhige 4-Kacheln-Icon und in der Auswahlliste das aktiv hervorgehobene Listen-Icon inkl. grünem Offen-Zähler-Badge `#badge-list`) und das **`⋮`-Menü** (`#menu-btn`).
  3. **Scrollbarer Inhaltsbereich:**
     - **Tab „Übersicht“ (`home`, Standard-Startbildschirm, v19–v22):** Blendet die obere Geschäfts-Leiste (`#shop-bar`) und die untere Eingabeleiste (`#quick-input-form`) aus. Stellt alle sichtbaren Klienten alphabetisch (`getAlphabeticalClients()`, gefiltert über `settings.homeHiddenClientIds`) in visuell leichten Klienten-Containern (`rgba(26, 29, 33, 0.58)`, zarter Rand, `padding: 10px 12px`) mit ruhigem Karten-Kopf (Farbpunkt, Name, schlichter Sekundärtext „N offen“ bzw. gedimmtes „Alles erledigt“ ohne grüne Pille) und einer **klaren 2-Ebenen-Hierarchie** (`buildHomeOverviewData()`) dar:
       - **Ebene 1 (Offene Geschäfte, `count > 0` inkl. Foto-Zettel):** Nur gerendert wenn mind. 1 offenes Geschäft existiert — als ruhige, dunkle 1-zeilige Kacheln im 2-Spalten-Grid (`repeat(2, minmax(0, 1fr))`, `min-height: 44px`, weißer Geschäftsname, sehr feiner dezent-grüner Rand `rgba(52, 211, 153, 0.24)`, ein einziger klarer grüner Zähler-Akzent rechts inkl. dezentem Kamera-Hinweis).
       - **Ebene 2 (Leere Geschäfte + kompakter `+`-Chip, v24):** Darunter (bzw. bei 0 offenen Geschäften direkt unter dem Namen) liegt stets die flache Chip-Zeile `.home-empty-shops` (`flex-wrap: wrap; gap: 6px;`) mit allen leeren Geschäften als Pill-Chips (`.home-shop-chip`, ~32 px hoch + `::after`-Touch-Fläche, ohne `0`-Zähler) und direkt daneben dem dezenten gestrichelten **`+`-Chip (`.home-add-shop-chip`, auch sichtbar wenn 0 leere Geschäfte vorhanden sind)** zum Anlegen eines neuen Geschäfts direkt für diese Person (bleibt nach dem Speichern in der Übersicht).
       - Ein Tap auf Kachel oder Chip setzt `activeClientId` + `activeShopId` und springt direkt in den Tab *Einkaufsliste*. Kein großer `+ Neue Person`-Button mehr am Ende von `#view-home` (stattdessen `#home-add-client-btn` neben dem Filter im Header). Sind alle Personen über den Tagesfilter ausgeblendet, zeigt `#view-home` „Alle Personen ausgeblendet“ mit 1-Tap-Button *„Alle wieder anzeigen“*.
     - **Tab „Einkaufsliste“ (`#view-shopping` / `.shopping-view` als vertikale Flex-Spalte `min-height: 100%`):** Offene Artikel des aktiven Klienten & Geschäfts gruppiert nach den 10 Kategorien in der individuellen Laufweg-Reihenfolge dieses Geschäfts (`getOrderedCategories(state, activeClientId, activeShopId)`, leere Kategorien ausgeblendet); darunter eigener Abschnitt **Ausverkauft** (`#f59e0b` hervorgehoben); ganz unten einklappbarer Abschnitt **Erledigt (N)** (gedimmt, durchgestrichen). Jede Kategorie-Überschrift trägt links ein visuell beruhigtes `⋮⋮`-Griff-Icon (`opacity: 0.35`, beim Berühren/Ziehen voll sichtbar, `touch-action: none` nur am Griff): Beim vertikalen Ziehen am Griff klappen die Artikellisten kompakt ein, sodass alle sichtbaren Kategorien übersichtlich umsortiert werden können; beim Loslassen wird die neue relative Ordnung gezielt in `activeShop.categoryOrder` eingepflegt (unsichtbare Kategorien behalten ihre relative Position). Jede Zeile zeigt Check-Button, Name + Notiz (Tap öffnet Detail-Sheet) und den Mengen-/Einheiten-Stepper (`–` `[Menge/Einheit]` `+`, z. B. `2`, `15 dag`, `250 g`, `0,5 kg`, `1 Pkg.`). Schrittweiten: Stück `±1`, `dag` `±5`, `g` `±50`, `kg`/`l` `±0.5`, `Pkg.` `±1` (`–` ist deaktiviert, sobald der nächste Schritt `<= 0` wäre). Ein Tap direkt auf die Mengenangabe öffnet ein kompaktes Mengen-/Einheiten-Sheet (`inputmode="decimal"` + Schnell-Chips `Stk.`, `dag`, `g`, `kg`, `Pkg.`, `l`).
       - **Leerzustand der Einkaufsliste:** Zeigt **„Zur Auswahlliste“** als einzigen Button in `.empty-state-actions` (`max-width: 240px`, Mindesthöhe `44 px`) sowie direkt darunter einen ruhigen, kompakten Hinweis (`.empty-state-tip`) mit kleinen Inline-Symbolen für Liste einfügen und Kamera, die auf die Icons unten neben dem Eingabefeld verweisen.
       - **Geschäft wechseln im Artikel-Detail (`moveShoppingItemToShop`, v23):** Hat die aktive Person mehr als ein Geschäft (`hasMultipleShopsActive`), zeigt „Artikel bearbeiten“ ein Auswahlfeld **„Geschäft“**. Beim Verschieben werden Menge, Einheit, Notiz und Status sauber ins Zielgeschäft übernommen (existiert derselbe Artikel dort bereits offen, wird zusammengeführt statt dupliziert), die Ziel-Auswahlliste ergänzt und die bisherige Geschäfts-Auswahlliste bereinigt, falls dort kein weiterer offener Eintrag desselben Artikels bleibt — inkl. 4,5-s-Undo-Snackbar (*„Nach ‚…‘ verschoben · Rückgängig“*).
       - **Stabiler Abschluss-Button ganz unten (`margin-top: auto`, `getShoppingActionButtonState`):** Sitzt über `.shopping-complete-wrap` sauber am unteren Rand von `#view-shopping` (`min-height: 48 px`), sichtbar sobald mind. 1 Listen-Eintrag oder 1 Foto-Zettel vorhanden ist. Zeigt durchgehend und vorhersehbar **„Einkauf abschließen“** (ohne 75-%-Wechsel): neutral (`.is-neutral`) solange noch Artikel offen sind (mit Fortschritt `Einkauf abschließen (doneOrHandled/total)` sobald erste Posten erledigt/ausverkauft sind) sowie bei reinen Foto-Zetteln; erst bei **100 % erledigt/bearbeitet** (`total > 0 && openCount === 0`) schaltet der Button auf den grünen Primär-Stil (`.is-primary`, **„Einkauf fertig – Liste leeren“**) um. 2-Tap-Bestätigung (3 s) + 4,5-s-Undo-Snackbar inkl. `scanPhotos`.
     - **Kompaktes `⋮`-Menü (scrollfrei auf 360×780) & Mehrfach-Löschen im offenen Sheet (v24):** Sektion „Verwalten“ mit 3-Spalten-Buttonreihe (`Personen | Geschäfte (N) | Kategorien`), Sektion „Daten & Import“ (`Liste einfügen`, `JSON-Export | JSON-Import` + Hinweis „Foto-Zettel bleiben lokal am Gerät.“), kompakter Toggle **`Display wach halten`** (`.menu-toggle-row`, Standard `true`, nur sichtbar bei `'wakeLock' in navigator`), 2-Spalten-Zeile **`Kurzhilfe | Zurücksetzen…`** und einzeilige Status-Fußzeile (`Speicher: X,XX MB (persistiert) · v24`). In **„Personen verwalten“** (`openClientsSheet`) und **„Geschäfte verwalten“** (`openShopsSheet`) erlaubt jede löschbare Zeile direktes 2-Tap-Löschen (`🗑` → `Löschen?`) **ohne** das Sheet zu schließen (`onRefresh`-In-Place-Update mit Erhalt von `body.scrollTop`, Reset des Bestätigungszustands, Live-Synchronisation bei Snackbar-`Rückgängig`, Schutz der letzten Person sowie Unlöschbarkeit von `Allgemein` / `shop_default`).
     - **Tab „Auswahlliste“:** Im `isSimpleMode` eine flache, durchsuchbare Artikelliste ohne Scope-Pills, `+ Aus Gesamt` oder `≡+`. Ab 2 Personen oder 2 Geschäften dreistufig kuratiert (`<Geschäft> | <Person> | Gesamt`) inkl. 1-Tap-Auswahlmodus (*„Artikel auswählen“*), `≡+`-Zuordnung (`Allgemein (Person)` + benannte Geschäfte) und Kategorie-Long-Press-Drag. Der Sonder-Chip **`Ungenutzt (N)`** in `Gesamt` wird über `shouldShowUnusedCatalogFilter(state)` beim frischen Standardkatalog unterdrückt und erscheint erst, sobald mindestens ein Artikel aktiv genutzt wird oder `hasMultiplePersons === true` gilt.
       - Bei aktivem benanntem Geschäft (`activeShopId !== "shop_default"`): `<Geschäft> (N) | <Klient> (M) | Gesamt (K)`.
       - Bei aktivem Standard-Geschäft (`Allgemein` / `shop_default`): `<Klient> (M) | Gesamt (K)` (keine doppelte Anzeige).
       - Automatischer Fallback bei Klienten-/Geschäftswechsel (`<Geschäft> → <Klient> → Gesamt`); wählt der Nutzer manuell eine noch leere Ebene, startet der Button **„Artikel aus Gesamt zuordnen“** direkt den **1-Tap-Bestückungsmodus (`selectionPickMode`)** für genau dieses Ziel. In bereits befüllten Geschäfts- oder Klienten-Auswahllisten erscheint direkt unter der Scope-Leiste eine schlanke Aktionszeile (~36 px) mit Button **`+ Aus Gesamt`**, die jederzeit denselben Bestückungsmodus öffnet.
     - **1-Tap-Bestückungsmodus (`selectionPickMode`):**
       - **Sticky-Banner oben** (in klar vom grünen Einkaufslisten-Modus unterscheidbarem Blau/Indigo `#60a5fa`, ersetzt die Scope-Leiste): `Bestücken: <Klient> → <Geschäft> (N)` bzw. `Bestücken: <Klient> (N)` links und prominenter Button **`Fertig`** rechts.
       - **Anzeige & Filter:** Listet alle Artikel aus dem Gesamtkatalog (`Gesamt`), weiterhin voll filterbar über Kategorie-Chips und Suchfeld unten.
       - **1-Tap-Toggle ohne Einkaufslisten-Änderung:** Tippen auf eine beliebige Stelle der Karte toggelt sofort `activeShop.selectionIds` (bei Ziel `shop`) bzw. `activeClient.selectionIds` (bei Ziel `client`) in IndexedDB; `shoppingLists` wird im Bestückungsmodus **niemals** verändert. Zugeordnete Artikel erhalten Rahmen & Häkchen in der Bestückungs-Akzentfarbe; `≡+`, `✎` und Einkaufslisten-Statushaken sind ausgeblendet.
       - **Sonderfall Ziel „Klient“:** Ist ein Artikel bereits indirekt über ein Geschäft dieses Klienten enthalten, zeigt die Karte ein dezentes Hinweis-Badge (`via <Geschäft>`), während der Tap sauber `activeClient.selectionIds` umschaltet, ohne bestehende Geschäfts-Zuordnungen zu zerstören.
       - **Beenden & Normalmodus:** Ein Tap auf **`Fertig`** beendet `selectionPickMode` und kehrt direkt in die aktualisierte Ziel-Ansicht (`<Geschäft> (N)` bzw. `<Klient> (N)`) zurück; auch ein Wechsel von Klient, Geschäft oder Bottom-Tab beendet den Modus sauber. Bei `selectionPickMode === false` bleibt alles unverändert (1-Tap toggelt die aktive Einkaufsliste; `≡+` öffnet „Auswahllisten zuordnen“).
       - Katalog-Karten bleiben bewusst aufgeräumt: keine Kategorie-Unterzeile (zweite Zeile nur bei echter Notiz), keine `Ausverkauft`-/`Erledigt`-Badges und **niemals** Mengen-/Einheiten-Anzeigen im Status-Badge — steht der Artikel offen auf der aktiven Einkaufsliste, wird einheitlich nur ein kompakter grüner Kreis mit Haken (`✓`) angezeigt. Klienten-Overrides/eigene Artikel zeigen den Farbpunkt des Klienten. Rechts auf jeder Katalog-Karte sitzen zwei kompakte Icons (sauber auf 360 px ausgerichtet): **`≡+`** (öffnet **„Auswahllisten zuordnen“**; in `Gesamt` dezent grün hervorgehoben, falls der Artikel bereits zur aktiven Klienten-/Geschäfts-Auswahlliste gehört) und das **Bearbeiten-Icon (`✎`)**.
     - **Kuratiertes Zuordnen („Auswahllisten zuordnen“ über `≡+`):** Das Bottom-Sheet listet alle Klienten (Farbpunkt + Name) und darunter als anklickbare Toggle-Chips **`Allgemein (Klient)`** (toggelt `client.selectionIds`) sowie jedes benannte Geschäft des Klienten (`shop.id !== "shop_default"`, toggelt `shop.selectionIds` — `shop_default` wird nicht doppelt aufgeführt). Aktive Zuordnungen sind grün mit `✓` markiert; jeder Tap persistiert sofort in IndexedDB und aktualisiert die Zähler; Sticky-Footer mit „Fertig“.
     - **Übergreifende Suche in `<Geschäft>` oder `<Klient>`:** Tippt der Nutzer im unteren Suchfeld, erscheinen zuerst die Treffer aus der aktiven Auswahlliste und darunter — unter einer dezenten Trennzeile **„Weitere Treffer im Gesamtkatalog“** — alle passenden Treffer aus `Gesamt`, die dort noch fehlen (mit funktionierendem 1-Tap auf die heutige Einkaufsliste sowie `≡+` zum dauerhaften Zuordnen).
     - **Kontextsensitives Entfernen & Links-Swipe in der Auswahlliste:**
       - Im Bearbeiten-Sheet (`✎`): Geöffnet aus `<Geschäft>` erscheint oben der 1-Tap-Button **„Aus ‚<Geschäft>‘ entfernen“** (entfernt nur aus diesem Geschäft + 4,5-s-Undo-Snackbar) und darunter klar abgesetzt die 2-Tap-Gefahrenaktion **„Endgültig aus Gesamtkatalog löschen“**. Geöffnet aus `<Klient>` erscheint analog **„Aus ‚<Klient>‘ entfernen“** (entfernt aus Klient + allen Geschäften dieses Klienten, erhält den Artikel in `Gesamt` + 4,5-s-Undo-Snackbar) mit abgesetzter 2-Tap-Gefahrenaktion darunter. Geöffnet aus `Gesamt` erscheint nur **„Endgültig aus Gesamtkatalog löschen“** mit Hinweis auf die globale Löschung.
       - **Links-Swipe auf Katalog-Karten:** In den Scopes `<Geschäft>` und `<Klient>` (außerhalb von `selectionPickMode`, nicht in `Gesamt`) entfernt ein scroll-sicherer Links-Swipe (`|dx| > 10px && |dx| > |dy| * 1.3`, kein `setPointerCapture` bei `pointerdown`, Hintergrund „Aus ‚<Geschäft>/<Klient>‘ entfernen“) den Artikel sofort nur auf dieser Ebene mit 4,5-s-Undo-Snackbar.
     - **Kompakter Artikel-Dialog („Neuer Katalog-Artikel“ & Bearbeiten):** Beim Öffnen von „Neuer Katalog-Artikel“ sind ohne Scrollen (auch bei geöffneter Smartphone-Tastatur) sofort sichtbar: Artikelname (`Enter` speichert direkt), kompakte Live-Kategorie-Anzeige (`Kategorie: … (Auto)`), standardmäßig angehakte Checkbox **„In Auswahlliste ‚…‘ aufnehmen“**, Checkbox **„Direkt auf Einkaufsliste von … legen“** und ein unten sticky fixierter „Speichern“-Button (`position: sticky; bottom: 0`). Notiz, Standardmenge & Einheit (`–`/`+` + 6 Einheiten-Chips), manuelles Kategorie-Dropdown sowie Speicherort liegen in einem standardmäßig zugeklappten `<details>`-Akkordeon („Optionen: Notiz, Einheit, Kategorie“), das im Bearbeiten-Modus bei bereits vorhandener Notiz oder benutzerdefinierter Menge/Einheit automatisch aufgeklappt startet.
     - **1-Tap-Toggle & Reaktivierungs-Logik:** Tippen auf einen Artikel in der Auswahlliste arbeitet unverändert als schnelles Toggle für das aktuell gewählte Geschäft des aktiven Klienten (ohne die kuratierte Auswahlliste zu verändern): Ist er noch nicht offen auf der Liste (oder `done`/`out_of_stock`), wird er mit Standardmenge/-einheit hinzugefügt bzw. auf `open` reaktiviert (grüner `✓`-Kreis + kurzes Toast „Auf Liste“). Ist er bereits `open` auf der Liste, entfernt ein erneuter Tap ihn wieder von der Liste (mit 4,5-s-Undo-Snackbar), statt stillschweigend die Menge hochzuzählen. Bei Direkteingabe über die Suchleiste wird ein bereits als `done` oder `out_of_stock` vorhandener Eintrag im aktiven Geschäft ebenfalls auf `open` reaktiviert, statt ein Duplikat anzulegen.
  4. **Daumenzone (unten fixiert):**
     - **Eingabe-/Suchleiste + Handzettel-Turbo (v23, im Tab `home` ausgeblendet):** Links im Eingabefeld zeigt der Tab *Einkaufsliste* ein klares **`+`-Icon** (`#input-icon-add`, *„Artikel hinzufügen…“*), der Tab *Auswahlliste* eine **Lupe** (`#input-icon-search`, *„Katalog durchsuchen…“*). Das innere `.search-input` unterdrückt jede eigene Fokus-Kontur, sodass am äußeren `.input-field-wrap:focus-within` nur ein ruhiger Fokus-Rahmen (`--border-strong`) erscheint. **Komma-Mehrfacheingabe:** `splitQuickInputEntries()` trennt Mehrfacheingaben an Kommas/Semikolons (z. B. `2x Milch, Brot, 250 g Äpfel`) unter striktem Schutz von Dezimalkommas (`1,5 l Milch, 0,5 kg Topfen, Brot` → 3 Einträge) und Klammer-Notizen; `onQuickSubmit()` legt alle Einträge in einem Schritt an (ab 2 Artikeln Snackbar „N Artikel hinzugefügt“). **Autocomplete trotz Mengenpräfix:** `extractQuickSearchDraft()` sucht gegen den reinen Artikelnamen-Anteil (z. B. `2x Mil` → sucht `Mil`) und übernimmt per `applyDraftToCatalogSuggestion()` die getippte Menge/Einheit/Notiz direkt auf den gewählten Vorschlag. Rechts neben dem Eingabefeld sitzen `#bulk-import-btn` und `#camera-btn` in einheitlich neutraler Farbe (`--text-secondary`).
     - **Bottom-Tabs (adaptiv 2 oder 3 Spalten):** Im `isSimpleMode` 2 Spalten (**Einkaufsliste**, **Auswahlliste**); ab 2 Personen oder 2 Geschäften 3 Spalten (**Übersicht**, **Einkaufsliste**, **Auswahlliste**).

### Swipe-Gesten & Undo-Snackbar
- Implementiert über Pointer Events mit horizontaler Achsen-Sperre (`|dx| > 10px` und `|dx| > |dy| * 1.3`, `touch-action: pan-y`), damit vertikales Scrollen flüssig bleibt.
- **Swipe nach rechts** (> 72 px, Grün `#34d399`): Markiert offenen Artikel als `done` (bzw. setzt `done`/`out_of_stock` zurück auf `open`).
- **Swipe nach links** (> 72 px, Amber `#f59e0b`): Einstufig — markiert Artikel als `out_of_stock` (Ausverkauft) mit Undo-Snackbar.
- **Entfernen:** Erfolgt ausschließlich bewusst über den Löschen-Button im Artikel-Detail-Sheet (mit Undo-Snackbar), um Fehllöschungen beim Gehen im Supermarkt zu vermeiden.
- **Undo-Snackbar:** Erscheint bei jeder Swipe-Aktion (und beim Entfernen) für 4,5 Sekunden oberhalb der Daumenzone mit Button **„Rückgängig“**, der den exakten vorherigen Zustand wiederherstellt.

### Screen Wake Lock & Android-Zurück-Geste (v17)
- **Screen Wake Lock (`createWakeLockController`):**
  - Nutzt `navigator.wakeLock.request('screen')`, gekoppelt an `state.settings.wakeLockEnabled` (Standard `true`) und umschaltbar über den klar beschrifteten Toggle **`Display wach halten`** im `⋮`-Menü (nur sichtbar wenn `'wakeLock' in navigator` verfügbar ist; kein missverständliches Sonnen-Icon im Header).
  - Erneuert den Lock automatisch bei `document.addEventListener('visibilitychange', ...)` sobald `document.visibilityState === 'visible'` wird, ruft beim Deaktivieren sauber `release()` auf und fängt Browser-Ablehnungen (z. B. Energiesparmodus / `NotAllowedError`) still ab.
- **Android-Zurück-Geste für Overlays (`createOverlayHistoryController`):**
  - Legt beim Öffnen von Foto-Viewer, Bottom-Sheet oder `selectionPickMode` maximal einen History-Marker (`{ appOverlay: true }`) ab.
  - Schließt bei `popstate` streng nach Priorität **1. Foto-Viewer → 2. Bottom-Sheet → 3. Klienten-Tagesfilter-Dropdown → 4. `selectionPickMode`** (und legt bei darunter noch offenen Overlays den Marker sofort wieder nach); beim regulären Schließen via `×`/Backdrop/`Escape`/`Fertig` baut der Reentrancy-Guard (`pendingProgrammaticBacks` / `isProgrammaticBack`) den Eintrag sauber per `history.back()` ohne Schleifen ab.

### Sicherheit, Robustheit & Barrierefreiheit
- Strikte XSS-Prävention: Nutzertexte, importierte Listen und künftige Scan-Antworten werden ausschließlich über `textContent` / DOM-Elemente gerendert (kein unsanitiertes `innerHTML`).
- Semantische HTML-Elemente (`<header>`, `<main>`, `<nav>`, `role="dialog"`), `aria-label` für Icon-Buttons, Fokus-Sicherung/-Wiederherstellung & `onClose`-Cleanup in Bottom-Sheets (`openSheet`/`closeSheet`), Respektierung von `prefers-reduced-motion`.
- **Daten- & Speicher-Hardening (v16):** `persistRoot()` propagiert IndexedDB-Fehler (`onPersistError`-Callback mit Quota-Hinweis-Snackbar), `applyImportedState()` & `factoryResetApp()` sind rollback-sicher, `clearShoppingList()` löscht Shop-Fotos atomar über `takeAndDeleteScanPhotosForShop()` in `photoWriteQueue`, `cleanupOrphanedPhotos()` bereinigt verwaiste Fotos auch nach `shopId`, `migrateState()`/`parseAndValidateBackup()` sind defensiv gegen korrupte Elemente (100 % idempotent), und `preparePhotoBlob()` fällt bei `createImageBitmap`-Fehlern automatisch auf `HTMLImageElement` zurück (inkl. `img.onerror`-Anzeige im Viewer).

---

## 10. PWA & Offline-Strategie (`manifest.webmanifest` & `sw.js`)

- **`manifest.webmanifest`:**
  - Strikte relative Pfade (`start_url: "./"`, `scope: "./"`, `./icons/...`) für GitHub-Pages-Unterpfad (`/einkauf-pwa/`).
  - `lang: "de-AT"`, `display: "standalone"`, `orientation: "portrait"`, `background_color: "#111315"`, `theme_color: "#111315"`.
  - PNG-Icons (`./icons/icon-192.png` `any`, `./icons/icon-512.png` `any`, `./icons/maskable-512.png` `maskable`) sowie `./icons/apple-touch-icon.png` (180×180, vollflächiges `#111315`) + iOS-Standalone-Meta-Tags in `index.html`.
- **`sw.js`:**
  - Versionierter App-Shell-Cache (`einkaufsapp-shell-v33`, inkl. `./js/scanner.js`).
  - Registrierung in `js/app.js` mit `{ scope: './', updateViaCache: 'none' }` gegen die 10-Minuten-HTTP-Cache-Falle von GitHub Pages.
  - `install`: Precached alle vorhandenen App-Shell-Dateien relativ (`./`, `./index.html`, `./styles.css`, `./manifest.webmanifest`, alle `./js/*.js`, `./icons/*.png` inkl. `apple-touch-icon.png`) explizit via `new Request(url, { cache: 'reload' })`. Kein automatisches `skipWaiting()`, damit laufende Sitzungen nicht mitten im Einkauf unterbrochen werden.
  - `activate`: Löscht veraltete Caches und übernimmt Kontrolle (`clients.claim()`).
  - **Update-Handling:** Erkennt `registration.waiting` / `updatefound` und zeigt in der App ein unaufdringliches Banner („Neue Version verfügbar – Aktualisieren“), das per Tap `SKIP_WAITING` an den wartenden Service Worker sendet und nach `controllerchange` sauber neu lädt.
  - `fetch`:
    - Externe Domains (insbesondere künftig `generativelanguage.googleapis.com`) und Nicht-GET-Requests werden **niemals** gecacht (direkter Netzwerkzugriff).
    - Same-Origin App-Shell-Requests: **Stale-While-Revalidate** — liefert sofort aus dem Cache und aktualisiert den Eintrag im Hintergrund aus dem Netzwerk; bei Navigationen wird `./index.html` konsistent gematcht und bei Revalidation sowohl `./index.html` als auch `./` aktualisiert (Offline-Fallback bleibt vollständig erhalten).

---

## 11. Modul-Schnittstellen (Kurzübersicht)

- **`js/categories.js`:** `CATEGORIES`, `CATEGORY_MAP`, `CATEGORY_ORDER`, `DEFAULT_CATEGORY_ORDER`, `normalizeCategoryOrder(rawOrder)`, `mergeVisibleCategoryOrder(fullOrder, reorderedVisibleIds)`, `AT_COLLATOR`, `normalizeItemName(text)`, `categorizeItem(name, learnedCategories)`, `detectCategory(name, learnedCategories)`, `compareDeAT(a, b)`.
- **`js/store.js`:** `init()`, `subscribe(fn)`, `onPersistError(fn)`, `getState()`, `getStorageInfo()`, `migrateState(loaded)` (v1/v2 → v3, defensiv & idempotent), Einheiten-Helfer (`UNITS`, `formatQty`, `stepQty`, `canDecreaseQty`, `parseDecimalQty`), Client- & Shop-Operationen (`setActiveClient`, `addClient`, `updateClient`, `deleteClient`, `applyDeleteClientWithSnapshot`, `deleteClientWithUndo`, `applyReorderClients`, `reorderClients`, `getActiveShop`, `setActiveShop`, `addShop`, `renameShop`, `deleteShop`, `applyDeleteShopWithSnapshot`, `deleteShopWithUndo`, `applyRestoreManagementSnapshot`, `restoreManagementSnapshot`, `applyReorderShops`, `reorderShops`, `getOrderedShopsForBar`, `getUiComplexityState`, `resolveInitialTab`, `getAlphabeticalClients`, `buildHomeOverviewData`, `applySetHomeHiddenClientIds`, `applyToggleHomeClientVisibility`, `applyHomeFilterPreset`, `setHomeHiddenClientIds`, `toggleHomeClientVisibility`, `applyHomeClientFilterPreset`), Kategorie-Reihenfolge (`hasCustomShopCategoryOrder`, `getOrderedCategories`, `applyReorderCategories`, `reorderCategories`, `applyResetCategoryOrder`, `resetCategoryOrder`, `applySetGlobalCategoryOrder`, `setGlobalCategoryOrder`), Katalog- & Auswahllisten-Operationen (`ensureItemInSelection`, `getMergedCatalog`, `searchCatalog`, `addBaseItem`, `updateBaseItem`, `upsertClientOverride`, `resetClientOverride`, `addClientOnlyItem`, `applyDeleteBaseItem`, `applyDeleteClientItem`, `deleteCatalogItem`, `applyRemoveItemFromShopSelection`, `removeItemFromShopSelection`, `applyRemoveItemFromClientSelection`, `removeItemFromClientSelection`, `DEFAULT_BASE_CATALOG_SEED`, `createSeedBaseCatalog`, `getUnusedBaseCatalogItems`, `hasAnyActiveCatalogUsage`, `shouldShowUnusedCatalogFilter`, `applyPurgeUnusedBaseCatalogItems`, `purgeUnusedBaseCatalogItems`, `applyResetBaseCatalogToDefault`, `resetBaseCatalogToDefault`, `applyClearBaseCatalog`, `clearBaseCatalog`, `clearAllScanPhotos`, `applyFactoryReset`, `factoryResetApp`, `applyRestoreCatalogSnapshot`, `deleteBaseItem`, `deleteClientItem`, `restoreCatalogSnapshot`, `getCatalogItemId`, `getShopSelectionIdSet`, `getClientSelectionIdSet`, `isItemInClientSelection`, `isItemInShopSelection`, `isItemInActiveCuratedSelection`, `filterCatalogByScope`, `getCatalogScopeCounts`, `resolveDefaultCatalogScope`, `resolveCatalogTargetScopeForShop`, `searchCatalogWithFallback`, `applyToggleClientSelection`, `applyToggleShopSelection`, `applyAddToSelection`, `toggleClientSelection`, `toggleShopSelection`, `addToSelection`, `getIndirectShopNamesForItem`, `applySelectionPickToggle`, `toggleSelectionPickItem`, `enterSelectionPickState`, `exitSelectionPickState`), Listen-Operationen (`getListForShop`, `addListItem`, `toggleCatalogItemInShop`, `updateListItem`, `setItemQty`, `setItemQtyAndUnit`, `stepListItemQty`, `setItemStatus`, `removeListItem`, `applyMoveShoppingItemToShop`, `moveShoppingItemToShop`, `restoreListSnapshot`, `getShoppingActionButtonState`, `clearDoneItems`, `clearShoppingList`), `learnCategory(name, category)`, `updateSettings(partial)`, Backup & Bulk-Import (`formatBackupFilename`, `buildBackupPayload`, `exportBackupJson`, `parseAndValidateBackup`, `applyImportedState`, `splitQuickInputEntries`, `extractQuickSearchDraft`, `applyDraftToCatalogSuggestion`, `parseQuickInputLine`, `resolveQuickSubmitPayload`, `parseBulkTextLines`, `resolveBulkImportContext`, `analyzeBulkImport`, `applyBulkImport`, `importBulkEntries`), Foto-Operationen (`photoCountKey`, `buildValidPhotoScopeMap`, `isPhotoRecordOrphaned`, `getAllScanPhotoCounts`, `getPhotoCountsSnapshot`, `getPhotoCountFromMap`, `getPhotoCountForClient`, `computeShopBadgeCount`, `computeClientBadgeCount`, `saveScanPhoto`, `getScanPhotosForShop`, `getPhotoCountForShop`, `updateScanPhotoMarkers`, `deleteScanPhoto`, `deleteScanPhotosForShop`, `takeAndDeleteScanPhotosForShop`, `deleteScanPhotosForClient`, `takeAndDeleteScanPhotosForClient`, `normalizePhotoMarkers`, `normalizePhotoRecord`).
- **`js/photoViewer.js`:** `preparePhotoBlob(file, maxDim = 1600, quality = 0.82)` (inkl. `<img>`-Fallback bei `createImageBitmap`-Fehler), `computeScaledDimensions`, `clampLineWidth`, `clampLineCenterX`, `computeLineStrokePx`, `clientToNormalized`, `isClientPointInsideLayer`, `clampPan`, `zoomAroundPoint`, `hitTestLineMarker`, `findMarkerAtClientPoint`, `addMarker`, `moveMarker`, `resizeMarker`, `removeMarker`, `clearAllMarkers`, `pushMarkerHistory`, `popMarkerHistory`, `createPhotoViewer(options)`.
- **`js/scanner.js` *(geplant, M4)*:** `prepareImageForScan(file, maxDim = 1280)`, `scanReceiptImage(base64Jpeg, apiKey, signal)`, `enrichScannedItems(rawItems, mergedCatalog, learnedCategories)`.
- **`js/ui.js`:** Rendering-Funktionen (`render`, `renderSearchOnly`, `syncSearchControls`), pure Controller-Factories (`createWakeLockController`, `createOverlayHistoryController`) sowie Header (inkl. Wake-Lock-Toggle), Einkaufsliste (inkl. Kategorie-Griff-Drag, Abschluss-Button & `+ Liste einfügen (Bulk)`), dreistufige Auswahlliste (Scope-Leiste, Kategorie-Long-Press-Drag, übergreifende Suche), Geschäfts-Chip-Leiste (Long-Press-Drag), Suchvorschläge, Bottom-Sheets (`openSheet`/`closeSheet` mit `onClose`-Cleanup & Fokus-Wiederherstellung für Klienten, Geschäfte inkl. Griff-Drag, Kategorien-Reihenfolge `openCategoriesSheet`, Artikel-Editor mit Akkordeon & Sticky-Speichern, Auswahllisten-Zuordnung `openAssignSelectionsSheet`, Kurzhilfe `openQuickHelpSheet`, Einstellungen, Bulk-Import, Backup-Vorschau, Daten zurücksetzen), Swipe-Binding, Undo-Snackbar, Update-Banner.
- **`js/app.js`:** Initialisierung, Viewport-Sync (`--app-height`, `--app-offset-top`), Wake-Lock- & Overlay-History-Steuerung, Zustandsbindung (`store.subscribe` → `ui.render`, `store.onPersistError`), entprellte Such-Steuerung (`renderSearchOnly`) & Schnelleingabe-Parsing, Aktion-Handler, Service-Worker-Registrierung (`updateViaCache: 'none'`).

---

## 12. Getroffene Designentscheidungen (Freigegeben)

1. **Starter-Grundkatalog & Reset-Optionen:** Bei Neuinstallation und Werkseinstellungen (`factoryResetApp`) wird der Standard-Klient „Privat“ (`#34d399`) mit einem kuratierten österreichischen Standard-Grundkatalog (`DEFAULT_BASE_CATALOG_SEED`, 43 Alltagsartikel) angelegt; über das „Daten zurücksetzen“-Sheet kann der Grundkatalog jederzeit auf den Standard zurückgesetzt oder auf 0 Artikel geleert werden (jeweils mit 4,5-s-Undo).
2. **Darstellung „Ausverkauft“ (`out_of_stock`):** Eigener Amber-Abschnitt (`#f59e0b`) direkt unter den offenen Kategorien und über „Erledigt“.
3. **Links-Swipe-Verhalten:** Einstufig (`out_of_stock` in Amber mit Undo-Snackbar); das Entfernen erfolgt ausschließlich über den Löschen-Button im Artikel-Detail-Sheet, um Fehllöschungen beim Gehen zu vermeiden.
4. **Gemini-Latenz:** `thinkingBudget: 0` bei `gemini-2.5-flash` für schnelle Scan-Antwortzeiten.
5. **Dreistufige kuratierte Auswahllisten (`Gesamt → Klient → Geschäft`), 1-Tap-Bestückungsmodus & kompakter Artikel-Dialog:** Aufgeräumte Katalog-Karten ohne Mengen-/Einheiten-Anzeige (offen auf aktiver Liste zeigt einheitlich nur kompakten grünen `✓`-Kreis), Scope-Leiste mit Zählern und automatischem Fallback (`<Geschäft> → <Klient> → Gesamt`), schneller 1-Tap-Bestückungsmodus (`selectionPickMode`) in Blau/Indigo (`#60a5fa`) über „Artikel aus Gesamt zuordnen“ / `+ Aus Gesamt` (inkl. `via <Geschäft>`-Hinweis bei Ziel Klient, ohne Änderung an `shoppingLists`), übergreifende Suche mit Trennzeile „Weitere Treffer im Gesamtkatalog“; 1-Tap im Normalmodus toggelt aktiv/entfernt auf der heutigen Einkaufsliste (mit 4,5-s-Undo-Snackbar); `≡+` öffnet „Auswahllisten zuordnen“ für `Allgemein (Klient)` und benannte Geschäfte mit Live-Persistenz und Sticky-Footer; Katalog-Löschen per 2-Tap inkl. `selectionIds`-Kaskade + 4,5-s-Undo-Snackbar; kompakter „Neuer Katalog-Artikel“-Dialog mit Live-Auto-Kategorisierung (`detectCategory`), Checkbox „In Auswahlliste aufnehmen“, zugeklapptem Optionen-Akkordeon, Enter-zum-Speichern und Sticky-Speichern-Button.
6. **Einheiten & Dezimalmengen:** `unit` (`""`, `"dag"`, `"g"`, `"kg"`, `"Pkg."`, `"l"`) mit einheitsabhängigen Schrittweiten (`±1`, `±5`, `±50`, `±0.5`, `±1`) und Direkt-Eingabe per Tap auf die Mengenangabe.
7. **Geschäfts-Listen pro Klient:** `shops` + `activeShopId` je Klient (Standard/Migration: „Allgemein“), Chip-Leiste unter dem Header mit Schnellvorschlägen und Freitext; verlustfreie v1→v2 Migration in IndexedDB.
8. **Offline-Foto-Zettel:** 100 % lokal in `scanPhotos` je `(clientId, shopId)` (max. 1600 px JPEG, Qualität `0.82`, mehrere Seiten möglich) mit Vollbild-Viewer (`js/photoViewer.js`, Modi *Lesen/Zoomen* & *Durchstreichen* mit vektor-scharfen roten SVG-Durchstreich-Linien in `#ef4444` bei ~88 % Deckkraft + Kontrastrand, `{ id, x, y, w }` mit Default `w: 0.40` & Endpunkt-Resize `0.12–0.92`, Snapshot-Undo, Abwärtskompatibilität für alte Marker/Strokes, Kaskaden-Löschung bei Klienten-/Geschäfts-Löschung).
