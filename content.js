(() => {
  'use strict';

  const {
    STORAGE_KEY,
    STYLE_ELEMENT_ID,
    FONT_GROUPS,
    isHostBlocked,
    mergeConfig
  } = globalThis.CFOP_DEFAULTS;
  const { parseFontNames, generateCss } = globalThis.CFOP_ENGINE;

  let currentConfig = null;
  let lastAppliedCss = '';
  let applySeq = 0;

  // In-memory caches for the current document lifetime
  const localFontCheckCache = new Map();
  const webFontFacesCache = new Map();
  const lastGroupStatus = {};

  let measureCtx = null;

  function getMeasureContext() {
    if (measureCtx) {
      return measureCtx;
    }
    try {
      if (typeof OffscreenCanvas !== 'undefined') {
        measureCtx = new OffscreenCanvas(1, 1).getContext('2d');
        if (measureCtx) {
          return measureCtx;
        }
      }
    } catch (_err) {
      // Fallback below
    }
    try {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        // Detached canvas in memory; never mounted into the page DOM
        const canvas = document.createElement('canvas');
        measureCtx = canvas.getContext('2d');
        return measureCtx;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  /**
   * Detect whether a font is installed locally without touching the page DOM.
   */
  function isFontInstalledLocally(fontName, sampleText) {
    const clean = String(fontName || '').trim();
    if (!clean) {
      return false;
    }
    const sample = sampleText || 'AaBbGgQq0123456789';
    const cacheKey = `${clean.toLowerCase()}|${sample}`;
    if (localFontCheckCache.has(cacheKey)) {
      return localFontCheckCache.get(cacheKey);
    }

    const ctx = getMeasureContext();
    if (!ctx) {
      return false;
    }

    const baselines = ['monospace', 'serif', 'sans-serif'];
    const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    let detected = false;

    for (const base of baselines) {
      ctx.font = `48px ${base}`;
      const baseWidth = ctx.measureText(sample).width;
      ctx.font = `48px "${escaped}", ${base}`;
      const testWidth = ctx.measureText(sample).width;
      if (Math.abs(testWidth - baseWidth) > 0.1) {
        detected = true;
        break;
      }
    }

    localFontCheckCache.set(cacheKey, detected);
    return detected;
  }

  function isAnyFontInstalledLocally(fontNames, sampleText) {
    for (const name of fontNames) {
      if (isFontInstalledLocally(name, sampleText)) {
        return true;
      }
    }
    return false;
  }

  function getEffectiveHostname() {
    if (window.location && window.location.hostname) {
      return window.location.hostname.toLowerCase();
    }
    try {
      if (window.top && window.top.location && window.top.location.hostname) {
        return window.top.location.hostname.toLowerCase();
      }
    } catch (_err) {
      // Cross-origin frame access denied; treat as empty hostname
    }
    return '';
  }

  function removeStyleElement() {
    const existing = document.querySelectorAll(`#${STYLE_ELEMENT_ID}`);
    for (const node of existing) {
      node.remove();
    }
    lastAppliedCss = '';
  }

  function upsertStyleElement(cssText) {
    const mountTarget = document.head || document.documentElement;
    if (!mountTarget) {
      return;
    }

    const matches = document.querySelectorAll(`#${STYLE_ELEMENT_ID}`);
    let styleEl = matches[0] || null;
    // Guarantee strictly one <style> element even if SSR hydration clones head nodes
    for (let i = 1; i < matches.length; i += 1) {
      matches[i].remove();
    }

    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ELEMENT_ID;
      styleEl.setAttribute('data-source', 'multi-lang-custom-font-switcher');
      styleEl.textContent = cssText;
      mountTarget.appendChild(styleEl);
    } else {
      if (styleEl.textContent !== cssText) {
        styleEl.textContent = cssText;
      }
      if (document.head && styleEl.parentNode !== document.head) {
        document.head.appendChild(styleEl);
      }
    }

    lastAppliedCss = cssText;
  }

  function requestWebFontFromBackground(fontNames, customUrl) {
    const cacheKey = `${customUrl || ''}|${fontNames.join(',').toLowerCase()}`;
    if (webFontFacesCache.has(cacheKey)) {
      return Promise.resolve(webFontFacesCache.get(cacheKey));
    }

    if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
      return Promise.resolve({ ok: false, faces: [] });
    }

    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          {
            type: 'CFOP_RESOLVE_WEB_FONT',
            fontNames,
            customUrl: customUrl || ''
          },
          (response) => {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve({ ok: false, faces: [] });
              return;
            }
            const normalized = response && typeof response === 'object'
              ? response
              : { ok: false, faces: [] };
            webFontFacesCache.set(cacheKey, normalized);
            resolve(normalized);
          }
        );
      } catch (_err) {
        resolve({ ok: false, faces: [] });
      }
    });
  }

  function collectCachedWebFonts(config) {
    const resolved = {};
    for (const group of FONT_GROUPS) {
      const fontCfg = config.fonts[group.key];
      if (!fontCfg || !fontCfg.enabled) {
        lastGroupStatus[group.key] = 'disabled';
        continue;
      }
      if (group.isCode && !config.takeOverCodeFont) {
        lastGroupStatus[group.key] = 'disabled';
        continue;
      }
      const names = parseFontNames(fontCfg.family);
      const cacheKey = `${fontCfg.webFontUrl || ''}|${names.join(',').toLowerCase()}`;
      const cached = webFontFacesCache.get(cacheKey);
      if (cached && cached.ok && Array.isArray(cached.faces) && cached.faces.length > 0) {
        resolved[group.key] = cached.faces;
      }
    }
    return resolved;
  }

  async function resolveMissingWebFonts(config, seq) {
    const tasks = [];

    for (const group of FONT_GROUPS) {
      const fontCfg = config.fonts[group.key];
      if (!fontCfg || !fontCfg.enabled || (group.isCode && !config.takeOverCodeFont)) {
        lastGroupStatus[group.key] = 'disabled';
        continue;
      }

      const names = parseFontNames(fontCfg.family);
      const hasCustomUrl = Boolean(fontCfg.webFontUrl);
      const localInstalled = names.length > 0 && isAnyFontInstalledLocally(names, group.sampleText);

      if (localInstalled && !hasCustomUrl) {
        lastGroupStatus[group.key] = 'local';
        continue;
      }

      if (!hasCustomUrl && (!config.autoFetchWebFont || names.length === 0)) {
        lastGroupStatus[group.key] = localInstalled ? 'local' : 'missing';
        continue;
      }

      tasks.push(
        requestWebFontFromBackground(names, fontCfg.webFontUrl).then((res) => ({
          key: group.key,
          localInstalled,
          res
        }))
      );
    }

    if (tasks.length === 0) {
      return;
    }

    const results = await Promise.all(tasks);
    if (seq !== applySeq) {
      return;
    }

    const resolvedWebFonts = collectCachedWebFonts(config);
    let anyResolved = false;

    for (const item of results) {
      if (item.res && item.res.ok && Array.isArray(item.res.faces) && item.res.faces.length > 0) {
        resolvedWebFonts[item.key] = item.res.faces;
        lastGroupStatus[item.key] = item.localInstalled ? 'local' : 'web';
        anyResolved = true;
      } else {
        lastGroupStatus[item.key] = item.localInstalled ? 'local' : 'missing';
      }
    }

    if (anyResolved) {
      const nextCss = generateCss(config, resolvedWebFonts);
      if (nextCss) {
        upsertStyleElement(nextCss);
      }
    }
  }

  function applyConfig(rawConfig) {
    const config = mergeConfig(rawConfig);
    currentConfig = config;
    applySeq += 1;
    const seq = applySeq;

    const hostname = getEffectiveHostname();
    if (!config.enabled || isHostBlocked(hostname, config.blocklist)) {
      removeStyleElement();
      return false;
    }

    // Immediate synchronous pass using local fonts + any already-cached web fonts
    const cachedWebFonts = collectCachedWebFonts(config);
    const cssText = generateCss(config, cachedWebFonts);
    if (!cssText) {
      removeStyleElement();
      return false;
    }

    upsertStyleElement(cssText);

    // Asynchronous pass to fetch any missing fonts from network when enabled
    void resolveMissingWebFonts(config, seq);
    return true;
  }

  function loadAndApplyFromStorage() {
    if (!chrome || !chrome.storage || !chrome.storage.sync) {
      return;
    }
    chrome.storage.sync.get([STORAGE_KEY], (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        return;
      }
      applyConfig(result ? result[STORAGE_KEY] : undefined);
    });
  }

  // Once <head> is ready, ensure our single <style> tag is mounted there without re-running style generation
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (!lastAppliedCss) {
        if (!currentConfig) {
          loadAndApplyFromStorage();
        }
        return;
      }
      const existing = document.getElementById(STYLE_ELEMENT_ID);
      if (!existing) {
        upsertStyleElement(lastAppliedCss);
      } else if (document.head && existing.parentNode !== document.head) {
        document.head.appendChild(existing);
      }
    },
    { once: true }
  );

  if (chrome && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' || !changes[STORAGE_KEY]) {
        return;
      }
      applyConfig(changes[STORAGE_KEY].newValue);
    });
  }

  if (chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') {
        return;
      }
      if (message.type === 'CFOP_APPLY_CONFIG') {
        const applied = applyConfig(message.config);
        sendResponse({ ok: true, applied, hostname: getEffectiveHostname() });
      } else if (message.type === 'CFOP_GET_STATUS') {
        sendResponse({
          ok: true,
          applied: Boolean(lastAppliedCss && document.getElementById(STYLE_ELEMENT_ID)),
          hostname: getEffectiveHostname(),
          groupStatus: { ...lastGroupStatus }
        });
      }
    });
  }

  loadAndApplyFromStorage();
})();
