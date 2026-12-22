/**
 * DOM-Rendering, Swipe-Gesten, Bottom-Sheets und Snackbar (Meilenstein 2 Teil A).
 * Strikte XSS-Sicherheit: alle Nutzereingaben werden ausschließlich per textContent gesetzt.
 */

import {
  CATEGORIES,
  CATEGORY_MAP,
  categorizeItem,
  compareDeAT,
  detectCategory,
  normalizeItemName,
  resolveNonDeliCategory,
} from './categories.js';
import {
  CLIENT_COLORS,
  DEFAULT_SHOP_ID,
  SHOP_SUGGESTIONS,
  UNITS,
  analyzeBulkClientsImport,
  analyzeBulkImport,
  applyDraftToCatalogSuggestion,
  buildClientSwitcherData,
  buildShopSwitcherData,
  canDecreaseQty,
  computeClientBadgeCount,
  computeShopBadgeCount,
  extractQuickSearchDraft,
  formatNumberDeAT,
  formatQty,
  getActiveShop,
  getAiSecrets,
  getAlphabeticalClients,
  getCatalogItemId,
  getCatalogScopeCounts,
  getIndirectShopNamesForItem,
  getInstantSuggestionsForShop,
  getListForShop,
  getOpenCountForShop,
  getOrderedCategories,
  getOrderedShopsForBar,
  getPhotoCountForShop,
  getPhotoCountFromMap,
  getShoppingActionButtonState,
  getUiComplexityState,
  getUnusedBaseCatalogItems,
  hasCustomShopCategoryOrder,
  hasGeminiApiKey,
  isItemInActiveCuratedSelection,
  isItemInClientSelection,
  isItemInShopSelection,
  mergeCatalogForClient,
  normalizePaperStyle,
  normalizeUnit,
  parseDecimalQty,
  resolveBulkImportContext,
  searchCatalogWithFallback,
  searchMergedCatalog,
  shouldShowUnusedCatalogFilter,
  stepQty,
} from './store.js';
import {
  GEMINI_THINKING_LEVELS,
  buildModelSelectOptions,
  getModelShortLabel,
  getThinkingLevelLabel,
  normalizeModelId,
  normalizeThinkingLevel,
} from './scanner.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const UNUSED_CATEGORY_FILTER = '__unused__';

function createSvgIcon(paths, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  for (const spec of paths) {
    const node = document.createElementNS(SVG_NS, spec.tag || 'path');
    for (const [k, v] of Object.entries(spec)) {
      if (k === 'tag') continue;
      node.setAttribute(k, v);
    }
    svg.appendChild(node);
  }
  return svg;
}

const ICONS = {
  check: () =>
    createSvgIcon(
      [
        {
          d: 'M5 13l4 4L19 7',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.8',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
  warn: () =>
    createSvgIcon(
      [
        {
          d: 'M12 8v5M12 16.5h.01',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.6',
          'stroke-linecap': 'round',
        },
      ],
      'icon icon-sm'
    ),
  edit: () =>
    createSvgIcon(
      [
        {
          d: 'M15.2 5.2l3.6 3.6L8 19.6H4.4V16L15.2 5.2z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
  assign: () =>
    createSvgIcon(
      [
        {
          d: 'M4 6h12M4 11h11M4 16h7',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2',
          'stroke-linecap': 'round',
        },
        {
          d: 'M17 13v6M14 16h6',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.1',
          'stroke-linecap': 'round',
        },
      ],
      'icon icon-sm'
    ),
  grip: () =>
    createSvgIcon(
      [
        { tag: 'circle', cx: '9', cy: '6', r: '1.5', fill: 'currentColor' },
        { tag: 'circle', cx: '15', cy: '6', r: '1.5', fill: 'currentColor' },
        { tag: 'circle', cx: '9', cy: '12', r: '1.5', fill: 'currentColor' },
        { tag: 'circle', cx: '15', cy: '12', r: '1.5', fill: 'currentColor' },
        { tag: 'circle', cx: '9', cy: '18', r: '1.5', fill: 'currentColor' },
        { tag: 'circle', cx: '15', cy: '18', r: '1.5', fill: 'currentColor' },
      ],
      'icon icon-sm'
    ),
  close: () =>
    createSvgIcon(
      [
        {
          d: 'M18 6L6 18M6 6l12 12',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.2',
          'stroke-linecap': 'round',
        },
      ],
      'icon icon-sm'
    ),
  chevron: () =>
    createSvgIcon(
      [
        {
          d: 'M6 9l6 6 6-6',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm chevron-icon'
    ),
  plus: () =>
    createSvgIcon(
      [
        {
          d: 'M12 5v14M5 12h14',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '2.4',
          'stroke-linecap': 'round',
        },
      ],
      'icon icon-sm'
    ),
  trash: () =>
    createSvgIcon(
      [
        {
          d: 'M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
  bag: () =>
    createSvgIcon([
      {
        d: 'M6 8h12l-1.2 12H7.2L6 8z',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      },
      {
        d: 'M9 8V6a3 3 0 0 1 6 0v2',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
      },
    ]),
  grid: () =>
    createSvgIcon([
      { tag: 'rect', x: '4', y: '4', width: '7', height: '7', rx: '1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { tag: 'rect', x: '13', y: '4', width: '7', height: '7', rx: '1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { tag: 'rect', x: '4', y: '13', width: '7', height: '7', rx: '1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { tag: 'rect', x: '13', y: '13', width: '7', height: '7', rx: '1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
    ]),
  camera: () =>
    createSvgIcon(
      [
        {
          d: 'M4 8a2 2 0 0 1 2-2h2.2l1.4-2h4.8l1.4 2H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
        {
          tag: 'circle',
          cx: '12',
          cy: '13',
          r: '3.5',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
        },
      ],
      'icon icon-sm'
    ),
  clipboard: () =>
    createSvgIcon(
      [
        {
          d: 'M9 4h6a1 1 0 0 1 1 1v2H8V5a1 1 0 0 1 1-1z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
        {
          d: 'M8 6H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
  sparkle: () =>
    createSvgIcon(
      [
        {
          d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
  eye: () =>
    createSvgIcon(
      [
        {
          d: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linejoin': 'round',
        },
        {
          tag: 'circle',
          cx: '12',
          cy: '12',
          r: '2.8',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
        },
      ],
      'icon icon-sm'
    ),
  gallery: () =>
    createSvgIcon(
      [
        {
          tag: 'rect',
          x: '3',
          y: '4',
          width: '18',
          height: '16',
          rx: '2.5',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
        },
        {
          tag: 'circle',
          cx: '8.5',
          cy: '9',
          r: '1.5',
          fill: 'currentColor',
        },
        {
          d: 'M21 16l-5.2-5.2a1.5 1.5 0 0 0-2.1 0L7 17.5',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        },
      ],
      'icon icon-sm'
    ),
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Zuverlässiges Ein-/Ausblenden für HTMLElement UND SVGElement
 * (SVGElement unterstützt .hidden nicht zuverlässig in allen Browsern).
 */
function setElHidden(node, hidden) {
  if (!node) return;
  if (hidden) {
    node.setAttribute('hidden', '');
  } else {
    node.removeAttribute('hidden');
  }
}

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return 'Unbekannt';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function findListItemForCatalog(shopList, catItem) {
  const norm = normalizeItemName(catItem.name);
  return (
    shopList.find((entry) => {
      if (catItem.baseId && entry.catalogRef?.baseId === catItem.baseId) return true;
      if (catItem.clientItemId && entry.catalogRef?.clientItemId === catItem.clientItemId) {
        return true;
      }
      return normalizeItemName(entry.name) === norm;
    }) || null
  );
}

/**
 * Wiederverwendbares Mengen-/Einheiten-Eingabefeld für Sheets
 * (Ziffernfeld inputmode="decimal", einheitsabhängiger Stepper, 6 Einheiten-Chips).
 */
function createQtyUnitEditor({ initialQty = 1, initialUnit = '', label = 'Menge & Einheit' }) {
  let currentUnit = normalizeUnit(initialUnit);
  let currentQty = parseDecimalQty(initialQty) ?? 1;
  let manuallyTyped = false;

  const wrapper = el('div', 'form-field');
  if (label) {
    wrapper.appendChild(el('span', 'form-label', label));
  }

  const row = el('div', 'qty-editor-row');
  const decBtn = el('button', 'qty-step-lg', '–');
  decBtn.type = 'button';
  decBtn.setAttribute('aria-label', 'Menge verringern');

  const input = el('input', 'form-input qty-number-input');
  input.type = 'text';
  input.setAttribute('inputmode', 'decimal');
  input.setAttribute('aria-label', 'Menge');
  input.value = formatNumberDeAT(currentQty);

  const incBtn = el('button', 'qty-step-lg', '+');
  incBtn.type = 'button';
  incBtn.setAttribute('aria-label', 'Menge erhöhen');

  row.append(decBtn, input, incBtn);
  wrapper.appendChild(row);

  const chipsWrap = el('div', 'unit-chips');
  const chipBtns = [];

  function syncUI() {
    decBtn.disabled = !canDecreaseQty(currentQty, currentUnit);
    for (const c of chipBtns) {
      c.btn.classList.toggle('is-active', c.id === currentUnit);
      c.btn.setAttribute('aria-pressed', String(c.id === currentUnit));
    }
  }

  input.addEventListener('input', () => {
    manuallyTyped = true;
    const parsed = parseDecimalQty(input.value);
    if (parsed !== null) {
      currentQty = parsed;
      decBtn.disabled = !canDecreaseQty(currentQty, currentUnit);
    }
  });

  decBtn.addEventListener('click', () => {
    const parsed = parseDecimalQty(input.value);
    const base = parsed ?? currentQty;
    currentQty = stepQty(base, currentUnit, -1);
    input.value = formatNumberDeAT(currentQty);
    syncUI();
  });

  incBtn.addEventListener('click', () => {
    const parsed = parseDecimalQty(input.value);
    const base = parsed ?? currentQty;
    currentQty = stepQty(base, currentUnit, 1);
    input.value = formatNumberDeAT(currentQty);
    syncUI();
  });

  for (const unitObj of UNITS) {
    const btn = el('button', 'unit-chip', unitObj.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const prevUnit = currentUnit;
      currentUnit = unitObj.id;

      // Sinnvoller Default-Vorschlag beim Einheitenwechsel, solange Nutzer keine eigene Zahl getippt hat
      if (!manuallyTyped && prevUnit !== currentUnit) {
        if (currentUnit === 'g' && currentQty <= 2) {
          currentQty = 250;
          input.value = formatNumberDeAT(currentQty);
        } else if (currentUnit === 'dag' && currentQty <= 2) {
          currentQty = 15;
          input.value = formatNumberDeAT(currentQty);
        } else if (
          (currentUnit === '' || currentUnit === 'Pkg.' || currentUnit === 'kg' || currentUnit === 'l') &&
          (prevUnit === 'g' || prevUnit === 'dag') &&
          currentQty >= 15
        ) {
          currentQty = 1;
          input.value = formatNumberDeAT(currentQty);
        }
      }
      syncUI();
    });
    chipBtns.push({ id: unitObj.id, btn });
    chipsWrap.appendChild(btn);
  }

  wrapper.appendChild(chipsWrap);
  syncUI();

  return {
    element: wrapper,
    getQty() {
      return parseDecimalQty(input.value) ?? currentQty;
    },
    getUnit() {
      return currentUnit;
    },
    setValues(qty, unit) {
      currentUnit = normalizeUnit(unit);
      currentQty = parseDecimalQty(qty) ?? 1;
      manuallyTyped = false;
      input.value = formatNumberDeAT(currentQty);
      syncUI();
    },
    focusInput() {
      input.focus();
      input.select();
    },
  };
}

/**
 * Screen-Wake-Lock-Controller (v17):
 * - Nur aktiv, wenn 'wakeLock' in navigator verfügbar ist.
 * - Koppelt an isEnabled() (state.settings.wakeLockEnabled).
 * - Erneuert automatisch bei document.visibilitychange -> 'visible'.
 * - Fängt Browser-Ablehnungen (z. B. NotAllowedError / Energiesparmodus) still ab.
 */
export function createWakeLockController({
  nav = typeof navigator !== 'undefined' ? navigator : null,
  doc = typeof document !== 'undefined' ? document : null,
  isEnabled = () => false,
} = {}) {
  const supported = Boolean(
    nav &&
      'wakeLock' in nav &&
      nav.wakeLock &&
      typeof nav.wakeLock.request === 'function'
  );
  let sentinel = null;
  let requesting = false;
  let destroyed = false;

  async function acquire() {
    if (!supported || destroyed || requesting || sentinel || !isEnabled()) {
      return false;
    }
    if (doc && doc.visibilityState && doc.visibilityState !== 'visible') {
      return false;
    }
    requesting = true;
    try {
      const next = await nav.wakeLock.request('screen');
      if (destroyed || !isEnabled()) {
        try {
          await next?.release?.();
        } catch {
          // ignore
        }
        return false;
      }
      sentinel = next;
      sentinel?.addEventListener?.('release', () => {
        if (sentinel === next) sentinel = null;
      });
      return true;
    } catch {
      sentinel = null;
      return false;
    } finally {
      requesting = false;
    }
  }

  async function release() {
    const current = sentinel;
    sentinel = null;
    if (!current || typeof current.release !== 'function') return;
    try {
      await current.release();
    } catch {
      // ignore
    }
  }

  async function sync() {
    if (!supported || destroyed) return false;
    if (isEnabled()) {
      return acquire();
    }
    await release();
    return false;
  }

  function handleVisibilityChange() {
    if (doc?.visibilityState === 'visible' && isEnabled()) {
      acquire();
    }
  }

  if (supported && doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', handleVisibilityChange);
  }

  return {
    supported,
    sync,
    acquire,
    release,
    isHeld: () => Boolean(sentinel),
    destroy() {
      destroyed = true;
      if (supported && doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      return release();
    },
  };
}

/**
 * Android-Zurück-Geste für Overlays (v17):
 * - Legt maximal 1 History-Marker ({ appOverlay: true }) an.
 * - Schließt bei popstate streng nach Priorität:
 *   1. Foto-Viewer -> 2. Bottom-Sheet -> 3. selectionPickMode.
 * - Reentrancy-Guard (pendingProgrammaticBacks / isProgrammaticBack) verhindert Endlosschleifen.
 */
export function createOverlayHistoryController({
  win = typeof window !== 'undefined' ? window : null,
  isPhotoViewerOpen = () => false,
  closePhotoViewer = () => {},
  isSheetOpen = () => false,
  closeSheet = () => {},
  isDropdownOpen = () => false,
  closeDropdown = () => {},
  isPickModeOpen = () => false,
  closePickMode = () => {},
} = {}) {
  const supported = Boolean(
    win &&
      win.history &&
      typeof win.history.pushState === 'function' &&
      typeof win.history.back === 'function' &&
      typeof win.addEventListener === 'function'
  );

  let markerActive = false;
  let handlingPopState = false;
  let pendingProgrammaticBacks = 0;

  function hasAnyOverlay() {
    return Boolean(
      isPhotoViewerOpen() || isSheetOpen() || isDropdownOpen() || isPickModeOpen()
    );
  }

  function pushMarker() {
    if (!supported || markerActive) return;
    try {
      win.history.pushState({ appOverlay: true }, '');
      markerActive = true;
    } catch {
      // ignore
    }
  }

  function sync() {
    if (!supported || handlingPopState) return;
    const openNow = hasAnyOverlay();
    if (openNow && !markerActive) {
      if (pendingProgrammaticBacks === 0) {
        pushMarker();
      }
    } else if (!openNow && markerActive) {
      markerActive = false;
      pendingProgrammaticBacks += 1;
      try {
        win.history.back();
      } catch {
        pendingProgrammaticBacks = Math.max(0, pendingProgrammaticBacks - 1);
      }
    }
  }

  function handlePopState() {
    if (pendingProgrammaticBacks > 0) {
      pendingProgrammaticBacks -= 1;
      if (hasAnyOverlay() && !markerActive) {
        pushMarker();
      }
      return;
    }

    markerActive = false;
    handlingPopState = true;
    try {
      if (isPhotoViewerOpen()) {
        closePhotoViewer();
      } else if (isSheetOpen()) {
        closeSheet();
      } else if (isDropdownOpen()) {
        closeDropdown();
      } else if (isPickModeOpen()) {
        closePickMode();
      }
    } finally {
      handlingPopState = false;
    }

    if (hasAnyOverlay()) {
      pushMarker();
    }
  }

  if (supported) {
    win.addEventListener('popstate', handlePopState);
  }

  return {
    supported,
    sync,
    isMarkerActive: () => markerActive,
    isProgrammaticBack: () => pendingProgrammaticBacks > 0,
    destroy() {
      if (supported && typeof win.removeEventListener === 'function') {
        win.removeEventListener('popstate', handlePopState);
      }
    },
  };
}

/**
 * Pure, in Node testbare Steuerung für den Header-Undo-Button (v43):
 * Rückgängig-Aktionen werden nicht mehr als aufpoppende Snackbar angezeigt,
 * sondern still im Header-Button gepuffert und bei Auslösung einmalig ausgeführt.
 */
export function createHeaderUndoController(onChange = null) {
  let pending = null;

  function emit(reason) {
    if (typeof onChange === 'function') {
      onChange(pending, reason);
    }
  }

  return {
    set(onUndo, label = '') {
      if (typeof onUndo !== 'function') {
        pending = null;
        emit('cleared');
        return false;
      }
      pending = {
        onUndo,
        label: String(label ?? '').trim(),
      };
      emit('armed');
      return true;
    },
    clear() {
      if (!pending) return false;
      pending = null;
      emit('cleared');
      return true;
    },
    trigger() {
      if (!pending) return false;
      const current = pending;
      pending = null;
      emit('triggered');
      current.onUndo();
      return true;
    },
    hasPending() {
      return Boolean(pending);
    },
    getPendingLabel() {
      return pending ? pending.label : '';
    },
  };
}

export function createUI(actions) {
  const dom = {
    appShell: document.querySelector('.app-shell'),
    headerSimpleTitle: document.getElementById('header-simple-title'),
    clientSwitcherBtn: document.getElementById('client-switcher-btn'),
    headerClientDot: document.getElementById('header-client-dot'),
    headerClientName: document.getElementById('header-client-name'),
    shopSwitcherBtn: document.getElementById('shop-switcher-btn'),
    headerShopName: document.getElementById('header-shop-name'),
    headerShopCount: document.getElementById('header-shop-count'),
    headerOtherShopsDot: document.getElementById('header-other-shops-dot'),
    headerUndoBtn: document.getElementById('header-undo-btn'),
    catalogBackBtn: document.getElementById('catalog-back-btn'),
    badgeList: document.getElementById('badge-list'),
    menuBtn: document.getElementById('menu-btn'),
    updateBanner: document.getElementById('update-banner'),
    mainContent: document.getElementById('main-content'),
    snackbar: document.getElementById('snackbar'),
    suggestionsPopover: document.getElementById('suggestions-popover'),
    quickInputForm: document.getElementById('quick-input-form'),
    inputFieldWrap: document.querySelector('#quick-input-form .input-field-wrap'),
    inputIconAdd: document.getElementById('input-icon-add'),
    inputIconSearch: document.getElementById('input-icon-search'),
    searchInput: document.getElementById('search-input'),
    voiceInputBtn: document.getElementById('voice-input-btn'),
    voiceIconMic: document.getElementById('voice-icon-mic'),
    voiceIconStop: document.getElementById('voice-icon-stop'),
    searchClearBtn: document.getElementById('search-clear-btn'),
    quickAddBtn: document.getElementById('quick-add-btn'),
    cameraBtn: document.getElementById('camera-btn'),
    catalogNewBtn: document.getElementById('catalog-new-btn'),
    badgePhotos: document.getElementById('badge-photos'),
    sheetRoot: document.getElementById('sheet-root'),
  };

  let snackbarTimer = null;
  let chipStripScrollLeft = 0;
  let completeArmedKey = null;
  let completeArmTimer = null;
  let lastRenderedState = null;
  let lastRenderedViewState = null;

  function clearCompleteArm() {
    if (completeArmTimer) {
      clearTimeout(completeArmTimer);
      completeArmTimer = null;
    }
    completeArmedKey = null;
  }

  // --- Header-Undo-Button (v43) ---

  const headerUndo = createHeaderUndoController((pending, reason) => {
    const btn = dom.headerUndoBtn;
    if (!btn) return;
    if (!pending) {
      btn.hidden = true;
      btn.classList.remove('is-fresh');
      btn.setAttribute('aria-label', 'Letzte Aktion rückgängig machen');
      btn.title = 'Letzte Aktion rückgängig machen';
      return;
    }
    const hint = pending.label
      ? `Rückgängig: ${pending.label}`
      : 'Letzte Aktion rückgängig machen';
    btn.setAttribute('aria-label', hint);
    btn.title = hint;
    btn.hidden = false;
    if (reason === 'armed') {
      btn.classList.remove('is-fresh');
      // Reflow erzwingen, damit die dezente Einblend-Animation bei neuer Aktion erneut läuft
      void btn.offsetWidth;
      btn.classList.add('is-fresh');
    }
  });

  function clearHeaderUndo() {
    headerUndo.clear();
  }

  function hasHeaderUndo() {
    return headerUndo.hasPending();
  }

  // --- Persistente Event-Listener ---

  dom.clientSwitcherBtn.addEventListener('click', () => actions.onOpenClientSwitcher());
  dom.shopSwitcherBtn?.addEventListener('click', () => actions.onOpenShopSwitcher());
  dom.headerUndoBtn?.addEventListener('click', () => {
    if (!headerUndo.hasPending()) return;
    navigator.vibrate?.(14);
    headerUndo.trigger();
  });
  dom.catalogBackBtn?.addEventListener('click', () => actions.onSwitchTab('list'));
  dom.menuBtn.addEventListener('click', () => actions.onOpenMenuSheet());
  dom.cameraBtn.addEventListener('click', () => actions.onCameraClick());
  dom.catalogNewBtn?.addEventListener('click', () => actions.onOpenCatalogAddMenu());
  dom.voiceInputBtn?.addEventListener('click', () => actions.onVoiceInputClick?.());

  // Tippen außerhalb der Daumenzone schließt die Sofort-Auswahlliste sauber (v36)
  document.addEventListener('pointerdown', (e) => {
    if (dom.suggestionsPopover.hidden) return;
    if (e.target.closest('.thumb-zone')) return;
    actions.onCloseSuggestions?.();
  });

  // Beim Scrollen der Sofort-Auswahlliste Tastatur sanft einklappen für mehr Übersicht (v36)
  dom.suggestionsPopover.addEventListener(
    'touchmove',
    () => {
      if (document.activeElement === dom.searchInput) {
        dom.searchInput.blur();
      }
    },
    { passive: true }
  );

  dom.searchInput.addEventListener('input', (e) => {
    actions.onSearchInput(e.target.value);
  });

  dom.searchInput.addEventListener('focus', () => {
    actions.onSearchFocus();
  });

  dom.searchClearBtn.addEventListener('click', () => {
    dom.searchInput.value = '';
    actions.onSearchInput('');
    dom.searchInput.focus();
  });

  dom.quickInputForm.addEventListener('submit', (e) => {
    e.preventDefault();
    actions.onQuickSubmit(dom.searchInput.value);
  });

  dom.sheetRoot.addEventListener('click', (e) => {
    if (e.target === dom.sheetRoot) {
      closeSheet();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!dom.sheetRoot.hidden) {
        closeSheet();
      } else if (!dom.suggestionsPopover.hidden) {
        actions.onCloseSuggestions();
      }
    }
  });

  // --- Snackbar ---

  function hideSnackbar() {
    if (snackbarTimer) {
      clearTimeout(snackbarTimer);
      snackbarTimer = null;
    }
    dom.snackbar.hidden = true;
    dom.snackbar.replaceChildren();
  }

  function showSnackbar(message, options = {}) {
    const { onUndo = null, durationMs = 4500 } = options;

    // v43: Rückgängig-Aktionen niemals als störende Snackbar aufpoppen lassen,
    // sondern stattdessen still über den runden Rückgängig-Button im Header anbieten.
    if (typeof onUndo === 'function') {
      hideSnackbar();
      headerUndo.set(onUndo, message);
      return;
    }

    hideSnackbar();
    const msgSpan = el('span', 'snackbar-msg', message);
    dom.snackbar.appendChild(msgSpan);

    dom.snackbar.hidden = false;
    snackbarTimer = setTimeout(() => {
      hideSnackbar();
    }, durationMs);
  }

  function hideUpdateBanner() {
    if (!dom.updateBanner) return;
    dom.updateBanner.hidden = true;
    dom.updateBanner.replaceChildren();
  }

  function showUpdateBanner(onApplyUpdate) {
    if (!dom.updateBanner) return;
    dom.updateBanner.replaceChildren();

    const text = el('span', '', 'Neue Version verfügbar');
    const actionsWrap = el('div', 'update-banner-actions');

    const applyBtn = el('button', 'update-banner-btn', 'Aktualisieren');
    applyBtn.type = 'button';
    applyBtn.addEventListener('click', () => {
      applyBtn.disabled = true;
      applyBtn.textContent = 'Lädt…';
      onApplyUpdate();
    });

    const dismissBtn = el('button', 'update-banner-close');
    dismissBtn.type = 'button';
    dismissBtn.setAttribute('aria-label', 'Hinweis ausblenden');
    dismissBtn.appendChild(ICONS.close());
    dismissBtn.addEventListener('click', hideUpdateBanner);

    actionsWrap.append(applyBtn, dismissBtn);
    dom.updateBanner.append(text, actionsWrap);
    dom.updateBanner.hidden = false;
  }

  // --- Bottom-Sheet-Hilfsfunktion ---

  let activeSheetOnClose = null;
  let activeSheetRefresh = null;
  let lastFocusedBeforeSheet = null;

  function runActiveSheetCleanup() {
    const cleanup = activeSheetOnClose;
    activeSheetOnClose = null;
    activeSheetRefresh = null;
    if (typeof cleanup === 'function') {
      try {
        cleanup();
      } catch (err) {
        console.warn('Sheet-Cleanup-Fehler:', err);
      }
    }
  }

  function closeSheet() {
    if (dom.sheetRoot.hidden && !activeSheetOnClose && !activeSheetRefresh) return;
    runActiveSheetCleanup();
    dom.sheetRoot.hidden = true;
    dom.sheetRoot.replaceChildren();
    const prevFocus = lastFocusedBeforeSheet;
    lastFocusedBeforeSheet = null;
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
      try {
        prevFocus.focus({ preventScroll: true });
      } catch {
        // ignore
      }
    }
    actions.onOverlayStateChange?.();
  }

  function openSheet(title, buildBody, options = {}) {
    const wasHidden = dom.sheetRoot.hidden;
    runActiveSheetCleanup();
    if (wasHidden) {
      lastFocusedBeforeSheet =
        typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }

    dom.sheetRoot.replaceChildren();
    const sheet = el('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', title);
    sheet.tabIndex = -1;

    const handle = el('div', 'sheet-handle');
    const header = el('div', 'sheet-header');
    const h2 = el('h2', 'sheet-title', title);
    const closeBtn = el('button', 'icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.appendChild(ICONS.close());
    closeBtn.addEventListener('click', closeSheet);

    header.append(h2, closeBtn);
    const body = el('div', options.stickyFooter ? 'sheet-body has-sticky-footer' : 'sheet-body');
    activeSheetOnClose = typeof options.onClose === 'function' ? options.onClose : null;
    activeSheetRefresh = typeof options.onRefresh === 'function' ? options.onRefresh : null;
    const registerOnClose = (fn) => {
      activeSheetOnClose = typeof fn === 'function' ? fn : null;
    };
    const registerOnRefresh = (fn) => {
      activeSheetRefresh = typeof fn === 'function' ? fn : null;
    };
    buildBody(body, closeSheet, registerOnClose, registerOnRefresh);

    sheet.append(handle, header, body);
    dom.sheetRoot.appendChild(sheet);
    dom.sheetRoot.hidden = false;

    if (
      typeof document !== 'undefined' &&
      (!document.activeElement || !sheet.contains(document.activeElement))
    ) {
      try {
        sheet.focus({ preventScroll: true });
      } catch {
        // ignore
      }
    }
    if (wasHidden) {
      actions.onOverlayStateChange?.();
    }
  }

  // --- Touch-sicheres Drag & Drop (Pointer Events, kein HTML5 draggable) ---

  /**
   * Horizontales Long-Press-Drag für Chip-Leisten (Geschäfte & Kategorien).
   * - Android-Chrome-sicher: dedizierter { passive: false } touchmove-Guard verhindert
   *   natives Scrollen erst ab isDragging === true (nach 280 ms, < 14 px Bewegung).
   * - Schnelles horizontales Wischen bleibt 100 % flüssig.
   * - Unterdrückt contextmenu während Berührung & den nachfolgenden click nach einem Drag.
   * - pointercancel / touchcancel setzt Zustand und DOM-Reihenfolge sauber zurück.
   */
  function attachHorizontalLongPressDrag(
    container,
    {
      itemSelector,
      idAttr,
      longPressMs = 280,
      moveTolerancePx = 14,
      onReorder,
    }
  ) {
    let timer = null;
    let pointerId = null;
    let touchId = null;
    let touchActive = false;
    let startX = 0;
    let startY = 0;
    let activeItem = null;
    let isDragging = false;
    let suppressNextClick = false;
    let initialSnapshot = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const restoreInitialOrder = () => {
      if (!initialSnapshot) return;
      for (const node of initialSnapshot) {
        if (node.parentNode === container) {
          container.appendChild(node);
        }
      }
    };

    const reorderByClientX = (clientX) => {
      if (!activeItem) return;
      const cRect = container.getBoundingClientRect();
      const edgeZone = 36;
      if (clientX < cRect.left + edgeZone) {
        container.scrollLeft -= 10;
      } else if (clientX > cRect.right - edgeZone) {
        container.scrollLeft += 10;
      }

      const siblings = Array.from(container.querySelectorAll(itemSelector));
      let insertBeforeNode = null;
      for (const sib of siblings) {
        if (sib === activeItem) continue;
        const rect = sib.getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) {
          insertBeforeNode = sib;
          break;
        }
      }

      if (insertBeforeNode) {
        if (activeItem.nextSibling !== insertBeforeNode) {
          container.insertBefore(activeItem, insertBeforeNode);
        }
      } else {
        const lastDraggable = siblings[siblings.length - 1];
        if (lastDraggable && lastDraggable !== activeItem) {
          container.insertBefore(activeItem, lastDraggable.nextSibling);
        }
      }
    };

    const finish = (cancelled) => {
      clearTimer();
      const wasActive = isDragging;
      const item = activeItem;
      const pid = pointerId;

      isDragging = false;
      touchActive = false;
      touchId = null;
      activeItem = null;
      pointerId = null;

      container.classList.remove('is-reordering');
      if (item) item.classList.remove('is-dragging');
      if (wasActive && pid !== null) {
        try {
          if (container.hasPointerCapture?.(pid)) {
            container.releasePointerCapture(pid);
          }
        } catch {
          // ignore
        }
      }

      if (wasActive) {
        if (cancelled) {
          restoreInitialOrder();
        } else {
          const orderedIds = Array.from(container.querySelectorAll(itemSelector))
            .map((elNode) => elNode.getAttribute(idAttr))
            .filter(Boolean);
          onReorder?.(orderedIds);
        }
        setTimeout(() => {
          suppressNextClick = false;
        }, 120);
      }
      initialSnapshot = null;
    };

    container.addEventListener(
      'click',
      (e) => {
        if (!suppressNextClick) return;
        e.preventDefault();
        e.stopPropagation();
        suppressNextClick = false;
      },
      true
    );

    container.addEventListener('contextmenu', (e) => {
      if (touchActive || isDragging || e.target.closest(itemSelector)) {
        e.preventDefault();
      }
    });

    // --- Dedizierte Touch-Handler (Android Chrome Fix für overflow-x: auto) ---

    const findTrackedTouch = (touchList) => {
      for (let i = 0; i < touchList.length; i += 1) {
        if (touchList[i].identifier === touchId) return touchList[i];
      }
      return null;
    };

    container.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) {
          if (touchActive || isDragging) finish(true);
          return;
        }
        const touch = e.touches[0];
        const item = e.target.closest(itemSelector);
        if (!item || !container.contains(item)) return;
        if (container.querySelectorAll(itemSelector).length <= 1) return;

        touchActive = true;
        touchId = touch.identifier;
        startX = touch.clientX;
        startY = touch.clientY;
        activeItem = item;
        isDragging = false;
        initialSnapshot = Array.from(container.children);

        clearTimer();
        timer = setTimeout(() => {
          timer = null;
          if (!activeItem || !touchActive) return;
          isDragging = true;
          suppressNextClick = true;
          container.classList.add('is-reordering');
          activeItem.classList.add('is-dragging');
          navigator.vibrate?.(20);
        }, longPressMs);
      },
      { passive: true }
    );

    container.addEventListener(
      'touchmove',
      (e) => {
        if (!touchActive || !activeItem) return;
        const touch = findTrackedTouch(e.touches);
        if (!touch) return;

        if (!isDragging) {
          const dist = Math.hypot(touch.clientX - startX, touch.clientY - startY);
          if (dist >= moveTolerancePx) {
            finish(true);
          }
          return;
        }

        // Erst wenn Long-Press aktiv ist: natives horizontales Scrollen zuverlässig stoppen
        e.preventDefault();
        reorderByClientX(touch.clientX);
      },
      { passive: false }
    );

    container.addEventListener('touchend', (e) => {
      if (!touchActive) return;
      if (findTrackedTouch(e.changedTouches) || e.touches.length === 0) {
        finish(false);
      }
    });

    container.addEventListener('touchcancel', () => {
      if (!touchActive && !isDragging) return;
      finish(true);
    });

    // --- Pointer-Handler für Maus & Stift (Desktop / DevTools) ---

    container.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (pointerId !== null || touchActive) return;
      const item = e.target.closest(itemSelector);
      if (!item || !container.contains(item)) return;
      if (container.querySelectorAll(itemSelector).length <= 1) return;

      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      activeItem = item;
      isDragging = false;
      initialSnapshot = Array.from(container.children);

      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        if (!activeItem || pointerId === null) return;
        isDragging = true;
        suppressNextClick = true;
        container.classList.add('is-reordering');
        activeItem.classList.add('is-dragging');
        try {
          container.setPointerCapture(pointerId);
        } catch {
          // ignore
        }
        navigator.vibrate?.(20);
      }, longPressMs);
    });

    container.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.pointerId !== pointerId || !activeItem) return;

      if (!isDragging) {
        const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (dist >= moveTolerancePx) {
          finish(true);
        }
        return;
      }

      reorderByClientX(e.clientX);
    });

    container.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.pointerId !== pointerId) return;
      finish(false);
    });

    container.addEventListener('pointercancel', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.pointerId !== pointerId) return;
      finish(true);
    });
  }

  /**
   * Vertikales Griff-Drag für Listen (Geschäfte-Sheet, Kategorien-Sheet, Einkaufslisten-Kategorien).
   * - Aktiviert sich ausschließlich am ⋮⋮-Griff (touch-action: none nur auf dem Griff).
   * - setPointerCapture nur am Griff bei aktivem Drag; pointercancel stellt Ausgangszustand her.
   */
  function attachVerticalHandleDrag(
    container,
    {
      itemSelector,
      handleSelector = '.drag-handle',
      idAttr,
      scrollContainer = null,
      onDragStart,
      onDragEnd,
      onReorder,
    }
  ) {
    let pointerId = null;
    let activeItem = null;
    let activeHandle = null;
    let initialSnapshot = null;

    const restoreInitialOrder = () => {
      if (!initialSnapshot) return;
      for (const node of initialSnapshot) {
        if (node.parentNode === container) {
          container.appendChild(node);
        }
      }
    };

    const finish = (cancelled) => {
      if (pointerId === null || !activeItem) return;
      const pid = pointerId;
      const item = activeItem;
      const handle = activeHandle;

      pointerId = null;
      activeItem = null;
      activeHandle = null;

      item.classList.remove('is-dragging');
      if (handle) {
        try {
          if (handle.hasPointerCapture?.(pid)) {
            handle.releasePointerCapture(pid);
          }
        } catch {
          // ignore
        }
      }

      onDragEnd?.(cancelled);

      if (cancelled) {
        restoreInitialOrder();
      } else {
        const orderedIds = Array.from(container.querySelectorAll(itemSelector))
          .map((elNode) => elNode.getAttribute(idAttr))
          .filter(Boolean);
        onReorder?.(orderedIds);
      }
      initialSnapshot = null;
    };

    container.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (pointerId !== null) return;
      const handle = e.target.closest(handleSelector);
      if (!handle || !container.contains(handle)) return;
      const item = handle.closest(itemSelector);
      if (!item || !container.contains(item)) return;
      if (container.querySelectorAll(itemSelector).length <= 1) return;

      pointerId = e.pointerId;
      activeItem = item;
      activeHandle = handle;
      initialSnapshot = Array.from(container.children);

      item.classList.add('is-dragging');
      try {
        handle.setPointerCapture(pointerId);
      } catch {
        // ignore
      }
      navigator.vibrate?.(12);
      onDragStart?.(item);
    });

    container.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId || !activeItem) return;

      if (scrollContainer) {
        const scRect = scrollContainer.getBoundingClientRect();
        const edgeZone = 48;
        if (e.clientY < scRect.top + edgeZone) {
          scrollContainer.scrollTop -= 12;
        } else if (e.clientY > scRect.bottom - edgeZone) {
          scrollContainer.scrollTop += 12;
        }
      }

      const siblings = Array.from(container.querySelectorAll(itemSelector));
      let insertBeforeNode = null;
      for (const sib of siblings) {
        if (sib === activeItem) continue;
        const rect = sib.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
          insertBeforeNode = sib;
          break;
        }
      }

      if (insertBeforeNode) {
        if (activeItem.nextSibling !== insertBeforeNode) {
          container.insertBefore(activeItem, insertBeforeNode);
        }
      } else {
        const lastDraggable = siblings[siblings.length - 1];
        if (lastDraggable && lastDraggable !== activeItem) {
          container.insertBefore(activeItem, lastDraggable.nextSibling);
        }
      }
    });

    container.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      finish(false);
    });

    container.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pointerId) return;
      finish(true);
    });
  }

  // --- Rendering: Header & Chrome (kompakte 1-Zeilen-Kopfzeile, v30) ---

  function formatVoiceClock(totalSec) {
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function syncSearchControls(viewState) {
    const isList = viewState.activeTab !== 'catalog';
    const voiceState = viewState.voiceState || 'idle';
    const isRecording = voiceState === 'recording';
    const isProcessing = voiceState === 'processing';
    const isVoiceBusy = isRecording || isProcessing;

    if (dom.searchInput.value !== viewState.searchQuery) {
      dom.searchInput.value = viewState.searchQuery;
    }

    const hasQuery = viewState.searchQuery.trim().length > 0;
    dom.searchInput.readOnly = isVoiceBusy;
    dom.searchClearBtn.hidden = isVoiceBusy || !hasQuery;
    dom.quickAddBtn.hidden = isVoiceBusy || !(hasQuery && isList);

    if (dom.inputFieldWrap) {
      dom.inputFieldWrap.classList.toggle('is-voice-recording', isRecording);
      dom.inputFieldWrap.classList.toggle('is-voice-processing', isProcessing);
    }

    if (dom.voiceInputBtn) {
      const showMic = isVoiceBusy || (isList && !hasQuery);
      dom.voiceInputBtn.hidden = !showMic;
      dom.voiceInputBtn.classList.toggle('is-recording', isRecording);
      dom.voiceInputBtn.classList.toggle('is-processing', isProcessing);
      dom.voiceInputBtn.setAttribute(
        'aria-label',
        isRecording
          ? 'Aufnahme stoppen und Artikel hinzufügen'
          : isProcessing
            ? 'Sprachauswertung abbrechen'
            : 'Artikel per Sprache hinzufügen'
      );
      dom.voiceInputBtn.setAttribute(
        'title',
        isRecording
          ? 'Aufnahme stoppen'
          : isProcessing
            ? 'Abbrechen'
            : 'Per Sprache hinzufügen'
      );
      setElHidden(dom.voiceIconMic, isVoiceBusy);
      setElHidden(dom.voiceIconStop, !isVoiceBusy);
    }

    if (isRecording) {
      dom.searchInput.placeholder = `Aufnahme ${formatVoiceClock(viewState.voiceElapsedSec)} · Stopp tippen`;
    } else if (isProcessing) {
      dom.searchInput.placeholder = 'Sprache wird ausgewertet…';
    } else {
      dom.searchInput.placeholder = isList
        ? 'Artikel hinzufügen…'
        : viewState.selectionPickMode
          ? 'Gesamtkatalog durchsuchen…'
          : 'Katalog durchsuchen…';
    }
  }

  function renderChrome(state, viewState) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    if (activeClient) {
      dom.headerClientDot.style.backgroundColor = activeClient.color;
      dom.headerClientName.textContent = activeClient.name;
    }

    const complexity = getUiComplexityState(state);
    const { isSimpleMode, hasMultiplePersons } = complexity;

    const activeShop = getActiveShop(state.activeClientId);
    const listBadgeCount = computeShopBadgeCount(
      state,
      state.activeClientId,
      activeShop.id,
      viewState.photoCountsByKey
    );
    const photoCount = getPhotoCountFromMap(
      viewState.photoCountsByKey,
      state.activeClientId,
      activeShop.id
    );

    const isCatalog = viewState.activeTab === 'catalog';
    const isList = !isCatalog;

    dom.badgePhotos.textContent = String(photoCount);
    dom.badgePhotos.hidden = photoCount === 0;
    dom.cameraBtn.classList.toggle('has-photos', photoCount > 0);
    dom.cameraBtn.setAttribute(
      'aria-label',
      photoCount > 0
        ? `Foto-Zettel öffnen (${photoCount})`
        : 'Foto-Zettel aufnehmen oder auswählen'
    );

    // Header-Switchers (Person + Geschäft rechts daneben)
    if (isSimpleMode) {
      if (dom.headerSimpleTitle) {
        dom.headerSimpleTitle.hidden = false;
        dom.headerSimpleTitle.textContent = isCatalog ? 'Auswahlliste' : 'Einkaufsliste';
      }
      dom.clientSwitcherBtn.hidden = true;
      if (dom.shopSwitcherBtn) dom.shopSwitcherBtn.hidden = true;
    } else {
      if (dom.headerSimpleTitle) dom.headerSimpleTitle.hidden = true;
      dom.clientSwitcherBtn.hidden = !hasMultiplePersons;

      if (dom.shopSwitcherBtn) {
        dom.shopSwitcherBtn.hidden = false;
        const shopData = buildShopSwitcherData(
          state,
          state.activeClientId,
          viewState.photoCountsByKey
        );
        if (dom.headerShopName) {
          dom.headerShopName.textContent = activeShop?.name || 'Allgemein';
        }
        if (dom.headerShopCount) {
          dom.headerShopCount.textContent = String(listBadgeCount);
          dom.headerShopCount.hidden = listBadgeCount === 0;
        }
        if (dom.headerOtherShopsDot) {
          dom.headerOtherShopsDot.hidden = shopData.otherOpenShopsCount === 0;
        }
        dom.shopSwitcherBtn.classList.toggle('has-open', listBadgeCount > 0);
        dom.shopSwitcherBtn.setAttribute(
          'aria-label',
          shopData.otherOpenShopsCount > 0
            ? `Geschäft wechseln (${activeShop?.name || 'Allgemein'}, noch ${shopData.otherOpenShopsCount} weitere offen)`
            : `Geschäft wechseln (${activeShop?.name || 'Allgemein'})`
        );
      }
    }

    // Zurück-zur-Liste-Button NUR in der Katalog-Verwaltung sichtbar (v36)
    if (dom.catalogBackBtn) {
      setElHidden(dom.catalogBackBtn, !isCatalog);
      if (dom.badgeList) {
        dom.badgeList.textContent = String(listBadgeCount);
        setElHidden(dom.badgeList, !(isCatalog && listBadgeCount > 0));
      }
    }

    dom.quickInputForm.hidden = false;
    setElHidden(dom.cameraBtn, isCatalog);
    setElHidden(dom.catalogNewBtn, !isCatalog);

    setElHidden(dom.inputIconAdd, !isList);
    setElHidden(dom.inputIconSearch, isList);

    dom.searchInput.placeholder = isList
      ? 'Artikel hinzufügen…'
      : viewState.selectionPickMode
        ? 'Gesamtkatalog durchsuchen…'
        : 'Katalog durchsuchen…';

    syncSearchControls(viewState);
  }

  // --- Rendering: Suchvorschläge- & Sofort-Auswahllisten-Popover (Einkaufsliste, v36) ---

  function renderSuggestions(state, viewState) {
    if (viewState.activeTab !== 'list' || !viewState.suggestionsOpen) {
      dom.suggestionsPopover.hidden = true;
      dom.suggestionsPopover.classList.remove('is-instant-mode');
      dom.suggestionsPopover.replaceChildren();
      return;
    }

    const q = viewState.searchQuery.trim();
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = getActiveShop(state.activeClientId);
    const complexity = getUiComplexityState(state);
    const shopList = getListForShop(state.activeClientId, activeShop.id);
    const frag = document.createDocumentFragment();

    // Leeres Eingabefeld im Fokus -> sofort die Auswahlliste des aktiven Geschäfts anbieten (v36)
    if (!q) {
      const instant = getInstantSuggestionsForShop(
        state,
        state.activeClientId,
        activeShop.id
      );
      if (!instant.items || instant.items.length === 0) {
        dom.suggestionsPopover.hidden = true;
        dom.suggestionsPopover.classList.remove('is-instant-mode');
        dom.suggestionsPopover.replaceChildren();
        return;
      }

      const popHeader = el('div', 'suggestions-header');
      const titleWrap = el('span', 'suggestions-header-title');
      titleWrap.append(
        el('span', '', `Auswahlliste · ${instant.scopeLabel}`),
        el('span', 'suggestions-header-count', `(${instant.items.length})`)
      );
      const closePopBtn = el('button', 'suggestions-close-btn');
      closePopBtn.type = 'button';
      closePopBtn.setAttribute('aria-label', 'Vorschläge schließen');
      closePopBtn.appendChild(ICONS.close());
      closePopBtn.addEventListener('click', () => actions.onCloseSuggestions?.());
      popHeader.append(titleWrap, closePopBtn);
      frag.appendChild(popHeader);

      const listBody = el('div', 'suggestions-body');
      for (const item of instant.items) {
        const onList = findListItemForCatalog(shopList, item);
        const isOpen = Boolean(onList && onList.status === 'open');
        const btn = el(
          'button',
          isOpen ? 'suggestion-item is-instant is-on-list' : 'suggestion-item is-instant'
        );
        btn.type = 'button';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(isOpen));

        const textWrap = el('div', 'suggestion-text');
        textWrap.appendChild(el('span', 'suggestion-name', item.name));
        if (item.note) {
          textWrap.appendChild(el('span', 'suggestion-meta', item.note));
        }

        const checkCircle = el('span', 'suggestion-check-circle');
        checkCircle.setAttribute('aria-hidden', 'true');
        if (isOpen) {
          checkCircle.appendChild(ICONS.check());
        }

        btn.append(textWrap, checkCircle);
        btn.addEventListener('click', () => {
          actions.onToggleInstantSuggestion?.(item);
        });
        listBody.appendChild(btn);
      }

      frag.appendChild(listBody);
      const prevBody = dom.suggestionsPopover.querySelector('.suggestions-body');
      const prevScroll = prevBody ? prevBody.scrollTop : 0;
      dom.suggestionsPopover.classList.add('is-instant-mode');
      dom.suggestionsPopover.replaceChildren(frag);
      dom.suggestionsPopover.hidden = false;
      const nextBody = dom.suggestionsPopover.querySelector('.suggestions-body');
      if (nextBody) nextBody.scrollTop = prevScroll;
      return;
    }

    dom.suggestionsPopover.classList.remove('is-instant-mode');
    const draft = extractQuickSearchDraft(q);
    if (!draft) {
      dom.suggestionsPopover.hidden = true;
      dom.suggestionsPopover.replaceChildren();
      return;
    }

    if (draft.isMultiEntry) {
      const multiBtn = el('button', 'suggestion-item is-create');
      multiBtn.type = 'button';
      multiBtn.setAttribute('role', 'option');
      const textWrap = el('div', 'suggestion-text');
      textWrap.append(
        el('span', 'suggestion-name', `+ ${draft.entryCount} Artikel hinzufügen`),
        el(
          'span',
          'suggestion-meta',
          complexity.isSimpleMode
            ? 'Direkt auf deine Einkaufsliste'
            : `für „${activeShop.name}“`
        )
      );
      multiBtn.appendChild(textWrap);
      multiBtn.addEventListener('click', () => {
        actions.onQuickSubmit(q);
      });
      frag.appendChild(multiBtn);
      dom.suggestionsPopover.replaceChildren(frag);
      dom.suggestionsPopover.hidden = false;
      return;
    }

    const searchTerm = draft.searchTerm || q;
    const matches = searchMergedCatalog(
      mergeCatalogForClient(state, state.activeClientId),
      searchTerm
    );
    const normTerm = normalizeItemName(searchTerm);
    const hasExactMatch = matches.some((m) => normalizeItemName(m.name) === normTerm);

    const hasDraftPrefix = draft.hasExplicitQty || draft.hasExplicitUnit;
    const draftQtyLabel = hasDraftPrefix
      ? draft.unit
        ? formatQty(draft.qty, draft.unit)
        : `×${formatNumberDeAT(draft.qty)}`
      : '';

    for (const item of matches.slice(0, 8)) {
      const btn = el('button', 'suggestion-item');
      btn.type = 'button';
      btn.setAttribute('role', 'option');

      const textWrap = el('div', 'suggestion-text');
      const nameEl = el('span', 'suggestion-name', item.name);
      const metaParts = [];
      if (draft.hasExplicitNote) {
        metaParts.push(draft.note);
      } else if (item.note) {
        metaParts.push(item.note);
      }
      if (!hasDraftPrefix && (item.unit || item.defaultQty !== 1)) {
        metaParts.push(formatQty(item.defaultQty, item.unit));
      }
      if (complexity.hasMultiplePersons && item.source === 'override') {
        metaParts.push(`Angepasst (${activeClient.name})`);
      }
      if (complexity.hasMultiplePersons && item.source === 'client') {
        metaParts.push(`Nur ${activeClient.name}`);
      }
      if (metaParts.length === 0) {
        metaParts.push(CATEGORY_MAP[item.category]?.label || 'Sonstiges');
      }
      const metaEl = el('span', 'suggestion-meta', metaParts.join(' · '));

      textWrap.append(nameEl, metaEl);
      btn.appendChild(textWrap);

      if (draftQtyLabel) {
        btn.appendChild(el('span', 'row-meta-tag suggestion-draft-tag', draftQtyLabel));
      }

      const onList = findListItemForCatalog(shopList, item);
      if (onList) {
        if (onList.status === 'open') {
          const label = onList.unit
            ? formatQty(onList.qty, onList.unit)
            : `×${formatNumberDeAT(onList.qty)}`;
          btn.appendChild(el('span', 'row-meta-tag tag-emerald', label));
        } else if (onList.status === 'out_of_stock') {
          btn.appendChild(el('span', 'row-meta-tag tag-warn', 'Reaktivieren'));
        } else {
          btn.appendChild(el('span', 'row-meta-tag tag-muted', 'Reaktivieren'));
        }
      }

      btn.addEventListener('click', () => {
        actions.onSelectCatalogSuggestion(item, draft);
      });
      frag.appendChild(btn);
    }

    if (!hasExactMatch) {
      const autoCat = categorizeItem(searchTerm, state.learnedCategories, draft?.note || '');
      const catLabel = CATEGORY_MAP[autoCat]?.label || 'Sonstiges';
      const createBtn = el('button', 'suggestion-item is-create');
      createBtn.type = 'button';
      createBtn.setAttribute('role', 'option');

      const textWrap = el('div', 'suggestion-text');
      textWrap.append(
        el('span', 'suggestion-name', `+ „${q}“ hinzufügen`),
        el(
          'span',
          'suggestion-meta',
          complexity.isSimpleMode
            ? `Kategorie: ${catLabel}`
            : `Kategorie: ${catLabel} · für „${activeShop.name}“`
        )
      );
      createBtn.appendChild(textWrap);
      createBtn.addEventListener('click', () => {
        actions.onQuickSubmit(q);
      });
      frag.appendChild(createBtn);
    }

    dom.suggestionsPopover.replaceChildren(frag);
    dom.suggestionsPopover.hidden = false;
  }

  // --- Rendering: Tab 1 Einkaufsliste + Swipe-Gesten ---

  function attachSwipeGesture(li, rowEl, item) {
    const LOCK_PX = 10;
    const AXIS_RATIO = 1.3;
    const THRESHOLD_PX = 72;
    const MAX_PX = 128;

    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let gestureState = 'idle'; // 'idle' | 'pending' | 'horizontal' | 'vertical'
    let crossedThreshold = false;
    let suppressClickUntil = 0;

    function resetVisual(animate) {
      li.classList.remove(
        'is-swiping-right',
        'is-swiping-left',
        'is-threshold-right',
        'is-threshold-left'
      );
      if (animate) {
        rowEl.classList.add('is-animating');
      } else {
        rowEl.classList.remove('is-animating');
      }
      rowEl.style.transform = '';
    }

    rowEl.addEventListener(
      'click',
      (e) => {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );

    rowEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.qty-stepper, .qty-compact-btn')) return;
      // Bewusst KEIN setPointerCapture und KEIN preventDefault bei pointerdown,
      // damit vertikales Touch-Scrollen sofort und nativ anläuft.
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      currentDx = 0;
      gestureState = 'pending';
      crossedThreshold = false;
      rowEl.classList.remove('is-animating');
    });

    rowEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId || gestureState === 'idle' || gestureState === 'vertical') {
        return;
      }

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (gestureState === 'pending') {
        // Vertikales Wischen sofort erkennen und Swipe abbrechen, ohne preventDefault()
        if (absDy >= 6 && absDy > absDx) {
          gestureState = 'vertical';
          pointerId = null;
          resetVisual(false);
          return;
        }
        if (absDx < LOCK_PX && absDy < LOCK_PX) return;
        if (absDx > absDy * AXIS_RATIO) {
          gestureState = 'horizontal';
          try {
            rowEl.setPointerCapture(pointerId);
          } catch {
            // Ignorieren, falls Pointer nicht mehr aktiv
          }
        } else {
          gestureState = 'vertical';
          pointerId = null;
          resetVisual(false);
          return;
        }
      }

      // Bei bereits ausverkauftem Artikel: Links-Swipe gedämpft, keine Aktion
      let clampedDx = dx;
      if (item.status === 'out_of_stock' && clampedDx < 0) {
        clampedDx = Math.max(-24, clampedDx * 0.25);
      } else if (clampedDx > MAX_PX) {
        clampedDx = MAX_PX + (clampedDx - MAX_PX) * 0.2;
      } else if (clampedDx < -MAX_PX) {
        clampedDx = -MAX_PX + (clampedDx + MAX_PX) * 0.2;
      }

      currentDx = clampedDx;
      rowEl.style.transform = `translate3d(${clampedDx}px, 0, 0)`;

      const isRight = clampedDx > 0;
      const isLeft = clampedDx < 0 && item.status !== 'out_of_stock';
      li.classList.toggle('is-swiping-right', isRight);
      li.classList.toggle('is-swiping-left', isLeft);

      const hitRight = clampedDx > THRESHOLD_PX;
      const hitLeft = clampedDx < -THRESHOLD_PX && item.status !== 'out_of_stock';
      li.classList.toggle('is-threshold-right', hitRight);
      li.classList.toggle('is-threshold-left', hitLeft);

      const nowThreshold = hitRight || hitLeft;
      if (nowThreshold && !crossedThreshold) {
        crossedThreshold = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
      } else if (!nowThreshold) {
        crossedThreshold = false;
      }
    });

    function finishGesture(cancelled) {
      if (pointerId === null) return;
      const capturedId = pointerId;
      const wasHorizontal = gestureState === 'horizontal';
      const finalDx = currentDx;

      pointerId = null;
      gestureState = 'idle';
      currentDx = 0;

      if (wasHorizontal && typeof rowEl.releasePointerCapture === 'function') {
        try {
          if (!rowEl.hasPointerCapture || rowEl.hasPointerCapture(capturedId)) {
            rowEl.releasePointerCapture(capturedId);
          }
        } catch {
          // Ignorieren
        }
      }

      if (!wasHorizontal) return;
      suppressClickUntil = Date.now() + 320;

      if (!cancelled && finalDx > THRESHOLD_PX) {
        resetVisual(false);
        actions.onSwipeRight(item);
        return;
      }
      if (!cancelled && finalDx < -THRESHOLD_PX && item.status !== 'out_of_stock') {
        resetVisual(false);
        actions.onSwipeLeft(item);
        return;
      }

      resetVisual(true);
    }

    rowEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      finishGesture(false);
    });

    rowEl.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pointerId) return;
      finishGesture(true);
    });
  }

  function buildListRow(item) {
    const li = el('li', 'swipe-item');

    const bgRight = el('div', 'swipe-bg swipe-bg-right');
    bgRight.setAttribute('aria-hidden', 'true');
    bgRight.append(
      ICONS.check(),
      el('span', '', item.status === 'open' ? 'Erledigt' : 'Wieder öffnen')
    );

    const bgLeft = el('div', 'swipe-bg swipe-bg-left');
    bgLeft.setAttribute('aria-hidden', 'true');
    bgLeft.append(el('span', '', 'Ausverkauft'), ICONS.warn());

    const rowEl = el('div', 'list-row swipe-content');
    if (item.status === 'done') rowEl.classList.add('is-done');
    if (item.status === 'out_of_stock') rowEl.classList.add('is-out-of-stock');

    const checkBtn = el('button', 'row-check-btn');
    checkBtn.type = 'button';
    checkBtn.setAttribute(
      'aria-label',
      item.status === 'done'
        ? `${item.name} wieder öffnen`
        : item.status === 'out_of_stock'
          ? `${item.name} wieder auf Offen setzen`
          : `${item.name} abhaken`
    );
    const circle = el('span', 'check-circle');
    if (item.status === 'done') {
      circle.appendChild(ICONS.check());
    } else if (item.status === 'out_of_stock') {
      circle.appendChild(ICONS.warn());
    }
    checkBtn.appendChild(circle);
    checkBtn.addEventListener('click', () => actions.onToggleItemCheck(item));

    const bodyBtn = el('button', 'row-body-btn');
    bodyBtn.type = 'button';
    bodyBtn.setAttribute('aria-label', `${item.name} bearbeiten`);

    const titleLine = el('div', 'row-title-line');
    titleLine.appendChild(el('span', 'row-name', item.name));
    if (item.status === 'out_of_stock') {
      titleLine.appendChild(el('span', 'row-meta-tag tag-warn', 'Ausverkauft'));
    }
    bodyBtn.appendChild(titleLine);

    if (item.note) {
      bodyBtn.appendChild(el('span', 'row-note', item.note));
    }
    bodyBtn.addEventListener('click', () => actions.onOpenItemDetail(item));

    rowEl.append(checkBtn, bodyBtn);

    if (item.status === 'done') {
      if (item.unit) {
        rowEl.appendChild(el('span', 'done-qty-pill', formatQty(item.qty, item.unit)));
      } else if (item.qty !== 1) {
        rowEl.appendChild(el('span', 'done-qty-pill', `×${formatNumberDeAT(item.qty)}`));
      }
    } else {
      const qtyLabel = item.unit
        ? formatQty(item.qty, item.unit)
        : `${formatNumberDeAT(item.qty)}×`;
      const isEmphasized = Boolean(item.unit) || item.qty !== 1;
      const qtyBtn = el(
        'button',
        isEmphasized ? 'qty-compact-btn is-emphasized' : 'qty-compact-btn',
        qtyLabel
      );
      qtyBtn.type = 'button';
      qtyBtn.setAttribute(
        'aria-label',
        `Menge und Einheit für ${item.name} ändern (${formatQty(item.qty, item.unit)})`
      );
      qtyBtn.addEventListener('click', () => actions.onOpenQtyUnitSheet(item));
      rowEl.appendChild(qtyBtn);
    }

    li.append(bgRight, bgLeft, rowEl);
    attachSwipeGesture(li, rowEl, item);

    return li;
  }

  // --- Rendering: Einkaufsliste (Tab list) ---

  function renderShoppingList(state) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = getActiveShop(state.activeClientId);
    const list = getListForShop(state.activeClientId, activeShop.id);
    const photoCount = getPhotoCountForShop(state.activeClientId, activeShop.id);

    const view = el('div', 'shopping-view');
    view.id = 'view-shopping';

    const paperStyle = normalizePaperStyle(state.settings?.paperStyle);
    const notepad = el(
      'div',
      paperStyle === 'paper' ? 'notepad-sheet is-paper' : 'notepad-sheet'
    );
    if (activeClient?.color) {
      notepad.style.setProperty('--note-margin-color', activeClient.color);
    }

    if (activeShop?.note) {
      const noteBanner = el('div', 'shop-note-banner');
      const noteBodyBtn = el('button', 'shop-note-body');
      noteBodyBtn.type = 'button';
      noteBodyBtn.setAttribute('aria-label', 'Zettel-Hinweis bearbeiten');
      noteBodyBtn.append(
        ICONS.warn(),
        el('span', 'shop-note-text', activeShop.note)
      );
      noteBodyBtn.addEventListener('click', () => openShopNoteSheet(activeShop));

      const noteClearBtn = el('button', 'shop-note-clear');
      noteClearBtn.type = 'button';
      noteClearBtn.setAttribute('aria-label', 'Hinweis entfernen');
      noteClearBtn.appendChild(ICONS.close());
      noteClearBtn.addEventListener('click', () => actions.onClearShopNote?.());

      noteBanner.append(noteBodyBtn, noteClearBtn);
      notepad.appendChild(noteBanner);
    }

    if (photoCount > 0) {
      const chip = el('button', 'photo-banner-chip');
      chip.type = 'button';
      const left = el('span', 'photo-banner-left');
      left.append(
        ICONS.camera(),
        el('span', '', photoCount === 1 ? 'Foto-Zettel (1)' : `Foto-Zettel (${photoCount})`)
      );
      chip.append(left, el('span', 'photo-banner-action', 'Öffnen ›'));
      chip.addEventListener('click', () => actions.onOpenPhotoViewer());
      notepad.appendChild(chip);
    }

    function buildBottomActionSection() {
      const btnState = getShoppingActionButtonState(list, photoCount);
      if (!btnState.visible) {
        clearCompleteArm();
        return null;
      }

      const wrap = el('div', 'shopping-complete-wrap');

      const scopeKey = `${activeClient.id}:${activeShop.id}`;
      if (completeArmedKey && completeArmedKey !== scopeKey) {
        clearCompleteArm();
      }

      const btn = el(
        'button',
        btnState.isAllDone
          ? 'btn btn-primary btn-block shopping-complete-btn is-primary'
          : 'btn btn-block shopping-complete-btn is-neutral'
      );
      btn.type = 'button';

      function syncBtnVisual() {
        const isArmed = completeArmedKey === scopeKey;
        btn.classList.toggle('is-armed', isArmed);
        btn.replaceChildren();
        if (isArmed) {
          btn.appendChild(el('span', '', 'Nochmal tippen zum Leeren'));
          btn.setAttribute('aria-label', 'Nochmal tippen zum Leeren der Einkaufsliste');
        } else {
          btn.appendChild(ICONS.check());
          btn.appendChild(el('span', '', btnState.label));
          btn.setAttribute('aria-label', btnState.label);
        }
      }

      syncBtnVisual();

      btn.addEventListener('click', () => {
        if (completeArmedKey !== scopeKey) {
          clearCompleteArm();
          completeArmedKey = scopeKey;
          syncBtnVisual();
          completeArmTimer = setTimeout(() => {
            clearCompleteArm();
            syncBtnVisual();
          }, 3000);
          return;
        }
        clearCompleteArm();
        actions.onClearShoppingList();
      });

      wrap.appendChild(btn);
      return wrap;
    }

    if (list.length === 0) {
      const emptyCenter = el('div', 'empty-minimal');
      emptyCenter.appendChild(el('span', 'empty-minimal-label', 'Liste ist leer'));
      notepad.appendChild(emptyCenter);
      view.appendChild(notepad);

      const completeSection = buildBottomActionSection();
      if (completeSection) {
        view.appendChild(completeSection);
      }

      dom.mainContent.replaceChildren(view);
      return;
    }

    const openItems = list.filter((i) => i.status === 'open');
    const outOfStockItems = list
      .filter((i) => i.status === 'out_of_stock')
      .sort((a, b) => compareDeAT(a.name, b.name));
    const doneItems = list
      .filter((i) => i.status === 'done')
      .sort((a, b) => compareDeAT(a.name, b.name));

    const orderedCategories = getOrderedCategories(state);
    const categoriesWrap = el('div', 'shopping-categories-wrap');

    for (const cat of orderedCategories) {
      const catItems = openItems
        .filter((i) => i.category === cat.id)
        .sort((a, b) => compareDeAT(a.name, b.name));
      if (catItems.length === 0) continue;

      const section = el('section', 'category-section');
      section.dataset.catId = cat.id;
      const header = el('div', 'section-header');

      const headerLeft = el('div', 'section-header-left');
      const grip = el('span', 'drag-handle is-compact');
      grip.setAttribute('role', 'button');
      grip.setAttribute('aria-label', `Kategorie ${cat.label} verschieben`);
      grip.setAttribute('title', 'Kategorie verschieben');
      grip.appendChild(ICONS.grip());
      headerLeft.append(grip, el('h2', 'section-title', cat.label));

      const divider = el('span', 'section-divider');
      divider.setAttribute('aria-hidden', 'true');
      header.append(headerLeft, divider, el('span', 'section-count', String(catItems.length)));

      const ul = el('ul', 'item-list');
      for (const item of catItems) {
        ul.appendChild(buildListRow(item));
      }
      section.append(header, ul);
      categoriesWrap.appendChild(section);
    }

    if (categoriesWrap.children.length > 0) {
      if (categoriesWrap.children.length > 1) {
        attachVerticalHandleDrag(categoriesWrap, {
          itemSelector: '.category-section[data-cat-id]',
          handleSelector: '.drag-handle',
          idAttr: 'data-cat-id',
          scrollContainer: dom.mainContent,
          onDragStart: () => {
            categoriesWrap.classList.add('is-reordering-categories');
          },
          onDragEnd: () => {
            categoriesWrap.classList.remove('is-reordering-categories');
          },
          onReorder: (visibleCategoryIds) => {
            actions.onReorderCategories(visibleCategoryIds);
          },
        });
      }
      notepad.appendChild(categoriesWrap);
    }

    if (outOfStockItems.length > 0) {
      const oosSection = el('section', 'section-out-of-stock');
      const header = el('div', 'section-header');
      const oosDivider = el('span', 'section-divider');
      oosDivider.setAttribute('aria-hidden', 'true');
      header.append(
        el('h2', 'section-title', 'Ausverkauft'),
        oosDivider,
        el('span', 'section-count', String(outOfStockItems.length))
      );
      const ul = el('ul', 'item-list');
      for (const item of outOfStockItems) {
        ul.appendChild(buildListRow(item));
      }
      oosSection.append(header, ul);
      notepad.appendChild(oosSection);
    }

    if (doneItems.length > 0) {
      const doneOpen = state.settings?.doneSectionOpen !== false;
      const doneSection = el('section', 'section-done');
      const header = el('div', 'section-done-header');

      const toggleBtn = el('button', 'section-toggle-btn');
      toggleBtn.type = 'button';
      toggleBtn.setAttribute('aria-expanded', String(doneOpen));
      toggleBtn.append(
        ICONS.chevron(),
        el('span', '', `Erledigt (${doneItems.length})`)
      );
      toggleBtn.addEventListener('click', () => actions.onToggleDoneSection(!doneOpen));

      const clearDoneBtn = el('button', 'text-action-btn', 'Entfernen');
      clearDoneBtn.type = 'button';
      clearDoneBtn.addEventListener('click', () => actions.onClearDoneItems());

      header.append(toggleBtn, clearDoneBtn);
      doneSection.appendChild(header);

      if (doneOpen) {
        const ul = el('ul', 'item-list');
        for (const item of doneItems) {
          ul.appendChild(buildListRow(item));
        }
        doneSection.appendChild(ul);
      }

      notepad.appendChild(doneSection);
    }

    view.appendChild(notepad);

    const completeSection = buildBottomActionSection();
    if (completeSection) {
      view.appendChild(completeSection);
    }

    dom.mainContent.replaceChildren(view);
  }

  /**
   * Scroll-sicherer Links-Swipe für Katalog-Karten in den Scopes <Geschäft> und <Klient> (v12).
   * - Kein setPointerCapture und kein preventDefault bei pointerdown.
   * - Achsen-Lock erst ab |dx| > 10px && |dx| > |dy| * 1.3 (nur nach links).
   * - Bei pointercancel sauberer Reset ohne hängende Zustände.
   */
  function attachCatalogLeftSwipe(li, rowEl, { onSwipeRemove }) {
    const LOCK_PX = 10;
    const AXIS_RATIO = 1.3;
    const THRESHOLD_PX = 72;
    const MAX_PX = 128;

    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let gestureState = 'idle'; // 'idle' | 'pending' | 'horizontal' | 'vertical'
    let crossedThreshold = false;
    let suppressClickUntil = 0;

    function resetVisual(animate) {
      li.classList.remove('is-swiping-left', 'is-threshold-left');
      if (animate) {
        rowEl.classList.add('is-animating');
      } else {
        rowEl.classList.remove('is-animating');
      }
      rowEl.style.transform = '';
    }

    rowEl.addEventListener(
      'click',
      (e) => {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );

    rowEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.catalog-row-actions')) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      currentDx = 0;
      gestureState = 'pending';
      crossedThreshold = false;
      rowEl.classList.remove('is-animating');
    });

    rowEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId || gestureState === 'idle' || gestureState === 'vertical') {
        return;
      }
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (gestureState === 'pending') {
        if (absDy >= 6 && absDy > absDx) {
          gestureState = 'vertical';
          pointerId = null;
          resetVisual(false);
          return;
        }
        if (absDx < LOCK_PX && absDy < LOCK_PX) return;
        if (dx < 0 && absDx > absDy * AXIS_RATIO) {
          gestureState = 'horizontal';
          try {
            rowEl.setPointerCapture(pointerId);
          } catch {
            // ignore
          }
        } else {
          gestureState = 'vertical';
          pointerId = null;
          resetVisual(false);
          return;
        }
      }

      let clampedDx = Math.min(0, dx);
      if (clampedDx < -MAX_PX) {
        clampedDx = -MAX_PX + (clampedDx + MAX_PX) * 0.2;
      }

      currentDx = clampedDx;
      rowEl.style.transform = `translate3d(${clampedDx}px, 0, 0)`;

      const isLeft = clampedDx < 0;
      const hitLeft = clampedDx < -THRESHOLD_PX;
      li.classList.toggle('is-swiping-left', isLeft);
      li.classList.toggle('is-threshold-left', hitLeft);

      if (hitLeft && !crossedThreshold) {
        crossedThreshold = true;
        navigator.vibrate?.(12);
      } else if (!hitLeft) {
        crossedThreshold = false;
      }
    });

    function finishGesture(cancelled) {
      if (pointerId === null) return;
      const capturedId = pointerId;
      const wasHorizontal = gestureState === 'horizontal';
      const finalDx = currentDx;

      pointerId = null;
      gestureState = 'idle';
      currentDx = 0;

      if (wasHorizontal && typeof rowEl.releasePointerCapture === 'function') {
        try {
          if (!rowEl.hasPointerCapture || rowEl.hasPointerCapture(capturedId)) {
            rowEl.releasePointerCapture(capturedId);
          }
        } catch {
          // ignore
        }
      }

      if (wasHorizontal) {
        suppressClickUntil = Date.now() + 250;
      }

      if (!cancelled && wasHorizontal && finalDx < -THRESHOLD_PX) {
        resetVisual(false);
        onSwipeRemove?.();
        return;
      }

      resetVisual(true);
    }

    rowEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      finishGesture(false);
    });
    rowEl.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pointerId) return;
      finishGesture(true);
    });
  }

  // --- Rendering: Tab 2 Auswahlliste (dreistufig kuratiert + 1-Tap-Toggle + übergreifende Suche) ---

  let unusedPurgeArmed = false;
  let unusedPurgeTimer = null;

  function clearUnusedPurgeArm() {
    unusedPurgeArmed = false;
    if (unusedPurgeTimer) {
      clearTimeout(unusedPurgeTimer);
      unusedPurgeTimer = null;
    }
  }

  function renderCatalogView(state, viewState) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = getActiveShop(state.activeClientId);
    const shopList = getListForShop(state.activeClientId, activeShop.id);
    const mergedAll = mergeCatalogForClient(state, state.activeClientId);

    const complexity = getUiComplexityState(state);
    const { isSimpleMode } = complexity;
    const hasNamedShop = Boolean(activeShop && activeShop.id !== DEFAULT_SHOP_ID);
    const isPickMode = !isSimpleMode && Boolean(viewState.selectionPickMode);
    const pickTarget = isPickMode
      ? viewState.selectionPickTarget === 'shop' && hasNamedShop
        ? 'shop'
        : 'client'
      : null;
    const effectiveScope = isSimpleMode
      ? 'all'
      : viewState.catalogScope === 'shop' && !hasNamedShop
        ? 'client'
        : viewState.catalogScope || 'all';
    const counts = getCatalogScopeCounts(state, activeClient.id, activeShop.id);

    // v15/v23: Ungenutzte Gesamtkatalog-Artikel (nur in Gesamt außerhalb von selectionPickMode und nicht beim leeren Erststart)
    const unusedBaseItems = getUnusedBaseCatalogItems(state);
    const unusedCount = unusedBaseItems.length;
    const unusedIdSet = new Set(unusedBaseItems.map((b) => b.id));
    const canShowUnusedFilter =
      !isPickMode && effectiveScope === 'all' && shouldShowUnusedCatalogFilter(state);

    if (viewState.catalogCategory === UNUSED_CATEGORY_FILTER && !canShowUnusedFilter) {
      viewState.catalogCategory = 'all';
      clearUnusedPurgeArm();
    }
    const isUnusedView =
      canShowUnusedFilter && viewState.catalogCategory === UNUSED_CATEGORY_FILTER;
    if (!isUnusedView) {
      clearUnusedPurgeArm();
    }

    const frag = document.createDocumentFragment();

    // Sticky-Header: Bestückungs-Banner ODER Ebenen-Umschalter (+ Aktionszeile) + Kategorie-Chips / "+ Neu"
    const stickyHeader = el('div', 'catalog-sticky-header');

    if (isPickMode) {
      const banner = el('div', 'pick-mode-banner');
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Artikel auswählen aktiv');

      const titleWrap = el('div', 'pick-mode-title-wrap');
      const dot = el('span', 'client-dot client-dot-sm');
      dot.style.backgroundColor = activeClient.color;
      const targetText =
        pickTarget === 'shop'
          ? `Artikel auswählen: ${activeClient.name} → ${activeShop.name}`
          : `Artikel auswählen: ${activeClient.name}`;
      const targetCount = pickTarget === 'shop' ? counts.shop : counts.client;

      titleWrap.append(
        dot,
        el('span', 'pick-mode-title', targetText),
        el('span', 'pick-mode-count', `(${targetCount})`)
      );

      const doneBtn = el('button', 'pick-done-btn', 'Fertig');
      doneBtn.type = 'button';
      doneBtn.addEventListener('click', () => actions.onExitSelectionPickMode());

      banner.append(titleWrap, doneBtn);
      stickyHeader.appendChild(banner);
    } else if (!isSimpleMode) {
      const scopeBar = el('div', 'catalog-scope-bar');
      scopeBar.setAttribute('role', 'tablist');
      scopeBar.setAttribute('aria-label', 'Auswahllisten-Ebene wählen');

      const scopeOptions = hasNamedShop
        ? [
            { id: 'shop', label: activeShop.name, count: counts.shop },
            { id: 'client', label: activeClient.name, count: counts.client },
            { id: 'all', label: 'Gesamt', count: counts.all },
          ]
        : [
            { id: 'client', label: activeClient.name, count: counts.client },
            { id: 'all', label: 'Gesamt', count: counts.all },
          ];

      for (const opt of scopeOptions) {
        const isActive = opt.id === effectiveScope;
        const btn = el('button', 'catalog-scope-btn');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(isActive));
        if (isActive) btn.classList.add('is-active');
        btn.append(
          el('span', 'catalog-scope-label', opt.label),
          el('span', 'catalog-scope-count', `(${opt.count})`)
        );
        btn.addEventListener('click', () => actions.onSelectCatalogScope(opt.id));
        scopeBar.appendChild(btn);
      }

      stickyHeader.appendChild(scopeBar);
    }

    const toolbar = el('div', 'catalog-toolbar');
    const strip = el('div', 'chip-strip');
    strip.setAttribute('role', 'tablist');
    strip.setAttribute('aria-label', 'Kategorie filtern');
    strip.addEventListener('scroll', () => {
      chipStripScrollLeft = strip.scrollLeft;
    });

    const allChip = el('button', 'filter-chip', 'Alle');
    allChip.type = 'button';
    if (viewState.catalogCategory === 'all') allChip.classList.add('is-active');
    allChip.addEventListener('click', () => actions.onSelectCatalogCategory('all'));
    strip.appendChild(allChip);

    if (canShowUnusedFilter) {
      const unusedChip = el(
        'button',
        'filter-chip is-unused-filter',
        `Ungenutzt (${unusedCount})`
      );
      unusedChip.type = 'button';
      if (isUnusedView) unusedChip.classList.add('is-active');
      unusedChip.addEventListener('click', () =>
        actions.onSelectCatalogCategory(UNUSED_CATEGORY_FILTER)
      );
      strip.appendChild(unusedChip);
    }

    for (const cat of getOrderedCategories(state, activeClient.id, activeShop.id)) {
      const chip = el('button', 'filter-chip', cat.shortLabel);
      chip.type = 'button';
      chip.dataset.catId = cat.id;
      if (viewState.catalogCategory === cat.id) chip.classList.add('is-active');
      chip.addEventListener('click', () => actions.onSelectCatalogCategory(cat.id));
      strip.appendChild(chip);
    }

    attachHorizontalLongPressDrag(strip, {
      itemSelector: '.filter-chip[data-cat-id]',
      idAttr: 'data-cat-id',
      onReorder: (orderedCategoryIds) => actions.onReorderCategories(orderedCategoryIds),
    });

    toolbar.append(strip);
    stickyHeader.appendChild(toolbar);

    if (isUnusedView) {
      const unusedBar = el('div', 'catalog-unused-bar');
      const countText =
        unusedCount === 1
          ? '1 ungenutzter Artikel'
          : `${unusedCount} ungenutzte Artikel`;
      const purgeBtn = el(
        'button',
        unusedPurgeArmed ? 'catalog-unused-purge-btn is-armed' : 'catalog-unused-purge-btn',
        unusedPurgeArmed ? `Nochmal tippen (${unusedCount} löschen)` : 'Alle entfernen'
      );
      purgeBtn.type = 'button';
      purgeBtn.addEventListener('click', () => {
        if (!unusedPurgeArmed) {
          unusedPurgeArmed = true;
          purgeBtn.classList.add('is-armed');
          purgeBtn.textContent = `Nochmal tippen (${unusedCount} löschen)`;
          if (unusedPurgeTimer) clearTimeout(unusedPurgeTimer);
          unusedPurgeTimer = setTimeout(() => {
            clearUnusedPurgeArm();
            purgeBtn.classList.remove('is-armed');
            purgeBtn.textContent = 'Alle entfernen';
          }, 3000);
          return;
        }
        clearUnusedPurgeArm();
        actions.onPurgeUnusedCatalogItems();
      });
      unusedBar.append(el('span', 'catalog-unused-hint', countText), purgeBtn);
      stickyHeader.appendChild(unusedBar);
    }

    frag.appendChild(stickyHeader);

    const resultsContainer = el('div', 'catalog-results');
    resultsContainer.setAttribute('data-catalog-results', 'true');
    renderCatalogResultsInto(resultsContainer, state, viewState);
    frag.appendChild(resultsContainer);

    dom.mainContent.replaceChildren(frag);
    strip.scrollLeft = chipStripScrollLeft;
  }

  function renderCatalogResultsInto(resultsContainer, state, viewState) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = getActiveShop(state.activeClientId);
    const shopList = getListForShop(state.activeClientId, activeShop.id);
    const mergedAll = mergeCatalogForClient(state, state.activeClientId);

    const complexity = getUiComplexityState(state);
    const { isSimpleMode } = complexity;
    const hasNamedShop = Boolean(activeShop && activeShop.id !== DEFAULT_SHOP_ID);
    const isPickMode = !isSimpleMode && Boolean(viewState.selectionPickMode);
    const pickTarget = isPickMode
      ? viewState.selectionPickTarget === 'shop' && hasNamedShop
        ? 'shop'
        : 'client'
      : null;
    const effectiveScope = isSimpleMode
      ? 'all'
      : viewState.catalogScope === 'shop' && !hasNamedShop
        ? 'client'
        : viewState.catalogScope || 'all';

    const unusedBaseItems = getUnusedBaseCatalogItems(state);
    const unusedIdSet = new Set(unusedBaseItems.map((b) => b.id));
    const canShowUnusedFilter =
      !isPickMode && effectiveScope === 'all' && shouldShowUnusedCatalogFilter(state);
    const isUnusedView =
      canShowUnusedFilter && viewState.catalogCategory === UNUSED_CATEGORY_FILTER;

    let primary;
    let secondary;
    if (isUnusedView) {
      const unusedMerged = mergedAll.filter((item) => item.baseId && unusedIdSet.has(item.baseId));
      primary = viewState.searchQuery.trim()
        ? searchMergedCatalog(unusedMerged, viewState.searchQuery)
        : unusedMerged;
      secondary = [];
    } else {
      const searchRes = isPickMode
        ? searchCatalogWithFallback(
            state,
            activeClient.id,
            activeShop.id,
            'all',
            viewState.searchQuery,
            viewState.catalogCategory
          )
        : searchCatalogWithFallback(
            state,
            activeClient.id,
            activeShop.id,
            effectiveScope,
            viewState.searchQuery,
            viewState.catalogCategory
          );
      primary = searchRes.primary;
      secondary = searchRes.secondary;
    }

    const frag = document.createDocumentFragment();
    const q = viewState.searchQuery.trim();
    const normQ = normalizeItemName(q);

    if (mergedAll.length === 0 && !q) {
      const empty = el('section', 'empty-state');
      const iconWrap = el('div', 'empty-state-icon');
      iconWrap.appendChild(ICONS.grid());
      empty.append(
        iconWrap,
        el('h2', 'empty-state-title', 'Auswahlliste ist noch leer'),
        el(
          'p',
          'empty-state-desc',
          'Lege Grundkatalog-Artikel für alle Personen an oder erstelle eigene Einträge.'
        )
      );
      const actWrap = el('div', 'empty-state-actions');
      const createFirstBtn = el('button', 'btn btn-primary', '+ Ersten Artikel anlegen');
      createFirstBtn.type = 'button';
      createFirstBtn.addEventListener('click', () => actions.onOpenNewCatalogItem(''));
      actWrap.appendChild(createFirstBtn);
      empty.appendChild(actWrap);
      frag.appendChild(empty);
      resultsContainer.replaceChildren(frag);
      return;
    }

    function buildCatalogRow(item, { allowSwipeRemove = false, rowScope = effectiveScope } = {}) {
      const onList = findListItemForCatalog(shopList, item);
      const isOpenOnList = Boolean(onList && onList.status === 'open');

      const rowEl = el(allowSwipeRemove ? 'div' : 'li', 'catalog-row');
      if (allowSwipeRemove) rowEl.classList.add('is-swipeable');
      if (isOpenOnList) rowEl.classList.add('is-on-list');

      const mainBtn = el('button', 'catalog-row-main');
      mainBtn.type = 'button';
      mainBtn.setAttribute('aria-pressed', String(isOpenOnList));
      mainBtn.setAttribute(
        'aria-label',
        isOpenOnList
          ? `${item.name} von Liste „${activeShop.name}“ entfernen`
          : `${item.name} auf Liste „${activeShop.name}“ legen`
      );

      const titleLine = el('div', 'row-title-line');
      if (item.source === 'override' || item.source === 'client') {
        const titleDot = el('span', 'client-dot client-dot-sm');
        titleDot.style.backgroundColor = activeClient.color;
        titleDot.setAttribute(
          'title',
          item.source === 'override'
            ? `Angepasst für ${activeClient.name}`
            : `Nur für ${activeClient.name}`
        );
        titleLine.appendChild(titleDot);
      }
      titleLine.appendChild(el('span', 'row-name', item.name));
      mainBtn.appendChild(titleLine);

      // Zweite Zeile NUR anzeigen, wenn eine echte Notiz vorhanden ist (keine Kategorie-Unterzeile!)
      if (item.note && item.note.trim().length > 0) {
        mainBtn.appendChild(el('span', 'row-note', item.note.trim()));
      }

      mainBtn.addEventListener('click', () => actions.onToggleCatalogItem(item));

      const actionsWrap = el('div', 'catalog-row-actions');

      if (!isSimpleMode) {
        const assignBtn = el('button', 'icon-btn catalog-action-btn');
        assignBtn.type = 'button';
        assignBtn.setAttribute('aria-label', `${item.name} Auswahllisten zuordnen`);
        assignBtn.setAttribute('title', 'Auswahllisten zuordnen');
        if (effectiveScope === 'all') {
          const curatedIn = isItemInActiveCuratedSelection(
            state,
            item,
            activeClient.id,
            activeShop.id
          );
          if (curatedIn) {
            assignBtn.classList.add('is-in-selection');
            assignBtn.setAttribute(
              'title',
              curatedIn === 'shop'
                ? `In Auswahlliste „${activeShop.name}“`
                : `In Auswahlliste „${activeClient.name}“`
            );
          }
        }
        assignBtn.appendChild(ICONS.assign());
        assignBtn.addEventListener('click', () => actions.onOpenAssignSelectionsSheet(item));
        actionsWrap.appendChild(assignBtn);
      }

      const editBtn = el('button', 'icon-btn catalog-action-btn');
      editBtn.type = 'button';
      editBtn.setAttribute('aria-label', `${item.name} bearbeiten`);
      editBtn.setAttribute('title', 'Bearbeiten');
      editBtn.appendChild(ICONS.edit());
      editBtn.addEventListener('click', () => actions.onOpenCatalogItemEditor(item, rowScope));

      actionsWrap.appendChild(editBtn);

      if (isOpenOnList) {
        const checkCircle = el('span', 'catalog-check-circle');
        checkCircle.setAttribute('aria-hidden', 'true');
        checkCircle.appendChild(ICONS.check());
        rowEl.append(mainBtn, checkCircle, actionsWrap);
      } else {
        rowEl.append(mainBtn, actionsWrap);
      }

      if (!allowSwipeRemove) {
        return rowEl;
      }

      const li = el('li', 'swipe-item');
      const removeLabel =
        rowScope === 'shop'
          ? `Aus „${activeShop.name}“ entfernen`
          : `Aus „${activeClient.name}“ entfernen`;
      const bgLeft = el('div', 'swipe-bg swipe-bg-left is-remove', removeLabel);
      li.append(bgLeft, rowEl);

      attachCatalogLeftSwipe(li, rowEl, {
        onSwipeRemove: () => {
          if (rowScope === 'shop') {
            actions.onRemoveFromShopSelection(item, activeClient.id, activeShop.id);
          } else {
            actions.onRemoveFromClientSelection(item, activeClient.id);
          }
        },
      });

      return li;
    }

    function buildPickCatalogRow(item) {
      const li = document.createElement('li');
      const isClientOnly = item.baseId === null;
      const indirectShops =
        pickTarget === 'client'
          ? getIndirectShopNamesForItem(state, item, activeClient.id)
          : [];
      const isDirectlyPicked =
        pickTarget === 'shop'
          ? isItemInShopSelection(state, item, activeClient.id, activeShop.id)
          : isClientOnly || isItemInClientSelection(state, item, activeClient.id);
      const isIndirectOnly =
        pickTarget === 'client' && !isDirectlyPicked && indirectShops.length > 0;

      const btn = el('button', 'catalog-pick-row');
      btn.type = 'button';
      if (isDirectlyPicked) {
        btn.classList.add('is-picked');
      } else if (isIndirectOnly) {
        btn.classList.add('is-picked-indirect');
      }
      btn.setAttribute('aria-pressed', String(isDirectlyPicked));
      const targetName = pickTarget === 'shop' ? activeShop.name : activeClient.name;
      btn.setAttribute(
        'aria-label',
        isDirectlyPicked
          ? `${item.name} aus Auswahlliste „${targetName}“ entfernen`
          : `${item.name} in Auswahlliste „${targetName}“ aufnehmen`
      );

      const content = el('div', 'catalog-pick-content');
      const titleLine = el('div', 'row-title-line');
      if (item.source === 'override' || item.source === 'client') {
        const titleDot = el('span', 'client-dot client-dot-sm');
        titleDot.style.backgroundColor = activeClient.color;
        titleLine.appendChild(titleDot);
      }
      titleLine.appendChild(el('span', 'row-name', item.name));
      content.appendChild(titleLine);

      if (item.note && item.note.trim().length > 0) {
        content.appendChild(el('span', 'row-note', item.note.trim()));
      }

      const meta = el('div', 'catalog-pick-meta');
      if (pickTarget === 'client') {
        if (indirectShops.length > 0) {
          const viaText =
            indirectShops.length <= 2
              ? `via ${indirectShops.join(', ')}`
              : `via ${indirectShops[0]} +${indirectShops.length - 1}`;
          const viaBadge = el('span', 'pick-via-badge', viaText);
          viaBadge.setAttribute('title', `Bereits in: ${indirectShops.join(', ')}`);
          meta.appendChild(viaBadge);
        } else if (isClientOnly) {
          meta.appendChild(el('span', 'pick-via-badge', 'Eigener'));
        }
      }

      const checkCircle = el('span', 'pick-check-circle');
      checkCircle.setAttribute('aria-hidden', 'true');
      if (isDirectlyPicked) {
        checkCircle.appendChild(ICONS.check());
      }
      meta.appendChild(checkCircle);

      btn.append(content, meta);
      btn.addEventListener('click', () => actions.onTogglePickSelectionItem(item));
      li.appendChild(btn);
      return li;
    }

    if (primary.length > 0) {
      const ul = el('ul', 'item-list');
      const allowPrimarySwipe =
        !isPickMode && (effectiveScope === 'shop' || effectiveScope === 'client');
      for (const item of primary) {
        ul.appendChild(
          isPickMode
            ? buildPickCatalogRow(item)
            : buildCatalogRow(item, {
                allowSwipeRemove: allowPrimarySwipe,
                rowScope: effectiveScope,
              })
        );
      }
      frag.appendChild(ul);
    }

    if (!isPickMode && secondary.length > 0) {
      const divider = el('div', 'catalog-section-divider');
      divider.append(
        el('span', '', 'Weitere Treffer im Gesamtkatalog'),
        el('span', 'section-count', String(secondary.length))
      );
      frag.appendChild(divider);

      const ulSec = el('ul', 'item-list');
      for (const item of secondary) {
        ulSec.appendChild(
          buildCatalogRow(item, { allowSwipeRemove: false, rowScope: 'all' })
        );
      }
      frag.appendChild(ulSec);
    }

    if (primary.length === 0 && secondary.length === 0 && !q) {
      if (!isPickMode && effectiveScope !== 'all' && viewState.catalogCategory === 'all') {
        const scopeName =
          effectiveScope === 'shop' ? activeShop.name : activeClient.name;
        const emptyScope = el('section', 'empty-state');
        const iconWrap = el('div', 'empty-state-icon');
        iconWrap.appendChild(ICONS.grid());
        emptyScope.append(
          iconWrap,
          el('h2', 'empty-state-title', `Auswahlliste „${scopeName}“ ist noch leer`),
          el(
            'p',
            'empty-state-desc',
            'Tippe unten auf den Button, um Artikel per 1-Tap aus dem Gesamtkatalog auszuwählen.'
          )
        );
        const actWrap = el('div', 'empty-state-actions');
        const toAllBtn = el('button', 'btn btn-primary', 'Artikel aus Gesamt zuordnen');
        toAllBtn.type = 'button';
        toAllBtn.addEventListener('click', () =>
          actions.onEnterSelectionPickMode(effectiveScope)
        );
        actWrap.appendChild(toAllBtn);
        emptyScope.appendChild(actWrap);
        frag.appendChild(emptyScope);
      } else {
        const emptyCat = el('section', 'empty-state');
        emptyCat.append(
          el('h2', 'empty-state-title', 'Keine Artikel in dieser Kategorie'),
          el(
            'p',
            'empty-state-desc',
            isPickMode
              ? 'Wähle eine andere Kategorie oder tippe oben auf „+ Neu“.'
              : 'Wähle eine andere Kategorie oder wechsle auf „Gesamt“.'
          )
        );
        frag.appendChild(emptyCat);
      }
    }

    const hasExactMatch = mergedAll.some((m) => normalizeItemName(m.name) === normQ);
    if (q && !hasExactMatch) {
      const autoCat = categorizeItem(q, state.learnedCategories);
      const quickCreate = el('button', 'quick-create-card');
      quickCreate.type = 'button';
      quickCreate.append(
        el('span', '', `+ „${q}“ im Katalog anlegen`),
        el('span', 'row-meta-tag tag-emerald', CATEGORY_MAP[autoCat]?.shortLabel || 'Sonstiges')
      );
      quickCreate.addEventListener('click', () => actions.onOpenNewCatalogItem(q));
      frag.appendChild(quickCreate);
    }

    resultsContainer.replaceChildren(frag);
  }

  // --- Bottom-Sheet: Direkt-Eingabe Menge & Einheit ---

  function openQtyUnitSheet(item) {
    openSheet(`Menge: ${item.name}`, (body, close) => {
      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      const editor = createQtyUnitEditor({
        initialQty: item.qty,
        initialUnit: item.unit,
        label: '',
      });
      form.appendChild(editor.element);

      const actionsWrap = el('div', 'sheet-actions');
      const saveBtn = el('button', 'btn btn-primary btn-block', 'Übernehmen');
      saveBtn.type = 'submit';
      actionsWrap.appendChild(saveBtn);
      form.appendChild(actionsWrap);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        actions.onSaveQtyAndUnit(item.id, editor.getQty(), editor.getUnit());
        close();
      });

      body.appendChild(form);
      setTimeout(() => editor.focusInput(), 20);
    });
  }

  // --- Bottom-Sheet: Geschäfte verwalten & anlegen (In-Place-Mehrfach-Löschen & Live-Undo, v24) ---

  function openShopsSheet(state, viewState = {}, options = {}) {
    const managedClientId = options.clientId || state.activeClientId;
    const initialClient =
      state.clients.find((c) => c.id === managedClientId) || state.clients[0];
    if (!initialClient) return;

    openSheet(`Geschäfte (${initialClient.name})`, (body, close, onClose, onRefresh) => {
      const listWrap = el('div', 'client-list');
      const suggField = el('div', 'form-field');
      suggField.appendChild(el('span', 'form-label', 'Schnell hinzufügen'));
      const suggWrap = el('div', 'suggestion-chips');
      suggField.appendChild(suggWrap);

      let armedShopId = null;
      let armTimer = null;
      function clearArm() {
        if (armTimer) {
          clearTimeout(armTimer);
          armTimer = null;
        }
        armedShopId = null;
      }
      onClose(clearArm);

      function renderShopsContent(curState, curViewState = {}) {
        const prevScrollTop = body.scrollTop;
        clearArm();

        const client =
          (curState?.clients || []).find((c) => c.id === managedClientId) || null;
        if (!client) {
          close();
          return;
        }
        const activeShop = getActiveShop(client.id);
        const shops = client.shops || [];
        const existingNorms = new Set(shops.map((s) => normalizeItemName(s.name)));

        const listFrag = document.createDocumentFragment();
        const delBtnsById = new Map();

        function disarmVisibleBtns() {
          for (const [, entry] of delBtnsById) {
            entry.btn.classList.remove('is-armed');
            entry.btn.replaceChildren(ICONS.trash());
            entry.btn.setAttribute('aria-label', `${entry.name} löschen`);
          }
        }

        for (const shop of shops) {
          const isActive = shop.id === activeShop.id;
          const shopItems = getListForShop(client.id, shop.id);
          const openCount = computeShopBadgeCount(
            curState,
            client.id,
            shop.id,
            curViewState.photoCountsByKey
          );
          const canDelete = shop.id !== DEFAULT_SHOP_ID && shops.length > 1;

          const row = el('div', 'client-row shop-manage-row');
          row.dataset.shopId = shop.id;
          if (isActive) row.classList.add('is-active');

          const grip = el('span', 'drag-handle');
          grip.setAttribute('role', 'button');
          grip.setAttribute('aria-label', `${shop.name} verschieben`);
          grip.setAttribute('title', 'Reihenfolge ändern');
          grip.appendChild(ICONS.grip());

          const selectBtn = el('button', 'client-row-select');
          selectBtn.type = 'button';
          const nameSpan = el('span', 'client-row-name', shop.name);
          const countSpan = el(
            'span',
            'client-row-count',
            openCount === 1 ? '1 offen' : `${openCount} offen`
          );
          selectBtn.append(nameSpan, countSpan);
          if (isActive) {
            const check = el('span', 'client-active-check');
            check.style.color = 'var(--accent-primary)';
            check.appendChild(ICONS.check());
            selectBtn.appendChild(check);
          }
          selectBtn.addEventListener('click', () => {
            actions.onSelectShop(shop.id, client.id);
            close();
          });

          const editBtn = el('button', 'icon-btn');
          editBtn.type = 'button';
          editBtn.setAttribute('aria-label', `${shop.name} bearbeiten`);
          editBtn.appendChild(ICONS.edit());
          editBtn.addEventListener('click', () => {
            openEditShopSheet(shop, canDelete, shopItems.length, client.id, options);
          });

          row.append(grip, selectBtn, editBtn);

          if (canDelete) {
            const delBtn = el('button', 'icon-btn row-delete-btn');
            delBtn.type = 'button';
            delBtn.setAttribute('aria-label', `${shop.name} löschen`);
            delBtn.setAttribute('title', 'Geschäft löschen');
            delBtn.appendChild(ICONS.trash());
            delBtnsById.set(shop.id, { btn: delBtn, name: shop.name });

            delBtn.addEventListener('click', () => {
              if (armedShopId !== shop.id) {
                clearArm();
                disarmVisibleBtns();
                armedShopId = shop.id;
                delBtn.classList.add('is-armed');
                delBtn.replaceChildren(el('span', '', 'Löschen?'));
                delBtn.setAttribute('aria-label', `Wirklich ${shop.name} löschen?`);
                armTimer = setTimeout(() => {
                  clearArm();
                  disarmVisibleBtns();
                }, 3000);
                return;
              }
              clearArm();
              actions.onDeleteShop(shop.id, client.id);
            });
            row.appendChild(delBtn);
          }

          listFrag.appendChild(row);
        }

        listWrap.replaceChildren(listFrag);

        if (shops.length > 1) {
          attachVerticalHandleDrag(listWrap, {
            itemSelector: '.shop-manage-row[data-shop-id]',
            handleSelector: '.drag-handle',
            idAttr: 'data-shop-id',
            scrollContainer: body,
            onReorder: (orderedShopIds) =>
              actions.onReorderShops(client.id, orderedShopIds),
          });
        }

        const suggFrag = document.createDocumentFragment();
        for (const label of SHOP_SUGGESTIONS) {
          const exists = existingNorms.has(normalizeItemName(label));
          const chip = el('button', 'suggestion-chip', exists ? label : `+ ${label}`);
          chip.type = 'button';
          if (exists) chip.classList.add('is-existing');
          chip.addEventListener('click', () => {
            actions.onAddShop(label, client.id, { switchTo: !options.stayInHome });
            close();
          });
          suggFrag.appendChild(chip);
        }
        suggWrap.replaceChildren(suggFrag);

        body.scrollTop = prevScrollTop;
      }

      // Freitext
      const form = el('form', 'form-field');
      form.appendChild(el('label', 'form-label', 'Eigenes Geschäft'));
      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.placeholder = 'z. B. Bäcker, Bauernmarkt, Drogerie…';
      nameInput.maxLength = 32;
      nameInput.required = true;
      form.appendChild(nameInput);

      const submitBtn = el('button', 'btn btn-primary btn-block', '+ Geschäft anlegen');
      submitBtn.type = 'submit';
      form.appendChild(submitBtn);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onAddShop(name, managedClientId, { switchTo: !options.stayInHome });
        close();
      });

      body.append(listWrap, el('div', 'divider'), suggField, form);
      renderShopsContent(state, viewState);
      onRefresh((nextState, nextViewState) => renderShopsContent(nextState, nextViewState));
    });
  }

  function openEditShopSheet(shop, canDelete, itemCount, managedClientId, parentOptions = {}) {
    openSheet('Geschäft bearbeiten', (body, close) => {
      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      const nameField = el('div', 'form-field');
      nameField.appendChild(el('label', 'form-label', 'Name'));
      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.value = shop.name;
      nameInput.maxLength = 32;
      nameInput.required = true;
      nameField.appendChild(nameInput);

      const actionsWrap = el('div', 'sheet-actions');
      const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
      saveBtn.type = 'submit';
      actionsWrap.appendChild(saveBtn);

      if (canDelete && shop.id !== DEFAULT_SHOP_ID) {
        let armed = false;
        const delBtn = el('button', 'btn btn-danger btn-block', 'Geschäft löschen');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          if (!armed) {
            armed = true;
            delBtn.textContent =
              itemCount > 0
                ? `Wirklich „${shop.name}“ (${itemCount} Einträge) löschen?`
                : `Wirklich „${shop.name}“ löschen?`;
            return;
          }
          actions.onDeleteShop(shop.id, managedClientId);
          openShopsSheet(lastRenderedState, lastRenderedViewState || {}, {
            ...parentOptions,
            clientId: managedClientId,
          });
        });
        actionsWrap.appendChild(delBtn);
      } else {
        actionsWrap.appendChild(
          el(
            'span',
            'form-hint',
            shop.id === DEFAULT_SHOP_ID
              ? '„Allgemein“ kann nicht gelöscht werden.'
              : 'Das letzte verbleibende Geschäft kann nicht gelöscht werden.'
          )
        );
      }

      form.append(nameField, actionsWrap);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onRenameShop(shop.id, name, managedClientId);
        close();
      });

      body.appendChild(form);
    });
  }

  // --- Bottom-Sheet: Smarter Personen-Umschalter (Offene zuerst + Geschäfts-Vorschau, v28) ---

  function openClientSwitcherSheet(state, viewState = {}) {
    openSheet('Person wechseln', (body, close, _onClose, onRefresh) => {
      const wrap = el('div', 'switcher-list');

      function renderSwitcher(curState, curViewState = {}) {
        const data = buildClientSwitcherData(curState, curViewState.photoCountsByKey);
        wrap.replaceChildren();

        const hasOpenGroup = data.openClients.length > 0;
        const hasDoneGroup = data.doneClients.length > 0;
        const showHeaders = hasOpenGroup && hasDoneGroup;

        function buildCard(entry) {
          const cardClasses = ['switcher-client-card'];
          if (entry.isActive) cardClasses.push('is-active');
          if (entry.hasOpen) {
            cardClasses.push('has-open');
          } else {
            cardClasses.push('is-empty');
          }

          const card = el('div', cardClasses.join(' '));

          const mainBtn = el('button', 'switcher-client-main');
          mainBtn.type = 'button';

          const left = el('span', 'switcher-client-left');
          const dot = el('span', 'client-dot');
          dot.style.backgroundColor = entry.client.color;
          const nameEl = el('span', 'switcher-client-name', entry.client.name);
          left.append(dot, nameEl);

          if (entry.isActive) {
            left.appendChild(el('span', 'switcher-active-pill', 'Aktiv'));
          }

          const right = el('span', 'switcher-client-right');
          if (entry.hasOpen) {
            if (entry.totalPhotoCount > 0) {
              const pInd = el('span', 'switcher-photo-ind');
              pInd.setAttribute(
                'title',
                entry.totalPhotoCount === 1
                  ? '1 Foto-Zettel'
                  : `${entry.totalPhotoCount} Foto-Zettel`
              );
              pInd.appendChild(ICONS.camera());
              right.appendChild(pInd);
            }
            right.appendChild(
              el('span', 'switcher-open-badge', String(entry.totalOpenCount))
            );
          } else {
            right.appendChild(el('span', 'switcher-done-label', 'Erledigt'));
          }

          mainBtn.append(left, right);
          mainBtn.addEventListener('click', () => {
            actions.onSelectClient(entry.client.id);
            close();
          });
          card.appendChild(mainBtn);

          if (entry.openShops.length > 0) {
            const shopsRow = el('div', 'switcher-client-shops');
            for (const s of entry.openShops) {
              const pill = el('button', 'switcher-shop-pill');
              pill.type = 'button';
              pill.append(
                el('span', 'switcher-shop-pill-name', s.shop.name),
                el('span', 'switcher-shop-pill-count', String(s.badgeCount))
              );
              pill.addEventListener('click', () => {
                actions.onSelectClient(entry.client.id, s.shop.id, { switchToList: true });
                close();
              });
              shopsRow.appendChild(pill);
            }
            card.appendChild(shopsRow);
          }

          return card;
        }

        if (hasOpenGroup) {
          if (showHeaders) {
            wrap.appendChild(el('div', 'switcher-section-label has-open', 'Offene Einkäufe'));
          }
          for (const entry of data.openClients) {
            wrap.appendChild(buildCard(entry));
          }
        }

        if (hasDoneGroup) {
          if (showHeaders) {
            wrap.appendChild(el('div', 'switcher-section-label', 'Alles erledigt'));
          }
          for (const entry of data.doneClients) {
            wrap.appendChild(buildCard(entry));
          }
        }
      }

      const manageBtn = el('button', 'btn btn-secondary btn-block switcher-manage-btn', 'Personen verwalten …');
      manageBtn.type = 'button';
      manageBtn.addEventListener('click', () => {
        actions.onOpenClientsSheet();
      });

      body.append(wrap, el('div', 'divider'), manageBtn);
      renderSwitcher(state, viewState);
      onRefresh((nextState, nextViewState) => renderSwitcher(nextState, nextViewState));
    });
  }

  // --- Bottom-Sheet: Smarter Geschäfts-Umschalter (Offene zuerst, v30) ---

  function openShopSwitcherSheet(state, viewState = {}) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const title = activeClient ? `Geschäft · ${activeClient.name}` : 'Geschäft wechseln';

    openSheet(title, (body, close, _onClose, onRefresh) => {
      const wrap = el('div', 'switcher-list');

      function renderSwitcher(curState, curViewState = {}) {
        const data = buildShopSwitcherData(
          curState,
          curState.activeClientId,
          curViewState.photoCountsByKey
        );
        wrap.replaceChildren();

        const hasOpenGroup = data.openShops.length > 0;
        const hasEmptyGroup = data.emptyShops.length > 0;
        const showHeaders = hasOpenGroup && hasEmptyGroup;

        function buildShopCard(entry) {
          const cardClasses = ['switcher-client-card'];
          if (entry.isActive) cardClasses.push('is-active');
          if (entry.hasOpen) {
            cardClasses.push('has-open');
          } else {
            cardClasses.push('is-empty');
          }

          const card = el('div', cardClasses.join(' '));
          const mainBtn = el('button', 'switcher-client-main');
          mainBtn.type = 'button';

          const left = el('span', 'switcher-client-left');
          left.appendChild(el('span', 'switcher-client-name', entry.shop.name));
          if (entry.isActive) {
            left.appendChild(el('span', 'switcher-active-pill', 'Aktiv'));
          }

          const right = el('span', 'switcher-client-right');
          if (entry.hasOpen) {
            if (entry.photoCount > 0) {
              const pInd = el('span', 'switcher-photo-ind');
              pInd.setAttribute(
                'title',
                entry.photoCount === 1
                  ? '1 Foto-Zettel'
                  : `${entry.photoCount} Foto-Zettel`
              );
              pInd.appendChild(ICONS.camera());
              right.appendChild(pInd);
            }
            right.appendChild(
              el('span', 'switcher-open-badge', String(entry.badgeCount))
            );
          } else {
            right.appendChild(el('span', 'switcher-done-label', 'Leer'));
          }

          mainBtn.append(left, right);
          mainBtn.addEventListener('click', () => {
            actions.onSelectShop(entry.shop.id);
            close();
          });
          card.appendChild(mainBtn);
          return card;
        }

        if (hasOpenGroup) {
          if (showHeaders) {
            wrap.appendChild(el('div', 'switcher-section-label has-open', 'Offene Geschäfte'));
          }
          for (const entry of data.openShops) {
            wrap.appendChild(buildShopCard(entry));
          }
        }

        if (hasEmptyGroup) {
          if (showHeaders) {
            wrap.appendChild(el('div', 'switcher-section-label', 'Weitere Geschäfte'));
          }
          for (const entry of data.emptyShops) {
            wrap.appendChild(buildShopCard(entry));
          }
        }
      }

      const manageBtn = el(
        'button',
        'btn btn-secondary btn-block switcher-manage-btn',
        'Geschäfte verwalten …'
      );
      manageBtn.type = 'button';
      manageBtn.addEventListener('click', () => {
        actions.onOpenShopsSheet();
      });

      body.append(wrap, el('div', 'divider'), manageBtn);
      renderSwitcher(state, viewState);
      onRefresh((nextState, nextViewState) => renderSwitcher(nextState, nextViewState));
    });
  }

  // --- Bottom-Sheet: Personen verwalten (In-Place-Mehrfach-Löschen & Live-Undo, v24) ---

  function openClientsSheet(state, viewState = {}, options = {}) {
    openSheet('Personen verwalten', (body, close, onClose, onRefresh) => {
      const listWrap = el('div', 'client-list');

      let armedClientId = null;
      let armTimer = null;
      function clearArm() {
        if (armTimer) {
          clearTimeout(armTimer);
          armTimer = null;
        }
        armedClientId = null;
      }
      onClose(clearArm);

      function renderClientsList(curState, curViewState = {}) {
        const prevScrollTop = body.scrollTop;
        clearArm();

        const clients = curState?.clients || [];
        const canDelete = clients.length > 1;
        const listFrag = document.createDocumentFragment();
        const delBtnsById = new Map();

        function disarmVisibleBtns() {
          for (const [, entry] of delBtnsById) {
            entry.btn.classList.remove('is-armed');
            entry.btn.replaceChildren(ICONS.trash());
            entry.btn.setAttribute('aria-label', `${entry.name} löschen`);
          }
        }

        for (const client of clients) {
          const isActive = client.id === curState.activeClientId;
          const openCount = computeClientBadgeCount(
            curState,
            client.id,
            curViewState.photoCountsByKey
          );

          const row = el('div', 'client-row client-manage-row');
          row.dataset.clientId = client.id;
          if (isActive) row.classList.add('is-active');

          const grip = el('span', 'drag-handle');
          grip.setAttribute('role', 'button');
          grip.setAttribute('aria-label', `${client.name} verschieben`);
          grip.setAttribute('title', 'Reihenfolge ändern');
          grip.appendChild(ICONS.grip());

          const selectBtn = el('button', 'client-row-select');
          selectBtn.type = 'button';
          const dot = el('span', 'client-dot');
          dot.style.backgroundColor = client.color;
          const nameSpan = el('span', 'client-row-name', client.name);
          const countSpan = el(
            'span',
            'client-row-count',
            openCount === 1 ? '1 offen' : `${openCount} offen`
          );
          selectBtn.append(dot, nameSpan, countSpan);
          if (isActive) {
            const activeCheck = el('span', 'client-active-check');
            activeCheck.style.color = client.color;
            activeCheck.setAttribute('aria-label', 'Aktive Person');
            activeCheck.appendChild(ICONS.check());
            selectBtn.appendChild(activeCheck);
          }
          selectBtn.addEventListener('click', () => {
            actions.onSelectClient(client.id);
            close();
          });

          const editBtn = el('button', 'icon-btn');
          editBtn.type = 'button';
          editBtn.setAttribute('aria-label', `${client.name} bearbeiten`);
          editBtn.appendChild(ICONS.edit());
          editBtn.addEventListener('click', () => {
            openEditClientSheet(client, canDelete, options);
          });

          row.append(grip, selectBtn, editBtn);

          if (canDelete) {
            const delBtn = el('button', 'icon-btn row-delete-btn');
            delBtn.type = 'button';
            delBtn.setAttribute('aria-label', `${client.name} löschen`);
            delBtn.setAttribute('title', 'Person löschen');
            delBtn.appendChild(ICONS.trash());
            delBtnsById.set(client.id, { btn: delBtn, name: client.name });

            delBtn.addEventListener('click', () => {
              if (armedClientId !== client.id) {
                clearArm();
                disarmVisibleBtns();
                armedClientId = client.id;
                delBtn.classList.add('is-armed');
                delBtn.replaceChildren(el('span', '', 'Löschen?'));
                delBtn.setAttribute('aria-label', `Wirklich ${client.name} löschen?`);
                armTimer = setTimeout(() => {
                  clearArm();
                  disarmVisibleBtns();
                }, 3000);
                return;
              }
              clearArm();
              actions.onDeleteClient(client.id);
            });
            row.appendChild(delBtn);
          }

          listFrag.appendChild(row);
        }

        listWrap.replaceChildren(listFrag);

        if (clients.length > 1) {
          attachVerticalHandleDrag(listWrap, {
            itemSelector: '.client-manage-row[data-client-id]',
            handleSelector: '.drag-handle',
            idAttr: 'data-client-id',
            scrollContainer: body,
            onReorder: (orderedClientIds) => actions.onReorderClients(orderedClientIds),
          });
        }

        body.scrollTop = prevScrollTop;
      }

      const form = el('form', 'form-field');
      form.appendChild(el('span', 'form-label', 'Neue Person anlegen'));

      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.placeholder = 'Name (z. B. Frau Huber)';
      nameInput.required = true;
      nameInput.maxLength = 40;
      form.appendChild(nameInput);

      let selectedColor = CLIENT_COLORS[state.clients.length % CLIENT_COLORS.length];
      const swatches = el('div', 'color-swatches');
      const swatchBtns = [];
      for (const hex of CLIENT_COLORS) {
        const sw = el('button', 'color-swatch');
        sw.type = 'button';
        sw.style.backgroundColor = hex;
        sw.setAttribute('aria-label', `Farbe ${hex}`);
        if (hex === selectedColor) sw.classList.add('is-selected');
        sw.addEventListener('click', () => {
          selectedColor = hex;
          for (const b of swatchBtns) b.classList.remove('is-selected');
          sw.classList.add('is-selected');
        });
        swatchBtns.push(sw);
        swatches.appendChild(sw);
      }
      form.appendChild(swatches);

      const submitBtn = el(
        'button',
        'btn btn-primary btn-block',
        options.stayInHome ? '+ Person anlegen' : '+ Person anlegen & wechseln'
      );
      submitBtn.type = 'submit';
      form.appendChild(submitBtn);

      const bulkClientsBtn = el('button', 'btn btn-secondary btn-block bulk-clients-trigger-btn');
      bulkClientsBtn.type = 'button';
      bulkClientsBtn.append(ICONS.clipboard(), el('span', '', 'Mehrere Personen aus Liste einfügen'));
      bulkClientsBtn.addEventListener('click', () => {
        openBulkClientsImportSheet(state, viewState, options);
      });
      form.appendChild(bulkClientsBtn);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onAddClient({ name, color: selectedColor, switchTo: !options.stayInHome });
        close();
      });

      body.append(listWrap, el('div', 'divider'), form);
      renderClientsList(state, viewState);
      onRefresh((nextState, nextViewState) => renderClientsList(nextState, nextViewState));

      if (options.focusAddInput) {
        requestAnimationFrame(() => {
          nameInput.focus();
        });
      }
    });
  }

  function openBulkClientsImportSheet(state, viewState = {}, parentOptions = {}) {
    openSheet(
      'Personen aus Liste einfügen',
      (body, close) => {
        const form = el('form', 'sheet-sticky-form');

        const textField = el('div', 'form-field');
        const labelRow = el('div', 'bulk-label-row');
        const textLabel = el('label', 'form-label', 'Namen (eine Person pro Zeile oder mit Komma)');
        textLabel.setAttribute('for', 'bulk-clients-textarea');

        const pasteBtn = el('button', 'bulk-paste-btn');
        pasteBtn.type = 'button';
        pasteBtn.append(ICONS.clipboard(), el('span', '', 'Einfügen'));
        pasteBtn.setAttribute('aria-label', 'Aus Zwischenablage einfügen');
        pasteBtn.addEventListener('click', async () => {
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            showSnackbar('Zwischenablage wird in diesem Browser nicht unterstützt.', {
              durationMs: 2800,
            });
            return;
          }
          try {
            const clipText = await navigator.clipboard.readText();
            const trimmed = String(clipText ?? '').trim();
            if (!trimmed) {
              showSnackbar('Zwischenablage ist leer.', { durationMs: 2200 });
              return;
            }
            if (textarea.value.trim().length > 0) {
              textarea.value = `${textarea.value.replace(/\s+$/, '')}\n${trimmed}`;
            } else {
              textarea.value = trimmed;
            }
            updatePreview();
            textarea.focus();
          } catch {
            showSnackbar('Zwischenablage-Zugriff verweigert – bitte manuell einfügen.', {
              durationMs: 3200,
            });
          }
        });

        labelRow.append(textLabel, pasteBtn);
        textField.appendChild(labelRow);

        const textarea = el('textarea', 'form-textarea');
        textarea.id = 'bulk-clients-textarea';
        textarea.placeholder = 'Frau Huber\nHerr Maier\nOma\nFamilie Berger';
        textarea.setAttribute('aria-label', 'Personenliste zum Anlegen');
        textField.appendChild(textarea);
        form.appendChild(textField);

        const statsEl = el('div', 'bulk-stats', 'Noch keine Namen eingegeben.');
        const previewWrap = el('div', 'bulk-preview-list');
        form.append(statsEl, previewWrap);

        const footer = el('div', 'sheet-sticky-footer');
        const importBtn = el('button', 'btn btn-primary btn-block', 'Namen eingeben');
        importBtn.type = 'submit';
        importBtn.disabled = true;
        footer.appendChild(importBtn);
        form.appendChild(footer);

        function updatePreview() {
          const analysis = analyzeBulkClientsImport(textarea.value, state);
          previewWrap.replaceChildren();

          if (analysis.newCount === 0 && analysis.existingCount === 0) {
            statsEl.className = 'bulk-stats';
            statsEl.textContent = 'Noch keine Namen eingegeben.';
            importBtn.disabled = true;
            importBtn.textContent = 'Namen eingeben';
            return;
          }

          statsEl.className = analysis.newCount > 0 ? 'bulk-stats has-new' : 'bulk-stats';
          const newWord =
            analysis.newCount === 1 ? 'neue Person wird' : 'neue Personen werden';
          const dupHint =
            analysis.existingCount > 0
              ? `, ${analysis.existingCount} bereits vorhanden`
              : '';
          statsEl.textContent = `${analysis.newCount} ${newWord} angelegt${dupHint}`;

          for (const entry of analysis.toCreate.slice(0, 12)) {
            const chip = el('span', 'bulk-preview-chip bulk-client-chip is-new-client');
            const dot = el('span', 'bulk-client-dot');
            dot.style.backgroundColor = entry.color;
            chip.append(dot, el('span', '', entry.name));
            previewWrap.appendChild(chip);
          }
          if (analysis.toCreate.length > 12) {
            previewWrap.appendChild(
              el('span', 'bulk-preview-chip', `+${analysis.toCreate.length - 12} weitere`)
            );
          }

          importBtn.disabled = analysis.newCount === 0;
          importBtn.textContent =
            analysis.newCount === 0
              ? 'Alle Personen bereits vorhanden'
              : analysis.newCount === 1
                ? '1 Person anlegen'
                : `${analysis.newCount} Personen anlegen`;
        }

        textarea.addEventListener('input', updatePreview);

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          actions.onRunBulkClientsImport(textarea.value, parentOptions);
          close();
        });

        body.appendChild(form);
        requestAnimationFrame(() => textarea.focus());
      },
      { stickyFooter: true }
    );
  }

  function openEditClientSheet(client, canDelete, parentOptions = {}) {
    openSheet('Person bearbeiten', (body, close) => {
      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      const nameField = el('div', 'form-field');
      nameField.appendChild(el('label', 'form-label', 'Name'));
      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.value = client.name;
      nameInput.required = true;
      nameInput.maxLength = 40;
      nameField.appendChild(nameInput);

      let selectedColor = client.color;
      const colorField = el('div', 'form-field');
      colorField.appendChild(el('span', 'form-label', 'Farbpunkt'));
      const swatches = el('div', 'color-swatches');
      const swatchBtns = [];
      for (const hex of CLIENT_COLORS) {
        const sw = el('button', 'color-swatch');
        sw.type = 'button';
        sw.style.backgroundColor = hex;
        sw.setAttribute('aria-label', `Farbe ${hex}`);
        if (hex === selectedColor) sw.classList.add('is-selected');
        sw.addEventListener('click', () => {
          selectedColor = hex;
          for (const b of swatchBtns) b.classList.remove('is-selected');
          sw.classList.add('is-selected');
        });
        swatchBtns.push(sw);
        swatches.appendChild(sw);
      }
      colorField.appendChild(swatches);

      const actionsWrap = el('div', 'sheet-actions');
      const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
      saveBtn.type = 'submit';
      actionsWrap.appendChild(saveBtn);

      if (canDelete) {
        let confirmArmed = false;
        const delBtn = el('button', 'btn btn-danger btn-block', 'Person löschen');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          if (!confirmArmed) {
            confirmArmed = true;
            delBtn.textContent = `Wirklich „${client.name}“ & alle Daten löschen?`;
            return;
          }
          actions.onDeleteClient(client.id);
          openClientsSheet(lastRenderedState, lastRenderedViewState || {}, parentOptions);
        });
        actionsWrap.appendChild(delBtn);
      } else {
        actionsWrap.appendChild(
          el('span', 'form-hint', 'Die letzte verbleibende Person kann nicht gelöscht werden.')
        );
      }

      form.append(nameField, colorField, actionsWrap);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onUpdateClient(client.id, { name, color: selectedColor });
        close();
      });

      body.appendChild(form);
    });
  }

  // --- Bottom-Sheet: Artikel-Detail-Sheet (Einkaufsliste) ---

  function openItemDetailSheet(item, activeClient, state = lastRenderedState) {
    const complexity = getUiComplexityState(state);
    const shops = Array.isArray(activeClient?.shops) ? activeClient.shops : [];
    const canChangeShop = complexity.hasMultipleShopsActive && shops.length > 1;

    openSheet('Artikel bearbeiten', (body, close) => {
      let currentStatus = item.status;

      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      // 1-Tap Schnell-Button für Feinkost (Bedienungstheke) ganz oben (v38)
      const isInFeinkost = item.category === 'service_counter';
      const fallbackCatId = resolveNonDeliCategory(
        item.name,
        state?.learnedCategories || {}
      );
      const fallbackCatLabel = CATEGORY_MAP[fallbackCatId]?.label || 'Sonstiges';
      const feinkostBtn = el(
        'button',
        isInFeinkost ? 'feinkost-quick-btn is-active' : 'feinkost-quick-btn'
      );
      feinkostBtn.type = 'button';
      const fkTextWrap = el('span', 'feinkost-quick-text');
      fkTextWrap.append(
        el(
          'span',
          'feinkost-quick-title',
          isInFeinkost ? 'In Feinkost (Bedienung)' : 'In Feinkost verschieben'
        ),
        el(
          'span',
          'feinkost-quick-sub',
          isInFeinkost
            ? `1 Tap → zurück zu „${fallbackCatLabel}“`
            : '1 Tap · nur für diesen Einkauf an die Theke'
        )
      );
      const fkBadge = el(
        'span',
        'feinkost-quick-pill',
        isInFeinkost ? 'Zurück' : '→ Feinkost'
      );
      feinkostBtn.append(fkTextWrap, fkBadge);
      feinkostBtn.addEventListener('click', () => {
        actions.onToggleItemFeinkost?.(item);
        close();
      });
      form.appendChild(feinkostBtn);

      const nameField = el('div', 'form-field');
      nameField.appendChild(el('label', 'form-label', 'Artikelname'));
      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.value = item.name;
      nameInput.required = true;
      nameField.appendChild(nameInput);

      const noteField = el('div', 'form-field');
      noteField.appendChild(el('label', 'form-label', 'Notiz'));
      const noteInput = el('input', 'form-input');
      noteInput.type = 'text';
      noteInput.placeholder = 'z. B. laktosefrei, Bio, Marke…';
      noteInput.value = item.note || '';
      noteField.appendChild(noteInput);

      const qtyUnitEditor = createQtyUnitEditor({
        initialQty: item.qty,
        initialUnit: item.unit,
        label: 'Menge & Einheit',
      });

      const catField = el('div', 'form-field');
      catField.appendChild(el('label', 'form-label', 'Kategorie'));
      const catSelect = el('select', 'form-select');
      for (const cat of CATEGORIES) {
        const opt = el('option', '', cat.label);
        opt.value = cat.id;
        if (cat.id === item.category) opt.selected = true;
        catSelect.appendChild(opt);
      }
      const catLearnHint = el(
        'span',
        'form-hint',
        'Änderungen werden dauerhaft für diesen Artikel gelernt.'
      );
      catSelect.addEventListener('change', () => {
        const catLabel = CATEGORY_MAP[catSelect.value]?.label || 'Sonstiges';
        catLearnHint.textContent =
          catSelect.value !== item.category
            ? `„${catLabel}“ wird künftig automatisch für „${nameInput.value.trim() || item.name}“ gemerkt.`
            : 'Änderungen werden dauerhaft für diesen Artikel gelernt.';
      });
      catField.append(catSelect, catLearnHint);

      // Geschäft wechseln (nur wenn die aktive Person > 1 Geschäft hat, v23)
      let shopField = null;
      let shopSelect = null;
      if (canChangeShop) {
        shopField = el('div', 'form-field');
        shopField.appendChild(el('label', 'form-label', 'Geschäft'));
        shopSelect = el('select', 'form-select');
        const currentShopId = item.shopId || DEFAULT_SHOP_ID;
        for (const s of shops) {
          const opt = el('option', '', s.name);
          opt.value = s.id;
          if (s.id === currentShopId) opt.selected = true;
          shopSelect.appendChild(opt);
        }
        shopField.appendChild(shopSelect);
      }

      // Status
      const statusField = el('div', 'form-field');
      statusField.appendChild(el('span', 'form-label', 'Status'));
      const seg = el('div', 'segmented');
      const statusOptions = [
        { id: 'open', label: 'Offen', activeClass: 'is-primary' },
        { id: 'out_of_stock', label: 'Ausverkauft', activeClass: 'is-warn' },
        { id: 'done', label: 'Erledigt', activeClass: 'is-primary' },
      ];
      const segBtns = [];
      const syncStatus = () => {
        for (const s of segBtns) {
          const active = s.id === currentStatus;
          s.btn.className = 'segmented-btn';
          if (active) s.btn.classList.add('is-active', s.activeClass);
        }
      };
      for (const opt of statusOptions) {
        const b = el('button', 'segmented-btn', opt.label);
        b.type = 'button';
        b.addEventListener('click', () => {
          currentStatus = opt.id;
          syncStatus();
        });
        segBtns.push({ ...opt, btn: b });
        seg.appendChild(b);
      }
      syncStatus();
      statusField.appendChild(seg);

      form.append(nameField, noteField, qtyUnitEditor.element, catField);
      if (shopField) form.appendChild(shopField);
      form.appendChild(statusField);

      let overrideCheck = null;
      if (complexity.hasMultiplePersons && item.catalogRef?.baseId) {
        const label = el('label', 'checkbox-row');
        overrideCheck = document.createElement('input');
        overrideCheck.type = 'checkbox';
        label.append(
          overrideCheck,
          el(
            'span',
            '',
            `Notiz, Einheit & Kategorie als individuelle Angabe für „${activeClient.name}“ speichern`
          )
        );
        form.appendChild(label);
      }

      const actionsWrap = el('div', 'sheet-actions');
      const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
      saveBtn.type = 'submit';
      const removeBtn = el('button', 'btn btn-danger btn-block', 'Von Liste entfernen');
      removeBtn.type = 'button';
      removeBtn.addEventListener('click', () => {
        actions.onRemoveListItem(item);
        close();
      });
      actionsWrap.append(saveBtn, removeBtn);
      form.appendChild(actionsWrap);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onSaveListItem(item, {
          name,
          qty: qtyUnitEditor.getQty(),
          unit: qtyUnitEditor.getUnit(),
          note: noteInput.value.trim(),
          category: catSelect.value,
          status: currentStatus,
          shopId: shopSelect ? shopSelect.value : item.shopId || DEFAULT_SHOP_ID,
          saveAsClientOverride: Boolean(overrideCheck?.checked),
        });
        close();
      });

      body.appendChild(form);
    });
  }

  // --- Bottom-Sheet: Auswahllisten zuordnen (kuratierte Klienten-/Geschäfts-Auswahllisten) ---

  function openAssignSelectionsSheet(state, catalogItem) {
    if (!state || !catalogItem) return;

    const isClientOnly = !catalogItem.baseId;
    const ownerClientId = isClientOnly
      ? catalogItem.overrideItem?.clientId || state.activeClientId
      : null;
    const visibleClients = isClientOnly
      ? (state.clients || []).filter((c) => c.id === ownerClientId)
      : state.clients || [];

    openSheet(
      'Auswahllisten zuordnen',
      (body, close) => {
        const banner = el('div', 'assign-item-banner');
        const itemNameEl = el('span', 'assign-item-name', catalogItem.name);
        const countEl = el('span', 'assign-item-count');
        banner.append(itemNameEl, countEl);
        body.appendChild(banner);

        if (isClientOnly) {
          body.appendChild(
            el(
              'span',
              'form-hint',
              'Eigener Artikel – immer in der Personen-Auswahlliste enthalten und optional Geschäften zuordenbar.'
            )
          );
        }

        function updateTotalCount() {
          let activeTotal = 0;
          for (const client of visibleClients) {
            if (isClientOnly || isItemInClientSelection(state, catalogItem, client.id)) {
              activeTotal += 1;
            }
            for (const shop of client.shops || []) {
              if (shop.id === DEFAULT_SHOP_ID) continue;
              if (isItemInShopSelection(state, catalogItem, client.id, shop.id)) {
                activeTotal += 1;
              }
            }
          }
          countEl.textContent =
            activeTotal === 0
              ? 'Noch nicht zugeordnet'
              : activeTotal === 1
                ? 'In 1 Auswahlliste'
                : `In ${activeTotal} Auswahllisten`;
          countEl.classList.toggle('has-active', activeTotal > 0);
        }

        const clientsWrap = el('div', 'assign-client-list');

        for (const client of visibleClients) {
          const group = el('section', 'assign-client-group');
          const header = el('div', 'assign-client-header');
          const dot = el('span', 'client-dot');
          dot.style.backgroundColor = client.color;
          header.append(dot, el('span', 'assign-client-name', client.name));

          if (client.id === state.activeClientId) {
            header.appendChild(el('span', 'row-meta-tag tag-muted', 'Aktiv'));
          }
          group.appendChild(header);

          const chipsWrap = el('div', 'assign-shop-chips');

          // 1. Allgemein (Person) -> toggelt client.selectionIds
          const clientChip = el('button', 'assign-shop-chip');
          clientChip.type = 'button';

          function renderClientChip(isSelected) {
            clientChip.classList.toggle('is-active', isSelected);
            clientChip.setAttribute('aria-pressed', String(isSelected));
            clientChip.replaceChildren();
            if (isSelected) {
              clientChip.appendChild(ICONS.check());
            }
            clientChip.appendChild(el('span', '', 'Allgemein (Person)'));
          }

          if (isClientOnly) {
            renderClientChip(true);
            clientChip.disabled = true;
            clientChip.setAttribute(
              'title',
              'Eigene Artikel sind immer in der Personen-Auswahlliste'
            );
          } else {
            renderClientChip(isItemInClientSelection(state, catalogItem, client.id));
            clientChip.addEventListener('click', () => {
              const res = actions.onToggleClientSelection(catalogItem, client.id);
              const nextSelected =
                res !== null && res !== undefined
                  ? Boolean(res.selected)
                  : isItemInClientSelection(state, catalogItem, client.id);
              renderClientChip(nextSelected);
              updateTotalCount();
            });
          }
          chipsWrap.appendChild(clientChip);

          // 2. Benannte Geschäfte (shop_default wird nicht doppelt aufgeführt)
          for (const shop of client.shops || []) {
            if (shop.id === DEFAULT_SHOP_ID) continue;

            const shopChip = el('button', 'assign-shop-chip');
            shopChip.type = 'button';

            function renderShopChip(isSelected) {
              shopChip.classList.toggle('is-active', isSelected);
              shopChip.setAttribute('aria-pressed', String(isSelected));
              shopChip.replaceChildren();
              if (isSelected) {
                shopChip.appendChild(ICONS.check());
              }
              shopChip.appendChild(el('span', '', shop.name));
            }

            renderShopChip(isItemInShopSelection(state, catalogItem, client.id, shop.id));

            shopChip.addEventListener('click', () => {
              const res = actions.onToggleShopSelection(catalogItem, client.id, shop.id);
              const nextSelected =
                res !== null && res !== undefined
                  ? Boolean(res.selected)
                  : isItemInShopSelection(state, catalogItem, client.id, shop.id);
              renderShopChip(nextSelected);
              updateTotalCount();
            });

            chipsWrap.appendChild(shopChip);
          }

          group.appendChild(chipsWrap);
          clientsWrap.appendChild(group);
        }

        body.appendChild(clientsWrap);
        updateTotalCount();

        const footer = el('div', 'sheet-sticky-footer');
        const doneBtn = el('button', 'btn btn-primary btn-block', 'Fertig');
        doneBtn.type = 'button';
        doneBtn.addEventListener('click', close);
        footer.appendChild(doneBtn);
        body.appendChild(footer);
      },
      { stickyFooter: true }
    );
  }

  // --- Bottom-Sheet: Katalog-Artikel / Klienten-Override Editor ---

  function openCatalogItemSheet({
    mode,
    item,
    initialName = '',
    activeClient,
    activeShop,
    learnedCategories,
    pickTarget = null,
    catalogScope = 'all',
    state = lastRenderedState,
  }) {
    const complexity = getUiComplexityState(state);
    const { isSimpleMode, hasMultiplePersons } = complexity;
    const isNew = mode === 'new';
    const isBaseOrOverride = !isNew && Boolean(item?.baseId);
    const title = isNew
      ? 'Neuer Artikel'
      : isBaseOrOverride
        ? 'Artikel bearbeiten'
        : `Artikel von „${activeClient.name}“`;

    openSheet(
      title,
      (body, close) => {
        const form = el('form', 'sheet-sticky-form');

        let scope = isNew
          ? 'base'
          : isBaseOrOverride
            ? hasMultiplePersons
              ? 'override'
              : 'base'
            : 'client';
        let manualCategorySelected = !isNew;
        let deleteArmed = false;

        const qtyUnitEditor = createQtyUnitEditor({
          initialQty: isNew ? 1 : item.defaultQty || 1,
          initialUnit: isNew ? '' : item.unit || '',
          label: 'Standardmenge & Einheit',
        });

        const nameField = el('div', 'form-field');
        nameField.appendChild(el('label', 'form-label', 'Artikelname'));
        const nameInput = el('input', 'form-input');
        nameInput.type = 'text';
        nameInput.required = true;
        nameInput.setAttribute('enterkeyhint', 'done');
        nameInput.placeholder = 'z. B. Vollmilch, Paradeiser…';
        nameInput.value = isNew ? initialName : item.name;
        nameField.appendChild(nameInput);

        const noteField = el('div', 'form-field');
        noteField.appendChild(el('label', 'form-label', 'Notiz'));
        const noteInput = el('input', 'form-input');
        noteInput.type = 'text';
        noteInput.placeholder = 'z. B. laktosefrei, Bio, Marke…';
        noteInput.value = isNew ? '' : item.note || '';
        noteField.appendChild(noteInput);

        const catField = el('div', 'form-field');
        catField.appendChild(el('label', 'form-label', 'Kategorie'));
        const catSelect = el('select', 'form-select');
        const initialCat = isNew
          ? detectCategory(initialName, learnedCategories, noteInput.value)
          : item.category;
        for (const cat of CATEGORIES) {
          const opt = el('option', '', cat.label);
          opt.value = cat.id;
          if (cat.id === initialCat) opt.selected = true;
          catSelect.appendChild(opt);
        }
        catField.appendChild(catSelect);

        // Kompakte Live-Kategorie-Anzeige (sofort sichtbar, Tap öffnet Optionen)
        const liveCatBar = el('button', 'live-cat-bar');
        liveCatBar.type = 'button';
        const liveCatText = el('span', 'live-cat-text');
        const liveCatPrefix = el('span', '', 'Kategorie: ');
        const liveCatValue = el('span', 'live-cat-value', '');
        liveCatText.append(liveCatPrefix, liveCatValue);
        const liveCatBadge = el('span', 'live-cat-badge', '');
        liveCatBar.append(liveCatText, liveCatBadge);

        function syncCategoryBar() {
          const label = CATEGORY_MAP[catSelect.value]?.label || 'Sonstiges';
          liveCatValue.textContent = label;
          if (isNew) {
            liveCatBadge.hidden = false;
            if (!manualCategorySelected) {
              liveCatBadge.textContent = 'Auto';
              liveCatBadge.className = 'live-cat-badge is-auto';
            } else {
              liveCatBadge.textContent = 'Manuell';
              liveCatBadge.className = 'live-cat-badge';
            }
          } else {
            liveCatBadge.hidden = true;
          }
        }

        catSelect.addEventListener('change', () => {
          manualCategorySelected = true;
          syncCategoryBar();
        });

        function syncAutoCategory() {
          if (isNew && !manualCategorySelected) {
            catSelect.value = detectCategory(
              nameInput.value,
              learnedCategories,
              noteInput.value
            );
            syncCategoryBar();
          }
        }

        nameInput.addEventListener('input', syncAutoCategory);
        noteInput.addEventListener('input', syncAutoCategory);

        nameInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (typeof form.requestSubmit === 'function') {
              form.requestSubmit();
            } else {
              form.dispatchEvent(new Event('submit', { cancelable: true }));
            }
          }
        });

        // Speicherort / Gilt für (nur bei mehreren Personen sichtbar, v23)
        let scopeField = null;
        let baseHint = null;
        let triggerSyncScope = null;
        let deleteBtn = null;

        if (hasMultiplePersons && (isNew || isBaseOrOverride)) {
          scopeField = el('div', 'form-field');
          scopeField.appendChild(
            el('span', 'form-label', isNew ? 'Speicherort' : 'Gilt für')
          );
          const seg = el('div', 'segmented');
          const opts = isNew
            ? [
                { id: 'base', label: 'Alle Personen' },
                { id: 'client', label: `Nur ${activeClient.name}` },
              ]
            : [
                { id: 'override', label: `Individuell für ${activeClient.name}` },
                { id: 'base', label: 'Alle Personen' },
              ];
          const segBtns = [];
          const syncScope = () => {
            for (const o of segBtns) {
              o.btn.className = 'segmented-btn';
              if (o.id === scope) o.btn.classList.add('is-active', 'is-primary');
            }
            if (isBaseOrOverride) {
              if (scope === 'base') {
                nameInput.value = item.baseItem.name;
                noteInput.value = item.baseItem.note || '';
                catSelect.value = item.baseItem.category;
                qtyUnitEditor.setValues(
                  item.baseItem.defaultQty || 1,
                  item.baseItem.unit || ''
                );
                baseHint.textContent =
                  'Änderungen gelten für alle Personen ohne individuelle Angabe.';
              } else {
                nameInput.value = item.name;
                noteInput.value = item.note || '';
                catSelect.value = item.category;
                qtyUnitEditor.setValues(item.defaultQty || 1, item.unit || '');
                baseHint.textContent = item.baseItem.note
                  ? `Basis-Notiz: „${item.baseItem.note}“ — Änderungen hier gelten nur für ${activeClient.name}.`
                  : `Gilt als individuelle Angabe nur für ${activeClient.name}.`;
              }
              syncCategoryBar();
              if (deleteBtn) {
                deleteArmed = false;
                deleteBtn.textContent = 'Endgültig aus Gesamtkatalog löschen';
              }
            }
          };
          for (const opt of opts) {
            const b = el('button', 'segmented-btn', opt.label);
            b.type = 'button';
            b.addEventListener('click', () => {
              scope = opt.id;
              syncScope();
            });
            segBtns.push({ ...opt, btn: b });
            seg.appendChild(b);
          }
          scopeField.appendChild(seg);
          baseHint = el('span', 'form-hint', '');
          if (isBaseOrOverride) scopeField.appendChild(baseHint);
          triggerSyncScope = syncScope;
        }

        // Im Bearbeiten-Modus steht „Gilt für“ oben; im Neu-Modus im Akkordeon
        if (isBaseOrOverride && scopeField) {
          form.appendChild(scopeField);
        }

        form.append(nameField, liveCatBar);

        let alsoAddToSelectionCheck = null;
        let alsoAddToListCheck = null;
        if (isNew) {
          if (!isSimpleMode) {
            const selLabel = el('label', 'checkbox-row is-compact');
            alsoAddToSelectionCheck = document.createElement('input');
            alsoAddToSelectionCheck.type = 'checkbox';
            alsoAddToSelectionCheck.checked = true;
            const selectionTargetText =
              pickTarget === 'client'
                ? `In Auswahlliste „${activeClient.name}“ aufnehmen`
                : activeShop && activeShop.id !== DEFAULT_SHOP_ID
                  ? `In Auswahlliste „${activeShop.name}“ aufnehmen`
                  : `In Auswahlliste „${activeClient.name}“ aufnehmen`;
            selLabel.append(alsoAddToSelectionCheck, el('span', '', selectionTargetText));
            form.appendChild(selLabel);
          }

          const addLabel = el('label', 'checkbox-row is-compact');
          alsoAddToListCheck = document.createElement('input');
          alsoAddToListCheck.type = 'checkbox';
          alsoAddToListCheck.checked = true;
          const targetLabel = isSimpleMode
            ? 'Direkt auf Einkaufsliste legen'
            : activeShop && activeShop.id !== DEFAULT_SHOP_ID
              ? `Direkt auf Liste „${activeShop.name}“ (${activeClient.name}) legen`
              : `Direkt auf Einkaufsliste von „${activeClient.name}“ legen`;
          addLabel.append(alsoAddToListCheck, el('span', '', targetLabel));
          form.appendChild(addLabel);
        }

        // Akkordeon für Optionen (Notiz, Einheit, Kategorie, ggf. Speicherort)
        const optionsDetails = el('details', 'options-accordion');
        const hasCustomDetails =
          !isNew &&
          (Boolean(item.note && item.note.trim()) ||
            Boolean(item.unit) ||
            (item.defaultQty !== undefined && item.defaultQty !== 1));
        optionsDetails.open = hasCustomDetails;

        const optionsSummary = el('summary', 'options-accordion-summary');
        optionsSummary.append(
          el('span', '', 'Optionen: Notiz, Einheit, Kategorie'),
          ICONS.chevron()
        );
        const optionsBody = el('div', 'options-accordion-body');
        optionsBody.append(noteField, qtyUnitEditor.element, catField);
        if (isNew && scopeField) {
          optionsBody.appendChild(scopeField);
        }
        optionsDetails.append(optionsSummary, optionsBody);
        form.appendChild(optionsDetails);

        liveCatBar.addEventListener('click', () => {
          optionsDetails.open = true;
          catSelect.focus();
        });

        // Kontextsensitive Bearbeiten- & Entfernen-Aktionen (v12)
        if (!isNew) {
          const secondaryActions = el('div', 'sheet-actions');

          if (isBaseOrOverride && item.source === 'override') {
            const resetBtn = el(
              'button',
              'btn btn-secondary btn-block',
              `Individuelle Angabe für „${activeClient.name}“ zurücksetzen`
            );
            resetBtn.type = 'button';
            resetBtn.addEventListener('click', () => {
              actions.onResetClientOverride(item.baseId);
              close();
            });
            secondaryActions.appendChild(resetBtn);
          }

          if (catalogScope === 'shop' && activeShop && activeShop.id !== DEFAULT_SHOP_ID) {
            const removeShopBtn = el(
              'button',
              'btn btn-warn-soft btn-block',
              `Aus „${activeShop.name}“ entfernen`
            );
            removeShopBtn.type = 'button';
            removeShopBtn.addEventListener('click', () => {
              actions.onRemoveFromShopSelection(item, activeClient.id, activeShop.id);
              close();
            });
            secondaryActions.appendChild(removeShopBtn);
          } else if (catalogScope === 'client') {
            const removeClientBtn = el(
              'button',
              'btn btn-warn-soft btn-block',
              `Aus „${activeClient.name}“ entfernen`
            );
            removeClientBtn.type = 'button';
            removeClientBtn.addEventListener('click', () => {
              actions.onRemoveFromClientSelection(item, activeClient.id);
              close();
            });
            secondaryActions.appendChild(removeClientBtn);
          }

          const dangerZone = el('div', 'sheet-danger-zone');
          deleteBtn = el(
            'button',
            'btn btn-danger btn-block',
            'Endgültig aus Gesamtkatalog löschen'
          );
          deleteBtn.type = 'button';
          deleteBtn.addEventListener('click', () => {
            if (!deleteArmed) {
              deleteArmed = true;
              deleteBtn.textContent = 'Wirklich für alle löschen?';
              return;
            }
            if (isBaseOrOverride && item.baseId) {
              actions.onDeleteBaseItem(item.baseId);
            } else if (item.clientItemId) {
              actions.onDeleteClientItem(item.clientItemId);
            }
            close();
          });
          dangerZone.appendChild(deleteBtn);

          if (catalogScope === 'all' && !isSimpleMode) {
            dangerZone.appendChild(
              el(
                'span',
                'form-hint',
                'Löscht diesen Artikel endgültig aus dem Gesamtkatalog für alle Personen.'
              )
            );
          }

          secondaryActions.appendChild(dangerZone);
          form.appendChild(secondaryActions);
        }

        // Sticky Footer mit Speichern-Button
        const footer = el('div', 'sheet-sticky-footer');
        const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
        saveBtn.type = 'submit';
        footer.appendChild(saveBtn);
        form.appendChild(footer);

        syncCategoryBar();
        if (typeof triggerSyncScope === 'function') {
          triggerSyncScope();
        }

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const name = nameInput.value.trim();
          if (!name) return;
          actions.onSaveCatalogItem({
            mode,
            scope,
            item,
            name,
            note: noteInput.value.trim(),
            category: catSelect.value,
            defaultQty: qtyUnitEditor.getQty(),
            unit: qtyUnitEditor.getUnit(),
            learn: manualCategorySelected,
            alsoAddToSelection: Boolean(alsoAddToSelectionCheck?.checked),
            alsoAddToList: Boolean(alsoAddToListCheck?.checked),
          });
          close();
        });

        body.appendChild(form);

        if (isNew) {
          requestAnimationFrame(() => {
            nameInput.focus();
            const len = nameInput.value.length;
            try {
              nameInput.setSelectionRange(len, len);
            } catch {
              // Ignorieren, falls Browser Selektion nicht unterstützt
            }
          });
        }
      },
      { stickyFooter: true }
    );
  }

  // --- Bottom-Sheet: Kontextsensitiver Bulk-Text-Import (inkl. Gemini Foto-Scan, v31) ---

  function openBulkImportSheet(state, viewState = {}, options = {}) {
    const ctx = resolveBulkImportContext(state, viewState);
    const { activeClient, activeShop } = ctx;

    openSheet(
      'Liste einfügen',
      (body, close, onClose) => {
        let target = ctx.defaultTarget;
        let scanAbortController = null;
        let isScanning = false;
        let scannedPreparedImages = [];
        let keepPhotosCheck = null;
        let keepPhotosWrap = null;

        onClose(() => {
          if (scanAbortController) {
            scanAbortController.abort();
            scanAbortController = null;
          }
        });

        const form = el('form', 'sheet-sticky-form');

        // Kontext-Ziel-Steuerung (max. 2 eindeutige Optionen oder feste Ziel-Anzeige in Gesamt)
        const targetField = el('div', 'form-field');
        const targetContextHint = el('span', 'form-hint', '');

        function makeTargetIcon(iconKey) {
          if (iconKey === 'bag') return ICONS.bag();
          if (iconKey === 'assign') return ICONS.assign();
          return ICONS.grid();
        }

        const segBtns = [];
        let fixedBarLabel = null;
        if (ctx.options.length === 1) {
          const fixedBar = el('div', 'bulk-target-fixed');
          fixedBarLabel = el('span', '', ctx.options[0].contextLabel);
          fixedBar.append(makeTargetIcon(ctx.options[0].icon), fixedBarLabel);
          targetField.appendChild(fixedBar);
        } else {
          targetField.appendChild(el('span', 'form-label', 'Ziel'));
          const seg = el('div', 'segmented');
          for (const opt of ctx.options) {
            const b = el('button', 'segmented-btn bulk-target-btn');
            b.type = 'button';
            b.append(
              makeTargetIcon(opt.icon),
              el('span', 'bulk-target-btn-label', opt.shortLabel)
            );
            b.addEventListener('click', () => {
              target = opt.id;
              syncTarget();
            });
            segBtns.push({ ...opt, btn: b });
            seg.appendChild(b);
          }
          targetField.append(seg, targetContextHint);
        }
        form.appendChild(targetField);

        // Label-Zeile mit 1-Tap „Kamera“, „Galerie“ (Gemini API) & „Einfügen“
        const textField = el('div', 'form-field');
        const labelRow = el('div', 'bulk-label-row');
        const textLabel = el('label', 'form-label', 'Artikel');
        textLabel.setAttribute('for', 'bulk-import-textarea');

        const labelActions = el('div', 'bulk-label-actions');

        const scanCamBtn = el('button', 'bulk-scan-btn');
        scanCamBtn.type = 'button';
        scanCamBtn.append(ICONS.camera(), el('span', '', 'Kamera'));
        scanCamBtn.setAttribute(
          'aria-label',
          hasGeminiApiKey()
            ? 'Zettel mit Rückkamera fotografieren und auslesen'
            : 'KI-Foto-Scan (Gemini API) einrichten'
        );

        const scanGalleryBtn = el('button', 'bulk-paste-btn');
        scanGalleryBtn.type = 'button';
        scanGalleryBtn.append(ICONS.gallery(), el('span', '', 'Galerie'));
        scanGalleryBtn.setAttribute(
          'aria-label',
          hasGeminiApiKey()
            ? 'Zettel-Foto(s) aus Galerie auslesen'
            : 'KI-Foto-Scan (Gemini API) einrichten'
        );

        const pasteBtn = el('button', 'bulk-paste-btn');
        pasteBtn.type = 'button';
        pasteBtn.append(ICONS.clipboard(), el('span', '', 'Einfügen'));
        pasteBtn.setAttribute('aria-label', 'Aus Zwischenablage einfügen');
        pasteBtn.addEventListener('click', async () => {
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            showSnackbar('Zwischenablage wird in diesem Browser nicht unterstützt.', {
              durationMs: 2800,
            });
            return;
          }
          try {
            const clipText = await navigator.clipboard.readText();
            const trimmed = String(clipText ?? '').trim();
            if (!trimmed) {
              showSnackbar('Zwischenablage ist leer.', { durationMs: 2200 });
              return;
            }
            if (textarea.value.trim().length > 0) {
              textarea.value = `${textarea.value.replace(/\s+$/, '')}\n${trimmed}`;
            } else {
              textarea.value = trimmed;
            }
            updatePreview();
            textarea.focus();
          } catch {
            showSnackbar('Zwischenablage-Zugriff verweigert – bitte manuell einfügen.', {
              durationMs: 3200,
            });
          }
        });

        labelActions.append(scanCamBtn, scanGalleryBtn, pasteBtn);
        labelRow.append(textLabel, labelActions);
        textField.appendChild(labelRow);

        const scanStatusBar = el('div', 'ai-scan-status');
        scanStatusBar.hidden = true;
        const scanStatusText = el('span', 'ai-scan-status-text', '');
        const scanCancelBtn = el('button', 'ai-scan-cancel-btn', 'Abbrechen');
        scanCancelBtn.type = 'button';
        scanCancelBtn.addEventListener('click', () => {
          if (scanAbortController) {
            scanAbortController.abort();
          }
        });
        scanStatusBar.append(scanStatusText, scanCancelBtn);
        textField.appendChild(scanStatusBar);

        const textarea = el('textarea', 'form-textarea');
        textarea.id = 'bulk-import-textarea';
        textarea.placeholder =
          '@ Frau Huber\n# Billa Plus\n2x Vollmilch (bio)\n300 g Beinschinken (In Bedienung)\n# Spar\n10x Vollkornspitz';
        textarea.setAttribute('aria-label', 'Artikelliste zum Importieren');
        if (typeof options.initialText === 'string' && options.initialText.trim()) {
          textarea.value = options.initialText.trim();
        }
        textField.appendChild(textarea);

        // Option: Ausgelesene Originalfoto(s) zusätzlich als Foto-Zettel speichern (v34)
        keepPhotosWrap = el('label', 'checkbox-row is-compact');
        keepPhotosWrap.hidden = true;
        keepPhotosCheck = document.createElement('input');
        keepPhotosCheck.type = 'checkbox';
        keepPhotosCheck.checked = Boolean(options.keepScannedPhotos);
        const keepPhotosLabel = el('span', '', 'Originalfoto auch als Foto-Zettel speichern');
        keepPhotosWrap.append(keepPhotosCheck, keepPhotosLabel);
        textField.appendChild(keepPhotosWrap);

        form.appendChild(textField);

        function syncKeepPhotosCheckbox() {
          if (!keepPhotosWrap) return;
          const hasNewImages = scannedPreparedImages.length > 0;
          keepPhotosWrap.hidden = !hasNewImages || target === 'base_catalog';
          if (hasNewImages) {
            keepPhotosLabel.textContent =
              scannedPreparedImages.length === 1
                ? 'Originalfoto auch als Foto-Zettel speichern'
                : `Alle ${scannedPreparedImages.length} Originalfotos auch als Foto-Zettel speichern`;
          }
        }

        async function runAiScan(filesOrPhotos, { isAlreadySaved = false } = {}) {
          if (!filesOrPhotos || filesOrPhotos.length === 0 || isScanning) return;
          if (!hasGeminiApiKey()) {
            openAiSettingsSheet();
            return;
          }
          isScanning = true;
          scanAbortController = new AbortController();
          scanCamBtn.disabled = true;
          scanGalleryBtn.disabled = true;
          pasteBtn.disabled = true;
          scanStatusBar.hidden = false;
          scanStatusBar.className = 'ai-scan-status is-loading';
          scanCancelBtn.hidden = false;

          const aiCfg = getAiSecrets();
          const modelLabel = getModelShortLabel(aiCfg.geminiModel);
          const lvlLabel = getThinkingLevelLabel(aiCfg.geminiThinkingLevel);
          const cnt = filesOrPhotos.length;
          scanStatusText.textContent =
            cnt === 1
              ? `Zettel wird mit ${modelLabel} (${lvlLabel}) gelesen…`
              : `${cnt} Fotos werden mit ${modelLabel} (${lvlLabel}) gelesen…`;

          try {
            const result = await actions.onScanPhotosWithGemini(filesOrPhotos, {
              signal: scanAbortController.signal,
            });
            const scanned = String(result?.text || '').trim();
            if (!scanned) {
              throw new Error('Keine lesbaren Artikel auf dem Foto erkannt.');
            }
            if (!isAlreadySaved && Array.isArray(result?.preparedImages)) {
              scannedPreparedImages = scannedPreparedImages.concat(result.preparedImages);
              syncKeepPhotosCheckbox();
            }
            if (textarea.value.trim().length > 0) {
              textarea.value = `${textarea.value.replace(/\s+$/, '')}\n${scanned}`;
            } else {
              textarea.value = scanned;
            }
            updatePreview();
            scanStatusBar.className = 'ai-scan-status is-success';
            scanCancelBtn.hidden = true;
            scanStatusText.textContent = `✓ Zettel ausgelesen (${modelLabel}) – kurz prüfen & übernehmen`;
          } catch (err) {
            if (err?.name === 'AbortError') {
              scanStatusBar.hidden = true;
            } else {
              scanStatusBar.className = 'ai-scan-status is-error';
              scanCancelBtn.hidden = true;
              scanStatusText.textContent =
                err?.message || 'KI-Scan fehlgeschlagen. Bitte erneut versuchen.';
            }
          } finally {
            isScanning = false;
            scanAbortController = null;
            scanCamBtn.disabled = false;
            scanGalleryBtn.disabled = false;
            pasteBtn.disabled = false;
          }
        }

        function triggerBulkScan(source) {
          if (isScanning) return;
          if (!hasGeminiApiKey()) {
            openAiSettingsSheet();
            return;
          }
          actions.onTriggerAiScanPicker(
            (files) => {
              runAiScan(files, { isAlreadySaved: false });
            },
            { source }
          );
        }

        scanCamBtn.addEventListener('click', () => triggerBulkScan('camera'));
        scanGalleryBtn.addEventListener('click', () => triggerBulkScan('gallery'));

        if (Array.isArray(options.autoScanFiles) && options.autoScanFiles.length > 0) {
          queueMicrotask(() => {
            runAiScan(options.autoScanFiles, { isAlreadySaved: false });
          });
        } else if (Array.isArray(options.autoScanPhotos) && options.autoScanPhotos.length > 0) {
          queueMicrotask(() => {
            runAiScan(options.autoScanPhotos, { isAlreadySaved: true });
          });
        }

        const statsEl = el('div', 'bulk-stats', 'Noch keine Artikel eingegeben.');
        const previewWrap = el('div', 'bulk-preview-list');
        form.append(statsEl, previewWrap);

        const footer = el('div', 'sheet-sticky-footer');
        const importBtn = el('button', 'btn btn-primary btn-block', 'Artikel eingeben');
        importBtn.type = 'submit';
        importBtn.disabled = true;
        footer.appendChild(importBtn);
        form.appendChild(footer);

        function syncTarget() {
          for (const o of segBtns) {
            o.btn.className = 'segmented-btn bulk-target-btn';
            if (o.id === target) o.btn.classList.add('is-active', 'is-primary');
          }
          const activeMeta = ctx.metaById[target] || ctx.metaById.base_catalog;
          targetContextHint.textContent =
            target === 'base_catalog'
              ? activeMeta.contextLabel
              : `Ziel: ${activeMeta.contextLabel}`;
          updatePreview();
        }

        function updatePreview() {
          const analysis = analyzeBulkImport(
            textarea.value,
            state,
            target,
            activeClient.id,
            activeShop.id
          );
          const activeMeta = ctx.metaById[target] || ctx.metaById.base_catalog;
          previewWrap.replaceChildren();

          const hasClients = analysis.hasClientSections && target !== 'base_catalog';
          const hasShops = analysis.hasShopSections && target !== 'base_catalog';
          const activeClientGroups = (analysis.clientGroups || []).filter(
            (g) => g.newCount > 0 || g.isNewClient
          );
          const activeShopGroups = (analysis.shopGroups || []).filter(
            (g) => g.newCount > 0
          );

          if ((hasClients || hasShops) && target !== 'base_catalog') {
            const modeWord = target === 'shopping_list' ? 'Einkaufsliste' : 'Auswahlliste';
            const parts = [modeWord];
            if (hasClients) {
              const cGroups = analysis.clientGroups || [];
              if (cGroups.length === 1) {
                parts.push(
                  cGroups[0].isNewClient
                    ? `${cGroups[0].clientName} (neu)`
                    : cGroups[0].clientName
                );
              } else {
                parts.push(`${cGroups.length} Personen per @`);
              }
            } else {
              parts.push(activeClient.name);
            }
            if (hasShops) {
              const sCnt = analysis.shopGroups.length;
              parts.push(`${sCnt} ${sCnt === 1 ? 'Geschäft' : 'Geschäfte'} per #`);
            }
            const dynamicLabel = parts.join(' · ');
            if (fixedBarLabel) {
              fixedBarLabel.textContent = dynamicLabel;
            } else {
              targetContextHint.textContent = `Ziel: ${dynamicLabel}`;
            }
          } else {
            if (fixedBarLabel) {
              fixedBarLabel.textContent = activeMeta.contextLabel;
            } else {
              targetContextHint.textContent =
                target === 'base_catalog'
                  ? activeMeta.contextLabel
                  : `Ziel: ${activeMeta.contextLabel}`;
            }
          }

          const noteList = Array.isArray(analysis.shopNotes) ? analysis.shopNotes : [];
          const hasActionable =
            analysis.newCount > 0 ||
            (hasClients && analysis.newClientNames.length > 0) ||
            noteList.length > 0;

          if (!hasActionable && analysis.existingCount === 0) {
            statsEl.className = 'bulk-stats';
            statsEl.textContent = 'Noch keine Artikel eingegeben.';
            importBtn.disabled = true;
            importBtn.textContent = 'Artikel eingeben';
            return;
          }

          statsEl.className = hasActionable ? 'bulk-stats has-new' : 'bulk-stats';
          if (analysis.newCount === 0 && hasClients && analysis.newClientNames.length > 0) {
            const cWord =
              analysis.newClientNames.length === 1
                ? 'neue Person wird'
                : 'neue Personen werden';
            statsEl.textContent = `${analysis.newClientNames.length} ${cWord} angelegt: ${analysis.newClientNames.join(', ')}`;
          } else if (hasClients || hasShops) {
            const parts = [];
            if (hasClients) {
              const cGroups = activeClientGroups.length > 0 ? activeClientGroups : analysis.clientGroups;
              if (cGroups.length === 1) {
                parts.push(
                  `${analysis.newCount} Artikel für ${cGroups[0].clientName}${cGroups[0].isNewClient ? ' (neu)' : ''}`
                );
              } else {
                parts.push(`${analysis.newCount} Artikel für ${cGroups.length} Personen`);
              }
              if (analysis.newClientNames.length > 0 && cGroups.length > 1) {
                parts.push(`neu: ${analysis.newClientNames.join(', ')}`);
              }
            } else {
              const shopCnt = activeShopGroups.length || analysis.shopGroups.length;
              parts.push(
                `${analysis.newCount} Artikel in ${shopCnt} ${shopCnt === 1 ? 'Geschäft' : 'Geschäften'}`
              );
            }
            if (hasShops && hasClients) {
              const shopCnt = activeShopGroups.length || analysis.shopGroups.length;
              parts.push(`${shopCnt} ${shopCnt === 1 ? 'Geschäft' : 'Geschäfte'}`);
            }
            if (analysis.newShopNames.length > 0) {
              parts.push(`neue Geschäfte: ${analysis.newShopNames.join(', ')}`);
            }
            const dupHint =
              analysis.existingCount > 0
                ? `, ${analysis.existingCount} bereits vorhanden`
                : '';
            statsEl.textContent = `${parts.join(' · ')}${dupHint}`;
          } else if (target === 'shop_selection' || target === 'client_selection') {
            const detailParts = [];
            if (analysis.reusedCatalogCount > 0) {
              detailParts.push(`${analysis.reusedCatalogCount} aus Katalog`);
            }
            if (analysis.newCatalogCount > 0) {
              detailParts.push(`${analysis.newCatalogCount} neu`);
            }
            const detailStr = detailParts.length > 0 ? ` (${detailParts.join(', ')})` : '';
            statsEl.textContent = `${analysis.newCount} neu für Auswahlliste${detailStr}, ${analysis.existingCount} bereits vorhanden`;
          } else {
            const newWord = analysis.newCount === 1 ? 'neuer Artikel wird' : 'neue Artikel werden';
            statsEl.textContent = `${analysis.newCount} ${newWord} importiert, ${analysis.existingCount} bereits vorhanden`;
          }

          if (hasClients) {
            for (const cg of analysis.clientGroups) {
              const newTag = cg.isNewClient ? ' · neu' : '';
              const countTag = cg.newCount > 0 ? `: ${cg.newCount}` : '';
              const chipCls = cg.isNewClient
                ? 'bulk-preview-chip bulk-client-chip is-new-client'
                : 'bulk-preview-chip bulk-client-chip';
              previewWrap.appendChild(
                el('span', chipCls, `@ ${cg.clientName}${countTag}${newTag}`)
              );
            }
          }

          if (hasShops) {
            const multiClient = hasClients && analysis.clientGroups.length > 1;
            for (const g of analysis.shopGroups) {
              if (g.newCount <= 0 && g.existingCount <= 0) continue;
              const newTag = g.isNewShop && g.newCount > 0 ? ' · neu' : '';
              const prefix = multiClient ? `${g.clientName} / ` : '';
              const chipCls =
                g.isNewShop && g.newCount > 0
                  ? 'bulk-preview-chip bulk-shop-chip is-new-shop'
                  : 'bulk-preview-chip bulk-shop-chip';
              previewWrap.appendChild(
                el('span', chipCls, `${prefix}${g.shopName}: ${g.newCount}${newTag}`)
              );
            }
          }

          if (noteList.length > 0) {
            for (const n of noteList.slice(0, 3)) {
              const prefix = n.hasExplicitShop && n.targetShopName ? `${n.targetShopName}: ` : '';
              previewWrap.appendChild(
                el('span', 'bulk-preview-chip bulk-note-chip', `! ${prefix}${n.text}`)
              );
            }
          }

          const maxItemChips = hasClients || hasShops ? 5 : 8;
          for (const item of analysis.toImport.slice(0, maxItemChips)) {
            const catShort = CATEGORY_MAP[item.category]?.shortLabel || 'Sonstiges';
            const qtyPrefix =
              target === 'shopping_list' && (item.unit || item.qty !== 1)
                ? `${formatQty(item.qty, item.unit)} `
                : '';
            previewWrap.appendChild(
              el('span', 'bulk-preview-chip', `${qtyPrefix}${item.name} · ${catShort}`)
            );
          }
          if (analysis.toImport.length > maxItemChips) {
            previewWrap.appendChild(
              el('span', 'bulk-preview-chip', `+${analysis.toImport.length - maxItemChips} weitere`)
            );
          }

          importBtn.disabled = !hasActionable;
          if (!hasActionable) {
            importBtn.textContent = `Keine neuen Artikel für ${activeMeta.submitTarget}`;
          } else if (analysis.newCount === 0 && hasClients && analysis.newClientNames.length > 0) {
            importBtn.textContent =
              analysis.newClientNames.length === 1
                ? `Person „${analysis.newClientNames[0]}“ anlegen`
                : `${analysis.newClientNames.length} Personen anlegen`;
          } else if (hasClients) {
            if (activeClientGroups.length === 1) {
              const cName = activeClientGroups[0].clientName;
              const shopPart =
                hasShops && activeShopGroups.length > 1
                  ? ` (${activeShopGroups.length} Geschäfte)`
                  : hasShops && activeShopGroups.length === 1
                    ? ` / ${activeShopGroups[0].shopName}`
                    : '';
              importBtn.textContent = `${analysis.newCount} Artikel → ${cName}${shopPart}`;
            } else {
              importBtn.textContent = `${analysis.newCount} Artikel → ${activeClientGroups.length} Personen`;
            }
          } else if (hasShops) {
            if (activeShopGroups.length === 1) {
              const modeWord = target === 'shopping_list' ? 'Einkaufsliste' : 'Auswahlliste';
              importBtn.textContent = `${analysis.newCount} Artikel → ${modeWord} „${activeShopGroups[0].shopName}“`;
            } else {
              importBtn.textContent = `${analysis.newCount} Artikel → ${activeShopGroups.length} Geschäfte`;
            }
          } else {
            importBtn.textContent = `${analysis.newCount} Artikel → ${activeMeta.submitTarget}`;
          }
        }

        textarea.addEventListener('input', updatePreview);
        syncTarget();

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const keepPhotos = Boolean(
            keepPhotosCheck &&
              keepPhotosCheck.checked &&
              scannedPreparedImages.length > 0 &&
              target !== 'base_catalog'
          );
          const photosToSave = keepPhotos ? scannedPreparedImages.slice() : [];
          actions.onRunBulkImport(textarea.value, target, {
            keepPhotos,
            scannedPhotos: photosToSave,
          });
          close();
        });

        body.appendChild(form);
      },
      { stickyFooter: true }
    );
  }

  // --- Bottom-Sheet: JSON-Backup Import-Bestätigung ---

  function openBackupImportConfirmSheet(parsedResult) {
    const { summary, state: importedState } = parsedResult;
    openSheet('Backup importieren?', (body, close) => {
      if (summary.exportedAt) {
        const d = new Date(summary.exportedAt);
        if (!Number.isNaN(d.getTime())) {
          body.appendChild(
            el(
              'span',
              'form-hint',
              `Exportiert am ${d.toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' })} (Schema v${summary.schemaVersion})`
            )
          );
        }
      }

      const grid = el('div', 'backup-summary-grid');
      const cards = [
        { val: summary.clientCount, label: summary.clientCount === 1 ? 'Person' : 'Personen' },
        { val: summary.totalCatalogCount, label: 'Katalogartikel' },
        { val: summary.openItemsCount, label: 'Offene Posten' },
      ];
      for (const c of cards) {
        const card = el('div', 'backup-stat-card');
        card.append(
          el('span', 'backup-stat-value', String(c.val)),
          el('span', 'backup-stat-label', c.label)
        );
        grid.appendChild(card);
      }
      body.appendChild(grid);

      const warnCard = el('div', 'info-card');
      warnCard.append(
        el('span', 'info-card-title', 'Hinweis vor dem Überschreiben'),
        el(
          'span',
          '',
          'Der aktuelle lokale Datenstand (Personen, Geschäfte, Kataloge und Listen) wird durch das Backup ersetzt. Lokale Zettel-Fotos verbleibender Personen bleiben erhalten.'
        )
      );
      body.appendChild(warnCard);

      const actionsRow = el('div', 'sheet-actions-row');
      const cancelBtn = el('button', 'btn btn-secondary', 'Abbrechen');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', close);

      const confirmBtn = el('button', 'btn btn-primary', 'Überschreiben');
      confirmBtn.type = 'button';
      confirmBtn.addEventListener('click', () => {
        actions.onConfirmBackupImport(importedState);
        close();
      });

      actionsRow.append(cancelBtn, confirmBtn);
      body.appendChild(actionsRow);
    });
  }

  // --- Bottom-Sheet: Kategorien-Reihenfolge (individuell pro Klient & Geschäft) ---

  function openCategoriesSheet(state) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = activeClient ? getActiveShop(activeClient.id) : null;
    const scopeText = activeClient && activeShop
      ? `Laufweg: ${activeClient.name} · ${activeShop.name}`
      : 'Laufweg';

    openSheet('Kategorien', (body, close) => {
      const scopeBanner = el('div', 'category-scope-banner');
      const scopeTitle = el('div', 'category-scope-title');
      if (activeClient) {
        const dot = el('span', 'client-dot client-dot-sm');
        dot.style.backgroundColor = activeClient.color;
        scopeTitle.appendChild(dot);
      }
      scopeTitle.appendChild(el('span', '', scopeText));

      const statusBadge = el('span', 'category-scope-badge');
      const syncStatusBadge = () => {
        const isCustom = hasCustomShopCategoryOrder(
          state,
          activeClient?.id,
          activeShop?.id
        );
        statusBadge.textContent = isCustom ? 'Individuell' : 'Standard';
        statusBadge.classList.toggle('is-custom', isCustom);
      };
      syncStatusBadge();

      scopeBanner.append(scopeTitle, statusBadge);
      body.appendChild(scopeBanner);

      body.appendChild(
        el(
          'p',
          'form-hint',
          'Ziehe am Griff, um den Laufweg gezielt für dieses Geschäft festzulegen.'
        )
      );

      const listWrap = el('div', 'category-order-list');

      const updatePositionBadges = () => {
        const rows = listWrap.querySelectorAll('.category-order-row');
        rows.forEach((rowNode, index) => {
          const posNode = rowNode.querySelector('.category-order-pos');
          if (posNode) posNode.textContent = String(index + 1);
        });
      };

      const renderRows = (orderedCats) => {
        listWrap.replaceChildren();
        orderedCats.forEach((cat, idx) => {
          const row = el('div', 'category-order-row');
          row.dataset.catId = cat.id;

          const grip = el('span', 'drag-handle');
          grip.setAttribute('role', 'button');
          grip.setAttribute('aria-label', `${cat.label} verschieben`);
          grip.appendChild(ICONS.grip());

          const label = el('span', 'category-order-label', cat.label);
          const pos = el('span', 'category-order-pos', String(idx + 1));

          row.append(grip, label, pos);
          listWrap.appendChild(row);
        });
      };

      renderRows(getOrderedCategories(state, activeClient?.id, activeShop?.id));

      attachVerticalHandleDrag(listWrap, {
        itemSelector: '.category-order-row[data-cat-id]',
        handleSelector: '.drag-handle',
        idAttr: 'data-cat-id',
        scrollContainer: body,
        onReorder: (orderedCategoryIds) => {
          updatePositionBadges();
          actions.onReorderCategories(orderedCategoryIds);
          syncStatusBadge();
        },
      });

      body.appendChild(listWrap);

      const footer = el('div', 'sheet-footer-sticky');
      const footerStack = el('div', 'sheet-footer-stack');
      const actionsRow = el('div', 'sheet-actions-row');

      const resetBtn = el('button', 'btn btn-secondary', 'Auf Standard zurücksetzen');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        actions.onResetCategoryOrder();
        renderRows(getOrderedCategories(state, activeClient?.id, activeShop?.id));
        syncStatusBadge();
      });

      const applyGlobalBtn = el(
        'button',
        'btn btn-secondary',
        'Als Standard für alle übernehmen'
      );
      applyGlobalBtn.type = 'button';
      applyGlobalBtn.addEventListener('click', () => {
        actions.onSetGlobalCategoryOrder();
        syncStatusBadge();
      });

      actionsRow.append(resetBtn, applyGlobalBtn);

      const doneBtn = el('button', 'btn btn-primary btn-block', 'Fertig');
      doneBtn.type = 'button';
      doneBtn.addEventListener('click', () => close());

      footerStack.append(actionsRow, doneBtn);
      footer.appendChild(footerStack);
      body.appendChild(footer);
    });
  }

  // --- Bottom-Sheet: Daten zurücksetzen (2-Tap-Bestätigung mit 3-s-Timeout) ---

  function openResetSheet(state) {
    const unusedCount = getUnusedBaseCatalogItems(state).length;

    openSheet('Daten zurücksetzen', (body, close, onClose) => {
      const backupBtn = el(
        'button',
        'btn btn-secondary btn-block',
        'Vorher JSON-Backup sichern'
      );
      backupBtn.type = 'button';
      backupBtn.addEventListener('click', () => {
        actions.onExportBackup();
      });
      body.appendChild(backupBtn);

      body.appendChild(el('div', 'divider'));

      const listWrap = el('div', 'reset-action-list');
      let armedId = null;
      let armTimer = null;
      const cardRefs = new Map();

      function clearArm() {
        if (armTimer) {
          clearTimeout(armTimer);
          armTimer = null;
        }
        if (armedId && cardRefs.has(armedId)) {
          const prev = cardRefs.get(armedId);
          prev.btn.classList.remove('is-armed');
          prev.titleEl.textContent = prev.defaultTitle;
        }
        armedId = null;
      }

      onClose(clearArm);

      const defs = [
        {
          id: 'unused',
          title: `Ungenutzte Katalog-Artikel bereinigen (${unusedCount})`,
          desc:
            unusedCount === 0
              ? 'Alle Artikel sind in Verwendung'
              : 'Entfernt Artikel aus dem Gesamtkatalog, die nirgends zugeordnet sind',
          danger: false,
          disabled: unusedCount === 0,
          run: () => actions.onPurgeUnusedCatalogItems(),
        },
        {
          id: 'seed',
          title: 'Grundkatalog auf Standard zurücksetzen',
          desc: 'Stellt Standard-Artikel wieder her; Personen & Einkaufslisten bleiben',
          danger: false,
          disabled: false,
          run: () => actions.onResetBaseCatalogToDefault(),
        },
        {
          id: 'clear',
          title: 'Grundkatalog komplett leeren',
          desc: 'Entfernt alle Artikel im Gesamtkatalog für einen Start bei 0',
          danger: false,
          disabled: false,
          run: () => actions.onClearBaseCatalog(),
        },
        {
          id: 'factory',
          title: 'Alle App-Daten löschen (Werkseinstellungen)',
          desc: 'Löscht alle Personen, Listen, Auswahllisten & Foto-Zettel unwiderruflich',
          danger: true,
          disabled: false,
          run: () => actions.onFactoryResetApp(),
        },
      ];

      for (const def of defs) {
        const btn = el(
          'button',
          def.danger ? 'reset-action-card is-danger' : 'reset-action-card'
        );
        btn.type = 'button';
        if (def.disabled) btn.disabled = true;
        const titleEl = el('span', 'reset-action-title', def.title);
        const descEl = el('span', 'reset-action-desc', def.desc);
        btn.append(titleEl, descEl);

        cardRefs.set(def.id, { btn, titleEl, defaultTitle: def.title });

        if (!def.disabled) {
          btn.addEventListener('click', () => {
            if (armedId !== def.id) {
              clearArm();
              armedId = def.id;
              btn.classList.add('is-armed');
              titleEl.textContent = 'Nochmal tippen zum Bestätigen';
              armTimer = setTimeout(() => {
                clearArm();
              }, 3000);
              return;
            }
            clearArm();
            close();
            def.run();
          });
        }

        listWrap.appendChild(btn);
      }

      body.appendChild(listWrap);
    });
  }

  // --- Bottom-Sheet: Menü-Sheet (kompakt & scrollfrei auf 360×780) ---

  function openQuickHelpSheet() {
    const tips = [
      {
        title: 'Schnelleingabe & Mehrfacheingabe',
        desc: 'Z. B. „2x Milch, Brot, 250 g Äpfel“ oder „1,5 l Milch (laktosefrei)“ eintippen — Kommas trennen mehrere Artikel, Dezimalkommas bleiben geschützt.',
      },
      {
        title: 'Wischen nach rechts & links',
        desc: 'Rechts wischen hakt ab (oder öffnet wieder); links wischen markiert in der Einkaufsliste als „Ausverkauft“ bzw. entfernt in einer Geschäfts-/Personen-Auswahlliste nur dort.',
      },
      {
        title: 'Sofort-Auswahlliste, Sprache & Kamera',
        desc: 'Tippe auf „+ Artikel hinzufügen…“, um sofort die Auswahlliste des Geschäfts per 1-Tap anzuklicken (oder loszutippen). Über 🎤 diktierst du Artikel direkt auf die Liste, über 📷 liest du Zettel per KI aus oder speicherst Foto-Zettel. Den Gesamtkatalog verwaltest du unter ⋮ → Katalog.',
      },
      {
        title: '⋮⋮-Griff & Geschäft wechseln',
        desc: 'Laufweg pro Geschäft sowie Personen und Geschäfte per Griff sortieren; versehentlich im falschen Geschäft eingetragene Artikel im Artikel-Detail direkt verschieben.',
      },
      {
        title: 'Foto-Zettel abstreichen',
        desc: 'Im Modus „Durchstreichen“ tippen für eine rote Linie, mittig verschieben, an den Enden die Länge anpassen, kurz antippen zum Entfernen.',
      },
    ];

    openSheet('Kurzhilfe & Gesten', (body, close) => {
      const list = el('div', 'help-gesture-list');
      for (const tip of tips) {
        const item = el('div', 'help-gesture-item');
        item.append(
          el('strong', 'help-gesture-title', tip.title),
          el('span', 'help-gesture-desc', tip.desc)
        );
        list.appendChild(item);
      }
      body.appendChild(list);

      const okBtn = el('button', 'btn btn-primary btn-block', 'Verstanden');
      okBtn.type = 'button';
      okBtn.addEventListener('click', close);
      body.appendChild(okBtn);
    });
  }

  // --- Bottom-Sheet: Geschäfts-Hinweis am Zettelkopf bearbeiten (v41) ---

  function openShopNoteSheet(shop) {
    const title = shop?.name && shop.id !== DEFAULT_SHOP_ID
      ? `Hinweis · ${shop.name}`
      : 'Zettel-Hinweis';

    openSheet(title, (body, close) => {
      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      const field = el('div', 'form-field');
      field.appendChild(
        el('label', 'form-label', 'Wichtige Erinnerung für diesen Einkauf')
      );
      const input = el('input', 'form-input');
      input.type = 'text';
      input.maxLength = 180;
      input.placeholder = 'z. B. 3×3 Pickerl 25 % (2 Rechnungen), jö-Karte…';
      input.value = shop?.note || '';
      field.append(
        input,
        el(
          'span',
          'form-hint',
          'Erscheint ganz oben am Zettel und wird beim Abschließen des Einkaufs automatisch geleert. Tipp: Auch direkt über „! Text“ im Eingabefeld anlegbar.'
        )
      );
      form.appendChild(field);

      const actionsRow = el('div', 'sheet-actions-row');
      if (shop?.note) {
        const delBtn = el('button', 'btn btn-danger-soft', 'Entfernen');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          actions.onClearShopNote?.();
          close();
        });
        actionsRow.appendChild(delBtn);
      }
      const saveBtn = el('button', 'btn btn-primary', 'Speichern');
      saveBtn.type = 'submit';
      actionsRow.appendChild(saveBtn);
      form.appendChild(actionsRow);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        actions.onSetShopNote?.(input.value);
        close();
      });

      body.appendChild(form);
      requestAnimationFrame(() => input.focus());
    });
  }

  // --- Bottom-Sheet: Mehrseitige Kamera-Aufnahme vor dem KI-Scan (v40) ---

  function openScanStagingSheet({ initialFiles = [], keepPhotos = false } = {}) {
    const entries = Array.from(initialFiles || [])
      .filter(Boolean)
      .map((file) => ({
        file,
        url: URL.createObjectURL(file),
      }));

    openSheet(
      'Zettel-Seiten',
      (body, close, onClose) => {
        let keepChecked = Boolean(keepPhotos);

        onClose(() => {
          for (const e of entries) {
            try {
              URL.revokeObjectURL(e.url);
            } catch {
              // ignorieren
            }
          }
        });

        const titleEl = dom.sheetRoot.querySelector('.sheet-title');
        const hintEl = el(
          'span',
          'form-hint',
          'Fotografiere bei Bedarf weitere Seiten (z. B. Rückseite) – alle Seiten werden gemeinsam im Zusammenhang ausgelesen.'
        );
        const grid = el('div', 'scan-staging-grid');

        const keepRow = el('label', 'checkbox-row is-compact');
        const keepCheck = document.createElement('input');
        keepCheck.type = 'checkbox';
        keepCheck.checked = keepChecked;
        keepCheck.addEventListener('change', () => {
          keepChecked = keepCheck.checked;
        });
        const keepLabel = el('span', '', 'Originalfoto zusätzlich als Zettel behalten');
        keepRow.append(keepCheck, keepLabel);

        const actionsRow = el('div', 'sheet-actions-row');
        const addPageBtn = el('button', 'btn btn-secondary scan-staging-add-btn');
        addPageBtn.type = 'button';
        addPageBtn.append(ICONS.camera(), el('span', '', '+ Weitere Seite'));

        const scanNowBtn = el('button', 'btn btn-primary scan-staging-go-btn');
        scanNowBtn.type = 'button';

        actionsRow.append(addPageBtn, scanNowBtn);

        function addFiles(newFiles) {
          for (const file of Array.from(newFiles || []).filter(Boolean)) {
            entries.push({
              file,
              url: URL.createObjectURL(file),
            });
          }
          renderStaging();
        }

        function triggerMore(source) {
          actions.onTriggerAiScanPicker(
            (files) => {
              if (files && files.length > 0) {
                addFiles(files);
              }
            },
            { source }
          );
        }

        addPageBtn.addEventListener('click', () => triggerMore('camera'));

        scanNowBtn.addEventListener('click', () => {
          if (entries.length === 0) return;
          const filesToScan = entries.map((e) => e.file);
          const keep = Boolean(keepCheck.checked);
          close();
          actions.onRunStagedAiScan(filesToScan, { keepPhotos: keep });
        });

        function renderStaging() {
          const count = entries.length;
          if (titleEl) {
            titleEl.textContent =
              count === 1 ? 'Zettel-Seiten (1)' : `Zettel-Seiten (${count})`;
          }
          keepLabel.textContent =
            count <= 1
              ? 'Originalfoto zusätzlich als Zettel behalten'
              : `Alle ${count} Originalfotos zusätzlich als Zettel behalten`;

          scanNowBtn.disabled = count === 0;
          scanNowBtn.replaceChildren(
            ICONS.sparkle(),
            el(
              'span',
              '',
              count <= 1 ? 'Auslesen (1)' : `Auslesen (${count})`
            )
          );

          grid.replaceChildren();
          entries.forEach((entry, idx) => {
            const card = el('div', 'scan-thumb-card');
            const img = document.createElement('img');
            img.className = 'scan-thumb-img';
            img.src = entry.url;
            img.alt = `Seite ${idx + 1}`;

            const badge = el('span', 'scan-thumb-badge', `Seite ${idx + 1}`);
            const removeBtn = el('button', 'scan-thumb-remove');
            removeBtn.type = 'button';
            removeBtn.setAttribute('aria-label', `Seite ${idx + 1} entfernen`);
            removeBtn.appendChild(ICONS.close());
            removeBtn.addEventListener('click', () => {
              const [removed] = entries.splice(idx, 1);
              if (removed?.url) {
                try {
                  URL.revokeObjectURL(removed.url);
                } catch {
                  // ignorieren
                }
              }
              renderStaging();
            });

            card.append(img, badge, removeBtn);
            grid.appendChild(card);
          });

          const addTile = el('button', 'scan-add-tile');
          addTile.type = 'button';
          addTile.setAttribute('aria-label', 'Weitere Seite fotografieren');
          addTile.append(ICONS.plus(), el('span', '', 'Seite'));
          addTile.addEventListener('click', () => triggerMore('camera'));
          grid.appendChild(addTile);
        }

        renderStaging();
        body.append(hintEl, grid, keepRow, actionsRow);
      }
    );
  }

  // --- Bottom-Sheet: Zettel erfassen (direkte Rückkamera + Galerie, v39/v42) ---

  function openCaptureMenuSheet(options = {}) {
    const aiReady = hasGeminiApiKey();
    const sheetTitle =
      typeof options.title === 'string' && options.title.trim()
        ? options.title.trim()
        : 'Zettel erfassen';

    openSheet(sheetTitle, (body, close) => {
      const list = el('div', 'capture-action-list');
      let keepPhotosCheck = null;

      if (typeof options.subtitle === 'string' && options.subtitle.trim()) {
        body.appendChild(el('span', 'form-hint', options.subtitle.trim()));
      }

      function addCard({ icon, title, desc, primary = false, onClick }) {
        const card = el(
          'button',
          primary ? 'capture-action-card is-primary' : 'capture-action-card'
        );
        card.type = 'button';

        const iconBox = el('span', 'capture-action-icon');
        iconBox.setAttribute('aria-hidden', 'true');
        iconBox.appendChild(icon);

        const textWrap = el('span', 'capture-action-text');
        textWrap.append(
          el('span', 'capture-action-title', title),
          el('span', 'capture-action-desc', desc)
        );

        card.append(iconBox, textWrap);
        card.addEventListener('click', () => {
          const keep = Boolean(keepPhotosCheck?.checked);
          close();
          onClick(keep);
        });
        list.appendChild(card);
      }

      addCard({
        icon: ICONS.camera(),
        title: options.voiceTriggered
          ? 'Kamera jetzt starten (KI-Scan)'
          : 'Zettel fotografieren (KI-Scan)',
        desc: aiReady
          ? 'Öffnet direkt die Rückkamera (Seite 1, 2 …) und liest die Artikel ein'
          : 'Gemini API-Key einrichten, um Zettel automatisch auszulesen',
        primary: true,
        onClick: (keep) => {
          actions.onStartAiPhotoCapture({ keepPhotos: keep, source: 'camera' });
        },
      });

      if (aiReady) {
        addCard({
          icon: ICONS.gallery(),
          title: 'Fotos aus Galerie auslesen',
          desc: '1 oder mehrere Fotos (z. B. Vorder- & Rückseite) gleichzeitig scannen',
          primary: false,
          onClick: (keep) => {
            actions.onStartAiPhotoCapture({ keepPhotos: keep, source: 'gallery' });
          },
        });

        const keepRow = el('label', 'checkbox-row is-compact capture-keep-row');
        keepPhotosCheck = document.createElement('input');
        keepPhotosCheck.type = 'checkbox';
        keepPhotosCheck.checked = Boolean(options.defaultKeepPhotos);
        keepRow.append(
          keepPhotosCheck,
          el('span', '', 'Originalfoto zusätzlich als Zettel behalten')
        );
        list.appendChild(keepRow);
      }

      addCard({
        icon: ICONS.camera(),
        title: 'Nur als Foto-Zettel speichern',
        desc: '100 % offline speichern zum Heranzoomen & Durchstreichen',
        primary: false,
        onClick: () => {
          actions.onTriggerOfflinePhotoPicker();
        },
      });

      body.appendChild(list);
      body.appendChild(el('div', 'divider'));

      const textListBtn = el('button', 'btn btn-secondary btn-block capture-text-btn');
      textListBtn.type = 'button';
      textListBtn.append(ICONS.clipboard(), el('span', '', 'Textliste einfügen (Zwischenablage)'));
      textListBtn.addEventListener('click', () => {
        actions.onOpenBulkImportSheet();
      });
      body.appendChild(textListBtn);
    });
  }

  // --- Bottom-Sheet: Zur Auswahlliste hinzufügen (+ Neu in Katalog-Verwaltung, v36) ---

  function openCatalogAddMenuSheet(state, viewState = {}) {
    const aiReady = hasGeminiApiKey();
    const complexity = getUiComplexityState(state);
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const activeShop = getActiveShop(state.activeClientId);
    const hasNamedShop = activeShop && activeShop.id !== DEFAULT_SHOP_ID;
    const scope = complexity.isSimpleMode
      ? 'all'
      : viewState.catalogScope === 'shop' && !hasNamedShop
        ? 'client'
        : viewState.catalogScope || 'all';
    const sheetTitle =
      scope === 'shop'
        ? `Zu „${activeShop.name}“ hinzufügen`
        : scope === 'client'
          ? `Zu „${activeClient.name}“ hinzufügen`
          : 'Zum Katalog hinzufügen';

    openSheet(sheetTitle, (body, close) => {
      const list = el('div', 'capture-action-list');

      function addCard({ icon, title, desc, primary = false, onClick }) {
        const card = el(
          'button',
          primary ? 'capture-action-card is-primary' : 'capture-action-card'
        );
        card.type = 'button';

        const iconBox = el('span', 'capture-action-icon');
        iconBox.setAttribute('aria-hidden', 'true');
        iconBox.appendChild(icon);

        const textWrap = el('span', 'capture-action-text');
        textWrap.append(
          el('span', 'capture-action-title', title),
          el('span', 'capture-action-desc', desc)
        );

        card.append(iconBox, textWrap);
        card.addEventListener('click', () => {
          close();
          onClick();
        });
        list.appendChild(card);
      }

      addCard({
        icon: ICONS.plus(),
        title: 'Einzelnen Artikel anlegen',
        desc: 'Neuen Artikel mit Kategorie, Einheit & optionaler Notiz speichern',
        primary: true,
        onClick: () => {
          actions.onOpenNewCatalogItem(viewState.searchQuery?.trim() || '');
        },
      });

      addCard({
        icon: ICONS.camera(),
        title: 'Foto aufnehmen (KI-Scan)',
        desc: aiReady
          ? 'Direkt mit der Rückkamera abfotografieren & auslesen'
          : 'Gemini API-Key einrichten, um Fotos automatisch auszulesen',
        primary: false,
        onClick: () => {
          actions.onStartAiPhotoCapture({ keepPhotos: false, source: 'camera' });
        },
      });

      if (aiReady) {
        addCard({
          icon: ICONS.gallery(),
          title: 'Fotos aus Galerie auslesen',
          desc: '1 oder mehrere Fotos direkt in diese Auswahlliste einlesen',
          primary: false,
          onClick: () => {
            actions.onStartAiPhotoCapture({ keepPhotos: false, source: 'gallery' });
          },
        });
      }

      addCard({
        icon: ICONS.clipboard(),
        title: 'Textliste einfügen',
        desc: 'Mehrere Artikel aus der Zwischenablage in den Katalog übernehmen',
        primary: false,
        onClick: () => {
          actions.onOpenBulkImportSheet();
        },
      });

      if (!complexity.isSimpleMode && (scope === 'shop' || scope === 'client')) {
        addCard({
          icon: ICONS.assign(),
          title: 'Aus Gesamtkatalog zuordnen',
          desc:
            scope === 'shop'
              ? `Vorhandene Artikel per 1-Tap zu „${activeShop.name}“ hinzufügen`
              : `Vorhandene Artikel per 1-Tap zu „${activeClient.name}“ hinzufügen`,
          primary: false,
          onClick: () => {
            actions.onEnterSelectionPickMode(scope);
          },
        });
      }

      body.appendChild(list);
    });
  }

  // --- Bottom-Sheet: KI-Zettel-Scan (Google AI Studio / Gemini API, v31) ---

  function openAiSettingsSheet() {
    const initial = getAiSecrets();

    openSheet(
      'KI-Zettel-Scan (Gemini)',
      (body, close, onClose) => {
        let selectedThinking = normalizeThinkingLevel(initial.geminiThinkingLevel);
        let dynamicModels = [];
        let activeTestController = null;

        onClose(() => {
          if (activeTestController) {
            activeTestController.abort();
            activeTestController = null;
          }
        });

        const form = el('form', 'sheet-sticky-form');

        const infoCard = el('div', 'info-card');
        infoCard.append(
          el('span', 'info-card-title', 'Direkt über deinen Google AI Studio Key'),
          el(
            'span',
            '',
            'Der API-Key wird ausschließlich lokal auf diesem Gerät gespeichert (IndexedDB) und niemals in ein JSON-Backup exportiert.'
          )
        );
        form.appendChild(infoCard);

        // API-Key Eingabe mit Anzeigen/Verbergen
        const keyField = el('div', 'form-field');
        const keyLabel = el('label', 'form-label', 'Gemini API-Key');
        keyLabel.setAttribute('for', 'ai-api-key-input');

        const keyWrap = el('div', 'ai-key-input-wrap');
        const keyInput = el('input', 'form-input ai-key-input');
        keyInput.id = 'ai-api-key-input';
        keyInput.type = 'password';
        keyInput.autocomplete = 'off';
        keyInput.spellcheck = false;
        keyInput.placeholder = 'AIza… oder AQ.…';
        keyInput.value = initial.geminiApiKey || '';

        const eyeBtn = el('button', 'icon-btn ai-eye-btn');
        eyeBtn.type = 'button';
        eyeBtn.setAttribute('aria-label', 'API-Key anzeigen');
        eyeBtn.appendChild(ICONS.eye());
        eyeBtn.addEventListener('click', () => {
          const reveal = keyInput.type === 'password';
          keyInput.type = reveal ? 'text' : 'password';
          eyeBtn.classList.toggle('is-active', reveal);
          eyeBtn.setAttribute('aria-label', reveal ? 'API-Key verbergen' : 'API-Key anzeigen');
        });

        keyWrap.append(keyInput, eyeBtn);
        keyField.append(keyLabel, keyWrap);
        form.appendChild(keyField);

        // App-konforme Modell-Auswahl (Custom Dark-Mode Picker statt nativem Android-Select)
        let selectedModel = normalizeModelId(initial.geminiModel);
        let modelListOpen = false;

        const modelField = el('div', 'form-field');
        const modelLabelRow = el('div', 'bulk-label-row');
        const modelLabel = el('span', 'form-label', 'Gemini-Modell');

        const loadModelsBtn = el('button', 'bulk-paste-btn', 'Modelle laden');
        loadModelsBtn.type = 'button';
        modelLabelRow.append(modelLabel, loadModelsBtn);

        const modelTrigger = el('button', 'ai-model-trigger');
        modelTrigger.type = 'button';
        modelTrigger.setAttribute('aria-haspopup', 'listbox');
        modelTrigger.setAttribute('aria-expanded', 'false');

        const triggerTextWrap = el('span', 'ai-model-trigger-text');
        const triggerTitle = el('span', 'ai-model-trigger-title', '');
        const triggerSub = el('span', 'ai-model-trigger-sub', '');
        triggerTextWrap.append(triggerTitle, triggerSub);
        modelTrigger.append(triggerTextWrap, ICONS.chevron());

        const modelDropdown = el('div', 'ai-model-dropdown');
        modelDropdown.setAttribute('role', 'listbox');
        modelDropdown.setAttribute('aria-label', 'Gemini-Modell wählen');
        modelDropdown.hidden = true;

        function setModelListOpen(open) {
          modelListOpen = Boolean(open);
          modelDropdown.hidden = !modelListOpen;
          modelTrigger.classList.toggle('is-open', modelListOpen);
          modelTrigger.setAttribute('aria-expanded', String(modelListOpen));
        }

        function renderModelPicker() {
          const opts = buildModelSelectOptions(dynamicModels, selectedModel);
          const currentOpt = opts.find((o) => o.id === selectedModel) || opts[0];
          if (currentOpt) {
            selectedModel = currentOpt.id;
            triggerTitle.textContent = currentOpt.shortLabel || currentOpt.id;
            triggerSub.textContent = currentOpt.desc || currentOpt.id;
          }

          modelDropdown.replaceChildren();
          for (const opt of opts) {
            const isSelected = opt.id === selectedModel;
            const row = el(
              'button',
              isSelected ? 'ai-model-option is-selected' : 'ai-model-option'
            );
            row.type = 'button';
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', String(isSelected));

            const info = el('span', 'ai-model-option-info');
            const titleLine = el('span', 'ai-model-option-title-line');
            titleLine.appendChild(
              el('span', 'ai-model-option-name', opt.shortLabel || opt.id)
            );
            if (opt.recommended) {
              titleLine.appendChild(el('span', 'ai-model-rec-pill', 'Empfohlen'));
            }
            info.append(
              titleLine,
              el('span', 'ai-model-option-desc', opt.desc || opt.id)
            );

            const checkWrap = el('span', 'ai-model-option-check');
            checkWrap.setAttribute('aria-hidden', 'true');
            if (isSelected) {
              checkWrap.appendChild(ICONS.check());
            }

            row.append(info, checkWrap);
            row.addEventListener('click', () => {
              selectedModel = opt.id;
              renderModelPicker();
              setModelListOpen(false);
            });
            modelDropdown.appendChild(row);
          }
        }

        modelTrigger.addEventListener('click', () => {
          setModelListOpen(!modelListOpen);
        });

        renderModelPicker();

        modelField.append(modelLabelRow, modelTrigger, modelDropdown);
        form.appendChild(modelField);

        // Denktiefe (Thinking-Stufe: Niedrig / Mittel / Hoch)
        const thinkField = el('div', 'form-field');
        thinkField.appendChild(el('span', 'form-label', 'Denktiefe (Thinking-Stufe)'));
        const thinkSeg = el('div', 'segmented');
        const thinkBtns = [];

        function syncThinking() {
          for (const entry of thinkBtns) {
            entry.btn.className = 'segmented-btn';
            if (entry.id === selectedThinking) {
              entry.btn.classList.add('is-active', 'is-primary');
            }
          }
        }

        for (const lvl of GEMINI_THINKING_LEVELS) {
          const btn = el('button', 'segmented-btn', lvl.label);
          btn.type = 'button';
          btn.addEventListener('click', () => {
            selectedThinking = lvl.id;
            syncThinking();
          });
          thinkBtns.push({ id: lvl.id, btn });
          thinkSeg.appendChild(btn);
        }
        syncThinking();
        thinkField.append(
          thinkSeg,
          el(
            'span',
            'form-hint',
            '„Mittel“ bietet das beste Verhältnis aus Handschrift-Treffsicherheit und Geschwindigkeit.'
          )
        );
        form.appendChild(thinkField);

        // Test-Zeile + Status
        const testRow = el('div', 'sheet-actions-row');
        const testBtn = el('button', 'btn btn-secondary', 'Verbindung testen');
        testBtn.type = 'button';
        testRow.appendChild(testBtn);

        if (initial.geminiApiKey) {
          const removeKeyBtn = el('button', 'btn btn-danger-soft', 'Key entfernen');
          removeKeyBtn.type = 'button';
          removeKeyBtn.addEventListener('click', async () => {
            await actions.onSaveAiSettings({
              geminiApiKey: '',
              geminiModel: selectedModel,
              geminiThinkingLevel: selectedThinking,
            });
            close();
          });
          testRow.appendChild(removeKeyBtn);
        }
        form.appendChild(testRow);

        const statusBox = el('div', 'ai-scan-status');
        statusBox.hidden = true;
        form.appendChild(statusBox);

        loadModelsBtn.addEventListener('click', async () => {
          const rawKey = keyInput.value.trim();
          if (!rawKey) {
            statusBox.hidden = false;
            statusBox.className = 'ai-scan-status is-error';
            statusBox.textContent = 'Bitte zuerst deinen Gemini API-Key eingeben.';
            keyInput.focus();
            return;
          }
          if (activeTestController) activeTestController.abort();
          activeTestController = new AbortController();
          loadModelsBtn.disabled = true;
          testBtn.disabled = true;
          statusBox.hidden = false;
          statusBox.className = 'ai-scan-status is-loading';
          statusBox.textContent = 'Lade verfügbare Modelle aus deinem Konto…';
          try {
            const ids = await actions.onFetchGeminiModels(rawKey, {
              signal: activeTestController.signal,
            });
            dynamicModels = ids;
            renderModelPicker();
            setModelListOpen(true);
            statusBox.className = 'ai-scan-status is-success';
            statusBox.textContent = `✓ ${ids.length} verfügbare Gemini-Modelle geladen.`;
          } catch (err) {
            if (err?.name !== 'AbortError') {
              statusBox.className = 'ai-scan-status is-error';
              statusBox.textContent = err?.message || 'Modelle konnten nicht geladen werden.';
            }
          } finally {
            activeTestController = null;
            loadModelsBtn.disabled = false;
            testBtn.disabled = false;
          }
        });

        testBtn.addEventListener('click', async () => {
          const rawKey = keyInput.value.trim();
          if (!rawKey) {
            statusBox.hidden = false;
            statusBox.className = 'ai-scan-status is-error';
            statusBox.textContent = 'Bitte zuerst deinen Gemini API-Key eingeben.';
            keyInput.focus();
            return;
          }
          if (activeTestController) activeTestController.abort();
          activeTestController = new AbortController();
          testBtn.disabled = true;
          loadModelsBtn.disabled = true;
          statusBox.hidden = false;
          statusBox.className = 'ai-scan-status is-loading';
          statusBox.textContent = `Teste ${getModelShortLabel(selectedModel)} (${getThinkingLevelLabel(selectedThinking)})…`;
          try {
            const res = await actions.onTestGeminiConnection({
              apiKey: rawKey,
              model: selectedModel,
              thinkingLevel: selectedThinking,
              signal: activeTestController.signal,
            });
            statusBox.className = 'ai-scan-status is-success';
            statusBox.textContent = `✓ Verbindung aktiv · ${getModelShortLabel(res.model)} (${res.latencyMs} ms)`;
          } catch (err) {
            if (err?.name !== 'AbortError') {
              statusBox.className = 'ai-scan-status is-error';
              statusBox.textContent = err?.message || 'Verbindungstest fehlgeschlagen.';
            }
          } finally {
            activeTestController = null;
            testBtn.disabled = false;
            loadModelsBtn.disabled = false;
          }
        });

        const footer = el('div', 'sheet-sticky-footer');
        const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
        saveBtn.type = 'submit';
        footer.appendChild(saveBtn);
        form.appendChild(footer);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          await actions.onSaveAiSettings({
            geminiApiKey: keyInput.value.trim(),
            geminiModel: selectedModel,
            geminiThinkingLevel: selectedThinking,
          });
          close();
        });

        body.appendChild(form);
      },
      { stickyFooter: true }
    );
  }

  function openMenuSheet(state, storageInfo, viewState = {}) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];

    openSheet('Menü', (body, close) => {
      // Sektion „Verwalten“ (kompaktes 2×2-Raster inkl. Katalog, v36)
      const manageField = el('div', 'form-field');
      manageField.appendChild(el('span', 'form-label', 'Verwalten'));

      const manageGrid = el('div', 'menu-manage-grid');
      const manageClientsBtn = el('button', 'btn btn-secondary', 'Personen');
      manageClientsBtn.type = 'button';
      manageClientsBtn.addEventListener('click', () => {
        openClientsSheet(state, viewState);
      });

      const manageShopsBtn = el(
        'button',
        'btn btn-secondary',
        `Geschäfte (${activeClient.shops?.length || 1})`
      );
      manageShopsBtn.type = 'button';
      manageShopsBtn.addEventListener('click', () => {
        openShopsSheet(state, viewState);
      });

      const manageCategoriesBtn = el('button', 'btn btn-secondary', 'Kategorien');
      manageCategoriesBtn.type = 'button';
      manageCategoriesBtn.addEventListener('click', () => {
        openCategoriesSheet(state);
      });

      const manageCatalogBtn = el('button', 'btn btn-secondary', 'Katalog');
      manageCatalogBtn.type = 'button';
      manageCatalogBtn.addEventListener('click', () => {
        close();
        actions.onSwitchTab('catalog');
      });

      manageGrid.append(
        manageClientsBtn,
        manageShopsBtn,
        manageCategoriesBtn,
        manageCatalogBtn
      );
      manageField.appendChild(manageGrid);
      body.appendChild(manageField);

      body.appendChild(el('div', 'divider'));

      // Sektion „Daten & Import“
      const dataField = el('div', 'form-field');
      dataField.appendChild(el('span', 'form-label', 'Daten & Import'));

      const dataActions = el('div', 'sheet-actions');
      const bulkBtn = el('button', 'btn btn-secondary btn-block', 'Liste einfügen');
      bulkBtn.type = 'button';
      bulkBtn.addEventListener('click', () => {
        actions.onOpenBulkImportSheet();
      });
      dataActions.appendChild(bulkBtn);

      const aiSecrets = getAiSecrets();
      const aiConfigured = hasGeminiApiKey();
      const aiRow = el('button', 'menu-toggle-row menu-ai-row');
      aiRow.type = 'button';
      const aiLeft = el('span', 'menu-ai-left');
      aiLeft.append(ICONS.sparkle(), el('span', '', 'KI-Zettel-Scan (Gemini)'));
      const aiStatus = el(
        'span',
        aiConfigured ? 'menu-ai-badge is-active' : 'menu-ai-badge',
        aiConfigured
          ? `${getModelShortLabel(aiSecrets.geminiModel)} · ${getThinkingLevelLabel(aiSecrets.geminiThinkingLevel)}`
          : 'Einrichten'
      );
      aiRow.append(aiLeft, aiStatus);
      aiRow.addEventListener('click', () => {
        openAiSettingsSheet();
      });
      dataActions.appendChild(aiRow);

      const backupRow = el('div', 'sheet-actions-row');
      const exportBtn = el('button', 'btn btn-secondary', 'JSON-Export');
      exportBtn.type = 'button';
      exportBtn.addEventListener('click', () => {
        actions.onExportBackup();
        close();
      });

      const importBtn = el('button', 'btn btn-secondary', 'JSON-Import');
      importBtn.type = 'button';
      importBtn.addEventListener('click', () => {
        close();
        actions.onTriggerBackupImport();
      });
      backupRow.append(exportBtn, importBtn);
      dataActions.appendChild(backupRow);

      dataField.append(
        dataActions,
        el('span', 'form-hint', 'Foto-Zettel bleiben lokal am Gerät.')
      );
      body.appendChild(dataField);

      // Zettel-Stil (Dunkles Notizbuch | Warmes Papier, v37)
      let currentPaperStyle = normalizePaperStyle(state.settings?.paperStyle);
      const styleRow = el('div', 'menu-style-row');
      styleRow.appendChild(el('span', 'menu-toggle-label', 'Zettel-Stil'));
      const styleSeg = el('div', 'menu-style-seg');
      const styleOpts = [
        { id: 'dark', label: 'Dunkel' },
        { id: 'paper', label: 'Papier' },
      ];
      const styleBtns = [];
      function syncStyleBtns() {
        for (const entry of styleBtns) {
          entry.btn.classList.toggle('is-active', entry.id === currentPaperStyle);
          entry.btn.setAttribute('aria-pressed', String(entry.id === currentPaperStyle));
        }
      }
      for (const opt of styleOpts) {
        const b = el('button', 'menu-style-btn', opt.label);
        b.type = 'button';
        b.addEventListener('click', () => {
          currentPaperStyle = opt.id;
          syncStyleBtns();
          actions.onSetPaperStyle?.(opt.id);
        });
        styleBtns.push({ id: opt.id, btn: b });
        styleSeg.appendChild(b);
      }
      syncStyleBtns();
      styleRow.appendChild(styleSeg);
      body.appendChild(styleRow);

      if (viewState.wakeLockSupported) {
        let wakeEnabled = state.settings?.wakeLockEnabled !== false;
        const wakeRow = el('button', 'menu-toggle-row');
        wakeRow.type = 'button';
        wakeRow.setAttribute('aria-pressed', String(wakeEnabled));
        const wakeSwitch = el('span', wakeEnabled ? 'toggle-switch is-on' : 'toggle-switch');
        wakeSwitch.setAttribute('aria-hidden', 'true');
        wakeSwitch.appendChild(el('span', 'toggle-switch-knob'));
        wakeRow.append(el('span', 'menu-toggle-label', 'Display wach halten'), wakeSwitch);
        wakeRow.addEventListener('click', () => {
          actions.onToggleWakeLock?.();
          wakeEnabled = !wakeEnabled;
          wakeRow.setAttribute('aria-pressed', String(wakeEnabled));
          wakeSwitch.classList.toggle('is-on', wakeEnabled);
        });
        body.appendChild(wakeRow);
      }

      const footerActionsRow = el('div', 'sheet-actions-row menu-footer-actions');
      const helpTriggerBtn = el(
        'button',
        'btn btn-secondary menu-reset-trigger',
        'Kurzhilfe'
      );
      helpTriggerBtn.type = 'button';
      helpTriggerBtn.addEventListener('click', () => {
        openQuickHelpSheet();
      });

      const resetTriggerBtn = el(
        'button',
        'btn btn-secondary menu-reset-trigger',
        'Zurücksetzen…'
      );
      resetTriggerBtn.type = 'button';
      resetTriggerBtn.addEventListener('click', () => {
        openResetSheet(state);
      });

      footerActionsRow.append(helpTriggerBtn, resetTriggerBtn);
      body.appendChild(footerActionsRow);

      // Einzeilige Status-Fußzeile (Speicher + Persistenz + Version v24)
      const persistLabel = !storageInfo.supported
        ? 'lokal'
        : storageInfo.persisted
          ? 'persistiert'
          : 'Standard';
      const statusLine =
        typeof storageInfo.usage === 'number'
          ? `Speicher: ${formatBytes(storageInfo.usage)} (${persistLabel}) · v43`
          : `Speicher: ${persistLabel} · v43`;
      body.appendChild(el('div', 'menu-status-footer', statusLine));
    });
  }

  // --- Haupt-Render ---

  function render(state, viewState) {
    lastRenderedState = state;
    lastRenderedViewState = viewState;
    renderChrome(state, viewState);
    renderSuggestions(state, viewState);
    if (viewState.activeTab === 'catalog') {
      renderCatalogView(state, viewState);
    } else {
      renderShoppingList(state);
    }
    if (!dom.sheetRoot.hidden && typeof activeSheetRefresh === 'function') {
      activeSheetRefresh(state, viewState);
    }
  }

  function renderSearchOnly(state, viewState) {
    syncSearchControls(viewState);
    if (viewState.activeTab === 'catalog') {
      const resultsEl = dom.mainContent.querySelector('[data-catalog-results="true"]');
      if (resultsEl) {
        renderCatalogResultsInto(resultsEl, state, viewState);
      } else {
        renderCatalogView(state, viewState);
      }
    } else {
      renderSuggestions(state, viewState);
    }
  }

  return {
    render,
    renderSearchOnly,
    syncSearchControls,
    showSnackbar,
    hideSnackbar,
    clearHeaderUndo,
    hasHeaderUndo,
    showUpdateBanner,
    hideUpdateBanner,
    closeSheet,
    isSheetOpen: () => !dom.sheetRoot.hidden,
    openClientSwitcherSheet,
    openShopSwitcherSheet,
    openClientsSheet,
    openShopsSheet,
    openCategoriesSheet,
    openQtyUnitSheet,
    openItemDetailSheet,
    openCatalogItemSheet,
    openAssignSelectionsSheet,
    openBulkImportSheet,
    openScanStagingSheet,
    openCaptureMenuSheet,
    openCatalogAddMenuSheet,
    openAiSettingsSheet,
    openBackupImportConfirmSheet,
    openResetSheet,
    openMenuSheet,
    focusSearchInput: () => dom.searchInput.focus(),
  };
}
