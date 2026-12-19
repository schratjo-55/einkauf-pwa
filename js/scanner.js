/**
 * Optionaler BYOK Google AI Studio / Gemini API-Client (v31):
 * - 100 % direkter clientseitiger fetch()-Aufruf gegen generativelanguage.googleapis.com
 * - API-Key ausschließlich im HTTP-Header (x-goog-api-key), niemals als URL-Parameter
 * - Unterstützt 1 oder mehrere Zettel-Fotos (z. B. Vorder- & Rückseite) in einem Aufruf
 * - Liefert direkt EinkaufsApp-kompatiblen Bulk-Text (@ Person, # Geschäft, Menge/Einheit/Notiz)
 * - Unterstützt Thinking-Stufen (Niedrig / Mittel / Hoch) für Gemini 3 / 3.1 und Gemini 2.5
 */

import { preparePhotoBlob } from './photoViewer.js';
import { CATEGORIES, isValidCategory } from './categories.js';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_GEMINI_MODEL = 'gemini-4-neon';
export const DEFAULT_THINKING_LEVEL = 'medium';
export const SCAN_MAX_DIM = 1600;
export const SCAN_JPEG_QUALITY = 0.82;
export const SCAN_TIMEOUT_MS = 65000;

export const GEMINI_CURATED_MODELS = Object.freeze([
  Object.freeze({
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon (Empfohlen · ideal für Zettel)',
    shortLabel: 'Gemini 4 Neon',
    desc: 'Ideal für Handschrift & Einkaufszettel',
    recommended: true,
  }),
  Object.freeze({
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Schnell & sparsam)',
    shortLabel: 'Gemini 4 Hydrogen',
    desc: 'Schnell & sparsam für klare Zettel',
    recommended: false,
  }),
  Object.freeze({
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (Maximale Handschrift-Tiefe)',
    shortLabel: 'Gemini 4 Carbon',
    desc: 'Maximale Tiefe bei schwieriger Handschrift',
    recommended: false,
  }),
  Object.freeze({
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash (Bewährt & schnell)',
    shortLabel: 'Gemini 3 Flash',
    desc: 'Bewährt & schnell',
    recommended: false,
  }),
  Object.freeze({
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (Hohe Genauigkeit)',
    shortLabel: 'Gemini 3.1 Pro',
    desc: 'Hohe Genauigkeit',
    recommended: false,
  }),
  Object.freeze({
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Besonders günstig)',
    shortLabel: 'Gemini 2.5 Flash',
    desc: 'Besonders günstig',
    recommended: false,
  }),
]);

export const GEMINI_THINKING_LEVELS = Object.freeze([
  Object.freeze({ id: 'low', label: 'Niedrig' }),
  Object.freeze({ id: 'medium', label: 'Mittel' }),
  Object.freeze({ id: 'high', label: 'Hoch' }),
]);

const VALID_THINKING_SET = new Set(GEMINI_THINKING_LEVELS.map((l) => l.id));

export function normalizeModelId(rawModel) {
  const cleaned = String(rawModel ?? '')
    .trim()
    .replace(/^models\//i, '');
  return cleaned || DEFAULT_GEMINI_MODEL;
}

export function normalizeThinkingLevel(rawLevel) {
  const cleaned = String(rawLevel ?? '').trim().toLowerCase();
  return VALID_THINKING_SET.has(cleaned) ? cleaned : DEFAULT_THINKING_LEVEL;
}

export function getModelShortLabel(modelId) {
  const norm = normalizeModelId(modelId);
  const found = GEMINI_CURATED_MODELS.find((m) => m.id === norm);
  if (found) return found.shortLabel;
  return norm;
}

export function getThinkingLevelLabel(level) {
  const norm = normalizeThinkingLevel(level);
  const found = GEMINI_THINKING_LEVELS.find((l) => l.id === norm);
  return found ? found.label : 'Mittel';
}

/**
 * Erzeugt die passende generationConfig inkl. thinkingConfig je nach Modellgeneration:
 * - Gemini 3 / 3.1 / 4+: thinkingLevel ("low" | "medium" | "high")
 * - Gemini 2.5: thinkingBudget (Flash: 0 / 2048 / 8192; Pro: 1024 / 2048 / 8192)
 * - Andere/künftige Modelle: ohne thinkingConfig (sicher gegen HTTP 400)
 */
export function buildGenerationConfig(modelId, thinkingLevel = DEFAULT_THINKING_LEVEL, { maxOutputTokens } = {}) {
  const normModel = normalizeModelId(modelId).toLowerCase();
  const level = normalizeThinkingLevel(thinkingLevel);
  const config = {
    temperature: 0.1,
  };

  if (typeof maxOutputTokens === 'number' && maxOutputTokens > 0) {
    config.maxOutputTokens = Math.round(maxOutputTokens);
  }

  if (/^gemini-(?:[3-9]|\d{2,})(?:\.\d+)?-/.test(normModel)) {
    config.thinkingConfig = {
      thinkingLevel: level,
    };
  } else if (/^gemini-2\.5-pro\b/.test(normModel)) {
    config.thinkingConfig = {
      thinkingBudget: level === 'low' ? 1024 : level === 'high' ? 8192 : 2048,
    };
  } else if (/^gemini-2\.5-flash\b/.test(normModel)) {
    config.thinkingConfig = {
      thinkingBudget: level === 'low' ? 0 : level === 'high' ? 8192 : 2048,
    };
  }

  return config;
}

/**
 * Erzeugt den österreichischen Einkaufszettel-Prompt für direkt einlesbaren Bulk-Text.
 */
export function buildReceiptScanPrompt({
  existingClients = [],
  existingShops = [],
  activeClientName = '',
  activeShopName = '',
  pageCount = 1,
} = {}) {
  const clientHint =
    Array.isArray(existingClients) && existingClients.length > 0
      ? existingClients.filter(Boolean).slice(0, 20).join(', ')
      : '';
  const shopHint =
    Array.isArray(existingShops) && existingShops.length > 0
      ? existingShops.filter(Boolean).slice(0, 25).join(', ')
      : '';

  const lines = [
    pageCount > 1
      ? `Lies diese ${pageCount} Fotos eines österreichischen Einkaufszettels (z. B. Vorder- und Rückseite) vollständig als zusammenhängende Liste aus.`
      : 'Lies dieses Foto eines österreichischen Einkaufszettels vollständig aus.',
    '',
    'Gib AUSSCHLIESSLICH die fertige Artikelliste als reinen Text zurück — KEINE Einleitung, KEINE Erklärung, KEINE Markdown-Codeblöcke (```), KEINE Aufzählungszeichen (- oder •).',
    '',
    'FORMATREGELN FÜR DIE EINKAUFSAPP:',
    '1. Personen-Überschrift (NUR wenn ausdrücklich ein Personenname auf dem Zettel steht):',
    '   @ Personenname',
    '   (Wenn kein Personenname am Zettel steht, KEINE @-Zeile ausgeben.)',
    '2. Geschäfts-Überschriften (wenn Geschäfte/Apotheken am Zettel genannt sind):',
    '   # Geschäftsname',
    '   (Nur der reine Geschäftsname, z. B. "# Billa Plus", "# Spar", "# Hofer", "# Apotheke", "# Tedi". Wenn dasselbe Geschäft auf Seite 1 und Seite 2 vorkommt, unter demselben # Geschäftsname gruppieren oder sauber wiederholen.)',
    '   WICHTIGE GESCHÄFTS-HINWEISE (z. B. "3x3 Pickerl 25 %", "2 Rechnungen", "jö-Karte", "Leergut abgeben", "Pfandbon", "Rechnung extra" — alles, was man im Geschäft/an der Kassa nicht vergessen darf, aber kein einzelner Artikel ist):',
    '   ! Hinweistext',
    '   (Direkt als eigene !-Zeile unter der passenden # Geschäfts-Überschrift ausgeben, z. B. "# Billa Plus" und darunter "! 3×3 Pickerl 25 % (2 Rechnungen)". Wenn kein solcher Hinweis am Zettel steht, KEINE !-Zeile ausgeben.)',
    '3. Pro Artikel GENAU EINE Zeile im Format:',
    '   Menge Einheit Artikelname (Notiz)',
    '   - Erlaubte Einheiten: Stk. (oder weglassen mit 2x), dag, g, kg, Pkg., l',
    '   - Österreichische Begriffe exakt beibehalten (z. B. Paradeiser, Erdäpfel, Topfen, Schlagobers, Beinschinken, Kornspitz, Krapfen, Semmeln).',
    '   - Mengen und Gebinde sauber trennen: z. B. "2x 500 g Tasse Runde Resi Tomaten (Aktion 2,99 €)", "300 g Radatz Beinschinken (In Bedienung, Aktion 1,79 €)", "2 Pkg. Loidl Salami Selektion (ab 2 Pkg. 2,89 €)", "10x Bio Vollkornspitz (0,75 €)".',
    '   - WICHTIG für Feinkost / Bedienungstheke: Wenn "In Bedienung", "Bedienung", "Feinkost", "Theke" oder "dünne Scheiben" beim Artikel ODER als Überschrift über mehreren Zeilen steht, unbedingt "(In Bedienung)" bzw. "In Bedienung" in die Klammer-Notiz jeder betroffenen Zeile schreiben (so landen alle automatisch in der Kategorie Feinkost).',
    '   - Aktionshinweise, Preise, Marken-Zusätze oder kurze Einkaufshinweise in runde Klammern (...) ans Zeilenende setzen.',
    '   - Auch Aufgaben wie "Medikamente von e-Card abholen" oder "1x Rezept einlösen (Pflaster + Salben 2x)" jeweils als eigene Zeile unter der passenden # Apotheke aufführen.',
    '4. DURCHGESTRICHENE Einträge auf dem Zettel STRIKT IGNORIEREN.',
    '5. Wirklich unleserliche Wörter mit "(?)" kennzeichnen, statt etwas zu erfinden.',
  ];

  if (clientHint || shopHint || activeClientName || activeShopName) {
    lines.push('', 'KONTEXT AUS DER APP (bevorzuge exakt diese Schreibweise, falls passend):');
    if (clientHint) lines.push(`- Bekannte Personen: ${clientHint}`);
    if (shopHint) lines.push(`- Bekannte Geschäfte: ${shopHint}`);
    if (activeClientName) lines.push(`- Aktuell ausgewählte Person: ${activeClientName}`);
    if (activeShopName && activeShopName !== 'Allgemein') {
      lines.push(`- Aktuell ausgewähltes Geschäft: ${activeShopName}`);
    }
  }

  return lines.join('\n');
}

/**
 * Extrahiert den eigentlichen Antworttext aus einer Gemini generateContent-Antwort
 * und filtert interne Thinking-Teile (part.thought === true) zuverlässig heraus.
 */
export function extractTextFromGeminiResponse(responseJson) {
  const candidates = responseJson?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    const blockReason = responseJson?.promptFeedback?.blockReason;
    if (blockReason) {
      throw new Error(`Anfrage wurde von Gemini blockiert (${blockReason}).`);
    }
    return '';
  }

  const first = candidates[0];
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const textParts = [];
  for (const part of parts) {
    if (!part || typeof part.text !== 'string') continue;
    if (part.thought === true) continue;
    textParts.push(part.text);
  }
  return textParts.join('').trim();
}

/**
 * Bereinigt versehentliche Markdown-Codeblöcke oder Leerzeilen aus dem Scan-Text.
 */
export function cleanScannedBulkText(rawText) {
  let text = String(rawText ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';

  const fenceMatch = text.match(/^```(?:text|txt|markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  const cleanedLines = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^```/.test(line)) continue;
    cleanedLines.push(line);
  }
  return cleanedLines.join('\n');
}

/**
 * Filtert die vom Gemini-Endpoint /v1beta/models zurückgegebene Modellliste
 * auf sinnvolle multimodale/Text-Modelle für den Zettel-Scan.
 */
export function filterAvailableGeminiModels(modelsPayload) {
  const rawModels = Array.isArray(modelsPayload?.models) ? modelsPayload.models : [];
  const seen = new Set();
  const ids = [];

  for (const m of rawModels) {
    if (!m || typeof m.name !== 'string') continue;
    const methods = Array.isArray(m.supportedGenerationMethods)
      ? m.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) continue;

    const id = normalizeModelId(m.name);
    const lower = id.toLowerCase();
    if (!lower.includes('gemini')) continue;
    if (/(?:tts|image|embedding|aqa|robotics|computer-use|customtools|-live\b|translate)/i.test(lower)) {
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  return ids;
}

/**
 * Vereinigt kuratierte Lieblingsmodelle mit dynamisch geladenen Kontomodellen.
 */
export function buildModelSelectOptions(dynamicModelIds = [], selectedModel = DEFAULT_GEMINI_MODEL) {
  const normSelected = normalizeModelId(selectedModel);
  const options = [];
  const seen = new Set();

  for (const curated of GEMINI_CURATED_MODELS) {
    seen.add(curated.id);
    options.push({
      id: curated.id,
      label: curated.label,
      shortLabel: curated.shortLabel,
      desc: curated.desc,
      recommended: Boolean(curated.recommended),
      curated: true,
    });
  }

  for (const rawId of dynamicModelIds || []) {
    const id = normalizeModelId(rawId);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    options.push({
      id,
      label: id,
      shortLabel: id,
      desc: 'Aus deinem Google-Konto geladen',
      recommended: false,
      curated: false,
    });
  }

  if (normSelected && !seen.has(normSelected)) {
    options.unshift({
      id: normSelected,
      label: `${normSelected} (benutzerdefiniert)`,
      shortLabel: normSelected,
      desc: 'Benutzerdefiniertes Modell',
      recommended: false,
      curated: false,
    });
  }

  return options;
}

/**
 * Übersetzt HTTP-Statuscodes und Gemini-Fehlerobjekte in klare deutsche Meldungen.
 */
export function formatGeminiApiError(status, errorBody, fallbackMessage = '') {
  const apiMsg = String(errorBody?.error?.message || fallbackMessage || '').trim();
  const shortDetail = apiMsg.length > 160 ? `${apiMsg.slice(0, 157)}…` : apiMsg;

  if (status === 402) {
    return 'Kein aktives Prepaid-Guthaben in Google AI Studio (HTTP 402). Bitte Guthaben prüfen.';
  }
  if (status === 401 || status === 403) {
    return shortDetail
      ? `API-Key abgelehnt (HTTP ${status}): ${shortDetail} — Tipp: bei Website-Einschränkung https://schratjo-55.github.io/* erlauben.`
      : `API-Key ungültig oder für diese Website gesperrt (HTTP ${status}).`;
  }
  if (status === 404) {
    return 'Gewähltes Modell wurde nicht gefunden (HTTP 404). Bitte ein verfügbares Modell wählen.';
  }
  if (status === 429) {
    return 'Anfragelimit erreicht (HTTP 429). Bitte kurz warten und erneut versuchen.';
  }
  if (status === 400) {
    return shortDetail
      ? `Ungültige Anfrage (HTTP 400): ${shortDetail}`
      : 'Ungültige Anfrage an Gemini (HTTP 400).';
  }
  if (status >= 500) {
    return `Google Gemini ist kurzzeitig nicht erreichbar (HTTP ${status}). Bitte gleich nochmals versuchen.`;
  }
  return shortDetail || `Gemini-API-Fehler (HTTP ${status || 'Netzwerk'}).`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Bild konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Skaliert 1 oder mehrere hochgeladene Fotos (File) oder bereits gespeicherte Blobs
 * für die Gemini-API auf max. 1600 px JPEG und kodiert sie als Base64.
 */
export async function prepareImagesForGemini(filesOrBlobs) {
  const list = Array.from(filesOrBlobs || []).filter(Boolean);
  if (list.length === 0) {
    throw new Error('Keine Fotos zum Auslesen ausgewählt.');
  }

  const prepared = [];
  for (const entry of list) {
    if (entry && entry.blob instanceof Blob && entry.alreadyScaled) {
      const base64 = await blobToBase64(entry.blob);
      prepared.push({
        mimeType: entry.blob.type || 'image/jpeg',
        base64,
        blob: entry.blob,
      });
      continue;
    }

    const fileOrBlob = entry?.blob instanceof Blob ? entry.blob : entry;
    const scaled = await preparePhotoBlob(fileOrBlob, SCAN_MAX_DIM, SCAN_JPEG_QUALITY);
    const base64 = await blobToBase64(scaled.blob);
    prepared.push({
      mimeType: scaled.blob.type || 'image/jpeg',
      base64,
      blob: scaled.blob,
      width: scaled.width,
      height: scaled.height,
    });
  }
  return prepared;
}

function ensureOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Keine Internetverbindung – für den KI-Scan bitte kurz online gehen.');
  }
}

async function parseErrorJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Lädt alle verfügbaren Gemini-generateContent-Modelle des API-Keys.
 */
export async function fetchAvailableGeminiModels(apiKey, { signal } = {}) {
  ensureOnline();
  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Bitte zuerst einen Gemini API-Key eingeben.');
  }

  const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
    method: 'GET',
    headers: {
      'x-goog-api-key': cleanKey,
    },
    signal,
  });

  if (!res.ok) {
    const errJson = await parseErrorJsonSafe(res);
    throw new Error(formatGeminiApiError(res.status, errJson));
  }

  const json = await res.json();
  return filterAvailableGeminiModels(json);
}

/**
 * Führt einen minimalen Live-Test („Antworte nur mit OK“) gegen das gewählte Modell aus.
 */
export async function testGeminiConnection({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  thinkingLevel = DEFAULT_THINKING_LEVEL,
  signal,
} = {}) {
  ensureOnline();
  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Bitte zuerst einen Gemini API-Key eingeben.');
  }

  const normModel = normalizeModelId(model);
  const startedAt = Date.now();
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normModel)}:generateContent`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': cleanKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: 'Antworte nur mit OK.' }],
        },
      ],
      generationConfig: buildGenerationConfig(normModel, thinkingLevel, { maxOutputTokens: 64 }),
    }),
    signal,
  });

  if (!res.ok) {
    const errJson = await parseErrorJsonSafe(res);
    throw new Error(formatGeminiApiError(res.status, errJson));
  }

  const json = await res.json();
  const reply = extractTextFromGeminiResponse(json) || 'OK';
  return {
    ok: true,
    model: normModel,
    latencyMs: Math.max(1, Date.now() - startedAt),
    reply,
  };
}

/**
 * Liest 1 oder mehrere Einkaufszettel-Fotos über die Gemini API aus und gibt
 * bereinigten Bulk-Import-Text zurück.
 */
export async function scanReceiptImages({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  thinkingLevel = DEFAULT_THINKING_LEVEL,
  images,
  context = {},
  signal,
  timeoutMs = SCAN_TIMEOUT_MS,
} = {}) {
  ensureOnline();
  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Kein Gemini API-Key hinterlegt.');
  }
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('Keine Fotos zum Auslesen vorhanden.');
  }

  const normModel = normalizeModelId(model);
  const prompt = buildReceiptScanPrompt({
    ...context,
    pageCount: images.length,
  });

  const parts = [{ text: prompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.base64,
      },
    });
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      throw new DOMException('Abgebrochen', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normModel)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts,
          },
        ],
        generationConfig: buildGenerationConfig(normModel, thinkingLevel),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errJson = await parseErrorJsonSafe(res);
      throw new Error(formatGeminiApiError(res.status, errJson));
    }

    const json = await res.json();
    const rawText = extractTextFromGeminiResponse(json);
    const text = cleanScannedBulkText(rawText);
    if (!text) {
      throw new Error('Auf dem Foto wurden keine lesbaren Einkaufsartikel erkannt.');
    }

    return {
      text,
      model: normModel,
      usageMetadata: json?.usageMetadata || null,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (timedOut) {
        throw new Error('Zeitüberschreitung beim KI-Scan. Bitte erneut versuchen.');
      }
      const abortErr = new Error('KI-Scan abgebrochen.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// --- Sprachbefehl-Aufnahme & Gemini Audio-Transkription (v33) ---

export const VOICE_TIMEOUT_MS = 45000;
export const VOICE_MAX_RECORDING_SEC = 60;

export const PREFERRED_AUDIO_MIME_TYPES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
]);

/**
 * Wählt den besten vom Browser unterstützten MediaRecorder-MIME-Typ (Android Chrome & iOS Safari).
 */
export function selectAudioMimeType(isTypeSupportedFn) {
  if (typeof isTypeSupportedFn !== 'function') return '';
  for (const candidate of PREFERRED_AUDIO_MIME_TYPES) {
    try {
      if (isTypeSupportedFn(candidate)) return candidate;
    } catch {
      // ignorieren
    }
  }
  return '';
}

/**
 * Normalisiert MIME-Typen für Gemini inlineData (entfernt ";codecs=..."-Suffixe).
 */
export function normalizeAudioMimeType(rawMime) {
  const base = String(rawMime ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!base || !base.startsWith('audio/')) return 'audio/webm';
  return base;
}

/**
 * Wählt für kurze Sprachbefehle eine reaktionsschnelle Denktiefe:
 * bei Nutzer-Stufe "high" -> "medium", sonst "low" (~1-2 s Antwortzeit).
 */
export function resolveVoiceThinkingLevel(userThinkingLevel = DEFAULT_THINKING_LEVEL) {
  const norm = normalizeThinkingLevel(userThinkingLevel);
  return norm === 'high' ? 'medium' : 'low';
}

/**
 * Erzeugt den österreichischen Sprachbefehl-Prompt für direkt einlesbare Einkaufslisten-Zeilen.
 */
export function buildVoiceInputPrompt({
  existingClients = [],
  existingShops = [],
  activeClientName = '',
  activeShopName = '',
} = {}) {
  const clientHint =
    Array.isArray(existingClients) && existingClients.length > 0
      ? existingClients.filter(Boolean).slice(0, 20).join(', ')
      : '';
  const shopHint =
    Array.isArray(existingShops) && existingShops.length > 0
      ? existingShops.filter(Boolean).slice(0, 25).join(', ')
      : '';

  const lines = [
    'Höre diese kurze gesprochene Sprachnachricht auf österreichischem Deutsch für eine Einkaufsliste an und wandle sie in das passende EinkaufsApp-Format um.',
    '',
    'Gib AUSSCHLIESSLICH die fertigen Befehls-/Artikelzeilen als reinen Text zurück — KEINE Einleitung, KEINE Erklärung, KEINE Markdown-Codeblöcke (```), KEINE Aufzählungszeichen (- oder •).',
    'Falls weder Artikel, noch Personen/Geschäfte, noch ein Scan-Befehl gesprochen wurden (nur Stille oder Hintergrundgeräusche), gib exakt eine leere Antwort zurück.',
    '',
    'MÖGLICHE SPRACHBEFEHLE:',
    'A) EINKAUFSARTIKEL HINZUFÜGEN:',
    '   1. Personen-Überschrift NUR wenn ausdrücklich eine Person genannt wird (z. B. "für die Oma", "für Frau Huber"):',
    '      @ Personenname',
    '   2. Geschäfts-Überschrift NUR wenn ausdrücklich ein Geschäft oder eine Apotheke genannt wird (z. B. "bei Billa Plus", "vom Spar", "Apotheke"):',
    '      # Geschäftsname',
    '   3. Wichtige Geschäfts-/Kassahinweise (z. B. "Hinweis: 3x3 Pickerl 25%", "2 Rechnungen", "Leergut mitnehmen") als eigene Zeile mit "! " ausgeben (z. B. "! 3×3 Pickerl 25 % (2 Rechnungen)").',
    '   4. Pro Artikel GENAU EINE Zeile im Format: Menge Einheit Artikelname (Notiz)',
    '      - Erlaubte Einheiten: Stk. (oder mit 2x / weglassen bei 1), dag, g, kg, Pkg., l',
    '      - Gesprochene Zahlen & Einheiten sauber umwandeln: "zwei Liter Milch" -> "2 l Milch", "dreihundert Gramm Beinschinken in Bedienung" -> "300 g Beinschinken (In Bedienung)", "ein halbes Kilo Topfen" -> "0,5 kg Topfen", "fünfzehn Deka Extrawurst" -> "15 dag Extrawurst", "zwei Packungen Salami" -> "2 Pkg. Salami", "sechs Semmeln" -> "6x Semmeln".',
    '      - Österreichische Begriffe exakt beibehalten (Paradeiser, Erdäpfel, Topfen, Schlagobers, Beinschinken, Kornspitz, Krapfen, Semmeln, dag).',
    '      - WICHTIG: Wenn "in Bedienung", "Bedienung", "Feinkost", "Theke" oder "dünne Scheiben" gesagt wird, unbedingt "(In Bedienung)" in die Klammer-Notiz schreiben (landet automatisch in Feinkost).',
    '      - Füllwörter und Höflichkeitsfloskeln ("bitte", "ich brauche noch", "schreib auf", "ähm", "und dann noch") weglassen.',
    '',
    'B) NEUE PERSON ODER GESCHÄFT ANLEGEN / WECHSELN (ohne Artikel):',
    '   - z. B. "Neue Person Frau Berger anlegen" oder "Wechsle zu Oma" -> gib NUR "@ Frau Berger" bzw. "@ Oma" aus.',
    '   - z. B. "Bei Oma das Geschäft Apotheke anlegen" -> gib NUR "@ Oma" und in der nächsten Zeile "# Apotheke" aus.',
    '',
    'C) EINKAUFSZETTEL ABFOTOGRAFIEREN / PER KI IMPORTIEREN:',
    '   - Wenn der Sprecher sagt, er möchte einen Einkaufszettel fotografieren, scannen oder importieren (z. B. "Importiere den folgenden Einkaufszettel für Frau Berger bei Billa Plus", "Zettel scannen für Zehetner", "Foto scannen für Oma"):',
    '     Gib zuerst optional "@ Personenname" (falls genannt) und optional "# Geschäftsname" (falls genannt) aus, und in der letzten Zeile exakt:',
    '     ::SCAN_PHOTO::',
    '     (Wenn zusätzlich ausdrücklich gesagt wird "und Foto behalten" / "als Zettel speichern", schreibe stattdessen ::SCAN_PHOTO_KEEP::)',
  ];

  if (clientHint || shopHint || activeClientName || activeShopName) {
    lines.push('', 'KONTEXT AUS DER APP (bevorzuge exakt diese Schreibweise, falls genannt):');
    if (clientHint) lines.push(`- Bekannte Personen: ${clientHint}`);
    if (shopHint) lines.push(`- Bekannte Geschäfte: ${shopHint}`);
    if (activeClientName) lines.push(`- Aktuelle Person: ${activeClientName}`);
    if (activeShopName && activeShopName !== 'Allgemein') {
      lines.push(`- Aktuelles Geschäft: ${activeShopName}`);
    }
  }

  return lines.join('\n');
}

/**
 * Interpretiert die bereinigte Antwort von transcribeVoiceShoppingAudio (v42):
 * - 'scan_photo': Sprachbefehl „Zettel scannen/importieren für [Person] [Geschäft]“
 * - 'navigate_or_create': Reine Personen-/Geschäfts-Anlage oder Wechsel ohne Artikel
 * - 'import_items': Reguläre Artikel- und/oder Hinweis-Zeilen
 * - 'empty': Nichts erkannt
 */
const VOICE_SCAN_MARKER_RE = /^::\s*SCAN(?:_PHOTO)?(_KEEP)?\s*::$/i;
const VOICE_CLIENT_LINE_RE = /^@\s*(.+)$/;
const VOICE_SHOP_LINE_RE = /^#{1,3}\s+(.+?)\s*[:#]*$/;

export function parseVoiceCommandResult(rawText) {
  const cleaned = cleanScannedBulkText(rawText);
  if (!cleaned) {
    return {
      kind: 'empty',
      clientName: null,
      shopName: null,
      keepPhotos: false,
      bulkText: '',
    };
  }

  const lines = cleaned.split('\n');
  let wantsScan = false;
  let keepPhotos = false;
  let clientName = null;
  let shopName = null;
  const remainingLines = [];
  let nonHeaderLineCount = 0;

  for (const line of lines) {
    const scanMatch = line.match(VOICE_SCAN_MARKER_RE);
    if (scanMatch) {
      wantsScan = true;
      if (scanMatch[1]) keepPhotos = true;
      continue;
    }
    remainingLines.push(line);

    const clientMatch = line.match(VOICE_CLIENT_LINE_RE);
    if (clientMatch) {
      const name = clientMatch[1].replace(/\s+/g, ' ').trim().slice(0, 40).trim();
      if (name && !clientName) clientName = name;
      continue;
    }

    const shopMatch = line.match(VOICE_SHOP_LINE_RE);
    if (shopMatch) {
      const name = shopMatch[1].replace(/\s+/g, ' ').trim().slice(0, 40).trim();
      if (name && !shopName) shopName = name;
      continue;
    }

    nonHeaderLineCount += 1;
  }

  if (wantsScan) {
    return {
      kind: 'scan_photo',
      clientName,
      shopName,
      keepPhotos,
      bulkText: remainingLines.join('\n'),
    };
  }

  if (nonHeaderLineCount === 0 && (clientName || shopName)) {
    return {
      kind: 'navigate_or_create',
      clientName,
      shopName,
      keepPhotos: false,
      bulkText: remainingLines.join('\n'),
    };
  }

  return {
    kind: 'import_items',
    clientName,
    shopName,
    keepPhotos: false,
    bulkText: remainingLines.join('\n'),
  };
}

/**
 * Sendet eine kurze Sprachaufnahme direkt an die Gemini API und liefert bereinigten Bulk-Text.
 */
export async function transcribeVoiceShoppingAudio({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  thinkingLevel = DEFAULT_THINKING_LEVEL,
  audioBlob,
  mimeType = '',
  context = {},
  signal,
  timeoutMs = VOICE_TIMEOUT_MS,
} = {}) {
  ensureOnline();
  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Kein Gemini API-Key hinterlegt.');
  }
  if (!(audioBlob instanceof Blob) || audioBlob.size === 0) {
    throw new Error('Keine Sprachaufnahme vorhanden.');
  }

  const normModel = normalizeModelId(model);
  const voiceThinking = resolveVoiceThinkingLevel(thinkingLevel);
  const base64 = await blobToBase64(audioBlob);
  const cleanMime = normalizeAudioMimeType(mimeType || audioBlob.type);
  const prompt = buildVoiceInputPrompt(context);

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      throw new DOMException('Abgebrochen', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(normModel)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: base64,
                },
              },
            ],
          },
        ],
        generationConfig: buildGenerationConfig(normModel, voiceThinking),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errJson = await parseErrorJsonSafe(res);
      throw new Error(formatGeminiApiError(res.status, errJson));
    }

    const json = await res.json();
    const rawText = extractTextFromGeminiResponse(json);
    const text = cleanScannedBulkText(rawText);
    return {
      text,
      model: normModel,
      usageMetadata: json?.usageMetadata || null,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (timedOut) {
        throw new Error('Zeitüberschreitung bei der Sprachauswertung. Bitte erneut versuchen.');
      }
      const abortErr = new Error('Sprachaufnahme abgebrochen.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// --- Stille automatische KI-Nachsortierung für „Sonstiges“-Artikel (v36) ---

export const CLASSIFIER_TIMEOUT_MS = 18000;

/**
 * Wählt für die ultraschnelle Hintergrund-Kategorisierung das leichteste Modell
 * derselben Modellfamilie (Standard: gemini-4-hydrogen).
 */
export function resolveFastClassifierModel(userModelId = DEFAULT_GEMINI_MODEL) {
  const norm = normalizeModelId(userModelId).toLowerCase();
  if (/^gemini-4-/.test(norm)) return 'gemini-4-hydrogen';
  if (/^gemini-3(?:\.\d+)?-/.test(norm)) return 'gemini-3-flash-preview';
  if (/^gemini-2\.5-/.test(norm)) return 'gemini-2.5-flash';
  return 'gemini-4-hydrogen';
}

export function buildCategoryClassificationPrompt(items) {
  const validList = CATEGORIES.map((c) => `- "${c.id}": ${c.label}`).join('\n');
  const itemLines = (items || [])
    .map((it, idx) => {
      const name = String(it?.name || '').trim();
      const note = String(it?.note || '').trim();
      return note ? `${idx + 1}. ${name} (${note})` : `${idx + 1}. ${name}`;
    })
    .join('\n');

  return [
    'Ordne jeden dieser österreichischen Einkaufsartikel der exakt passendsten Supermarkt-Kategorie-ID zu.',
    'Antworte AUSSCHLIESSLICH mit einem gültigen JSON-Objekt ohne Markdown-Codeblock im Format {"<Artikelname exakt wie angegeben>": "<categoryId>"}.',
    'Verwende NUR diese Kategorie-IDs:',
    validList,
    '',
    'Regeln:',
    '- Nutze "service_counter" (Feinkost) NUR wenn der Artikel ausdrücklich "In Bedienung" / "Feinkost" / "Theke" / "dünne Scheiben" ist.',
    '- Apotheken-, Drogerie-, Putz- und Haushaltsartikel gehören zu "drugstore_household".',
    '- Nutze "other" wirklich nur, wenn überhaupt keine Kategorie passt (z. B. "Abholschein", "Rezept").',
    '',
    'Artikel:',
    itemLines,
  ].join('\n');
}

export function parseCategoryClassificationResponse(rawText) {
  let text = String(rawText ?? '').trim();
  if (!text) return {};
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const clean = {};
  for (const [name, catId] of Object.entries(parsed)) {
    const cleanName = String(name ?? '').trim();
    const cleanCat = String(catId ?? '').trim();
    if (cleanName && isValidCategory(cleanCat) && cleanCat !== 'other') {
      clean[cleanName] = cleanCat;
    }
  }
  return clean;
}

/**
 * Klassifiziert Artikel, die offline unter „Sonstiges“ gelandet wären, still im Hintergrund
 * über das schnellste Gemini-Modell und gibt eine Map { name -> categoryId } zurück.
 */
export async function classifyUnknownItemsWithGemini({
  apiKey,
  userModel = DEFAULT_GEMINI_MODEL,
  items = [],
  signal,
  timeoutMs = CLASSIFIER_TIMEOUT_MS,
} = {}) {
  ensureOnline();
  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey || !Array.isArray(items) || items.length === 0) return {};

  const model = resolveFastClassifierModel(userModel);
  const prompt = buildCategoryClassificationPrompt(items.slice(0, 30));

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return {};
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
    const genCfg = buildGenerationConfig(model, 'low', { maxOutputTokens: 1024 });
    genCfg.responseMimeType = 'application/json';

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: genCfg,
      }),
      signal: controller.signal,
    });

    if (!res.ok) return {};
    const json = await res.json();
    const rawText = extractTextFromGeminiResponse(json);
    return parseCategoryClassificationResponse(rawText);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
