/**
 * Offline-Foto-Zettel-Viewer (100 % lokal):
 * - Clientseitige Canvas-Skalierung (max. 1600 px JPEG, Qualität 0.82)
 * - Vollbild-Viewer mit Pinch-to-Zoom (1x–4x), Doppeltipp (1x <-> 2.5x), Panning
 * - Setzbare & verschiebbare Häkchen-Pins (#34d399, weißes ✓, normalisierte 0.0–1.0 Koordinaten)
 * - Snapshot-Undo für Setzen, Verschieben, Entfernen & Leeren
 * - Sauberes URL.revokeObjectURL(...) beim Seitenwechsel & Schließen
 */

export const MAX_PHOTO_DIM = 1600;
export const JPEG_QUALITY = 0.82;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const DOUBLE_TAP_ZOOM = 2.5;

export const PIN_WIDTH_RATIO = 0.045;
export const PIN_MIN_PX = 14;
export const PIN_MAX_PX = 34;
export const PIN_HIT_RADIUS_PX = 22;
export const PIN_DRAG_THRESHOLD_PX = 6;
export const MAX_UNDO_DEPTH = 50;

// --- Pure, in Node testbare Geometrie-, Hit-Testing-, Marker- & Undo-Funktionen ---

function clamp01(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function createMarkerId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mk_${crypto.randomUUID()}`;
  }
  return `mk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function computeScaledDimensions(srcWidth, srcHeight, maxDim = MAX_PHOTO_DIM) {
  const w = Math.max(1, Math.round(Number(srcWidth) || 1));
  const h = Math.max(1, Math.round(Number(srcHeight) || 1));
  const longest = Math.max(w, h);
  if (longest <= maxDim) {
    return { width: w, height: h };
  }
  const ratio = maxDim / longest;
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
  };
}

export function computePinDiameterPx(baseImageWidth) {
  const w = Math.max(1, Number(baseImageWidth) || 1);
  return Math.min(PIN_MAX_PX, Math.max(PIN_MIN_PX, w * PIN_WIDTH_RATIO));
}

export function isClientPointInsideLayer(clientX, clientY, layerRect, tolerance = 0.015) {
  if (!layerRect || layerRect.width <= 0 || layerRect.height <= 0) return false;
  const rawX = (clientX - layerRect.left) / layerRect.width;
  const rawY = (clientY - layerRect.top) / layerRect.height;
  return (
    rawX >= -tolerance &&
    rawX <= 1 + tolerance &&
    rawY >= -tolerance &&
    rawY <= 1 + tolerance
  );
}

export function clientToNormalized(clientX, clientY, layerRect) {
  if (!layerRect || layerRect.width <= 0 || layerRect.height <= 0) return null;
  const rawX = (clientX - layerRect.left) / layerRect.width;
  const rawY = (clientY - layerRect.top) / layerRect.height;
  return {
    x: clamp01(rawX),
    y: clamp01(rawY),
  };
}

export function clampPan(tx, ty, scale, baseW, baseH, stageW, stageH) {
  const scaledW = baseW * scale;
  const scaledH = baseH * scale;

  let clampedX;
  if (scaledW <= stageW) {
    clampedX = (stageW - scaledW) / 2;
  } else {
    clampedX = Math.min(0, Math.max(stageW - scaledW, tx));
  }

  let clampedY;
  if (scaledH <= stageH) {
    clampedY = (stageH - scaledH) / 2;
  } else {
    clampedY = Math.min(0, Math.max(stageH - scaledH, ty));
  }

  return { tx: clampedX, ty: clampedY };
}

export function zoomAroundPoint(view, targetScale, focalX, focalY, baseW, baseH, stageW, stageH) {
  const prevScale = Math.max(MIN_ZOOM, Number(view.scale) || MIN_ZOOM);
  const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetScale));

  const lx = (focalX - view.tx) / prevScale;
  const ly = (focalY - view.ty) / prevScale;

  const rawTx = focalX - lx * nextScale;
  const rawTy = focalY - ly * nextScale;

  const clamped = clampPan(rawTx, rawTy, nextScale, baseW, baseH, stageW, stageH);
  return {
    scale: nextScale,
    tx: clamped.tx,
    ty: clamped.ty,
  };
}

/**
 * Hit-Testing in Bildschirmkoordinaten: findet den nächstgelegenen Pin innerhalb hitRadiusPx.
 */
export function findMarkerAtClientPoint(
  markers,
  clientX,
  clientY,
  layerRect,
  hitRadiusPx = PIN_HIT_RADIUS_PX
) {
  if (!Array.isArray(markers) || !layerRect || layerRect.width <= 0 || layerRect.height <= 0) {
    return null;
  }
  let best = null;
  let bestDist = Infinity;

  for (const m of markers) {
    if (!m) continue;
    const px = layerRect.left + m.x * layerRect.width;
    const py = layerRect.top + m.y * layerRect.height;
    const dist = Math.hypot(clientX - px, clientY - py);
    if (dist <= hitRadiusPx && dist < bestDist) {
      bestDist = dist;
      best = m;
    }
  }
  return best;
}

export function addMarker(markers, point, id = createMarkerId()) {
  const list = Array.isArray(markers) ? markers : [];
  if (!point) return [...list];
  return [
    ...list,
    {
      id,
      x: clamp01(point.x),
      y: clamp01(point.y),
    },
  ];
}

export function moveMarker(markers, markerId, point) {
  if (!Array.isArray(markers) || !markerId || !point) return Array.isArray(markers) ? [...markers] : [];
  const nx = clamp01(point.x);
  const ny = clamp01(point.y);
  return markers.map((m) => (m.id === markerId ? { ...m, x: nx, y: ny } : m));
}

export function removeMarker(markers, markerId) {
  if (!Array.isArray(markers)) return [];
  return markers.filter((m) => m.id !== markerId);
}

export function clearAllMarkers() {
  return [];
}

function cloneMarkers(markers) {
  if (!Array.isArray(markers)) return [];
  return markers.map((m) => ({ id: m.id, x: m.x, y: m.y }));
}

export function pushMarkerHistory(historyStack, previousMarkers, maxDepth = MAX_UNDO_DEPTH) {
  const next = Array.isArray(historyStack) ? [...historyStack, cloneMarkers(previousMarkers)] : [cloneMarkers(previousMarkers)];
  if (next.length > maxDepth) {
    return next.slice(next.length - maxDepth);
  }
  return next;
}

export function popMarkerHistory(historyStack) {
  if (!Array.isArray(historyStack) || historyStack.length === 0) {
    return { snapshot: null, nextHistory: [] };
  }
  const snapshot = cloneMarkers(historyStack[historyStack.length - 1]);
  return {
    snapshot,
    nextHistory: historyStack.slice(0, -1),
  };
}

// --- Clientseitige Canvas-Skalierung (EXIF-korrekt via createImageBitmap) ---

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Bild konnte nicht geladen werden.'));
    };
    img.src = url;
  });
}

export async function preparePhotoBlob(
  file,
  maxDim = MAX_PHOTO_DIM,
  quality = JPEG_QUALITY
) {
  if (!file) throw new Error('Keine Bilddatei ausgewählt.');

  let source = null;
  let bitmap = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      source = bitmap;
    } else {
      source = await loadImageElement(file);
    }

    const srcW = source.width || source.naturalWidth;
    const srcH = source.height || source.naturalHeight;
    if (!srcW || !srcH) {
      throw new Error('Ungültige Bildabmessungen.');
    }

    const { width, height } = computeScaledDimensions(srcW, srcH, maxDim);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('JPEG-Export fehlgeschlagen.'));
        },
        'image/jpeg',
        quality
      );
    });

    canvas.width = 0;
    canvas.height = 0;

    return { blob, width, height };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

// --- Vollbild-Viewer ---

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(paths, className = 'icon icon-sm') {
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

const PV_ICONS = {
  close: () =>
    svgIcon([
      { d: 'M18 6L6 18M6 6l12 12', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round' },
    ]),
  prev: () =>
    svgIcon([
      { d: 'M15 6l-6 6 6 6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
  next: () =>
    svgIcon([
      { d: 'M9 6l6 6-6 6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
  zoom: () =>
    svgIcon([
      { tag: 'circle', cx: '11', cy: '11', r: '6.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { d: 'M20 20l-4-4M11 8v6M8 11h6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' },
    ]),
  checkCircle: () =>
    svgIcon([
      { tag: 'circle', cx: '12', cy: '12', r: '8.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { d: 'M8.5 12.5l2.5 2.5 4.8-5.2', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
  pinCheck: () =>
    svgIcon(
      [
        { d: 'M5.5 12.5l4.2 4.2L18.8 7.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '3.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      ],
      'pv-pin-check-svg'
    ),
  undo: () =>
    svgIcon([
      { d: 'M9 7H4v5M4 12a8 8 0 1 1 2.3 5.6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
  clear: () =>
    svgIcon([
      { d: 'M4 20h16M7 16l9-9 3 3-9 9H7v-3z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
  plus: () =>
    svgIcon([
      { d: 'M12 5v14M5 12h14', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.3', 'stroke-linecap': 'round' },
    ]),
  trash: () =>
    svgIcon([
      { d: 'M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    ]),
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createPhotoViewer({
  rootEl,
  onUpdateMarkers,
  onRequestAddPhoto,
  onDeletePhoto,
  onClose,
}) {
  let openFlag = false;
  let photos = [];
  let currentIndex = 0;
  let headerTitle = 'Foto-Zettel';
  let mode = 'read'; // 'read' | 'mark'
  let activeObjectUrl = null;

  // Per-photo Undo-Stack (Snapshots von markers[])
  const undoMap = new Map();

  // Layout & Transform State
  let stageW = 0;
  let stageH = 0;
  let baseW = 0;
  let baseH = 0;
  let pinDiameter = 18;
  let view = { scale: 1, tx: 0, ty: 0 };

  // Confirmation states
  let armedClear = false;
  let armedDelete = false;
  let armTimer = null;

  // Gesture State
  const activePointers = new Map();
  let wasPinching = false;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = false;
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let pinchLastMidX = 0;
  let pinchLastMidY = 0;
  let markSession = null;

  let dom = null;

  function clearArmed() {
    armedClear = false;
    armedDelete = false;
    if (armTimer) {
      clearTimeout(armTimer);
      armTimer = null;
    }
    updateToolbarState();
  }

  function armWithTimeout(type) {
    clearArmed();
    if (type === 'clear') armedClear = true;
    if (type === 'delete') armedDelete = true;
    updateToolbarState();
    armTimer = setTimeout(() => {
      clearArmed();
    }, 3500);
  }

  function revokeCurrentUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
    if (dom?.img) {
      dom.img.removeAttribute('src');
    }
  }

  function getCurrentPhoto() {
    if (!photos.length) return null;
    const idx = Math.min(Math.max(0, currentIndex), photos.length - 1);
    return photos[idx] || null;
  }

  function getUndoStack(photoId) {
    return undoMap.get(photoId) || [];
  }

  function pushUndoForCurrent(previousMarkers) {
    const photo = getCurrentPhoto();
    if (!photo) return;
    undoMap.set(photo.id, pushMarkerHistory(getUndoStack(photo.id), previousMarkers));
  }

  function applyTransform(animate = false) {
    if (!dom?.layer) return;
    dom.layer.classList.toggle('is-animating', animate);
    dom.layer.style.transform = `translate3d(${view.tx}px, ${view.ty}px, 0) scale(${view.scale})`;
    if (dom.zoomPill) {
      const zoomed = view.scale > 1.05;
      dom.zoomPill.hidden = !zoomed;
      if (zoomed) {
        dom.zoomPill.textContent = `${view.scale.toFixed(1).replace('.', ',')}×`;
      }
    }
  }

  function renderMarkers() {
    const photo = getCurrentPhoto();
    if (!photo || !dom?.markerLayer) return;

    const frag = document.createDocumentFragment();
    const sizeStr = `${pinDiameter.toFixed(1)}px`;

    for (const marker of photo.markers || []) {
      const pin = el('div', 'pv-pin');
      pin.dataset.markerId = marker.id;
      pin.style.left = `${marker.x * 100}%`;
      pin.style.top = `${marker.y * 100}%`;
      pin.style.width = sizeStr;
      pin.style.height = sizeStr;
      pin.appendChild(PV_ICONS.pinCheck());
      frag.appendChild(pin);
    }

    dom.markerLayer.replaceChildren(frag);
  }

  function fitStageAndReset(animate = false) {
    const photo = getCurrentPhoto();
    if (!photo || !dom?.stage || !dom?.layer) return;
    const rect = dom.stage.getBoundingClientRect();
    stageW = rect.width;
    stageH = rect.height;
    if (stageW <= 0 || stageH <= 0) return;

    const fitScale = Math.min(stageW / photo.width, stageH / photo.height);
    baseW = photo.width * fitScale;
    baseH = photo.height * fitScale;
    pinDiameter = computePinDiameterPx(baseW);

    dom.layer.style.width = `${baseW}px`;
    dom.layer.style.height = `${baseH}px`;

    const centered = clampPan(0, 0, 1, baseW, baseH, stageW, stageH);
    view = { scale: 1, tx: centered.tx, ty: centered.ty };
    applyTransform(animate);
    renderMarkers();
  }

  function updateToolbarState() {
    if (!dom) return;
    const photo = getCurrentPhoto();
    const hasMarkers = Boolean(photo && Array.isArray(photo.markers) && photo.markers.length > 0);
    const hasUndo = Boolean(photo && getUndoStack(photo.id).length > 0);

    dom.readBtn.classList.toggle('is-active', mode === 'read');
    dom.markBtn.classList.toggle('is-active', mode === 'mark');
    dom.readBtn.setAttribute('aria-pressed', String(mode === 'read'));
    dom.markBtn.setAttribute('aria-pressed', String(mode === 'mark'));
    dom.stage.classList.toggle('is-mark-mode', mode === 'mark');

    dom.undoBtn.disabled = !hasUndo;
    dom.clearBtn.disabled = !hasMarkers;
    dom.clearBtn.classList.toggle('is-armed', armedClear);
    dom.clearLabel.textContent = armedClear ? 'Sicher?' : 'Alle entf.';

    dom.deleteBtn.disabled = !photo;
    dom.deleteBtn.classList.toggle('is-armed', armedDelete);
    dom.deleteLabel.textContent = armedDelete ? 'Sicher?' : 'Löschen';

    const multi = photos.length > 1;
    dom.pageNav.hidden = !multi;
    if (multi) {
      dom.pageLabel.textContent = `${currentIndex + 1} / ${photos.length}`;
      dom.prevBtn.disabled = currentIndex <= 0;
      dom.nextBtn.disabled = currentIndex >= photos.length - 1;
    }
  }

  function cancelMarkSession() {
    if (!markSession) return;
    if (markSession.isDragging && markSession.hitMarker && markSession.originalPos && dom?.markerLayer) {
      const pinEl = dom.markerLayer.querySelector(
        `[data-marker-id="${CSS.escape(markSession.hitMarker.id)}"]`
      );
      if (pinEl) {
        pinEl.classList.remove('is-dragging');
        pinEl.style.left = `${markSession.originalPos.x * 100}%`;
        pinEl.style.top = `${markSession.originalPos.y * 100}%`;
      }
    }
    markSession = null;
  }

  function loadCurrentPhoto() {
    clearArmed();
    cancelMarkSession();
    activePointers.clear();
    wasPinching = false;
    revokeCurrentUrl();

    const photo = getCurrentPhoto();
    if (!photo) {
      close();
      return;
    }

    dom.titleEl.textContent = headerTitle;
    activeObjectUrl = URL.createObjectURL(photo.blob);
    dom.img.src = activeObjectUrl;

    fitStageAndReset(false);
    updateToolbarState();
  }

  function handleResize() {
    if (!openFlag) return;
    const prevScale = view.scale;
    const photo = getCurrentPhoto();
    if (!photo || !dom?.stage) return;
    const rect = dom.stage.getBoundingClientRect();
    stageW = rect.width;
    stageH = rect.height;
    if (stageW <= 0 || stageH <= 0) return;

    const fitScale = Math.min(stageW / photo.width, stageH / photo.height);
    baseW = photo.width * fitScale;
    baseH = photo.height * fitScale;
    pinDiameter = computePinDiameterPx(baseW);
    dom.layer.style.width = `${baseW}px`;
    dom.layer.style.height = `${baseH}px`;

    const clamped = clampPan(view.tx, view.ty, prevScale, baseW, baseH, stageW, stageH);
    view = { scale: prevScale, tx: clamped.tx, ty: clamped.ty };
    applyTransform(false);
    renderMarkers();
  }

  function buildDom() {
    rootEl.replaceChildren();

    // Header
    const header = el('header', 'pv-header');
    const titleWrap = el('div', 'pv-title-wrap');
    const titleEl = el('span', 'pv-title', headerTitle);
    const zoomPill = el('button', 'pv-zoom-pill', '1,0×');
    zoomPill.type = 'button';
    zoomPill.hidden = true;
    zoomPill.setAttribute('aria-label', 'Zoom auf 100 % zurücksetzen');
    zoomPill.addEventListener('click', () => fitStageAndReset(true));
    titleWrap.append(titleEl, zoomPill);

    const pageNav = el('div', 'pv-page-nav');
    pageNav.hidden = true;
    const prevBtn = el('button', 'pv-icon-btn');
    prevBtn.type = 'button';
    prevBtn.setAttribute('aria-label', 'Vorherige Seite');
    prevBtn.appendChild(PV_ICONS.prev());
    prevBtn.addEventListener('click', () => {
      if (currentIndex > 0) {
        currentIndex -= 1;
        loadCurrentPhoto();
      }
    });

    const pageLabel = el('span', 'pv-page-label', '1 / 1');

    const nextBtn = el('button', 'pv-icon-btn');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', 'Nächste Seite');
    nextBtn.appendChild(PV_ICONS.next());
    nextBtn.addEventListener('click', () => {
      if (currentIndex < photos.length - 1) {
        currentIndex += 1;
        loadCurrentPhoto();
      }
    });
    pageNav.append(prevBtn, pageLabel, nextBtn);

    const closeBtn = el('button', 'pv-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Foto-Zettel schließen');
    closeBtn.appendChild(PV_ICONS.close());
    closeBtn.addEventListener('click', () => close());

    header.append(titleWrap, pageNav, closeBtn);

    // Stage
    const stage = el('div', 'pv-stage');
    const layer = el('div', 'pv-canvas-layer');
    const img = el('img', 'pv-image');
    img.alt = 'Einkaufszettel';
    img.draggable = false;
    const markerLayer = el('div', 'pv-marker-layer');
    markerLayer.setAttribute('aria-hidden', 'true');
    layer.append(img, markerLayer);
    stage.appendChild(layer);

    // Bottom Toolbar (einhandbedienbar)
    const toolbar = el('footer', 'pv-toolbar');

    const modeSwitch = el('div', 'pv-mode-switch');
    const readBtn = el('button', 'pv-mode-btn is-active');
    readBtn.type = 'button';
    readBtn.append(PV_ICONS.zoom(), el('span', '', 'Lesen / Zoomen'));
    readBtn.addEventListener('click', () => {
      mode = 'read';
      cancelMarkSession();
      clearArmed();
      updateToolbarState();
    });

    const markBtn = el('button', 'pv-mode-btn');
    markBtn.type = 'button';
    markBtn.append(PV_ICONS.checkCircle(), el('span', '', 'Abhaken'));
    markBtn.addEventListener('click', () => {
      mode = 'mark';
      clearArmed();
      updateToolbarState();
    });
    modeSwitch.append(readBtn, markBtn);

    const actionRow = el('div', 'pv-action-row');

    const undoBtn = el('button', 'pv-action-btn');
    undoBtn.type = 'button';
    undoBtn.append(PV_ICONS.undo(), el('span', '', 'Rückgängig'));
    undoBtn.addEventListener('click', () => {
      const photo = getCurrentPhoto();
      if (!photo) return;
      const { snapshot, nextHistory } = popMarkerHistory(getUndoStack(photo.id));
      if (!snapshot) return;
      clearArmed();
      undoMap.set(photo.id, nextHistory);
      photo.markers = snapshot;
      renderMarkers();
      updateToolbarState();
      onUpdateMarkers(photo.id, photo.markers);
    });

    const clearBtn = el('button', 'pv-action-btn');
    clearBtn.type = 'button';
    const clearLabel = el('span', '', 'Alle entf.');
    clearBtn.append(PV_ICONS.clear(), clearLabel);
    clearBtn.addEventListener('click', () => {
      const photo = getCurrentPhoto();
      if (!photo || !photo.markers?.length) return;
      if (!armedClear) {
        armWithTimeout('clear');
        return;
      }
      clearArmed();
      pushUndoForCurrent(photo.markers);
      photo.markers = clearAllMarkers();
      renderMarkers();
      updateToolbarState();
      onUpdateMarkers(photo.id, photo.markers);
    });

    const addPhotoBtn = el('button', 'pv-action-btn pv-action-accent');
    addPhotoBtn.type = 'button';
    addPhotoBtn.append(PV_ICONS.plus(), el('span', '', 'Foto'));
    addPhotoBtn.addEventListener('click', () => {
      clearArmed();
      onRequestAddPhoto();
    });

    const deleteBtn = el('button', 'pv-action-btn pv-action-danger');
    deleteBtn.type = 'button';
    const deleteLabel = el('span', '', 'Löschen');
    deleteBtn.append(PV_ICONS.trash(), deleteLabel);
    deleteBtn.addEventListener('click', () => {
      const photo = getCurrentPhoto();
      if (!photo) return;
      if (!armedDelete) {
        armWithTimeout('delete');
        return;
      }
      clearArmed();
      undoMap.delete(photo.id);
      onDeletePhoto(photo.id);
    });

    actionRow.append(undoBtn, clearBtn, addPhotoBtn, deleteBtn);
    toolbar.append(modeSwitch, actionRow);

    rootEl.append(header, stage, toolbar);

    dom = {
      titleEl,
      zoomPill,
      pageNav,
      prevBtn,
      pageLabel,
      nextBtn,
      stage,
      layer,
      img,
      markerLayer,
      readBtn,
      markBtn,
      undoBtn,
      clearBtn,
      clearLabel,
      addPhotoBtn,
      deleteBtn,
      deleteLabel,
    };

    bindStageEvents(stage);
  }

  function getPinchMetrics() {
    const pts = Array.from(activePointers.values());
    const p1 = pts[0];
    const p2 = pts[1];
    return {
      dist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
    };
  }

  function bindStageEvents(stage) {
    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearArmed();
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        // Ignorieren
      }
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // 2-Finger Pinch-to-Zoom & Panning in BEIDEN Modi zulassen
      if (activePointers.size === 2) {
        cancelMarkSession();
        wasPinching = true;
        const m = getPinchMetrics();
        pinchStartDist = Math.max(1, m.dist);
        pinchStartScale = view.scale;
        pinchLastMidX = m.midX;
        pinchLastMidY = m.midY;
        dragMoved = true;
        return;
      }

      if (activePointers.size === 1 && !wasPinching) {
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragMoved = false;

        if (mode === 'mark') {
          const photo = getCurrentPhoto();
          if (!photo) return;
          const layerRect = dom.layer.getBoundingClientRect();
          const effectiveHitRadius = Math.max(
            PIN_HIT_RADIUS_PX,
            (pinDiameter * view.scale) / 2 + 4
          );
          const hitMarker = findMarkerAtClientPoint(
            photo.markers,
            e.clientX,
            e.clientY,
            layerRect,
            effectiveHitRadius
          );
          markSession = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            hitMarker,
            originalPos: hitMarker ? { x: hitMarker.x, y: hitMarker.y } : null,
            livePos: hitMarker ? { x: hitMarker.x, y: hitMarker.y } : null,
            isDragging: false,
            movedOverThreshold: false,
          };
        }
      }
    });

    stage.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      const prev = activePointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const m = getPinchMetrics();
        const stageRect = stage.getBoundingClientRect();
        const focalX = m.midX - stageRect.left;
        const focalY = m.midY - stageRect.top;
        const targetScale = pinchStartScale * (m.dist / pinchStartDist);

        const panned = {
          scale: view.scale,
          tx: view.tx + (m.midX - pinchLastMidX),
          ty: view.ty + (m.midY - pinchLastMidY),
        };
        pinchLastMidX = m.midX;
        pinchLastMidY = m.midY;

        view = zoomAroundPoint(
          panned,
          targetScale,
          focalX,
          focalY,
          baseW,
          baseH,
          stageW,
          stageH
        );
        applyTransform(false);
        return;
      }

      if (activePointers.size === 1 && !wasPinching) {
        const distFromStart = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
        if (distFromStart > PIN_DRAG_THRESHOLD_PX) {
          dragMoved = true;
        }

        if (mode === 'mark' && markSession && markSession.pointerId === e.pointerId) {
          if (distFromStart > PIN_DRAG_THRESHOLD_PX) {
            markSession.movedOverThreshold = true;
            if (markSession.hitMarker) {
              markSession.isDragging = true;
              const layerRect = dom.layer.getBoundingClientRect();
              const norm = clientToNormalized(e.clientX, e.clientY, layerRect);
              if (norm) {
                markSession.livePos = norm;
                const pinEl = dom.markerLayer.querySelector(
                  `[data-marker-id="${CSS.escape(markSession.hitMarker.id)}"]`
                );
                if (pinEl) {
                  pinEl.classList.add('is-dragging');
                  pinEl.style.left = `${norm.x * 100}%`;
                  pinEl.style.top = `${norm.y * 100}%`;
                }
              }
            }
          }
          return;
        }

        if (mode === 'read' && view.scale > 1.001) {
          const clamped = clampPan(
            view.tx + dx,
            view.ty + dy,
            view.scale,
            baseW,
            baseH,
            stageW,
            stageH
          );
          view.tx = clamped.tx;
          view.ty = clamped.ty;
          applyTransform(false);
        }
      }
    });

    function finishPointer(e, cancelled) {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);

      // Modus „Abhaken“: Pin setzen, verschieben oder per Tap entfernen
      if (mode === 'mark' && markSession && markSession.pointerId === e.pointerId) {
        const session = markSession;
        markSession = null;
        const photo = getCurrentPhoto();

        if (cancelled || wasPinching || !photo) {
          renderMarkers();
        } else if (session.hitMarker && session.isDragging && session.livePos) {
          // 1-Finger-Drag auf vorhandenem Pin abschließen
          pushUndoForCurrent(photo.markers);
          photo.markers = moveMarker(photo.markers, session.hitMarker.id, session.livePos);
          renderMarkers();
          updateToolbarState();
          onUpdateMarkers(photo.id, photo.markers);
        } else if (session.hitMarker && !session.isDragging) {
          // Kurzer 1-Finger-Tap (<= 6 px) auf vorhandenem Pin -> Pin entfernen
          pushUndoForCurrent(photo.markers);
          photo.markers = removeMarker(photo.markers, session.hitMarker.id);
          renderMarkers();
          updateToolbarState();
          onUpdateMarkers(photo.id, photo.markers);
        } else if (!session.hitMarker && !session.movedOverThreshold) {
          // 1-Finger-Tap auf freie Bildfläche -> neuen Häkchen-Pin setzen
          const layerRect = dom.layer.getBoundingClientRect();
          if (isClientPointInsideLayer(e.clientX, e.clientY, layerRect)) {
            const norm = clientToNormalized(e.clientX, e.clientY, layerRect);
            if (norm) {
              pushUndoForCurrent(photo.markers);
              photo.markers = addMarker(photo.markers, norm);
              renderMarkers();
              updateToolbarState();
              onUpdateMarkers(photo.id, photo.markers);
            }
          }
        }
      }

      // Doppeltipp im Lesen-/Zoomen-Modus (1x <-> 2.5x)
      if (!cancelled && !wasPinching && mode === 'read' && !dragMoved && activePointers.size === 0) {
        const now = Date.now();
        const tapDist = Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY);
        if (now - lastTapTime < 300 && tapDist < 30) {
          lastTapTime = 0;
          if (view.scale > 1.05) {
            fitStageAndReset(true);
          } else {
            const stageRect = stage.getBoundingClientRect();
            const focalX = e.clientX - stageRect.left;
            const focalY = e.clientY - stageRect.top;
            view = zoomAroundPoint(
              view,
              DOUBLE_TAP_ZOOM,
              focalX,
              focalY,
              baseW,
              baseH,
              stageW,
              stageH
            );
            applyTransform(true);
          }
        } else {
          lastTapTime = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
        }
      }

      if (activePointers.size === 0) {
        wasPinching = false;
      }
    }

    stage.addEventListener('pointerup', (e) => finishPointer(e, false));
    stage.addEventListener('pointercancel', (e) => finishPointer(e, true));

    // Desktop-Mausrad-Zoom
    stage.addEventListener(
      'wheel',
      (e) => {
        if (!openFlag) return;
        e.preventDefault();
        const stageRect = stage.getBoundingClientRect();
        const focalX = e.clientX - stageRect.left;
        const focalY = e.clientY - stageRect.top;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        view = zoomAroundPoint(
          view,
          view.scale * factor,
          focalX,
          focalY,
          baseW,
          baseH,
          stageW,
          stageH
        );
        applyTransform(false);
      },
      { passive: false }
    );
  }

  function handleKeyDown(e) {
    if (!openFlag) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  function open({ photos: initialPhotos, initialIndex = 0, title = 'Foto-Zettel' }) {
    if (!Array.isArray(initialPhotos) || initialPhotos.length === 0) return;
    photos = initialPhotos.map((p) => ({
      ...p,
      markers: cloneMarkers(p.markers),
    }));
    currentIndex = Math.min(Math.max(0, initialIndex), photos.length - 1);
    headerTitle = title;
    mode = 'read'; // Standard beim Öffnen: Lesen / Zoomen

    if (!dom) buildDom();
    openFlag = true;
    rootEl.hidden = false;
    window.addEventListener('resize', handleResize);
    document.addEventListener('keydown', handleKeyDown);
    loadCurrentPhoto();
  }

  function setPhotos(nextPhotos, selectIndex = currentIndex) {
    if (!openFlag) return;
    if (!Array.isArray(nextPhotos) || nextPhotos.length === 0) {
      close();
      return;
    }
    photos = nextPhotos.map((p) => ({
      ...p,
      markers: cloneMarkers(p.markers),
    }));
    currentIndex = Math.min(Math.max(0, selectIndex), photos.length - 1);
    loadCurrentPhoto();
  }

  function close() {
    if (!openFlag) return;
    openFlag = false;
    clearArmed();
    cancelMarkSession();
    activePointers.clear();
    wasPinching = false;
    undoMap.clear();
    revokeCurrentUrl();
    rootEl.hidden = true;
    window.removeEventListener('resize', handleResize);
    document.removeEventListener('keydown', handleKeyDown);
    if (typeof onClose === 'function') {
      onClose();
    }
  }

  return {
    open,
    setPhotos,
    close,
    isOpen: () => openFlag,
  };
}
