(() => {
  'use strict';

  const {
    STORAGE_KEY,
    LANGUAGE_CATEGORIES,
    FONT_GROUPS,
    FONT_PRESETS,
    clampNumber,
    normalizeMetricOverride,
    normalizeFallbackFamily,
    normalizeWebFontUrl,
    normalizeBlocklist,
    isHostBlocked,
    clonePresetConfig,
    cloneDefaultConfig,
    mergeConfig
  } = globalThis.CFOP_DEFAULTS;
  const { parseFontNames, parseExtraExcludeSelectors } = globalThis.CFOP_ENGINE;

  const FALLBACK_OPTIONS = [
    { value: 'inherit', label: '跟随全局' },
    { value: 'sans-serif', label: '无衬线 (sans-serif)' },
    { value: 'serif', label: '衬线 (serif)' },
    { value: 'system-ui', label: '系统界面 (system-ui)' },
    { value: 'monospace', label: '等宽 (monospace)' },
    { value: 'cursive', label: '手写 (cursive)' },
    { value: 'fantasy', label: '装饰 (fantasy)' }
  ];

  const elements = {
    globalEnabled: document.getElementById('globalEnabled'),
    statusBadge: document.getElementById('statusBadge'),
    mainContent: document.getElementById('mainContent'),
    currentHost: document.getElementById('currentHost'),
    toggleSiteBtn: document.getElementById('toggleSiteBtn'),
    presetBar: document.getElementById('presetBar'),
    fallbackSelect: document.getElementById('fallbackSelect'),
    autoFetchWebFont: document.getElementById('autoFetchWebFont'),
    forceOverride: document.getElementById('forceOverride'),
    forceOverrideWarning: document.getElementById('forceOverrideWarning'),
    enabledLangCount: document.getElementById('enabledLangCount'),
    categoryTabs: document.getElementById('categoryTabs'),
    fontList: document.getElementById('fontList'),
    blocklistCount: document.getElementById('blocklistCount'),
    blocklistInput: document.getElementById('blocklistInput'),
    extraExcludeInput: document.getElementById('extraExcludeInput'),
    selectorWarning: document.getElementById('selectorWarning'),
    cacheStatusText: document.getElementById('cacheStatusText'),
    clearCacheBtn: document.getElementById('clearCacheBtn'),
    resetBtn: document.getElementById('resetBtn'),
    saveIndicator: document.getElementById('saveIndicator')
  };

  let config = cloneDefaultConfig();
  let activeTabId = null;
  let activeHostname = '';
  let isSupportedPage = false;
  let activeCategory = 'all';
  const expandedGroups = new Set();
  const localCheckCache = new Map();
  let measureCtx = null;
  let saveTimer = null;
  let resetConfirmTimer = null;
  let awaitingResetConfirm = false;

  function setSaveStatus(text) {
    elements.saveIndicator.textContent = text;
  }

  function getMeasureContext() {
    if (measureCtx) {
      return measureCtx;
    }
    try {
      const canvas = document.createElement('canvas');
      measureCtx = canvas.getContext('2d');
      return measureCtx;
    } catch (_err) {
      return null;
    }
  }

  function isFontInstalledLocally(fontName, sampleText) {
    const clean = String(fontName || '').trim();
    if (!clean) {
      return false;
    }
    const sample = sampleText || 'AaBbGgQq0123456789';
    const key = `${clean.toLowerCase()}|${sample}`;
    if (localCheckCache.has(key)) {
      return localCheckCache.get(key);
    }
    const ctx = getMeasureContext();
    if (!ctx) {
      return false;
    }
    const escaped = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    let found = false;
    for (const base of ['monospace', 'serif', 'sans-serif']) {
      ctx.font = `48px ${base}`;
      const baseW = ctx.measureText(sample).width;
      ctx.font = `48px "${escaped}", ${base}`;
      const testW = ctx.measureText(sample).width;
      if (Math.abs(testW - baseW) > 0.1) {
        found = true;
        break;
      }
    }
    localCheckCache.set(key, found);
    return found;
  }

  function getFontSourceBadge(group, fontCfg) {
    if (!fontCfg.enabled) {
      return { text: '已关闭', cls: '' };
    }
    if (fontCfg.webFontUrl) {
      return { text: '自定义 URL', cls: 'web' };
    }
    const names = parseFontNames(fontCfg.family);
    if (names.length === 0) {
      return { text: '未填写', cls: 'missing' };
    }
    for (const name of names) {
      if (isFontInstalledLocally(name, group.sampleText)) {
        return { text: '本地已装', cls: 'local' };
      }
    }
    if (config.autoFetchWebFont) {
      return { text: '网络获取', cls: 'web' };
    }
    return { text: '本地未装', cls: 'missing' };
  }

  function extractHostname(url) {
    if (!url || typeof url !== 'string') {
      return { hostname: '', supported: false };
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return { hostname: parsed.hostname.toLowerCase(), supported: true };
      }
      if (parsed.protocol === 'file:') {
        return { hostname: '本地文件 (file://)', supported: true };
      }
      return { hostname: '', supported: false };
    } catch (_err) {
      return { hostname: '', supported: false };
    }
  }

  function notifyActiveTab(nextConfig) {
    if (activeTabId === null || !isSupportedPage) {
      return;
    }
    try {
      chrome.tabs.sendMessage(
        activeTabId,
        { type: 'CFOP_APPLY_CONFIG', config: nextConfig },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (_err) {
      // Ignore messaging failures gracefully
    }
  }

  function persistConfig(immediate = false) {
    config.takeOverCodeFont = Boolean(config.fonts.mono && config.fonts.mono.enabled);
    notifyActiveTab(config);

    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }

    const writeToStorage = () => {
      chrome.storage.sync.set({ [STORAGE_KEY]: config }, () => {
        if (chrome.runtime && chrome.runtime.lastError) {
          setSaveStatus('保存失败，请重试');
          return;
        }
        setSaveStatus('已保存并生效');
      });
    };

    if (immediate) {
      setSaveStatus('正在保存…');
      writeToStorage();
    } else {
      setSaveStatus('实时预览中…');
      saveTimer = setTimeout(writeToStorage, 240);
    }
  }

  function refreshCacheStats() {
    if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
      elements.cacheStatusText.textContent = '不可用';
      return;
    }
    chrome.runtime.sendMessage({ type: 'CFOP_GET_CACHE_STATS' }, (res) => {
      if (chrome.runtime && chrome.runtime.lastError || !res) {
        elements.cacheStatusText.textContent = '0 个已缓存字体';
        return;
      }
      elements.cacheStatusText.textContent = `已缓存 ${res.count || 0} 个网络字体`;
    });
  }

  function updateEnabledCount() {
    const enabledCount = FONT_GROUPS.filter((g) => config.fonts[g.key] && config.fonts[g.key].enabled).length;
    elements.enabledLangCount.textContent = `${enabledCount} / ${FONT_GROUPS.length} 已启用`;
  }

  function updateStatusUI() {
    const hostBlocked = isSupportedPage && activeHostname && activeHostname !== '本地文件 (file://)'
      ? isHostBlocked(activeHostname, config.blocklist)
      : false;

    elements.mainContent.classList.toggle('is-disabled', !config.enabled);

    elements.statusBadge.classList.remove('active', 'blocked');
    if (!config.enabled) {
      elements.statusBadge.textContent = '全局已关闭';
    } else if (!isSupportedPage) {
      elements.statusBadge.textContent = '内置页不支持注入';
    } else if (hostBlocked) {
      elements.statusBadge.textContent = '当前网站已豁免';
      elements.statusBadge.classList.add('blocked');
    } else {
      elements.statusBadge.textContent = '已在此页面生效';
      elements.statusBadge.classList.add('active');
    }

    if (!isSupportedPage || !activeHostname || activeHostname === '本地文件 (file://)') {
      elements.currentHost.textContent = activeHostname || '浏览器内置页面';
      elements.currentHost.title = elements.currentHost.textContent;
      elements.toggleSiteBtn.disabled = true;
      elements.toggleSiteBtn.classList.remove('is-blocked');
      elements.toggleSiteBtn.textContent = '不可豁免';
    } else {
      elements.currentHost.textContent = activeHostname;
      elements.currentHost.title = activeHostname;
      elements.toggleSiteBtn.disabled = false;
      elements.toggleSiteBtn.classList.toggle('is-blocked', hostBlocked);
      elements.toggleSiteBtn.textContent = hostBlocked ? '在当前网站启用' : '在当前网站禁用';
    }

    elements.blocklistCount.textContent = `${config.blocklist.length} 个域名`;
    updateEnabledCount();
  }

  function updateSelectorWarning(rawValue) {
    const { invalid } = parseExtraExcludeSelectors(rawValue);
    if (invalid.length > 0) {
      elements.selectorWarning.textContent = `已忽略无效选择器：${invalid.join(' , ')}`;
      elements.selectorWarning.classList.remove('hidden');
    } else {
      elements.selectorWarning.textContent = '';
      elements.selectorWarning.classList.add('hidden');
    }
  }

  function buildPresetButtons() {
    elements.presetBar.textContent = '';
    for (const preset of Object.values(FONT_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        config = clonePresetConfig(preset.id, config);
        renderAll();
        persistConfig(true);
      });
      elements.presetBar.appendChild(btn);
    }
  }

  function buildCategoryTabs() {
    elements.categoryTabs.textContent = '';
    for (const cat of LANGUAGE_CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-tab' + (activeCategory === cat.key ? ' is-active' : '');
      btn.role = 'tab';
      btn.setAttribute('aria-selected', String(activeCategory === cat.key));
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        activeCategory = cat.key;
        buildCategoryTabs();
        buildFontRows();
      });
      elements.categoryTabs.appendChild(btn);
    }
  }

  function filterGroupsByCategory() {
    if (activeCategory === 'all') {
      return FONT_GROUPS;
    }
    if (activeCategory === 'enabled') {
      return FONT_GROUPS.filter((g) => config.fonts[g.key] && config.fonts[g.key].enabled);
    }
    return FONT_GROUPS.filter((g) => g.category === activeCategory);
  }

  function buildFontRows() {
    elements.fontList.textContent = '';
    const groups = filterGroupsByCategory();

    if (groups.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '当前分类下暂无已启用的语言';
      elements.fontList.appendChild(empty);
      return;
    }

    for (const group of groups) {
      const fontCfg = config.fonts[group.key];
      const item = document.createElement('div');
      item.className = 'font-item';
      item.dataset.fontKey = group.key;

      if (!fontCfg.enabled) {
        item.classList.add('is-dimmed');
      }

      // Header row
      const head = document.createElement('div');
      head.className = 'font-item-head';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'font-item-title-wrap';

      const title = document.createElement('span');
      title.className = 'font-item-title';
      title.textContent = group.label;
      titleWrap.appendChild(title);

      const sourceInfo = getFontSourceBadge(group, fontCfg);
      const sourcePill = document.createElement('span');
      sourcePill.className = `source-pill ${sourceInfo.cls}`;
      sourcePill.id = `source-pill-${group.key}`;
      sourcePill.textContent = sourceInfo.text;
      titleWrap.appendChild(sourcePill);

      const actions = document.createElement('div');
      actions.className = 'font-item-actions';

      const sizeBadge = document.createElement('span');
      sizeBadge.className = 'size-value';
      sizeBadge.id = `size-badge-${group.key}`;
      sizeBadge.textContent = `${fontCfg.sizeAdjust}%`;
      actions.appendChild(sizeBadge);

      const switchLabel = document.createElement('label');
      switchLabel.className = 'switch switch-sm';
      switchLabel.title = `开启或关闭 ${group.label}`;

      const enabledCheckbox = document.createElement('input');
      enabledCheckbox.type = 'checkbox';
      enabledCheckbox.id = `enabled-${group.key}`;
      enabledCheckbox.checked = fontCfg.enabled;
      enabledCheckbox.setAttribute('aria-label', `启用 ${group.label}`);
      enabledCheckbox.addEventListener('change', () => {
        config.fonts[group.key].enabled = enabledCheckbox.checked;
        if (group.isCode) {
          config.takeOverCodeFont = enabledCheckbox.checked;
        }
        item.classList.toggle('is-dimmed', !enabledCheckbox.checked);
        const nextBadge = getFontSourceBadge(group, config.fonts[group.key]);
        sourcePill.className = `source-pill ${nextBadge.cls}`;
        sourcePill.textContent = nextBadge.text;
        updateEnabledCount();
        persistConfig(true);
      });

      const track = document.createElement('span');
      track.className = 'switch-track';
      switchLabel.appendChild(enabledCheckbox);
      switchLabel.appendChild(track);
      actions.appendChild(switchLabel);

      head.appendChild(titleWrap);
      head.appendChild(actions);

      // Controls wrapper
      const controls = document.createElement('div');
      controls.className = 'font-controls';

      const familyRow = document.createElement('div');
      familyRow.className = 'family-row';

      const familyInput = document.createElement('input');
      familyInput.type = 'text';
      familyInput.className = 'input mono-input';
      familyInput.id = `family-${group.key}`;
      familyInput.value = fontCfg.family;
      familyInput.placeholder = group.placeholder;
      familyInput.spellcheck = false;
      familyInput.setAttribute('aria-label', `${group.label} 字体名称`);
      familyInput.addEventListener('input', () => {
        config.fonts[group.key].family = familyInput.value;
        const nextBadge = getFontSourceBadge(group, config.fonts[group.key]);
        sourcePill.className = `source-pill ${nextBadge.cls}`;
        sourcePill.textContent = nextBadge.text;
        persistConfig(false);
      });
      familyInput.addEventListener('change', () => {
        config.fonts[group.key].family = familyInput.value.trim();
        familyInput.value = config.fonts[group.key].family;
        const nextBadge = getFontSourceBadge(group, config.fonts[group.key]);
        sourcePill.className = `source-pill ${nextBadge.cls}`;
        sourcePill.textContent = nextBadge.text;
        persistConfig(true);
      });

      const isExpanded = expandedGroups.has(group.key);
      const detailBtn = document.createElement('button');
      detailBtn.type = 'button';
      detailBtn.className = 'detail-toggle-btn' + (isExpanded ? ' is-open' : '');
      detailBtn.textContent = isExpanded ? '收起' : '详细';
      detailBtn.setAttribute('aria-expanded', String(isExpanded));

      familyRow.appendChild(familyInput);
      familyRow.appendChild(detailBtn);
      controls.appendChild(familyRow);

      // Expandable per-language settings panel
      const details = document.createElement('div');
      details.className = 'font-details' + (isExpanded ? '' : ' hidden');

      detailBtn.addEventListener('click', () => {
        const nextOpen = !expandedGroups.has(group.key);
        if (nextOpen) {
          expandedGroups.add(group.key);
        } else {
          expandedGroups.delete(group.key);
        }
        details.classList.toggle('hidden', !nextOpen);
        detailBtn.classList.toggle('is-open', nextOpen);
        detailBtn.textContent = nextOpen ? '收起' : '详细';
        detailBtn.setAttribute('aria-expanded', String(nextOpen));
      });

      // 1) Size-adjust slider
      const sliderRow = document.createElement('div');
      sliderRow.className = 'slider-row';

      const sliderLabel = document.createElement('span');
      sliderLabel.className = 'slider-label';
      sliderLabel.textContent = '字面缩放';

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'slider';
      slider.id = `size-${group.key}`;
      slider.min = '80';
      slider.max = '130';
      slider.step = '1';
      slider.value = String(fontCfg.sizeAdjust);
      slider.setAttribute('aria-label', `${group.label} size-adjust 百分比`);

      slider.addEventListener('input', () => {
        const val = clampNumber(slider.value, 80, 130, 100);
        config.fonts[group.key].sizeAdjust = val;
        sizeBadge.textContent = `${val}%`;
        persistConfig(false);
      });
      slider.addEventListener('change', () => {
        persistConfig(true);
      });

      sliderRow.appendChild(sliderLabel);
      sliderRow.appendChild(slider);
      details.appendChild(sliderRow);

      // 2) Custom web font URL
      const urlField = document.createElement('div');
      urlField.className = 'detail-field';

      const urlLabel = document.createElement('label');
      urlLabel.className = 'detail-label';
      urlLabel.htmlFor = `url-${group.key}`;
      urlLabel.textContent = '自定义网络字体 URL（可选，支持 .woff2 / .ttf 或 CSS）';

      const urlInput = document.createElement('input');
      urlInput.type = 'url';
      urlInput.className = 'input mono-input';
      urlInput.id = `url-${group.key}`;
      urlInput.value = fontCfg.webFontUrl || '';
      urlInput.placeholder = '留空则缺失时自动从 Google Fonts 获取';
      urlInput.spellcheck = false;
      urlInput.addEventListener('change', () => {
        const normalized = normalizeWebFontUrl(urlInput.value);
        config.fonts[group.key].webFontUrl = normalized;
        urlInput.value = normalized;
        const nextBadge = getFontSourceBadge(group, config.fonts[group.key]);
        sourcePill.className = `source-pill ${nextBadge.cls}`;
        sourcePill.textContent = nextBadge.text;
        persistConfig(true);
      });

      urlField.appendChild(urlLabel);
      urlField.appendChild(urlInput);
      details.appendChild(urlField);

      // 3) Per-language fallback family
      const fallbackRow = document.createElement('div');
      fallbackRow.className = 'detail-field-row';

      const fallbackLabel = document.createElement('label');
      fallbackLabel.className = 'detail-label';
      fallbackLabel.htmlFor = `fallback-${group.key}`;
      fallbackLabel.textContent = '该语言兜底字体族';

      const fallbackSelect = document.createElement('select');
      fallbackSelect.className = 'select select-sm';
      fallbackSelect.id = `fallback-${group.key}`;
      for (const opt of FALLBACK_OPTIONS) {
        const optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        fallbackSelect.appendChild(optionEl);
      }
      fallbackSelect.value = fontCfg.fallback || 'inherit';
      fallbackSelect.addEventListener('change', () => {
        config.fonts[group.key].fallback = normalizeFallbackFamily(
          fallbackSelect.value,
          true,
          'inherit'
        );
        persistConfig(true);
      });

      fallbackRow.appendChild(fallbackLabel);
      fallbackRow.appendChild(fallbackSelect);
      details.appendChild(fallbackRow);

      // 4) Per-language font metric overrides
      const metricsWrap = document.createElement('div');
      metricsWrap.className = 'detail-field';

      const metricsLabel = document.createElement('span');
      metricsLabel.className = 'detail-label';
      metricsLabel.textContent = '度量覆盖（%，留空即自动）';

      const metricsGrid = document.createElement('div');
      metricsGrid.className = 'metrics-grid';

      const metricFields = [
        { prop: 'ascentOverride', label: 'Ascent' },
        { prop: 'descentOverride', label: 'Descent' },
        { prop: 'lineGapOverride', label: 'Line-gap' }
      ];

      for (const mf of metricFields) {
        const cell = document.createElement('div');
        cell.className = 'metric-cell';

        const cap = document.createElement('span');
        cap.textContent = mf.label;

        const mInput = document.createElement('input');
        mInput.type = 'text';
        mInput.inputMode = 'decimal';
        mInput.className = 'input mono-input metric-input';
        mInput.id = `metric-${group.key}-${mf.prop}`;
        mInput.placeholder = '自动';
        mInput.value = fontCfg[mf.prop] || '';
        mInput.setAttribute('aria-label', `${group.shortLabel} ${mf.label}`);
        mInput.addEventListener('input', () => {
          config.fonts[group.key][mf.prop] = normalizeMetricOverride(mInput.value);
          persistConfig(false);
        });
        mInput.addEventListener('change', () => {
          const normalized = normalizeMetricOverride(mInput.value);
          config.fonts[group.key][mf.prop] = normalized;
          mInput.value = normalized;
          persistConfig(true);
        });

        cell.appendChild(cap);
        cell.appendChild(mInput);
        metricsGrid.appendChild(cell);
      }

      metricsWrap.appendChild(metricsLabel);
      metricsWrap.appendChild(metricsGrid);
      details.appendChild(metricsWrap);

      controls.appendChild(details);
      item.appendChild(head);
      item.appendChild(controls);
      elements.fontList.appendChild(item);
    }
  }

  function renderAll() {
    elements.globalEnabled.checked = config.enabled;
    elements.fallbackSelect.value = config.fallbackFamily;
    elements.autoFetchWebFont.checked = config.autoFetchWebFont;
    elements.forceOverride.checked = Boolean(config.forceOverride);
    elements.forceOverrideWarning.classList.toggle('hidden', !config.forceOverride);
    elements.blocklistInput.value = config.blocklist.join('\n');
    elements.extraExcludeInput.value = config.extraExcludeSelectors;
    buildPresetButtons();
    buildCategoryTabs();
    buildFontRows();
    updateSelectorWarning(config.extraExcludeSelectors);
    updateStatusUI();
  }

  function bindStaticEvents() {
    elements.globalEnabled.addEventListener('change', () => {
      config.enabled = elements.globalEnabled.checked;
      updateStatusUI();
      persistConfig(true);
    });

    elements.fallbackSelect.addEventListener('change', () => {
      config.fallbackFamily = normalizeFallbackFamily(
        elements.fallbackSelect.value,
        false,
        'sans-serif'
      );
      persistConfig(true);
    });

    elements.autoFetchWebFont.addEventListener('change', () => {
      config.autoFetchWebFont = elements.autoFetchWebFont.checked;
      buildFontRows();
      persistConfig(true);
    });

    elements.forceOverride.addEventListener('change', () => {
      config.forceOverride = elements.forceOverride.checked;
      elements.forceOverrideWarning.classList.toggle('hidden', !config.forceOverride);
      persistConfig(true);
    });

    elements.toggleSiteBtn.addEventListener('click', () => {
      if (!activeHostname || !isSupportedPage || activeHostname === '本地文件 (file://)') {
        return;
      }
      const currentlyBlocked = isHostBlocked(activeHostname, config.blocklist);
      if (currentlyBlocked) {
        config.blocklist = config.blocklist.filter(
          (entry) => !(activeHostname === entry || activeHostname.endsWith('.' + entry))
        );
      } else {
        config.blocklist = normalizeBlocklist([...config.blocklist, activeHostname]);
      }
      elements.blocklistInput.value = config.blocklist.join('\n');
      updateStatusUI();
      persistConfig(true);
    });

    elements.blocklistInput.addEventListener('input', () => {
      config.blocklist = normalizeBlocklist(elements.blocklistInput.value);
      updateStatusUI();
      persistConfig(false);
    });

    elements.blocklistInput.addEventListener('change', () => {
      config.blocklist = normalizeBlocklist(elements.blocklistInput.value);
      elements.blocklistInput.value = config.blocklist.join('\n');
      updateStatusUI();
      persistConfig(true);
    });

    elements.extraExcludeInput.addEventListener('input', () => {
      config.extraExcludeSelectors = elements.extraExcludeInput.value;
      updateSelectorWarning(config.extraExcludeSelectors);
      persistConfig(false);
    });

    elements.extraExcludeInput.addEventListener('change', () => {
      config.extraExcludeSelectors = elements.extraExcludeInput.value.trim();
      elements.extraExcludeInput.value = config.extraExcludeSelectors;
      updateSelectorWarning(config.extraExcludeSelectors);
      persistConfig(true);
    });

    elements.clearCacheBtn.addEventListener('click', () => {
      if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        return;
      }
      chrome.runtime.sendMessage({ type: 'CFOP_CLEAR_FONT_CACHE' }, () => {
        void chrome.runtime.lastError;
        refreshCacheStats();
        setSaveStatus('网络字体缓存已清除');
      });
    });

    elements.resetBtn.addEventListener('click', () => {
      if (!awaitingResetConfirm) {
        awaitingResetConfirm = true;
        elements.resetBtn.textContent = '再次点击确认重置';
        resetConfirmTimer = setTimeout(() => {
          awaitingResetConfirm = false;
          elements.resetBtn.textContent = '恢复默认配置';
        }, 3000);
        return;
      }

      clearTimeout(resetConfirmTimer);
      awaitingResetConfirm = false;
      elements.resetBtn.textContent = '恢复默认配置';
      config = cloneDefaultConfig();
      expandedGroups.clear();
      renderAll();
      persistConfig(true);
    });
  }

  function init() {
    bindStaticEvents();

    const loadStorage = new Promise((resolve) => {
      chrome.storage.sync.get([STORAGE_KEY], (result) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          resolve(cloneDefaultConfig());
          return;
        }
        resolve(mergeConfig(result ? result[STORAGE_KEY] : undefined));
      });
    });

    const loadActiveTab = new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if ((chrome.runtime && chrome.runtime.lastError) || !tabs || tabs.length === 0) {
          resolve(null);
          return;
        }
        resolve(tabs[0]);
      });
    });

    Promise.all([loadStorage, loadActiveTab]).then(([loadedConfig, tab]) => {
      config = loadedConfig;
      if (tab) {
        activeTabId = tab.id ?? null;
        const info = extractHostname(tab.url || '');
        activeHostname = info.hostname;
        isSupportedPage = info.supported;
      }
      renderAll();
      refreshCacheStats();
      setSaveStatus('已同步');
    });
  }

  init();
})();
