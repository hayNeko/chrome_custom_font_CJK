(() => {
  'use strict';

  const {
    STORAGE_KEY,
    STYLE_ELEMENT_ID,
    isHostBlocked,
    mergeConfig
  } = globalThis.CFOP_DEFAULTS;
  const { generateCss } = globalThis.CFOP_ENGINE;

  let currentConfig = null;
  let lastAppliedCss = '';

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
    const existing = document.getElementById(STYLE_ELEMENT_ID);
    if (existing) {
      existing.remove();
    }
    lastAppliedCss = '';
  }

  function upsertStyleElement(cssText) {
    const mountTarget = document.head || document.documentElement;
    if (!mountTarget) {
      return;
    }

    let styleEl = document.getElementById(STYLE_ELEMENT_ID);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ELEMENT_ID;
      styleEl.setAttribute('data-source', 'multi-lang-serif-switcher');
      mountTarget.appendChild(styleEl);
    } else if (styleEl.parentNode !== mountTarget && document.head && mountTarget === document.head) {
      // Move into <head> once <head> becomes available so stylesheet order stays clean
      document.head.appendChild(styleEl);
    }

    if (styleEl.textContent !== cssText) {
      styleEl.textContent = cssText;
    }
    lastAppliedCss = cssText;
  }

  function applyConfig(rawConfig) {
    const config = mergeConfig(rawConfig);
    currentConfig = config;

    const hostname = getEffectiveHostname();
    if (!config.enabled || isHostBlocked(hostname, config.blocklist)) {
      removeStyleElement();
      return false;
    }

    const cssText = generateCss(config);
    if (!cssText) {
      removeStyleElement();
      return false;
    }

    upsertStyleElement(cssText);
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

  // Re-verify our injected <style> after DOM ready in case early injection ran before <head>
  // or an SSR hydration pass replaced <head> children.
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (currentConfig) {
        applyConfig(currentConfig);
      } else {
        loadAndApplyFromStorage();
      }
    },
    { once: true }
  );

  // Live updates across all tabs whenever synced settings change
  if (chrome && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' || !changes[STORAGE_KEY]) {
        return;
      }
      applyConfig(changes[STORAGE_KEY].newValue);
    });
  }

  // Instant real-time preview & control messages from the Popup UI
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
          hostname: getEffectiveHostname()
        });
      }
    });
  }

  // Initial injection at document_start
  loadAndApplyFromStorage();
})();
