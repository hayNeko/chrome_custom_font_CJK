(() => {
  'use strict';

  const STORAGE_KEY = 'cfopConfig';
  const WEB_FONT_CACHE_KEY = 'cfopWebFontCache';
  const STYLE_ELEMENT_ID = 'cfop-injected-style';

  const GENERIC_FALLBACKS = Object.freeze([
    'sans-serif',
    'serif',
    'system-ui',
    'monospace',
    'cursive',
    'fantasy'
  ]);

  const PER_LANG_FALLBACKS = Object.freeze([
    'inherit',
    ...GENERIC_FALLBACKS
  ]);

  /**
   * Unicode ranges for script-level font routing.
   * Deliberately excludes Private Use Area (U+E000-F8FF, U+F0000-FFFFD) and
   * emoji blocks so icon fonts and color emojis pass through untouched.
   */
  const UNICODE_RANGES = Object.freeze({
    latin: [
      'U+0000-00FF',
      'U+0100-024F',
      'U+0259',
      'U+1E00-1EFF',
      'U+2000-206F',
      'U+20A0-20CF',
      'U+2113',
      'U+2C60-2C7F',
      'U+A720-A7FF'
    ].join(', '),
    jaKana: [
      'U+3040-309F',
      'U+30A0-30FF',
      'U+31F0-31FF',
      'U+FF65-FF9F'
    ].join(', '),
    cjkIdeographs: [
      'U+2E80-2EFF',
      'U+2F00-2FDF',
      'U+3000-303F',
      'U+3400-4DBF',
      'U+4E00-9FFF',
      'U+F900-FAFF',
      'U+FF00-FF64',
      'U+FFA0-FFEF',
      'U+20000-2FA1F'
    ].join(', '),
    koHangul: [
      'U+1100-11FF',
      'U+3130-318F',
      'U+A960-A97F',
      'U+AC00-D7AF',
      'U+D7B0-D7FF'
    ].join(', '),
    cyrillic: [
      'U+0400-04FF',
      'U+0500-052F',
      'U+2DE0-2DFF',
      'U+A640-A69F'
    ].join(', '),
    greek: [
      'U+0370-03FF',
      'U+1F00-1FFF'
    ].join(', '),
    arabic: [
      'U+0600-06FF',
      'U+0750-077F',
      'U+08A0-08FF',
      'U+FB50-FDFF',
      'U+FE70-FEFF'
    ].join(', '),
    hebrew: [
      'U+0590-05FF',
      'U+FB1D-FB4F'
    ].join(', '),
    devanagari: [
      'U+0900-097F',
      'U+A8E0-A8FF'
    ].join(', '),
    thai: [
      'U+0E00-0E7F'
    ].join(', '),
    vietnamese: [
      'U+0000-00FF',
      'U+0102-0103',
      'U+0110-0111',
      'U+0128-0129',
      'U+0168-0169',
      'U+01A0-01A1',
      'U+01AF-01B0',
      'U+0300-0301',
      'U+0303',
      'U+0309',
      'U+0323',
      'U+1EA0-1EF9',
      'U+20AB'
    ].join(', ')
  });

  const LANGUAGE_CATEGORIES = Object.freeze([
    { key: 'all', label: '全部' },
    { key: 'enabled', label: '已启用' },
    { key: 'cjk', label: '东亚' },
    { key: 'western', label: '欧美' },
    { key: 'other', label: '中东与南亚' },
    { key: 'code', label: '代码' }
  ]);

  const FONT_GROUPS = Object.freeze([
    {
      key: 'latin',
      label: '英文 / 拉丁',
      shortLabel: '英文 / 拉丁',
      category: 'western',
      placeholder: '"Inter", "Baskervville"',
      sampleText: 'AaBbGgQq0123456789',
      isCode: false
    },
    {
      key: 'zhSC',
      label: '简体中文',
      shortLabel: '简体中文',
      category: 'cjk',
      placeholder: '"Noto Sans SC", "Source Han Serif SC"',
      sampleText: '简体中文测试汉字永',
      isCode: false
    },
    {
      key: 'zhTC',
      label: '繁体中文 · 台湾',
      shortLabel: '繁中（台湾）',
      category: 'cjk',
      placeholder: '"Noto Sans TC", "Source Han Serif TC"',
      sampleText: '繁體中文測試漢字永',
      isCode: false
    },
    {
      key: 'zhHK',
      label: '繁体中文 · 香港',
      shortLabel: '繁中（香港）',
      category: 'cjk',
      placeholder: '"Noto Sans HK", "Source Han Serif HC"',
      sampleText: '繁體中文香港漢字永',
      isCode: false
    },
    {
      key: 'ja',
      label: '日文',
      shortLabel: '日文',
      category: 'cjk',
      placeholder: '"Noto Sans JP", "Hina Mincho"',
      sampleText: 'あいうえおアイウエオ日本語',
      isCode: false
    },
    {
      key: 'ko',
      label: '韩文',
      shortLabel: '韩文',
      category: 'cjk',
      placeholder: '"Noto Sans KR", "Noto Serif KR"',
      sampleText: '가나다라마바사한글테스트',
      isCode: false
    },
    {
      key: 'cyrillic',
      label: '俄文 / 西里尔',
      shortLabel: '俄文 / 西里尔',
      category: 'western',
      placeholder: '"Inter", "PT Serif", "Noto Sans"',
      sampleText: 'АБВГДЕЖЗИЙКЛМНОПРСТУФХ',
      isCode: false
    },
    {
      key: 'greek',
      label: '希腊文',
      shortLabel: '希腊文',
      category: 'western',
      placeholder: '"Noto Sans", "GFS Didot"',
      sampleText: 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ',
      isCode: false
    },
    {
      key: 'vietnamese',
      label: '越南文',
      shortLabel: '越南文',
      category: 'other',
      placeholder: '"Be Vietnam Pro", "Lora"',
      sampleText: 'Tiếng Việt ăâđêôơư ệộự',
      isCode: false
    },
    {
      key: 'arabic',
      label: '阿拉伯文',
      shortLabel: '阿拉伯文',
      category: 'other',
      placeholder: '"Noto Sans Arabic", "Amiri"',
      sampleText: 'العربية اختبار الخط العربي',
      isCode: false
    },
    {
      key: 'hebrew',
      label: '希伯来文',
      shortLabel: '希伯来文',
      category: 'other',
      placeholder: '"Noto Sans Hebrew", "Frank Ruhl Libre"',
      sampleText: 'עברית בדיקת גופן עברי',
      isCode: false
    },
    {
      key: 'devanagari',
      label: '印地文 / 天城文',
      shortLabel: '印地文',
      category: 'other',
      placeholder: '"Noto Sans Devanagari", "Noto Serif Devanagari"',
      sampleText: 'हिन्दी देवनागरी परीक्षण',
      isCode: false
    },
    {
      key: 'thai',
      label: '泰文',
      shortLabel: '泰文',
      category: 'other',
      placeholder: '"Noto Sans Thai", "Sarabun"',
      sampleText: 'ภาษาไทย ทดสอบฟอนต์',
      isCode: false
    },
    {
      key: 'mono',
      label: '等宽 / 代码字体',
      shortLabel: '等宽 / 代码',
      category: 'code',
      placeholder: '"JetBrains Mono", "Cascadia Mono"',
      sampleText: 'const fn = () => 0O1lI; // {}[]',
      isCode: true
    }
  ]);

  /**
   * Known Adobe/localized font names that have exact metric-equivalent Google Fonts families.
   */
  const GOOGLE_FONT_ALIASES = Object.freeze({
    'source han serif sc': 'Noto Serif SC',
    'source han serif cn': 'Noto Serif SC',
    '思源宋体': 'Noto Serif SC',
    '思源宋体 cn': 'Noto Serif SC',
    'noto serif cjk sc': 'Noto Serif SC',
    'source han serif tc': 'Noto Serif TC',
    '思源宋體': 'Noto Serif TC',
    'noto serif cjk tc': 'Noto Serif TC',
    'source han serif hc': 'Noto Serif HK',
    'source han serif hk': 'Noto Serif HK',
    'noto serif cjk hk': 'Noto Serif HK',
    'source han serif k': 'Noto Serif KR',
    'source han serif kr': 'Noto Serif KR',
    'noto serif cjk kr': 'Noto Serif KR',
    'source han serif jp': 'Noto Serif JP',
    'noto serif cjk jp': 'Noto Serif JP',
    'source han sans sc': 'Noto Sans SC',
    'source han sans cn': 'Noto Sans SC',
    '思源黑体': 'Noto Sans SC',
    'noto sans cjk sc': 'Noto Sans SC',
    'source han sans tc': 'Noto Sans TC',
    '思源黑體': 'Noto Sans TC',
    'noto sans cjk tc': 'Noto Sans TC',
    'source han sans hc': 'Noto Sans HK',
    'source han sans hk': 'Noto Sans HK',
    'noto sans cjk hk': 'Noto Sans HK',
    'source han sans k': 'Noto Sans KR',
    'source han sans kr': 'Noto Sans KR',
    'noto sans cjk kr': 'Noto Sans KR',
    'source han sans jp': 'Noto Sans JP',
    'noto sans cjk jp': 'Noto Sans JP'
  });

  function makeFontEntry(family, options = {}) {
    return Object.freeze({
      enabled: options.enabled !== undefined ? Boolean(options.enabled) : true,
      family,
      webFontUrl: options.webFontUrl || '',
      fallback: options.fallback || 'inherit',
      sizeAdjust: options.sizeAdjust !== undefined ? options.sizeAdjust : 100,
      ascentOverride: options.ascentOverride || '',
      descentOverride: options.descentOverride || '',
      lineGapOverride: options.lineGapOverride || ''
    });
  }

  const FONT_PRESETS = Object.freeze({
    sans: Object.freeze({
      id: 'sans',
      label: '无衬线现代',
      fallbackFamily: 'sans-serif',
      fonts: Object.freeze({
        latin: makeFontEntry('"Inter", "Segoe UI"'),
        zhSC: makeFontEntry('"Noto Sans SC", "Source Han Sans SC", "PingFang SC"'),
        zhTC: makeFontEntry('"Noto Sans TC", "Source Han Sans TC", "PingFang TC"'),
        zhHK: makeFontEntry('"Noto Sans HK", "Source Han Sans HC", "PingFang HK"'),
        ja: makeFontEntry('"Noto Sans JP", "Hiragino Sans"'),
        ko: makeFontEntry('"Noto Sans KR", "Apple SD Gothic Neo"'),
        cyrillic: makeFontEntry('"Inter", "Noto Sans"'),
        greek: makeFontEntry('"Inter", "Noto Sans"'),
        vietnamese: makeFontEntry('"Be Vietnam Pro", "Noto Sans"'),
        arabic: makeFontEntry('"Noto Sans Arabic", "Cairo"'),
        hebrew: makeFontEntry('"Noto Sans Hebrew", "Heebo"'),
        devanagari: makeFontEntry('"Noto Sans Devanagari"'),
        thai: makeFontEntry('"Noto Sans Thai"'),
        mono: makeFontEntry('"JetBrains Mono", "Cascadia Mono"', { fallback: 'monospace' })
      })
    }),
    serif: Object.freeze({
      id: 'serif',
      label: '衬线经典',
      fallbackFamily: 'serif',
      fonts: Object.freeze({
        latin: makeFontEntry('"Baskervville"', { sizeAdjust: 106 }),
        zhSC: makeFontEntry('"Source Han Serif SC", "Noto Serif SC", "Noto Serif CJK SC", "思源宋体"'),
        zhTC: makeFontEntry('"Source Han Serif TC", "Noto Serif TC", "Noto Serif CJK TC", "思源宋體"'),
        zhHK: makeFontEntry('"Source Han Serif HC", "Source Han Serif HK", "Noto Serif HK", "Noto Serif CJK HK"'),
        ja: makeFontEntry('"Hina Mincho"', { sizeAdjust: 104 }),
        ko: makeFontEntry('"Source Han Serif K", "Source Han Serif KR", "Noto Serif KR", "Noto Serif CJK KR"'),
        cyrillic: makeFontEntry('"PT Serif", "Noto Serif"'),
        greek: makeFontEntry('"GFS Didot", "Noto Serif"'),
        vietnamese: makeFontEntry('"Lora", "Noto Serif"'),
        arabic: makeFontEntry('"Amiri", "Noto Naskh Arabic"'),
        hebrew: makeFontEntry('"Frank Ruhl Libre", "Noto Serif Hebrew"'),
        devanagari: makeFontEntry('"Noto Serif Devanagari"'),
        thai: makeFontEntry('"Noto Serif Thai"'),
        mono: makeFontEntry('"Cascadia Mono", "JetBrains Mono"', { fallback: 'monospace' })
      })
    }),
    humanist: Object.freeze({
      id: 'humanist',
      label: '人文楷体',
      fallbackFamily: 'serif',
      fonts: Object.freeze({
        latin: makeFontEntry('"Lora", "Georgia"'),
        zhSC: makeFontEntry('"LXGW WenKai", "Klee One", "Kaiti SC", "KaiTi"'),
        zhTC: makeFontEntry('"LXGW WenKai TC", "Klee One", "BiauKai"'),
        zhHK: makeFontEntry('"LXGW WenKai TC", "Noto Serif HK"'),
        ja: makeFontEntry('"Klee One", "YuMincho"'),
        ko: makeFontEntry('"Gowun Batang", "Noto Serif KR"'),
        cyrillic: makeFontEntry('"Lora", "PT Serif"'),
        greek: makeFontEntry('"Noto Serif"'),
        vietnamese: makeFontEntry('"Lora"'),
        arabic: makeFontEntry('"Amiri"'),
        hebrew: makeFontEntry('"Frank Ruhl Libre"'),
        devanagari: makeFontEntry('"Noto Serif Devanagari"'),
        thai: makeFontEntry('"Sarabun"'),
        mono: makeFontEntry('"Fira Code", "Cascadia Mono"', { fallback: 'monospace' })
      })
    })
  });

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    autoFetchWebFont: true,
    forceOverride: false,
    fallbackFamily: FONT_PRESETS.sans.fallbackFamily,
    takeOverCodeFont: true,
    blocklist: [],
    extraExcludeSelectors: '',
    fonts: FONT_PRESETS.sans.fonts
  });

  /**
   * Targeted typography & layout text elements (avoids brute-force `*` override).
   * Intentionally excludes `i`, `code`, `pre`, `kbd`, `samp`, `tt`, `svg`, `math`.
   */
  const TEXT_TARGET_SELECTORS = Object.freeze([
    'html',
    'body',
    'p',
    'div',
    'span',
    'a',
    'li',
    'ul',
    'ol',
    'dl',
    'dt',
    'dd',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'article',
    'section',
    'main',
    'aside',
    'nav',
    'header',
    'footer',
    'blockquote',
    'figcaption',
    'figure',
    'caption',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'label',
    'button',
    'input',
    'textarea',
    'select',
    'option',
    'summary',
    'details',
    'strong',
    'b',
    'em',
    'small',
    'mark',
    'del',
    'ins',
    'sub',
    'sup',
    'q',
    'cite',
    'abbr',
    'address',
    'time',
    'legend',
    'fieldset',
    'font'
  ]);

  /**
   * Icon fonts and math/formula containers that must never have their font-family altered.
   */
  const ICON_EXCLUDE_SELECTORS = Object.freeze([
    'i',
    '[class*="icon"]',
    '[class*="fa-"]',
    '.fa',
    '.fa *',
    '.fas',
    '.fas *',
    '.far',
    '.far *',
    '.fab',
    '.fab *',
    '.fal',
    '.fal *',
    '.fad',
    '.fad *',
    '.fa-solid',
    '.fa-regular',
    '.fa-brands',
    '.material-icons',
    '.material-icons *',
    '.material-icons-outlined',
    '.material-icons-round',
    '.material-icons-sharp',
    '.material-symbols-outlined',
    '.material-symbols-outlined *',
    '.material-symbols-rounded',
    '.material-symbols-sharp',
    '.codicon',
    '.codicon *',
    '.octicon',
    '.octicon *',
    '.glyphicon',
    '.glyphicon *',
    '[data-icon]',
    '[data-icon] *',
    '.iconfont',
    '.katex',
    '.katex *',
    '.MathJax',
    '.MathJax *',
    'mjx-container',
    'mjx-container *'
  ]);

  /**
   * Code & monospace containers protected from body font rules and optionally styled with mono font.
   */
  const CODE_CONTAINER_SELECTORS = Object.freeze([
    'code',
    'pre',
    'kbd',
    'samp',
    'tt',
    '.CodeMirror',
    '.cm-editor',
    '.monaco-editor',
    '.blob-code',
    '.blob-code-inner',
    '.react-code-text',
    '.react-code-lines',
    '.react-file-line'
  ]);

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function normalizeMetricOverride(value) {
    if (value === null || value === undefined) {
      return '';
    }
    const raw = String(value).trim();
    if (!raw) {
      return '';
    }
    if (raw.toLowerCase() === 'normal') {
      return 'normal';
    }
    const cleaned = raw.endsWith('%') ? raw.slice(0, -1).trim() : raw;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 300) {
      return '';
    }
    return String(num);
  }

  function normalizeFallbackFamily(value, allowInherit = false, fallback = 'sans-serif') {
    if (typeof value !== 'string') {
      return fallback;
    }
    const cleaned = value.trim().toLowerCase();
    const allowed = allowInherit ? PER_LANG_FALLBACKS : GENERIC_FALLBACKS;
    return allowed.includes(cleaned) ? cleaned : fallback;
  }

  function normalizeWebFontUrl(value) {
    if (typeof value !== 'string') {
      return '';
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch (_err) {
      return '';
    }
    return '';
  }

  function normalizeDomainEntry(entry) {
    if (typeof entry !== 'string') {
      return '';
    }
    let cleaned = entry.trim().toLowerCase();
    if (!cleaned) {
      return '';
    }
    if (cleaned.includes('://')) {
      try {
        cleaned = new URL(cleaned).hostname.toLowerCase();
      } catch (_err) {
        return '';
      }
    } else {
      cleaned = cleaned.split(/[/?#]/)[0];
      cleaned = cleaned.replace(/:\d+$/, '');
    }
    cleaned = cleaned.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
    return cleaned;
  }

  function normalizeBlocklist(rawList) {
    const items = Array.isArray(rawList)
      ? rawList
      : typeof rawList === 'string'
        ? rawList.split(/[\n,;]+/)
        : [];
    const seen = new Set();
    const result = [];
    for (const item of items) {
      const normalized = normalizeDomainEntry(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
    return result;
  }

  function isHostBlocked(hostname, blocklist) {
    if (!hostname || !Array.isArray(blocklist) || blocklist.length === 0) {
      return false;
    }
    const host = hostname.trim().toLowerCase();
    if (!host) {
      return false;
    }
    for (const rawEntry of blocklist) {
      const entry = normalizeDomainEntry(rawEntry);
      if (!entry) {
        continue;
      }
      if (host === entry || host.endsWith('.' + entry)) {
        return true;
      }
    }
    return false;
  }

  function clonePresetConfig(presetId, currentConfig) {
    const preset = FONT_PRESETS[presetId] || FONT_PRESETS.sans;
    const fonts = {};
    for (const group of FONT_GROUPS) {
      const src = preset.fonts[group.key] || DEFAULT_CONFIG.fonts[group.key];
      fonts[group.key] = { ...src };
    }
    return {
      enabled: currentConfig ? Boolean(currentConfig.enabled) : DEFAULT_CONFIG.enabled,
      autoFetchWebFont: currentConfig && typeof currentConfig.autoFetchWebFont === 'boolean'
        ? currentConfig.autoFetchWebFont
        : DEFAULT_CONFIG.autoFetchWebFont,
      forceOverride: currentConfig && typeof currentConfig.forceOverride === 'boolean'
        ? currentConfig.forceOverride
        : DEFAULT_CONFIG.forceOverride,
      fallbackFamily: preset.fallbackFamily,
      takeOverCodeFont: fonts.mono.enabled,
      blocklist: currentConfig && Array.isArray(currentConfig.blocklist)
        ? [...currentConfig.blocklist]
        : [...DEFAULT_CONFIG.blocklist],
      extraExcludeSelectors: currentConfig && typeof currentConfig.extraExcludeSelectors === 'string'
        ? currentConfig.extraExcludeSelectors
        : DEFAULT_CONFIG.extraExcludeSelectors,
      fonts
    };
  }

  function cloneDefaultConfig() {
    return clonePresetConfig('sans', null);
  }

  function mergeConfig(stored) {
    const base = cloneDefaultConfig();
    if (!stored || typeof stored !== 'object') {
      return base;
    }
    if (typeof stored.enabled === 'boolean') {
      base.enabled = stored.enabled;
    }
    if (typeof stored.autoFetchWebFont === 'boolean') {
      base.autoFetchWebFont = stored.autoFetchWebFont;
    }
    if (typeof stored.forceOverride === 'boolean') {
      base.forceOverride = stored.forceOverride;
    }
    if (typeof stored.fallbackFamily === 'string') {
      base.fallbackFamily = normalizeFallbackFamily(stored.fallbackFamily, false, base.fallbackFamily);
    }
    if (typeof stored.takeOverCodeFont === 'boolean') {
      base.takeOverCodeFont = stored.takeOverCodeFont;
    }
    if (stored.blocklist !== undefined) {
      base.blocklist = normalizeBlocklist(stored.blocklist);
    }
    if (typeof stored.extraExcludeSelectors === 'string') {
      base.extraExcludeSelectors = stored.extraExcludeSelectors;
    }
    if (stored.fonts && typeof stored.fonts === 'object') {
      for (const group of FONT_GROUPS) {
        const incoming = stored.fonts[group.key];
        const fallback = DEFAULT_CONFIG.fonts[group.key];
        if (incoming && typeof incoming === 'object') {
          base.fonts[group.key] = {
            enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : fallback.enabled,
            family: typeof incoming.family === 'string' ? incoming.family : fallback.family,
            webFontUrl: typeof incoming.webFontUrl === 'string'
              ? normalizeWebFontUrl(incoming.webFontUrl)
              : fallback.webFontUrl,
            fallback: normalizeFallbackFamily(incoming.fallback, true, fallback.fallback),
            sizeAdjust: clampNumber(incoming.sizeAdjust, 80, 130, fallback.sizeAdjust),
            ascentOverride: normalizeMetricOverride(incoming.ascentOverride),
            descentOverride: normalizeMetricOverride(incoming.descentOverride),
            lineGapOverride: normalizeMetricOverride(incoming.lineGapOverride)
          };
        }
      }
      // Keep legacy takeOverCodeFont and fonts.mono.enabled synchronized
      const monoIncoming = stored.fonts.mono;
      if (monoIncoming && typeof monoIncoming.enabled === 'boolean') {
        base.takeOverCodeFont = monoIncoming.enabled;
      } else if (typeof stored.takeOverCodeFont === 'boolean') {
        base.fonts.mono.enabled = stored.takeOverCodeFont;
      }
    } else if (typeof stored.takeOverCodeFont === 'boolean') {
      base.fonts.mono.enabled = stored.takeOverCodeFont;
    }
    return base;
  }

  globalThis.CFOP_DEFAULTS = Object.freeze({
    STORAGE_KEY,
    WEB_FONT_CACHE_KEY,
    STYLE_ELEMENT_ID,
    GENERIC_FALLBACKS,
    PER_LANG_FALLBACKS,
    UNICODE_RANGES,
    LANGUAGE_CATEGORIES,
    FONT_GROUPS,
    GOOGLE_FONT_ALIASES,
    FONT_PRESETS,
    DEFAULT_CONFIG,
    TEXT_TARGET_SELECTORS,
    ICON_EXCLUDE_SELECTORS,
    CODE_CONTAINER_SELECTORS,
    clampNumber,
    normalizeMetricOverride,
    normalizeFallbackFamily,
    normalizeWebFontUrl,
    normalizeDomainEntry,
    normalizeBlocklist,
    isHostBlocked,
    clonePresetConfig,
    cloneDefaultConfig,
    mergeConfig
  });
})();
