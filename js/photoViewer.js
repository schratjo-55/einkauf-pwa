/**
 * Offline-Foto-Zettel-Viewer (100 % lokal):
 * - Clientseitige Canvas-Skalierung (max. 1600 px JPEG, Qualität 0.82)
 * - Vollbild-Viewer mit Pinch-to-Zoom (1x–4x), Doppeltipp (1x <-> 2.5x), Panning
 * - Vektor-scharfe, verschiebbare & längenveränderbare rote SVG-Durchstreich-Linien (#ef4444, ~88 % Deckkraft)
 * - Snapshot-Undo für Setzen, Verschieben, Länge ändern, Entfernen & Leeren
 * - Sauberes URL.revokeObjectURL(...) beim Seitenwechsel & Schließen
 */

export const MAX_PHOTO_DIM = 1600;
export const JPEG_QUALITY = 0.82;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const DOUBLE_TAP_ZOOM = 2.5;

export const LINE_DEFAULT_WIDTH = 0.4;
export const LINE_MIN_WIDTH = 0.12;
export const LINE_MAX_WIDTH = 0.92;
export const LINE_MARGIN_X = 0.02;
export const LINE_STROKE_WIDTH_RATIO = 0.01;
export const LINE_STROKE_MIN_PX = 3;
export const LINE_STROKE_MAX_PX = 6;
export const LINE_HIT_RADIUS_Y_PX = 24;
export const LINE_END_HANDLE_RADIUS_PX = 18;
export const LINE_MIN_RESIZE_SCREEN_PX = 72;
export const LINE_DRAG_THRESHOLD_PX = 6;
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

export function clampLineWidth(val) {
  if (val === undefined || val === null) return LINE_DEFAULT_WIDTH;
  const n = Number(val);
  if (!Number.isFinite(n)) return LINE_DEFAULT_WIDTH;
  return Math.min(LINE_MAX_WIDTH, Math.max(LINE_MIN_WIDTH, n));
}

export function clampLineCenterX(x, w = LINE_DEFAULT_WIDTH) {
  const width = clampLineWidth(w);
  const half = width / 2;
  const minX = LINE_MARGIN_X + half;
  const maxX = 1 - LINE_MARGIN_X - half;
  return Math.min(maxX, Math.max(minX, clamp01(x)));
}

export function computeLineStrokePx(baseImageWidth) {
  const w = Math.max(1, Number(baseImageWidth) || 1);
  return Math.min(LINE_STROKE_MAX_PX, Math.max(LINE_STROKE_MIN_PX, w * LINE_STROKE_WIDTH_RATIO));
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
 * Hit-Testing für horizontale Durchstreich-Linien in Bildschirmkoordinaten:
 * - Trefferzone entlang der gesamten Linie (mind. hitRadiusY = 24 px vertikal)
 * - Endpunkt-Treffer ('left' | 'right') innerhalb endHandleRadius = 18 px,
 *   aktiv erst ab mindestens minResizeScreenPx = 72 px Bildschirmlänge.
 * Gibt { marker, hitPart: 'body' | 'left' | 'right', dist } oder null zurück.
 */
export function hitTestLineMarker(
  markers,
  clientX,
  clientY,
  layerRect,
  {
    hitRadiusY = LINE_HIT_RADIUS_Y_PX,
    endHandleRadius = LINE_END_HANDLE_RADIUS_PX,
    minResizeScreenPx = LINE_MIN_RESIZE_SCREEN_PX,
  } = {}
) {
  if (!Array.isArray(markers) || !layerRect || layerRect.width <= 0 || layerRect.height <= 0) {
    return null;
  }

  let best = null;
  let bestDist = Infinity;

  for (const m of markers) {
    if (!m) continue;
    const wNorm = clampLineWidth(m.w);
    const x1 = layerRect.left + (m.x - wNorm / 2) * layerRect.width;
    const x2 = layerRect.left + (m.x + wNorm / 2) * layerRect.width;
    const py = layerRect.top + m.y * layerRect.height;
    const screenLen = x2 - x1;

    const clampedX = Math.min(x2, Math.max(x1, clientX));
    const dxSeg = Math.abs(clientX - clampedX);
    const dy = Math.abs(clientY - py);
    const distToSeg = Math.hypot(dxSeg, dy);

    const isHit = (dxSeg === 0 && dy <= hitRadiusY) || distToSeg <= endHandleRadius;
    if (!isHit) continue;

    let hitPart = 'body';
    if (screenLen >= minResizeScreenPx) {
      const distLeft = Math.hypot(clientX - x1, clientY - py);
      const distRight = Math.hypot(clientX - x2, clientY - py);
      if (distLeft <= endHandleRadius && distLeft <= distRight) {
        hitPart = 'left';
      } else if (distRight <= endHandleRadius) {
        hitPart = 'right';
      }
    }

    if (distToSeg < bestDist) {
      bestDist = distToSeg;
      best = { marker: m, hitPart, dist: distToSeg };
    }
  }

  return best;
}

export function findMarkerAtClientPoint(
  markers,
  clientX,
  clientY,
  layerRect,
  hitRadiusY = LINE_HIT_RADIUS_Y_PX
) {
  const hit = hitTestLineMarker(markers, clientX, clientY, layerRect, { hitRadiusY });
  return hit ? hit.marker : null;
}

export function addMarker(markers, point, id = createMarkerId(), w = LINE_DEFAULT_WIDTH) {
  const list = Array.isArray(markers) ? markers : [];
  if (!point) return [...list];
  const width = clampLineWidth(w);
  return [
    ...list,
    {
      id,
      x: clampLineCenterX(point.x, width),
      y: clamp01(point.y),
      w: width,
    },
  ];
}

export function moveMarker(markers, markerId, point) {
  if (!Array.isArray(markers) || !markerId || !point) {
    return Array.isArray(markers) ? [...markers] : [];
  }
  const ny = clamp01(point.y);
  return markers.map((m) => {
    if (m.id !== markerId) return m;
    const width = clampLineWidth(m.w);
    return {
      ...m,
      x: clampLineCenterX(point.x, width),
      y: ny,
      w: width,
    };
  });
}

/**
 * Verändert die Linienbreite w (0.12–0.92) durch Ziehen am linken oder rechten Ende,
 * während das gegenüberliegende Ende fest verankert bleibt (innerhalb 0.02–0.98).
 */
export function resizeMarker(markers, markerId, edge, edgeNormX) {
  if (!Array.isArray(markers) || !markerId || (edge !== 'left' && edge !== 'right')) {
    return Array.isArray(markers) ? [...markers] : [];
  }
  const rawX = clamp01(edgeNormX);
  return markers.map((m) => {
    if (m.id !== markerId) return m;
    const oldW = clampLineWidth(m.w);
    const oldLeft = m.x - oldW / 2;
    const oldRight = m.x + oldW / 2;

    if (edge === 'left') {
      const anchorRight = Math.min(
        1 - LINE_MARGIN_X,
        Math.max(LINE_MARGIN_X + LINE_MIN_WIDTH, oldRight)
      );
      const minLeft = Math.max(LINE_MARGIN_X, anchorRight - LINE_MAX_WIDTH);
      const maxLeft = anchorRight - LINE_MIN_WIDTH;
      const newLeft = Math.min(maxLeft, Math.max(minLeft, rawX));
      const newW = anchorRight - newLeft;
      const newX = (newLeft + anchorRight) / 2;
      return { ...m, x: newX, w: newW };
    }

    const anchorLeft = Math.max(
      LINE_MARGIN_X,
      Math.min(1 - LINE_MARGIN_X - LINE_MIN_WIDTH, oldLeft)
    );
    const minRight = anchorLeft + LINE_MIN_WIDTH;
    const maxRight = Math.min(1 - LINE_MARGIN_X, anchorLeft + LINE_MAX_WIDTH);
    const newRight = Math.min(maxRight, Math.max(minRight, rawX));
    const newW = newRight - anchorLeft;
    const newX = (anchorLeft + newRight) / 2;
    return { ...m, x: newX, w: newW };
  });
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
  return markers.map((m) => {
    const w = clampLineWidth(m.w);
    return {
      id: m.id,
      x: clampLineCenterX(m.x, w),
      y: clamp01(m.y),
      w,
    };
  });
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
      try {
        bitmap = await createImageBitmap(file);
        source = bitmap;
      } catch (bitmapErr) {
        console.warn('createImageBitmap fehlgeschlagen, nutze <img>-Fallback:', bitmapErr);
        bitmap = null;
        source = await loadImageElement(file);
      }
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
  strike: () =>
    svgIcon([
      { d: 'M4 12h16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.6', 'stroke-linecap': 'round' },
      { tag: 'circle', cx: '4.5', cy: '12', r: '1.8', fill: 'currentColor' },
      { tag: 'circle', cx: '19.5', cy: '12', r: '1.8', fill: 'currentColor' },
    ]),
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
  sparkle: () =>
    svgIcon([
      {
        d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.8',
        'stroke-linejoin': 'round',
      },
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
  onRequestAiScan,
  canAiScan = () => false,
  onDeletePhoto,
  onOpen,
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
  let strokeWidth = 4;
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

  function updateStrikeGroupGeometry(groupEl, marker) {
    if (!groupEl || !marker || baseW <= 0 || baseH <= 0) return;
    const w = clampLineWidth(marker.w);
    const x1 = (marker.x - w / 2) * baseW;
    const x2 = (marker.x + w / 2) * baseW;
    const cy = marker.y * baseH;

    const outline = groupEl.querySelector('.pv-strike-outline');
    const mainLine = groupEl.querySelector('.pv-strike-line');
    const capLeft = groupEl.querySelector('.pv-strike-cap-left');
    const capRight = groupEl.querySelector('.pv-strike-cap-right');

    for (const line of [outline, mainLine]) {
      if (!line) continue;
      line.setAttribute('x1', x1.toFixed(2));
      line.setAttribute('x2', x2.toFixed(2));
      line.setAttribute('y1', cy.toFixed(2));
      line.setAttribute('y2', cy.toFixed(2));
    }
    if (capLeft) {
      capLeft.setAttribute('cx', x1.toFixed(2));
      capLeft.setAttribute('cy', cy.toFixed(2));
    }
    if (capRight) {
      capRight.setAttribute('cx', x2.toFixed(2));
      capRight.setAttribute('cy', cy.toFixed(2));
    }
  }

  function renderMarkers() {
    const photo = getCurrentPhoto();
    if (!photo || !dom?.markerSvg || baseW <= 0 || baseH <= 0) return;

    dom.markerSvg.setAttribute('viewBox', `0 0 ${baseW.toFixed(2)} ${baseH.toFixed(2)}`);

    const frag = document.createDocumentFragment();
    const outlineWidth = (strokeWidth + 2.4).toFixed(2);
    const lineWidthStr = strokeWidth.toFixed(2);
    const capRadius = (strokeWidth * 0.62).toFixed(2);

    for (const marker of photo.markers || []) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'pv-strike-group');
      g.dataset.markerId = marker.id;

      const outline = document.createElementNS(SVG_NS, 'line');
      outline.setAttribute('class', 'pv-strike-outline');
      outline.setAttribute('stroke', 'rgba(0, 0, 0, 0.55)');
      outline.setAttribute('stroke-width', outlineWidth);
      outline.setAttribute('stroke-linecap', 'round');

      const mainLine = document.createElementNS(SVG_NS, 'line');
      mainLine.setAttribute('class', 'pv-strike-line');
      mainLine.setAttribute('stroke', '#ef4444');
      mainLine.setAttribute('stroke-opacity', '0.88');
      mainLine.setAttribute('stroke-width', lineWidthStr);
      mainLine.setAttribute('stroke-linecap', 'round');

      const capLeft = document.createElementNS(SVG_NS, 'circle');
      capLeft.setAttribute('class', 'pv-strike-cap pv-strike-cap-left');
      capLeft.setAttribute('r', capRadius);

      const capRight = document.createElementNS(SVG_NS, 'circle');
      capRight.setAttribute('class', 'pv-strike-cap pv-strike-cap-right');
      capRight.setAttribute('r', capRadius);

      g.append(outline, mainLine, capLeft, capRight);
      updateStrikeGroupGeometry(g, marker);
      frag.appendChild(g);
    }

    dom.markerSvg.replaceChildren(frag);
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
    strokeWidth = computeLineStrokePx(baseW);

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

    if (dom.aiScanBtn) {
      dom.aiScanBtn.hidden = !(typeof onRequestAiScan === 'function' && canAiScan() && photos.length > 0);
    }
  }

  function cancelMarkSession() {
    if (!markSession) return;
    if (markSession.isDragging && markSession.hitMarker && markSession.originalMarker && dom?.markerSvg) {
      const groupEl = dom.markerSvg.querySelector(
        `[data-marker-id="${CSS.escape(markSession.hitMarker.id)}"]`
      );
      if (groupEl) {
        groupEl.classList.remove('is-dragging', 'is-resizing-left', 'is-resizing-right');
        updateStrikeGroupGeometry(groupEl, markSession.originalMarker);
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
    if (dom.errorMsg) dom.errorMsg.hidden = true;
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
    strokeWidth = computeLineStrokePx(baseW);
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

    const aiScanBtn = el('button', 'pv-ai-btn');
    aiScanBtn.type = 'button';
    aiScanBtn.hidden = true;
    aiScanBtn.setAttribute('aria-label', 'Foto-Zettel mit KI als Artikelliste auslesen');
    aiScanBtn.append(PV_ICONS.sparkle(), el('span', '', 'KI-Scan'));
    aiScanBtn.addEventListener('click', () => {
      if (typeof onRequestAiScan === 'function' && photos.length > 0) {
        const snapshot = photos.slice();
        close();
        onRequestAiScan(snapshot);
      }
    });

    const closeBtn = el('button', 'pv-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Foto-Zettel schließen');
    closeBtn.appendChild(PV_ICONS.close());
    closeBtn.addEventListener('click', () => close());

    header.append(titleWrap, pageNav, aiScanBtn, closeBtn);

    // Stage
    const stage = el('div', 'pv-stage');
    const layer = el('div', 'pv-canvas-layer');
    const img = el('img', 'pv-image');
    img.alt = 'Einkaufszettel';
    img.draggable = false;
    const markerSvg = document.createElementNS(SVG_NS, 'svg');
    markerSvg.setAttribute('class', 'pv-marker-svg');
    markerSvg.setAttribute('aria-hidden', 'true');
    layer.append(img, markerSvg);
    const errorMsg = el('div', 'pv-error-msg', 'Foto konnte nicht geladen werden.');
    errorMsg.hidden = true;
    img.addEventListener('error', () => {
      if (openFlag && activeObjectUrl) {
        errorMsg.hidden = false;
      }
    });
    img.addEventListener('load', () => {
      errorMsg.hidden = true;
    });
    stage.append(layer, errorMsg);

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

    const markBtn = el('button', 'pv-mode-btn is-strike');
    markBtn.type = 'button';
    markBtn.append(PV_ICONS.strike(), el('span', '', 'Durchstreichen'));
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
      aiScanBtn,
      stage,
      layer,
      img,
      errorMsg,
      markerSvg,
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
          const hit = hitTestLineMarker(photo.markers, e.clientX, e.clientY, layerRect);
          const hitMarker = hit ? hit.marker : null;
          const startNorm = clientToNormalized(e.clientX, e.clientY, layerRect);
          markSession = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            hitMarker,
            hitPart: hit ? hit.hitPart : null,
            originalMarker: hitMarker
              ? { id: hitMarker.id, x: hitMarker.x, y: hitMarker.y, w: clampLineWidth(hitMarker.w) }
              : null,
            liveMarker: hitMarker
              ? { id: hitMarker.id, x: hitMarker.x, y: hitMarker.y, w: clampLineWidth(hitMarker.w) }
              : null,
            offsetX: hitMarker && startNorm ? hitMarker.x - startNorm.x : 0,
            offsetY: hitMarker && startNorm ? hitMarker.y - startNorm.y : 0,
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
        if (distFromStart > LINE_DRAG_THRESHOLD_PX) {
          dragMoved = true;
        }

        if (mode === 'mark' && markSession && markSession.pointerId === e.pointerId) {
          if (distFromStart > LINE_DRAG_THRESHOLD_PX) {
            markSession.movedOverThreshold = true;
            if (markSession.hitMarker && markSession.originalMarker) {
              markSession.isDragging = true;
              const layerRect = dom.layer.getBoundingClientRect();
              const norm = clientToNormalized(e.clientX, e.clientY, layerRect);
              if (norm) {
                let nextMarker;
                if (markSession.hitPart === 'left' || markSession.hitPart === 'right') {
                  nextMarker = resizeMarker(
                    [markSession.originalMarker],
                    markSession.hitMarker.id,
                    markSession.hitPart,
                    norm.x
                  )[0];
                } else {
                  nextMarker = moveMarker(
                    [markSession.originalMarker],
                    markSession.hitMarker.id,
                    {
                      x: norm.x + markSession.offsetX,
                      y: norm.y + markSession.offsetY,
                    }
                  )[0];
                }
                markSession.liveMarker = nextMarker;
                const groupEl = dom.markerSvg?.querySelector(
                  `[data-marker-id="${CSS.escape(markSession.hitMarker.id)}"]`
                );
                if (groupEl) {
                  groupEl.classList.add('is-dragging');
                  if (markSession.hitPart === 'left') {
                    groupEl.classList.add('is-resizing-left');
                  } else if (markSession.hitPart === 'right') {
                    groupEl.classList.add('is-resizing-right');
                  }
                  updateStrikeGroupGeometry(groupEl, nextMarker);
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

      // Modus „Durchstreichen“: Linie setzen, verschieben, Länge ändern oder per Tap entfernen
      if (mode === 'mark' && markSession && markSession.pointerId === e.pointerId) {
        const session = markSession;
        markSession = null;
        const photo = getCurrentPhoto();

        if (cancelled || wasPinching || !photo) {
          renderMarkers();
        } else if (session.hitMarker && session.isDragging && session.liveMarker) {
          // 1-Finger-Drag (Verschieben oder Endpunkt-Resize) abschließen
          pushUndoForCurrent(photo.markers);
          photo.markers = photo.markers.map((m) =>
            m.id === session.hitMarker.id ? { ...session.liveMarker } : m
          );
          renderMarkers();
          updateToolbarState();
          onUpdateMarkers(photo.id, photo.markers);
        } else if (session.hitMarker && !session.isDragging) {
          // Kurzer 1-Finger-Tap (<= 6 px) auf vorhandener Linie -> Linie entfernen
          pushUndoForCurrent(photo.markers);
          photo.markers = removeMarker(photo.markers, session.hitMarker.id);
          renderMarkers();
          updateToolbarState();
          onUpdateMarkers(photo.id, photo.markers);
        } else if (!session.hitMarker && !session.movedOverThreshold) {
          // 1-Finger-Tap auf freie Bildfläche -> neue rote Durchstreich-Linie (w = 0.40) setzen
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
    if (typeof onOpen === 'function') {
      onOpen();
    }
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
