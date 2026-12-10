/**
 * Offline-Foto-Zettel-Viewer (100 % lokal):
 * - Clientseitige Canvas-Skalierung (max. 1600 px JPEG, Qualität 0.82)
 * - Vollbild-Viewer mit Pinch-to-Zoom (1x–4x), Doppeltipp (1x <-> 2.5x), Panning
 * - Synchron skaliertes Textmarker-Canvas (rgba(52, 211, 153, 0.52), normalisierte 0.0–1.0 Koordinaten)
 * - Sauberes URL.revokeObjectURL(...) beim Seitenwechsel & Schließen
 */

export const MAX_PHOTO_DIM = 1600;
export const JPEG_QUALITY = 0.82;
export const HIGHLIGHTER_COLOR = 'rgba(52, 211, 153, 0.52)';
export const DEFAULT_STROKE_WIDTH_RATIO = 0.025;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const DOUBLE_TAP_ZOOM = 2.5;

// --- Pure, in Node testbare Geometrie- & Stroke-Funktionen ---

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

export function clientToNormalized(clientX, clientY, layerRect) {
  if (!layerRect || layerRect.width <= 0 || layerRect.height <= 0) return null;
  const rawX = (clientX - layerRect.left) / layerRect.width;
  const rawY = (clientY - layerRect.top) / layerRect.height;
  return {
    x: Math.min(1, Math.max(0, rawX)),
    y: Math.min(1, Math.max(0, rawY)),
  };
}

export function normalizedToCanvas(nx, ny, canvasWidth, canvasHeight) {
  const x = Math.min(1, Math.max(0, Number(nx) || 0)) * canvasWidth;
  const y = Math.min(1, Math.max(0, Number(ny) || 0)) * canvasHeight;
  return { x, y };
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

export function appendPointToStroke(stroke, point, minDist = 0.0025) {
  if (!stroke || !point) return false;
  const x = Math.min(1, Math.max(0, Number(point.x) || 0));
  const y = Math.min(1, Math.max(0, Number(point.y) || 0));
  const pts = stroke.points;
  if (pts.length > 0) {
    const last = pts[pts.length - 1];
    const dist = Math.hypot(x - last.x, y - last.y);
    if (dist < minDist) return false;
  }
  pts.push({ x, y });
  return true;
}

export function popLastStroke(strokes) {
  if (!Array.isArray(strokes) || strokes.length === 0) return [];
  return strokes.slice(0, -1);
}

export function clearAllStrokes() {
  return [];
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
  marker: () =>
    svgIcon([
      { d: 'M15.5 4.5l4 4L9 19l-5 1 1-5L15.5 4.5z', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round' },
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
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createPhotoViewer({
  rootEl,
  onUpdateStrokes,
  onRequestAddPhoto,
  onDeletePhoto,
  onClose,
}) {
  let openFlag = false;
  let photos = [];
  let currentIndex = 0;
  let headerTitle = 'Foto-Zettel';
  let mode = 'read'; // 'read' | 'draw'
  let activeObjectUrl = null;

  // Layout & Transform State
  let stageW = 0;
  let stageH = 0;
  let baseW = 0;
  let baseH = 0;
  let view = { scale: 1, tx: 0, ty: 0 };

  // Confirmation states (reset on page change / mode change / close)
  let armedClear = false;
  let armedDelete = false;
  let armTimer = null;

  // Gesture State
  const activePointers = new Map();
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
  let currentStroke = null;
  let strokeStartTime = 0;

  // DOM refs (built once on first open)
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

    dom.layer.style.width = `${baseW}px`;
    dom.layer.style.height = `${baseH}px`;

    const centered = clampPan(0, 0, 1, baseW, baseH, stageW, stageH);
    view = { scale: 1, tx: centered.tx, ty: centered.ty };
    applyTransform(animate);
  }

  function redrawCanvas() {
    const photo = getCurrentPhoto();
    if (!photo || !dom?.canvas) return;
    const canvas = dom.canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = HIGHLIGHTER_COLOR;

    const listToDraw = currentStroke
      ? [...(photo.strokes || []), currentStroke]
      : photo.strokes || [];

    for (const stroke of listToDraw) {
      if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) continue;
      const lineW = Math.max(
        3,
        (stroke.widthRatio || DEFAULT_STROKE_WIDTH_RATIO) * canvas.width
      );
      ctx.lineWidth = lineW;
      ctx.beginPath();
      const p0 = normalizedToCanvas(
        stroke.points[0].x,
        stroke.points[0].y,
        canvas.width,
        canvas.height
      );
      ctx.moveTo(p0.x, p0.y);
      if (stroke.points.length === 1) {
        ctx.lineTo(p0.x + 0.01, p0.y + 0.01);
      } else {
        for (let i = 1; i < stroke.points.length; i += 1) {
          const p = normalizedToCanvas(
            stroke.points[i].x,
            stroke.points[i].y,
            canvas.width,
            canvas.height
          );
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
    }
  }

  function updateToolbarState() {
    if (!dom) return;
    const photo = getCurrentPhoto();
    const hasStrokes = Boolean(photo && Array.isArray(photo.strokes) && photo.strokes.length > 0);

    dom.readBtn.classList.toggle('is-active', mode === 'read');
    dom.drawBtn.classList.toggle('is-active', mode === 'draw');
    dom.readBtn.setAttribute('aria-pressed', String(mode === 'read'));
    dom.drawBtn.setAttribute('aria-pressed', String(mode === 'draw'));
    dom.stage.classList.toggle('is-draw-mode', mode === 'draw');

    dom.undoBtn.disabled = !hasStrokes;
    dom.clearBtn.disabled = !hasStrokes;
    dom.clearBtn.classList.toggle('is-armed', armedClear);
    dom.clearLabel.textContent = armedClear ? 'Sicher?' : 'Leeren';

    dom.deleteBtn.disabled = !photo;
    dom.deleteBtn.classList.toggle('is-armed', armedDelete);
    dom.deleteLabel.textContent = armedDelete ? 'Sicher?' : 'Löschen';

    // Seiten-Navigation
    const multi = photos.length > 1;
    dom.pageNav.hidden = !multi;
    if (multi) {
      dom.pageLabel.textContent = `${currentIndex + 1} / ${photos.length}`;
      dom.prevBtn.disabled = currentIndex <= 0;
      dom.nextBtn.disabled = currentIndex >= photos.length - 1;
    }
  }

  function loadCurrentPhoto() {
    clearArmed();
    currentStroke = null;
    activePointers.clear();
    revokeCurrentUrl();

    const photo = getCurrentPhoto();
    if (!photo) {
      close();
      return;
    }

    dom.titleEl.textContent = headerTitle;
    dom.canvas.width = photo.width;
    dom.canvas.height = photo.height;

    activeObjectUrl = URL.createObjectURL(photo.blob);
    dom.img.src = activeObjectUrl;

    fitStageAndReset(false);
    redrawCanvas();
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
    dom.layer.style.width = `${baseW}px`;
    dom.layer.style.height = `${baseH}px`;

    const clamped = clampPan(view.tx, view.ty, prevScale, baseW, baseH, stageW, stageH);
    view = { scale: prevScale, tx: clamped.tx, ty: clamped.ty };
    applyTransform(false);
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
    const canvas = el('canvas', 'pv-draw-canvas');
    layer.append(img, canvas);
    stage.appendChild(layer);

    // Bottom Toolbar (einhandbedienbar)
    const toolbar = el('footer', 'pv-toolbar');

    const modeSwitch = el('div', 'pv-mode-switch');
    const readBtn = el('button', 'pv-mode-btn is-active');
    readBtn.type = 'button';
    readBtn.append(PV_ICONS.zoom(), el('span', '', 'Lesen / Zoomen'));
    readBtn.addEventListener('click', () => {
      mode = 'read';
      clearArmed();
      updateToolbarState();
    });

    const drawBtn = el('button', 'pv-mode-btn');
    drawBtn.type = 'button';
    drawBtn.append(PV_ICONS.marker(), el('span', '', 'Abstreichen'));
    drawBtn.addEventListener('click', () => {
      mode = 'draw';
      clearArmed();
      updateToolbarState();
    });
    modeSwitch.append(readBtn, drawBtn);

    const actionRow = el('div', 'pv-action-row');

    const undoBtn = el('button', 'pv-action-btn');
    undoBtn.type = 'button';
    undoBtn.append(PV_ICONS.undo(), el('span', '', 'Rückgängig'));
    undoBtn.addEventListener('click', () => {
      const photo = getCurrentPhoto();
      if (!photo || !photo.strokes?.length) return;
      clearArmed();
      photo.strokes = popLastStroke(photo.strokes);
      redrawCanvas();
      updateToolbarState();
      onUpdateStrokes(photo.id, photo.strokes);
    });

    const clearBtn = el('button', 'pv-action-btn');
    clearBtn.type = 'button';
    const clearLabel = el('span', '', 'Leeren');
    clearBtn.append(PV_ICONS.clear(), clearLabel);
    clearBtn.addEventListener('click', () => {
      const photo = getCurrentPhoto();
      if (!photo || !photo.strokes?.length) return;
      if (!armedClear) {
        armWithTimeout('clear');
        return;
      }
      clearArmed();
      photo.strokes = clearAllStrokes();
      redrawCanvas();
      updateToolbarState();
      onUpdateStrokes(photo.id, photo.strokes);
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
      canvas,
      readBtn,
      drawBtn,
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

      if (activePointers.size === 2) {
        // Wenn gerade erst ein versehentlicher Kurz-Strich im Draw-Modus begann, abbrechen
        if (currentStroke && Date.now() - strokeStartTime < 180) {
          currentStroke = null;
          redrawCanvas();
        }
        const m = getPinchMetrics();
        pinchStartDist = Math.max(1, m.dist);
        pinchStartScale = view.scale;
        pinchLastMidX = m.midX;
        pinchLastMidY = m.midY;
        dragMoved = true;
        return;
      }

      if (activePointers.size === 1) {
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragMoved = false;

        if (mode === 'draw') {
          const rect = dom.layer.getBoundingClientRect();
          const rawX = (e.clientX - rect.left) / rect.width;
          const rawY = (e.clientY - rect.top) / rect.height;
          if (rawX >= -0.02 && rawX <= 1.02 && rawY >= -0.02 && rawY <= 1.02) {
            const norm = clientToNormalized(e.clientX, e.clientY, rect);
            if (norm) {
              currentStroke = {
                points: [norm],
                widthRatio: DEFAULT_STROKE_WIDTH_RATIO,
              };
              strokeStartTime = Date.now();
              redrawCanvas();
            }
          }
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

        // Erst verschieben um Midpoint-Delta, dann um Fokuspunkt skalieren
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

      if (activePointers.size === 1) {
        if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 6) {
          dragMoved = true;
        }

        if (mode === 'draw' && currentStroke) {
          const rect = dom.layer.getBoundingClientRect();
          const norm = clientToNormalized(e.clientX, e.clientY, rect);
          if (norm && appendPointToStroke(currentStroke, norm)) {
            redrawCanvas();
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

      // Strich abschließen & sofort in IndexedDB speichern
      if (mode === 'draw' && currentStroke && activePointers.size === 0) {
        const photo = getCurrentPhoto();
        const finished = currentStroke;
        currentStroke = null;
        if (!cancelled && photo && finished.points.length > 0) {
          photo.strokes = [...(photo.strokes || []), finished];
          redrawCanvas();
          updateToolbarState();
          onUpdateStrokes(photo.id, photo.strokes);
        } else {
          redrawCanvas();
        }
        return;
      }

      // Doppeltipp im Lesen-/Zoomen-Modus (1x <-> 2.5x)
      if (!cancelled && mode === 'read' && !dragMoved && activePointers.size === 0) {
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
    }

    stage.addEventListener('pointerup', (e) => finishPointer(e, false));
    stage.addEventListener('pointercancel', (e) => finishPointer(e, true));

    // Desktop-Mausrad-Zoom im Lesen-Modus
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
      strokes: Array.isArray(p.strokes) ? p.strokes.map((s) => ({ ...s, points: [...s.points] })) : [],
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
      strokes: Array.isArray(p.strokes) ? p.strokes.map((s) => ({ ...s, points: [...s.points] })) : [],
    }));
    currentIndex = Math.min(Math.max(0, selectIndex), photos.length - 1);
    loadCurrentPhoto();
  }

  function close() {
    if (!openFlag) return;
    openFlag = false;
    clearArmed();
    currentStroke = null;
    activePointers.clear();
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
