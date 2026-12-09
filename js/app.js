/**
 * Einstiegspunkt & App-Controller (Meilenstein 1: Fundament & Daten-Core).
 * Verbindet IndexedDB-Store, Kategorien-Engine und DOM-UI.
 */

import * as store from './store.js';
import { createUI } from './ui.js';
import { normalizeItemName } from './categories.js';

const viewState = {
  activeTab: 'list', // 'list' | 'catalog'
  searchQuery: '',
  catalogCategory: 'all',
  suggestionsOpen: false,
};

let ui = null;

function renderApp() {
  const state = store.getState();
  if (!state || !ui) return;
  ui.render(state, viewState);
}

function handleAddResultFeedback(result) {
  if (!result) return;
  if (result.action === 'reactivated') {
    ui.showSnackbar(`„${result.item.name}“ wieder auf Offen (1×) gesetzt`, {
      durationMs: 2800,
    });
  } else if (result.action === 'incremented') {
    ui.showSnackbar(`„${result.item.name}“ auf ${result.item.qty}× erhöht`, {
      durationMs: 2200,
    });
  }
}

const actions = {
  onSwitchTab(tab) {
    if (viewState.activeTab === tab) return;
    viewState.activeTab = tab;
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onSearchInput(value) {
    viewState.searchQuery = value;
    viewState.suggestionsOpen = viewState.activeTab === 'list' && value.trim().length > 0;
    renderApp();
  },

  onSearchFocus() {
    if (viewState.activeTab === 'list' && viewState.searchQuery.trim().length > 0) {
      viewState.suggestionsOpen = true;
      renderApp();
    }
  },

  onCloseSuggestions() {
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onQuickSubmit(rawValue) {
    const query = String(rawValue ?? '').trim();
    if (!query) return;

    if (viewState.activeTab === 'catalog') {
      const merged = store.getMergedCatalog();
      const normQ = normalizeItemName(query);
      const exact = merged.find((m) => normalizeItemName(m.name) === normQ);
      if (exact) {
        const res = store.addListItem({
          name: exact.name,
          qty: exact.defaultQty || 1,
          note: exact.note,
          category: exact.category,
          catalogRef: { baseId: exact.baseId, clientItemId: exact.clientItemId },
        });
        handleAddResultFeedback(res);
      } else {
        actions.onOpenNewCatalogItem(query);
      }
      return;
    }

    // Tab Einkaufsliste: Exakten Katalog-Treffer nutzen (inkl. Klienten-Override) oder neu anlegen
    const merged = store.getMergedCatalog();
    const normQ = normalizeItemName(query);
    const exact = merged.find((m) => normalizeItemName(m.name) === normQ);

    let res;
    if (exact) {
      res = store.addListItem({
        name: exact.name,
        qty: exact.defaultQty || 1,
        note: exact.note,
        category: exact.category,
        catalogRef: { baseId: exact.baseId, clientItemId: exact.clientItemId },
      });
    } else {
      res = store.addListItem({
        name: query,
        qty: 1,
        note: '',
        alsoSaveToCatalog: 'base',
      });
    }

    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    renderApp();
    handleAddResultFeedback(res);
  },

  onSelectCatalogSuggestion(catalogItem) {
    const res = store.addListItem({
      name: catalogItem.name,
      qty: catalogItem.defaultQty || 1,
      note: catalogItem.note,
      category: catalogItem.category,
      catalogRef: {
        baseId: catalogItem.baseId,
        clientItemId: catalogItem.clientItemId,
      },
    });
    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    renderApp();
    handleAddResultFeedback(res);
  },

  onAddFromCatalog(catalogItem) {
    const res = store.addListItem({
      name: catalogItem.name,
      qty: catalogItem.defaultQty || 1,
      note: catalogItem.note,
      category: catalogItem.category,
      catalogRef: {
        baseId: catalogItem.baseId,
        clientItemId: catalogItem.clientItemId,
      },
    });
    if (res?.action === 'added') {
      ui.showSnackbar(`„${res.item.name}“ zur Einkaufsliste hinzugefügt`, {
        durationMs: 2200,
      });
    } else {
      handleAddResultFeedback(res);
    }
  },

  onSelectCatalogCategory(catId) {
    viewState.catalogCategory = catId;
    renderApp();
  },

  onToggleItemCheck(item) {
    const nextStatus = item.status === 'open' ? 'done' : 'open';
    const res = store.setItemStatus(item.id, nextStatus);
    if (!res?.changed) return;
    const msg =
      nextStatus === 'done'
        ? `„${item.name}“ abgehakt`
        : `„${item.name}“ wieder geöffnet`;
    ui.showSnackbar(msg, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(res.clientId, res.previousList),
    });
  },

  onSwipeRight(item) {
    actions.onToggleItemCheck(item);
  },

  onSwipeLeft(item) {
    if (item.status === 'out_of_stock') return;
    const res = store.setItemStatus(item.id, 'out_of_stock');
    if (!res?.changed) return;
    ui.showSnackbar(`„${item.name}“ als ausverkauft markiert`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(res.clientId, res.previousList),
    });
  },

  onChangeQty(itemId, newQty) {
    store.setItemQty(itemId, newQty);
  },

  onToggleDoneSection(isOpen) {
    store.updateSettings({ doneSectionOpen: isOpen });
  },

  onOpenItemDetail(item) {
    ui.openItemDetailSheet(item, store.getActiveClient());
  },

  onSaveListItem(item, updated) {
    const res = store.updateListItem(item.id, {
      name: updated.name,
      qty: updated.qty,
      note: updated.note,
      category: updated.category,
      status: updated.status,
    });
    if (updated.saveAsClientOverride && item.catalogRef?.baseId) {
      store.upsertClientOverride(store.getState().activeClientId, item.catalogRef.baseId, {
        name: updated.name,
        category: updated.category,
        note: updated.note,
      });
      ui.showSnackbar('Artikel & Klienten-Override gespeichert', { durationMs: 2500 });
    } else if (res?.categoryLearned) {
      ui.showSnackbar(`Kategorie für „${updated.name}“ gemerkt`, { durationMs: 2500 });
    }
  },

  onRemoveListItem(item) {
    const result = store.removeListItem(item.id);
    if (!result) return;
    ui.showSnackbar(`„${result.removed.name}“ entfernt`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(result.clientId, result.previousList),
    });
  },

  onClearDoneItems() {
    const result = store.clearDoneItems();
    if (!result) return;
    ui.showSnackbar('Erledigte Artikel entfernt', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(result.clientId, result.previousList),
    });
  },

  onClearShoppingList() {
    const result = store.clearShoppingList();
    if (!result) return;
    ui.showSnackbar('Einkaufsliste geleert', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(result.clientId, result.previousList),
    });
  },

  onOpenClientsSheet() {
    ui.openClientsSheet(store.getState());
  },

  onSelectClient(clientId) {
    store.setActiveClient(clientId);
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onAddClient({ name, color }) {
    store.addClient({ name, color, switchTo: true });
    ui.showSnackbar(`Klient „${name}“ angelegt`, { durationMs: 2400 });
  },

  onUpdateClient(clientId, { name, color }) {
    store.updateClient(clientId, { name, color });
  },

  onDeleteClient(clientId) {
    const deleted = store.deleteClient(clientId);
    if (deleted) {
      ui.showSnackbar('Klient gelöscht', { durationMs: 2400 });
    }
  },

  onOpenNewCatalogItem(initialName) {
    ui.openCatalogItemSheet({
      mode: 'new',
      item: null,
      initialName,
      activeClient: store.getActiveClient(),
      learnedCategories: store.getState().learnedCategories,
    });
  },

  onOpenCatalogItemEditor(catalogItem) {
    ui.openCatalogItemSheet({
      mode: 'edit',
      item: catalogItem,
      activeClient: store.getActiveClient(),
      learnedCategories: store.getState().learnedCategories,
    });
  },

  onSaveCatalogItem(payload) {
    const activeClientId = store.getState().activeClientId;
    if (payload.mode === 'new') {
      let catalogRef = null;
      if (payload.scope === 'base') {
        const created = store.addBaseItem({
          name: payload.name,
          category: payload.category,
          defaultQty: payload.defaultQty,
          note: payload.note,
          learn: payload.learn,
        });
        if (created) catalogRef = { baseId: created.id, clientItemId: null };
      } else {
        const created = store.addClientOnlyItem(activeClientId, {
          name: payload.name,
          category: payload.category,
          defaultQty: payload.defaultQty,
          note: payload.note,
          learn: payload.learn,
        });
        if (created) catalogRef = { baseId: null, clientItemId: created.id };
      }

      if (payload.alsoAddToList && catalogRef) {
        store.addListItem({
          name: payload.name,
          qty: payload.defaultQty,
          note: payload.note,
          category: payload.category,
          catalogRef,
        });
      }
      viewState.searchQuery = '';
      renderApp();
      return;
    }

    // Bearbeiten
    if (payload.scope === 'override' && payload.item?.baseId) {
      store.upsertClientOverride(activeClientId, payload.item.baseId, {
        name: payload.name,
        category: payload.category,
        defaultQty: payload.defaultQty,
        note: payload.note,
      });
      ui.showSnackbar('Klienten-Override gespeichert', { durationMs: 2200 });
    } else if (payload.scope === 'base' && payload.item?.baseId) {
      store.updateBaseItem(payload.item.baseId, {
        name: payload.name,
        category: payload.category,
        defaultQty: payload.defaultQty,
        note: payload.note,
        learn: payload.learn,
      });
      ui.showSnackbar('Grundkatalog aktualisiert', { durationMs: 2200 });
    } else if (payload.item?.clientItemId) {
      store.updateClientOnlyItem(payload.item.clientItemId, {
        name: payload.name,
        category: payload.category,
        defaultQty: payload.defaultQty,
        note: payload.note,
        learn: payload.learn,
      });
      ui.showSnackbar('Klienten-Artikel aktualisiert', { durationMs: 2200 });
    }
  },

  onResetClientOverride(baseId) {
    store.resetClientOverride(store.getState().activeClientId, baseId);
    ui.showSnackbar('Klienten-Override zurückgesetzt', { durationMs: 2200 });
  },

  onDeleteBaseItem(baseId) {
    store.deleteBaseItem(baseId);
    ui.showSnackbar('Aus Grundkatalog gelöscht', { durationMs: 2200 });
  },

  onDeleteClientItem(clientItemId) {
    store.deleteClientItem(clientItemId);
    ui.showSnackbar('Klienten-Artikel gelöscht', { durationMs: 2200 });
  },

  async onOpenMenuSheet() {
    const info = await store.refreshStorageInfo();
    ui.openMenuSheet(store.getState(), info);
  },

  onCameraClick() {
    ui.showSnackbar('Zettel-Scan folgt in Meilenstein 3', { durationMs: 2600 });
  },
};

async function bootstrap() {
  ui = createUI(actions);
  store.subscribe(() => renderApp());
  try {
    await store.init();
  } catch (err) {
    console.error('Initialisierung fehlgeschlagen:', err);
    ui.showSnackbar('Lokale Datenbank konnte nicht geladen werden.', {
      durationMs: 6000,
    });
  }
}

bootstrap();
