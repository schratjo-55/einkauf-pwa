/**
 * Lokaler IndexedDB-Store (einkaufsapp-db v1) und Domänenlogik für
 * Mandanten, Grundkatalog + Klienten-Overrides, Einkaufslisten und Selbstlernen.
 */

import {
  categorizeItem,
  compareDeAT,
  isValidCategory,
  normalizeItemName,
} from './categories.js';

export const DB_NAME = 'einkaufsapp-db';
export const DB_VERSION = 1;
export const STORE_APP_STATE = 'appState';
export const STORE_SCAN_PHOTOS = 'scanPhotos';
export const KEY_ROOT = 'root';
export const KEY_SECRETS = 'secrets';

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

export function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createDefaultState() {
  const defaultClientId = createId('client');
  const now = Date.now();
  return {
    schemaVersion: 1,
    activeClientId: defaultClientId,
    clients: [
      {
        id: defaultClientId,
        name: 'Privat',
        color: CLIENT_COLORS[0],
        createdAt: now,
      },
    ],
    baseCatalog: [],
    clientCatalog: [],
    shoppingLists: {
      [defaultClientId]: [],
    },
    learnedCategories: {},
    settings: {
      wakeLockEnabled: true,
      doneSectionOpen: true,
    },
  };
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
    const defaultQty =
      ov && ov.defaultQty !== null && ov.defaultQty !== undefined
        ? ov.defaultQty
        : base.defaultQty;
    const note = ov && ov.note !== null && ov.note !== undefined ? ov.note : base.note;

    merged.push({
      key: ov ? `override:${base.id}:${ov.id}` : `base:${base.id}`,
      source: ov ? 'override' : 'base',
      baseId: base.id,
      clientItemId: ov ? ov.id : null,
      name,
      category: isValidCategory(category) ? category : 'other',
      defaultQty: Math.max(1, Math.round(defaultQty) || 1),
      note: String(note ?? ''),
      baseItem: base,
      overrideItem: ov,
    });
  }

  for (const cli of clientOnlyItems) {
    merged.push({
      key: `client:${cli.id}`,
      source: 'client',
      baseId: null,
      clientItemId: cli.id,
      name: String(cli.name ?? ''),
      category: isValidCategory(cli.category) ? cli.category : 'other',
      defaultQty: Math.max(1, Math.round(cli.defaultQty) || 1),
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
 * Pure Listen-Logik zum Hinzufügen / Reaktivieren:
 * - Vorhanden als 'done' oder 'out_of_stock' -> Reaktivierung auf 'open' mit qty = 1 (kein Duplikat)
 * - Vorhanden als 'open' -> qty wird erhöht
 * - Nicht vorhanden -> neuer 'open'-Eintrag
 */
export function applyAddListItem(list, payload, learnedCategories = {}) {
  const cleanName = String(payload?.name ?? '').trim();
  if (!cleanName) return null;

  const qtyToAdd = Math.max(1, Math.round(Number(payload.qty)) || 1);
  const cleanNote = String(payload.note ?? '').trim();
  const catalogRef = payload.catalogRef
    ? {
        baseId: payload.catalogRef.baseId ?? null,
        clientItemId: payload.catalogRef.clientItemId ?? null,
      }
    : null;
  const resolvedCategory = isValidCategory(payload.category)
    ? payload.category
    : categorizeItem(cleanName, learnedCategories);

  const normTarget = normalizeItemName(cleanName);
  const existing = list.find((item) => {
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
      existing.qty = payload.reactivateQty !== undefined ? Math.max(1, Math.round(payload.reactivateQty) || 1) : 1;
      existing.name = cleanName;
      if (catalogRef) {
        existing.catalogRef = catalogRef;
        existing.note = cleanNote;
        existing.category = resolvedCategory;
      } else if (cleanNote) {
        existing.note = cleanNote;
      }
      existing.updatedAt = now;
      return { item: existing, action: 'reactivated' };
    }

    existing.qty = Math.max(1, (existing.qty || 1) + qtyToAdd);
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
    catalogRef,
    name: cleanName,
    qty: qtyToAdd,
    note: cleanNote,
    category: resolvedCategory,
    status: 'open',
    addedAt: now,
    updatedAt: now,
  };
  list.push(newItem);
  return { item: newItem, action: 'added' };
}

// --- IndexedDB-Layer ---

let db = null;
let state = null;
let writeQueue = Promise.resolve();
const listeners = new Set();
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
    request.onerror = () => reject(request.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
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

export function deleteScanPhotosForClient(clientId) {
  if (!db || !clientId) return Promise.resolve();
  return new Promise((resolve, reject) => {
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
  });
}

function ensureStateIntegrity(loaded) {
  if (!loaded || typeof loaded !== 'object' || !Array.isArray(loaded.clients) || loaded.clients.length === 0) {
    return createDefaultState();
  }
  const normalized = {
    schemaVersion: loaded.schemaVersion || 1,
    activeClientId: loaded.activeClientId,
    clients: loaded.clients,
    baseCatalog: Array.isArray(loaded.baseCatalog) ? loaded.baseCatalog : [],
    clientCatalog: Array.isArray(loaded.clientCatalog) ? loaded.clientCatalog : [],
    shoppingLists: loaded.shoppingLists && typeof loaded.shoppingLists === 'object' ? loaded.shoppingLists : {},
    learnedCategories:
      loaded.learnedCategories && typeof loaded.learnedCategories === 'object'
        ? loaded.learnedCategories
        : {},
    settings: {
      wakeLockEnabled: loaded.settings?.wakeLockEnabled ?? true,
      doneSectionOpen: loaded.settings?.doneSectionOpen ?? true,
    },
  };

  if (!normalized.clients.some((c) => c.id === normalized.activeClientId)) {
    normalized.activeClientId = normalized.clients[0].id;
  }
  for (const client of normalized.clients) {
    if (!Array.isArray(normalized.shoppingLists[client.id])) {
      normalized.shoppingLists[client.id] = [];
    }
  }
  return normalized;
}

function persistRoot() {
  if (!db || !state) return writeQueue;
  const snapshot = cloneDeep(state);
  writeQueue = writeQueue
    .then(() => idbPut(STORE_APP_STATE, KEY_ROOT, snapshot))
    .catch((err) => {
      console.error('Fehler beim Speichern in IndexedDB:', err);
    });
  return writeQueue;
}

function notify() {
  for (const fn of listeners) {
    try {
      fn(state);
    } catch (err) {
      console.error('Fehler im Store-Subscriber:', err);
    }
  }
}

function commit() {
  persistRoot();
  notify();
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

export async function init() {
  db = await openDatabase();
  const saved = await idbGet(STORE_APP_STATE, KEY_ROOT);
  if (saved) {
    state = ensureStateIntegrity(saved);
  } else {
    state = createDefaultState();
    await idbPut(STORE_APP_STATE, KEY_ROOT, cloneDeep(state));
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

export function getListForClient(clientId = state?.activeClientId) {
  if (!state || !clientId) return [];
  if (!Array.isArray(state.shoppingLists[clientId])) {
    state.shoppingLists[clientId] = [];
  }
  return state.shoppingLists[clientId];
}

export function getActiveList() {
  return getListForClient(state?.activeClientId);
}

// --- Mandanten ---

export function setActiveClient(clientId) {
  if (!state || state.activeClientId === clientId) return;
  if (!state.clients.some((c) => c.id === clientId)) return;
  state.activeClientId = clientId;
  commit();
}

export function addClient({ name, color, switchTo = true }) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;
  const chosenColor = color || CLIENT_COLORS[state.clients.length % CLIENT_COLORS.length];
  const client = {
    id: createId('client'),
    name: cleanName,
    color: chosenColor,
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

export function deleteClient(clientId) {
  if (!state || state.clients.length <= 1) return false;
  const index = state.clients.findIndex((c) => c.id === clientId);
  if (index === -1) return false;

  state.clients.splice(index, 1);
  delete state.shoppingLists[clientId];
  state.clientCatalog = state.clientCatalog.filter((entry) => entry.clientId !== clientId);
  if (state.activeClientId === clientId) {
    state.activeClientId = state.clients[0].id;
  }
  deleteScanPhotosForClient(clientId).catch((err) => {
    console.warn('Scan-Fotos konnten beim Klienten-Löschen nicht entfernt werden:', err);
  });
  commit();
  return true;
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

export function addBaseItem({ name, category, defaultQty = 1, note = '', learn = false }) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;

  const norm = normalizeItemName(cleanName);
  const existing = state.baseCatalog.find((b) => normalizeItemName(b.name) === norm);
  const resolvedCat = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories);
  const cleanNote = String(note ?? '').trim();
  const cleanQty = Math.max(1, Math.round(Number(defaultQty)) || 1);
  const now = Date.now();

  if (existing) {
    existing.name = cleanName;
    existing.category = resolvedCat;
    existing.defaultQty = cleanQty;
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
    note: cleanNote,
    createdAt: now,
    updatedAt: now,
  };
  state.baseCatalog.push(item);
  if (learn) learnCategory(cleanName, resolvedCat);
  commit();
  return item;
}

export function updateBaseItem(baseId, { name, category, defaultQty, note, learn = false }) {
  const item = state.baseCatalog.find((b) => b.id === baseId);
  if (!item) return null;

  const cleanName = String(name ?? item.name).trim();
  if (cleanName) item.name = cleanName;
  if (isValidCategory(category)) {
    const changed = category !== item.category;
    item.category = category;
    if (learn || changed) learnCategory(item.name, category);
  }
  if (defaultQty !== undefined) {
    item.defaultQty = Math.max(1, Math.round(Number(defaultQty)) || 1);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function deleteBaseItem(baseId) {
  const before = state.baseCatalog.length;
  state.baseCatalog = state.baseCatalog.filter((b) => b.id !== baseId);
  if (state.baseCatalog.length === before) return false;
  state.clientCatalog = state.clientCatalog.filter((entry) => entry.baseRefId !== baseId);
  commit();
  return true;
}

export function upsertClientOverride(
  clientId,
  baseRefId,
  { name, category, defaultQty, note, hidden = false }
) {
  const base = state.baseCatalog.find((b) => b.id === baseRefId);
  if (!base) return null;

  const cleanName = name !== undefined && name !== null ? String(name).trim() : base.name;
  const cleanCategory = isValidCategory(category) ? category : base.category;
  const cleanQty =
    defaultQty !== undefined && defaultQty !== null
      ? Math.max(1, Math.round(Number(defaultQty)) || 1)
      : base.defaultQty;
  const cleanNote = note !== undefined && note !== null ? String(note).trim() : base.note;

  const diffName = cleanName && cleanName !== base.name ? cleanName : null;
  const diffCategory = cleanCategory !== base.category ? cleanCategory : null;
  const diffQty = cleanQty !== base.defaultQty ? cleanQty : null;
  // Wichtig: Wenn Basis-Notiz vorhanden ist und Klient sie leert (""), bleibt "" als expliziter Override!
  const diffNote = cleanNote !== base.note ? cleanNote : null;

  const hasAnyOverride =
    Boolean(hidden) ||
    diffName !== null ||
    diffCategory !== null ||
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
  { name, category, defaultQty = 1, note = '', learn = false }
) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;

  const resolvedCat = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories);
  const item = {
    id: createId('cli'),
    clientId,
    baseRefId: null,
    name: cleanName,
    category: resolvedCat,
    defaultQty: Math.max(1, Math.round(Number(defaultQty)) || 1),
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
  { name, category, defaultQty, note, learn = false }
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
  if (defaultQty !== undefined) {
    item.defaultQty = Math.max(1, Math.round(Number(defaultQty)) || 1);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  item.updatedAt = Date.now();
  commit();
  return item;
}

export function deleteClientItem(clientItemId) {
  const before = state.clientCatalog.length;
  state.clientCatalog = state.clientCatalog.filter((entry) => entry.id !== clientItemId);
  if (state.clientCatalog.length === before) return false;
  commit();
  return true;
}

// --- Einkaufsliste ---

export function addListItem(
  {
    name,
    qty = 1,
    note = '',
    category,
    catalogRef = null,
    alsoSaveToCatalog = null,
  },
  clientId = state?.activeClientId
) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName || !clientId) return null;

  let resolvedRef = catalogRef;
  const resolvedCategory = isValidCategory(category)
    ? category
    : categorizeItem(cleanName, state.learnedCategories);

  if (!resolvedRef && alsoSaveToCatalog === 'base') {
    const base = addBaseItem({
      name: cleanName,
      category: resolvedCategory,
      defaultQty: qty,
      note,
    });
    if (base) {
      resolvedRef = { baseId: base.id, clientItemId: null };
    }
  } else if (!resolvedRef && alsoSaveToCatalog === 'client') {
    const cli = addClientOnlyItem(clientId, {
      name: cleanName,
      category: resolvedCategory,
      defaultQty: qty,
      note,
    });
    if (cli) {
      resolvedRef = { baseId: null, clientItemId: cli.id };
    }
  }

  const list = getListForClient(clientId);
  const result = applyAddListItem(
    list,
    {
      name: cleanName,
      qty,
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

export function updateListItem(
  itemId,
  { name, qty, note, category, status },
  clientId = state?.activeClientId
) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;

  let categoryLearned = false;
  const cleanName = String(name ?? item.name).trim();
  if (cleanName) item.name = cleanName;
  if (qty !== undefined) {
    item.qty = Math.max(1, Math.round(Number(qty)) || 1);
  }
  if (note !== undefined) {
    item.note = String(note).trim();
  }
  if (isValidCategory(category)) {
    if (category !== item.category) {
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
  return { item, categoryLearned };
}

export function setItemQty(itemId, newQty, clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const item = list.find((entry) => entry.id === itemId);
  if (!item) return null;
  const clamped = Math.max(1, Math.round(Number(newQty)) || 1);
  if (item.qty === clamped) return item;
  item.qty = clamped;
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

export function restoreListSnapshot(clientId, itemsSnapshot) {
  if (!state || !clientId || !Array.isArray(itemsSnapshot)) return;
  state.shoppingLists[clientId] = cloneDeep(itemsSnapshot);
  commit();
}

export function clearDoneItems(clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const hasDone = list.some((entry) => entry.status === 'done');
  if (!hasDone) return null;

  const previousList = cloneDeep(list);
  state.shoppingLists[clientId] = list.filter((entry) => entry.status !== 'done');
  commit();
  return { previousList, clientId };
}

export function clearShoppingList(clientId = state?.activeClientId) {
  const list = getListForClient(clientId);
  const previousList = cloneDeep(list);
  state.shoppingLists[clientId] = [];
  deleteScanPhotosForClient(clientId).catch((err) => {
    console.warn('Scan-Fotos konnten beim Leeren nicht gelöscht werden:', err);
  });
  commit();
  return { previousList, clientId };
}

export function updateSettings(partial) {
  if (!state || !partial || typeof partial !== 'object') return;
  state.settings = { ...state.settings, ...partial };
  commit();
}
