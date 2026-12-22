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
import {
  VOICE_MAX_RECORDING_SEC,
  classifyUnknownItemsWithGemini,
  fetchAvailableGeminiModels,
  parseVoiceCommandResult,
  prepareImagesForGemini,
  scanReceiptImages,
  selectAudioMimeType,
  testGeminiConnection,
  transcribeVoiceShoppingAudio,
} from './scanner.js';
import { CATEGORY_MAP, normalizeItemName } from './categories.js';

const viewState = {
  activeTab: 'list', // 'list' | 'catalog'
  searchQuery: '',
  catalogCategory: 'all',
  catalogScope: 'all', // 'shop' | 'client' | 'all'
  selectionPickMode: false,
  selectionPickTarget: null, // 'shop' | 'client' | null
  suggestionsOpen: false,
  photoCountsByKey: {},
  frozenShopOrder: null, // Eingefrorene Geschäfts-Chip-Reihenfolge im Tab list (v23)
  wakeLockSupported: false,
  voiceState: 'idle', // 'idle' | 'recording' | 'processing'
  voiceElapsedSec: 0,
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
let aiScanCameraInput = null;
let aiScanFileInput = null;
let aiScanFileCallback = null;
let backupFileInput = null;
let catalogSearchTimer = null;
let lastPersistErrorToastAt = 0;
let wakeLockController = null;
let overlayHistory = null;

// Sprachbefehl-Recorder-Zustand (v33)
let voiceRecorder = null;
let voiceStream = null;
let voiceChunks = [];
let voiceMimeType = '';
let voiceTimer = null;
let voiceStartedAt = 0;
let voiceAbortController = null;
let voiceCancelRequested = false;

// Stille automatische KI-Nachsortierung für „Sonstiges“-Artikel (v36)
const aiCategorizeAttempted = new Set();
let aiCategorizeInFlight = false;
let aiCategorizeQueued = false;

function collectUncategorizedOtherItems(appState) {
  if (!appState) return [];
  const learned = appState.learnedCategories || {};
  const byKey = new Map();
  for (const list of Object.values(appState.shoppingLists || {})) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || item.category !== 'other' || item.status === 'done') continue;
      const key = normalizeItemName(item.name);
      if (!key || learned[key] || aiCategorizeAttempted.has(key) || byKey.has(key)) continue;
      byKey.set(key, { name: item.name, note: item.note || '' });
    }
  }
  return Array.from(byKey.values());
}

async function runAutoCategorizeOthers() {
  if (aiCategorizeInFlight) {
    aiCategorizeQueued = true;
    return;
  }
  if (!store.hasGeminiApiKey()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const state = store.getState();
  const candidates = collectUncategorizedOtherItems(state);
  if (candidates.length === 0) return;

  for (const c of candidates) {
    aiCategorizeAttempted.add(normalizeItemName(c.name));
  }

  aiCategorizeInFlight = true;
  try {
    const aiCfg = store.getAiSecrets();
    const mapping = await classifyUnknownItemsWithGemini({
      apiKey: aiCfg.geminiApiKey,
      userModel: aiCfg.geminiModel,
      items: candidates,
    });
    if (mapping && Object.keys(mapping).length > 0) {
      store.applyAiCategoryUpdates(mapping);
    }
  } catch {
    // Stiller Hintergrund-Helfer – niemals störende Fehlermeldung
  } finally {
    aiCategorizeInFlight = false;
    if (aiCategorizeQueued) {
      aiCategorizeQueued = false;
      runAutoCategorizeOthers();
    }
  }
}

function scheduleAutoCategorizeOthers() {
  setTimeout(() => {
    runAutoCategorizeOthers();
  }, 120);
}

function cleanupVoiceHardware() {
  if (voiceTimer) {
    clearInterval(voiceTimer);
    voiceTimer = null;
  }
  if (voiceStream) {
    for (const track of voiceStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignorieren
      }
    }
    voiceStream = null;
  }
  voiceRecorder = null;
}

function resetVoiceUiState() {
  viewState.voiceState = 'idle';
  viewState.voiceElapsedSec = 0;
  ui?.syncSearchControls(viewState);
}

function buildVoiceContext() {
  const state = store.getState();
  const activeClient = store.getActiveClient();
  const activeShop = store.getActiveShop();
  const existingClients = (state?.clients || []).map((c) => c.name);
  const shopNamesSet = new Set();
  for (const c of state?.clients || []) {
    for (const s of c.shops || []) {
      if (s.id !== store.DEFAULT_SHOP_ID && s.name) {
        shopNamesSet.add(s.name);
      }
    }
  }
  return {
    existingClients,
    existingShops: Array.from(shopNamesSet),
    activeClientName: activeClient?.name || '',
    activeShopName: activeShop?.name || '',
  };
}

function formatVoiceImportMessage(res) {
  const createdClientCount = Array.isArray(res?.createdClients)
    ? res.createdClients.length
    : 0;
  if (res.importedCount === 0 && createdClientCount > 0) {
    return createdClientCount === 1
      ? `Person „${res.createdClients[0]}“ per Sprache angelegt`
      : `${createdClientCount} Personen per Sprache angelegt`;
  }
  const baseLabel =
    res.importedCount === 1 ? '1 Artikel' : `${res.importedCount} Artikel`;
  const clientSuffix =
    res.hasClientSections && res.affectedClientCount > 1
      ? ` für ${res.affectedClientCount} Personen`
      : '';
  const shopSuffix =
    res.hasShopSections && res.affectedShopCount > 1
      ? ` in ${res.affectedShopCount} Geschäfte`
      : '';
  const extraParts = [];
  if (createdClientCount > 0) {
    extraParts.push(
      createdClientCount === 1
        ? `neue Person: ${res.createdClients[0]}`
        : `${createdClientCount} neue Personen`
    );
  }
  if (Array.isArray(res.createdShops) && res.createdShops.length > 0) {
    extraParts.push(
      res.createdShops.length === 1
        ? `neues Geschäft: ${res.createdShops[0]}`
        : `${res.createdShops.length} neue Geschäfte`
    );
  }
  const extraSuffix = extraParts.length > 0 ? ` (${extraParts.join(', ')})` : '';
  return `${baseLabel}${clientSuffix}${shopSuffix} per Sprache hinzugefügt${extraSuffix}`;
}

async function processRecordedVoiceBlob(audioBlob, mimeType, durationMs) {
  if (!audioBlob || audioBlob.size < 400 || durationMs < 350) {
    resetVoiceUiState();
    ui?.showSnackbar('Aufnahme zu kurz – bitte kurz sprechen.', { durationMs: 2400 });
    return;
  }

  viewState.voiceState = 'processing';
  ui?.syncSearchControls(viewState);

  const aiCfg = store.getAiSecrets();
  voiceAbortController = new AbortController();

  try {
    const result = await transcribeVoiceShoppingAudio({
      apiKey: aiCfg.geminiApiKey,
      model: aiCfg.geminiModel,
      thinkingLevel: aiCfg.geminiThinkingLevel,
      audioBlob,
      mimeType,
      context: buildVoiceContext(),
      signal: voiceAbortController.signal,
    });

    const cmd = parseVoiceCommandResult(result?.text || '');
    if (cmd.kind === 'empty') {
      ui?.showSnackbar('Keinen Sprachbefehl oder Artikel erkannt – bitte deutlich sprechen.', {
        durationMs: 3000,
      });
      return;
    }

    // Sprachbefehl B: Person und/oder Geschäft anlegen bzw. dorthin wechseln (v42)
    if (cmd.kind === 'navigate_or_create') {
      const targetRes = store.ensureAndSelectVoiceTarget(cmd.clientName, cmd.shopName);
      if (!targetRes) return;
      syncCatalogScopeFallback();
      refreshFrozenShopOrder();
      renderApp();
      navigator.vibrate?.(18);

      const parts = [];
      if (targetRes.createdClient) {
        parts.push(`Person „${targetRes.client.name}“ angelegt`);
      }
      if (targetRes.createdShop) {
        parts.push(`Geschäft „${targetRes.shop.name}“ angelegt`);
      }
      const msg =
        parts.length > 0
          ? `${parts.join(' & ')} & ausgewählt`
          : targetRes.hasExplicitShop
            ? `Gewechselt zu ${targetRes.client.name} · ${targetRes.shop.name}`
            : `Gewechselt zu ${targetRes.client.name}`;

      ui?.showSnackbar(msg, {
        undoLabel: targetRes.createdClient || targetRes.createdShop ? 'Rückgängig' : undefined,
        durationMs: targetRes.createdClient || targetRes.createdShop ? 4500 : 2400,
        onUndo:
          targetRes.createdClient || targetRes.createdShop
            ? () => {
                store.restoreCatalogSnapshot(targetRes.snapshot);
                syncCatalogScopeFallback();
                refreshFrozenShopOrder();
                renderApp();
              }
            : undefined,
      });
      return;
    }

    // Sprachbefehl C: Ziel-Person/Geschäft vorbereiten & Scan-Sheet für 1-Tap-Kamera öffnen (v42)
    if (cmd.kind === 'scan_photo') {
      const targetRes = store.ensureAndSelectVoiceTarget(cmd.clientName, cmd.shopName);
      syncCatalogScopeFallback();
      refreshFrozenShopOrder();
      renderApp();
      navigator.vibrate?.(18);

      const activeClient = targetRes?.client || store.getActiveClient();
      const activeShop = targetRes?.shop || store.getActiveShop();
      const targetTitle =
        targetRes?.hasExplicitShop && activeShop && activeShop.id !== store.DEFAULT_SHOP_ID
          ? `Zettel scannen · ${activeClient?.name} / ${activeShop.name}`
          : activeClient
            ? `Zettel scannen · ${activeClient.name}`
            : 'Zettel scannen';
      const createdHints = [];
      if (targetRes?.createdClient) createdHints.push(`Neue Person „${targetRes.client.name}“ angelegt`);
      if (targetRes?.createdShop) createdHints.push(`neues Geschäft „${targetRes.shop.name}“ angelegt`);
      const subtitle =
        createdHints.length > 0
          ? `${createdHints.join(', ')} – jetzt Kamera starten.`
          : 'Ziel ist ausgewählt – einfach auf „Kamera jetzt starten“ tippen.';

      ui?.openCaptureMenuSheet({
        title: targetTitle,
        subtitle,
        defaultKeepPhotos: cmd.keepPhotos,
        voiceTriggered: true,
      });
      return;
    }

    const res = store.importBulkEntries(cmd.bulkText, 'shopping_list');
    const createdClientCount = Array.isArray(res?.createdClients)
      ? res.createdClients.length
      : 0;
    if (
      !res ||
      (res.importedCount === 0 && createdClientCount === 0 && (res.shopNoteCount || 0) === 0)
    ) {
      ui?.showSnackbar('Alle gesprochenen Artikel stehen bereits auf der Liste.', {
        durationMs: 2800,
      });
      return;
    }

    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    renderApp();
    navigator.vibrate?.(18);
    scheduleAutoCategorizeOthers();

    ui?.showSnackbar(formatVoiceImportMessage(res), {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        if (res.snapshot) {
          store.restoreCatalogSnapshot(res.snapshot);
          syncCatalogScopeFallback();
          refreshFrozenShopOrder();
          renderApp();
        }
      },
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      ui?.showSnackbar('Spracheingabe abgebrochen', { durationMs: 2000 });
    } else {
      console.warn('Sprachauswertung fehlgeschlagen:', err);
      ui?.showSnackbar(
        err?.message || 'Spracheingabe konnte nicht ausgewertet werden.',
        { durationMs: 4200 }
      );
    }
  } finally {
    voiceAbortController = null;
    resetVoiceUiState();
  }
}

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

function refreshFrozenShopOrder(forState = store.getState()) {
  if (!forState) {
    viewState.frozenShopOrder = null;
    return;
  }
  const client =
    forState.clients?.find((c) => c.id === forState.activeClientId) || forState.clients?.[0];
  if (!client || !Array.isArray(client.shops)) {
    viewState.frozenShopOrder = null;
    return;
  }
  const badgeCountByShopId = {};
  for (const shop of client.shops) {
    badgeCountByShopId[shop.id] = store.computeShopBadgeCount(
      forState,
      client.id,
      shop.id,
      viewState.photoCountsByKey
    );
  }
  viewState.frozenShopOrder = store
    .getOrderedShopsForBar(client.shops, badgeCountByShopId, 'list')
    .map((s) => s.id);
}

function renderApp() {
  cancelCatalogSearchDebounce();
  const state = store.getState();
  if (!state || !ui) return;
  if (viewState.activeTab !== 'list' && viewState.activeTab !== 'catalog') {
    viewState.activeTab = 'list';
  }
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
    const targetTab = tab === 'catalog' ? 'catalog' : 'list';
    if (viewState.activeTab === targetTab) return;
    cancelCatalogSearchDebounce();
    resetSelectionPickMode();
    viewState.activeTab = targetTab;
    viewState.suggestionsOpen = false;
    overlayHistory?.sync();
    if (targetTab === 'list') {
      refreshFrozenShopOrder();
    }
    renderApp();
  },

  onOpenCatalogAddMenu() {
    ui.openCatalogAddMenuSheet(store.getState(), viewState);
  },

  onSearchInput(value) {
    viewState.searchQuery = value;
    viewState.suggestionsOpen =
      viewState.activeTab === 'list' && viewState.voiceState === 'idle';
    cancelCatalogSearchDebounce();
    if (viewState.activeTab === 'list') {
      renderSearchOnly();
      overlayHistory?.sync();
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
    if (viewState.activeTab === 'list' && viewState.voiceState === 'idle') {
      viewState.suggestionsOpen = true;
      renderSearchOnly();
      overlayHistory?.sync();
    }
  },

  onCloseSuggestions() {
    if (!viewState.suggestionsOpen) return;
    viewState.suggestionsOpen = false;
    renderSearchOnly();
    overlayHistory?.sync();
    if (document.activeElement?.id === 'search-input') {
      document.activeElement.blur();
    }
  },

  onToggleInstantSuggestion(catalogItem) {
    const res = store.toggleCatalogItemInShop(catalogItem);
    if (!res) return;
    refreshFrozenShopOrder();
    navigator.vibrate?.(10);
    if (res.action === 'removed') {
      ui.showSnackbar(`„${res.removed.name}“ von Liste entfernt`, {
        undoLabel: 'Rückgängig',
        durationMs: 4500,
        onUndo: () => store.restoreListSnapshot(res.clientId, res.previousList),
      });
    }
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

    // Direkte Geschäfts-Notiz per „! 3×3 Pickerl 25 %“ (v41)
    const directShopNote = store.parseBulkShopNote(query);
    if (directShopNote) {
      actions.onSetShopNote(directShopNote);
      viewState.searchQuery = '';
      viewState.suggestionsOpen = false;
      overlayHistory?.sync();
      renderApp();
      return;
    }

    // Tab Einkaufsliste: Komma-/Semikolon-Mehrfacheingabe mit Dezimalkomma-Schutz (v23)
    const parts = store.splitQuickInputEntries(query);
    if (parts.length === 0) return;

    if (parts.length === 1) {
      const payload = store.resolveQuickSubmitPayload(parts[0], store.getMergedCatalog());
      if (!payload) return;
      const res = store.addListItem(payload);
      refreshFrozenShopOrder();
      viewState.searchQuery = '';
      viewState.suggestionsOpen = false;
      overlayHistory?.sync();
      renderApp();
      handleAddResultFeedback(res);
      scheduleAutoCategorizeOthers();
      return;
    }

    let addedCount = 0;
    for (const part of parts) {
      const payload = store.resolveQuickSubmitPayload(part, store.getMergedCatalog());
      if (!payload) continue;
      const res = store.addListItem(payload);
      if (res) addedCount += 1;
    }
    refreshFrozenShopOrder();
    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    overlayHistory?.sync();
    renderApp();
    if (addedCount > 0) {
      ui.showSnackbar(
        addedCount === 1 ? '1 Artikel hinzugefügt' : `${addedCount} Artikel hinzugefügt`,
        { durationMs: 2400 }
      );
      scheduleAutoCategorizeOthers();
    }
  },

  onSelectCatalogSuggestion(catalogItem, draft = null) {
    const payload = store.applyDraftToCatalogSuggestion(catalogItem, draft);
    if (!payload) return;
    const res = store.addListItem(payload);
    refreshFrozenShopOrder();
    viewState.searchQuery = '';
    viewState.suggestionsOpen = false;
    renderApp();
    handleAddResultFeedback(res);
  },

  onToggleCatalogItem(catalogItem) {
    const res = store.toggleCatalogItemInShop(catalogItem);
    if (!res) return;
    refreshFrozenShopOrder();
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

  onSetPaperStyle(style) {
    const next = store.normalizePaperStyle(style);
    store.updateSettings({ paperStyle: next });
  },

  onOverlayStateChange() {
    overlayHistory?.sync();
  },

  onTogglePickSelectionItem(catalogItem) {
    const target = viewState.selectionPickTarget;
    if (!viewState.selectionPickMode || !target) return;
    const res = store.toggleSelectionPickItem(catalogItem, target);
    if (res?.immutableClientOnly) {
      const clientName = store.getActiveClient()?.name || 'Person';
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

  onSelectShop(shopId, clientId = undefined) {
    photoViewer?.close();
    resetSelectionPickMode();
    if (clientId && clientId !== store.getState()?.activeClientId) {
      store.setActiveClient(clientId);
    }
    store.setActiveShop(shopId, clientId || store.getState()?.activeClientId);
    syncCatalogScopeFallback();
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onOpenShopsSheet() {
    ui.openShopsSheet(store.getState(), viewState);
  },

  onAddShop(name, clientId = undefined, { switchTo = true } = {}) {
    const targetClientId = clientId || store.getState()?.activeClientId;
    const res = store.addShop({ name, switchTo }, targetClientId);
    if (res?.shop) {
      resetSelectionPickMode();
      syncCatalogScopeFallback();
      refreshFrozenShopOrder();
      renderApp();
      ui.showSnackbar(
        switchTo ? `Geschäft „${res.shop.name}“ aktiv` : `Geschäft „${res.shop.name}“ hinzugefügt`,
        { durationMs: 2000 }
      );
    }
  },

  onRenameShop(shopId, name, clientId = undefined) {
    store.renameShop(shopId, name, clientId || store.getState()?.activeClientId);
  },

  onDeleteShop(shopId, clientId = undefined) {
    const res = store.deleteShopWithUndo(shopId, clientId || store.getState()?.activeClientId);
    if (!res) return;
    resetSelectionPickMode();
    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    res.previousPhotosPromise?.then(() => syncPhotoCounts());
    ui.showSnackbar(`Geschäft „${res.deletedShop.name}“ gelöscht`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: async () => {
        store.restoreManagementSnapshot(res.snapshot);
        if (res.previousPhotosPromise) {
          const photos = await res.previousPhotosPromise;
          if (photos && photos.length > 0) {
            await store.restoreScanPhotos(photos);
          }
        }
        syncCatalogScopeFallback();
        refreshFrozenShopOrder();
        await syncPhotoCounts();
      },
    });
  },

  onToggleDoneSection(isOpen) {
    store.updateSettings({ doneSectionOpen: isOpen });
  },

  onOpenItemDetail(item) {
    ui.openItemDetailSheet(item, store.getActiveClient(), store.getState());
  },

  onToggleItemFeinkost(item) {
    const res = store.toggleListItemFeinkost(item.id);
    if (!res) return;
    const targetLabel = res.movingToFeinkost
      ? 'Feinkost'
      : CATEGORY_MAP[res.nextCategory]?.label || 'Sonstiges';
    ui.showSnackbar(`„${res.item.name}“ → ${targetLabel}`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.restoreListSnapshot(res.clientId, res.previousList),
    });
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
    }

    const currentShopId = item.shopId || store.DEFAULT_SHOP_ID;
    if (updated.shopId && updated.shopId !== currentShopId) {
      const moveRes = store.moveShoppingItemToShop(
        store.getState().activeClientId,
        item.id,
        updated.shopId
      );
      if (moveRes?.moved) {
        refreshFrozenShopOrder();
        renderApp();
        ui.showSnackbar(`Nach „${moveRes.targetShopName}“ verschoben`, {
          undoLabel: 'Rückgängig',
          durationMs: 4500,
          onUndo: () => {
            store.restoreCatalogSnapshot(moveRes.snapshot);
            refreshFrozenShopOrder();
            renderApp();
          },
        });
        return;
      }
    }

    if (updated.saveAsClientOverride && item.catalogRef?.baseId) {
      ui.showSnackbar('Artikel & individuelle Angabe gespeichert', { durationMs: 2500 });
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

  onSetShopNote(noteText) {
    const res = store.setShopNote(noteText);
    if (!res) return;
    ui.showSnackbar(
      res.note ? 'Hinweis am Zettel angeheftet' : 'Hinweis entfernt',
      {
        undoLabel: 'Rückgängig',
        durationMs: 4500,
        onUndo: () => store.setShopNote(res.previousNote, res.clientId, res.shopId),
      }
    );
  },

  onClearShopNote() {
    const res = store.setShopNote('');
    if (!res || !res.previousNote) return;
    ui.showSnackbar('Zettel-Hinweis entfernt', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => store.setShopNote(res.previousNote, res.clientId, res.shopId),
    });
  },

  onClearShoppingList() {
    const result = store.clearShoppingList();
    if (!result) return;
    refreshFrozenShopOrder();
    result.previousPhotosPromise?.then(async () => {
      await syncPhotoCounts();
      refreshFrozenShopOrder();
      renderApp();
    });
    ui.showSnackbar('Einkaufsliste geleert', {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: async () => {
        store.restoreListSnapshot(result.clientId, result.previousList);
        if (result.previousShopNote) {
          store.setShopNote(result.previousShopNote, result.clientId, result.shopId);
        }
        if (result.previousPhotosPromise) {
          const photos = await result.previousPhotosPromise;
          if (photos && photos.length > 0) {
            await store.restoreScanPhotos(photos);
          }
        }
        await syncPhotoCounts();
        refreshFrozenShopOrder();
        renderApp();
      },
    });
  },

  onOpenClientSwitcher() {
    ui.openClientSwitcherSheet(store.getState(), viewState);
  },

  onOpenShopSwitcher() {
    ui.openShopSwitcherSheet(store.getState(), viewState);
  },

  onOpenClientsSheet() {
    ui.openClientsSheet(store.getState(), viewState);
  },

  onReorderClients(orderedClientIds) {
    store.reorderClients(orderedClientIds);
  },

  onReorderShops(clientId, orderedShopIds) {
    store.reorderShops(clientId, orderedShopIds);
    refreshFrozenShopOrder();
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

  onSelectClient(clientId, shopId = null, { switchToList = false } = {}) {
    photoViewer?.close();
    resetSelectionPickMode();
    store.setActiveClient(clientId);
    if (shopId) {
      store.setActiveShop(shopId, clientId);
    } else {
      const state = store.getState();
      const activeShop = store.getActiveShop(clientId);
      const activeBadge = store.computeShopBadgeCount(
        state,
        clientId,
        activeShop?.id,
        viewState.photoCountsByKey
      );
      if (activeBadge === 0) {
        const switcherData = store.buildClientSwitcherData(
          state,
          viewState.photoCountsByKey
        );
        const entry = switcherData.orderedClients.find((e) => e.client.id === clientId);
        if (entry?.firstOpenShopId && entry.firstOpenShopId !== activeShop?.id) {
          store.setActiveShop(entry.firstOpenShopId, clientId);
        }
      }
    }
    if (switchToList) {
      viewState.activeTab = 'list';
    }
    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    viewState.suggestionsOpen = false;
    renderApp();
  },

  onAddClient({ name, color, switchTo = true }) {
    resetSelectionPickMode();
    store.addClient({ name, color, switchTo });
    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    renderApp();
    ui.showSnackbar(`Person „${name}“ angelegt`, { durationMs: 2400 });
  },

  onUpdateClient(clientId, { name, color }) {
    store.updateClient(clientId, { name, color });
  },

  onDeleteClient(clientId) {
    const res = store.deleteClientWithUndo(clientId);
    if (!res) return;
    resetSelectionPickMode();
    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    res.previousPhotosPromise?.then(() => syncPhotoCounts());
    ui.showSnackbar(`Person „${res.deletedClient.name}“ gelöscht`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: async () => {
        store.restoreManagementSnapshot(res.snapshot);
        if (res.previousPhotosPromise) {
          const photos = await res.previousPhotosPromise;
          if (photos && photos.length > 0) {
            await store.restoreScanPhotos(photos);
          }
        }
        syncCatalogScopeFallback();
        refreshFrozenShopOrder();
        await syncPhotoCounts();
      },
    });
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
      state: store.getState(),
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
      state: store.getState(),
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
        refreshFrozenShopOrder();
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
      ui.showSnackbar('Individuelle Angabe gespeichert', { durationMs: 2200 });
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
      ui.showSnackbar('Eigener Artikel aktualisiert', { durationMs: 2200 });
    }
  },

  onResetClientOverride(baseId) {
    store.resetClientOverride(store.getState().activeClientId, baseId);
    ui.showSnackbar('Individuelle Angabe zurückgesetzt', { durationMs: 2200 });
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

  onOpenBulkImportSheet(options = undefined) {
    ui.openBulkImportSheet(store.getState(), viewState, options);
  },

  async onSaveAiSettings(partial) {
    const saved = await store.saveAiSecrets(partial);
    ui.showSnackbar(
      saved.geminiApiKey
        ? 'KI-Zettel-Scan gespeichert'
        : 'Gemini API-Key entfernt',
      { durationMs: 2400 }
    );
  },

  async onFetchGeminiModels(apiKey, { signal } = {}) {
    return fetchAvailableGeminiModels(apiKey, { signal });
  },

  async onTestGeminiConnection({ apiKey, model, thinkingLevel, signal } = {}) {
    return testGeminiConnection({ apiKey, model, thinkingLevel, signal });
  },

  onTriggerAiScanPicker(callback, { source = 'gallery' } = {}) {
    const input = source === 'camera' ? aiScanCameraInput : aiScanFileInput;
    if (!input) return;
    aiScanFileCallback = typeof callback === 'function' ? callback : null;
    input.value = '';
    input.click();
  },

  async onScanPhotosWithGemini(filesOrPhotos, { signal } = {}) {
    const aiCfg = store.getAiSecrets();
    const state = store.getState();
    const activeClient = store.getActiveClient();
    const activeShop = store.getActiveShop();
    const preparedImages = await prepareImagesForGemini(filesOrPhotos);
    const existingClients = (state?.clients || []).map((c) => c.name);
    const shopNamesSet = new Set();
    for (const c of state?.clients || []) {
      for (const s of c.shops || []) {
        if (s.id !== store.DEFAULT_SHOP_ID && s.name) {
          shopNamesSet.add(s.name);
        }
      }
    }
    const scanRes = await scanReceiptImages({
      apiKey: aiCfg.geminiApiKey,
      model: aiCfg.geminiModel,
      thinkingLevel: aiCfg.geminiThinkingLevel,
      images: preparedImages,
      context: {
        existingClients,
        existingShops: Array.from(shopNamesSet),
        activeClientName: activeClient?.name || '',
        activeShopName: activeShop?.name || '',
      },
      signal,
    });
    return {
      ...scanRes,
      preparedImages,
    };
  },

  onStartAiPhotoCapture({ keepPhotos = false, source = 'camera' } = {}) {
    if (!store.hasGeminiApiKey()) {
      ui.showSnackbar('Bitte zuerst deinen Gemini API-Key hinterlegen.', {
        durationMs: 3200,
      });
      ui.openAiSettingsSheet();
      return;
    }
    actions.onTriggerAiScanPicker(
      (files) => {
        if (!files || files.length === 0) return;
        if (source === 'camera') {
          ui.openScanStagingSheet({ initialFiles: files, keepPhotos });
        } else {
          ui.openBulkImportSheet(store.getState(), viewState, {
            autoScanFiles: files,
            keepScannedPhotos: keepPhotos,
          });
        }
      },
      { source }
    );
  },

  onRunStagedAiScan(files, { keepPhotos = false } = {}) {
    if (!Array.isArray(files) || files.length === 0) return;
    ui.openBulkImportSheet(store.getState(), viewState, {
      autoScanFiles: files,
      keepScannedPhotos: keepPhotos,
    });
  },

  onTriggerOfflinePhotoPicker() {
    triggerPhotoPicker();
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
      viewState.activeTab = store.resolveInitialTab(store.getState());
      viewState.searchQuery = '';
      viewState.catalogCategory = 'all';
      viewState.suggestionsOpen = false;
      syncCatalogScopeFallback();
      await syncPhotoCounts();
      refreshFrozenShopOrder();
      renderApp();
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
      viewState.activeTab = store.resolveInitialTab(store.getState());
      syncCatalogScopeFallback();
      viewState.searchQuery = '';
      viewState.suggestionsOpen = false;
      await syncPhotoCounts();
      refreshFrozenShopOrder();
      renderApp();
      ui.showSnackbar('Backup erfolgreich importiert', { durationMs: 2800 });
    } catch (err) {
      console.error('Backup-Import fehlgeschlagen:', err);
      ui.showSnackbar('Backup konnte nicht gespeichert werden.', { durationMs: 3600 });
    }
  },

  async onRunBulkImport(rawText, target, extraOptions = {}) {
    const res = store.importBulkEntries(rawText, target);
    const createdClientCount = Array.isArray(res?.createdClients)
      ? res.createdClients.length
      : 0;
    if (
      !res ||
      (res.importedCount === 0 && createdClientCount === 0 && (res.shopNoteCount || 0) === 0)
    ) {
      ui.showSnackbar('Keine neuen Artikel oder Personen zum Importieren gefunden.', {
        durationMs: 2600,
      });
      return;
    }

    // Optional: Ausgelesene Originalfoto(s) direkt beim Ziel-Klienten & Ziel-Geschäft mit speichern (v34)
    const savedPhotoIds = [];
    if (
      extraOptions?.keepPhotos &&
      Array.isArray(extraOptions.scannedPhotos) &&
      extraOptions.scannedPhotos.length > 0
    ) {
      const targetClientId = store.getState()?.activeClientId;
      const targetShopId = store.getActiveShop(targetClientId)?.id || store.DEFAULT_SHOP_ID;
      for (const img of extraOptions.scannedPhotos) {
        if (!img?.blob) continue;
        try {
          const rec = await store.saveScanPhoto({
            clientId: targetClientId,
            shopId: targetShopId,
            blob: img.blob,
            width: img.width || 1600,
            height: img.height || 1600,
          });
          if (rec?.id) savedPhotoIds.push(rec.id);
        } catch (err) {
          console.warn('Gescanntes Foto konnte nicht gespeichert werden:', err);
        }
      }
      if (savedPhotoIds.length > 0) {
        await syncPhotoCounts();
      }
    }

    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    renderApp();

    let message = '';
    if (res.importedCount === 0 && createdClientCount > 0) {
      message =
        createdClientCount === 1
          ? `Person „${res.createdClients[0]}“ angelegt`
          : `${createdClientCount} neue Personen angelegt`;
    } else {
      const baseLabel =
        res.importedCount === 1 ? '1 Artikel' : `${res.importedCount} Artikel`;
      const clientSuffix =
        res.hasClientSections && res.affectedClientCount > 1
          ? ` für ${res.affectedClientCount} Personen`
          : '';
      const shopSuffix =
        res.hasShopSections && res.affectedShopCount > 1
          ? ` in ${res.affectedShopCount} Geschäfte`
          : '';
      const extraParts = [];
      if (createdClientCount > 0) {
        extraParts.push(
          createdClientCount === 1
            ? `neue Person: ${res.createdClients[0]}`
            : `${createdClientCount} neue Personen`
        );
      }
      if (Array.isArray(res.createdShops) && res.createdShops.length > 0) {
        extraParts.push(
          res.createdShops.length === 1
            ? `neues Geschäft: ${res.createdShops[0]}`
            : `${res.createdShops.length} neue Geschäfte`
        );
      }
      if (savedPhotoIds.length > 0) {
        extraParts.push(
          savedPhotoIds.length === 1 ? '1 Foto gemerkt' : `${savedPhotoIds.length} Fotos gemerkt`
        );
      }
      if (res.skippedCount > 0) {
        extraParts.push(`${res.skippedCount} übersprungen`);
      }
      const extraSuffix = extraParts.length > 0 ? ` (${extraParts.join(', ')})` : '';
      message = `${baseLabel}${clientSuffix}${shopSuffix} importiert${extraSuffix}`;
    }

    ui.showSnackbar(message, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: async () => {
        if (res.snapshot) {
          store.restoreCatalogSnapshot(res.snapshot);
        }
        if (savedPhotoIds.length > 0) {
          for (const pid of savedPhotoIds) {
            await store.deleteScanPhoto(pid).catch(() => {});
          }
          await syncPhotoCounts();
        }
        syncCatalogScopeFallback();
        refreshFrozenShopOrder();
        renderApp();
      },
    });
    scheduleAutoCategorizeOthers();
  },

  onRunBulkClientsImport(rawText) {
    const res = store.importBulkClients(rawText);
    if (!res || res.createdClients.length === 0) {
      ui.showSnackbar('Keine neuen Personen zum Anlegen gefunden.', {
        durationMs: 2600,
      });
      return;
    }
    syncCatalogScopeFallback();
    refreshFrozenShopOrder();
    renderApp();
    const cnt = res.createdClients.length;
    const baseLabel =
      cnt === 1
        ? `Person „${res.createdClients[0]}“ angelegt`
        : `${cnt} Personen angelegt`;
    const skipSuffix =
      res.skippedCount > 0 ? ` (${res.skippedCount} bereits vorhanden)` : '';
    ui.showSnackbar(`${baseLabel}${skipSuffix}`, {
      undoLabel: 'Rückgängig',
      durationMs: 4500,
      onUndo: () => {
        if (res.snapshot) {
          store.restoreCatalogSnapshot(res.snapshot);
          syncCatalogScopeFallback();
          refreshFrozenShopOrder();
          renderApp();
        }
      },
    });
  },

  async onVoiceInputClick() {
    // 1. Laufende Aufnahme stoppen & auswerten
    if (viewState.voiceState === 'recording') {
      if (voiceRecorder && voiceRecorder.state !== 'inactive') {
        try {
          voiceRecorder.stop();
        } catch {
          cleanupVoiceHardware();
          resetVoiceUiState();
        }
      } else {
        cleanupVoiceHardware();
        resetVoiceUiState();
      }
      return;
    }

    // 2. Laufende API-Auswertung abbrechen
    if (viewState.voiceState === 'processing') {
      if (voiceAbortController) {
        voiceAbortController.abort();
      }
      return;
    }

    // 3. Neue Aufnahme starten
    if (!store.hasGeminiApiKey()) {
      ui.showSnackbar('Bitte zuerst deinen Gemini API-Key hinterlegen.', {
        durationMs: 3200,
      });
      ui.openAiSettingsSheet();
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      ui.showSnackbar('Keine Internetverbindung – für Spracheingabe bitte kurz online gehen.', {
        durationMs: 3200,
      });
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      ui.showSnackbar('Mikrofon-Aufnahme wird in diesem Browser nicht unterstützt.', {
        durationMs: 3400,
      });
      return;
    }

    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      ui.showSnackbar(
        denied
          ? 'Mikrofon-Zugriff wurde verweigert – bitte im Browser freigeben.'
          : 'Mikrofon konnte nicht gestartet werden.',
        { durationMs: 3800 }
      );
      cleanupVoiceHardware();
      resetVoiceUiState();
      return;
    }

    try {
      voiceChunks = [];
      voiceCancelRequested = false;
      const preferredMime = selectAudioMimeType(
        typeof MediaRecorder.isTypeSupported === 'function'
          ? (t) => MediaRecorder.isTypeSupported(t)
          : null
      );
      voiceRecorder = preferredMime
        ? new MediaRecorder(voiceStream, { mimeType: preferredMime })
        : new MediaRecorder(voiceStream);
      voiceMimeType = voiceRecorder.mimeType || preferredMime || 'audio/webm';

      voiceRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunks.push(ev.data);
        }
      };

      voiceRecorder.onerror = () => {
        cleanupVoiceHardware();
        resetVoiceUiState();
        ui.showSnackbar('Fehler bei der Mikrofon-Aufnahme.', { durationMs: 3200 });
      };

      voiceRecorder.onstop = () => {
        const durationMs = Date.now() - voiceStartedAt;
        const chunks = voiceChunks.slice();
        const mime = voiceMimeType;
        const cancelled = voiceCancelRequested;
        voiceChunks = [];
        cleanupVoiceHardware();
        if (cancelled) {
          resetVoiceUiState();
          return;
        }
        const blob = new Blob(chunks, { type: mime || 'audio/webm' });
        processRecordedVoiceBlob(blob, mime, durationMs);
      };

      voiceStartedAt = Date.now();
      viewState.voiceState = 'recording';
      viewState.voiceElapsedSec = 0;
      viewState.suggestionsOpen = false;
      ui.syncSearchControls(viewState);
      navigator.vibrate?.(15);

      voiceRecorder.start();
      voiceTimer = setInterval(() => {
        viewState.voiceElapsedSec = Math.floor((Date.now() - voiceStartedAt) / 1000);
        ui.syncSearchControls(viewState);
        if (viewState.voiceElapsedSec >= VOICE_MAX_RECORDING_SEC) {
          if (voiceRecorder && voiceRecorder.state !== 'inactive') {
            voiceRecorder.stop();
          }
        }
      }, 500);
    } catch (err) {
      console.warn('MediaRecorder Start fehlgeschlagen:', err);
      cleanupVoiceHardware();
      resetVoiceUiState();
      ui.showSnackbar('Sprachaufnahme konnte nicht gestartet werden.', {
        durationMs: 3400,
      });
    }
  },

  // Kombinierter Kamera-Einstieg (v34): bei vorhandenen Fotos direkt Viewer, sonst Aktions-Sheet
  onCameraClick() {
    const count = store.getPhotoCountForShop();
    if (count > 0) {
      actions.onOpenPhotoViewer();
    } else {
      ui.openCaptureMenuSheet();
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
    refreshFrozenShopOrder();
    renderApp();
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
  aiScanCameraInput = document.getElementById('ai-scan-camera-input');
  aiScanFileInput = document.getElementById('ai-scan-file-input');
  backupFileInput = document.getElementById('backup-file-input');
  photoViewer = createPhotoViewer({
    rootEl: document.getElementById('photo-viewer-root'),
    onUpdateMarkers(photoId, markers) {
      store.updateScanPhotoMarkers(photoId, markers).catch(() => {});
    },
    onRequestAddPhoto() {
      triggerPhotoPicker();
    },
    canAiScan() {
      return store.hasGeminiApiKey();
    },
    onRequestAiScan(photosSnapshot) {
      if (!Array.isArray(photosSnapshot) || photosSnapshot.length === 0) return;
      const wrapped = photosSnapshot.map((p) => ({
        blob: p.blob,
        alreadyScaled: true,
      }));
      actions.onOpenBulkImportSheet({ autoScanPhotos: wrapped });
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
    isDropdownOpen: () =>
      Boolean(viewState.suggestionsOpen && viewState.activeTab === 'list'),
    closeDropdown: () => actions.onCloseSuggestions(),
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

  const handleAiScanInputChange = (e) => {
    const inputEl = e.currentTarget;
    const files = Array.from(inputEl.files || []);
    inputEl.value = '';
    const cb = aiScanFileCallback;
    aiScanFileCallback = null;
    if (files.length > 0 && typeof cb === 'function') {
      cb(files);
    }
  };

  if (aiScanCameraInput) {
    aiScanCameraInput.addEventListener('change', handleAiScanInputChange);
  }

  if (aiScanFileInput) {
    aiScanFileInput.addEventListener('change', handleAiScanInputChange);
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

  store.subscribe((_nextState, meta) => {
    if (!meta?.preserveUndo) {
      ui?.clearHeaderUndo?.();
    }
    viewState.photoCountsByKey = store.getPhotoCountsSnapshot();
    renderApp();
  });
  try {
    await store.init();
    viewState.activeTab = store.resolveInitialTab(store.getState());
    syncCatalogScopeFallback();
    await syncPhotoCounts();
    refreshFrozenShopOrder();
    renderApp();
    scheduleAutoCategorizeOthers();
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
  window.addEventListener('pagehide', () => {
    voiceCancelRequested = true;
    if (voiceRecorder && voiceRecorder.state !== 'inactive') {
      try {
        voiceRecorder.stop();
      } catch {
        // ignorieren
      }
    }
    if (voiceAbortController) {
      voiceAbortController.abort();
    }
    cleanupVoiceHardware();
  });
}

bootstrap();
