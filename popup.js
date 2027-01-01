(() => {
  'use strict';

  const {
    STORAGE_KEY,
    FONT_GROUPS,
    clampNumber,
    normalizeMetricOverride,
    normalizeBlocklist,
    isHostBlocked,
    cloneDefaultConfig,
    mergeConfig
  } = globalThis.CFOP_DEFAULTS;
  const { parseExtraExcludeSelectors } = globalThis.CFOP_ENGINE;

  const elements = {
    globalEnabled: document.getElementById('globalEnabled'),
    statusBadge: document.getElementById('statusBadge'),
    mainContent: document.getElementById('mainContent'),
    currentHost: document.getElementById('currentHost'),
    toggleSiteBtn: document.getElementById('toggleSiteBtn'),
    fontList: document.getElementById('fontList'),
    blocklistCount: document.getElementById('blocklistCount'),
    blocklistInput: document.getElementById('blocklistInput'),
    extraExcludeInput: document.getElementById('extraExcludeInput'),
    selectorWarning: document.getElementById('selectorWarning'),
    metricsList: document.getElementById('metricsList'),
    resetBtn: document.getElementById('resetBtn'),
    saveIndicator: document.getElementById('saveIndicator')
  };

  let config = cloneDefaultConfig();
  let activeTabId = null;
  let activeHostname = '';
  let isSupportedPage = false;
  let saveTimer = null;
  let resetConfirmTimer = null;
  let awaitingResetConfirm = false;

  function setSaveStatus(text) {
    elements.saveIndicator.textContent = text;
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
          // Ignore errors when the tab has no content script (e.g., restricted pages or before reload)
          void chrome.runtime.lastError;
        }
      );
    } catch (_err) {
      // Ignore messaging failures gracefully
    }
  }

  function persistConfig(immediate = false) {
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

  function buildFontRows() {
    elements.fontList.textContent = '';

    for (const group of FONT_GROUPS) {
      const fontCfg = config.fonts[group.key];
      const item = document.createElement('div');
      item.className = 'font-item';
      item.dataset.fontKey = group.key;

      if (group.isCode && !config.takeOverCodeFont) {
        item.classList.add('is-dimmed');
      }

      const head = document.createElement('div');
      head.className = 'font-item-head';

      const title = document.createElement('span');
      title.className = 'font-item-title';
      title.textContent = group.label;
      head.appendChild(title);

      if (group.isCode) {
        const rightWrap = document.createElement('div');
        rightWrap.className = 'code-toggle-wrap';

        const toggleText = document.createElement('span');
        toggleText.textContent = '接管代码块字体';

        const switchLabel = document.createElement('label');
        switchLabel.className = 'switch switch-sm';
        switchLabel.title = '开启或关闭接管代码块等宽字体';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = 'takeOverCodeFont';
        checkbox.checked = config.takeOverCodeFont;
        checkbox.addEventListener('change', () => {
          config.takeOverCodeFont = checkbox.checked;
          item.classList.toggle('is-dimmed', !config.takeOverCodeFont);
          persistConfig(true);
        });

        const track = document.createElement('span');
        track.className = 'switch-track';

        switchLabel.appendChild(checkbox);
        switchLabel.appendChild(track);
        rightWrap.appendChild(toggleText);
        rightWrap.appendChild(switchLabel);
        head.appendChild(rightWrap);
      } else {
        const sizeBadge = document.createElement('span');
        sizeBadge.className = 'size-value';
        sizeBadge.id = `size-badge-${group.key}`;
        sizeBadge.textContent = `${fontCfg.sizeAdjust}%`;
        head.appendChild(sizeBadge);
      }

      const controls = document.createElement('div');
      controls.className = 'font-controls';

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
        persistConfig(false);
      });
      familyInput.addEventListener('change', () => {
        config.fonts[group.key].family = familyInput.value.trim();
        familyInput.value = config.fonts[group.key].family;
        persistConfig(true);
      });

      const sliderRow = document.createElement('div');
      sliderRow.className = 'slider-row';

      const sliderLabel = document.createElement('span');
      sliderLabel.className = 'slider-label';
      sliderLabel.textContent = '缩放';

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'slider';
      slider.id = `size-${group.key}`;
      slider.min = '80';
      slider.max = '130';
      slider.step = '1';
      slider.value = String(fontCfg.sizeAdjust);
      slider.setAttribute('aria-label', `${group.label} size-adjust 百分比`);

      const inlineBadge = group.isCode ? document.createElement('span') : null;
      if (inlineBadge) {
        inlineBadge.className = 'size-value';
        inlineBadge.id = `size-badge-${group.key}`;
        inlineBadge.textContent = `${fontCfg.sizeAdjust}%`;
      }

      slider.addEventListener('input', () => {
        const val = clampNumber(slider.value, 80, 130, 100);
        config.fonts[group.key].sizeAdjust = val;
        const badgeEl = document.getElementById(`size-badge-${group.key}`);
        if (badgeEl) {
          badgeEl.textContent = `${val}%`;
        }
        persistConfig(false);
      });
      slider.addEventListener('change', () => {
        persistConfig(true);
      });

      sliderRow.appendChild(sliderLabel);
      sliderRow.appendChild(slider);
      if (inlineBadge) {
        sliderRow.appendChild(inlineBadge);
      }

      controls.appendChild(familyInput);
      controls.appendChild(sliderRow);

      item.appendChild(head);
      item.appendChild(controls);
      elements.fontList.appendChild(item);
    }
  }

  function buildMetricsRows() {
    elements.metricsList.textContent = '';

    const fields = [
      { prop: 'ascentOverride', label: 'ascent-override' },
      { prop: 'descentOverride', label: 'descent-override' },
      { prop: 'lineGapOverride', label: 'line-gap-override' }
    ];

    for (const group of FONT_GROUPS) {
      const fontCfg = config.fonts[group.key];
      const row = document.createElement('div');
      row.className = 'metric-row';

      const langLabel = document.createElement('span');
      langLabel.className = 'metric-lang';
      langLabel.textContent = group.shortLabel;
      langLabel.title = group.label;
      row.appendChild(langLabel);

      for (const field of fields) {
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.className = 'input mono-input metric-input';
        input.id = `metric-${group.key}-${field.prop}`;
        input.placeholder = '自动';
        input.value = fontCfg[field.prop] || '';
        input.setAttribute('aria-label', `${group.shortLabel} ${field.label}`);

        input.addEventListener('input', () => {
          config.fonts[group.key][field.prop] = normalizeMetricOverride(input.value);
          persistConfig(false);
        });
        input.addEventListener('change', () => {
          const normalized = normalizeMetricOverride(input.value);
          config.fonts[group.key][field.prop] = normalized;
          input.value = normalized;
          persistConfig(true);
        });

        row.appendChild(input);
      }

      elements.metricsList.appendChild(row);
    }
  }

  function renderAll() {
    elements.globalEnabled.checked = config.enabled;
    elements.blocklistInput.value = config.blocklist.join('\n');
    elements.extraExcludeInput.value = config.extraExcludeSelectors;
    buildFontRows();
    buildMetricsRows();
    updateSelectorWarning(config.extraExcludeSelectors);
    updateStatusUI();
  }

  function bindStaticEvents() {
    elements.globalEnabled.addEventListener('change', () => {
      config.enabled = elements.globalEnabled.checked;
      updateStatusUI();
      persistConfig(true);
    });

    elements.toggleSiteBtn.addEventListener('click', () => {
      if (!activeHostname || !isSupportedPage || activeHostname === '本地文件 (file://)') {
        return;
      }
      const currentlyBlocked = isHostBlocked(activeHostname, config.blocklist);
      if (currentlyBlocked) {
        // Remove any blocklist entries that match this hostname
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
        if (chrome.runtime && chrome.runtime.lastError || !tabs || tabs.length === 0) {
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
      setSaveStatus('已同步');
    });
  }

  init();
})();
