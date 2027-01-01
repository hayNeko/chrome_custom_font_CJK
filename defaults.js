(() => {
  'use strict';

  const STORAGE_KEY = 'cfopConfig';
  const STYLE_ELEMENT_ID = 'cfop-injected-style';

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
    ].join(', ')
  });

  const FONT_GROUPS = Object.freeze([
    {
      key: 'latin',
      label: '英文 / 拉丁（衬线）',
      shortLabel: '英文 / 拉丁',
      placeholder: '"Baskervville"',
      isCode: false
    },
    {
      key: 'zhSC',
      label: '简体中文（衬线）',
      shortLabel: '简体中文',
      placeholder: '"Source Han Serif SC", "Noto Serif SC"',
      isCode: false
    },
    {
      key: 'zhTC',
      label: '繁体中文 · 台湾（衬线）',
      shortLabel: '繁体中文（台湾）',
      placeholder: '"Source Han Serif TC", "Noto Serif TC"',
      isCode: false
    },
    {
      key: 'zhHK',
      label: '繁体中文 · 香港（衬线）',
      shortLabel: '繁体中文（香港）',
      placeholder: '"Source Han Serif HC", "Source Han Serif HK"',
      isCode: false
    },
    {
      key: 'ja',
      label: '日文（衬线）',
      shortLabel: '日文',
      placeholder: '"Hina Mincho"',
      isCode: false
    },
    {
      key: 'ko',
      label: '韩文（衬线）',
      shortLabel: '韩文',
      placeholder: '"Source Han Serif K", "Noto Serif KR"',
      isCode: false
    },
    {
      key: 'mono',
      label: '等宽 / 代码字体',
      shortLabel: '等宽 / 代码',
      placeholder: '"Cascadia Mono"',
      isCode: true
    }
  ]);

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    takeOverCodeFont: true,
    blocklist: [],
    extraExcludeSelectors: '',
    fonts: Object.freeze({
      latin: Object.freeze({
        family: '"Baskervville"',
        sizeAdjust: 106,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      zhSC: Object.freeze({
        family: '"Source Han Serif SC", "Noto Serif SC", "Noto Serif CJK SC", "思源宋体"',
        sizeAdjust: 100,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      zhTC: Object.freeze({
        family: '"Source Han Serif TC", "Noto Serif TC", "Noto Serif CJK TC", "思源宋體"',
        sizeAdjust: 100,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      zhHK: Object.freeze({
        family: '"Source Han Serif HC", "Source Han Serif HK", "Noto Serif HK", "Noto Serif CJK HK"',
        sizeAdjust: 100,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      ja: Object.freeze({
        family: '"Hina Mincho"',
        sizeAdjust: 104,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      ko: Object.freeze({
        family: '"Source Han Serif K", "Source Han Serif KR", "Noto Serif KR", "Noto Serif CJK KR"',
        sizeAdjust: 100,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      }),
      mono: Object.freeze({
        family: '"Cascadia Mono"',
        sizeAdjust: 100,
        ascentOverride: '',
        descentOverride: '',
        lineGapOverride: ''
      })
    })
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
   * Code & monospace containers protected from serif rules and optionally styled with mono font.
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

  function normalizeDomainEntry(entry) {
    if (typeof entry !== 'string') {
      return '';
    }
    let cleaned = entry.trim().toLowerCase();
    if (!cleaned) {
      return '';
    }
    // Support pasting full URLs into the blocklist
    if (cleaned.includes('://')) {
      try {
        cleaned = new URL(cleaned).hostname.toLowerCase();
      } catch (_err) {
        return '';
      }
    } else {
      // Strip path, query, hash, and port if user typed host/path or host:port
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

  function cloneDefaultConfig() {
    const fonts = {};
    for (const group of FONT_GROUPS) {
      fonts[group.key] = { ...DEFAULT_CONFIG.fonts[group.key] };
    }
    return {
      enabled: DEFAULT_CONFIG.enabled,
      takeOverCodeFont: DEFAULT_CONFIG.takeOverCodeFont,
      blocklist: [...DEFAULT_CONFIG.blocklist],
      extraExcludeSelectors: DEFAULT_CONFIG.extraExcludeSelectors,
      fonts
    };
  }

  function mergeConfig(stored) {
    const base = cloneDefaultConfig();
    if (!stored || typeof stored !== 'object') {
      return base;
    }
    if (typeof stored.enabled === 'boolean') {
      base.enabled = stored.enabled;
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
            family: typeof incoming.family === 'string' ? incoming.family : fallback.family,
            sizeAdjust: clampNumber(incoming.sizeAdjust, 80, 130, fallback.sizeAdjust),
            ascentOverride: normalizeMetricOverride(incoming.ascentOverride),
            descentOverride: normalizeMetricOverride(incoming.descentOverride),
            lineGapOverride: normalizeMetricOverride(incoming.lineGapOverride)
          };
        }
      }
    }
    return base;
  }

  globalThis.CFOP_DEFAULTS = Object.freeze({
    STORAGE_KEY,
    STYLE_ELEMENT_ID,
    UNICODE_RANGES,
    FONT_GROUPS,
    DEFAULT_CONFIG,
    TEXT_TARGET_SELECTORS,
    ICON_EXCLUDE_SELECTORS,
    CODE_CONTAINER_SELECTORS,
    clampNumber,
    normalizeMetricOverride,
    normalizeDomainEntry,
    normalizeBlocklist,
    isHostBlocked,
    cloneDefaultConfig,
    mergeConfig
  });
})();
