(() => {
  'use strict';

  if (typeof importScripts === 'function') {
    importScripts('defaults.js');
  }

  const {
    WEB_FONT_CACHE_KEY,
    GOOGLE_FONT_ALIASES,
    normalizeWebFontUrl
  } = globalThis.CFOP_DEFAULTS;

  const HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  const MISS_TTL_MS = 10 * 60 * 1000; // 10 minutes
  const MAX_CACHE_ENTRIES = 60;

  /**
   * OS-built-in / proprietary fonts that are not hosted on Google Fonts.
   * Skipping them prevents unnecessary 400 lookups when falling back through a font list.
   */
  const NON_GOOGLE_SYSTEM_FONTS = new Set([
    'serif',
    'sans-serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-sans-serif',
    'ui-serif',
    'ui-monospace',
    '-apple-system',
    'blinkmacsystemfont',
    'segoe ui',
    'arial',
    'helvetica',
    'helvetica neue',
    'times new roman',
    'georgia',
    'verdana',
    'tahoma',
    'trebuchet ms',
    'courier new',
    'consolas',
    'menlo',
    'monaco',
    'sf pro',
    'sf pro text',
    'sf pro display',
    'sf mono',
    'pingfang sc',
    'pingfang tc',
    'pingfang hk',
    'microsoft yahei',
    'microsoft jhenghei',
    'simsun',
    'simhei',
    'kaiti',
    'kaiti sc',
    'biaukai',
    'hiragino sans',
    'hiragino kaku gothic pron',
    'hiragino mincho pron',
    'yu gothic',
    'yugothic',
    'yumincho',
    'yu mincho',
    'meiryo',
    'apple sd gothic neo',
    'malgun gothic',
    'cascadia mono',
    'cascadia code'
  ]);

  let memoryCache = null;
  const inFlight = new Map();

  function inferFontFormat(url) {
    const clean = String(url || '').split(/[?#]/)[0].toLowerCase();
    if (clean.endsWith('.woff2')) return 'woff2';
    if (clean.endsWith('.woff')) return 'woff';
    if (clean.endsWith('.ttf')) return 'truetype';
    if (clean.endsWith('.otf')) return 'opentype';
    return '';
  }

  function isDirectFontFileUrl(url) {
    return Boolean(inferFontFormat(url));
  }

  function resolveUrl(rawUrl, baseUrl) {
    const trimmed = String(rawUrl || '').trim().replace(/^['"]|['"]$/g, '');
    if (!trimmed) {
      return '';
    }
    try {
      const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        return resolved.href;
      }
    } catch (_err) {
      return '';
    }
    return '';
  }

  /**
   * Parse @font-face rules from a CSS stylesheet into lightweight face descriptors.
   */
  function parseCssFontFaces(cssText, baseUrl) {
    if (typeof cssText !== 'string' || !cssText.includes('@font-face')) {
      return [];
    }

    const faces = [];
    const blockRegex = /@font-face\s*\{([^}]*)\}/gi;
    let match;

    while ((match = blockRegex.exec(cssText)) !== null) {
      const body = match[1];
      const srcMatch = body.match(/src\s*:\s*([^;]+)/i);
      if (!srcMatch) {
        continue;
      }

      const srcValue = srcMatch[1];
      const urlRegex = /url\(\s*(['"]?)([^)'"]+)\1\s*\)(?:\s*format\(\s*(['"]?)([^)'"]+)\3\s*\))?/gi;
      let chosenUrl = '';
      let chosenFormat = '';
      let urlMatch;

      while ((urlMatch = urlRegex.exec(srcValue)) !== null) {
        const candidateUrl = resolveUrl(urlMatch[2], baseUrl);
        if (!candidateUrl) {
          continue;
        }
        const candidateFormat = (urlMatch[4] || inferFontFormat(candidateUrl) || '').toLowerCase();
        if (!chosenUrl || candidateFormat === 'woff2') {
          chosenUrl = candidateUrl;
          chosenFormat = candidateFormat;
          if (candidateFormat === 'woff2') {
            break;
          }
        }
      }

      if (!chosenUrl) {
        continue;
      }

      const weightMatch = body.match(/font-weight\s*:\s*([^;]+)/i);
      const styleMatch = body.match(/font-style\s*:\s*([^;]+)/i);
      const rangeMatch = body.match(/unicode-range\s*:\s*([^;]+)/i);

      faces.push({
        srcUrl: chosenUrl,
        format: chosenFormat || inferFontFormat(chosenUrl) || 'woff2',
        weight: weightMatch ? weightMatch[1].trim() : '400',
        style: styleMatch ? styleMatch[1].trim() : 'normal',
        unicodeRange: rangeMatch ? rangeMatch[1].replace(/\s+/g, ' ').trim() : ''
      });
    }

    return faces;
  }

  async function loadCache() {
    if (memoryCache !== null) {
      return memoryCache;
    }
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      memoryCache = {};
      return memoryCache;
    }
    return new Promise((resolve) => {
      chrome.storage.local.get([WEB_FONT_CACHE_KEY], (result) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          memoryCache = {};
          resolve(memoryCache);
          return;
        }
        const stored = result && result[WEB_FONT_CACHE_KEY];
        memoryCache = stored && typeof stored === 'object' ? stored : {};
        resolve(memoryCache);
      });
    });
  }

  async function saveCache(cacheObj) {
    const keys = Object.keys(cacheObj);
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys
        .sort((a, b) => (cacheObj[a].ts || 0) - (cacheObj[b].ts || 0))
        .slice(0, keys.length - MAX_CACHE_ENTRIES)
        .forEach((oldKey) => {
          delete cacheObj[oldKey];
        });
    }
    memoryCache = cacheObj;
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      return;
    }
    return new Promise((resolve) => {
      chrome.storage.local.set({ [WEB_FONT_CACHE_KEY]: cacheObj }, () => {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve();
      });
    });
  }

  async function getCachedEntry(cacheKey) {
    const cache = await loadCache();
    const entry = cache[cacheKey];
    if (!entry || typeof entry !== 'object') {
      return null;
    }
    const ttl = entry.ok ? HIT_TTL_MS : MISS_TTL_MS;
    if (Date.now() - (entry.ts || 0) > ttl) {
      delete cache[cacheKey];
      return null;
    }
    return entry;
  }

  async function setCachedEntry(cacheKey, value) {
    const cache = await loadCache();
    cache[cacheKey] = {
      ...value,
      ts: Date.now()
    };
    await saveCache(cache);
  }

  async function fetchCssText(url) {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'force-cache',
      credentials: 'omit'
    });
    if (!response.ok) {
      return null;
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('css') && !contentType.includes('text')) {
      return null;
    }
    return response.text();
  }

  async function fetchGoogleFontFaces(familyName) {
    const encoded = encodeURIComponent(familyName).replace(/%20/g, '+');
    const urlsToTry = [
      `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,700;1,400;1,700&display=swap`,
      `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`,
      `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`
    ];

    for (const url of urlsToTry) {
      try {
        const cssText = await fetchCssText(url);
        if (!cssText) {
          continue;
        }
        const faces = parseCssFontFaces(cssText, url);
        if (faces.length > 0) {
          return faces;
        }
      } catch (_err) {
        // Try next URL variant or bail on network failure
      }
    }
    return [];
  }

  function buildGoogleFontCandidates(fontNames) {
    const candidates = [];
    const seen = new Set();

    const add = (name) => {
      const clean = String(name || '').trim();
      if (!clean) {
        return;
      }
      const lower = clean.toLowerCase();
      if (NON_GOOGLE_SYSTEM_FONTS.has(lower) || seen.has(lower)) {
        return;
      }
      seen.add(lower);
      candidates.push(clean);
    };

    for (const rawName of fontNames) {
      const clean = String(rawName || '').trim();
      if (!clean) {
        continue;
      }
      const alias = GOOGLE_FONT_ALIASES[clean.toLowerCase()];
      if (alias) {
        add(alias);
      }
      add(clean);
    }

    return candidates;
  }

  async function resolveWebFont(fontNames, customUrl) {
    const normalizedUrl = normalizeWebFontUrl(customUrl || '');

    // 1. Custom URL provided by user
    if (normalizedUrl) {
      if (isDirectFontFileUrl(normalizedUrl)) {
        return {
          ok: true,
          source: 'custom-file',
          resolvedName: normalizedUrl,
          faces: [
            {
              srcUrl: normalizedUrl,
              format: inferFontFormat(normalizedUrl),
              weight: '100 900',
              style: 'normal',
              unicodeRange: ''
            }
          ]
        };
      }

      const cacheKey = `url:${normalizedUrl}`;
      const cached = await getCachedEntry(cacheKey);
      if (cached) {
        return cached;
      }

      if (inFlight.has(cacheKey)) {
        return inFlight.get(cacheKey);
      }

      const promise = (async () => {
        try {
          const cssText = await fetchCssText(normalizedUrl);
          const faces = cssText ? parseCssFontFaces(cssText, normalizedUrl) : [];
          const result = faces.length > 0
            ? { ok: true, source: 'custom-css', resolvedName: normalizedUrl, faces }
            : { ok: false, source: 'custom-css', resolvedName: normalizedUrl, faces: [], error: '未在 CSS 中找到有效的 @font-face' };
          await setCachedEntry(cacheKey, result);
          return result;
        } catch (err) {
          return {
            ok: false,
            source: 'custom-css',
            resolvedName: normalizedUrl,
            faces: [],
            error: err && err.message ? err.message : '网络请求失败'
          };
        } finally {
          inFlight.delete(cacheKey);
        }
      })();

      inFlight.set(cacheKey, promise);
      return promise;
    }

    // 2. Auto-resolve from Google Fonts using configured font names
    const candidates = buildGoogleFontCandidates(Array.isArray(fontNames) ? fontNames : []);
    for (const candidate of candidates) {
      const cacheKey = `gf:${candidate.toLowerCase()}`;
      const cached = await getCachedEntry(cacheKey);
      if (cached) {
        if (cached.ok && cached.faces && cached.faces.length > 0) {
          return cached;
        }
        continue;
      }

      let result;
      if (inFlight.has(cacheKey)) {
        result = await inFlight.get(cacheKey);
      } else {
        const promise = (async () => {
          try {
            const faces = await fetchGoogleFontFaces(candidate);
            const res = faces.length > 0
              ? { ok: true, source: 'google-fonts', resolvedName: candidate, faces }
              : { ok: false, source: 'google-fonts', resolvedName: candidate, faces: [] };
            await setCachedEntry(cacheKey, res);
            return res;
          } finally {
            inFlight.delete(cacheKey);
          }
        })();
        inFlight.set(cacheKey, promise);
        result = await promise;
      }

      if (result && result.ok && result.faces && result.faces.length > 0) {
        return result;
      }
    }

    return {
      ok: false,
      source: 'google-fonts',
      resolvedName: '',
      faces: [],
      error: '未找到可用的网络字体'
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') {
        return false;
      }

      if (message.type === 'CFOP_RESOLVE_WEB_FONT') {
        resolveWebFont(message.fontNames, message.customUrl)
          .then((result) => sendResponse(result))
          .catch((err) => {
            sendResponse({
              ok: false,
              faces: [],
              error: err && err.message ? err.message : '解析网络字体失败'
            });
          });
        return true;
      }

      if (message.type === 'CFOP_CLEAR_FONT_CACHE') {
        memoryCache = {};
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.remove([WEB_FONT_CACHE_KEY], () => {
            sendResponse({ ok: true });
          });
        } else {
          sendResponse({ ok: true });
        }
        return true;
      }

      if (message.type === 'CFOP_GET_CACHE_STATS') {
        loadCache()
          .then((cache) => {
            const entries = Object.values(cache).filter((item) => item && item.ok);
            sendResponse({ ok: true, count: entries.length });
          })
          .catch(() => sendResponse({ ok: true, count: 0 }));
        return true;
      }

      return false;
    });
  }

  globalThis.CFOP_BACKGROUND = Object.freeze({
    parseCssFontFaces,
    buildGoogleFontCandidates,
    inferFontFormat,
    isDirectFontFileUrl
  });
})();
