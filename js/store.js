/**
 * Lokaler IndexedDB-Store (einkaufsapp-db v1, AppState schemaVersion 3) und Domänenlogik für
 * Mandanten, Geschäfts-Listen, kuratierte Auswahllisten, Einheiten, Grundkatalog + Klienten-Overrides, Einkaufslisten und Selbstlernen.
 */

import {
  CATEGORIES,
  CATEGORY_MAP,
  DEFAULT_CATEGORY_ORDER,
  categorizeItem,
  compareDeAT,
  detectCategory,
  hasServiceCounterSignal,
  isDeliDagCategory,
  isValidCategory,
  mergeVisibleCategoryOrder,
  normalizeCategoryOrder,
  normalizeItemName,
  resolveNonDeliCategory,
} from './categories.js';

export const DB_NAME = 'einkaufsapp-db';
export const DB_VERSION = 1;
export const STORE_APP_STATE = 'appState';
export const STORE_SCAN_PHOTOS = 'scanPhotos';
export const KEY_ROOT = 'root';
export const KEY_SECRETS = 'secrets';
export const CURRENT_SCHEMA_VERSION = 3;

export const DEFAULT_SHOP_ID = 'shop_default';
export const DEFAULT_SHOP_NAME = 'Allgemein';

export const SHOP_SUGGESTIONS = Object.freeze([
  'Billa',
  'Spar',
  'Hofer',
  'Lidl',
  'Bipa',
  'DM',
  'Apotheke',
]);

export const CLIENT_COLORS = Object.freeze([
  '#34d399',
  '#60a5fa',
  '#f472b6',
  '#fbbf24',
  '#a78bfa',
  '#fb7185',
  '#2dd4bf',
  '#fb923c',
]);

export const UNITS = Object.freeze([
  Object.freeze({ id: '', label: 'Stk.', fullLabel: 'Stück', step: 1, defaultQty: 1 }),
  Object.freeze({ id: 'dag', label: 'dag', fullLabel: 'Dekagramm (dag)', step: 5, defaultQty: 15 }),
  Object.freeze({ id: 'g', label: 'g', fullLabel: 'Gramm (g)', step: 50, defaultQty: 250 }),
  Object.freeze({ id: 'kg', label: 'kg', fullLabel: 'Kilogramm (kg)', step: 0.5, defaultQty: 1 }),
  Object.freeze({ id: 'Pkg.', label: 'Pkg.', fullLabel: 'Packung (Pkg.)', step: 1, defaultQty: 1 }),
  Object.freeze({ id: 'l', label: 'l', fullLabel: 'Liter (l)', step: 0.5, defaultQty: 1 }),
]);

export const UNIT_MAP = Object.freeze(
  Object.fromEntries(UNITS.map((u) => [u.id, u]))
);

const PRICE_SEGMENT_RE =
  /(?:€|\beur\b|\beuro\b|\bcent\b|\bct\.?\b|\d+[,.]\s*-|(?:\baktion\b|\bab\s+\d+|\d+\s*\+\s*\d+)[^\n]*\d+[,.]\d{1,2}\b|^\s*(?:ca\.?\s*)?\d+[,.]\d{2}\s*$)/i;

const INLINE_PRICE_RE =
  /(?:\s*(?:[-–—·|,;/]\s*)?(?:(?:\d+\s*\+\s*\d+\s+)?aktion|ab\s+\d+\s*(?:stk\.?|stück|pkg\.?)?)?\s*(?:ca\.?\s*)?(?:\d+(?:[,.]\d{1,2}|[,.]\s*-)\s*(?:€|(?:eur|euro)\b)|\d+[,.]\s*-(?=\s|$))|(?:€|\b(?:eur|euro)\b)\s*\d+(?:[,.]\d{1,2}|[,.]\s*-)?)/gi;

/**
 * Entfernt Preis- und Aktionspreis-Angaben aus Notizen, bevor ein Artikel in den
 * Grundkatalog bzw. die Auswahlliste übernommen wird (v29).
 * Dauerhafte Produktinfos (z. B. "500 g Tasse", "In Bedienung", "Clever · 125 g", "0,5 l")
 * bleiben vollständig erhalten; auf der Einkaufsliste bleiben Preise unverändert stehen.
 */
export function stripPricesFromNote(rawNote) {
  const input = String(rawNote ?? '').trim();
  if (!input) return '';

  const sepRe = /\s*(?:·|;|\||,(?=\s))\s*/;
  const joiner = input.includes('·') ? ' · ' : ', ';
  const rawParts = input.split(sepRe);
  const cleanedParts = [];

  for (const rawPart of rawParts) {
    let part = rawPart.trim();
    if (!part) continue;

    if (PRICE_SEGMENT_RE.test(part)) {
      const stripped = part
        .replace(INLINE_PRICE_RE, '')
        .replace(
          /\b(?:(?:\d+\s*\+\s*\d+\s+)?aktion|ab\s+\d+\s*(?:stk\.?|stück|pkg\.?)?)\s*$/i,
          ''
        )
        .replace(/^[\s·,;\-–—|/]+|[\s·,;\-–—|/]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (
        stripped &&
        !PRICE_SEGMENT_RE.test(stripped) &&
        !/^(?:ca\.?\s*)?\d+(?:[,.]\d{1,2})?$/.test(stripped)
      ) {
        cleanedParts.push(stripped);
      }
      continue;
    }

    part = part
      .replace(INLINE_PRICE_RE, '')
      .replace(/^[\s·,;\-–—|/]+|[\s·,;\-–—|/]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (part) cleanedParts.push(part);
  }

  return cleanedParts.join(joiner);
}

export function normalizeUnit(rawUnit) {
  const s = String(rawUnit ?? '').trim();
  if (!s) return '';
  if (Object.prototype.hasOwnProperty.call(UNIT_MAP, s)) return s;
  const lower = s.toLocaleLowerCase('de-AT');
  if (lower === 'stk' || lower === 'stk.' || lower === 'stück' || lower === 'stueck') {
    return '';
  }
  if (lower === 'dag') return 'dag';
  if (lower === 'g' || lower === 'gramm') return 'g';
  if (lower === 'kg' || lower === 'kilogramm') return 'kg';
  if (lower === 'pkg' || lower === 'pkg.' || lower === 'packung') return 'Pkg.';
  if (lower === 'l' || lower === 'liter') return 'l';
  return '';
}

export function getUnitMeta(unit) {
  return UNIT_MAP[normalizeUnit(unit)] || UNITS[0];
}

export function roundQty(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

export function parseDecimalQty(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? roundQty(raw) : null;
  }
  const str = String(raw ?? '').trim().replace(',', '.');
  if (!str) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) return null;
  return roundQty(num);
}

export function sanitizeQty(raw, unit = '') {
  const parsed = parseDecimalQty(raw);
  if (parsed !== null) return parsed;
  return getUnitMeta(unit).defaultQty || 1;
}

export function stepQty(currentQty, unit = '', direction = 1) {
  const meta = getUnitMeta(unit);
  const base = sanitizeQty(currentQty, meta.id);
  const delta = direction >= 0 ? meta.step : -meta.step;
  const next = roundQty(base + delta);
  if (next <= 0) return base;
  return next;
}

export function canDecreaseQty(currentQty, unit = '') {
  const meta = getUnitMeta(unit);
  const base = sanitizeQty(currentQty, meta.id);
  return roundQty(base - meta.step) > 0;
}

export function formatNumberDeAT(qty) {
  const num = roundQty(Number(qty) || 1);
  if (Number.isInteger(num)) return String(num);
  return String(num).replace('.', ',');
}

export function formatQty(qty, unit = '') {
  const u = normalizeUnit(unit);
  const numStr = formatNumberDeAT(qty);
  return u ? `${numStr} ${u}` : numStr;
}

export function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function normalizeSelectionIds(rawIds) {
  if (!Array.isArray(rawIds)) {
    return { ids: [], changed: true };
  }
  const seen = new Set();
  const ids = [];
  let changed = false;
  for (const raw of rawIds) {
    if (typeof raw !== 'string') {
      changed = true;
      continue;
    }
    const clean = raw.trim();
    if (!clean || seen.has(clean)) {
      changed = true;
      continue;
    }
    seen.add(clean);
    ids.push(clean);
  }
  return { ids, changed };
}

/**
 * Kuratierter österreichischer Standard-Grundkatalog (43 Alltagsartikel über alle Produkt-Kategorien).
 * Wird bei Neuinstallation, „Grundkatalog auf Standard zurücksetzen“ und Werkseinstellungen geladen.
 */
export const DEFAULT_BASE_CATALOG_SEED = Object.freeze([
  // Obst & Gemüse
  Object.freeze({ name: 'Paradeiser', category: 'produce', defaultQty: 500, unit: 'g' }),
  Object.freeze({ name: 'Erdäpfel', category: 'produce', defaultQty: 1, unit: 'kg' }),
  Object.freeze({ name: 'Zwiebeln', category: 'produce', defaultQty: 1, unit: 'kg' }),
  Object.freeze({ name: 'Karotten', category: 'produce', defaultQty: 500, unit: 'g' }),
  Object.freeze({ name: 'Gurke', category: 'produce', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Paprika', category: 'produce', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Äpfel', category: 'produce', defaultQty: 1, unit: 'kg' }),
  Object.freeze({ name: 'Bananen', category: 'produce', defaultQty: 1, unit: 'kg' }),
  // Brot & Gebäck
  Object.freeze({ name: 'Semmeln', category: 'bakery', defaultQty: 4, unit: '' }),
  Object.freeze({ name: 'Schwarzbrot', category: 'bakery', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Toastbrot', category: 'bakery', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Kornspitz', category: 'bakery', defaultQty: 2, unit: '' }),
  // Kühlregal & Milch
  Object.freeze({ name: 'Vollmilch', category: 'dairy', defaultQty: 1, unit: 'l' }),
  Object.freeze({ name: 'Teebutter', category: 'dairy', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Eier', category: 'dairy', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Topfen', category: 'dairy', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Sauerrahm', category: 'dairy', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Schlagobers', category: 'dairy', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Bergkäse', category: 'dairy', defaultQty: 20, unit: 'dag' }),
  Object.freeze({ name: 'Naturjoghurt', category: 'dairy', defaultQty: 1, unit: '' }),
  // Fleisch/Wurst/Fisch
  Object.freeze({ name: 'Extrawurst', category: 'meat_fish', defaultQty: 15, unit: 'dag' }),
  Object.freeze({ name: 'Beinschinken', category: 'meat_fish', defaultQty: 15, unit: 'dag' }),
  Object.freeze({ name: 'Faschiertes', category: 'meat_fish', defaultQty: 500, unit: 'g' }),
  Object.freeze({ name: 'Hühnerbrust', category: 'meat_fish', defaultQty: 500, unit: 'g' }),
  // Tiefkühl
  Object.freeze({ name: 'TK-Spinat', category: 'frozen', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'TK-Erbsen', category: 'frozen', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Pommes', category: 'frozen', defaultQty: 1, unit: 'Pkg.' }),
  // Trockensortiment & Backen
  Object.freeze({ name: 'Mehl glatt', category: 'dry_baking', defaultQty: 1, unit: 'kg' }),
  Object.freeze({ name: 'Zucker', category: 'dry_baking', defaultQty: 1, unit: 'kg' }),
  Object.freeze({ name: 'Nudeln', category: 'dry_baking', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Reis', category: 'dry_baking', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Kaffee', category: 'dry_baking', defaultQty: 1, unit: 'Pkg.' }),
  // Konserven/Öle/Gewürze
  Object.freeze({ name: 'Olivenöl', category: 'canned_oils_spices', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Kürbiskernöl', category: 'canned_oils_spices', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Essig', category: 'canned_oils_spices', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Salz', category: 'canned_oils_spices', defaultQty: 1, unit: '' }),
  // Getränke
  Object.freeze({ name: 'Mineralwasser', category: 'beverages', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Apfelsaft', category: 'beverages', defaultQty: 1, unit: 'l' }),
  // Drogerie & Haushalt
  Object.freeze({ name: 'Klopapier', category: 'drugstore_household', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Küchenrolle', category: 'drugstore_household', defaultQty: 1, unit: 'Pkg.' }),
  Object.freeze({ name: 'Spülmittel', category: 'drugstore_household', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Waschmittel', category: 'drugstore_household', defaultQty: 1, unit: '' }),
  Object.freeze({ name: 'Zahnpasta', category: 'drugstore_household', defaultQty: 1, unit: '' }),
]);

export function createSeedBaseCatalog() {
  const now = Date.now();
  return DEFAULT_BASE_CATALOG_SEED.map((seed) => {
    const unit = normalizeUnit(seed.unit);
    return {
      id: createId('base'),
      name: seed.name,
      category: seed.category,
      defaultQty: sanitizeQty(seed.defaultQty, unit),
      unit,
      note: '',
      createdAt: now,
      updatedAt: now,
    };
  });
}

export function createDefaultShops() {
  return [{ id: DEFAULT_SHOP_ID, name: DEFAULT_SHOP_NAME, selectionIds: [] }];
}

export function createDefaultState({ seedBaseCatalog = false } = {}) {
  const defaultClientId = createId('client');
  const now = Date.now();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    activeClientId: defaultClientId,
    clients: [
      {
        id: defaultClientId,
        name: 'Privat',
        color: CLIENT_COLORS[0],
        shops: createDefaultShops(),
        activeShopId: DEFAULT_SHOP_ID,
        selectionIds: [],
        createdAt: now,
      },
    ],
    baseCatalog: seedBaseCatalog ? createSeedBaseCatalog() : [],
    clientCatalog: [],
    shoppingLists: {
      [defaultClientId]: [],
    },
    learnedCategories: {},
    settings: {
      wakeLockEnabled: true,
      doneSectionOpen: true,
      paperStyle: 'dark', // 'dark' | 'paper' (v37)
      categoryOrder: [...DEFAULT_CATEGORY_ORDER],
      selectionBackfillV10Done: true,
      homeHiddenClientIds: [],
    },
  };
}

/**
 * Verlustfreie Migration & Integritätsprüfung (v1/v2 -> v3):
 * - Ergänzt shops & activeShopId auf jedem Klienten (Standard: [{ id: 'shop_default', name: 'Allgemein', selectionIds: [] }])
 * - Ergänzt selectionIds: string[] auf jedem Client und jedem Shop (v2 -> v3)
 * - Ergänzt unit auf BaseCatalogItem / ClientCatalogItem / ShoppingListItem
 * - Ergänzt shopId auf jedem ShoppingListItem (Standard: erstes Geschäft / 'shop_default')
 */
const VALID_ITEM_STATUSES = new Set(['open', 'done', 'out_of_stock']);
export const VALID_PAPER_STYLES = Object.freeze(['dark', 'paper']);

export function normalizePaperStyle(raw) {
  return raw === 'paper' ? 'paper' : 'dark';
}

export function migrateState(loaded) {
  if (
    !loaded ||
    typeof loaded !== 'object' ||
    !Array.isArray(loaded.clients) ||
    loaded.clients.length === 0
  ) {
    return { state: createDefaultState(), migrated: true };
  }

  let migrated = loaded.schemaVersion !== CURRENT_SCHEMA_VERSION;

  const validRawClients = loaded.clients.filter((c) => c && typeof c === 'object');
  if (validRawClients.length !== loaded.clients.length) {
    migrated = true;
  }
  if (validRawClients.length === 0) {
    return { state: createDefaultState(), migrated: true };
  }

  const clients = validRawClients.map((rawClient, idx) => {
    let shops = Array.isArray(rawClient.shops)
      ? rawClient.shops
          .filter(
            (s) =>
              s &&
              typeof s.id === 'string' &&
              typeof s.name === 'string' &&
              s.name.trim()
          )
          .map((s) => {
            const normSel = normalizeSelectionIds(s.selectionIds);
            if (normSel.changed) migrated = true;
            const shopObj = {
              id: s.id,
              name: s.name.trim(),
              selectionIds: normSel.ids,
            };
            if (typeof s.note === 'string' && s.note.trim()) {
              shopObj.note = s.note.trim();
            }
            if (Array.isArray(s.categoryOrder) && s.categoryOrder.length > 0) {
              const normCat = normalizeCategoryOrder(s.categoryOrder);
              const identical =
                s.categoryOrder.length === normCat.length &&
                s.categoryOrder.every((id, i) => id === normCat[i]);
              if (!identical) migrated = true;
              shopObj.categoryOrder = normCat;
            } else if (s.categoryOrder !== undefined) {
              migrated = true;
            }
            return shopObj;
          })
      : [];

    if (shops.length === 0) {
      shops = createDefaultShops();
      migrated = true;
    }

    let activeShopId = rawClient.activeShopId;
    if (!activeShopId || !shops.some((s) => s.id === activeShopId)) {
      activeShopId = shops[0].id;
      migrated = true;
    }

    const clientSel = normalizeSelectionIds(rawClient.selectionIds);
    if (clientSel.changed) migrated = true;

    return {
      id: rawClient.id || createId('client'),
      name: String(rawClient.name || 'Person').trim() || 'Person',
      color: rawClient.color || CLIENT_COLORS[idx % CLIENT_COLORS.length],
      shops,
      activeShopId,
      selectionIds: clientSel.ids,
      createdAt: rawClient.createdAt || Date.now(),
    };
  });

  const validClientIds = new Set(clients.map((c) => c.id));
  const activeClientId = validClientIds.has(loaded.activeClientId)
    ? loaded.activeClientId
    : clients[0].id;

  const baseCatalog = [];
  if (Array.isArray(loaded.baseCatalog)) {
    for (const b of loaded.baseCatalog) {
      if (!b || typeof b !== 'object' || typeof b.name !== 'string' || !b.name.trim()) {
        migrated = true;
        continue;
      }
      const cleanName = b.name.trim();
      const id = typeof b.id === 'string' && b.id.trim() ? b.id : createId('base');
      if (id !== b.id) migrated = true;
      const category = isValidCategory(b.category) ? b.category : categorizeItem(cleanName);
      if (category !== b.category) migrated = true;
      const unit = normalizeUnit(b.unit);
      if (b.unit === undefined) migrated = true;
      const rawNote = String(b.note ?? '');
      const cleanCatalogNote = stripPricesFromNote(rawNote);
      if (cleanCatalogNote !== rawNote) migrated = true;
      baseCatalog.push({
        ...b,
        id,
        name: cleanName,
        category,
        unit,
        defaultQty: sanitizeQty(b.defaultQty, unit),
        note: cleanCatalogNote,
      });
    }
  } else if (loaded.baseCatalog !== undefined) {
    migrated = true;
  }

  const clientCatalog = [];
  if (Array.isArray(loaded.clientCatalog)) {
    for (const entry of loaded.clientCatalog) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.id !== 'string' ||
        !entry.id.trim() ||
        typeof entry.clientId !== 'string' ||
        !validClientIds.has(entry.clientId)
      ) {
        migrated = true;
        continue;
      }
      const isOverride = Boolean(entry.baseRefId);
      let nextName = entry.name;
      let nextCategory = entry.category;
      if (!isOverride) {
        if (typeof entry.name !== 'string' || !entry.name.trim()) {
          migrated = true;
          continue;
        }
        nextName = entry.name.trim();
        if (!isValidCategory(entry.category)) {
          nextCategory = categorizeItem(nextName);
          migrated = true;
        }
      } else if (entry.category !== null && entry.category !== undefined && !isValidCategory(entry.category)) {
        nextCategory = null;
        migrated = true;
      }

      let unit;
      if (isOverride) {
        if (entry.unit === undefined) {
          unit = null;
          migrated = true;
        } else {
          unit = entry.unit === null ? null : normalizeUnit(entry.unit);
        }
      } else {
        if (entry.unit === undefined) migrated = true;
        unit = normalizeUnit(entry.unit);
      }
      let nextNote = entry.note;
      if (typeof entry.note === 'string') {
        const cleanedOverrideNote = stripPricesFromNote(entry.note);
        if (cleanedOverrideNote !== entry.note) {
          nextNote = cleanedOverrideNote;
          migrated = true;
        }
      }
      clientCatalog.push({
        ...entry,
        name: nextName,
        category: nextCategory,
        unit,
        note: nextNote,
        defaultQty:
          entry.defaultQty === null || entry.defaultQty === undefined
            ? isOverride
              ? null
              : 1
            : sanitizeQty(entry.defaultQty, unit || ''),
      });
    }
  } else if (loaded.clientCatalog !== undefined) {
    migrated = true;
  }

  const shoppingLists = {};
  const rawLists =
    loaded.shoppingLists && typeof loaded.shoppingLists === 'object' && !Array.isArray(loaded.shoppingLists)
      ? loaded.shoppingLists
      : {};

  for (const client of clients) {
    const validShopIds = new Set(client.shops.map((s) => s.id));
    const fallbackShopId = client.shops[0].id;
    const rawItems = Array.isArray(rawLists[client.id]) ? rawLists[client.id] : [];

    const cleanedItems = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object' || typeof item.name !== 'string' || !item.name.trim()) {
        migrated = true;
        continue;
      }
      const cleanName = item.name.trim();
      const id = typeof item.id === 'string' && item.id.trim() ? item.id : createId('item');
      if (id !== item.id) migrated = true;
      const hasValidShop = typeof item.shopId === 'string' && validShopIds.has(item.shopId);
      if (!hasValidShop) migrated = true;
      const unit = normalizeUnit(item.unit);
      if (item.unit === undefined) migrated = true;
      const status = VALID_ITEM_STATUSES.has(item.status) ? item.status : 'open';
      if (status !== item.status) migrated = true;
      const category = isValidCategory(item.category) ? item.category : categorizeItem(cleanName);
      if (category !== item.category) migrated = true;

      cleanedItems.push({
        ...item,
        id,
        name: cleanName,
        shopId: hasValidShop ? item.shopId : fallbackShopId,
        status,
        category,
        unit,
        qty: sanitizeQty(item.qty, unit),
        note: String(item.note ?? ''),
      });
    }
    shoppingLists[client.id] = cleanedItems;
  }

  const learnedCategories = {};
  if (
    loaded.learnedCategories &&
    typeof loaded.learnedCategories === 'object' &&
    !Array.isArray(loaded.learnedCategories)
  ) {
    for (const [k, v] of Object.entries(loaded.learnedCategories)) {
      if (typeof k === 'string' && k.trim() && isValidCategory(v)) {
        learnedCategories[k] = v;
      } else {
        migrated = true;
      }
    }
  } else if (loaded.learnedCategories !== undefined) {
    migrated = true;
  }

  const rawCategoryOrder = loaded.settings?.categoryOrder;
  const categoryOrder = normalizeCategoryOrder(rawCategoryOrder);
  const hasIdenticalCategoryOrder =
    Array.isArray(rawCategoryOrder) &&
    rawCategoryOrder.length === categoryOrder.length &&
    rawCategoryOrder.every((id, i) => id === categoryOrder[i]);
  if (!hasIdenticalCategoryOrder) migrated = true;

  const alreadyBackfilled = loaded.settings?.selectionBackfillV10Done === true;
  if (!alreadyBackfilled) migrated = true;

  const rawHiddenClients = loaded.settings?.homeHiddenClientIds;
  const homeHiddenClientIds = [];
  const seenHiddenClients = new Set();
  let hiddenClientsChanged = !Array.isArray(rawHiddenClients);
  if (Array.isArray(rawHiddenClients)) {
    for (const rawId of rawHiddenClients) {
      if (
        typeof rawId !== 'string' ||
        !validClientIds.has(rawId) ||
        seenHiddenClients.has(rawId)
      ) {
        hiddenClientsChanged = true;
        continue;
      }
      seenHiddenClients.add(rawId);
      homeHiddenClientIds.push(rawId);
    }
  }
  if (hiddenClientsChanged) migrated = true;

  const rawPaperStyle = loaded.settings?.paperStyle;
  const paperStyle = normalizePaperStyle(rawPaperStyle);
  if (rawPaperStyle !== paperStyle) migrated = true;

  const normalized = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    activeClientId,
    clients,
    baseCatalog,
    clientCatalog,
    shoppingLists,
    learnedCategories,
    settings: {
      wakeLockEnabled: loaded.settings?.wakeLockEnabled ?? true,
      doneSectionOpen: loaded.settings?.doneSectionOpen ?? true,
      paperStyle,
      categoryOrder,
      selectionBackfillV10Done: true,
      homeHiddenClientIds,
    },
  };

  // Einmaliger v10-Backfill: Bestehende Einkaufslisten-Einträge in die jeweiligen Auswahllisten übernehmen
  if (!alreadyBackfilled) {
    for (const client of normalized.clients) {
      const items = normalized.shoppingLists[client.id] || [];
      for (const item of items) {
        const res = ensureItemInSelection(
          normalized,
          client.id,
          item.shopId || DEFAULT_SHOP_ID,
          item
        );
        if (!item.catalogRef && res?.catalogRef) {
          item.catalogRef = res.catalogRef;
        }
      }
    }
  }

  // Verwaiste Katalog-Referenzen in Overrides, selectionIds und Listen bereinigen (idempotent)
  if (pruneOrphanedCatalogRefs(normalized)) {
    migrated = true;
  }

  return { state: normalized, migrated };
}

/**
 * Pure Merge-Funktion: Kombiniert Grundkatalog, Klienten-Overrides (baseRefId)
 * und rein klientenspezifische Artikel (baseRefId === null) für einen Klienten.
 */
export function mergeCatalogForClient(appState, clientId) {
  if (!appState || !clientId) return [];

  const overridesByBaseId = new Map();
  const clientOnlyItems = [];

  for (const entry of appState.clientCatalog || []) {
    if (entry.clientId !== clientId) continue;
    if (entry.baseRefId) {
      overridesByBaseId.set(entry.baseRefId, entry);
    } else if (!entry.hidden) {
      clientOnlyItems.push(entry);
    }
  }

  const merged = [];

  for (const base of appState.baseCatalog || []) {
    const ov = overridesByBaseId.get(base.id) || null;
    if (ov && ov.hidden) continue;

    const name = ov && ov.name !== null && ov.name !== undefined ? ov.name : base.name;
    const category =
      ov && ov.category !== null && ov.category !== undefined
        ? ov.category
        : base.category;
    const unit = normalizeUnit(
      ov && ov.unit !== null && ov.unit !== undefined ? ov.unit : base.unit
    );
    const defaultQty = sanitizeQty(
      ov && ov.defaultQty !== null && ov.defaultQty !== undefined
        ? ov.defaultQty
        : base.defaultQty,
      unit
    );
    const note = ov && ov.note !== null && ov.note !== undefined ? ov.note : base.note;

    merged.push({
      key: ov ? `override:${base.id}:${ov.id}` : `base:${base.id}`,
      source: ov ? 'override' : 'base',
      baseId: base.id,
      clientItemId: ov ? ov.id : null,
      name,
      category: isValidCategory(category) ? category : 'other',
      defaultQty,
      unit,
      note: String(note ?? ''),
      baseItem: base,
      overrideItem: ov,
    });
  }

  for (const cli of clientOnlyItems) {
    const unit = normalizeUnit(cli.unit);
    merged.push({
      key: `client:${cli.id}`,
      source: 'client',
      baseId: null,
      clientItemId: cli.id,
      name: String(cli.name ?? ''),
      category: isValidCategory(cli.category) ? cli.category : 'other',
      defaultQty: sanitizeQty(cli.defaultQty, unit),
      unit,
      note: String(cli.note ?? ''),
      baseItem: null,
      overrideItem: cli,
    });
  }

  merged.sort((a, b) => compareDeAT(a.name, b.name));
  return merged;
}

/**
 * Pure Suchfunktion mit de-AT Kollation und Relevanz-Ranking:
 * 1) Prefix auf Name, 2) Substring auf Name, 3) Treffer in Notiz.
 */
export function searchMergedCatalog(mergedItems, query) {
  const q = normalizeItemName(query);
  if (!q) {
    return [...mergedItems].sort((a, b) => compareDeAT(a.name, b.name));
  }

  const prefixMatches = [];
  const nameMatches = [];
  const noteMatches = [];

  for (const item of mergedItems) {
    const normName = normalizeItemName(item.name);
    const normNote = normalizeItemName(item.note);

    if (normName.startsWith(q)) {
      prefixMatches.push(item);
    } else if (normName.includes(q)) {
      nameMatches.push(item);
    } else if (normNote && normNote.includes(q)) {
      noteMatches.push(item);
    }
  }

  prefixMatches.sort((a, b) => compareDeAT(a.name, b.name));
  nameMatches.sort((a, b) => compareDeAT(a.name, b.name));
  noteMatches.sort((a, b) => compareDeAT(a.name, b.name));

  return [...prefixMatches, ...nameMatches, ...noteMatches];
}

/**
 * Pure Listen-Logik zum Hinzufügen / Reaktivieren innerhalb eines Geschäfts (shopId):
 * - Vorhanden als 'done' oder 'out_of_stock' im selben Geschäft -> Reaktivierung auf 'open' (kein Duplikat)
 * - Vorhanden als 'open' im selben Geschäft -> qty wird addiert
 * - Nicht vorhanden im selben Geschäft -> neuer 'open'-Eintrag
 */
export function applyAddListItem(list, payload, learnedCategories = {}) {
  const cleanName = String(payload?.name ?? '').trim();
  if (!cleanName) return null;

  const targetShopId = payload.shopId || DEFAULT_SHOP_ID;
  const targetUnit = normalizeUnit(payload.unit);
  const qtyToAdd = sanitizeQty(payload.qty ?? 1, targetUnit);
  const cleanNote = String(payload.note ?? '').trim();
  const catalogRef = payload.catalogRef
    ? {
        baseId: payload.catalogRef.baseId ?? null,
        clientItemId: payload.catalogRef.clientItemId ?? null,
      }
    : null;
  const resolvedCategory = isValidCategory(payload.category)
    ? payload.category
    : categorizeItem(cleanName, learnedCategories, cleanNote, targetUnit);

  const normTarget = normalizeItemName(cleanName);
  const existing = list.find((item) => {
    const itemShop = item.shopId || DEFAULT_SHOP_ID;
    if (itemShop !== targetShopId) return false;
    if (catalogRef?.baseId && item.catalogRef?.baseId === catalogRef.baseId) {
      return true;
    }
    if (
      catalogRef?.clientItemId &&
      item.catalogRef?.clientItemId === catalogRef.clientItemId
    ) {
      return true;
    }
    return normalizeItemName(item.name) === normTarget;
  });

  const now = Date.now();

  if (existing) {
    if (existing.status === 'done' || existing.status === 'out_of_stock') {
      existing.status = 'open';
      existing.name = cleanName;
      if (catalogRef) {
        existing.catalogRef = catalogRef;
        existing.note = cleanNote;
        existing.category = resolvedCategory;
        existing.unit = targetUnit;
        existing.qty = sanitizeQty(payload.reactivateQty ?? payload.qty ?? 1, targetUnit);
      } else {
        existing.unit = payload.unit !== undefined ? targetUnit : normalizeUnit(existing.unit);
        existing.qty =
          payload.reactivateQty !== undefined
            ? sanitizeQty(payload.reactivateQty, existing.unit)
            : 1;
        if (cleanNote) existing.note = cleanNote;
      }
      existing.updatedAt = now;
      return { item: existing, action: 'reactivated' };
    }

    existing.qty = roundQty(sanitizeQty(existing.qty, existing.unit) + qtyToAdd);
    if (catalogRef && !existing.catalogRef) {
      existing.catalogRef = catalogRef;
    }
    if (cleanNote && !existing.note) {
      existing.note = cleanNote;
    }
    existing.updatedAt = now;
    return { item: existing, action: 'incremented' };
  }

  const newItem = {
    id: createId('item'),
    shopId: targetShopId,
    catalogRef,
    name: cleanName,
    qty: qtyToAdd,
    unit: targetUnit,
    note: cleanNote,
    category: resolvedCategory,
    status: 'open',
    addedAt: now,
    updatedAt: now,
  };
  list.push(newItem);
  return { item: newItem, action: 'added' };
}

// --- Pure Foto-Zettel- & Kaskaden-Helfer ---

export const PHOTO_LINE_DEFAULT_WIDTH = 0.4;
export const PHOTO_LINE_MIN_WIDTH = 0.12;
export const PHOTO_LINE_MAX_WIDTH = 0.92;
export const PHOTO_LINE_MARGIN_X = 0.02;

function clamp01(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function clampPhotoLineWidth(val) {
  if (val === undefined || val === null) return PHOTO_LINE_DEFAULT_WIDTH;
  const n = Number(val);
  if (!Number.isFinite(n)) return PHOTO_LINE_DEFAULT_WIDTH;
  return Math.min(PHOTO_LINE_MAX_WIDTH, Math.max(PHOTO_LINE_MIN_WIDTH, n));
}

function clampPhotoLineCenterX(x, w) {
  const half = w / 2;
  const minX = PHOTO_LINE_MARGIN_X + half;
  const maxX = 1 - PHOTO_LINE_MARGIN_X - half;
  return Math.min(maxX, Math.max(minX, clamp01(x)));
}

export function normalizePhotoMarkers(markers) {
  if (!Array.isArray(markers)) return [];
  const result = [];
  for (const m of markers) {
    if (!m || typeof m !== 'object') continue;
    if (!Number.isFinite(Number(m.x)) || !Number.isFinite(Number(m.y))) continue;
    const id =
      typeof m.id === 'string' && m.id.trim().length > 0 ? m.id.trim() : createId('mk');
    const w = clampPhotoLineWidth(m.w);
    result.push({
      id,
      x: clampPhotoLineCenterX(m.x, w),
      y: clamp01(m.y),
      w,
    });
  }
  return result;
}

/**
 * Abwärtskompatible Normalisierung eines scanPhotos-Datensatzes:
 * Alt-Daten ohne markers (oder mit altem strokes-Feld) erhalten sauber markers: [].
 */
export function normalizePhotoRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  return {
    id: rec.id,
    clientId: rec.clientId,
    shopId: rec.shopId || DEFAULT_SHOP_ID,
    blob: rec.blob,
    width: Math.max(1, Math.round(Number(rec.width) || 1)),
    height: Math.max(1, Math.round(Number(rec.height) || 1)),
    markers: normalizePhotoMarkers(rec.markers),
    createdAt: rec.createdAt || 0,
  };
}

export function filterPhotosForShop(records, clientId, shopId = DEFAULT_SHOP_ID) {
  if (!Array.isArray(records) || !clientId) return [];
  const targetShop = shopId || DEFAULT_SHOP_ID;
  return records
    .filter(
      (rec) =>
        rec &&
        rec.clientId === clientId &&
        (rec.shopId || DEFAULT_SHOP_ID) === targetShop
    )
    .map((rec) => normalizePhotoRecord(rec))
    .filter(Boolean)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function cascadeRemovePhotosForClient(records, clientId) {
  if (!Array.isArray(records) || !clientId) return [];
  return records.filter((rec) => rec && rec.clientId !== clientId);
}

export function cascadeRemovePhotosForShop(records, clientId, shopId = DEFAULT_SHOP_ID) {
  if (!Array.isArray(records) || !clientId) return [];
  const targetShop = shopId || DEFAULT_SHOP_ID;
  return records.filter(
    (rec) =>
      rec &&
      !(rec.clientId === clientId && (rec.shopId || DEFAULT_SHOP_ID) === targetShop)
  );
}

// --- IndexedDB-Layer ---

let db = null;
let state = null;
let writeQueue = Promise.resolve();
let photoWriteQueue = Promise.resolve();
const listeners = new Set();
const persistErrorListeners = new Set();
const photoCountMap = new Map();

function notifyPersistError(err) {
  for (const fn of persistErrorListeners) {
    try {
      fn(err);
    } catch (cbErr) {
      console.error('Fehler im Persist-Error-Listener:', cbErr);
    }
  }
}

export function onPersistError(listener) {
  if (typeof listener !== 'function') return () => {};
  persistErrorListeners.add(listener);
  return () => persistErrorListeners.delete(listener);
}
export const DEFAULT_AI_SECRETS = Object.freeze({
  geminiApiKey: '',
  geminiModel: 'gemini-4-neon',
  geminiThinkingLevel: 'medium',
});

const VALID_AI_THINKING_LEVELS = new Set(['low', 'medium', 'high']);

export function normalizeAiSecrets(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const apiKey = typeof src.geminiApiKey === 'string' ? src.geminiApiKey.trim() : '';
  const model =
    typeof src.geminiModel === 'string' && src.geminiModel.trim()
      ? src.geminiModel.trim().replace(/^models\//i, '')
      : DEFAULT_AI_SECRETS.geminiModel;
  const levelRaw =
    typeof src.geminiThinkingLevel === 'string'
      ? src.geminiThinkingLevel.trim().toLowerCase()
      : '';
  const thinkingLevel = VALID_AI_THINKING_LEVELS.has(levelRaw)
    ? levelRaw
    : DEFAULT_AI_SECRETS.geminiThinkingLevel;

  return {
    geminiApiKey: apiKey,
    geminiModel: model,
    geminiThinkingLevel: thinkingLevel,
  };
}

let aiSecrets = { ...DEFAULT_AI_SECRETS };

let storageInfo = {
  supported: false,
  persisted: false,
  usage: null,
  quota: null,
};

function cloneDeep(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB wird von diesem Browser nicht unterstützt.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_APP_STATE)) {
        database.createObjectStore(STORE_APP_STATE);
      }
      if (!database.objectStoreNames.contains(STORE_SCAN_PHOTOS)) {
        const photoStore = database.createObjectStore(STORE_SCAN_PHOTOS, {
          keyPath: 'id',
        });
        photoStore.createIndex('by_clientId', 'clientId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
  });
}

function idbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(storeName, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbGetAllPhotosByClient(clientId) {
  if (!db || !clientId) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SCAN_PHOTOS, 'readonly');
    const store = tx.objectStore(STORE_SCAN_PHOTOS);
    const index = store.index('by_clientId');
    const req = index.getAll(IDBKeyRange.only(clientId));
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

export function photoCountKey(clientId, shopId) {
  return `${clientId}::${shopId || DEFAULT_SHOP_ID}`;
}

export function getPhotoCountsSnapshot() {
  const obj = {};
  for (const [k, v] of photoCountMap.entries()) {
    if (v > 0) obj[k] = v;
  }
  return obj;
}

export function refreshPhotoCounts() {
  if (!db) return Promise.resolve(photoCountMap);
  return new Promise((resolve, reject) => {
    const nextMap = new Map();
    const tx = db.transaction(STORE_SCAN_PHOTOS, 'readonly');
    const store = tx.objectStore(STORE_SCAN_PHOTOS);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const val = cursor.value;
        if (val && val.clientId) {
          const key = photoCountKey(val.clientId, val.shopId || DEFAULT_SHOP_ID);
          nextMap.set(key, (nextMap.get(key) || 0) + 1);
        }
        cursor.continue();
      }
    };
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => {
      photoCountMap.clear();
      for (const [k, v] of nextMap.entries()) {
        photoCountMap.set(k, v);
      }
      resolve(photoCountMap);
    };
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Leichtgewichtige Abfrage aller Foto-Zettel-Anzahlen pro "${clientId}::${shopId}"
 * aus IndexedDB (ohne Decodierung der binären Blobs).
 */
export async function getAllScanPhotoCounts() {
  await photoWriteQueue;
  await refreshPhotoCounts();
  return getPhotoCountsSnapshot();
}

export function getPhotoCountFromMap(photoCountsByKey, clientId, shopId = DEFAULT_SHOP_ID) {
  if (!clientId) return 0;
  const key = photoCountKey(clientId, shopId);
  if (photoCountsByKey instanceof Map) {
    return Number(photoCountsByKey.get(key)) || 0;
  }
  if (photoCountsByKey && typeof photoCountsByKey === 'object') {
    return Number(photoCountsByKey[key]) || 0;
  }
  return photoCountMap.get(key) || 0;
}

export function getPhotoCountForClient(clientId, photoCountsByKey) {
  if (!clientId) return 0;
  const prefix = `${clientId}::`;
  let total = 0;
  if (photoCountsByKey instanceof Map) {
    for (const [k, v] of photoCountsByKey.entries()) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        total += Number(v) || 0;
      }
    }
    return total;
  }
  if (photoCountsByKey && typeof photoCountsByKey === 'object') {
    for (const [k, v] of Object.entries(photoCountsByKey)) {
      if (k.startsWith(prefix)) {
        total += Number(v) || 0;
      }
    }
    return total;
  }
  for (const [k, v] of photoCountMap.entries()) {
    if (k.startsWith(prefix)) {
      total += Number(v) || 0;
    }
  }
  return total;
}

/**
 * Pure Badge-Berechnung für ein einzelnes Geschäft: offene Artikel + gespeicherte Foto-Zettel.
 */
/**
 * Berechnet den effektiven Offen-Zähler eines Geschäfts (v41):
 * - Sind Artikel in der Liste des Geschäfts vorhanden (egal ob offen, erledigt oder ausverkauft),
 *   zählen ausschließlich die offenen Artikel (Foto-Zettel werden NICHT oben drauf addiert).
 * - Nur wenn von Haus aus gar keine Artikel in der Liste stehen (reiner Offline-Foto-Zettel),
 *   zählt die Foto-Anzahl als offener Hinweis.
 */
export function computeShopBadgeCount(
  appState,
  clientId,
  shopId = DEFAULT_SHOP_ID,
  photoCountsByKey
) {
  if (!appState || !clientId) return 0;
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const list = Array.isArray(appState.shoppingLists?.[clientId])
    ? appState.shoppingLists[clientId]
    : [];
  let totalCount = 0;
  let openCount = 0;
  for (const item of list) {
    if ((item.shopId || DEFAULT_SHOP_ID) === targetShop) {
      totalCount += 1;
      if (item.status === 'open') {
        openCount += 1;
      }
    }
  }
  if (totalCount > 0) {
    return openCount;
  }
  return getPhotoCountFromMap(photoCountsByKey, clientId, targetShop);
}

/**
 * Liefert die Anzeigereihenfolge der Geschäfts-Chips für die Leiste ohne Mutation von `shops`:
 * - Bei activeTab === 'list' (Einkaufsliste): stabil absteigend nach effektivem Zähler
 *   (offene Artikel + Foto-Zettel); Gleichstand (inkl. 0) behält strikt die manuelle Reihenfolge;
 *   Allgemein ('shop_default') nimmt ohne Sonderbehandlung teil.
 * - Bei activeTab !== 'list' (z. B. 'catalog' / Auswahlliste): unveränderte manuelle Reihenfolge.
 */
export function getOrderedShopsForBar(
  shops,
  badgeCountByShopId = {},
  activeTab = 'list',
  frozenShopIds = null
) {
  if (!Array.isArray(shops)) return [];
  const copy = [...shops];
  if (activeTab !== 'list') {
    return copy;
  }
  if (Array.isArray(frozenShopIds) && frozenShopIds.length > 0) {
    const byId = new Map();
    for (const s of copy) {
      if (s && s.id) byId.set(s.id, s);
    }
    const ordered = [];
    const seen = new Set();
    for (const id of frozenShopIds) {
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      ordered.push(byId.get(id));
    }
    for (const s of copy) {
      if (!s || !s.id || seen.has(s.id)) continue;
      seen.add(s.id);
      ordered.push(s);
    }
    return ordered;
  }
  const getCount = (shop) => {
    if (!shop || !shop.id) return 0;
    if (badgeCountByShopId instanceof Map) {
      return Number(badgeCountByShopId.get(shop.id)) || 0;
    }
    return Number(badgeCountByShopId?.[shop.id]) || 0;
  };
  return copy
    .map((shop, index) => ({ shop, index, count: getCount(shop) }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.index - b.index;
    })
    .map((entry) => entry.shop);
}

/**
 * Adaptives UI („Konzept A“, v23): Ermittelt die aktuelle Komplexität des Datenbestands.
 * Bei 1 Person und 1 Geschäft greift isSimpleMode === true (flaches UI ohne Verwaltungs-Ballast).
 */
export function getUiComplexityState(appState = state) {
  const clients = Array.isArray(appState?.clients) ? appState.clients : [];
  const hasMultiplePersons = clients.length > 1;
  const hasMultipleShopsGlobal = clients.some(
    (c) => Array.isArray(c?.shops) && c.shops.length > 1
  );
  const activeClient =
    clients.find((c) => c.id === appState?.activeClientId) || clients[0] || null;
  const hasMultipleShopsActive = Boolean(
    activeClient && Array.isArray(activeClient.shops) && activeClient.shops.length > 1
  );
  const isSimpleMode = !hasMultiplePersons && !hasMultipleShopsGlobal;
  return {
    hasMultiplePersons,
    hasMultipleShopsGlobal,
    hasMultipleShopsActive,
    isSimpleMode,
  };
}

export function resolveInitialTab() {
  return 'list';
}

/**
 * View-Model für den smarten Personen-Umschalter im Header (v28):
 * - Personen mit offenen Artikeln/Foto-Zetteln stehen immer oben (absteigend nach Offen-Anzahl,
 *   alphabetischer Tie-Breaker), inkl. kompakter Liste ihrer offenen Geschäfte.
 * - Personen ohne offene Posten folgen alphabetisch darunter.
 * - Berechnet zusätzlich, wie viele andere Personen noch offene Posten haben (Header-Badge).
 */
export function buildClientSwitcherData(appState = state, photoCountsByKey) {
  if (!appState || !Array.isArray(appState.clients)) {
    return {
      openClients: [],
      doneClients: [],
      orderedClients: [],
      otherOpenClientsCount: 0,
      otherOpenItemsCount: 0,
    };
  }
  const activeClientId = appState.activeClientId || appState.clients[0]?.id;
  const enriched = appState.clients.map((client) => {
    const rawShops = Array.isArray(client.shops) ? client.shops : [];
    const list = Array.isArray(appState.shoppingLists?.[client.id])
      ? appState.shoppingLists[client.id]
      : [];

    const totalByShop = {};
    const openByShop = {};
    for (const item of list) {
      if (!item) continue;
      const sid = item.shopId || DEFAULT_SHOP_ID;
      totalByShop[sid] = (totalByShop[sid] || 0) + 1;
      if (item.status === 'open') {
        openByShop[sid] = (openByShop[sid] || 0) + 1;
      }
    }

    const badgeCountByShopId = {};
    const photoByShop = {};
    for (const shop of rawShops) {
      const totalCount = totalByShop[shop.id] || 0;
      const openCount = openByShop[shop.id] || 0;
      const photoCount = getPhotoCountFromMap(photoCountsByKey, client.id, shop.id);
      photoByShop[shop.id] = photoCount;
      badgeCountByShopId[shop.id] = totalCount > 0 ? openCount : photoCount;
    }

    const orderedShops = getOrderedShopsForBar(rawShops, badgeCountByShopId, 'list');
    const openShops = orderedShops
      .map((shop) => {
        const openCount = openByShop[shop.id] || 0;
        const photoCount = photoByShop[shop.id] || 0;
        const badgeCount = badgeCountByShopId[shop.id] || 0;
        return { shop, openCount, photoCount, badgeCount };
      })
      .filter((entry) => entry.badgeCount > 0);

    const totalOpenCount = computeClientBadgeCount(appState, client.id, photoCountsByKey);
    const totalPhotoCount = openShops.reduce((sum, s) => sum + s.photoCount, 0);

    return {
      client,
      isActive: client.id === activeClientId,
      totalOpenCount,
      totalPhotoCount,
      hasOpen: totalOpenCount > 0,
      openShops,
      firstOpenShopId: openShops[0]?.shop?.id || null,
    };
  });

  const byNameDe = (a, b) =>
    String(a.client?.name ?? '').localeCompare(String(b.client?.name ?? ''), 'de', {
      sensitivity: 'base',
      numeric: true,
    });

  const openClients = enriched
    .filter((entry) => entry.hasOpen)
    .sort((a, b) => {
      if (b.totalOpenCount !== a.totalOpenCount) {
        return b.totalOpenCount - a.totalOpenCount;
      }
      return byNameDe(a, b);
    });

  const doneClients = enriched.filter((entry) => !entry.hasOpen).sort(byNameDe);

  const otherOpen = openClients.filter((entry) => !entry.isActive);
  const otherOpenClientsCount = otherOpen.length;
  const otherOpenItemsCount = otherOpen.reduce((sum, e) => sum + e.totalOpenCount, 0);

  return {
    openClients,
    doneClients,
    orderedClients: [...openClients, ...doneClients],
    otherOpenClientsCount,
    otherOpenItemsCount,
  };
}

/**
 * View-Model für den smarten Geschäfts-Umschalter im Header (v30):
 * - Offene Geschäfte (Artikel + Foto-Zettel > 0) stehen immer oben (absteigend nach Offen-Anzahl,
 *   stabiler manueller Tie-Breaker).
 * - Leere Geschäfte folgen in ihrer gewohnten manuellen Reihenfolge darunter.
 */
export function buildShopSwitcherData(
  appState = state,
  clientId = appState?.activeClientId,
  photoCountsByKey
) {
  const client =
    (appState?.clients || []).find((c) => c.id === clientId) || appState?.clients?.[0];
  if (!client) {
    return {
      client: null,
      openShops: [],
      emptyShops: [],
      orderedShops: [],
      otherOpenShopsCount: 0,
    };
  }

  const rawShops = Array.isArray(client.shops) ? client.shops : [];
  const activeShopId = client.activeShopId || rawShops[0]?.id || DEFAULT_SHOP_ID;
  const list = Array.isArray(appState.shoppingLists?.[client.id])
    ? appState.shoppingLists[client.id]
    : [];

  const totalByShop = {};
  const openByShop = {};
  for (const item of list) {
    if (!item) continue;
    const sid = item.shopId || DEFAULT_SHOP_ID;
    totalByShop[sid] = (totalByShop[sid] || 0) + 1;
    if (item.status === 'open') {
      openByShop[sid] = (openByShop[sid] || 0) + 1;
    }
  }

  const badgeCountByShopId = {};
  const photoByShop = {};
  for (const shop of rawShops) {
    const totalCount = totalByShop[shop.id] || 0;
    const openCount = openByShop[shop.id] || 0;
    const photoCount = getPhotoCountFromMap(photoCountsByKey, client.id, shop.id);
    photoByShop[shop.id] = photoCount;
    badgeCountByShopId[shop.id] = totalCount > 0 ? openCount : photoCount;
  }

  const ordered = getOrderedShopsForBar(rawShops, badgeCountByShopId, 'list').map((shop) => {
    const openCount = openByShop[shop.id] || 0;
    const photoCount = photoByShop[shop.id] || 0;
    const badgeCount = badgeCountByShopId[shop.id] || 0;
    return {
      shop,
      isActive: shop.id === activeShopId,
      openCount,
      photoCount,
      badgeCount,
      hasOpen: badgeCount > 0,
    };
  });

  const openShops = ordered.filter((entry) => entry.hasOpen);
  const emptyShops = ordered.filter((entry) => !entry.hasOpen);
  const otherOpenShopsCount = openShops.filter((entry) => !entry.isActive).length;

  return {
    client,
    openShops,
    emptyShops,
    orderedShops: ordered,
    otherOpenShopsCount,
  };
}

/**
 * Sortiert Klienten alphabetisch nach deutschem Standard (ohne Mutation des Original-Arrays).
 */
export function getAlphabeticalClients(clients) {
  if (!Array.isArray(clients)) return [];
  return [...clients].sort((a, b) =>
    String(a?.name ?? '').localeCompare(String(b?.name ?? ''), 'de', {
      sensitivity: 'base',
      numeric: true,
    })
  );
}

/**
 * Reine View-Model-Aufbereitung für den Startbildschirm („Übersicht“, v19/v20):
 * - Sortiert Klienten strikt alphabetisch über getAlphabeticalClients() ohne Mutation.
 * - Berücksichtigt state.settings.homeHiddenClientIds (bei includeHidden: true werden alle Klienten geliefert).
 * - Sortiert Geschäfte je Klient nach v18-Logik (absteigend nach offenen Artikeln + Foto-Zetteln,
 *   stabiler manueller Tie-Breaker bei Gleichstand und 0, Allgemein regulär dabei).
 */
export function buildHomeOverviewData(
  appState,
  photoCountsByKey,
  { includeHidden = false } = {}
) {
  if (!appState || !Array.isArray(appState.clients)) return [];

  const hiddenSet = new Set(
    Array.isArray(appState.settings?.homeHiddenClientIds)
      ? appState.settings.homeHiddenClientIds
      : []
  );
  const sortedClients = getAlphabeticalClients(appState.clients);
  const targetClients = includeHidden
    ? sortedClients
    : sortedClients.filter((client) => !hiddenSet.has(client.id));

  return targetClients.map((client) => {
    const rawShops = Array.isArray(client.shops) ? client.shops : [];
    const list = Array.isArray(appState.shoppingLists?.[client.id])
      ? appState.shoppingLists[client.id]
      : [];

    const openByShop = {};
    for (const item of list) {
      if (item && item.status === 'open') {
        const sid = item.shopId || DEFAULT_SHOP_ID;
        openByShop[sid] = (openByShop[sid] || 0) + 1;
      }
    }

    const badgeCountByShopId = {};
    const photoByShop = {};
    for (const shop of rawShops) {
      const openCount = openByShop[shop.id] || 0;
      const photoCount = getPhotoCountFromMap(photoCountsByKey, client.id, shop.id);
      photoByShop[shop.id] = photoCount;
      badgeCountByShopId[shop.id] = openCount + photoCount;
    }

    const orderedShops = getOrderedShopsForBar(rawShops, badgeCountByShopId, 'list');
    const activeShopId = client.activeShopId || rawShops[0]?.id || DEFAULT_SHOP_ID;

    return {
      client,
      isHidden: hiddenSet.has(client.id),
      totalOpenCount: computeClientBadgeCount(appState, client.id, photoCountsByKey),
      shops: orderedShops.map((shop) => {
        const openCount = openByShop[shop.id] || 0;
        const photoCount = photoByShop[shop.id] || 0;
        const badgeCount = openCount + photoCount;
        return {
          shop,
          openCount,
          photoCount,
          badgeCount,
          hasOpen: badgeCount > 0,
          isActive:
            client.id === appState.activeClientId && shop.id === activeShopId,
        };
      }),
    };
  });
}

export function applySetHomeHiddenClientIds(appState, hiddenIds) {
  if (!appState || !Array.isArray(appState.clients)) return [];
  const validIds = new Set(appState.clients.map((c) => c.id));
  const seen = new Set();
  const clean = [];
  for (const rawId of Array.isArray(hiddenIds) ? hiddenIds : []) {
    if (typeof rawId === 'string' && validIds.has(rawId) && !seen.has(rawId)) {
      seen.add(rawId);
      clean.push(rawId);
    }
  }
  if (!appState.settings || typeof appState.settings !== 'object') {
    appState.settings = {};
  }
  appState.settings.homeHiddenClientIds = clean;
  return clean;
}

export function applyToggleHomeClientVisibility(appState, clientId) {
  if (!appState || !clientId) return [];
  const current = Array.isArray(appState.settings?.homeHiddenClientIds)
    ? appState.settings.homeHiddenClientIds
    : [];
  const next = current.includes(clientId)
    ? current.filter((id) => id !== clientId)
    : [...current, clientId];
  return applySetHomeHiddenClientIds(appState, next);
}

export function applyHomeFilterPreset(appState, preset, photoCountsByKey) {
  if (!appState || !Array.isArray(appState.clients)) return [];
  if (preset === 'all') {
    return applySetHomeHiddenClientIds(appState, []);
  }
  if (preset === 'open_only') {
    const hidden = appState.clients
      .filter((c) => computeClientBadgeCount(appState, c.id, photoCountsByKey) === 0)
      .map((c) => c.id);
    return applySetHomeHiddenClientIds(appState, hidden);
  }
  return Array.isArray(appState.settings?.homeHiddenClientIds)
    ? [...appState.settings.homeHiddenClientIds]
    : [];
}

export function setHomeHiddenClientIds(hiddenIds) {
  if (!state) return [];
  const next = applySetHomeHiddenClientIds(state, hiddenIds);
  commit();
  return next;
}

export function toggleHomeClientVisibility(clientId) {
  if (!state) return [];
  const next = applyToggleHomeClientVisibility(state, clientId);
  commit();
  return next;
}

export function applyHomeClientFilterPreset(preset, photoCountsByKey) {
  if (!state) return [];
  const next = applyHomeFilterPreset(state, preset, photoCountsByKey);
  commit();
  return next;
}

/**
 * Pure Badge-Berechnung für einen Klienten: offene Artikel + gespeicherte Foto-Zettel über alle Geschäfte.
 */
export function computeClientBadgeCount(appState, clientId, photoCountsByKey) {
  if (!appState || !clientId) return 0;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  const shops =
    client && Array.isArray(client.shops) && client.shops.length > 0
      ? client.shops
      : [{ id: DEFAULT_SHOP_ID }];
  let total = 0;
  for (const shop of shops) {
    total += computeShopBadgeCount(appState, clientId, shop.id, photoCountsByKey);
  }
  return total;
}

export function getPhotoCountForShop(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  if (!clientId) return 0;
  return photoCountMap.get(photoCountKey(clientId, shopId)) || 0;
}

export function saveScanPhoto({
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id,
  blob,
  width,
  height,
  markers = [],
}) {
  if (!db || !clientId || !blob) {
    return Promise.reject(new Error('Ungültige Foto-Daten.'));
  }
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const record = {
    id: createId('photo'),
    clientId,
    shopId: targetShop,
    blob,
    width: Math.max(1, Math.round(Number(width) || 1)),
    height: Math.max(1, Math.round(Number(height) || 1)),
    markers: normalizePhotoMarkers(markers),
    createdAt: Date.now(),
  };

  const op = photoWriteQueue.then(async () => {
    await idbPut(STORE_SCAN_PHOTOS, undefined, record);
    const key = photoCountKey(clientId, targetShop);
    photoCountMap.set(key, (photoCountMap.get(key) || 0) + 1);
    notify();
    return record;
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim Speichern des Zettel-Fotos:', err);
    notifyPersistError(err);
  });
  return op;
}

export async function getScanPhotosForShop(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  await photoWriteQueue;
  if (!db || !clientId) return [];
  const allClientPhotos = await idbGetAllPhotosByClient(clientId);
  return filterPhotosForShop(allClientPhotos, clientId, shopId || DEFAULT_SHOP_ID);
}

export function updateScanPhotoMarkers(photoId, markers) {
  if (!db || !photoId) return Promise.resolve(null);
  const cleanMarkers = normalizePhotoMarkers(markers);
  const op = photoWriteQueue.then(async () => {
    const existing = await idbGet(STORE_SCAN_PHOTOS, photoId);
    if (!existing) return null;
    existing.markers = cleanMarkers;
    if ('strokes' in existing) {
      delete existing.strokes;
    }
    await idbPut(STORE_SCAN_PHOTOS, undefined, existing);
    return normalizePhotoRecord(existing);
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim Speichern der Durchstreich-Linien:', err);
    notifyPersistError(err);
  });
  return op;
}

export function deleteScanPhoto(photoId) {
  if (!db || !photoId) return Promise.resolve(false);
  const op = photoWriteQueue.then(async () => {
    await idbDelete(STORE_SCAN_PHOTOS, photoId);
    await refreshPhotoCounts();
    notify();
    return true;
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim Löschen des Zettel-Fotos:', err);
  });
  return op;
}

export function deleteScanPhotosForShop(clientId, shopId) {
  if (!db || !clientId) return Promise.resolve();
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const op = photoWriteQueue.then(
    () =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
        const store = tx.objectStore(STORE_SCAN_PHOTOS);
        const index = store.index('by_clientId');
        const req = index.openCursor(IDBKeyRange.only(clientId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            const val = cursor.value;
            if ((val?.shopId || DEFAULT_SHOP_ID) === targetShop) {
              cursor.delete();
            }
            cursor.continue();
          }
        };
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  ).then(async () => {
    await refreshPhotoCounts();
    notify();
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim Bereinigen der Geschäfts-Fotos:', err);
  });
  return op;
}

/**
 * Atomare Operation auf photoWriteQueue: Liest alle Fotos eines Geschäfts,
 * löscht sie in derselben readwrite-Transaktion und gibt die gelöschten Records
 * (sortiert nach createdAt) für ein sicheres Undo zurück.
 */
export function takeAndDeleteScanPhotosForShop(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  if (!db || !clientId) return Promise.resolve([]);
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const op = photoWriteQueue
    .then(
      () =>
        new Promise((resolve, reject) => {
          const removed = [];
          const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
          const store = tx.objectStore(STORE_SCAN_PHOTOS);
          const index = store.index('by_clientId');
          const req = index.openCursor(IDBKeyRange.only(clientId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const val = cursor.value;
              if ((val?.shopId || DEFAULT_SHOP_ID) === targetShop) {
                removed.push(normalizePhotoRecord(val));
                cursor.delete();
              }
              cursor.continue();
            }
          };
          req.onerror = () => reject(req.error);
          tx.oncomplete = () => {
            removed.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
            resolve(removed);
          };
          tx.onerror = () => reject(tx.error);
        })
    )
    .then(async (removed) => {
      if (removed.length > 0) {
        await refreshPhotoCounts();
        notify();
      }
      return removed;
    });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim atomaren Entfernen der Geschäfts-Fotos:', err);
  });
  return op;
}

export function takeAndDeleteScanPhotosForClient(clientId) {
  if (!db || !clientId) return Promise.resolve([]);
  const op = photoWriteQueue
    .then(
      () =>
        new Promise((resolve, reject) => {
          const removed = [];
          const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
          const store = tx.objectStore(STORE_SCAN_PHOTOS);
          const index = store.index('by_clientId');
          const req = index.openCursor(IDBKeyRange.only(clientId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              if (cursor.value) {
                removed.push(normalizePhotoRecord(cursor.value));
              }
              cursor.delete();
              cursor.continue();
            }
          };
          req.onerror = () => reject(req.error);
          tx.oncomplete = () =>
            resolve(removed.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
          tx.onerror = () => reject(tx.error);
        })
    )
    .then(async (removed) => {
      if (removed.length > 0) {
        await refreshPhotoCounts();
        notify();
      }
      return removed;
    });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim atomaren Entfernen der Personen-Fotos:', err);
  });
  return op;
}

export function deleteScanPhotosForClient(clientId) {
  if (!db || !clientId) return Promise.resolve();
  const op = photoWriteQueue.then(
    () =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
        const store = tx.objectStore(STORE_SCAN_PHOTOS);
        const index = store.index('by_clientId');
        const req = index.openKeyCursor(IDBKeyRange.only(clientId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  ).then(async () => {
    await refreshPhotoCounts();
    notify();
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim Bereinigen der Klienten-Fotos:', err);
  });
  return op;
}

export function clearAllScanPhotos() {
  if (!db) {
    photoCountMap.clear();
    return Promise.resolve();
  }
  const op = photoWriteQueue.then(
    () =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
        const store = tx.objectStore(STORE_SCAN_PHOTOS);
        const req = store.clear();
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  ).then(() => {
    photoCountMap.clear();
    notify();
  });
  photoWriteQueue = op.catch((err) => {
    console.error('Fehler beim vollständigen Löschen aller Foto-Zettel:', err);
  });
  return op;
}

function persistRoot() {
  if (!db || !state) return Promise.resolve();
  const snapshot = cloneDeep(state);
  const op = writeQueue.then(() => idbPut(STORE_APP_STATE, KEY_ROOT, snapshot));
  writeQueue = op.catch((err) => {
    console.error('Fehler beim Speichern in IndexedDB:', err);
    notifyPersistError(err);
  });
  return op;
}

function notify(meta = {}) {
  for (const fn of listeners) {
    try {
      fn(state, meta);
    } catch (err) {
      console.error('Fehler im Store-Subscriber:', err);
    }
  }
}

function commit(meta = {}) {
  persistRoot().catch(() => {
    // Fehler wird bereits über writeQueue -> console.error & notifyPersistError gemeldet
  });
  notify(meta);
}

export function flush() {
  return writeQueue;
}

export async function refreshStorageInfo() {
  const supported = typeof navigator !== 'undefined' && Boolean(navigator.storage);
  let persisted = false;
  let usage = null;
  let quota = null;

  if (supported) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usage = typeof est.usage === 'number' ? est.usage : null;
        quota = typeof est.quota === 'number' ? est.quota : null;
      }
    } catch (err) {
      console.warn('Storage-Status konnte nicht ermittelt werden:', err);
    }
  }

  storageInfo = { supported, persisted, usage, quota };
  return storageInfo;
}

export function getStorageInfo() {
  return { ...storageInfo };
}

export function getAiSecrets() {
  return { ...aiSecrets };
}

export function hasGeminiApiKey() {
  return Boolean(aiSecrets.geminiApiKey && aiSecrets.geminiApiKey.trim().length > 0);
}

export async function saveAiSecrets(partial) {
  const next = normalizeAiSecrets({ ...aiSecrets, ...(partial || {}) });
  aiSecrets = next;
  if (db) {
    const snapshot = { ...next };
    const op = writeQueue.then(() => idbPut(STORE_APP_STATE, KEY_SECRETS, snapshot));
    writeQueue = op.catch((err) => {
      console.error('Fehler beim Speichern der KI-Zugangsdaten in IndexedDB:', err);
      notifyPersistError(err);
    });
    await op;
  }
  notify({ preserveUndo: true });
  return { ...aiSecrets };
}

export async function init() {
  db = await openDatabase();
  const saved = await idbGet(STORE_APP_STATE, KEY_ROOT);
  if (saved) {
    const result = migrateState(saved);
    state = result.state;
    if (result.migrated) {
      await idbPut(STORE_APP_STATE, KEY_ROOT, cloneDeep(state));
    }
  } else {
    state = createDefaultState({ seedBaseCatalog: true });
    await idbPut(STORE_APP_STATE, KEY_ROOT, cloneDeep(state));
  }

  try {
    const savedSecrets = await idbGet(STORE_APP_STATE, KEY_SECRETS);
    aiSecrets = normalizeAiSecrets(savedSecrets);
  } catch (err) {
    console.warn('Lokale KI-Zugangsdaten konnten nicht geladen werden:', err);
    aiSecrets = { ...DEFAULT_AI_SECRETS };
  }

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      let isPersisted = false;
      if (typeof navigator.storage.persisted === 'function') {
        isPersisted = await navigator.storage.persisted();
      }
      if (!isPersisted && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist();
      }
    } catch (err) {
      console.warn('navigator.storage.persist() fehlgeschlagen:', err);
    }
  }
  await refreshPhotoCounts();
  await refreshStorageInfo();
  notify();
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return state;
}

export function getActiveClient() {
  if (!state) return null;
  return state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
}

export function getClientById(clientId = state?.activeClientId) {
  if (!state || !clientId) return null;
  return state.clients.find((c) => c.id === clientId) || null;
}

export function getActiveShop(clientId = state?.activeClientId) {
  const client = getClientById(clientId);
  if (!client || !Array.isArray(client.shops) || client.shops.length === 0) {
    return { id: DEFAULT_SHOP_ID, name: DEFAULT_SHOP_NAME };
  }
  return client.shops.find((s) => s.id === client.activeShopId) || client.shops[0];
}

export function getListForClient(clientId = state?.activeClientId) {
  if (!state || !clientId) return [];
  if (!Array.isArray(state.shoppingLists[clientId])) {
    state.shoppingLists[clientId] = [];
  }
  return state.shoppingLists[clientId];
}

export function getListForShop(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const list = getListForClient(clientId);
  const targetShop = shopId || DEFAULT_SHOP_ID;
  return list.filter((item) => (item.shopId || DEFAULT_SHOP_ID) === targetShop);
}

export function getOpenCountForShop(clientId, shopId) {
  return getListForShop(clientId, shopId).filter((i) => i.status === 'open').length;
}

export function getActiveList() {
  return getListForShop(state?.activeClientId, getActiveShop(state?.activeClientId)?.id);
}

// --- Mandanten ---

export function setActiveClient(clientId) {
  if (!state || state.activeClientId === clientId) return;
  if (!state.clients.some((c) => c.id === clientId)) return;
  state.activeClientId = clientId;
  commit({ preserveUndo: true });
}

export function addClient({ name, color, switchTo = true }) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;
  const chosenColor = color || CLIENT_COLORS[state.clients.length % CLIENT_COLORS.length];
  const client = {
    id: createId('client'),
    name: cleanName,
    color: chosenColor,
    shops: createDefaultShops(),
    activeShopId: DEFAULT_SHOP_ID,
    selectionIds: [],
    createdAt: Date.now(),
  };
  state.clients.push(client);
  state.shoppingLists[client.id] = [];
  if (switchTo) {
    state.activeClientId = client.id;
  }
  commit();
  return client;
}

export function updateClient(clientId, { name, color }) {
  const client = state.clients.find((c) => c.id === clientId);
  if (!client) return null;
  const cleanName = String(name ?? '').trim();
  if (cleanName) client.name = cleanName;
  if (color) client.color = color;
  commit();
  return client;
}

export function applyDeleteClientWithSnapshot(appState, clientId) {
  if (!appState || !Array.isArray(appState.clients) || appState.clients.length <= 1) {
    return null;
  }
  const index = appState.clients.findIndex((c) => c.id === clientId);
  if (index === -1) return null;

  const snapshot = {
    activeClientId: appState.activeClientId,
    clients: cloneDeep(appState.clients || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    homeHiddenClientIds: cloneDeep(appState.settings?.homeHiddenClientIds || []),
  };

  const [deletedClient] = appState.clients.splice(index, 1);
  if (appState.shoppingLists) {
    delete appState.shoppingLists[clientId];
  }
  appState.clientCatalog = (appState.clientCatalog || []).filter(
    (entry) => entry.clientId !== clientId
  );
  if (Array.isArray(appState.settings?.homeHiddenClientIds)) {
    appState.settings.homeHiddenClientIds = appState.settings.homeHiddenClientIds.filter(
      (id) => id !== clientId
    );
  }
  if (appState.activeClientId === clientId) {
    appState.activeClientId = appState.clients[0].id;
  }

  return { deletedClient, snapshot };
}

export function deleteClientWithUndo(clientId) {
  const res = applyDeleteClientWithSnapshot(state, clientId);
  if (!res) return null;
  const previousPhotosPromise = takeAndDeleteScanPhotosForClient(clientId);
  commit();
  return { ...res, previousPhotosPromise };
}

export function deleteClient(clientId) {
  if (!state || state.clients.length <= 1) return false;
  const index = state.clients.findIndex((c) => c.id === clientId);
  if (index === -1) return false;

  state.clients.splice(index, 1);
  delete state.shoppingLists[clientId];
  state.clientCatalog = state.clientCatalog.filter((entry) => entry.clientId !== clientId);
  if (Array.isArray(state.settings?.homeHiddenClientIds)) {
    state.settings.homeHiddenClientIds = state.settings.homeHiddenClientIds.filter(
      (id) => id !== clientId
    );
  }
  if (state.activeClientId === clientId) {
    state.activeClientId = state.clients[0].id;
  }
  deleteScanPhotosForClient(clientId).catch((err) => {
    console.warn('Scan-Fotos konnten beim Klienten-Löschen nicht entfernt werden:', err);
  });
  commit();
  return true;
}

// --- Geschäfts-Listen pro Klient ---

export function setActiveShop(shopId, clientId = state?.activeClientId) {
  const client = getClientById(clientId);
  if (!client || client.activeShopId === shopId) return;
  if (!client.shops.some((s) => s.id === shopId)) return;
  client.activeShopId = shopId;
  commit({ preserveUndo: true });
}

export function addShop({ name, switchTo = true }, clientId = state?.activeClientId) {
  const client = getClientById(clientId);
  const cleanName = String(name ?? '').trim();
  if (!client || !cleanName) return null;

  const norm = normalizeItemName(cleanName);
  const existing = client.shops.find((s) => normalizeItemName(s.name) === norm);
  if (existing) {
    if (switchTo && client.activeShopId !== existing.id) {
      client.activeShopId = existing.id;
      commit();
    }
    return { shop: existing, created: false };
  }

  const shop = {
    id: createId('shop'),
    name: cleanName,
    selectionIds: [],
  };
  client.shops.push(shop);
  if (switchTo) {
    client.activeShopId = shop.id;
  }
  commit();
  return { shop, created: true };
}

export function renameShop(shopId, newName, clientId = state?.activeClientId) {
  const client = getClientById(clientId);
  const cleanName = String(newName ?? '').trim();
  if (!client || !cleanName) return null;
  const shop = client.shops.find((s) => s.id === shopId);
  if (!shop) return null;
  shop.name = cleanName;
  commit();
  return shop;
}

export function applyDeleteShopWithSnapshot(appState, shopId, clientId) {
  if (!appState || !shopId || shopId === DEFAULT_SHOP_ID) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client || !Array.isArray(client.shops) || client.shops.length <= 1) return null;
  const idx = client.shops.findIndex((s) => s.id === shopId);
  if (idx === -1) return null;

  const snapshot = {
    activeClientId: appState.activeClientId,
    clients: cloneDeep(appState.clients || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    homeHiddenClientIds: cloneDeep(appState.settings?.homeHiddenClientIds || []),
  };

  const [deletedShop] = client.shops.splice(idx, 1);
  const list = Array.isArray(appState.shoppingLists?.[client.id])
    ? appState.shoppingLists[client.id]
    : [];
  appState.shoppingLists[client.id] = list.filter(
    (item) => (item.shopId || DEFAULT_SHOP_ID) !== shopId
  );
  if (client.activeShopId === shopId) {
    const defaultShop = client.shops.find((s) => s.id === DEFAULT_SHOP_ID);
    client.activeShopId = defaultShop ? defaultShop.id : client.shops[0].id;
  }

  return { deletedShop, clientId: client.id, snapshot };
}

export function deleteShopWithUndo(shopId, clientId = state?.activeClientId) {
  const res = applyDeleteShopWithSnapshot(state, shopId, clientId);
  if (!res) return null;
  const previousPhotosPromise = takeAndDeleteScanPhotosForShop(res.clientId, shopId);
  commit();
  return { ...res, previousPhotosPromise };
}

export function applyRestoreManagementSnapshot(appState, snapshot) {
  if (!appState || !snapshot || !Array.isArray(snapshot.clients) || snapshot.clients.length === 0) {
    return false;
  }
  appState.clients = cloneDeep(snapshot.clients);
  appState.activeClientId = snapshot.activeClientId || appState.clients[0].id;
  if (Array.isArray(snapshot.clientCatalog)) {
    appState.clientCatalog = cloneDeep(snapshot.clientCatalog);
  }
  if (snapshot.shoppingLists && typeof snapshot.shoppingLists === 'object') {
    appState.shoppingLists = cloneDeep(snapshot.shoppingLists);
  }
  if (appState.settings && Array.isArray(snapshot.homeHiddenClientIds)) {
    appState.settings.homeHiddenClientIds = cloneDeep(snapshot.homeHiddenClientIds);
  }
  return true;
}

export function restoreManagementSnapshot(snapshot) {
  if (!applyRestoreManagementSnapshot(state, snapshot)) return false;
  commit();
  return true;
}

export function deleteShop(shopId, clientId = state?.activeClientId) {
  const client = getClientById(clientId);
  if (!client || !shopId || shopId === DEFAULT_SHOP_ID || client.shops.length <= 1) return false;
  const idx = client.shops.findIndex((s) => s.id === shopId);
  if (idx === -1) return false;

  client.shops.splice(idx, 1);
  const list = getListForClient(client.id);
  state.shoppingLists[client.id] = list.filter(
    (item) => (item.shopId || DEFAULT_SHOP_ID) !== shopId
  );
  if (client.activeShopId === shopId) {
    const defaultShop = client.shops.find((s) => s.id === DEFAULT_SHOP_ID);
    client.activeShopId = defaultShop ? defaultShop.id : client.shops[0].id;
  }
  deleteScanPhotosForShop(client.id, shopId).catch((err) => {
    console.warn('Scan-Fotos konnten beim Geschäfts-Löschen nicht entfernt werden:', err);
  });
  commit();
  return true;
}

/**
 * Pure Funktion: Sortiert die Geschäfte eines Klienten (inkl. "Allgemein")
 * nach orderedShopIds. Nicht gelistete bestehende Geschäfte bleiben dahinter erhalten;
 * unbekannte oder doppelte IDs werden ignoriert.
 */
export function applyReorderShops(appState, clientId, orderedShopIds) {
  if (!appState || !Array.isArray(appState.clients) || !Array.isArray(orderedShopIds)) {
    return false;
  }
  const client = appState.clients.find((c) => c.id === clientId);
  if (!client || !Array.isArray(client.shops) || client.shops.length <= 1) {
    return false;
  }
  const shopMap = new Map(client.shops.map((s) => [s.id, s]));
  const seen = new Set();
  const nextShops = [];

  for (const id of orderedShopIds) {
    if (typeof id === 'string' && shopMap.has(id) && !seen.has(id)) {
      seen.add(id);
      nextShops.push(shopMap.get(id));
    }
  }
  for (const shop of client.shops) {
    if (!seen.has(shop.id)) {
      seen.add(shop.id);
      nextShops.push(shop);
    }
  }

  const changed = nextShops.some((shop, idx) => shop.id !== client.shops[idx]?.id);
  if (!changed) return false;

  client.shops = nextShops;
  return true;
}

export function reorderShops(clientId, orderedShopIds) {
  const targetClientId = clientId || state?.activeClientId;
  const changed = applyReorderShops(state, targetClientId, orderedShopIds);
  if (changed) commit();
  return changed;
}

/**
 * Pure Funktion: Sortiert die Klienten-Liste nach orderedClientIds.
 * Nicht gelistete bestehende Klienten bleiben dahinter erhalten; unbekannte/doppelte IDs werden ignoriert.
 */
export function applyReorderClients(appState, orderedClientIds) {
  if (!appState || !Array.isArray(appState.clients) || !Array.isArray(orderedClientIds)) {
    return false;
  }
  if (appState.clients.length <= 1) return false;
  const clientMap = new Map(appState.clients.map((c) => [c.id, c]));
  const seen = new Set();
  const nextClients = [];

  for (const id of orderedClientIds) {
    if (typeof id === 'string' && clientMap.has(id) && !seen.has(id)) {
      seen.add(id);
      nextClients.push(clientMap.get(id));
    }
  }
  for (const client of appState.clients) {
    if (!seen.has(client.id)) {
      seen.add(client.id);
      nextClients.push(client);
    }
  }

  const changed = nextClients.some((c, idx) => c.id !== appState.clients[idx]?.id);
  if (!changed) return false;

  appState.clients = nextClients;
  return true;
}

export function reorderClients(orderedClientIds) {
  const changed = applyReorderClients(state, orderedClientIds);
  if (changed) commit();
  return changed;
}

// --- Individuelle Kategorie-Reihenfolge pro Klient & Geschäft (shop.categoryOrder -> settings.categoryOrder -> DEFAULT) ---

function resolveClientAndShop(appState, clientId, shopId) {
  if (!appState || !Array.isArray(appState.clients) || appState.clients.length === 0) {
    return { client: null, shop: null };
  }
  const targetClientId = clientId || appState.activeClientId;
  const client =
    appState.clients.find((c) => c.id === targetClientId) || appState.clients[0];
  const shops = Array.isArray(client?.shops) ? client.shops : [];
  const targetShopId = shopId ?? client?.activeShopId ?? shops[0]?.id;
  const shop = shops.find((s) => s.id === targetShopId) || shops[0] || null;
  return { client, shop };
}

export function hasCustomShopCategoryOrder(
  appState = state,
  clientId = appState?.activeClientId,
  shopId
) {
  const { shop } = resolveClientAndShop(appState, clientId, shopId);
  return Boolean(Array.isArray(shop?.categoryOrder) && shop.categoryOrder.length > 0);
}

/**
 * Liefert alle 10 Kategorie-Objekte kaskadierend für (clientId, shopId):
 * 1. shop.categoryOrder (falls individuell gesetzt)
 * 2. appState.settings.categoryOrder (globaler Standard)
 * 3. DEFAULT_CATEGORY_ORDER
 */
export function getOrderedCategories(
  appState = state,
  clientId = appState?.activeClientId,
  shopId
) {
  const { shop } = resolveClientAndShop(appState, clientId, shopId);
  let rawOrder = null;
  if (Array.isArray(shop?.categoryOrder) && shop.categoryOrder.length > 0) {
    rawOrder = shop.categoryOrder;
  } else if (
    Array.isArray(appState?.settings?.categoryOrder) &&
    appState.settings.categoryOrder.length > 0
  ) {
    rawOrder = appState.settings.categoryOrder;
  }
  const order = normalizeCategoryOrder(rawOrder);
  return order.map((id) => CATEGORY_MAP[id]).filter(Boolean);
}

/**
 * Pure Funktion: Übernimmt eine vollständige oder partielle (sichtbare)
 * Kategorie-Reihenfolge gezielt in activeShop.categoryOrder (Fallback: settings.categoryOrder).
 */
export function applyReorderCategories(
  appState,
  orderedCategoryIds,
  clientId = appState?.activeClientId,
  shopId
) {
  if (!appState || !Array.isArray(orderedCategoryIds) || orderedCategoryIds.length === 0) {
    return false;
  }
  const { client, shop } = resolveClientAndShop(appState, clientId, shopId);
  const current = getOrderedCategories(appState, client?.id, shop?.id).map((c) => c.id);
  const next = mergeVisibleCategoryOrder(current, orderedCategoryIds);
  const changed = next.some((id, idx) => id !== current[idx]);
  if (!changed) return false;

  if (shop) {
    shop.categoryOrder = next;
  } else {
    if (!appState.settings || typeof appState.settings !== 'object') {
      appState.settings = {
        wakeLockEnabled: true,
        doneSectionOpen: true,
        categoryOrder: [...DEFAULT_CATEGORY_ORDER],
        selectionBackfillV10Done: true,
      };
    }
    appState.settings.categoryOrder = next;
  }
  return true;
}

export function reorderCategories(
  orderedCategoryIds,
  clientId = state?.activeClientId,
  shopId
) {
  const changed = applyReorderCategories(state, orderedCategoryIds, clientId, shopId);
  if (changed) commit();
  return changed;
}

/**
 * Pure Funktion: Löscht shop.categoryOrder des aktiven Geschäfts,
 * sodass es wieder auf den globalen Standard (settings.categoryOrder) zurückfällt.
 */
export function applyResetCategoryOrder(
  appState,
  clientId = appState?.activeClientId,
  shopId
) {
  if (!appState) return false;
  const { shop } = resolveClientAndShop(appState, clientId, shopId);
  if (!shop || !Array.isArray(shop.categoryOrder)) return false;
  delete shop.categoryOrder;
  return true;
}

export function resetCategoryOrder(clientId = state?.activeClientId, shopId) {
  const changed = applyResetCategoryOrder(state, clientId, shopId);
  if (changed) commit();
  return changed;
}

/**
 * Pure Funktion: Übernimmt die angegebene (oder aktuell effektive Shop-)Reihenfolge
 * als neuen globalen Standard in appState.settings.categoryOrder.
 */
export function applySetGlobalCategoryOrder(
  appState,
  orderedCategoryIds,
  clientId = appState?.activeClientId,
  shopId
) {
  if (!appState) return false;
  if (!appState.settings || typeof appState.settings !== 'object') {
    appState.settings = {
      wakeLockEnabled: true,
      doneSectionOpen: true,
      categoryOrder: [...DEFAULT_CATEGORY_ORDER],
      selectionBackfillV10Done: true,
    };
  }
  const sourceOrder =
    Array.isArray(orderedCategoryIds) && orderedCategoryIds.length > 0
      ? normalizeCategoryOrder(orderedCategoryIds)
      : getOrderedCategories(appState, clientId, shopId).map((c) => c.id);
  const currentGlobal = normalizeCategoryOrder(appState.settings.categoryOrder);
  const changed = sourceOrder.some((id, idx) => id !== currentGlobal[idx]);
  if (!changed) return false;
  appState.settings.categoryOrder = [...sourceOrder];
  return true;
}

export function setGlobalCategoryOrder(
  orderedCategoryIds,
  clientId = state?.activeClientId,
  shopId
) {
  const changed = applySetGlobalCategoryOrder(state, orderedCategoryIds, clientId, shopId);
  if (changed) commit();
  return changed;
}

// --- Katalog & Klienten-Overrides ---

export function getMergedCatalog(clientId = state?.activeClientId) {
  return mergeCatalogForClient(state, clientId);
}

export function searchCatalog(query, clientId = state?.activeClientId) {
  return searchMergedCatalog(mergeCatalogForClient(state, clientId), query);
}

export function learnCategory(name, categoryId) {
  if (!state || !isValidCategory(categoryId)) return;
  const key = normalizeItemName(name);
  if (!key) return;
  state.learnedCategories[key] = categoryId;
}

export function addBaseItem({
  name,
  category,
  defaultQty = 1,
  unit = '',
  note = '',
  learn = false,
}) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;

  const norm = normalizeItemName(cleanName);
  const existing = state.baseCatalog.find((b) => normalizeItemName(b.name) === norm);
  const resolvedCat = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories);
  const cleanUnit = normalizeUnit(unit);
  const cleanNote = String(note ?? '').trim();
  const cleanQty = sanitizeQty(defaultQty, cleanUnit);
  const now = Date.now();

  if (existing) {
    existing.name = cleanName;
    existing.category = resolvedCat;
    existing.defaultQty = cleanQty;
    existing.unit = cleanUnit;
    existing.note = cleanNote;
    existing.updatedAt = now;
    if (learn) learnCategory(cleanName, resolvedCat);
    commit();
    return existing;
  }

  const item = {
    id: createId('base'),
    name: cleanName,
    category: resolvedCat,
    defaultQty: cleanQty,
    unit: cleanUnit,
    note: cleanNote,
    createdAt: now,
    updatedAt: now,
  };
  state.baseCatalog.push(item);
  if (learn) learnCategory(cleanName, resolvedCat);
  commit();
  return item;
}

export function updateBaseItem(
  baseId,
  { name, category, defaultQty, unit, note, learn = false }
) {
  const item = state.baseCatalog.find((b) => b.id === baseId);
  if (!item) return null;

  const cleanName = String(name ?? item.name).trim();
  if (cleanName) item.name = cleanName;
  if (isValidCategory(category)) {
    const changed = category !== item.category;
    item.category = category;
    if (learn || changed) learnCategory(item.name, category);
  }
  if (unit !== undefined) {
    item.unit = normalizeUnit(unit);
  }
  if (defaultQty !== undefined) {
    item.defaultQty = sanitizeQty(defaultQty, item.unit);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  item.updatedAt = Date.now();
  commit();
  return item;
}

function removeIdsFromAllSelections(appState, idSet) {
  if (!appState || !idSet || idSet.size === 0) return;
  for (const client of appState.clients || []) {
    if (Array.isArray(client.selectionIds)) {
      client.selectionIds = client.selectionIds.filter((id) => !idSet.has(id));
    }
    for (const shop of client.shops || []) {
      if (Array.isArray(shop.selectionIds)) {
        shop.selectionIds = shop.selectionIds.filter((id) => !idSet.has(id));
      }
    }
  }
}

export function applyDeleteBaseItem(appState, baseId) {
  if (!appState || !baseId) return null;
  const baseItem = (appState.baseCatalog || []).find((b) => b.id === baseId);
  if (!baseItem) return null;

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  const removedOverrideIds = new Set(
    (appState.clientCatalog || [])
      .filter((entry) => entry.baseRefId === baseId)
      .map((entry) => entry.id)
  );

  appState.baseCatalog = appState.baseCatalog.filter((b) => b.id !== baseId);
  appState.clientCatalog = (appState.clientCatalog || []).filter(
    (entry) => entry.baseRefId !== baseId
  );

  removeIdsFromAllSelections(appState, new Set([baseId, ...removedOverrideIds]));

  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (
        entry.catalogRef &&
        (entry.catalogRef.baseId === baseId ||
          (entry.catalogRef.clientItemId &&
            removedOverrideIds.has(entry.catalogRef.clientItemId)))
      ) {
        entry.catalogRef = null;
      }
    }
  }

  return {
    deletedItem: cloneDeep(baseItem),
    removedOverridesCount: removedOverrideIds.size,
    snapshot,
  };
}

export function applyDeleteClientItem(appState, clientItemId) {
  if (!appState || !clientItemId) return null;
  const clientItem = (appState.clientCatalog || []).find(
    (entry) => entry.id === clientItemId
  );
  if (!clientItem) return null;

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  appState.clientCatalog = appState.clientCatalog.filter(
    (entry) => entry.id !== clientItemId
  );

  removeIdsFromAllSelections(appState, new Set([clientItemId]));

  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (entry.catalogRef?.clientItemId === clientItemId) {
        if (entry.catalogRef.baseId) {
          entry.catalogRef = {
            baseId: entry.catalogRef.baseId,
            clientItemId: null,
          };
        } else {
          entry.catalogRef = null;
        }
      }
    }
  }

  return {
    deletedItem: cloneDeep(clientItem),
    snapshot,
  };
}

export function applyRestoreCatalogSnapshot(appState, snapshot) {
  if (
    !appState ||
    !snapshot ||
    !Array.isArray(snapshot.baseCatalog) ||
    !Array.isArray(snapshot.clientCatalog)
  ) {
    return false;
  }
  appState.baseCatalog = cloneDeep(snapshot.baseCatalog);
  appState.clientCatalog = cloneDeep(snapshot.clientCatalog);
  if (snapshot.shoppingLists && typeof snapshot.shoppingLists === 'object') {
    appState.shoppingLists = cloneDeep(snapshot.shoppingLists);
  }
  if (Array.isArray(snapshot.clients)) {
    appState.clients = cloneDeep(snapshot.clients);
  }
  if (
    snapshot.activeClientId &&
    Array.isArray(appState.clients) &&
    appState.clients.some((c) => c.id === snapshot.activeClientId)
  ) {
    appState.activeClientId = snapshot.activeClientId;
  }
  return true;
}

export function deleteBaseItem(baseId) {
  const result = applyDeleteBaseItem(state, baseId);
  if (!result) return null;
  commit();
  return result;
}

export function deleteCatalogItem(item) {
  if (!item) return null;
  if (item.baseId) return deleteBaseItem(item.baseId);
  if (item.clientItemId) return deleteClientItem(item.clientItemId);
  return null;
}

/**
 * Pure Funktion (v12): Entfernt itemId ausschließlich aus shop.selectionIds dieses einen Geschäfts.
 * baseCatalog, client.selectionIds sowie alle anderen Geschäfte und Klienten bleiben unberührt.
 */
export function applyRemoveItemFromShopSelection(appState, clientId, shopId, itemOrId) {
  const itemId = typeof itemOrId === 'string' ? itemOrId : getCatalogItemId(itemOrId);
  if (!appState || !clientId || !shopId || !itemId) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  const shop = client?.shops?.find((s) => s.id === shopId);
  if (!shop || !Array.isArray(shop.selectionIds) || !shop.selectionIds.includes(itemId)) {
    return null;
  }

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  shop.selectionIds = shop.selectionIds.filter((id) => id !== itemId);

  return {
    itemId,
    clientId,
    shopId: shop.id,
    shopName: shop.name,
    snapshot,
  };
}

export function removeItemFromShopSelection(clientId, shopId, itemOrId) {
  const result = applyRemoveItemFromShopSelection(state, clientId, shopId, itemOrId);
  if (!result) return null;
  commit();
  return result;
}

/**
 * Pure Funktion (v12): Entfernt itemId aus client.selectionIds sowie aus allen shop.selectionIds
 * dieses Klienten, ohne baseCatalog (Gesamt) oder andere Klienten zu verändern.
 * Sonderfall baseId === null (rein klientenspezifischer Artikel): wird vor dem Entkoppeln
 * duplikatfrei in baseCatalog übernommen, damit er in Gesamt erhalten bleibt.
 */
export function applyRemoveItemFromClientSelection(appState, clientId, itemOrId) {
  const itemId = typeof itemOrId === 'string' ? itemOrId : getCatalogItemId(itemOrId);
  if (!appState || !clientId || !itemId) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return null;

  const clientOnlyEntry = (appState.clientCatalog || []).find(
    (entry) => entry.id === itemId && entry.clientId === clientId && !entry.baseRefId
  );
  const inClientSel = Array.isArray(client.selectionIds) && client.selectionIds.includes(itemId);
  const inAnyShopSel = (client.shops || []).some(
    (shop) => Array.isArray(shop.selectionIds) && shop.selectionIds.includes(itemId)
  );

  if (!clientOnlyEntry && !inClientSel && !inAnyShopSel) {
    return null;
  }

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  if (Array.isArray(client.selectionIds)) {
    client.selectionIds = client.selectionIds.filter((id) => id !== itemId);
  }
  for (const shop of client.shops || []) {
    if (Array.isArray(shop.selectionIds)) {
      shop.selectionIds = shop.selectionIds.filter((id) => id !== itemId);
    }
  }

  let promotedBaseId = null;
  if (clientOnlyEntry) {
    if (!Array.isArray(appState.baseCatalog)) appState.baseCatalog = [];
    const existingBase = appState.baseCatalog.find((b) =>
      sameNameDeAT(b.name, clientOnlyEntry.name)
    );
    if (existingBase) {
      promotedBaseId = existingBase.id;
    } else {
      const now = Date.now();
      const unit = normalizeUnit(clientOnlyEntry.unit);
      const promoted = {
        id: createId('base'),
        name: String(clientOnlyEntry.name || '').trim(),
        category: isValidCategory(clientOnlyEntry.category)
          ? clientOnlyEntry.category
          : detectCategory(clientOnlyEntry.name, appState.learnedCategories || {}),
        defaultQty: sanitizeQty(clientOnlyEntry.defaultQty ?? 1, unit),
        unit,
        note: String(clientOnlyEntry.note ?? '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      appState.baseCatalog.push(promoted);
      promotedBaseId = promoted.id;
    }

    appState.clientCatalog = (appState.clientCatalog || []).filter(
      (entry) => entry.id !== clientOnlyEntry.id
    );

    const clientList = appState.shoppingLists?.[clientId];
    if (Array.isArray(clientList)) {
      for (const entry of clientList) {
        if (entry.catalogRef?.clientItemId === clientOnlyEntry.id) {
          entry.catalogRef = { baseId: promotedBaseId, clientItemId: null };
        }
      }
    }
  }

  return {
    itemId,
    promotedBaseId,
    clientId,
    clientName: client.name,
    snapshot,
  };
}

export function removeItemFromClientSelection(clientId, itemOrId) {
  const result = applyRemoveItemFromClientSelection(state, clientId, itemOrId);
  if (!result) return null;
  commit();
  return result;
}

// --- Daten zurücksetzen (v14: Grundkatalog-Resets & Werkseinstellungen) ---

/**
 * Entfernt verwaiste Overrides, selectionIds und Einkaufslisten-Katalogreferenzen,
 * ohne laufende Einkaufslisten-Einträge oder rein klientenspezifische Artikel zu löschen.
 */
function pruneOrphanedCatalogRefs(appState) {
  let changed = false;
  const validBaseIds = new Set((appState.baseCatalog || []).map((b) => b.id));

  // Verwaiste Overrides entfernen; rein klientenspezifische Artikel (baseRefId === null) erhalten
  const prevClientCatalog = appState.clientCatalog || [];
  const nextClientCatalog = prevClientCatalog.filter(
    (entry) => !entry.baseRefId || validBaseIds.has(entry.baseRefId)
  );
  if (nextClientCatalog.length !== prevClientCatalog.length) {
    changed = true;
  }
  appState.clientCatalog = nextClientCatalog;

  const validClientItemIds = new Set(appState.clientCatalog.map((entry) => entry.id));
  const validCatalogIds = new Set([...validBaseIds, ...validClientItemIds]);

  for (const client of appState.clients || []) {
    if (Array.isArray(client.selectionIds)) {
      const nextSel = client.selectionIds.filter((id) => validCatalogIds.has(id));
      if (nextSel.length !== client.selectionIds.length) {
        client.selectionIds = nextSel;
        changed = true;
      }
    }
    for (const shop of client.shops || []) {
      if (Array.isArray(shop.selectionIds)) {
        const nextShopSel = shop.selectionIds.filter((id) => validCatalogIds.has(id));
        if (nextShopSel.length !== shop.selectionIds.length) {
          shop.selectionIds = nextShopSel;
          changed = true;
        }
      }
    }
  }

  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (entry.catalogRef) {
        const hasValidBase =
          Boolean(entry.catalogRef.baseId) && validBaseIds.has(entry.catalogRef.baseId);
        const hasValidClient =
          Boolean(entry.catalogRef.clientItemId) &&
          validClientItemIds.has(entry.catalogRef.clientItemId);
        if (!hasValidBase && !hasValidClient) {
          entry.catalogRef = null;
          changed = true;
        } else {
          const nextBase = hasValidBase ? entry.catalogRef.baseId : null;
          const nextClient = hasValidClient ? entry.catalogRef.clientItemId : null;
          if (
            nextBase !== entry.catalogRef.baseId ||
            nextClient !== entry.catalogRef.clientItemId
          ) {
            entry.catalogRef = {
              baseId: nextBase,
              clientItemId: nextClient,
            };
            changed = true;
          }
        }
      }
      if ('catalogItemId' in entry && entry.catalogItemId !== null) {
        if (!validCatalogIds.has(entry.catalogItemId)) {
          entry.catalogItemId = null;
          changed = true;
        }
      }
    }
  }
  return changed;
}

export function applyResetBaseCatalogToDefault(appState) {
  if (!appState) return null;
  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    clients: cloneDeep(appState.clients || []),
  };
  appState.baseCatalog = createSeedBaseCatalog();
  pruneOrphanedCatalogRefs(appState);
  return {
    count: appState.baseCatalog.length,
    snapshot,
  };
}

export function resetBaseCatalogToDefault() {
  const result = applyResetBaseCatalogToDefault(state);
  if (!result) return null;
  commit();
  return result;
}

export function applyClearBaseCatalog(appState) {
  if (!appState) return null;
  const previousCount = Array.isArray(appState.baseCatalog) ? appState.baseCatalog.length : 0;
  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    clients: cloneDeep(appState.clients || []),
  };
  appState.baseCatalog = [];
  pruneOrphanedCatalogRefs(appState);
  return {
    previousCount,
    snapshot,
  };
}

export function clearBaseCatalog() {
  const result = applyClearBaseCatalog(state);
  if (!result) return null;
  commit();
  return result;
}

export function applyFactoryReset() {
  return createDefaultState({ seedBaseCatalog: true });
}

/**
 * Pure Hilfsfunktion (v15): Liefert alle Einträge aus baseCatalog, die weder in irgendeiner
 * client.selectionIds / shop.selectionIds aller Klienten vorkommen noch aktiv (open / out_of_stock)
 * auf irgendeiner Einkaufsliste referenziert sind (ID oder normalisierter Name).
 */
export function getUnusedBaseCatalogItems(appState = state) {
  if (!appState || !Array.isArray(appState.baseCatalog) || appState.baseCatalog.length === 0) {
    return [];
  }

  const usedBaseIds = new Set();
  const usedActiveNames = new Set();

  for (const client of appState.clients || []) {
    if (Array.isArray(client.selectionIds)) {
      for (const id of client.selectionIds) usedBaseIds.add(id);
    }
    for (const shop of client.shops || []) {
      if (Array.isArray(shop.selectionIds)) {
        for (const id of shop.selectionIds) usedBaseIds.add(id);
      }
    }
  }

  const overrideBaseByClientItemId = new Map();
  for (const entry of appState.clientCatalog || []) {
    if (entry?.id && entry.baseRefId) {
      overrideBaseByClientItemId.set(entry.id, entry.baseRefId);
    }
  }

  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || (entry.status !== 'open' && entry.status !== 'out_of_stock')) continue;
      if (entry.catalogRef?.baseId) {
        usedBaseIds.add(entry.catalogRef.baseId);
      }
      if (entry.catalogRef?.clientItemId && overrideBaseByClientItemId.has(entry.catalogRef.clientItemId)) {
        usedBaseIds.add(overrideBaseByClientItemId.get(entry.catalogRef.clientItemId));
      }
      if (entry.catalogItemId) {
        usedBaseIds.add(entry.catalogItemId);
      }
      const norm = normalizeItemName(entry.name);
      if (norm) usedActiveNames.add(norm);
    }
  }

  return appState.baseCatalog.filter(
    (b) => !usedBaseIds.has(b.id) && !usedActiveNames.has(normalizeItemName(b.name))
  );
}

/**
 * Prüft, ob mindestens ein Artikel im Datenbestand aktiv in irgendeiner Auswahlliste
 * oder Einkaufsliste verwendet wird (v23: Unterdrückung von „Ungenutzt (40)“ beim Erststart).
 */
export function hasAnyActiveCatalogUsage(appState = state) {
  if (!appState) return false;
  for (const client of appState.clients || []) {
    if (Array.isArray(client?.selectionIds) && client.selectionIds.length > 0) {
      return true;
    }
    for (const shop of client?.shops || []) {
      if (Array.isArray(shop?.selectionIds) && shop.selectionIds.length > 0) {
        return true;
      }
    }
  }
  for (const list of Object.values(appState.shoppingLists || {})) {
    if (Array.isArray(list) && list.length > 0) {
      return true;
    }
  }
  return false;
}

export function shouldShowUnusedCatalogFilter(appState = state) {
  const unused = getUnusedBaseCatalogItems(appState);
  if (unused.length === 0) return false;
  const { hasMultiplePersons } = getUiComplexityState(appState);
  return hasMultiplePersons || hasAnyActiveCatalogUsage(appState);
}

export function applyPurgeUnusedBaseCatalogItems(appState) {
  if (!appState) return { removedCount: 0, snapshot: null };
  const unused = getUnusedBaseCatalogItems(appState);
  if (unused.length === 0) {
    return { removedCount: 0, snapshot: null };
  }

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    clients: cloneDeep(appState.clients || []),
  };

  const unusedIdSet = new Set(unused.map((b) => b.id));
  appState.baseCatalog = appState.baseCatalog.filter((b) => !unusedIdSet.has(b.id));
  pruneOrphanedCatalogRefs(appState);

  return {
    removedCount: unused.length,
    snapshot,
  };
}

export function purgeUnusedBaseCatalogItems() {
  const result = applyPurgeUnusedBaseCatalogItems(state);
  if (result.removedCount > 0) {
    commit();
  }
  return result;
}

export async function factoryResetApp() {
  await clearAllScanPhotos();
  const prevState = state;
  state = applyFactoryReset();
  try {
    await persistRoot();
  } catch (err) {
    state = prevState;
    throw err;
  }
  await refreshStorageInfo();
  notify();
  return state;
}

export function upsertClientOverride(
  clientId,
  baseRefId,
  { name, category, defaultQty, unit, note, hidden = false }
) {
  const base = state.baseCatalog.find((b) => b.id === baseRefId);
  if (!base) return null;

  const baseUnit = normalizeUnit(base.unit);
  const cleanName = name !== undefined && name !== null ? String(name).trim() : base.name;
  const cleanCategory = isValidCategory(category) ? category : base.category;
  const cleanUnit = unit !== undefined && unit !== null ? normalizeUnit(unit) : baseUnit;
  const cleanQty =
    defaultQty !== undefined && defaultQty !== null
      ? sanitizeQty(defaultQty, cleanUnit)
      : sanitizeQty(base.defaultQty, baseUnit);
  const cleanNote = note !== undefined && note !== null ? String(note).trim() : base.note;

  const diffName = cleanName && cleanName !== base.name ? cleanName : null;
  const diffCategory = cleanCategory !== base.category ? cleanCategory : null;
  const diffUnit = cleanUnit !== baseUnit ? cleanUnit : null;
  const diffQty = cleanQty !== sanitizeQty(base.defaultQty, baseUnit) ? cleanQty : null;
  // Wenn Basis-Notiz vorhanden ist und Klient sie leert (""), bleibt "" als expliziter Override!
  const diffNote = cleanNote !== base.note ? cleanNote : null;

  const hasAnyOverride =
    Boolean(hidden) ||
    diffName !== null ||
    diffCategory !== null ||
    diffUnit !== null ||
    diffQty !== null ||
    diffNote !== null;

  const existingIndex = state.clientCatalog.findIndex(
    (entry) => entry.clientId === clientId && entry.baseRefId === baseRefId
  );

  if (!hasAnyOverride) {
    if (existingIndex !== -1) {
      state.clientCatalog.splice(existingIndex, 1);
      commit();
    }
    return null;
  }

  if (diffCategory) {
    learnCategory(diffName || base.name, diffCategory);
  }

  const now = Date.now();
  if (existingIndex !== -1) {
    const existing = state.clientCatalog[existingIndex];
    existing.name = diffName;
    existing.category = diffCategory;
    existing.defaultQty = diffQty;
    existing.unit = diffUnit;
    existing.note = diffNote;
    existing.hidden = Boolean(hidden);
    existing.updatedAt = now;
    commit();
    return existing;
  }

  const created = {
    id: createId('cli'),
    clientId,
    baseRefId,
    name: diffName,
    category: diffCategory,
    defaultQty: diffQty,
    unit: diffUnit,
    note: diffNote,
    hidden: Boolean(hidden),
    updatedAt: now,
  };
  state.clientCatalog.push(created);
  commit();
  return created;
}

export function resetClientOverride(clientId, baseRefId) {
  const before = state.clientCatalog.length;
  state.clientCatalog = state.clientCatalog.filter(
    (entry) => !(entry.clientId === clientId && entry.baseRefId === baseRefId)
  );
  if (state.clientCatalog.length === before) return false;
  commit();
  return true;
}

export function addClientOnlyItem(
  clientId,
  { name, category, defaultQty = 1, unit = '', note = '', learn = false }
) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;

  const resolvedCat = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories);
  const cleanUnit = normalizeUnit(unit);
  const item = {
    id: createId('cli'),
    clientId,
    baseRefId: null,
    name: cleanName,
    category: resolvedCat,
    defaultQty: sanitizeQty(defaultQty, cleanUnit),
    unit: cleanUnit,
    note: String(note ?? '').trim(),
    hidden: false,
    updatedAt: Date.now(),
  };
  state.clientCatalog.push(item);
  if (learn) learnCategory(cleanName, resolvedCat);
  commit();
  return item;
}

export function updateClientOnlyItem(
  clientItemId,
  { name, category, defaultQty, unit, note, learn = false }
) {
  const item = state.clientCatalog.find(
    (entry) => entry.id === clientItemId && entry.baseRefId === null
  );
  if (!item) return null;

  const cleanName = String(name ?? item.name).trim();
  if (cleanName) item.name = cleanName;
  if (isValidCategory(category)) {
    const changed = category !== item.category;
    item.category = category;
    if (learn || changed) learnCategory(item.name, category);
  }
  if (unit !== undefined) {
    item.unit = normalizeUnit(unit);
  }
  if (defaultQty !== undefined) {
    item.defaultQty = sanitizeQty(defaultQty, item.unit);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function deleteClientItem(clientItemId) {
  const result = applyDeleteClientItem(state, clientItemId);
  if (!result) return null;
  commit();
  return result;
}

export function restoreCatalogSnapshot(snapshot) {
  if (!applyRestoreCatalogSnapshot(state, snapshot)) return false;
  commit();
  return true;
}

// --- Dreistufige kuratierte Auswahllisten (Gesamt -> Klient -> Geschäft) ---

export function getCatalogItemId(catalogItem) {
  if (!catalogItem) return null;
  return catalogItem.baseId || catalogItem.clientItemId || catalogItem.id || null;
}

export function getShopSelectionIdSet(client, shopId) {
  if (!client || !shopId) return new Set();
  const shop = (client.shops || []).find((s) => s.id === shopId);
  return new Set(Array.isArray(shop?.selectionIds) ? shop.selectionIds : []);
}

export function getClientSelectionIdSet(client) {
  const union = new Set();
  if (!client) return union;
  for (const id of client.selectionIds || []) {
    if (id) union.add(id);
  }
  for (const shop of client.shops || []) {
    for (const id of shop.selectionIds || []) {
      if (id) union.add(id);
    }
  }
  return union;
}

export function isItemInClientSelection(appState, catalogItem, clientId) {
  const id = getCatalogItemId(catalogItem);
  if (!appState || !id || !clientId) return false;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  return Boolean(client && Array.isArray(client.selectionIds) && client.selectionIds.includes(id));
}

export function isItemInShopSelection(appState, catalogItem, clientId, shopId) {
  const id = getCatalogItemId(catalogItem);
  if (!appState || !id || !clientId || !shopId) return false;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  const shop = client?.shops?.find((s) => s.id === shopId);
  return Boolean(shop && Array.isArray(shop.selectionIds) && shop.selectionIds.includes(id));
}

export function isItemInActiveCuratedSelection(appState, catalogItem, clientId, shopId) {
  const id = getCatalogItemId(catalogItem);
  if (!appState || !id || !clientId) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return null;

  if (shopId && shopId !== DEFAULT_SHOP_ID) {
    if (getShopSelectionIdSet(client, shopId).has(id)) {
      return 'shop';
    }
  }
  if (catalogItem.baseId === null || getClientSelectionIdSet(client).has(id)) {
    return 'client';
  }
  return null;
}

export function filterCatalogByScope(appState, clientId, shopId, scope = 'all') {
  const mergedAll = mergeCatalogForClient(appState, clientId);
  if (scope === 'all') return mergedAll;

  const client = (appState?.clients || []).find((c) => c.id === clientId);
  if (!client) return [];

  if (scope === 'shop') {
    if (!shopId || shopId === DEFAULT_SHOP_ID) return [];
    const shopIds = getShopSelectionIdSet(client, shopId);
    return mergedAll.filter((item) => shopIds.has(getCatalogItemId(item)));
  }

  // 'client': Vereinigungsmenge aus client.selectionIds, allen shop.selectionIds und rein klientenspezifischen Artikeln (baseId === null)
  const clientUnionIds = getClientSelectionIdSet(client);
  return mergedAll.filter(
    (item) => item.baseId === null || clientUnionIds.has(getCatalogItemId(item))
  );
}

export function getCatalogScopeCounts(appState, clientId, shopId) {
  const mergedAll = mergeCatalogForClient(appState, clientId);
  const client = (appState?.clients || []).find((c) => c.id === clientId);
  if (!client) {
    return { shop: 0, client: 0, all: mergedAll.length };
  }

  const hasNamedShop = Boolean(shopId && shopId !== DEFAULT_SHOP_ID);
  const shopIds = hasNamedShop ? getShopSelectionIdSet(client, shopId) : null;
  const clientUnionIds = getClientSelectionIdSet(client);

  let shopCount = 0;
  let clientCount = 0;

  for (const item of mergedAll) {
    const id = getCatalogItemId(item);
    if (hasNamedShop && shopIds.has(id)) {
      shopCount += 1;
    }
    if (item.baseId === null || clientUnionIds.has(id)) {
      clientCount += 1;
    }
  }

  return {
    shop: shopCount,
    client: clientCount,
    all: mergedAll.length,
  };
}

export function resolveDefaultCatalogScope(appState, clientId, shopId) {
  const counts = getCatalogScopeCounts(appState, clientId, shopId);
  if (shopId && shopId !== DEFAULT_SHOP_ID && counts.shop > 0) {
    return 'shop';
  }
  if (counts.client > 0) {
    return 'client';
  }
  return 'all';
}

export function resolveCatalogTargetScopeForShop(shopId) {
  return shopId && shopId !== DEFAULT_SHOP_ID ? 'shop' : 'client';
}

export function searchCatalogWithFallback(
  appState,
  clientId,
  shopId,
  scope,
  query,
  categoryId = 'all'
) {
  const effectiveScope =
    scope === 'shop' && (!shopId || shopId === DEFAULT_SHOP_ID)
      ? 'client'
      : scope || 'all';
  const scopedItems = filterCatalogByScope(appState, clientId, shopId, effectiveScope);
  const searchedPrimary = searchMergedCatalog(scopedItems, query);
  const primary =
    categoryId === 'all'
      ? searchedPrimary
      : searchedPrimary.filter((item) => item.category === categoryId);

  const hasQuery = String(query ?? '').trim().length > 0;
  if (effectiveScope === 'all' || !hasQuery) {
    return { primary, secondary: [] };
  }

  const allItems = mergeCatalogForClient(appState, clientId);
  const searchedAll = searchMergedCatalog(allItems, query);
  const allFiltered =
    categoryId === 'all'
      ? searchedAll
      : searchedAll.filter((item) => item.category === categoryId);

  const primaryKeys = new Set(primary.map((item) => item.key));
  const secondary = allFiltered.filter((item) => !primaryKeys.has(item.key));

  return { primary, secondary };
}

export function applyToggleClientSelection(appState, catalogItem, clientId) {
  const itemId = getCatalogItemId(catalogItem);
  if (!appState || !itemId || !clientId) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return null;

  if (!Array.isArray(client.selectionIds)) {
    client.selectionIds = [];
  }
  const idx = client.selectionIds.indexOf(itemId);
  let selected;
  if (idx !== -1) {
    client.selectionIds.splice(idx, 1);
    selected = false;
  } else {
    client.selectionIds.push(itemId);
    selected = true;
  }
  return { itemId, clientId, target: 'client', selected };
}

export function applyToggleShopSelection(appState, catalogItem, clientId, shopId) {
  const itemId = getCatalogItemId(catalogItem);
  if (!appState || !itemId || !clientId || !shopId) return null;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  const shop = client?.shops?.find((s) => s.id === shopId);
  if (!shop) return null;

  if (!Array.isArray(shop.selectionIds)) {
    shop.selectionIds = [];
  }
  const idx = shop.selectionIds.indexOf(itemId);
  let selected;
  if (idx !== -1) {
    shop.selectionIds.splice(idx, 1);
    selected = false;
  } else {
    shop.selectionIds.push(itemId);
    selected = true;
  }
  return { itemId, clientId, shopId, target: 'shop', selected };
}

export function applyAddToSelection(appState, itemId, clientId, shopId) {
  if (!appState || !itemId || !clientId) return false;
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return false;

  if (shopId && shopId !== DEFAULT_SHOP_ID) {
    const shop = (client.shops || []).find((s) => s.id === shopId);
    if (!shop) return false;
    if (!Array.isArray(shop.selectionIds)) shop.selectionIds = [];
    if (!shop.selectionIds.includes(itemId)) {
      shop.selectionIds.push(itemId);
    }
    return true;
  }

  if (!Array.isArray(client.selectionIds)) client.selectionIds = [];
  if (!client.selectionIds.includes(itemId)) {
    client.selectionIds.push(itemId);
  }
  return true;
}

/**
 * Automatisches Übernehmen eines Einkaufslisten-Artikels in die Auswahlliste (v10):
 * - Prüft case-insensitiv (de-AT, getrimmt), ob der Artikel bereits in baseCatalog oder clientCatalog existiert.
 * - Falls ja: nutzt die bestehende Katalog-ID (keine Duplikate).
 * - Falls nein: legt den Artikel einmalig in baseCatalog an (mit detectCategory inkl. learnedCategories).
 * - Trägt die Katalog-ID in shop.selectionIds (bzw. bei shop_default in client.selectionIds) ein, sofern noch nicht enthalten.
 */
export function ensureItemInSelection(appState, clientId, shopId, itemData) {
  const cleanName = String(itemData?.name ?? '').trim();
  if (!appState || !clientId || !cleanName) return null;

  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return null;

  const targetShopId = shopId || client.activeShopId || DEFAULT_SHOP_ID;
  const baseCatalog = Array.isArray(appState.baseCatalog) ? appState.baseCatalog : [];
  const clientCatalog = Array.isArray(appState.clientCatalog) ? appState.clientCatalog : [];

  let catalogId = null;
  let catalogRef = null;
  let createdCatalogItem = false;

  // 1. Explizite Katalog-Referenz prüfen (falls vorhanden & noch gültig)
  const refBaseId = itemData?.baseId ?? itemData?.catalogRef?.baseId ?? null;
  const refClientItemId =
    itemData?.clientItemId ?? itemData?.catalogRef?.clientItemId ?? null;

  if (refBaseId && baseCatalog.some((b) => b.id === refBaseId)) {
    catalogId = refBaseId;
    const override = clientCatalog.find(
      (entry) => entry.clientId === clientId && entry.baseRefId === refBaseId
    );
    catalogRef = { baseId: refBaseId, clientItemId: override?.id ?? null };
  } else if (
    refClientItemId &&
    clientCatalog.some(
      (entry) =>
        entry.id === refClientItemId &&
        entry.clientId === clientId &&
        !entry.baseRefId &&
        !entry.hidden
    )
  ) {
    catalogId = refClientItemId;
    catalogRef = { baseId: null, clientItemId: refClientItemId };
  }

  // 2. Case-insensitiver de-AT-Abgleich gegen gemergten Katalog & baseCatalog
  if (!catalogId) {
    const merged = mergeCatalogForClient(appState, clientId);
    const mergedMatch = merged.find((m) => sameNameDeAT(m.name, cleanName));
    if (mergedMatch) {
      catalogId = getCatalogItemId(mergedMatch);
      catalogRef = {
        baseId: mergedMatch.baseId ?? null,
        clientItemId: mergedMatch.clientItemId ?? null,
      };
    } else {
      const baseMatch = baseCatalog.find((b) => sameNameDeAT(b.name, cleanName));
      if (baseMatch) {
        catalogId = baseMatch.id;
        catalogRef = { baseId: baseMatch.id, clientItemId: null };
      }
    }
  }

  // 3. Einmalig im baseCatalog anlegen, falls noch nicht vorhanden
  if (!catalogId) {
    const unit = normalizeUnit(itemData?.unit);
    const category = isValidCategory(itemData?.category)
      ? itemData.category
      : detectCategory(cleanName, appState.learnedCategories || {});
    const now = Date.now();
    const created = {
      id: createId('base'),
      name: cleanName,
      category,
      defaultQty: sanitizeQty(itemData?.defaultQty ?? itemData?.qty ?? 1, unit),
      unit,
      note: stripPricesFromNote(itemData?.note),
      createdAt: now,
      updatedAt: now,
    };
    if (!Array.isArray(appState.baseCatalog)) appState.baseCatalog = [];
    appState.baseCatalog.push(created);
    catalogId = created.id;
    catalogRef = { baseId: created.id, clientItemId: null };
    createdCatalogItem = true;
  }

  // 4. In shop.selectionIds bzw. client.selectionIds (bei shop_default) eintragen
  let alreadyInSelection = false;
  if (targetShopId && targetShopId !== DEFAULT_SHOP_ID) {
    const shop = (client.shops || []).find((s) => s.id === targetShopId);
    alreadyInSelection = Boolean(shop?.selectionIds?.includes(catalogId));
  } else {
    alreadyInSelection = Boolean(client.selectionIds?.includes(catalogId));
  }

  const ok = applyAddToSelection(appState, catalogId, clientId, targetShopId);
  return {
    catalogId,
    catalogRef,
    createdCatalogItem,
    addedToSelection: ok && !alreadyInSelection,
  };
}

export function toggleClientSelection(catalogItem, clientId) {
  const result = applyToggleClientSelection(state, catalogItem, clientId);
  if (!result) return null;
  commit();
  return result;
}

export function toggleShopSelection(catalogItem, clientId, shopId) {
  const result = applyToggleShopSelection(state, catalogItem, clientId, shopId);
  if (!result) return null;
  commit();
  return result;
}

export function addToSelection(
  itemId,
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  if (!applyAddToSelection(state, itemId, clientId, shopId)) return false;
  commit();
  return true;
}

export function getIndirectShopNamesForItem(appState, catalogItem, clientId) {
  const id = getCatalogItemId(catalogItem);
  if (!appState || !id || !clientId) return [];
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client) return [];

  const names = [];
  for (const shop of client.shops || []) {
    if (shop.id === DEFAULT_SHOP_ID) continue;
    if (Array.isArray(shop.selectionIds) && shop.selectionIds.includes(id)) {
      names.push(shop.name);
    }
  }
  return names;
}

export function applySelectionPickToggle(appState, catalogItem, target, clientId, shopId) {
  if (!appState || !catalogItem || !clientId) return null;

  if (target === 'shop') {
    if (!shopId || shopId === DEFAULT_SHOP_ID) return null;
    return applyToggleShopSelection(appState, catalogItem, clientId, shopId);
  }

  if (target === 'client') {
    if (catalogItem.baseId === null) {
      return {
        itemId: getCatalogItemId(catalogItem),
        clientId,
        target: 'client',
        selected: true,
        immutableClientOnly: true,
      };
    }
    return applyToggleClientSelection(appState, catalogItem, clientId);
  }

  return null;
}

export function toggleSelectionPickItem(
  catalogItem,
  target,
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const result = applySelectionPickToggle(state, catalogItem, target, clientId, shopId);
  if (!result) return null;
  if (!result.immutableClientOnly) {
    commit();
  }
  return result;
}

export function enterSelectionPickState(viewState, target, activeShopId) {
  if (!viewState) return null;
  const resolvedTarget =
    target === 'shop' && activeShopId && activeShopId !== DEFAULT_SHOP_ID
      ? 'shop'
      : 'client';
  viewState.selectionPickMode = true;
  viewState.selectionPickTarget = resolvedTarget;
  viewState.catalogScope = resolvedTarget;
  return resolvedTarget;
}

export function exitSelectionPickState(
  viewState,
  activeShopId,
  { keepTargetScope = true } = {}
) {
  if (!viewState) return;
  const target = viewState.selectionPickTarget;
  viewState.selectionPickMode = false;
  viewState.selectionPickTarget = null;
  if (keepTargetScope && target) {
    viewState.catalogScope =
      target === 'shop' && activeShopId && activeShopId !== DEFAULT_SHOP_ID
        ? 'shop'
        : 'client';
    viewState.searchQuery = '';
  }
}

// --- Multi-Zuweisung (Klienten & Geschäfte) ---

export function resolveCatalogItemForClient(appState, catalogItem, targetClientId) {
  if (!appState || !catalogItem) return null;

  if (catalogItem.baseId) {
    const mergedForTarget = mergeCatalogForClient(appState, targetClientId);
    const match = mergedForTarget.find((m) => m.baseId === catalogItem.baseId);
    if (match) return match;

    const base = (appState.baseCatalog || []).find((b) => b.id === catalogItem.baseId);
    if (!base) return null;
    const unit = normalizeUnit(base.unit);
    return {
      key: `base:${base.id}`,
      source: 'base',
      baseId: base.id,
      clientItemId: null,
      name: String(base.name ?? ''),
      category: isValidCategory(base.category) ? base.category : 'other',
      defaultQty: sanitizeQty(base.defaultQty, unit),
      unit,
      note: String(base.note ?? ''),
      baseItem: base,
      overrideItem: null,
    };
  }

  const isOwner = Boolean(
    catalogItem.clientItemId &&
      (appState.clientCatalog || []).some(
        (entry) =>
          entry.id === catalogItem.clientItemId && entry.clientId === targetClientId
      )
  );
  const unit = normalizeUnit(catalogItem.unit);
  return {
    key: isOwner ? `client:${catalogItem.clientItemId}` : `detached:${catalogItem.name}`,
    source: isOwner ? 'client' : 'detached',
    baseId: null,
    clientItemId: isOwner ? catalogItem.clientItemId : null,
    name: String(catalogItem.name ?? ''),
    category: isValidCategory(catalogItem.category) ? catalogItem.category : 'other',
    defaultQty: sanitizeQty(catalogItem.defaultQty, unit),
    unit,
    note: String(catalogItem.note ?? ''),
    baseItem: null,
    overrideItem: isOwner ? catalogItem.overrideItem || null : null,
  };
}

export function findListItemForCatalogInShop(appState, catalogItem, clientId, shopId) {
  if (!appState || !catalogItem || !clientId) return null;
  const targetShopId = shopId || DEFAULT_SHOP_ID;
  const list = appState.shoppingLists?.[clientId];
  if (!Array.isArray(list) || list.length === 0) return null;

  const effective = resolveCatalogItemForClient(appState, catalogItem, clientId);
  const normEffective = normalizeItemName(effective?.name ?? catalogItem.name);
  const normSource = normalizeItemName(catalogItem.name);

  return (
    list.find((entry) => {
      if ((entry.shopId || DEFAULT_SHOP_ID) !== targetShopId) return false;
      if (effective?.baseId && entry.catalogRef?.baseId === effective.baseId) return true;
      if (
        effective?.clientItemId &&
        entry.catalogRef?.clientItemId === effective.clientItemId
      ) {
        return true;
      }
      const normEntry = normalizeItemName(entry.name);
      return normEntry === normEffective || (normSource && normEntry === normSource);
    }) || null
  );
}

export function isCatalogItemOpenInShop(appState, catalogItem, clientId, shopId) {
  const found = findListItemForCatalogInShop(appState, catalogItem, clientId, shopId);
  return Boolean(found && found.status === 'open');
}

export function applyToggleCatalogItemForClientShop(appState, catalogItem, clientId, shopId) {
  if (!appState || !catalogItem || !clientId) return null;
  if (!(appState.clients || []).some((c) => c.id === clientId)) return null;

  const targetShopId = shopId || DEFAULT_SHOP_ID;
  const effective = resolveCatalogItemForClient(appState, catalogItem, clientId);
  if (!effective) return null;

  if (!Array.isArray(appState.shoppingLists[clientId])) {
    appState.shoppingLists[clientId] = [];
  }
  const list = appState.shoppingLists[clientId];
  const existing = findListItemForCatalogInShop(
    appState,
    catalogItem,
    clientId,
    targetShopId
  );

  if (existing && existing.status === 'open') {
    const previousList = cloneDeep(list);
    const idx = list.findIndex((e) => e.id === existing.id);
    if (idx !== -1) {
      list.splice(idx, 1);
    }
    return {
      action: 'removed',
      removed: existing,
      previousList,
      clientId,
      shopId: targetShopId,
      open: false,
    };
  }

  const catalogRef =
    effective.baseId || effective.clientItemId
      ? {
          baseId: effective.baseId ?? null,
          clientItemId: effective.clientItemId ?? null,
        }
      : null;

  const res = applyAddListItem(
    list,
    {
      shopId: targetShopId,
      name: effective.name,
      qty: effective.defaultQty || 1,
      unit: effective.unit || '',
      note: effective.note || '',
      category: effective.category,
      catalogRef,
    },
    appState.learnedCategories
  );
  if (!res) return null;
  return {
    ...res,
    clientId,
    shopId: targetShopId,
    open: true,
  };
}

export function toggleCatalogItemForClientShop(catalogItem, clientId, shopId) {
  const result = applyToggleCatalogItemForClientShop(state, catalogItem, clientId, shopId);
  if (!result) return null;
  commit();
  return result;
}

// --- Einkaufsliste (geschäftsbezogen & mit Einheiten) ---

export function addListItem(
  {
    name,
    qty = 1,
    unit = '',
    note = '',
    category,
    catalogRef = null,
    alsoSaveToCatalog = null,
    catalogDefaults = null,
    shopId,
  },
  clientId = state?.activeClientId
) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName || !clientId) return null;

  const targetShopId = shopId || getActiveShop(clientId).id;
  const cleanUnit = normalizeUnit(unit);
  let resolvedRef = catalogRef;
  const resolvedCategory = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories, note, cleanUnit);

  if (!resolvedRef && alsoSaveToCatalog === 'client') {
    const cli = addClientOnlyItem(clientId, {
      name: cleanName,
      category: resolvedCategory,
      defaultQty: catalogDefaults ? catalogDefaults.defaultQty ?? 1 : qty,
      unit: catalogDefaults ? catalogDefaults.unit ?? '' : cleanUnit,
      note: catalogDefaults ? catalogDefaults.note ?? '' : note,
    });
    if (cli) {
      resolvedRef = { baseId: null, clientItemId: cli.id };
    }
  }

  // v10: Automatisch im Katalog & in der Auswahlliste dieses Klienten/Geschäfts lernen
  const sel = ensureItemInSelection(state, clientId, targetShopId, {
    name: cleanName,
    qty: catalogDefaults ? catalogDefaults.defaultQty ?? 1 : qty,
    unit: catalogDefaults ? catalogDefaults.unit ?? '' : cleanUnit,
    note: catalogDefaults ? catalogDefaults.note ?? '' : note,
    category: resolvedCategory,
    catalogRef: resolvedRef,
  });
  if (!resolvedRef && sel?.catalogRef) {
    resolvedRef = sel.catalogRef;
  }

  const list = getListForClient(clientId);
  const result = applyAddListItem(
    list,
    {
      shopId: targetShopId,
      name: cleanName,
      qty,
      unit: cleanUnit,
      note,
      category: resolvedCategory,
      catalogRef: resolvedRef,
    },
    state.learnedCategories
  );
  if (result) {
    commit();
  }
  return result;
}

/**
 * 1-Tap-Toggle für die Auswahlliste (bezogen auf aktiven Klienten & aktives Geschäft):
 * - Bereits 'open' im Geschäft -> von Liste entfernen (mit Undo-Snapshot)
 * - Noch nicht offen (oder 'done'/'out_of_stock') -> mit Standardmenge/-einheit hinzufügen bzw. reaktivieren
 */
export function toggleCatalogItemInShop(
  catalogItem,
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  if (!catalogItem || !clientId) return null;
  const targetShopId = shopId || DEFAULT_SHOP_ID;
  const list = getListForClient(clientId);
  const normName = normalizeItemName(catalogItem.name);

  const existing = list.find((entry) => {
    if ((entry.shopId || DEFAULT_SHOP_ID) !== targetShopId) return false;
    if (catalogItem.baseId && entry.catalogRef?.baseId === catalogItem.baseId) return true;
    if (
      catalogItem.clientItemId &&
      entry.catalogRef?.clientItemId === catalogItem.clientItemId
    ) {
      return true;
    }
    return normalizeItemName(entry.name) === normName;
  });

  if (existing && existing.status === 'open') {
    const removedRes = removeListItem(existing.id, clientId);
    return removedRes ? { action: 'removed', ...removedRes } : null;
  }

  return addListItem(
    {
      shopId: targetShopId,
      name: catalogItem.name,
      qty: catalogItem.defaultQty || 1,
      unit: catalogItem.unit || '',
      note: catalogItem.note || '',
      category: catalogItem.category,
      catalogRef: {
        baseId: catalogItem.baseId ?? null,
        clientItemId: catalogItem.clientItemId ?? null,
      },
    },
    clientId
  );
}

export function updateListItem(
  itemId,
  { name, qty, unit, note, category, status },
  clientId = state?.activeClientId,
  { learn = true } = {}
) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;

  const previousList = cloneDeep(list);
  let categoryLearned = false;
  const cleanName = String(name ?? item.name).trim();
  if (cleanName) item.name = cleanName;
  if (unit !== undefined) {
    item.unit = normalizeUnit(unit);
  }
  if (qty !== undefined) {
    item.qty = sanitizeQty(qty, item.unit);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  if (isValidCategory(category)) {
    if (learn && category !== item.category) {
      learnCategory(item.name, category);
      categoryLearned = true;
    }
    item.category = category;
  }
  if (status === 'open' || status === 'done' || status === 'out_of_stock') {
    item.status = status;
  }
  item.updatedAt = Date.now();
  commit();
  return { item, categoryLearned, clientId, previousList };
}

/**
 * Schiebt einen Einkaufslisten-Artikel per 1 Tap nur für diesen Einkauf in „Feinkost“
 * oder zurück in seine reguläre Kategorie (ohne learnedCategories zu überschreiben, v38).
 */
export function toggleListItemFeinkost(itemId, clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;

  const movingToFeinkost = item.category !== 'service_counter';
  const nextCategory = movingToFeinkost
    ? 'service_counter'
    : resolveNonDeliCategory(item.name, state?.learnedCategories || {});

  const res = updateListItem(
    itemId,
    { category: nextCategory },
    clientId,
    { learn: false }
  );
  if (!res) return null;
  return {
    ...res,
    movingToFeinkost,
    nextCategory,
  };
}

export function setItemQty(itemId, newQty, clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;
  const sanitized = sanitizeQty(newQty, item.unit);
  if (item.qty === sanitized) return item;
  item.qty = sanitized;
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function setItemQtyAndUnit(
  itemId,
  newQty,
  newUnit,
  clientId = state?.activeClientId
) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;
  const cleanUnit = normalizeUnit(newUnit);
  const sanitized = sanitizeQty(newQty, cleanUnit);
  item.unit = cleanUnit;
  item.qty = sanitized;
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function stepListItemQty(itemId, direction, clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;
  const next = stepQty(item.qty, item.unit, direction);
  if (next === item.qty) return item;
  item.qty = next;
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function setItemStatus(itemId, status, clientId = state?.activeClientId) {
  if (status !== 'open' && status !== 'done' && status !== 'out_of_stock') return null;
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;
  if (item.status === status) {
    return { item, changed: false, previousStatus: item.status, previousList: null, clientId };
  }
  const previousStatus = item.status;
  const previousList = cloneDeep(list);
  item.status = status;
  item.updatedAt = Date.now();
  commit();
  return { item, changed: true, previousStatus, previousList, clientId };
}

export function removeListItem(itemId, clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const index = list.findIndex((entry) => entry.id === itemId);
  if (index === -1) return null;

  const previousList = cloneDeep(list);
  const [removed] = list.splice(index, 1);
  commit();
  return { removed, previousList, clientId };
}

export function getCompleteShoppingButtonState({
  openCount = 0,
  doneCount = 0,
  outOfStockCount = 0,
  photoCount = 0,
} = {}) {
  const totalItems = openCount + doneCount + outOfStockCount;
  const hasAny = totalItems + photoCount > 0;
  if (!hasAny) {
    return {
      visible: false,
      variant: 'hidden',
      label: '',
      isAllDone: false,
      hasProgress: false,
    };
  }
  if (openCount === 0 && doneCount > 0) {
    return {
      visible: true,
      variant: 'primary',
      label: 'Einkauf fertig – Liste leeren',
      isAllDone: true,
      hasProgress: true,
    };
  }
  if (openCount > 0 && doneCount > 0) {
    return {
      visible: true,
      variant: 'secondary',
      label: `Einkauf abschließen (${doneCount}/${totalItems})`,
      isAllDone: false,
      hasProgress: true,
    };
  }
  return {
    visible: true,
    variant: 'secondary',
    label: 'Einkauf abschließen',
    isAllDone: false,
    hasProgress: false,
  };
}

export function applyMoveShoppingItemToShop(appState, clientId, itemId, targetShopId) {
  if (!appState || !clientId || !itemId || !targetShopId) return { moved: false };
  const client = (appState.clients || []).find((c) => c.id === clientId);
  if (!client || !Array.isArray(client.shops)) return { moved: false };
  const targetShop = client.shops.find((s) => s.id === targetShopId);
  if (!targetShop) return { moved: false };

  const list = Array.isArray(appState.shoppingLists?.[clientId])
    ? appState.shoppingLists[clientId]
    : null;
  if (!list) return { moved: false };

  const itemIndex = list.findIndex((entry) => entry.id === itemId);
  if (itemIndex === -1) return { moved: false };

  const item = list[itemIndex];
  const sourceShopId = item.shopId || DEFAULT_SHOP_ID;
  if (sourceShopId === targetShopId) return { moved: false };

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    clients: cloneDeep(appState.clients || []),
  };

  const normItemName = normalizeItemName(item.name);
  let catalogId = item.catalogRef?.baseId || item.catalogRef?.clientItemId || null;
  if (!catalogId) {
    const baseHit = (appState.baseCatalog || []).find(
      (b) => normalizeItemName(b.name) === normItemName
    );
    if (baseHit) {
      catalogId = baseHit.id;
    } else {
      const cliHit = (appState.clientCatalog || []).find(
        (c) => c.clientId === clientId && !c.baseRefId && normalizeItemName(c.name) === normItemName
      );
      if (cliHit) catalogId = cliHit.id;
    }
  }

  const matchesSameItem = (entry) => {
    if (!entry) return false;
    if (catalogId) {
      if (entry.catalogRef?.baseId === catalogId) return true;
      if (entry.catalogRef?.clientItemId === catalogId) return true;
    }
    return normalizeItemName(entry.name) === normItemName;
  };

  const dup = list.find(
    (entry) =>
      entry.id !== item.id &&
      (entry.shopId || DEFAULT_SHOP_ID) === targetShopId &&
      entry.status === 'open' &&
      matchesSameItem(entry)
  );

  let merged = false;
  let resultItem = item;
  const now = Date.now();

  if (dup) {
    const dupUnit = normalizeUnit(dup.unit);
    const itemUnit = normalizeUnit(item.unit);
    if (dupUnit === itemUnit) {
      dup.qty = sanitizeQty((dup.qty || 1) + (item.qty || 1), dupUnit);
    } else if (!dupUnit && itemUnit) {
      dup.unit = itemUnit;
      dup.qty = sanitizeQty(item.qty || 1, itemUnit);
    }
    const cleanNote = String(item.note || '').trim();
    if (cleanNote) {
      const existingNote = String(dup.note || '').trim();
      if (!existingNote) {
        dup.note = cleanNote;
      } else if (!existingNote.toLocaleLowerCase('de-AT').includes(cleanNote.toLocaleLowerCase('de-AT'))) {
        dup.note = `${existingNote} · ${cleanNote}`;
      }
    }
    dup.updatedAt = now;
    list.splice(itemIndex, 1);
    merged = true;
    resultItem = dup;
  } else {
    item.shopId = targetShopId;
    item.updatedAt = now;
  }

  // Ziel-Auswahlliste aktualisieren
  if (catalogId) {
    if (targetShopId !== DEFAULT_SHOP_ID) {
      if (!Array.isArray(targetShop.selectionIds)) targetShop.selectionIds = [];
      if (!targetShop.selectionIds.includes(catalogId)) {
        targetShop.selectionIds.push(catalogId);
      }
    } else {
      if (!Array.isArray(client.selectionIds)) client.selectionIds = [];
      if (!client.selectionIds.includes(catalogId)) {
        client.selectionIds.push(catalogId);
      }
    }
  } else {
    const ensured = ensureItemInSelection(appState, clientId, targetShopId, {
      name: resultItem.name,
      category: resultItem.category,
      defaultQty: 1,
      unit: '',
      note: '',
      catalogRef: resultItem.catalogRef,
    });
    if (ensured?.catalogId) {
      catalogId = ensured.catalogId;
    }
  }

  // Bisherige Geschäfts-Auswahlliste bereinigen, falls kein weiterer offener Eintrag dort bleibt
  if (sourceShopId !== DEFAULT_SHOP_ID && catalogId) {
    const sourceShop = client.shops.find((s) => s.id === sourceShopId);
    const hasOtherOpenInSource = list.some(
      (entry) =>
        (entry.shopId || DEFAULT_SHOP_ID) === sourceShopId &&
        entry.status === 'open' &&
        matchesSameItem(entry)
    );
    if (sourceShop && Array.isArray(sourceShop.selectionIds) && !hasOtherOpenInSource) {
      sourceShop.selectionIds = sourceShop.selectionIds.filter((id) => id !== catalogId);
    }
  }

  return {
    moved: true,
    merged,
    item: resultItem,
    sourceShopId,
    targetShopId,
    targetShopName: targetShop.name,
    snapshot,
  };
}

export function moveShoppingItemToShop(
  clientId,
  itemId,
  targetShopId
) {
  const res = applyMoveShoppingItemToShop(
    state,
    clientId || state?.activeClientId,
    itemId,
    targetShopId
  );
  if (res?.moved) {
    commit();
  }
  return res;
}

export function getShoppingActionButtonState(items = [], photoCount = 0) {
  const list = Array.isArray(items) ? items : [];
  const photos = Math.max(0, Number(photoCount) || 0);
  const total = list.length;

  let doneCount = 0;
  let outOfStockCount = 0;
  for (const item of list) {
    if (item?.status === 'done') {
      doneCount += 1;
    } else if (item?.status === 'out_of_stock') {
      outOfStockCount += 1;
    }
  }

  const doneOrHandled = doneCount + outOfStockCount;
  const openCount = total - doneOrHandled;
  const progressRatio = total > 0 ? doneOrHandled / total : 0;

  if (total === 0 && photos === 0) {
    return {
      visible: false,
      mode: 'hidden',
      variant: 'hidden',
      label: '',
      isAllDone: false,
      total: 0,
      doneCount: 0,
      outOfStockCount: 0,
      doneOrHandled: 0,
      openCount: 0,
      progressRatio: 0,
    };
  }

  const isAllDone = total > 0 && openCount === 0;
  const variant = isAllDone ? 'primary' : 'secondary';
  const label = isAllDone
    ? 'Einkauf fertig – Liste leeren'
    : total > 0 && doneOrHandled > 0
      ? `Einkauf abschließen (${doneOrHandled}/${total})`
      : 'Einkauf abschließen';

  return {
    visible: true,
    mode: 'complete',
    variant,
    label,
    isAllDone,
    total,
    doneCount,
    outOfStockCount,
    doneOrHandled,
    openCount,
    progressRatio,
  };
}

export function setShopNote(
  noteText,
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const client = (state?.clients || []).find((c) => c.id === clientId);
  if (!client) return null;
  const targetShopId = shopId || client.activeShopId || DEFAULT_SHOP_ID;
  const shop = (client.shops || []).find((s) => s.id === targetShopId);
  if (!shop) return null;
  const previousNote = typeof shop.note === 'string' ? shop.note : '';
  const cleanNote = String(noteText ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
  if (cleanNote) {
    shop.note = cleanNote;
  } else {
    delete shop.note;
  }
  commit();
  return {
    clientId: client.id,
    shopId: shop.id,
    previousNote,
    note: cleanNote,
  };
}

export function applyClearShoppingList(appState, clientId, shopId = DEFAULT_SHOP_ID) {
  if (!appState || !clientId) return null;
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const list = Array.isArray(appState.shoppingLists?.[clientId])
    ? appState.shoppingLists[clientId]
    : [];
  const previousList = cloneDeep(list);
  appState.shoppingLists[clientId] = list.filter(
    (entry) => (entry.shopId || DEFAULT_SHOP_ID) !== targetShop
  );
  const client = (appState.clients || []).find((c) => c.id === clientId);
  const shop = (client?.shops || []).find((s) => s.id === targetShop);
  const previousShopNote = typeof shop?.note === 'string' ? shop.note : '';
  if (shop && shop.note) {
    delete shop.note;
  }
  return { previousList, previousShopNote, clientId, shopId: targetShop };
}

export function applyRestoreListSnapshot(appState, clientId, itemsSnapshot) {
  if (!appState || !clientId || !Array.isArray(itemsSnapshot)) return false;
  appState.shoppingLists[clientId] = cloneDeep(itemsSnapshot);
  return true;
}

export function restoreListSnapshot(clientId, itemsSnapshot) {
  if (!applyRestoreListSnapshot(state, clientId, itemsSnapshot)) return;
  commit();
}

export function restoreScanPhotos(photoRecords) {
  if (!db || !Array.isArray(photoRecords) || photoRecords.length === 0) {
    return Promise.resolve(false);
  }
  const op = photoWriteQueue
    .then(async () => {
      for (const rec of photoRecords) {
        if (rec && rec.id) {
          await idbPut(STORE_SCAN_PHOTOS, undefined, rec);
        }
      }
      await refreshPhotoCounts();
      notify();
      return true;
    })
    .catch((err) => {
      console.warn('Scan-Fotos konnten beim Rückgängigmachen nicht wiederhergestellt werden:', err);
      return false;
    });
  photoWriteQueue = op;
  return op;
}

export function clearDoneItems(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const list = getListForClient(clientId);
  const hasDone = list.some(
    (entry) => (entry.shopId || DEFAULT_SHOP_ID) === targetShop && entry.status === 'done'
  );
  if (!hasDone) return null;

  const previousList = cloneDeep(list);
  state.shoppingLists[clientId] = list.filter(
    (entry) => !((entry.shopId || DEFAULT_SHOP_ID) === targetShop && entry.status === 'done')
  );
  commit();
  return { previousList, clientId };
}

export function clearShoppingList(
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const targetShop = shopId || DEFAULT_SHOP_ID;
  const cleared = applyClearShoppingList(state, clientId, targetShop);
  if (!cleared) return null;

  const previousPhotosPromise = takeAndDeleteScanPhotosForShop(
    clientId,
    targetShop
  ).catch((err) => {
    console.warn('Scan-Fotos konnten beim Leeren nicht gelöscht werden:', err);
    return [];
  });

  commit();
  return {
    previousList: cleared.previousList,
    previousShopNote: cleared.previousShopNote || '',
    clientId,
    shopId: targetShop,
    previousPhotosPromise,
  };
}

export function updateSettings(partial) {
  if (!state || !partial || typeof partial !== 'object') return;
  state.settings = { ...state.settings, ...partial };
  commit({ preserveUndo: true });
}

// --- JSON-Backup (Export & Import, ohne binäre scanPhotos & ohne secrets) ---

export function formatBackupFilename(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `einkaufsapp-backup-${y}-${m}-${d}.json`;
}

export function buildBackupPayload(appState = state) {
  if (!appState) {
    throw new Error('Kein Anwendungszustand zum Exportieren vorhanden.');
  }
  const cleanRoot = cloneDeep(appState);
  // Sicherstellen, dass niemals binäre Fotos oder API-Keys ins Backup geraten
  delete cleanRoot.scanPhotos;
  delete cleanRoot.secrets;
  delete cleanRoot.geminiApiKey;

  return {
    app: 'EinkaufsApp',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: cleanRoot,
  };
}

export function exportBackupJson() {
  const payload = buildBackupPayload(state);
  return {
    filename: formatBackupFilename(new Date()),
    json: JSON.stringify(payload, null, 2),
    payload,
  };
}

export function parseAndValidateBackup(jsonText) {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, error: 'Die Datei ist leer.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Ungültige JSON-Datei (Syntaxfehler).' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Ungültiges Backup-Format.' };
  }

  if (parsed.app !== 'EinkaufsApp') {
    return { ok: false, error: 'Diese Datei ist kein EinkaufsApp-Backup.' };
  }

  const version = Number(parsed.schemaVersion);
  if (!Number.isInteger(version) || version < 1 || version > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Nicht unterstützte Backup-Version (${String(parsed.schemaVersion)}).`,
    };
  }

  const rawData = parsed.data;
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return { ok: false, error: 'Backup enthält keine gültigen Nutzdaten.' };
  }

  if (!Array.isArray(rawData.clients) || rawData.clients.length === 0) {
    return { ok: false, error: 'Backup enthält keine gültigen Personen.' };
  }

  for (const client of rawData.clients) {
    if (
      !client ||
      typeof client !== 'object' ||
      typeof client.id !== 'string' ||
      !client.id.trim() ||
      typeof client.name !== 'string' ||
      !client.name.trim()
    ) {
      return { ok: false, error: 'Mindestens eine Person im Backup ist ungültig.' };
    }
  }

  if (rawData.baseCatalog !== undefined) {
    if (!Array.isArray(rawData.baseCatalog)) {
      return { ok: false, error: 'Grundkatalog im Backup ist beschädigt.' };
    }
    for (const b of rawData.baseCatalog) {
      if (
        !b ||
        typeof b !== 'object' ||
        Array.isArray(b) ||
        typeof b.id !== 'string' ||
        !b.id.trim() ||
        typeof b.name !== 'string' ||
        !b.name.trim()
      ) {
        return { ok: false, error: 'Grundkatalog im Backup enthält ungültige Einträge.' };
      }
    }
  }
  if (rawData.clientCatalog !== undefined) {
    if (!Array.isArray(rawData.clientCatalog)) {
      return { ok: false, error: 'Personen-Katalog im Backup ist beschädigt.' };
    }
    for (const entry of rawData.clientCatalog) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        typeof entry.id !== 'string' ||
        !entry.id.trim() ||
        typeof entry.clientId !== 'string' ||
        !entry.clientId.trim()
      ) {
        return { ok: false, error: 'Personen-Katalog im Backup enthält ungültige Einträge.' };
      }
    }
  }
  if (rawData.shoppingLists !== undefined) {
    if (
      !rawData.shoppingLists ||
      typeof rawData.shoppingLists !== 'object' ||
      Array.isArray(rawData.shoppingLists)
    ) {
      return { ok: false, error: 'Einkaufslisten im Backup sind beschädigt.' };
    }
    for (const list of Object.values(rawData.shoppingLists)) {
      if (!Array.isArray(list)) {
        return { ok: false, error: 'Einkaufslisten im Backup enthalten ungültige Einträge.' };
      }
      for (const item of list) {
        if (
          !item ||
          typeof item !== 'object' ||
          Array.isArray(item) ||
          typeof item.name !== 'string' ||
          !item.name.trim()
        ) {
          return { ok: false, error: 'Einkaufslisten im Backup enthalten ungültige Einträge.' };
        }
      }
    }
  }
  if (
    rawData.learnedCategories !== undefined &&
    (!rawData.learnedCategories ||
      typeof rawData.learnedCategories !== 'object' ||
      Array.isArray(rawData.learnedCategories))
  ) {
    return { ok: false, error: 'Gelernte Kategorien im Backup sind beschädigt.' };
  }

  let migratedState;
  try {
    ({ state: migratedState } = migrateState({
      ...rawData,
      schemaVersion: version,
    }));
  } catch {
    return { ok: false, error: 'Backup-Daten konnten nicht verarbeitet werden.' };
  }

  const shopCount = migratedState.clients.reduce(
    (sum, c) => sum + (Array.isArray(c.shops) ? c.shops.length : 0),
    0
  );
  const openItemsCount = Object.values(migratedState.shoppingLists).reduce(
    (sum, list) => sum + list.filter((i) => i.status === 'open').length,
    0
  );
  const totalItemsCount = Object.values(migratedState.shoppingLists).reduce(
    (sum, list) => sum + list.length,
    0
  );

  return {
    ok: true,
    state: migratedState,
    summary: {
      schemaVersion: version,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      clientCount: migratedState.clients.length,
      shopCount,
      baseCatalogCount: migratedState.baseCatalog.length,
      clientCatalogCount: migratedState.clientCatalog.length,
      totalCatalogCount:
        migratedState.baseCatalog.length + migratedState.clientCatalog.length,
      openItemsCount,
      totalItemsCount,
    },
  };
}

export function buildValidPhotoScopeMap(clients) {
  const map = new Map();
  for (const client of Array.isArray(clients) ? clients : []) {
    if (typeof client === 'string') {
      if (client.trim()) map.set(client, null);
      continue;
    }
    if (!client || typeof client.id !== 'string' || !client.id.trim()) continue;
    const shopIds = new Set();
    for (const shop of Array.isArray(client.shops) ? client.shops : []) {
      if (shop && typeof shop.id === 'string' && shop.id.trim()) {
        shopIds.add(shop.id);
      }
    }
    if (shopIds.size === 0) shopIds.add(DEFAULT_SHOP_ID);
    map.set(client.id, shopIds);
  }
  return map;
}

export function isPhotoRecordOrphaned(record, validScopeMap) {
  if (!record || typeof record.clientId !== 'string') return true;
  if (!validScopeMap.has(record.clientId)) return true;
  const validShops = validScopeMap.get(record.clientId);
  if (validShops === null) return false;
  const shopId = record.shopId || DEFAULT_SHOP_ID;
  return !validShops.has(shopId);
}

function cleanupOrphanedPhotos(clientsOrIds) {
  if (!db) return Promise.resolve();
  const validScopeMap = buildValidPhotoScopeMap(clientsOrIds);
  const op = photoWriteQueue
    .then(
      () =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SCAN_PHOTOS, 'readwrite');
          const store = tx.objectStore(STORE_SCAN_PHOTOS);
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const val = cursor.value;
              if (isPhotoRecordOrphaned(val, validScopeMap)) {
                cursor.delete();
              }
              cursor.continue();
            }
          };
          req.onerror = () => reject(req.error);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .then(() => refreshPhotoCounts());
  photoWriteQueue = op.catch((err) => {
    console.warn('Verwaiste Scan-Fotos konnten nicht bereinigt werden:', err);
  });
  return op;
}

export async function applyImportedState(validatedState) {
  const { state: normalized } = migrateState(validatedState);
  const prevState = state;
  state = cloneDeep(normalized);
  try {
    await persistRoot();
  } catch (err) {
    state = prevState;
    throw err;
  }
  await cleanupOrphanedPhotos(state.clients);
  notify();
  return state;
}

// --- Bulk-Text-Import (Parser, Analyse & atomarer Import) ---

const LEADING_QTY_UNIT_RE =
  /^(\d+(?:[.,]\d+)?)\s*(?:(x|×)|(stk\.?|stück|dag|g|kg|pkg\.?|l))\s+(.+)$/i;
const LEADING_BARE_QTY_RE = /^(\d+)\s+(.+)$/;
const TRAILING_NOTE_RE = /^(.+?)\s*\(([^()]+)\)\s*$/;

export function parseQuickInputLine(rawLine) {
  if (typeof rawLine !== 'string') return null;
  let line = rawLine.trim();
  if (!line) return null;

  // Führende Aufzählungszeichen, Checkboxen & Nummerierungen entfernen
  line = line
    .replace(/^(?:\[\s*[xX✓✔]?\s*\]\s*|[-–—*•●▪◦‣]+\s*|\d+[.)]\s+)+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!line) return null;

  // Optionale Notiz in Klammern am Zeilenende extrahieren: "Milch (laktosefrei)"
  let note = '';
  let hasExplicitNote = false;
  const noteMatch = line.match(TRAILING_NOTE_RE);
  if (noteMatch) {
    line = noteMatch[1].trim();
    note = noteMatch[2].trim();
    hasExplicitNote = note.length > 0;
  }
  if (!line) return null;

  // Optionale führende Menge + Einheit erkennen (z. B. "250 g Faschiertes", "2x Milch", "3 Semmeln")
  let qty = 1;
  let unit = '';
  let name = line;
  let hasExplicitQty = false;
  let hasExplicitUnit = false;

  const qtyUnitMatch = line.match(LEADING_QTY_UNIT_RE);
  if (qtyUnitMatch) {
    const parsedNum = parseDecimalQty(qtyUnitMatch[1]);
    const rawUnit = qtyUnitMatch[3] || '';
    const rest = qtyUnitMatch[4].trim();
    if (parsedNum !== null && rest) {
      qty = parsedNum;
      unit = normalizeUnit(rawUnit);
      name = rest;
      hasExplicitQty = true;
      hasExplicitUnit = Boolean(rawUnit);
    }
  } else {
    const bareQtyMatch = line.match(LEADING_BARE_QTY_RE);
    if (bareQtyMatch) {
      const parsedNum = parseDecimalQty(bareQtyMatch[1]);
      const rest = bareQtyMatch[2].trim();
      if (parsedNum !== null && rest && !/^(%|\.)/.test(rest)) {
        qty = parsedNum;
        name = rest;
        hasExplicitQty = true;
      }
    }
  }

  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return null;

  return {
    name,
    qty,
    unit,
    note,
    hasExplicitQty,
    hasExplicitUnit,
    hasExplicitNote,
  };
}

/**
 * Trennt komma- oder semikolongetrennte Mehrfacheingaben in der Schnelleingabe (v23),
 * schützt aber Dezimalkommas zwischen Ziffern (z. B. „1,5 l Milch, 0,5 kg Topfen, Brot“)
 * sowie Kommas innerhalb von Klammer-Notizen (z. B. „Milch (bio, laktosefrei), Brot“).
 */
export function splitQuickInputEntries(rawText) {
  if (typeof rawText !== 'string') return [];
  const text = rawText.trim();
  if (!text) return [];
  const parts = [];
  let current = '';
  let parenDepth = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (parenDepth === 0 && (ch === ';' || ch === ',')) {
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      const isDecimalComma = ch === ',' && /\d/.test(prev) && /\d/.test(next);
      if (!isDecimalComma) {
        const trimmed = current.trim();
        if (trimmed) parts.push(trimmed);
        current = '';
        continue;
      }
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Extrahiert aus einer laufenden Schnelleingabe den Suchbegriff ohne Mengen-/Einheitenpräfix
 * (z. B. „2x Mil“ -> searchTerm „Mil“, qty 2; „250 g Topf“ -> searchTerm „Topf“, qty 250, unit „g“)
 * bzw. erkennt Mehrfacheingaben (v23).
 */
export function extractQuickSearchDraft(rawQuery) {
  const parts = splitQuickInputEntries(rawQuery);
  if (parts.length === 0) return null;
  if (parts.length > 1) {
    return {
      isMultiEntry: true,
      entryCount: parts.length,
      entries: parts,
      searchTerm: '',
      qty: 1,
      unit: '',
      note: '',
      hasExplicitQty: false,
      hasExplicitUnit: false,
      hasExplicitNote: false,
    };
  }
  const parsed = parseQuickInputLine(parts[0]);
  return {
    isMultiEntry: false,
    entryCount: 1,
    entries: parts,
    searchTerm: parsed?.name || parts[0],
    qty: parsed?.qty ?? 1,
    unit: parsed?.unit ?? '',
    note: parsed?.note ?? '',
    hasExplicitQty: Boolean(parsed?.hasExplicitQty),
    hasExplicitUnit: Boolean(parsed?.hasExplicitUnit),
    hasExplicitNote: Boolean(parsed?.hasExplicitNote),
  };
}

/**
 * Verbindet einen ausgewählten Katalog-Vorschlag mit einer bereits eingetippten Menge/Einheit/Notiz (v23).
 */
export function applyDraftToCatalogSuggestion(catalogItem, draft = null) {
  if (!catalogItem) return null;
  const resolvedNote = draft?.hasExplicitNote ? draft.note : catalogItem.note || '';
  return {
    name: catalogItem.name,
    qty: draft?.hasExplicitQty ? draft.qty : catalogItem.defaultQty || 1,
    unit: draft?.hasExplicitUnit ? draft.unit : catalogItem.unit || '',
    note: resolvedNote,
    category: hasServiceCounterSignal(catalogItem.name, resolvedNote)
      ? 'service_counter'
      : catalogItem.category,
    catalogRef: {
      baseId: catalogItem.baseId ?? null,
      clientItemId: catalogItem.clientItemId ?? null,
    },
  };
}

export function resolveQuickSubmitPayload(rawValue, mergedCatalog = []) {
  const parsed = parseQuickInputLine(rawValue);
  if (!parsed) return null;

  const normName = normalizeItemName(parsed.name);
  const exact = Array.isArray(mergedCatalog)
    ? mergedCatalog.find((m) => normalizeItemName(m.name) === normName)
    : null;

  if (exact) {
    const resolvedNote = parsed.hasExplicitNote ? parsed.note : exact.note || '';
    const resolvedUnit = parsed.hasExplicitUnit ? parsed.unit : exact.unit || '';
    const isDagFeinkost = resolvedUnit === 'dag' && isDeliDagCategory(exact.category);
    return {
      name: exact.name,
      qty: parsed.hasExplicitQty ? parsed.qty : exact.defaultQty || 1,
      unit: resolvedUnit,
      note: resolvedNote,
      category:
        hasServiceCounterSignal(exact.name, resolvedNote) || isDagFeinkost
          ? 'service_counter'
          : exact.category,
      catalogRef: { baseId: exact.baseId, clientItemId: exact.clientItemId },
    };
  }

  return {
    name: parsed.name,
    qty: parsed.qty,
    unit: parsed.unit,
    note: parsed.note,
    alsoSaveToCatalog: 'base',
    catalogDefaults: { defaultQty: 1, unit: '', note: '' },
  };
}

const BULK_CLIENT_HEADER_RE =
  /^(?:@\s*|(?:#{1,3}\s*)?(?:person|klient|klientin|kunde|kundin)\s*:\s*)(.+?)\s*[:#]*\s*$/i;
const BULK_SHOP_HEADER_RE = /^#{1,3}\s+(.+?)\s*[:#]*\s*$/;
const BULK_SHOP_NOTE_RE =
  /^(?:!\s*|(?:hinweis|notiz|merke|achtung|kassa|kasse|pickerl)\s*:\s*)(.+)$/i;

export function parseBulkShopNote(rawLine) {
  if (typeof rawLine !== 'string') return null;
  const trimmed = rawLine.trim();
  if (!trimmed) return null;
  const match = trimmed.match(BULK_SHOP_NOTE_RE);
  if (!match) return null;
  const text = match[1].replace(/\s+/g, ' ').trim().slice(0, 180).trim();
  return text || null;
}

export function parseBulkClientHeader(rawLine) {
  if (typeof rawLine !== 'string') return null;
  const trimmed = rawLine.trim();
  if (!trimmed) return null;
  const match = trimmed.match(BULK_CLIENT_HEADER_RE);
  if (!match) return null;
  const clientName = match[1].replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  if (!clientName || !normalizeItemName(clientName)) return null;
  return clientName;
}

export function parseBulkShopHeader(rawLine) {
  if (typeof rawLine !== 'string') return null;
  const trimmed = rawLine.trim();
  if (!trimmed) return null;
  if (parseBulkClientHeader(trimmed)) return null;
  const match = trimmed.match(BULK_SHOP_HEADER_RE);
  if (!match) return null;
  const shopName = match[1].replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  if (!shopName || !normalizeItemName(shopName)) return null;
  return shopName;
}

export function parseBulkDocument(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { entries: [], declaredClients: [], shopNotes: [] };
  }
  const lines = rawText.split(/\r?\n/);
  const entries = [];
  const declaredClients = [];
  const shopNotes = [];
  let currentClientName = null;
  let currentShopName = null;

  for (const rawLine of lines) {
    const headerClient = parseBulkClientHeader(rawLine);
    if (headerClient) {
      currentClientName = headerClient;
      currentShopName = null;
      declaredClients.push(headerClient);
      continue;
    }
    const headerShop = parseBulkShopHeader(rawLine);
    if (headerShop) {
      currentShopName = headerShop;
      continue;
    }
    const shopNote = parseBulkShopNote(rawLine);
    if (shopNote) {
      shopNotes.push({
        text: shopNote,
        shopName: currentShopName,
        clientName: currentClientName,
      });
      continue;
    }
    const entry = parseQuickInputLine(rawLine);
    if (!entry) continue;
    entries.push({
      name: entry.name,
      qty: entry.qty,
      unit: entry.unit,
      note: entry.note,
      shopName: currentShopName,
      clientName: currentClientName,
    });
  }

  return { entries, declaredClients, shopNotes };
}

export function parseBulkTextLines(rawText) {
  return parseBulkDocument(rawText).entries;
}

export function parseBulkClientListNames(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  const names = [];
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const headerClient = parseBulkClientHeader(trimmed);
    if (headerClient) {
      names.push(headerClient);
      continue;
    }
    if (parseBulkShopHeader(trimmed)) continue;

    // Erlaubt ein Name pro Zeile oder komma-/semikolongetrennte Listen
    const chunks = trimmed.split(/[;,]+/);
    for (const chunk of chunks) {
      const clean = chunk
        .trim()
        .replace(/^(?:\[\s*[xX✓✔]?\s*\]\s*|[-–—*•●▪◦‣@]+\s*|\d+[.)]\s+)+/, '')
        .replace(/^(?:person|klient|klientin|kunde|kundin)\s*:\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40)
        .trim();
      if (clean && normalizeItemName(clean)) {
        names.push(clean);
      }
    }
  }

  return names;
}

export function analyzeBulkClientsImport(rawText, appState = state) {
  const rawNames = parseBulkClientListNames(rawText);
  if (!appState || rawNames.length === 0) {
    return {
      toCreate: [],
      duplicates: [],
      newCount: 0,
      existingCount: 0,
    };
  }
  const existingClients = Array.isArray(appState.clients) ? appState.clients : [];
  const toCreate = [];
  const duplicates = [];

  for (const name of rawNames) {
    const existsInState = existingClients.some((c) => sameNameDeAT(c.name, name));
    const existsInBatch = toCreate.some((c) => sameNameDeAT(c.name, name));
    if (existsInState || existsInBatch) {
      duplicates.push({
        name,
        reason: existsInState ? 'existing' : 'duplicate_in_text',
      });
      continue;
    }
    const colorIdx = (existingClients.length + toCreate.length) % CLIENT_COLORS.length;
    toCreate.push({
      name,
      color: CLIENT_COLORS[colorIdx],
    });
  }

  return {
    toCreate,
    duplicates,
    newCount: toCreate.length,
    existingCount: duplicates.length,
  };
}

export function applyBulkClientsImport(appState, rawText) {
  if (!appState) {
    return { createdClients: [], skippedCount: 0, snapshot: null };
  }
  const analysis = analyzeBulkClientsImport(rawText, appState);
  if (analysis.toCreate.length === 0) {
    return {
      createdClients: [],
      skippedCount: analysis.existingCount,
      snapshot: null,
    };
  }

  const snapshot = {
    activeClientId: appState.activeClientId,
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  if (!Array.isArray(appState.clients)) appState.clients = [];
  if (!appState.shoppingLists || typeof appState.shoppingLists !== 'object') {
    appState.shoppingLists = {};
  }

  const now = Date.now();
  const createdClients = [];
  for (const entry of analysis.toCreate) {
    const client = {
      id: createId('client'),
      name: entry.name,
      color: entry.color,
      shops: createDefaultShops(),
      activeShopId: DEFAULT_SHOP_ID,
      selectionIds: [],
      createdAt: now,
    };
    appState.clients.push(client);
    appState.shoppingLists[client.id] = [];
    createdClients.push(client.name);
  }

  return {
    createdClients,
    skippedCount: analysis.existingCount,
    snapshot,
  };
}

export function importBulkClients(rawText) {
  const result = applyBulkClientsImport(state, rawText);
  if (result.createdClients.length > 0) {
    commit();
  }
  return result;
}

function sameNameDeAT(a, b) {
  return compareDeAT(normalizeItemName(a), normalizeItemName(b)) === 0;
}

function normalizeBulkTarget(target) {
  if (target === 'base' || target === 'base_catalog') return 'base_catalog';
  if (target === 'list' || target === 'shopping_list') return 'shopping_list';
  if (target === 'shop_selection') return 'shop_selection';
  if (target === 'client_selection') return 'client_selection';
  if (target === 'client') return 'legacy_client_catalog';
  return 'shopping_list';
}

export function resolveBulkImportContext(appState = state, viewState = {}) {
  const clients = appState?.clients || [];
  const activeClient =
    clients.find((c) => c.id === appState?.activeClientId) || clients[0] || {
      id: 'client_default',
      name: 'Privat',
      shops: createDefaultShops(),
      activeShopId: DEFAULT_SHOP_ID,
    };
  const shops =
    Array.isArray(activeClient.shops) && activeClient.shops.length > 0
      ? activeClient.shops
      : createDefaultShops();
  const activeShop =
    shops.find((s) => s.id === activeClient.activeShopId) || shops[0];
  const hasNamedShop = Boolean(activeShop && activeShop.id !== DEFAULT_SHOP_ID);

  const activeTab = viewState?.activeTab || 'list';
  let defaultTarget;
  if (activeTab === 'home' || activeTab === 'list' || activeTab === 'shopping') {
    defaultTarget = 'shopping_list';
  } else {
    const rawScope = viewState?.selectionPickMode
      ? viewState?.selectionPickTarget
      : viewState?.catalogScope;
    const effectiveScope =
      rawScope === 'shop' && !hasNamedShop ? 'client' : rawScope || 'all';
    if (effectiveScope === 'shop') {
      defaultTarget = 'shop_selection';
    } else if (effectiveScope === 'client') {
      defaultTarget = 'client_selection';
    } else {
      defaultTarget = 'base_catalog';
    }
  }

  const metaById = {
    shopping_list: {
      id: 'shopping_list',
      shortLabel: hasNamedShop
        ? `Einkaufsliste: ${activeShop.name}`
        : `Einkaufsliste: ${activeClient.name}`,
      contextLabel: hasNamedShop
        ? `Einkaufsliste · ${activeClient.name} / ${activeShop.name}`
        : `Einkaufsliste · ${activeClient.name}`,
      submitTarget: hasNamedShop
        ? `Einkaufsliste „${activeShop.name}“`
        : `Einkaufsliste „${activeClient.name}“`,
      icon: 'bag',
    },
    shop_selection: {
      id: 'shop_selection',
      shortLabel: `Auswahlliste: ${activeShop.name}`,
      contextLabel: `Auswahlliste · ${activeClient.name} / ${activeShop.name}`,
      submitTarget: `Auswahlliste „${activeShop.name}“`,
      icon: 'assign',
    },
    client_selection: {
      id: 'client_selection',
      shortLabel: `Auswahlliste: ${activeClient.name}`,
      contextLabel: `Auswahlliste · ${activeClient.name}`,
      submitTarget: `Auswahlliste „${activeClient.name}“`,
      icon: 'assign',
    },
    base_catalog: {
      id: 'base_catalog',
      shortLabel: 'Gesamtkatalog',
      contextLabel: 'Ziel: Gesamtkatalog (alle Personen)',
      submitTarget: 'Gesamtkatalog',
      icon: 'grid',
    },
  };

  const options =
    defaultTarget === 'base_catalog' || defaultTarget === 'shopping_list'
      ? [metaById[defaultTarget]]
      : [metaById[defaultTarget], metaById.base_catalog];

  return {
    defaultTarget,
    activeClient,
    activeShop,
    hasNamedShop,
    options,
    metaById,
  };
}

function resolveClientBucketForBulk(appState, fallbackClient, sectionClientName) {
  const clients = Array.isArray(appState?.clients) ? appState.clients : [];
  if (!sectionClientName) {
    const c = fallbackClient || clients[0] || {
      id: 'client_default',
      name: 'Privat',
      shops: createDefaultShops(),
      activeShopId: DEFAULT_SHOP_ID,
    };
    return {
      key: c.id,
      clientId: c.id,
      clientObj: c,
      clientName: c.name || 'Privat',
      isNewClient: false,
      hasExplicitClient: false,
    };
  }
  const norm = normalizeItemName(sectionClientName);
  const existing = clients.find((c) => normalizeItemName(c.name) === norm);
  if (existing) {
    return {
      key: existing.id,
      clientId: existing.id,
      clientObj: existing,
      clientName: existing.name,
      isNewClient: false,
      hasExplicitClient: true,
    };
  }
  return {
    key: `new_client:${norm}`,
    clientId: null,
    clientObj: null,
    clientName: sectionClientName,
    isNewClient: true,
    hasExplicitClient: true,
  };
}

function resolveShopBucketForBulk(clientBucket, defaultShopId, sectionShopName) {
  const client = clientBucket?.clientObj;
  const shops = Array.isArray(client?.shops) ? client.shops : [];
  const effectiveDefaultShopId = clientBucket?.hasExplicitClient
    ? client?.activeShopId || shops[0]?.id || DEFAULT_SHOP_ID
    : defaultShopId;

  if (!sectionShopName) {
    const active = client
      ? shops.find((s) => s.id === effectiveDefaultShopId) ||
        shops[0] || { id: DEFAULT_SHOP_ID, name: 'Allgemein' }
      : { id: DEFAULT_SHOP_ID, name: 'Allgemein' };
    const localKey = active.id || DEFAULT_SHOP_ID;
    return {
      key: `${clientBucket.key}::${localKey}`,
      shopId: active.id || DEFAULT_SHOP_ID,
      shopName: active.name || 'Allgemein',
      isNewShop: false,
      hasExplicitShop: false,
    };
  }
  const norm = normalizeItemName(sectionShopName);
  const existing = client
    ? shops.find((s) => normalizeItemName(s.name) === norm)
    : null;
  if (existing) {
    return {
      key: `${clientBucket.key}::${existing.id}`,
      shopId: existing.id,
      shopName: existing.name,
      isNewShop: false,
      hasExplicitShop: true,
    };
  }
  return {
    key: `${clientBucket.key}::new:${norm}`,
    shopId: null,
    shopName: sectionShopName,
    isNewShop: true,
    hasExplicitShop: true,
  };
}

export function analyzeBulkImport(
  rawText,
  appState = state,
  target = 'shopping_list',
  clientId = appState?.activeClientId,
  shopId
) {
  const resolvedTarget = normalizeBulkTarget(target);
  const { entries, declaredClients, shopNotes: rawShopNotes } = parseBulkDocument(rawText);
  const supportsSections =
    resolvedTarget !== 'base_catalog' && resolvedTarget !== 'legacy_client_catalog';
  const supportsShopNotes = resolvedTarget === 'shopping_list';
  const effectiveRawShopNotes = supportsShopNotes ? rawShopNotes : [];

  if (
    !appState ||
    (entries.length === 0 &&
      (!supportsSections || declaredClients.length === 0) &&
      effectiveRawShopNotes.length === 0)
  ) {
    return {
      target: resolvedTarget,
      toImport: [],
      duplicates: [],
      newCount: 0,
      existingCount: 0,
      reusedCatalogCount: 0,
      newCatalogCount: 0,
      hasClientSections: false,
      clientGroups: [],
      newClientNames: [],
      hasShopSections: false,
      shopGroups: [],
      newShopNames: [],
      shopNotes: [],
    };
  }

  const fallbackClient =
    appState.clients.find((c) => c.id === clientId) || appState.clients[0];
  const resolvedClientId = fallbackClient?.id;
  const resolvedShopId =
    shopId ||
    fallbackClient?.activeShopId ||
    fallbackClient?.shops?.[0]?.id ||
    DEFAULT_SHOP_ID;

  const baseCatalog = appState.baseCatalog || [];
  const hasClientSections = supportsSections && declaredClients.length > 0;
  const hasShopSections =
    supportsSections &&
    (entries.some((entry) => Boolean(entry.shopName)) ||
      effectiveRawShopNotes.some((n) => Boolean(n.shopName)));

  const mergedCatalogCache = new Map();
  function getMergedCatalogForBucket(clientBucket) {
    if (!clientBucket?.clientId) return [];
    if (mergedCatalogCache.has(clientBucket.clientId)) {
      return mergedCatalogCache.get(clientBucket.clientId);
    }
    const merged = mergeCatalogForClient(appState, clientBucket.clientId);
    mergedCatalogCache.set(clientBucket.clientId, merged);
    return merged;
  }

  const existingNamesCache = new Map();
  function getExistingNamesForBucket(clientBucket, shopBucket) {
    const cacheKey = supportsSections ? shopBucket.key : '__global__';
    if (existingNamesCache.has(cacheKey)) {
      return existingNamesCache.get(cacheKey);
    }
    let names = [];
    if (resolvedTarget === 'base_catalog') {
      names = baseCatalog.map((b) => b.name);
    } else if (resolvedTarget === 'legacy_client_catalog') {
      names = getMergedCatalogForBucket(clientBucket).map((m) => m.name);
    } else if (!clientBucket.clientId) {
      names = [];
    } else if (resolvedTarget === 'shop_selection') {
      if (shopBucket.shopId) {
        const shopItems = filterCatalogByScope(
          appState,
          clientBucket.clientId,
          shopBucket.shopId,
          'shop'
        );
        names = shopItems.map((m) => m.name);
      }
    } else if (resolvedTarget === 'client_selection') {
      if (shopBucket.hasExplicitShop) {
        if (shopBucket.shopId) {
          const shopItems = filterCatalogByScope(
            appState,
            clientBucket.clientId,
            shopBucket.shopId,
            'shop'
          );
          names = shopItems.map((m) => m.name);
        }
      } else {
        const directIds = new Set(
          Array.isArray(clientBucket.clientObj?.selectionIds)
            ? clientBucket.clientObj.selectionIds
            : []
        );
        names = getMergedCatalogForBucket(clientBucket)
          .filter((m) => m.baseId === null || directIds.has(getCatalogItemId(m)))
          .map((m) => m.name);
      }
    } else {
      // 'shopping_list'
      if (shopBucket.shopId) {
        const list = appState.shoppingLists?.[clientBucket.clientId] || [];
        names = list
          .filter(
            (i) =>
              (i.shopId || DEFAULT_SHOP_ID) === shopBucket.shopId &&
              i.status === 'open'
          )
          .map((i) => i.name);
      }
    }
    existingNamesCache.set(cacheKey, names);
    return names;
  }

  const clientGroupsMap = new Map();
  const shopGroupsMap = new Map();
  const toImport = [];
  const duplicates = [];
  let reusedCatalogCount = 0;
  let newCatalogCount = 0;

  function ensureClientGroup(clientBucket) {
    if (!supportsSections) return null;
    let cGroup = clientGroupsMap.get(clientBucket.key);
    if (!cGroup) {
      cGroup = {
        key: clientBucket.key,
        clientId: clientBucket.clientId,
        clientName: clientBucket.clientName,
        isNewClient: clientBucket.isNewClient,
        hasExplicitClient: clientBucket.hasExplicitClient,
        newCount: 0,
        existingCount: 0,
      };
      clientGroupsMap.set(clientBucket.key, cGroup);
    }
    return cGroup;
  }

  // Auch reine „@ Person“-Deklarationen ohne Artikel erfassen (Personen-Anlage per Liste)
  if (supportsSections) {
    for (const rawName of declaredClients) {
      const cBucket = resolveClientBucketForBulk(appState, fallbackClient, rawName);
      ensureClientGroup(cBucket);
    }
  }

  for (const entry of entries) {
    const clientBucket = supportsSections
      ? resolveClientBucketForBulk(appState, fallbackClient, entry.clientName)
      : resolveClientBucketForBulk(appState, fallbackClient, null);
    const shopBucket = supportsSections
      ? resolveShopBucketForBulk(clientBucket, resolvedShopId, entry.shopName)
      : {
          key: '__global__',
          shopId: resolvedShopId,
          shopName: '',
          isNewShop: false,
          hasExplicitShop: false,
        };

    const clientGroup = ensureClientGroup(clientBucket);
    let shopGroup = null;
    if (supportsSections) {
      shopGroup = shopGroupsMap.get(shopBucket.key);
      if (!shopGroup) {
        shopGroup = {
          key: shopBucket.key,
          clientKey: clientBucket.key,
          clientName: clientBucket.clientName,
          shopId: shopBucket.shopId,
          shopName: shopBucket.shopName,
          isNewShop: shopBucket.isNewShop,
          hasExplicitShop: shopBucket.hasExplicitShop,
          newCount: 0,
          existingCount: 0,
        };
        shopGroupsMap.set(shopBucket.key, shopGroup);
      }
    }

    const existingNames = getExistingNamesForBucket(clientBucket, shopBucket);
    const existsInTarget = existingNames.some((n) => sameNameDeAT(n, entry.name));
    const existsInBatch = toImport.some(
      (t) => t.targetShopKey === shopBucket.key && sameNameDeAT(t.name, entry.name)
    );

    if (existsInTarget || existsInBatch) {
      if (clientGroup) clientGroup.existingCount += 1;
      if (shopGroup) shopGroup.existingCount += 1;
      duplicates.push({
        name: entry.name,
        clientName: clientBucket.clientName,
        shopName: shopBucket.shopName,
        reason: existsInTarget ? 'existing' : 'duplicate_in_text',
      });
      continue;
    }

    const targetMergedCatalog = getMergedCatalogForBucket(clientBucket);
    const mergedMatch = targetMergedCatalog.find((m) => sameNameDeAT(m.name, entry.name));
    const baseMatch = !mergedMatch
      ? baseCatalog.find((b) => sameNameDeAT(b.name, entry.name))
      : null;
    const catalogMatch = mergedMatch || baseMatch || null;

    const baseOrDetectedCategory =
      catalogMatch?.category ||
      detectCategory(entry.name, appState.learnedCategories || {}, entry.note, entry.unit);
    const isDagFeinkost =
      entry.unit === 'dag' && isDeliDagCategory(baseOrDetectedCategory);
    const category =
      hasServiceCounterSignal(entry.name, entry.note) || isDagFeinkost
        ? 'service_counter'
        : baseOrDetectedCategory;

    const isSelectionTarget =
      resolvedTarget === 'shop_selection' || resolvedTarget === 'client_selection';
    const reuseCatalogId =
      isSelectionTarget && catalogMatch
        ? getCatalogItemId(catalogMatch)
        : null;

    if (isSelectionTarget) {
      if (reuseCatalogId) {
        reusedCatalogCount += 1;
      } else {
        newCatalogCount += 1;
      }
    } else if (
      resolvedTarget === 'base_catalog' ||
      resolvedTarget === 'legacy_client_catalog'
    ) {
      newCatalogCount += 1;
    }

    if (clientGroup) clientGroup.newCount += 1;
    if (shopGroup) shopGroup.newCount += 1;

    toImport.push({
      name: catalogMatch ? catalogMatch.name : entry.name,
      qty: entry.qty,
      unit:
        entry.unit ||
        (resolvedTarget === 'shopping_list' && mergedMatch ? mergedMatch.unit : ''),
      note:
        entry.note ||
        (resolvedTarget === 'shopping_list' && mergedMatch ? mergedMatch.note : ''),
      category,
      reuseCatalogId,
      catalogRef:
        resolvedTarget === 'shopping_list' && mergedMatch
          ? { baseId: mergedMatch.baseId, clientItemId: mergedMatch.clientItemId }
          : null,
      targetClientKey: clientBucket.key,
      targetClientId: clientBucket.clientId,
      targetClientName: clientBucket.clientName,
      isNewClient: clientBucket.isNewClient,
      hasExplicitClient: clientBucket.hasExplicitClient,
      targetShopKey: shopBucket.key,
      targetShopId: shopBucket.shopId,
      targetShopName: shopBucket.shopName,
      isNewShop: shopBucket.isNewShop,
      hasExplicitShop: shopBucket.hasExplicitShop,
    });
  }

  const resolvedShopNotes = [];
  if (supportsShopNotes && effectiveRawShopNotes.length > 0) {
    for (const rawNote of effectiveRawShopNotes) {
      const clientBucket = resolveClientBucketForBulk(
        appState,
        fallbackClient,
        rawNote.clientName
      );
      const shopBucket = resolveShopBucketForBulk(
        clientBucket,
        resolvedShopId,
        rawNote.shopName
      );
      ensureClientGroup(clientBucket);
      if (!shopGroupsMap.has(shopBucket.key)) {
        shopGroupsMap.set(shopBucket.key, {
          key: shopBucket.key,
          clientKey: clientBucket.key,
          clientName: clientBucket.clientName,
          shopId: shopBucket.shopId,
          shopName: shopBucket.shopName,
          isNewShop: shopBucket.isNewShop,
          hasExplicitShop: shopBucket.hasExplicitShop,
          newCount: 0,
          existingCount: 0,
        });
      }
      resolvedShopNotes.push({
        text: rawNote.text,
        targetClientKey: clientBucket.key,
        targetClientId: clientBucket.clientId,
        targetClientName: clientBucket.clientName,
        hasExplicitClient: clientBucket.hasExplicitClient,
        targetShopKey: shopBucket.key,
        targetShopId: shopBucket.shopId,
        targetShopName: shopBucket.shopName,
        isNewShop: shopBucket.isNewShop,
        hasExplicitShop: shopBucket.hasExplicitShop,
      });
    }
  }

  const clientGroups = supportsSections ? Array.from(clientGroupsMap.values()) : [];
  const newClientNames = clientGroups
    .filter((g) => g.isNewClient)
    .map((g) => g.clientName);

  const shopGroups = supportsSections ? Array.from(shopGroupsMap.values()) : [];
  const newShopNames = [];
  for (const g of shopGroups) {
    const hasNotesForGroup = resolvedShopNotes.some((n) => n.targetShopKey === g.key);
    if (g.isNewShop && (g.newCount > 0 || hasNotesForGroup) && !newShopNames.includes(g.shopName)) {
      newShopNames.push(g.shopName);
    }
  }

  return {
    target: resolvedTarget,
    toImport,
    duplicates,
    newCount: toImport.length,
    existingCount: duplicates.length,
    reusedCatalogCount,
    newCatalogCount,
    hasClientSections,
    clientGroups,
    newClientNames,
    hasShopSections,
    shopGroups,
    newShopNames,
    shopNotes: resolvedShopNotes,
  };
}

export function applyBulkImport(
  appState,
  rawText,
  target = 'shopping_list',
  clientId = appState?.activeClientId,
  shopId
) {
  const resolvedTarget = normalizeBulkTarget(target);
  if (!appState || !clientId) {
    return {
      importedCount: 0,
      skippedCount: 0,
      newCatalogCount: 0,
      reusedCatalogCount: 0,
      target: resolvedTarget,
      hasClientSections: false,
      affectedClientCount: 0,
      createdClients: [],
      hasShopSections: false,
      affectedShopCount: 0,
      createdShops: [],
      snapshot: null,
    };
  }

  const fallbackClient =
    (appState.clients || []).find((c) => c.id === clientId) || appState.clients?.[0];
  const resolvedClientId = fallbackClient?.id || clientId;
  const targetShop =
    shopId ||
    fallbackClient?.activeShopId ||
    fallbackClient?.shops?.[0]?.id ||
    DEFAULT_SHOP_ID;

  const analysis = analyzeBulkImport(
    rawText,
    appState,
    resolvedTarget,
    resolvedClientId,
    targetShop
  );
  if (
    analysis.toImport.length === 0 &&
    analysis.newClientNames.length === 0 &&
    (analysis.shopNotes || []).length === 0
  ) {
    return {
      importedCount: 0,
      skippedCount: analysis.existingCount,
      newCatalogCount: 0,
      reusedCatalogCount: 0,
      target: resolvedTarget,
      hasClientSections: analysis.hasClientSections,
      affectedClientCount: 0,
      createdClients: [],
      hasShopSections: analysis.hasShopSections,
      affectedShopCount: 0,
      createdShops: [],
      snapshot: null,
    };
  }

  const snapshot = {
    activeClientId: appState.activeClientId,
    baseCatalog: cloneDeep(appState.baseCatalog),
    clientCatalog: cloneDeep(appState.clientCatalog),
    shoppingLists: cloneDeep(appState.shoppingLists),
    clients: cloneDeep(appState.clients),
  };

  const now = Date.now();
  const createdClientIdByKey = new Map();
  const createdClients = [];
  const affectedClientIds = new Set();
  let firstImportedClientId = null;

  if (analysis.hasClientSections) {
    if (!Array.isArray(appState.clients)) appState.clients = [];
    if (!appState.shoppingLists || typeof appState.shoppingLists !== 'object') {
      appState.shoppingLists = {};
    }
    for (const cGroup of analysis.clientGroups) {
      if (!cGroup.isNewClient) continue;
      const cleanName = String(cGroup.clientName || '').trim().slice(0, 40).trim();
      if (!cleanName) continue;
      const color = CLIENT_COLORS[appState.clients.length % CLIENT_COLORS.length];
      const newClient = {
        id: createId('client'),
        name: cleanName,
        color,
        shops: createDefaultShops(),
        activeShopId: DEFAULT_SHOP_ID,
        selectionIds: [],
        createdAt: now,
      };
      appState.clients.push(newClient);
      appState.shoppingLists[newClient.id] = [];
      createdClientIdByKey.set(cGroup.key, newClient.id);
      createdClients.push(cleanName);
      affectedClientIds.add(newClient.id);
      if (!firstImportedClientId) firstImportedClientId = newClient.id;
    }
  }

  function resolveEffectiveClientObj(clientKey, explicitClientId) {
    const id = explicitClientId || createdClientIdByKey.get(clientKey) || resolvedClientId;
    return (appState.clients || []).find((c) => c.id === id) || fallbackClient;
  }

  const createdShopIdByKey = new Map();
  const createdShops = [];
  const affectedShopIdsByClient = new Map();
  const firstImportedShopIdByClient = new Map();
  const allAffectedShopKeys = new Set();

  function trackShopForClient(effClientId, effShopId) {
    affectedClientIds.add(effClientId);
    if (!firstImportedClientId) firstImportedClientId = effClientId;
    allAffectedShopKeys.add(`${effClientId}::${effShopId}`);
    if (!affectedShopIdsByClient.has(effClientId)) {
      affectedShopIdsByClient.set(effClientId, new Set());
    }
    affectedShopIdsByClient.get(effClientId).add(effShopId);
    if (!firstImportedShopIdByClient.has(effClientId)) {
      firstImportedShopIdByClient.set(effClientId, effShopId);
    }
  }

  if (analysis.hasShopSections) {
    for (const group of analysis.shopGroups) {
      const hasNotesForGroup = (analysis.shopNotes || []).some(
        (n) => n.targetShopKey === group.key
      );
      if (!group.isNewShop || (group.newCount <= 0 && !hasNotesForGroup)) continue;
      const cleanShopName = String(group.shopName || '').trim();
      if (!cleanShopName) continue;
      const ownerClient = resolveEffectiveClientObj(
        group.clientKey,
        appState.clients.find((c) => c.id === group.clientKey)?.id || null
      );
      if (!ownerClient) continue;
      if (!Array.isArray(ownerClient.shops)) {
        ownerClient.shops = createDefaultShops();
      }
      const newShop = {
        id: createId('shop'),
        name: cleanShopName,
        selectionIds: [],
      };
      ownerClient.shops.push(newShop);
      createdShopIdByKey.set(group.key, newShop.id);
      if (!createdShops.includes(cleanShopName)) {
        createdShops.push(cleanShopName);
      }
    }
  }

  function resolveEffectiveShopId(item, ownerClient) {
    return (
      item.targetShopId ||
      createdShopIdByKey.get(item.targetShopKey) ||
      (item.hasExplicitClient
        ? ownerClient?.activeShopId || DEFAULT_SHOP_ID
        : targetShop)
    );
  }

  if (resolvedTarget === 'base_catalog') {
    for (const item of analysis.toImport) {
      appState.baseCatalog.push({
        id: createId('base'),
        name: item.name,
        category: item.category,
        defaultQty: sanitizeQty(item.qty, item.unit),
        unit: normalizeUnit(item.unit),
        note: stripPricesFromNote(item.note),
        createdAt: now,
        updatedAt: now,
      });
    }
  } else if (resolvedTarget === 'legacy_client_catalog') {
    for (const item of analysis.toImport) {
      appState.clientCatalog.push({
        id: createId('cli'),
        clientId: resolvedClientId,
        baseRefId: null,
        name: item.name,
        category: item.category,
        defaultQty: sanitizeQty(item.qty, item.unit),
        unit: normalizeUnit(item.unit),
        note: stripPricesFromNote(item.note),
        hidden: false,
        updatedAt: now,
      });
    }
  } else if (
    resolvedTarget === 'shop_selection' ||
    resolvedTarget === 'client_selection'
  ) {
    for (const item of analysis.toImport) {
      const ownerClient = resolveEffectiveClientObj(
        item.targetClientKey,
        item.targetClientId
      );
      const effClientId = ownerClient?.id || resolvedClientId;
      const itemShopId = resolveEffectiveShopId(item, ownerClient);
      const selectionShopId =
        item.hasExplicitShop || resolvedTarget === 'shop_selection'
          ? itemShopId
          : DEFAULT_SHOP_ID;
      trackShopForClient(effClientId, selectionShopId);

      let catalogId = item.reuseCatalogId;
      if (!catalogId) {
        const alreadyCreated = appState.baseCatalog.find((b) =>
          sameNameDeAT(b.name, item.name)
        );
        if (alreadyCreated) {
          catalogId = alreadyCreated.id;
        } else {
          const created = {
            id: createId('base'),
            name: item.name,
            category: item.category,
            defaultQty: sanitizeQty(item.qty, item.unit),
            unit: normalizeUnit(item.unit),
            note: stripPricesFromNote(item.note),
            createdAt: now,
            updatedAt: now,
          };
          appState.baseCatalog.push(created);
          catalogId = created.id;
        }
      }
      applyAddToSelection(appState, catalogId, effClientId, selectionShopId);
    }
  } else {
    // 'shopping_list': übernimmt Artikel automatisch in Katalog & Ziel-Auswahlliste (v10)
    for (const item of analysis.toImport) {
      const ownerClient = resolveEffectiveClientObj(
        item.targetClientKey,
        item.targetClientId
      );
      const effClientId = ownerClient?.id || resolvedClientId;
      const itemShopId = resolveEffectiveShopId(item, ownerClient);
      trackShopForClient(effClientId, itemShopId);

      if (!Array.isArray(appState.shoppingLists[effClientId])) {
        appState.shoppingLists[effClientId] = [];
      }
      const list = appState.shoppingLists[effClientId];
      const sel = ensureItemInSelection(appState, effClientId, itemShopId, item);
      applyAddListItem(
        list,
        {
          shopId: itemShopId,
          name: item.name,
          qty: item.qty,
          unit: item.unit,
          note: item.note,
          category: item.category,
          catalogRef: item.catalogRef || sel?.catalogRef || null,
        },
        appState.learnedCategories
      );
    }

    // Geschäfts-Hinweise (! ...) direkt ans Ziel-Geschäft heften (v41)
    for (const noteEntry of analysis.shopNotes || []) {
      const ownerClient = resolveEffectiveClientObj(
        noteEntry.targetClientKey,
        noteEntry.targetClientId
      );
      if (!ownerClient) continue;
      const noteShopId = resolveEffectiveShopId(noteEntry, ownerClient);
      trackShopForClient(ownerClient.id, noteShopId);
      const shopObj = (ownerClient.shops || []).find((s) => s.id === noteShopId);
      if (!shopObj) continue;
      const existing = typeof shopObj.note === 'string' ? shopObj.note.trim() : '';
      const incoming = String(noteEntry.text || '').trim();
      if (!incoming) continue;
      if (!existing) {
        shopObj.note = incoming;
      } else if (
        !existing.toLocaleLowerCase('de-AT').includes(incoming.toLocaleLowerCase('de-AT'))
      ) {
        shopObj.note = `${existing} · ${incoming}`.slice(0, 180);
      }
    }
  }

  // Aktives Geschäft für betroffene Personen auf erstes befülltes Geschäft stellen, falls das bisherige leer blieb
  for (const [effClientId, shopIdSet] of affectedShopIdsByClient.entries()) {
    const cObj = (appState.clients || []).find((c) => c.id === effClientId);
    const firstShop = firstImportedShopIdByClient.get(effClientId);
    if (cObj && firstShop && !shopIdSet.has(cObj.activeShopId)) {
      cObj.activeShopId = firstShop;
    }
  }

  // Wenn explizit eine andere Person am Zettel stand (@ Person), direkt zu dieser Person wechseln
  if (
    analysis.hasClientSections &&
    firstImportedClientId &&
    !affectedClientIds.has(appState.activeClientId)
  ) {
    appState.activeClientId = firstImportedClientId;
  }

  return {
    importedCount: analysis.toImport.length,
    shopNoteCount: (analysis.shopNotes || []).length,
    skippedCount: analysis.existingCount,
    newCatalogCount: analysis.newCatalogCount,
    reusedCatalogCount: analysis.reusedCatalogCount,
    target: resolvedTarget,
    hasClientSections: analysis.hasClientSections,
    affectedClientCount: affectedClientIds.size,
    createdClients,
    hasShopSections: analysis.hasShopSections,
    affectedShopCount: allAffectedShopKeys.size,
    createdShops,
    snapshot,
  };
}

export function importBulkEntries(
  rawText,
  target = 'shopping_list',
  clientId = state?.activeClientId,
  shopId = getActiveShop(clientId)?.id
) {
  const result = applyBulkImport(state, rawText, target, clientId, shopId);
  if (
    result.importedCount > 0 ||
    result.createdClients.length > 0 ||
    (result.shopNoteCount || 0) > 0
  ) {
    commit();
  }
  return result;
}

/**
 * Liefert die sofortige Auswahlliste für das Fokus-Popover beim Antippen von
 * „+ Artikel hinzufügen…“ (v36):
 * - Aktives benanntes Geschäft, sofern es Einträge hat
 * - sonst Klienten-Auswahlliste, sofern vorhanden
 * - sonst Gesamtkatalog
 * Immer stabil alphabetisch (de-AT) sortiert, damit Artikel beim Mehrfach-Tap nicht springen.
 */
export function getInstantSuggestionsForShop(
  appState,
  clientId = appState?.activeClientId,
  shopId = undefined
) {
  if (!appState || !Array.isArray(appState.clients) || appState.clients.length === 0) {
    return { scope: 'all', scopeLabel: 'Auswahlliste', items: [] };
  }
  const client =
    appState.clients.find((c) => c.id === clientId) || appState.clients[0];
  const resolvedShopId = shopId || client.activeShopId || DEFAULT_SHOP_ID;
  const shop =
    (client.shops || []).find((s) => s.id === resolvedShopId) ||
    (client.shops || [])[0] || { id: DEFAULT_SHOP_ID, name: DEFAULT_SHOP_NAME };

  if (shop.id !== DEFAULT_SHOP_ID) {
    const shopItems = filterCatalogByScope(appState, client.id, shop.id, 'shop');
    if (shopItems.length > 0) {
      return {
        scope: 'shop',
        scopeLabel: shop.name,
        items: shopItems.sort((a, b) => compareDeAT(a.name, b.name)),
      };
    }
  }

  const clientItems = filterCatalogByScope(appState, client.id, shop.id, 'client');
  if (clientItems.length > 0) {
    return {
      scope: 'client',
      scopeLabel: client.name,
      items: clientItems.sort((a, b) => compareDeAT(a.name, b.name)),
    };
  }

  return {
    scope: 'all',
    scopeLabel: 'Katalog',
    items: mergeCatalogForClient(appState, client.id).sort((a, b) => compareDeAT(a.name, b.name)),
  };
}

/**
 * Wendet im Hintergrund ermittelte KI-Kategorien (für bisherige „Sonstiges“-Artikel)
 * atomar an: lernt sie dauerhaft in learnedCategories und aktualisiert offene Listen-
 * sowie Grund-/Klientenkatalog-Einträge, die bisher auf 'other' standen (v36).
 */
export function applyLearnedCategoryUpdates(appState, categoryByName) {
  if (!appState || !categoryByName || typeof categoryByName !== 'object') {
    return { updatedCount: 0 };
  }
  const normalizedUpdates = new Map();
  for (const [rawName, rawCat] of Object.entries(categoryByName)) {
    const key = normalizeItemName(rawName);
    if (!key || !isValidCategory(rawCat) || rawCat === 'other') continue;
    normalizedUpdates.set(key, rawCat);
  }
  if (normalizedUpdates.size === 0) return { updatedCount: 0 };

  if (!appState.learnedCategories || typeof appState.learnedCategories !== 'object') {
    appState.learnedCategories = {};
  }

  let updatedCount = 0;
  for (const [key, cat] of normalizedUpdates.entries()) {
    if (!isValidCategory(appState.learnedCategories[key])) {
      appState.learnedCategories[key] = cat;
      updatedCount += 1;
    }
  }

  const now = Date.now();
  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || item.category !== 'other') continue;
      const key = normalizeItemName(item.name);
      const nextCat = normalizedUpdates.get(key);
      if (nextCat) {
        item.category = nextCat;
        item.updatedAt = now;
        updatedCount += 1;
      }
    }
  }

  for (const baseItem of appState.baseCatalog || []) {
    if (!baseItem || baseItem.category !== 'other') continue;
    const key = normalizeItemName(baseItem.name);
    const nextCat = normalizedUpdates.get(key);
    if (nextCat) {
      baseItem.category = nextCat;
      baseItem.updatedAt = now;
      updatedCount += 1;
    }
  }

  for (const cliItem of appState.clientCatalog || []) {
    if (!cliItem || cliItem.category !== 'other') continue;
    const key = normalizeItemName(cliItem.name);
    const nextCat = normalizedUpdates.get(key);
    if (nextCat) {
      cliItem.category = nextCat;
      cliItem.updatedAt = now;
      updatedCount += 1;
    }
  }

  return { updatedCount };
}

export function applyAiCategoryUpdates(categoryByName) {
  const res = applyLearnedCategoryUpdates(state, categoryByName);
  if (res.updatedCount > 0) {
    commit({ preserveUndo: true });
  }
  return res;
}

/**
 * Legt per Sprachbefehl genannte Person und/oder Geschäft (falls noch nicht vorhanden) an
 * und schaltet direkt auf dieses Ziel um — inkl. Snapshot für 4,5-s-Undo (v42).
 */
export function applyEnsureAndSelectVoiceTarget(appState, clientName = null, shopName = null) {
  if (!appState || !Array.isArray(appState.clients) || appState.clients.length === 0) {
    return null;
  }

  const snapshot = {
    baseCatalog: cloneDeep(appState.baseCatalog || []),
    clientCatalog: cloneDeep(appState.clientCatalog || []),
    shoppingLists: cloneDeep(appState.shoppingLists || {}),
    clients: cloneDeep(appState.clients || []),
    activeClientId: appState.activeClientId,
  };

  let createdClient = false;
  let createdShop = false;
  const now = Date.now();

  const cleanClient = typeof clientName === 'string'
    ? clientName.replace(/\s+/g, ' ').trim().slice(0, 40).trim()
    : '';
  const cleanShop = typeof shopName === 'string'
    ? shopName.replace(/\s+/g, ' ').trim().slice(0, 40).trim()
    : '';

  let targetClient =
    appState.clients.find((c) => c.id === appState.activeClientId) || appState.clients[0];

  if (cleanClient) {
    const existingClient = appState.clients.find((c) => sameNameDeAT(c.name, cleanClient));
    if (existingClient) {
      targetClient = existingClient;
    } else {
      const nextColor =
        CLIENT_COLORS[appState.clients.length % CLIENT_COLORS.length] || CLIENT_COLORS[0];
      targetClient = {
        id: createId('client'),
        name: cleanClient,
        color: nextColor,
        shops: createDefaultShops(),
        activeShopId: DEFAULT_SHOP_ID,
        selectionIds: [],
        createdAt: now,
      };
      appState.clients.push(targetClient);
      appState.shoppingLists[targetClient.id] = [];
      createdClient = true;
    }
    appState.activeClientId = targetClient.id;
  }

  if (!Array.isArray(targetClient.shops) || targetClient.shops.length === 0) {
    targetClient.shops = createDefaultShops();
  }

  let targetShop =
    targetClient.shops.find((s) => s.id === targetClient.activeShopId) ||
    targetClient.shops[0];

  if (cleanShop) {
    const existingShop = targetClient.shops.find((s) => sameNameDeAT(s.name, cleanShop));
    if (existingShop) {
      targetShop = existingShop;
    } else {
      targetShop = {
        id: createId('shop'),
        name: cleanShop,
        selectionIds: [],
      };
      targetClient.shops.push(targetShop);
      createdShop = true;
    }
    targetClient.activeShopId = targetShop.id;
  }

  return {
    client: targetClient,
    shop: targetShop,
    createdClient,
    createdShop,
    hasExplicitShop: Boolean(cleanShop),
    snapshot,
  };
}

export function ensureAndSelectVoiceTarget(clientName = null, shopName = null) {
  const res = applyEnsureAndSelectVoiceTarget(state, clientName, shopName);
  if (res) {
    commit();
  }
  return res;
}
