/**
 * Einstiegspunkt & App-Controller (Meilenstein 1: Fundament & Daten-Core).
 * Verbindet IndexedDB-Store, Kategorien-Engine und DOM-UI.
 */

import * as store from './store.js';
import {
  createUI,
  createWakeLockController,
  createOverlayHistoryController,
} from './ui.js';
import { createPhotoViewer, preparePhotoBlob } from './photoViewer.js';
import { normalizeItemName } from './categories.js';

const viewState = {
  activeTab: 'home', // 'home' | 'list' | 'catalog'
  searchQuery: '',
  catalogCategory: 'all',
  catalogScope: 'all', // 'shop' | 'client' | 'all'
  selectionPickMode: false,
  selectionPickTarget: null, // 'shop' | 'client' | null
  suggestionsOpen: false,
  photoCountsByKey: {},
  wakeLockSupported: false,
};

async function syncPhotoCounts() {
  try {
    viewState.photoCountsByKey = await store.getAllScanPhotoCounts();
  } catch (err) {
    console.warn('Foto-Zähler konnten nicht aktualisiert werden:', err);
  }
  renderApp();
}

let ui = null;
let photoViewer = null;
let photoFileInput = null;
let backupFileInput = null;
let catalogSearchTimer = null;
let lastPersistErrorToastAt = 0;
let wakeLockController = null;
let overlayHistory = null;

function cancelCatalogSearchDebounce() {
  if (catalogSearchTimer) {
    clearTimeout(catalogSearchTimer);
    catalogSearchTimer = null;
  }
}

function resetSelectionPickMode() {
  if (!viewState.selectionPickMode) return;
  store.exitSelectionPickState(viewState, store.getActiveShop()?.id, {
    keepTargetScope: false,
  });
  overlayHistory?.sync();
}

function syncCatalogScopeFallback() {
  const state = store.getState();
  if (!state) return;
  const activeShop = store.getActiveShop(state.activeClientId);
  viewState.catalogScope = store.resolveDefaultCatalogScope(
    state,
    state.activeClientId,
    activeShop?.id
  );
}

function renderApp() {
  cancelCatalogSearchDebounce();
  const state = store.getState();
  if (!state || !ui) return;
  ui.render(state, viewState);
}

function renderSearchOnly() {
  const state = store.getState();
  if (!state || !ui) return;
  ui.renderSearchOnly(state, viewState);
}

function handleAddResultFeedback(result) {
  if (!result) return;
  if (result.action === 'reactivated') {
    const qtyLabel = store.formatQty(result.item.qty, result.item.unit);
    ui.showSnackbar(`„${result.item.name}“ wieder auf Offen (${qtyLabel}) gesetzt`, {
      durationMs: 2600,
    });
  } else if (result.action === 'incremented') {
    const qtyLabel = store.formatQty(result.item.qty, result.item.unit);
    ui.showSnackbar(`„${result.item.name}“ auf ${qtyLabel} erhöht`, {
      durationMs: 2200,
    });
  }
}

const actions = {
  onSwitchTab(tab) {
    if (viewState.activeTab === tab) return;
    if (tab !== 'home') {
      ui?.closeHomeFilter?.();
    }
    cancelCatalogSearchDebounce();
    resetSelectionPickMode();
    viewState.activeTab = tab;
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onToggleHomeClientVisibility(clientId) {
    store.toggleHomeClientVisibility(clientId);
  },

  onApplyHomeFilterPreset(preset) {
    store.applyHomeClientFilterPreset(preset, viewState.photoCountsByKey);
  },

  onOpenShopFromHome(clientId, shopId) {
    cancelCatalogSearchDebounce();
    photoViewer?.close();
    resetSelectionPickMode();
    const state = store.getState();
    if (clientId && state && clientId !== state.activeClientId) {
      store.setActiveClient(clientId);
    }
    if (shopId) {
      store.setActiveShop(shopId, clientId || store.getState()?.activeClientId);
    }
    syncCatalogScopeFallback();
    viewState.activeTab = 'list';
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onAddFromCatalogForActiveShop() {
    ui?.closeHomeFilter?.();
    cancelCatalogSearchDebounce();
    resetSelectionPickMode();
    const state = store.getState();
    const activeShop = state ? store.getActiveShop(state.activeClientId) : null;
    viewState.catalogScope = store.resolveCatalogTargetScopeForShop(activeShop?.id);
    viewState.catalogCategory = 'all';
    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    viewState.activeTab = 'catalog';
    renderApp();
  },

  onOpenNewClientFromHome() {
    ui.openClientsSheet(store.getState(), viewState);
  },

  onSearchInput(value) {
    if (viewState.activeTab === 'home') return;
    viewState.searchQuery = value;
    viewState.suggestionsOpen = viewState.activeTab === 'list' && value.trim().length > 0;
    cancelCatalogSearchDebounce();
    if (viewState.activeTab === 'list') {
      renderSearchOnly();
      return;
    }
    ui?.syncSearchControls?.(viewState);
    if (!value.trim()) {
      renderSearchOnly();
      return;
    }
    catalogSearchTimer = setTimeout(() => {
      catalogSearchTimer = null;
      renderSearchOnly();
    }, 80);
  },

  onSearchFocus() {
    if (viewState.activeTab === 'list' && viewState.searchQuery.trim().length > 0) {
      viewState.suggestionsOpen = true;
      renderSearchOnly();
    }
  },

  onCloseSuggestions() {
    if (viewState.activeTab === 'home') return;
    viewState.suggestionsOpen = false;
    renderSearchOnly();
  },

  onQuickSubmit(rawValue) {
    cancelCatalogSearchDebounce();
    const query = String(rawValue ?? '').trim();
    if (!query) return;

    if (viewState.activeTab === 'catalog') {
      const merged = store.getMergedCatalog();
      const normQ = normalizeItemName(query);
      const exact = merged.find((m) => normalizeItemName(m.name) === normQ);
      if (exact) {
        if (viewState.selectionPickMode) {
          actions.onTogglePickSelectionItem(exact);
        } else {
          actions.onToggleCatalogItem(exact);
        }
      } else {
        actions.onOpenNewCatalogItem(query);
      }
      return;
    }

    // Tab Einkaufsliste: Mengen/Einheiten/Notizen parsen, nur über sauberen Namen im Katalog matchen/lernen
    const payload = store.resolveQuickSubmitPayload(query, store.getMergedCatalog());
    if (!payload) return;

    const res = store.addListItem(payload);

    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    renderApp();
    handleAddResultFeedback(res);
  },

  onSelectCatalogSuggestion(catalogItem) {
    const res = store.addListItem({
      name: catalogItem.name,
      qty: catalogItem.defaultQty || 1,
      unit: catalogItem.unit || '',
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

  onToggleCatalogItem(catalogItem) {
    const res = store.toggleCatalogItemInShop(catalogItem);
    if (!res) return;
    if (res.action === 'removed') {
      ui.showSnackbar(`„${res.removed.name}“ von Liste entfernt`, {
        undoLabel: 'Rückgängig',
        durationMs: 4500,
        onUndo: () => store.restoreListSnapshot(res.clientId, res.previousList),
      });
    } else {
      ui.showSnackbar(`„${res.item.name}“ auf Liste`, {
        durationMs: 1800,
      });
    }
  },

  onSelectCatalogCategory(catId) {
    viewState.catalogCategory = catId;
    renderApp();
  },

  onSelectCatalogScope(scope) {
    if (viewState.catalogScope === scope) return;
    viewState.catalogScope = scope;
    renderApp();
  },

  onEnterSelectionPickMode(target) {
    store.enterSelectionPickState(viewState, target, store.getActiveShop()?.id);
    overlayHistory?.sync();
    renderApp();
  },

  onExitSelectionPickMode() {
    store.exitSelectionPickState(viewState, store.getActiveShop()?.id, {
      keepTargetScope: true,
    });
    overlayHistory?.sync();
    renderApp();
  },

  onToggleWakeLock() {
    const current = store.getState()?.settings?.wakeLockEnabled !== false;
    const next = !current;
    store.updateSettings({ wakeLockEnabled: next });
    wakeLockController?.sync();
    ui.showSnackbar(next ? 'Display bleibt an' : 'Display-Wachhalten aus', {
      durationMs: 2000,
    });
  },

  onOverlayStateChange() {
    overlayHistory?.sync();
  },

  onTogglePickSelectionItem(catalogItem) {
    const target = viewState.selectionPickTarget;
    if (!viewState.selectionPickMode || !target) return;
    const res = store.toggleSelectionPickItem(catalogItem, target);
    if (res?.immutableClientOnly) {
      const clientName = store.getActiveClient()?.name || 'Klient';
      ui.showSnackbar(`Eigene Artikel sind immer in „${clientName}“ enthalten`, {
        durationMs: 2200,
      });
    }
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

  onStepQty(itemId, direction) {
    store.stepListItemQty(itemId, direction);
  },

  onOpenQtyUnitSheet(item) {
    ui.openQtyUnitSheet(item);
  },

  onSaveQtyAndUnit(itemId, qty, unit) {
    store.setItemQtyAndUnit(itemId, qty, unit);
  },

  onSelectShop(shopId) {
    photoViewer?.close();
    resetSelectionPickMode();
    store.setActiveShop(shopId);
    syncCatalogScopeFallback();
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onOpenShopsSheet() {
    ui.openShopsSheet(store.getState(), viewState);
  },

  onAddShop(name) {
    const res = store.addShop({ name, switchTo: true });
    if (res?.shop) {
      resetSelectionPickMode();
      syncCatalogScopeFallback();
      renderApp();
      ui.showSnackbar(`Geschäft „${res.shop.name}“ aktiv`, { durationMs: 2000 });
    }
  },

  onRenameShop(shopId, name) {
    store.renameShop(shopId, name);
  },

  onDeleteShop(shopId) {
    const deleted = store.deleteShop(shopId);
    if (deleted) {
      resetSelectionPickMode();
      syncCatalogScopeFallback();
      syncPhotoCounts();
      ui.showSnackbar('Geschäft gelöscht', { durationMs: 2200 });
    }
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
      unit: updated.unit,
      note: updated.note,
      category: updated.category,
      status: updated.status,
    });
    if (updated.saveAsClientOverride && item.catalogRef?.baseId) {
      store.upsertClientOverride(store.getState().activeClientId, item.catalogRef.baseId, {
        name: updated.name,
        category: updated.category,
        defaultQty: updated.qty,
        unit: updated.unit,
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
    result.previousPhotosPromise?.then(() => syncPhotoCounts());
    ui.showSnackbar('Einkaufsliste geleert', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: async () => {
        store.restoreListSnapshot(result.clientId, result.previousList);
        if (result.previousPhotosPromise) {
          const photos = await result.previousPhotosPromise;
          if (photos && photos.length > 0) {
            await store.restoreScanPhotos(photos);
          }
        }
        await syncPhotoCounts();
      },
    });
  },

  onOpenClientsSheet() {
    ui.openClientsSheet(store.getState(), viewState);
  },

  onReorderClients(orderedClientIds) {
    store.reorderClients(orderedClientIds);
  },

  onReorderShops(clientId, orderedShopIds) {
    store.reorderShops(clientId, orderedShopIds);
  },

  onReorderCategories(orderedCategoryIds) {
    store.reorderCategories(orderedCategoryIds);
  },

  onResetCategoryOrder() {
    const changed = store.resetCategoryOrder();
    ui.showSnackbar(
      changed ? 'Auf Standard zurückgesetzt' : 'Bereits auf Standard',
      { durationMs: 2200 }
    );
    return changed;
  },

  onSetGlobalCategoryOrder() {
    const changed = store.setGlobalCategoryOrder();
    ui.showSnackbar(
      changed ? 'Als Standard für alle übernommen' : 'Entspricht bereits dem Standard',
      { durationMs: 2200 }
    );
    return changed;
  },

  onSelectClient(clientId) {
    photoViewer?.close();
    resetSelectionPickMode();
    store.setActiveClient(clientId);
    syncCatalogScopeFallback();
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onAddClient({ name, color }) {
    resetSelectionPickMode();
    store.addClient({ name, color, switchTo: true });
    syncCatalogScopeFallback();
    renderApp();
    ui.showSnackbar(`Klient „${name}“ angelegt`, { durationMs: 2400 });
  },

  onUpdateClient(clientId, { name, color }) {
    store.updateClient(clientId, { name, color });
  },

  onDeleteClient(clientId) {
    const deleted = store.deleteClient(clientId);
    if (deleted) {
      resetSelectionPickMode();
      syncCatalogScopeFallback();
      syncPhotoCounts();
      ui.showSnackbar('Klient gelöscht', { durationMs: 2400 });
    }
  },

  onOpenNewCatalogItem(initialName) {
    ui.openCatalogItemSheet({
      mode: 'new',
      item: null,
      initialName,
      activeClient: store.getActiveClient(),
      activeShop: store.getActiveShop(),
      learnedCategories: store.getState().learnedCategories,
      pickTarget: viewState.selectionPickMode ? viewState.selectionPickTarget : null,
    });
  },

  onOpenCatalogItemEditor(catalogItem, catalogScope = 'all') {
    ui.openCatalogItemSheet({
      mode: 'edit',
      item: catalogItem,
      activeClient: store.getActiveClient(),
      activeShop: store.getActiveShop(),
      learnedCategories: store.getState().learnedCategories,
      catalogScope,
    });
  },

  onRemoveFromShopSelection(catalogItem, clientId, shopId) {
    const res = store.removeItemFromShopSelection(clientId, shopId, catalogItem);
    if (!res) return;
    ui.showSnackbar(`„${catalogItem.name}“ aus „${res.shopName}“ entfernt`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreCatalogSnapshot(res.snapshot),
    });
  },

  onRemoveFromClientSelection(catalogItem, clientId) {
    const res = store.removeItemFromClientSelection(clientId, catalogItem);
    if (!res) return;
    ui.showSnackbar(
      `„${catalogItem.name}“ aus „${res.clientName}“ entfernt (Gesamtkatalog bleibt)`,
      {
        undoLabel: 'Rückgängig',
        durationMs: 4500,
        onUndo: () => store.restoreCatalogSnapshot(res.snapshot),
      }
    );
  },

  onOpenAssignSelectionsSheet(catalogItem) {
    ui.openAssignSelectionsSheet(store.getState(), catalogItem);
  },

  onToggleClientSelection(catalogItem, clientId) {
    return store.toggleClientSelection(catalogItem, clientId);
  },

  onToggleShopSelection(catalogItem, clientId, shopId) {
    return store.toggleShopSelection(catalogItem, clientId, shopId);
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
          unit: payload.unit,
          note: payload.note,
          learn: payload.learn,
        });
        if (created) catalogRef = { baseId: created.id, clientItemId: null };
      } else {
        const created = store.addClientOnlyItem(activeClientId, {
          name: payload.name,
          category: payload.category,
          defaultQty: payload.defaultQty,
          unit: payload.unit,
          note: payload.note,
          learn: payload.learn,
        });
        if (created) catalogRef = { baseId: null, clientItemId: created.id };
      }

      const createdId = catalogRef?.baseId || catalogRef?.clientItemId || null;
      if (payload.alsoAddToSelection && createdId) {
        const targetShopForSelection =
          viewState.selectionPickMode && viewState.selectionPickTarget === 'client'
            ? store.DEFAULT_SHOP_ID
            : store.getActiveShop(activeClientId)?.id;
        store.addToSelection(createdId, activeClientId, targetShopForSelection);
      }

      if (payload.alsoAddToList && catalogRef) {
        store.addListItem({
          name: payload.name,
          qty: payload.defaultQty,
          unit: payload.unit,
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
        unit: payload.unit,
        note: payload.note,
      });
      ui.showSnackbar('Klienten-Override gespeichert', { durationMs: 2200 });
    } else if (payload.scope === 'base' && payload.item?.baseId) {
      store.updateBaseItem(payload.item.baseId, {
        name: payload.name,
        category: payload.category,
        defaultQty: payload.defaultQty,
        unit: payload.unit,
        note: payload.note,
        learn: payload.learn,
      });
      ui.showSnackbar('Grundkatalog aktualisiert', { durationMs: 2200 });
    } else if (payload.item?.clientItemId) {
      store.updateClientOnlyItem(payload.item.clientItemId, {
        name: payload.name,
        category: payload.category,
        defaultQty: payload.defaultQty,
        unit: payload.unit,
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
    const res = store.deleteBaseItem(baseId);
    if (!res) return;
    ui.showSnackbar(`„${res.deletedItem.name}“ aus Katalog gelöscht`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreCatalogSnapshot(res.snapshot),
    });
  },

  onDeleteClientItem(clientItemId) {
    const res = store.deleteClientItem(clientItemId);
    if (!res) return;
    ui.showSnackbar(`„${res.deletedItem.name}“ aus Katalog gelöscht`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreCatalogSnapshot(res.snapshot),
    });
  },

  async onOpenMenuSheet() {
    const info = await store.refreshStorageInfo();
    ui.openMenuSheet(store.getState(), info, viewState);
  },

  onOpenBulkImportSheet() {
    ui.openBulkImportSheet(store.getState(), viewState);
  },

  onPurgeUnusedCatalogItems() {
    const res = store.purgeUnusedBaseCatalogItems();
    if (!res || res.removedCount === 0) return;
    if (viewState.catalogCategory === '__unused__') {
      viewState.catalogCategory = 'all';
    }
    renderApp();
    const label =
      res.removedCount === 1
        ? '1 ungenutzter Artikel entfernt'
        : `${res.removedCount} ungenutzte Artikel entfernt`;
    ui.showSnackbar(label, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        store.restoreCatalogSnapshot(res.snapshot);
        renderApp();
      },
    });
  },

  onResetBaseCatalogToDefault() {
    const res = store.resetBaseCatalogToDefault();
    if (!res) return;
    resetSelectionPickMode();
    syncCatalogScopeFallback();
    renderApp();
    ui.showSnackbar(`Grundkatalog auf Standard zurückgesetzt (${res.count} Artikel)`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        store.restoreCatalogSnapshot(res.snapshot);
        syncCatalogScopeFallback();
        renderApp();
      },
    });
  },

  onClearBaseCatalog() {
    const res = store.clearBaseCatalog();
    if (!res) return;
    resetSelectionPickMode();
    syncCatalogScopeFallback();
    renderApp();
    ui.showSnackbar('Grundkatalog komplett geleert', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        store.restoreCatalogSnapshot(res.snapshot);
        syncCatalogScopeFallback();
        renderApp();
      },
    });
  },

  async onFactoryResetApp() {
    photoViewer?.close();
    try {
      await store.factoryResetApp();
      resetSelectionPickMode();
      viewState.activeTab = 'list';
      viewState.searchQuery = '';
      viewState.catalogCategory = 'all';
      viewState.suggestionsOpen = false;
      syncCatalogScopeFallback();
      await syncPhotoCounts();
      ui.showSnackbar('App auf Werkseinstellungen zurückgesetzt', { durationMs: 3200 });
    } catch (err) {
      console.error('Werkseinstellungen fehlgeschlagen:', err);
      ui.showSnackbar('Zurücksetzen fehlgeschlagen.', { durationMs: 3600 });
    }
  },

  onExportBackup() {
    try {
      const { filename, json } = store.exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      ui.showSnackbar(`Backup „${filename}“ gespeichert`, { durationMs: 2800 });
    } catch (err) {
      console.error('Backup-Export fehlgeschlagen:', err);
      ui.showSnackbar('Backup konnte nicht erstellt werden.', { durationMs: 3200 });
    }
  },

  onTriggerBackupImport() {
    if (!backupFileInput) return;
    backupFileInput.value = '';
    backupFileInput.click();
  },

  async onConfirmBackupImport(validatedState) {
    photoViewer?.close();
    try {
      await store.applyImportedState(validatedState);
      resetSelectionPickMode();
      syncCatalogScopeFallback();
      viewState.searchQuery = '';
      viewState.suggestionsOpen = false;
      await syncPhotoCounts();
      ui.showSnackbar('Backup erfolgreich importiert', { durationMs: 2800 });
    } catch (err) {
      console.error('Backup-Import fehlgeschlagen:', err);
      ui.showSnackbar('Backup konnte nicht gespeichert werden.', { durationMs: 3600 });
    }
  },

  onRunBulkImport(rawText, target) {
    const res = store.importBulkEntries(rawText, target);
    if (!res || res.importedCount === 0) {
      ui.showSnackbar('Keine neuen Artikel zum Importieren gefunden.', {
        durationMs: 2600,
      });
      return;
    }
    const label =
      res.importedCount === 1
        ? '1 Artikel importiert'
        : `${res.importedCount} Artikel importiert`;
    const suffix = res.skippedCount > 0 ? ` (${res.skippedCount} übersprungen)` : '';
    ui.showSnackbar(`${label}${suffix}`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        if (res.snapshot) {
          store.restoreCatalogSnapshot(res.snapshot);
        }
      },
    });
  },

  // Erweiterbarer Kamera-/Foto-Einstieg (M4 dockt hier optional „Mit KI auslesen“ an)
  onCameraClick() {
    const count = store.getPhotoCountForShop();
    if (count > 0) {
      actions.onOpenPhotoViewer();
    } else {
      triggerPhotoPicker();
    }
  },

  async onOpenPhotoViewer(initialIndex = 0) {
    const client = store.getActiveClient();
    const shop = store.getActiveShop();
    if (!client || !shop || !photoViewer) return;
    const photos = await store.getScanPhotosForShop(client.id, shop.id);
    if (photos.length === 0) {
      triggerPhotoPicker();
      return;
    }
    const title =
      shop.id === store.DEFAULT_SHOP_ID
        ? `Zettel · ${client.name}`
        : `${shop.name} · ${client.name}`;
    photoViewer.open({ photos, initialIndex, title });
  },
};

function triggerPhotoPicker() {
  if (!photoFileInput) return;
  photoFileInput.value = '';
  photoFileInput.click();
}

async function handlePhotoFileSelected(file) {
  if (!file) return;
  const client = store.getActiveClient();
  const shop = store.getActiveShop();
  if (!client || !shop) return;

  try {
    const { blob, width, height } = await preparePhotoBlob(file);
    await store.saveScanPhoto({
      clientId: client.id,
      shopId: shop.id,
      blob,
      width,
      height,
    });
    await syncPhotoCounts();
    const photos = await store.getScanPhotosForShop(client.id, shop.id);
    const title =
      shop.id === store.DEFAULT_SHOP_ID
        ? `Zettel · ${client.name}`
        : `${shop.name} · ${client.name}`;

    if (photoViewer.isOpen()) {
      photoViewer.setPhotos(photos, photos.length - 1);
    } else {
      photoViewer.open({ photos, initialIndex: photos.length - 1, title });
    }
  } catch (err) {
    console.error('Foto konnte nicht verarbeitet werden:', err);
    ui.showSnackbar('Foto konnte nicht geladen werden.', { durationMs: 3200 });
  }
}

async function handleBackupFileSelected(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const result = store.parseAndValidateBackup(text);
    if (!result.ok) {
      ui.showSnackbar(result.error || 'Ungültiges Backup.', { durationMs: 4200 });
      return;
    }
    ui.openBackupImportConfirmSheet(result);
  } catch (err) {
    console.error('Backup-Datei konnte nicht gelesen werden:', err);
    ui.showSnackbar('Backup-Datei konnte nicht gelesen werden.', { durationMs: 3600 });
  }
}

function registerServiceWorker() {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    (window.location.protocol !== 'https:' && window.location.protocol !== 'http:')
  ) {
    return;
  }

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  function promptUpdate(waitingWorker) {
    if (!waitingWorker) return;
    ui.showUpdateBanner(() => {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });
  }

  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((registration) => {
      if (registration.waiting) {
        promptUpdate(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            promptUpdate(newWorker);
          }
        });
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          registration.update().catch(() => {});
        }
      });
    })
    .catch((err) => {
      console.warn('Service-Worker-Registrierung fehlgeschlagen:', err);
    });
}

function syncViewportHeight() {
  const vv = window.visualViewport;
  const h = Math.round(vv ? vv.height : window.innerHeight);
  const offsetTop = Math.max(0, Math.round(vv ? vv.offsetTop : 0));
  if (h > 0) {
    document.documentElement.style.setProperty('--app-height', `${h}px`);
  }
  document.documentElement.style.setProperty('--app-offset-top', `${offsetTop}px`);
  window.scrollTo(0, 0);
}

function initViewportSync() {
  syncViewportHeight();
  window.addEventListener('resize', syncViewportHeight);
  window.addEventListener('orientationchange', syncViewportHeight);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewportHeight);
    window.visualViewport.addEventListener('scroll', syncViewportHeight);
  }
}

async function bootstrap() {
  initViewportSync();
  wakeLockController = createWakeLockController({
    isEnabled: () => store.getState()?.settings?.wakeLockEnabled !== false,
  });
  viewState.wakeLockSupported = wakeLockController.supported;

  ui = createUI(actions);
  photoFileInput = document.getElementById('photo-file-input');
  backupFileInput = document.getElementById('backup-file-input');
  photoViewer = createPhotoViewer({
    rootEl: document.getElementById('photo-viewer-root'),
    onUpdateMarkers(photoId, markers) {
      store.updateScanPhotoMarkers(photoId, markers).catch(() => {});
    },
    onRequestAddPhoto() {
      triggerPhotoPicker();
    },
    onOpen() {
      overlayHistory?.sync();
    },
    onClose() {
      overlayHistory?.sync();
    },
    async onDeletePhoto(photoId) {
      const client = store.getActiveClient();
      const shop = store.getActiveShop();
      await store.deleteScanPhoto(photoId);
      await syncPhotoCounts();
      if (!client || !shop) {
        photoViewer.close();
        return;
      }
      const remaining = await store.getScanPhotosForShop(client.id, shop.id);
      if (remaining.length === 0) {
        photoViewer.close();
      } else {
        photoViewer.setPhotos(remaining, Math.max(0, remaining.length - 1));
      }
      ui.showSnackbar('Foto gelöscht', { durationMs: 2200 });
    },
  });

  overlayHistory = createOverlayHistoryController({
    win: window,
    isPhotoViewerOpen: () => Boolean(photoViewer?.isOpen?.()),
    closePhotoViewer: () => photoViewer?.close?.(),
    isSheetOpen: () => Boolean(ui?.isSheetOpen?.()),
    closeSheet: () => ui?.closeSheet?.(),
    isDropdownOpen: () => Boolean(ui?.isHomeFilterOpen?.()),
    closeDropdown: () => ui?.closeHomeFilter?.(),
    isPickModeOpen: () => Boolean(viewState.selectionPickMode),
    closePickMode: () => actions.onExitSelectionPickMode(),
  });

  if (photoFileInput) {
    photoFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      photoFileInput.value = '';
      if (file) {
        handlePhotoFileSelected(file);
      }
    });
  }

  if (backupFileInput) {
    backupFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      backupFileInput.value = '';
      if (file) {
        handleBackupFileSelected(file);
      }
    });
  }

  store.onPersistError((err) => {
    const now = Date.now();
    if (now - lastPersistErrorToastAt < 4000) return;
    lastPersistErrorToastAt = now;
    if (err?.name === 'QuotaExceededError') {
      ui?.showSnackbar(
        'Speicher voll – Änderungen konnten nicht gesichert werden. Bitte alte Foto-Zettel löschen.',
        { durationMs: 5500 }
      );
    } else {
      ui?.showSnackbar('Lokales Speichern fehlgeschlagen.', { durationMs: 4500 });
    }
  });

  store.subscribe(() => {
    viewState.photoCountsByKey = store.getPhotoCountsSnapshot();
    renderApp();
  });
  try {
    await store.init();
    syncCatalogScopeFallback();
    await syncPhotoCounts();
    wakeLockController?.sync();
    if (wakeLockController?.supported) {
      document.addEventListener(
        'pointerdown',
        () => {
          wakeLockController?.sync();
        },
        { once: true, passive: true }
      );
    }
  } catch (err) {
    console.error('Initialisierung fehlgeschlagen:', err);
    ui.showSnackbar('Lokale Datenbank konnte nicht geladen werden.', {
      durationMs: 6000,
    });
  }

  registerServiceWorker();
}

bootstrap();
