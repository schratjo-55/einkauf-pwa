/**
 * DOM-Rendering, Bottom-Sheets und Snackbar für Meilenstein 1.
 * Strikte XSS-Sicherheit: alle Nutzereingaben werden ausschließlich per textContent gesetzt.
 */

import {
  CATEGORIES,
  CATEGORY_MAP,
  categorizeItem,
  compareDeAT,
  normalizeItemName,
} from './categories.js';
import {
  CLIENT_COLORS,
  mergeCatalogForClient,
  searchMergedCatalog,
} from './store.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(paths, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  for (const spec of paths) {
    const el = document.createElementNS(SVG_NS, spec.tag || 'path');
    for (const [k, v] of Object.entries(spec)) {
      if (k === 'tag') continue;
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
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
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return 'Unbekannt';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function findListItemForCatalog(list, catItem) {
  const norm = normalizeItemName(catItem.name);
  return (
    list.find((entry) => {
      if (catItem.baseId && entry.catalogRef?.baseId === catItem.baseId) return true;
      if (catItem.clientItemId && entry.catalogRef?.clientItemId === catItem.clientItemId) {
        return true;
      }
      return normalizeItemName(entry.name) === norm;
    }) || null
  );
}

export function createUI(actions) {
  const dom = {
    clientSwitcherBtn: document.getElementById('client-switcher-btn'),
    headerClientDot: document.getElementById('header-client-dot'),
    headerClientName: document.getElementById('header-client-name'),
    menuBtn: document.getElementById('menu-btn'),
    mainContent: document.getElementById('main-content'),
    snackbar: document.getElementById('snackbar'),
    suggestionsPopover: document.getElementById('suggestions-popover'),
    quickInputForm: document.getElementById('quick-input-form'),
    searchInput: document.getElementById('search-input'),
    searchClearBtn: document.getElementById('search-clear-btn'),
    quickAddBtn: document.getElementById('quick-add-btn'),
    cameraBtn: document.getElementById('camera-btn'),
    tabList: document.getElementById('tab-list'),
    tabCatalog: document.getElementById('tab-catalog'),
    badgeList: document.getElementById('badge-list'),
    badgeCatalog: document.getElementById('badge-catalog'),
    sheetRoot: document.getElementById('sheet-root'),
  };

  let snackbarTimer = null;
  let chipStripScrollLeft = 0;

  // --- Persistente Event-Listener ---

  dom.clientSwitcherBtn.addEventListener('click', () => actions.onOpenClientsSheet());
  dom.menuBtn.addEventListener('click', () => actions.onOpenMenuSheet());
  dom.cameraBtn.addEventListener('click', () => actions.onCameraClick());

  dom.tabList.addEventListener('click', () => actions.onSwitchTab('list'));
  dom.tabCatalog.addEventListener('click', () => actions.onSwitchTab('catalog'));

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
    const { undoLabel = 'Rückgängig', onUndo = null, durationMs = 4500 } = options;
    hideSnackbar();
    const msgSpan = el('span', 'snackbar-msg', message);
    dom.snackbar.appendChild(msgSpan);

    if (typeof onUndo === 'function') {
      const undoBtn = el('button', 'snackbar-undo-btn', undoLabel);
      undoBtn.type = 'button';
      undoBtn.addEventListener('click', () => {
        hideSnackbar();
        onUndo();
      });
      dom.snackbar.appendChild(undoBtn);
    }

    dom.snackbar.hidden = false;
    snackbarTimer = setTimeout(() => {
      hideSnackbar();
    }, durationMs);
  }

  // --- Bottom-Sheet-Hilfsfunktion ---

  function closeSheet() {
    dom.sheetRoot.hidden = true;
    dom.sheetRoot.replaceChildren();
  }

  function openSheet(title, buildBody) {
    dom.sheetRoot.replaceChildren();
    const sheet = el('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', title);

    const handle = el('div', 'sheet-handle');
    const header = el('div', 'sheet-header');
    const h2 = el('h2', 'sheet-title', title);
    const closeBtn = el('button', 'icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.appendChild(ICONS.close());
    closeBtn.addEventListener('click', closeSheet);

    header.append(h2, closeBtn);
    const body = el('div', 'sheet-body');
    buildBody(body, closeSheet);

    sheet.append(handle, header, body);
    dom.sheetRoot.appendChild(sheet);
    dom.sheetRoot.hidden = false;
  }

  // --- Rendering: Header & Chrome ---

  function renderChrome(state, viewState) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    if (activeClient) {
      dom.headerClientDot.style.backgroundColor = activeClient.color;
      dom.headerClientName.textContent = activeClient.name;
    }

    const list = state.shoppingLists[state.activeClientId] || [];
    const openCount = list.filter((i) => i.status === 'open').length;
    const mergedCount = mergeCatalogForClient(state, state.activeClientId).length;

    dom.badgeList.textContent = String(openCount);
    dom.badgeList.hidden = openCount === 0;

    dom.badgeCatalog.textContent = String(mergedCount);
    dom.badgeCatalog.hidden = mergedCount === 0;

    const isList = viewState.activeTab === 'list';
    dom.tabList.classList.toggle('is-active', isList);
    dom.tabCatalog.classList.toggle('is-active', !isList);
    if (isList) {
      dom.tabList.setAttribute('aria-current', 'page');
      dom.tabCatalog.removeAttribute('aria-current');
    } else {
      dom.tabCatalog.setAttribute('aria-current', 'page');
      dom.tabList.removeAttribute('aria-current');
    }

    dom.searchInput.placeholder = isList
      ? 'Artikel suchen oder hinzufügen…'
      : 'Katalog durchsuchen…';

    if (dom.searchInput.value !== viewState.searchQuery) {
      dom.searchInput.value = viewState.searchQuery;
    }
    const hasQuery = viewState.searchQuery.trim().length > 0;
    dom.searchClearBtn.hidden = !hasQuery;
    dom.quickAddBtn.hidden = !(hasQuery && isList);
  }

  // --- Rendering: Suchvorschläge-Popover (Tab Einkaufsliste) ---

  function renderSuggestions(state, viewState) {
    const q = viewState.searchQuery.trim();
    if (viewState.activeTab !== 'list' || !q || !viewState.suggestionsOpen) {
      dom.suggestionsPopover.hidden = true;
      dom.suggestionsPopover.replaceChildren();
      return;
    }

    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const list = state.shoppingLists[state.activeClientId] || [];
    const matches = searchMergedCatalog(
      mergeCatalogForClient(state, state.activeClientId),
      q
    );
    const normQ = normalizeItemName(q);
    const hasExactMatch = matches.some((m) => normalizeItemName(m.name) === normQ);

    const frag = document.createDocumentFragment();

    for (const item of matches.slice(0, 8)) {
      const btn = el('button', 'suggestion-item');
      btn.type = 'button';
      btn.setAttribute('role', 'option');

      const textWrap = el('div', 'suggestion-text');
      const nameEl = el('span', 'suggestion-name', item.name);
      const metaParts = [CATEGORY_MAP[item.category]?.label || 'Sonstiges'];
      if (item.note) metaParts.unshift(item.note);
      if (item.source === 'override') metaParts.push(`Angepasst (${activeClient.name})`);
      if (item.source === 'client') metaParts.push(`Nur ${activeClient.name}`);
      const metaEl = el('span', 'suggestion-meta', metaParts.join(' · '));

      textWrap.append(nameEl, metaEl);
      btn.appendChild(textWrap);

      const onList = findListItemForCatalog(list, item);
      if (onList) {
        if (onList.status === 'open') {
          btn.appendChild(el('span', 'row-meta-tag tag-emerald', `×${onList.qty}`));
        } else if (onList.status === 'out_of_stock') {
          btn.appendChild(el('span', 'row-meta-tag tag-warn', 'Reaktivieren'));
        } else {
          btn.appendChild(el('span', 'row-meta-tag tag-muted', 'Reaktivieren'));
        }
      }

      btn.addEventListener('click', () => {
        actions.onSelectCatalogSuggestion(item);
      });
      frag.appendChild(btn);
    }

    if (!hasExactMatch) {
      const autoCat = categorizeItem(q, state.learnedCategories);
      const catLabel = CATEGORY_MAP[autoCat]?.label || 'Sonstiges';
      const createBtn = el('button', 'suggestion-item is-create');
      createBtn.type = 'button';
      createBtn.setAttribute('role', 'option');

      const textWrap = el('div', 'suggestion-text');
      textWrap.append(
        el('span', 'suggestion-name', `+ „${q}“ hinzufügen`),
        el('span', 'suggestion-meta', `Kategorie: ${catLabel} · wird im Grundkatalog gespeichert`)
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
      if (e.target.closest('.qty-stepper')) return;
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

      if (gestureState === 'pending') {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        if (Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
          gestureState = 'horizontal';
          try {
            rowEl.setPointerCapture(pointerId);
          } catch {
            // Ignorieren, falls Pointer nicht mehr aktiv
          }
        } else {
          gestureState = 'vertical';
          return;
        }
      }

      // Bei bereits ausverkauftem Artikel: Links-Swipe nur leicht gedämpft, keine Aktion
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
      const wasHorizontal = gestureState === 'horizontal';
      const finalDx = currentDx;

      pointerId = null;
      gestureState = 'idle';
      currentDx = 0;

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

    // Hintergrund Rechts-Swipe (Grün: Erledigt / Wieder öffnen)
    const bgRight = el('div', 'swipe-bg swipe-bg-right');
    bgRight.setAttribute('aria-hidden', 'true');
    bgRight.append(
      ICONS.check(),
      el('span', '', item.status === 'open' ? 'Erledigt' : 'Wieder öffnen')
    );

    // Hintergrund Links-Swipe (Amber: Ausverkauft)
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
      if (item.qty > 1) {
        rowEl.appendChild(el('span', 'done-qty-pill', `×${item.qty}`));
      }
    } else {
      const stepper = el('div', 'qty-stepper');
      const decBtn = el('button', 'qty-btn', '–');
      decBtn.type = 'button';
      decBtn.disabled = item.qty <= 1;
      decBtn.setAttribute('aria-label', `Menge für ${item.name} verringern`);
      decBtn.addEventListener('click', () => actions.onChangeQty(item.id, item.qty - 1));

      const qtyVal = el('span', 'qty-value', String(item.qty));

      const incBtn = el('button', 'qty-btn', '+');
      incBtn.type = 'button';
      incBtn.setAttribute('aria-label', `Menge für ${item.name} erhöhen`);
      incBtn.addEventListener('click', () => actions.onChangeQty(item.id, item.qty + 1));

      stepper.append(decBtn, qtyVal, incBtn);
      rowEl.appendChild(stepper);
    }

    li.append(bgRight, bgLeft, rowEl);
    attachSwipeGesture(li, rowEl, item);

    return li;
  }

  function renderShoppingList(state) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const list = state.shoppingLists[state.activeClientId] || [];

    const frag = document.createDocumentFragment();

    if (list.length === 0) {
      const empty = el('section', 'empty-state');
      const iconWrap = el('div', 'empty-state-icon');
      iconWrap.appendChild(ICONS.bag());
      empty.append(
        iconWrap,
        el('h2', 'empty-state-title', `Einkaufsliste für „${activeClient.name}“ ist leer`),
        el(
          'p',
          'empty-state-desc',
          'Tippe unten einen Artikel ein oder wähle Einträge aus der Auswahlliste.'
        )
      );
      const actWrap = el('div', 'empty-state-actions');
      const toCatalogBtn = el('button', 'btn btn-secondary', 'Zur Auswahlliste');
      toCatalogBtn.type = 'button';
      toCatalogBtn.addEventListener('click', () => actions.onSwitchTab('catalog'));
      actWrap.appendChild(toCatalogBtn);
      empty.appendChild(actWrap);
      frag.appendChild(empty);
      dom.mainContent.replaceChildren(frag);
      return;
    }

    const openItems = list.filter((i) => i.status === 'open');
    const outOfStockItems = list
      .filter((i) => i.status === 'out_of_stock')
      .sort((a, b) => compareDeAT(a.name, b.name));
    const doneItems = list
      .filter((i) => i.status === 'done')
      .sort((a, b) => compareDeAT(a.name, b.name));

    for (const cat of CATEGORIES) {
      const catItems = openItems
        .filter((i) => i.category === cat.id)
        .sort((a, b) => compareDeAT(a.name, b.name));
      if (catItems.length === 0) continue;

      const section = el('section', 'category-section');
      const header = el('div', 'section-header');
      header.append(
        el('h2', 'section-title', cat.label),
        el('span', 'section-count', String(catItems.length))
      );

      const ul = el('ul', 'item-list');
      for (const item of catItems) {
        ul.appendChild(buildListRow(item));
      }
      section.append(header, ul);
      frag.appendChild(section);
    }

    if (outOfStockItems.length > 0) {
      const oosSection = el('section', 'section-out-of-stock');
      const header = el('div', 'section-header');
      header.append(
        el('h2', 'section-title', 'Ausverkauft'),
        el('span', 'section-count', String(outOfStockItems.length))
      );
      const ul = el('ul', 'item-list');
      for (const item of outOfStockItems) {
        ul.appendChild(buildListRow(item));
      }
      oosSection.append(header, ul);
      frag.appendChild(oosSection);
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

      frag.appendChild(doneSection);
    }

    dom.mainContent.replaceChildren(frag);
  }

  // --- Rendering: Tab 2 Auswahlliste (Katalog) ---

  function renderCatalogView(state, viewState) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const list = state.shoppingLists[state.activeClientId] || [];
    const mergedAll = mergeCatalogForClient(state, state.activeClientId);
    const searched = searchMergedCatalog(mergedAll, viewState.searchQuery);
    const filtered =
      viewState.catalogCategory === 'all'
        ? searched
        : searched.filter((item) => item.category === viewState.catalogCategory);

    const frag = document.createDocumentFragment();

    // Toolbar: Kategorie-Chips + "+ Neu"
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

    for (const cat of CATEGORIES) {
      const chip = el('button', 'filter-chip', cat.shortLabel);
      chip.type = 'button';
      if (viewState.catalogCategory === cat.id) chip.classList.add('is-active');
      chip.addEventListener('click', () => actions.onSelectCatalogCategory(cat.id));
      strip.appendChild(chip);
    }

    const addNewBtn = el('button', 'catalog-add-btn');
    addNewBtn.type = 'button';
    addNewBtn.append(ICONS.plus(), el('span', '', 'Neu'));
    addNewBtn.addEventListener('click', () =>
      actions.onOpenNewCatalogItem(viewState.searchQuery.trim())
    );

    toolbar.append(strip, addNewBtn);
    frag.appendChild(toolbar);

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
          'Lege Grundkatalog-Artikel für alle Klienten an oder erstelle klientenspezifische Einträge & Overrides.'
        )
      );
      const actWrap = el('div', 'empty-state-actions');
      const createFirstBtn = el('button', 'btn btn-primary', '+ Ersten Artikel anlegen');
      createFirstBtn.type = 'button';
      createFirstBtn.addEventListener('click', () => actions.onOpenNewCatalogItem(''));
      actWrap.appendChild(createFirstBtn);
      empty.appendChild(actWrap);
      frag.appendChild(empty);
      dom.mainContent.replaceChildren(frag);
      strip.scrollLeft = chipStripScrollLeft;
      return;
    }

    if (filtered.length > 0) {
      const ul = el('ul', 'item-list');
      for (const item of filtered) {
        const li = el('li', 'catalog-row');

        const mainBtn = el('button', 'catalog-row-main');
        mainBtn.type = 'button';
        mainBtn.setAttribute('aria-label', `${item.name} zur Einkaufsliste hinzufügen`);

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

        const subline = el('div', 'catalog-subline');
        if (item.source === 'override' || item.source === 'client') {
          const pill = el('span', 'client-override-pill');
          const dot = el('span', 'client-dot client-dot-sm');
          dot.style.backgroundColor = activeClient.color;
          pill.append(
            dot,
            el('span', '', item.source === 'override' ? 'Angepasst' : 'Klient')
          );
          subline.appendChild(pill);
        }

        const catName = CATEGORY_MAP[item.category]?.shortLabel || 'Sonstiges';
        const noteText = item.note ? `${item.note} · ${catName}` : catName;
        subline.appendChild(el('span', 'catalog-subline-note', noteText));
        mainBtn.appendChild(subline);

        mainBtn.addEventListener('click', () => actions.onAddFromCatalog(item));

        const statusWrap = el('div', 'catalog-row-status');
        const onList = findListItemForCatalog(list, item);
        if (onList) {
          if (onList.status === 'open') {
            statusWrap.appendChild(el('span', 'row-meta-tag tag-emerald', `×${onList.qty}`));
          } else if (onList.status === 'out_of_stock') {
            statusWrap.appendChild(el('span', 'row-meta-tag tag-warn', 'Ausverkauft'));
          } else {
            statusWrap.appendChild(el('span', 'row-meta-tag tag-muted', 'Erledigt'));
          }
        }

        const editBtn = el('button', 'icon-btn');
        editBtn.type = 'button';
        editBtn.setAttribute('aria-label', `${item.name} bearbeiten`);
        editBtn.appendChild(ICONS.edit());
        editBtn.addEventListener('click', () => actions.onOpenCatalogItemEditor(item));

        if (statusWrap.childNodes.length > 0) {
          li.append(mainBtn, statusWrap, editBtn);
        } else {
          li.append(mainBtn, editBtn);
        }
        ul.appendChild(li);
      }
      frag.appendChild(ul);
    } else if (!q) {
      const emptyCat = el('section', 'empty-state');
      emptyCat.append(
        el('h2', 'empty-state-title', 'Keine Artikel in dieser Kategorie'),
        el('p', 'empty-state-desc', 'Wähle eine andere Kategorie oder lege einen neuen Artikel an.')
      );
      frag.appendChild(emptyCat);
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

    dom.mainContent.replaceChildren(frag);
    strip.scrollLeft = chipStripScrollLeft;
  }

  // --- Bottom-Sheet 1: Klienten-Umschalter & Verwaltung ---

  function openClientsSheet(state) {
    openSheet('Klienten', (body, close) => {
      const listWrap = el('div', 'client-list');

      for (const client of state.clients) {
        const isActive = client.id === state.activeClientId;
        const openCount = (state.shoppingLists[client.id] || []).filter(
          (i) => i.status === 'open'
        ).length;

        const row = el('div', 'client-row');
        if (isActive) row.classList.add('is-active');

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
          activeCheck.setAttribute('aria-label', 'Aktiver Klient');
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
          openEditClientSheet(client, state.clients.length > 1);
        });

        row.append(selectBtn, editBtn);
        listWrap.appendChild(row);
      }

      body.appendChild(listWrap);
      body.appendChild(el('div', 'divider'));

      // Formular: Neuer Klient
      const form = el('form', 'form-field');
      form.appendChild(el('span', 'form-label', 'Neuen Klienten anlegen'));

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

      const submitBtn = el('button', 'btn btn-primary btn-block', '+ Klient anlegen & wechseln');
      submitBtn.type = 'submit';
      form.appendChild(submitBtn);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;
        actions.onAddClient({ name, color: selectedColor });
        close();
      });

      body.appendChild(form);
    });
  }

  function openEditClientSheet(client, canDelete) {
    openSheet(`Klient bearbeiten`, (body, close) => {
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
        const delBtn = el('button', 'btn btn-danger btn-block', 'Klient löschen');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          if (!confirmArmed) {
            confirmArmed = true;
            delBtn.textContent = `Wirklich „${client.name}“ & alle Daten löschen?`;
            return;
          }
          actions.onDeleteClient(client.id);
          close();
        });
        actionsWrap.appendChild(delBtn);
      } else {
        actionsWrap.appendChild(
          el('span', 'form-hint', 'Der letzte verbleibende Klient kann nicht gelöscht werden.')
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

  // --- Bottom-Sheet 2: Artikel-Detail-Sheet (Einkaufsliste) ---

  function openItemDetailSheet(item, activeClient) {
    openSheet('Artikel bearbeiten', (body, close) => {
      let currentQty = item.qty;
      let currentStatus = item.status;

      const form = el('form', 'sheet-body');
      form.style.padding = '0';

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
      noteInput.placeholder = 'z. B. laktosefrei, 500 g, Bio…';
      noteInput.value = item.note || '';
      noteField.appendChild(noteInput);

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

      // Menge
      const qtyField = el('div', 'form-row-inline');
      qtyField.appendChild(el('span', 'form-label', 'Menge'));
      const stepper = el('div', 'qty-stepper');
      const decBtn = el('button', 'qty-btn', '–');
      decBtn.type = 'button';
      const qtyVal = el('span', 'qty-value', String(currentQty));
      const incBtn = el('button', 'qty-btn', '+');
      incBtn.type = 'button';
      const syncQty = () => {
        qtyVal.textContent = String(currentQty);
        decBtn.disabled = currentQty <= 1;
      };
      syncQty();
      decBtn.addEventListener('click', () => {
        if (currentQty > 1) {
          currentQty -= 1;
          syncQty();
        }
      });
      incBtn.addEventListener('click', () => {
        currentQty += 1;
        syncQty();
      });
      stepper.append(decBtn, qtyVal, incBtn);
      qtyField.appendChild(stepper);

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

      // Optional: Als Klienten-Override speichern (wenn Basis-Referenz vorhanden)
      let overrideCheck = null;
      if (item.catalogRef?.baseId) {
        const label = el('label', 'checkbox-row');
        overrideCheck = document.createElement('input');
        overrideCheck.type = 'checkbox';
        label.append(
          overrideCheck,
          el('span', '', `Notiz & Kategorie als Klienten-Override für „${activeClient.name}“ speichern`)
        );
        form.append(nameField, noteField, catField, qtyField, statusField, label);
      } else {
        form.append(nameField, noteField, catField, qtyField, statusField);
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
          qty: currentQty,
          note: noteInput.value.trim(),
          category: catSelect.value,
          status: currentStatus,
          saveAsClientOverride: Boolean(overrideCheck?.checked),
        });
        close();
      });

      body.appendChild(form);
    });
  }

  // --- Bottom-Sheet 3: Katalog-Artikel / Klienten-Override Editor ---

  function openCatalogItemSheet({ mode, item, initialName = '', activeClient, learnedCategories }) {
    const isNew = mode === 'new';
    const isBaseOrOverride = !isNew && Boolean(item?.baseId);
    const title = isNew
      ? 'Neuer Katalog-Artikel'
      : isBaseOrOverride
        ? 'Katalog-Artikel bearbeiten'
        : `Artikel von „${activeClient.name}“`;

    openSheet(title, (body, close) => {
      const form = el('form', 'sheet-body');
      form.style.padding = '0';

      // Scope-Auswahl: bei Neu (base vs client), bei bestehendem Basisartikel (override vs base)
      let scope = isNew ? 'base' : isBaseOrOverride ? 'override' : 'client';
      let categoryTouched = !isNew;

      if (isNew || isBaseOrOverride) {
        const scopeField = el('div', 'form-field');
        scopeField.appendChild(
          el('span', 'form-label', isNew ? 'Speicherort' : 'Geltungsbereich')
        );
        const seg = el('div', 'segmented');
        const opts = isNew
          ? [
              { id: 'base', label: 'Grundkatalog (alle)' },
              { id: 'client', label: `Nur ${activeClient.name}` },
            ]
          : [
              { id: 'override', label: `Nur ${activeClient.name} (Override)` },
              { id: 'base', label: 'Grundkatalog (alle)' },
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
              currentQty = item.baseItem.defaultQty || 1;
              syncQty();
              baseHint.textContent = 'Änderungen gelten für alle Klienten ohne eigenen Override.';
              deleteBaseBtn.hidden = false;
            } else {
              nameInput.value = item.name;
              noteInput.value = item.note || '';
              catSelect.value = item.category;
              currentQty = item.defaultQty || 1;
              syncQty();
              baseHint.textContent = item.baseItem.note
                ? `Basis-Notiz: „${item.baseItem.note}“ — Änderungen hier überschreiben sie nur für ${activeClient.name}.`
                : `Überschreibt den Basisartikel nur für ${activeClient.name}.`;
              deleteBaseBtn.hidden = true;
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
        form.appendChild(scopeField);

        var baseHint = el('span', 'form-hint', '');
        if (isBaseOrOverride) scopeField.appendChild(baseHint);
        var triggerSyncScope = syncScope;
      }

      const nameField = el('div', 'form-field');
      nameField.appendChild(el('label', 'form-label', 'Artikelname'));
      const nameInput = el('input', 'form-input');
      nameInput.type = 'text';
      nameInput.required = true;
      nameInput.placeholder = 'z. B. Vollmilch, Paradeiser…';
      nameInput.value = isNew ? initialName : item.name;
      nameField.appendChild(nameInput);

      const noteField = el('div', 'form-field');
      noteField.appendChild(el('label', 'form-label', 'Notiz'));
      const noteInput = el('input', 'form-input');
      noteInput.type = 'text';
      noteInput.placeholder = 'z. B. laktosefrei, Bio, 1 l…';
      noteInput.value = isNew ? '' : item.note || '';
      noteField.appendChild(noteInput);

      const catField = el('div', 'form-field');
      catField.appendChild(el('label', 'form-label', 'Kategorie'));
      const catSelect = el('select', 'form-select');
      const initialCat = isNew
        ? categorizeItem(initialName, learnedCategories)
        : item.category;
      for (const cat of CATEGORIES) {
        const opt = el('option', '', cat.label);
        opt.value = cat.id;
        if (cat.id === initialCat) opt.selected = true;
        catSelect.appendChild(opt);
      }
      catSelect.addEventListener('change', () => {
        categoryTouched = true;
      });
      nameInput.addEventListener('input', () => {
        if (!categoryTouched) {
          catSelect.value = categorizeItem(nameInput.value, learnedCategories);
        }
      });
      catField.appendChild(catSelect);

      let currentQty = isNew ? 1 : item.defaultQty || 1;
      const qtyField = el('div', 'form-row-inline');
      qtyField.appendChild(el('span', 'form-label', 'Standardmenge'));
      const stepper = el('div', 'qty-stepper');
      const decBtn = el('button', 'qty-btn', '–');
      decBtn.type = 'button';
      const qtyVal = el('span', 'qty-value', String(currentQty));
      const incBtn = el('button', 'qty-btn', '+');
      incBtn.type = 'button';
      const syncQty = () => {
        qtyVal.textContent = String(currentQty);
        decBtn.disabled = currentQty <= 1;
      };
      syncQty();
      decBtn.addEventListener('click', () => {
        if (currentQty > 1) {
          currentQty -= 1;
          syncQty();
        }
      });
      incBtn.addEventListener('click', () => {
        currentQty += 1;
        syncQty();
      });
      stepper.append(decBtn, qtyVal, incBtn);
      qtyField.appendChild(stepper);

      form.append(nameField, noteField, catField, qtyField);

      let alsoAddToListCheck = null;
      if (isNew) {
        const addLabel = el('label', 'checkbox-row');
        alsoAddToListCheck = document.createElement('input');
        alsoAddToListCheck.type = 'checkbox';
        alsoAddToListCheck.checked = true;
        addLabel.append(
          alsoAddToListCheck,
          el('span', '', `Direkt auf Einkaufsliste von „${activeClient.name}“ legen`)
        );
        form.appendChild(addLabel);
      }

      const actionsWrap = el('div', 'sheet-actions');
      const saveBtn = el('button', 'btn btn-primary btn-block', 'Speichern');
      saveBtn.type = 'submit';
      actionsWrap.appendChild(saveBtn);

      if (isBaseOrOverride && item.source === 'override') {
        const resetBtn = el(
          'button',
          'btn btn-secondary btn-block',
          `Klienten-Override für „${activeClient.name}“ zurücksetzen`
        );
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', () => {
          actions.onResetClientOverride(item.baseId);
          close();
        });
        actionsWrap.appendChild(resetBtn);
      }

      const deleteBaseBtn = el(
        'button',
        'btn btn-danger btn-block',
        'Aus Grundkatalog löschen'
      );
      deleteBaseBtn.type = 'button';
      deleteBaseBtn.hidden = true;
      if (isBaseOrOverride) {
        let armed = false;
        deleteBaseBtn.addEventListener('click', () => {
          if (!armed) {
            armed = true;
            deleteBaseBtn.textContent = 'Wirklich für alle Klienten löschen?';
            return;
          }
          actions.onDeleteBaseItem(item.baseId);
          close();
        });
        actionsWrap.appendChild(deleteBaseBtn);
      }

      if (!isNew && item.source === 'client') {
        let armed = false;
        const delClientBtn = el('button', 'btn btn-danger btn-block', 'Artikel löschen');
        delClientBtn.type = 'button';
        delClientBtn.addEventListener('click', () => {
          if (!armed) {
            armed = true;
            delClientBtn.textContent = 'Wirklich löschen?';
            return;
          }
          actions.onDeleteClientItem(item.clientItemId);
          close();
        });
        actionsWrap.appendChild(delClientBtn);
      }

      form.appendChild(actionsWrap);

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
          defaultQty: currentQty,
          learn: categoryTouched,
          alsoAddToList: Boolean(alsoAddToListCheck?.checked),
        });
        close();
      });

      body.appendChild(form);
    });
  }

  // --- Bottom-Sheet 4: Menü-Sheet (M1) ---

  function openMenuSheet(state, storageInfo) {
    const activeClient =
      state.clients.find((c) => c.id === state.activeClientId) || state.clients[0];
    const list = state.shoppingLists[state.activeClientId] || [];
    const doneCount = list.filter((i) => i.status === 'done').length;

    openSheet('Menü', (body, close) => {
      const listActions = el('div', 'sheet-actions');

      const manageClientsBtn = el(
        'button',
        'btn btn-secondary btn-block',
        'Klienten verwalten'
      );
      manageClientsBtn.type = 'button';
      manageClientsBtn.addEventListener('click', () => {
        openClientsSheet(state);
      });
      listActions.appendChild(manageClientsBtn);

      if (doneCount > 0) {
        const clearDoneBtn = el(
          'button',
          'btn btn-secondary btn-block',
          `Erledigte entfernen (${doneCount})`
        );
        clearDoneBtn.type = 'button';
        clearDoneBtn.addEventListener('click', () => {
          actions.onClearDoneItems();
          close();
        });
        listActions.appendChild(clearDoneBtn);
      }

      if (list.length > 0) {
        let armed = false;
        const clearAllBtn = el(
          'button',
          'btn btn-danger btn-block',
          `Einkaufsliste von „${activeClient.name}“ leeren`
        );
        clearAllBtn.type = 'button';
        clearAllBtn.addEventListener('click', () => {
          if (!armed) {
            armed = true;
            clearAllBtn.textContent = `Wirklich alle ${list.length} Einträge leeren?`;
            return;
          }
          actions.onClearShoppingList();
          close();
        });
        listActions.appendChild(clearAllBtn);
      }

      body.appendChild(listActions);

      const storageCard = el('div', 'info-card');
      storageCard.appendChild(el('span', 'info-card-title', 'Lokaler Speicher (IndexedDB)'));
      const persistText = !storageInfo.supported
        ? 'Persistenz-API nicht verfügbar'
        : storageInfo.persisted
          ? 'Dauerhafter Speicher aktiv (persistiert)'
          : 'Standard-Speicher (Browser entscheidet über Bereinigung)';
      storageCard.appendChild(el('span', '', persistText));
      if (typeof storageInfo.usage === 'number') {
        storageCard.appendChild(
          el('span', '', `Belegt: ${formatBytes(storageInfo.usage)}`)
        );
      }
      body.appendChild(storageCard);

      const m2Hint = el('div', 'info-card');
      m2Hint.append(
        el('span', 'info-card-title', 'Meilenstein 2 aktiv'),
        el(
          'span',
          '',
          'Offline Service Worker, Manifest/Icons, JSON-Backup, Bulk-Text-Import, Wake Lock und Zettel-Scan folgen in M3/M4.'
        )
      );
      body.appendChild(m2Hint);
    });
  }

  // --- Haupt-Render ---

  function render(state, viewState) {
    renderChrome(state, viewState);
    renderSuggestions(state, viewState);
    if (viewState.activeTab === 'list') {
      renderShoppingList(state);
    } else {
      renderCatalogView(state, viewState);
    }
  }

  return {
    render,
    showSnackbar,
    hideSnackbar,
    closeSheet,
    openClientsSheet,
    openItemDetailSheet,
    openCatalogItemSheet,
    openMenuSheet,
    focusSearchInput: () => dom.searchInput.focus(),
  };
}
