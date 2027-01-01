(() => {
  'use strict';

  const {
    UNICODE_RANGES,
    TEXT_TARGET_SELECTORS,
    ICON_EXCLUDE_SELECTORS,
    CODE_CONTAINER_SELECTORS,
    normalizeMetricOverride,
    normalizeWebFontUrl,
    mergeConfig
  } = globalThis.CFOP_DEFAULTS;

  /**
   * Parse a comma-separated font list into clean, unquoted local font names.
   */
  function parseFontNames(familyString) {
    if (typeof familyString !== 'string' || !familyString.trim()) {
      return [];
    }
    const parts = [];
    let current = '';
    let quote = null;

    for (let i = 0; i < familyString.length; i += 1) {
      const ch = familyString[i];
      if (quote) {
        if (ch === '\\' && i + 1 < familyString.length) {
          current += familyString[i + 1];
          i += 1;
        } else if (ch === quote) {
          quote = null;
        } else {
          current += ch;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ',') {
        const trimmed = current.trim();
        if (trimmed) {
          parts.push(trimmed);
        }
        current = '';
      } else {
        current += ch;
      }
    }
    const last = current.trim();
    if (last) {
      parts.push(last);
    }

    const seen = new Set();
    const unique = [];
    for (const name of parts) {
      const clean = name.replace(/[\r\n\0]/g, '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        unique.push(clean);
      }
    }
    return unique;
  }

  function escapeCssString(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function inferFontFormat(url) {
    const clean = String(url || '').split(/[?#]/)[0].toLowerCase();
    if (clean.endsWith('.woff2')) return 'woff2';
    if (clean.endsWith('.woff')) return 'woff';
    if (clean.endsWith('.ttf')) return 'truetype';
    if (clean.endsWith('.otf')) return 'opentype';
    return '';
  }

  /**
   * Parse CSS unicode-range string into sorted, merged [start, end] integer intervals.
   */
  function parseUnicodeRangeIntervals(rangeStr) {
    if (typeof rangeStr !== 'string' || !rangeStr.trim()) {
      return [];
    }
    const intervals = [];
    const tokens = rangeStr.split(',');
    for (const rawToken of tokens) {
      const token = rawToken.trim().toUpperCase();
      if (!token.startsWith('U+')) {
        continue;
      }
      const body = token.slice(2);
      if (body.includes('-')) {
        const [startHex, endHex] = body.split('-');
        const start = parseInt(startHex, 16);
        const end = parseInt(endHex, 16);
        if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
          intervals.push([start, end]);
        }
      } else if (body.includes('?')) {
        const start = parseInt(body.replace(/\?/g, '0'), 16);
        const end = parseInt(body.replace(/\?/g, 'F'), 16);
        if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
          intervals.push([start, end]);
        }
      } else {
        const point = parseInt(body, 16);
        if (Number.isFinite(point)) {
          intervals.push([point, point]);
        }
      }
    }

    if (intervals.length <= 1) {
      return intervals;
    }

    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [intervals[0]];
    for (let i = 1; i < intervals.length; i += 1) {
      const prev = merged[merged.length - 1];
      const curr = intervals[i];
      if (curr[0] <= prev[1] + 1) {
        prev[1] = Math.max(prev[1], curr[1]);
      } else {
        merged.push(curr);
      }
    }
    return merged;
  }

  function formatUnicodeIntervals(intervals) {
    return intervals
      .map(([start, end]) => {
        const s = start.toString(16).toUpperCase().padStart(4, '0');
        if (start === end) {
          return `U+${s}`;
        }
        const e = end.toString(16).toUpperCase().padStart(4, '0');
        return `U+${s}-${e}`;
      })
      .join(', ');
  }

  /**
   * Intersect two CSS unicode-range strings so fetched web font slices stay strictly
   * within the target script's Unicode range (never leaking into other scripts or PUA/emoji).
   */
  function intersectUnicodeRanges(rangeA, rangeB) {
    if (!rangeA) return rangeB || '';
    if (!rangeB) return rangeA || '';

    const a = parseUnicodeRangeIntervals(rangeA);
    const b = parseUnicodeRangeIntervals(rangeB);
    if (a.length === 0 || b.length === 0) {
      return '';
    }

    const result = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      const start = Math.max(a[i][0], b[j][0]);
      const end = Math.min(a[i][1], b[j][1]);
      if (start <= end) {
        result.push([start, end]);
      }
      if (a[i][1] < b[j][1]) {
        i += 1;
      } else {
        j += 1;
      }
    }

    return formatUnicodeIntervals(result);
  }

  function buildLocalSrcList(names, variant) {
    const candidates = [];
    const seen = new Set();

    const add = (candidate) => {
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(`local("${escapeCssString(candidate)}")`);
      }
    };

    for (const name of names) {
      if (variant === 'normal') {
        add(name);
        if (!/\b(regular|book|roman|medium|light|bold|italic)\b/i.test(name)) {
          add(`${name} Regular`);
        }
      } else if (variant === 'bold') {
        add(`${name} Bold`);
        add(`${name} SemiBold`);
        add(`${name}-Bold`);
      } else if (variant === 'italic') {
        add(`${name} Italic`);
        add(`${name}-Italic`);
      } else if (variant === 'bold-italic') {
        add(`${name} Bold Italic`);
        add(`${name}-BoldItalic`);
      }
    }

    return candidates.join(', ');
  }

  function buildMetricDeclarations(fontCfg) {
    const lines = [];
    const sizeAdjust = Number(fontCfg.sizeAdjust);
    if (Number.isFinite(sizeAdjust) && sizeAdjust >= 50 && sizeAdjust <= 200) {
      lines.push(`  size-adjust: ${Math.round(sizeAdjust)}%;`);
    }

    const metrics = [
      ['ascent-override', fontCfg.ascentOverride],
      ['descent-override', fontCfg.descentOverride],
      ['line-gap-override', fontCfg.lineGapOverride]
    ];

    for (const [prop, rawVal] of metrics) {
      const normalized = normalizeMetricOverride(rawVal);
      if (!normalized) {
        continue;
      }
      if (normalized === 'normal') {
        lines.push(`  ${prop}: normal;`);
      } else {
        lines.push(`  ${prop}: ${normalized}%;`);
      }
    }

    return lines;
  }

  /**
   * Build local @font-face declarations for a virtual font family.
   */
  function buildLocalFontFaceGroup(virtualFamily, fontCfg, unicodeRange) {
    const names = parseFontNames(fontCfg.family);
    if (names.length === 0) {
      return '';
    }

    const metricLines = buildMetricDeclarations(fontCfg);
    const rangeLine = unicodeRange ? `  unicode-range: ${unicodeRange};` : '';

    const variants = [
      { key: 'normal', weight: '400', style: 'normal' },
      { key: 'bold', weight: '700', style: 'normal' },
      { key: 'italic', weight: '400', style: 'italic' },
      { key: 'bold-italic', weight: '700', style: 'italic' }
    ];

    const blocks = [];
    for (const v of variants) {
      const srcList = buildLocalSrcList(names, v.key);
      if (!srcList) {
        continue;
      }
      const lines = [
        '@font-face {',
        `  font-family: "${virtualFamily}";`,
        `  src: ${srcList};`,
        `  font-weight: ${v.weight};`,
        `  font-style: ${v.style};`
      ];
      if (rangeLine) {
        lines.push(rangeLine);
      }
      lines.push(...metricLines);
      lines.push('}');
      blocks.push(lines.join('\n'));
    }

    return blocks.join('\n');
  }

  /**
   * Build network-fetched @font-face declarations for a virtual web font family.
   */
  function buildWebFontFaceGroup(virtualFamily, fontCfg, unicodeRange, webFaces) {
    let faces = Array.isArray(webFaces) ? webFaces : [];

    // Support direct font file URL even if background resolution wasn't run
    if (faces.length === 0 && fontCfg.webFontUrl) {
      const directUrl = normalizeWebFontUrl(fontCfg.webFontUrl);
      const format = inferFontFormat(directUrl);
      if (directUrl && format) {
        faces = [
          {
            srcUrl: directUrl,
            format,
            weight: '100 900',
            style: 'normal',
            unicodeRange: ''
          }
        ];
      }
    }

    if (faces.length === 0) {
      return '';
    }

    const metricLines = buildMetricDeclarations(fontCfg);
    const blocks = [];

    for (const face of faces) {
      if (!face || !face.srcUrl) {
        continue;
      }
      const effectiveRange = unicodeRange
        ? face.unicodeRange
          ? intersectUnicodeRanges(face.unicodeRange, unicodeRange)
          : unicodeRange
        : face.unicodeRange || '';

      // If target script requires a unicodeRange and this slice has zero overlap, skip it
      if (unicodeRange && face.unicodeRange && !effectiveRange) {
        continue;
      }

      const safeUrl = escapeCssString(face.srcUrl);
      const formatPart = face.format ? ` format("${escapeCssString(face.format)}")` : '';
      const weight = face.weight || '400';
      const style = face.style || 'normal';

      const lines = [
        '@font-face {',
        `  font-family: "${virtualFamily}";`,
        `  src: url("${safeUrl}")${formatPart};`,
        `  font-weight: ${weight};`,
        `  font-style: ${style};`,
        '  font-display: swap;'
      ];
      if (effectiveRange) {
        lines.push(`  unicode-range: ${effectiveRange};`);
      }
      lines.push(...metricLines);
      lines.push('}');
      blocks.push(lines.join('\n'));
    }

    return blocks.join('\n');
  }

  /**
   * Split comma-separated selectors while respecting brackets/parentheses/quotes.
   */
  function splitSelectorList(raw) {
    if (typeof raw !== 'string' || !raw.trim()) {
      return [];
    }
    const items = [];
    let current = '';
    let depthParen = 0;
    let depthBracket = 0;
    let quote = null;

    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (quote) {
        if (ch === '\\' && i + 1 < raw.length) {
          current += ch + raw[i + 1];
          i += 1;
        } else {
          if (ch === quote) {
            quote = null;
          }
          current += ch;
        }
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
      } else if (ch === '(') {
        depthParen += 1;
        current += ch;
      } else if (ch === ')') {
        depthParen = Math.max(0, depthParen - 1);
        current += ch;
      } else if (ch === '[') {
        depthBracket += 1;
        current += ch;
      } else if (ch === ']') {
        depthBracket = Math.max(0, depthBracket - 1);
        current += ch;
      } else if ((ch === ',' || ch === '\n') && depthParen === 0 && depthBracket === 0) {
        const trimmed = current.trim();
        if (trimmed) {
          items.push(trimmed);
        }
        current = '';
      } else {
        current += ch;
      }
    }

    const tail = current.trim();
    if (tail) {
      if (depthParen > 0 || depthBracket > 0 || quote) {
        for (const piece of tail.split(/[,\n]+/)) {
          const cleaned = piece.trim();
          if (cleaned) {
            items.push(cleaned);
          }
        }
      } else {
        items.push(tail);
      }
    }
    return items;
  }

  function isValidCssSelector(selector) {
    if (!selector || /[{}]/.test(selector)) {
      return false;
    }
    const wrapped = `:not(${selector})`;
    try {
      if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
        return CSS.supports(`selector(${wrapped})`);
      }
    } catch (_err) {
      // Fallback below
    }
    try {
      if (typeof document !== 'undefined') {
        document.createDocumentFragment().querySelector(wrapped);
        return true;
      }
    } catch (_err) {
      return false;
    }
    return false;
  }

  /**
   * Parse and validate user-provided extra exclude selectors.
   * Returns { valid: string[], invalid: string[] }.
   */
  function parseExtraExcludeSelectors(raw) {
    const candidates = splitSelectorList(raw);
    const valid = [];
    const invalid = [];
    const seen = new Set();

    for (const sel of candidates) {
      if (seen.has(sel)) {
        continue;
      }
      seen.add(sel);
      if (isValidCssSelector(sel)) {
        valid.push(sel);
      } else {
        invalid.push(sel);
      }
    }

    return { valid, invalid };
  }

  function buildCodeExcludeSelectors() {
    const list = [];
    for (const sel of CODE_CONTAINER_SELECTORS) {
      list.push(sel);
      list.push(`${sel} *`);
    }
    return list;
  }

  function resolveFallbackKeyword(fontCfg, globalFallback) {
    if (fontCfg && fontCfg.fallback && fontCfg.fallback !== 'inherit') {
      return fontCfg.fallback;
    }
    return globalFallback || 'sans-serif';
  }

  function buildFontStack(virtualFamilies, fallbackKeyword) {
    const list = [];
    for (const item of virtualFamilies) {
      if (Array.isArray(item)) {
        for (const sub of item) {
          if (sub) list.push(`"${sub}"`);
        }
      } else if (item) {
        list.push(`"${item}"`);
      }
    }
    list.push(fallbackKeyword);
    if (fallbackKeyword !== 'monospace') {
      list.push('"Apple Color Emoji"', '"Segoe UI Emoji"', '"Segoe UI Symbol"', '"Noto Color Emoji"');
    }
    return list.join(', ');
  }

  /**
   * Generate the complete stylesheet for the current configuration and optional resolved web fonts.
   */
  function generateCss(rawConfig, resolvedWebFonts = {}) {
    const config = mergeConfig(rawConfig);
    if (!config.enabled) {
      return '';
    }

    const { fonts } = config;
    const webMap = resolvedWebFonts && typeof resolvedWebFonts === 'object' ? resolvedWebFonts : {};
    const sections = [];

    const pair = (baseName, hasLocal, hasWeb) => {
      const out = [];
      if (hasLocal) out.push(baseName);
      if (hasWeb) out.push(`${baseName}_web`);
      return out;
    };

    function registerFontGroup(key, virtualName, unicodeRange) {
      const fontCfg = fonts[key];
      if (!fontCfg || !fontCfg.enabled) {
        return [];
      }
      const localCss = buildLocalFontFaceGroup(virtualName, fontCfg, unicodeRange);
      const webCss = buildWebFontFaceGroup(`${virtualName}_web`, fontCfg, unicodeRange, webMap[key]);
      if (localCss) sections.push(localCss);
      if (webCss) sections.push(webCss);
      return pair(virtualName, Boolean(localCss), Boolean(webCss));
    }

    // 1. Register @font-face groups (local first + optional network-fetched fallback)
    const latinStack = registerFontGroup('latin', '__cfop_latin', UNICODE_RANGES.latin);
    const jaKanaStack = registerFontGroup('ja', '__cfop_ja_kana', UNICODE_RANGES.jaKana);
    const jaFullStack = registerFontGroup(
      'ja',
      '__cfop_ja_full',
      `${UNICODE_RANGES.jaKana}, ${UNICODE_RANGES.cjkIdeographs}`
    );
    const zhSCStack = registerFontGroup('zhSC', '__cfop_zh_sc', UNICODE_RANGES.cjkIdeographs);
    const zhTCStack = registerFontGroup('zhTC', '__cfop_zh_tc', UNICODE_RANGES.cjkIdeographs);
    const zhHKStack = registerFontGroup('zhHK', '__cfop_zh_hk', UNICODE_RANGES.cjkIdeographs);
    const koHangulStack = registerFontGroup('ko', '__cfop_ko', UNICODE_RANGES.koHangul);
    const koFullStack = registerFontGroup(
      'ko',
      '__cfop_ko_full',
      `${UNICODE_RANGES.koHangul}, ${UNICODE_RANGES.cjkIdeographs}`
    );
    const cyrillicStack = registerFontGroup('cyrillic', '__cfop_cyrillic', UNICODE_RANGES.cyrillic);
    const greekStack = registerFontGroup('greek', '__cfop_greek', UNICODE_RANGES.greek);
    const vietnameseStack = registerFontGroup('vietnamese', '__cfop_vi', UNICODE_RANGES.vietnamese);
    const arabicStack = registerFontGroup('arabic', '__cfop_arabic', UNICODE_RANGES.arabic);
    const hebrewStack = registerFontGroup('hebrew', '__cfop_hebrew', UNICODE_RANGES.hebrew);
    const devanagariStack = registerFontGroup('devanagari', '__cfop_devanagari', UNICODE_RANGES.devanagari);
    const thaiStack = registerFontGroup('thai', '__cfop_thai', UNICODE_RANGES.thai);

    const monoEnabled = Boolean(config.takeOverCodeFont && fonts.mono && fonts.mono.enabled);
    const monoStackFamilies = monoEnabled ? registerFontGroup('mono', '__cfop_mono', '') : [];

    // 2. Build selectors (safe targeted mode vs user-opted high-specificity forceOverride mode)
    const { valid: extraExcludes } = parseExtraExcludeSelectors(config.extraExcludeSelectors);
    const forcePrefix = ':root:not(#__cfop_f1):not(#__cfop_f2):not(#__cfop_f3)';
    let baseSelector;

    if (config.forceOverride) {
      const forceExcludeList = [
        'svg',
        'svg *',
        ...buildCodeExcludeSelectors(),
        ...extraExcludes
      ];
      const forceExclusionClause = `:not(${forceExcludeList.join(', ')})`;
      baseSelector = `${forcePrefix} *${forceExclusionClause}`;
    } else {
      const bodyExcludeList = [
        ...ICON_EXCLUDE_SELECTORS,
        ...buildCodeExcludeSelectors(),
        ...extraExcludes
      ];
      const targetList = TEXT_TARGET_SELECTORS.join(', ');
      const bodyExclusionClause = `:not(${bodyExcludeList.join(', ')})`;
      baseSelector = `:is(${targetList})${bodyExclusionClause}`;
    }

    // 3. Default multilingual body rule (Unicode-range routing across mixed text)
    const defaultVirtuals = [
      ...latinStack,
      ...jaKanaStack,
      ...zhSCStack,
      ...koHangulStack,
      ...cyrillicStack,
      ...greekStack,
      ...arabicStack,
      ...hebrewStack,
      ...devanagariStack,
      ...thaiStack
    ];

    if (defaultVirtuals.length > 0) {
      const defaultStack = buildFontStack(defaultVirtuals, config.fallbackFamily);
      const rootSelector = config.forceOverride
        ? `${forcePrefix},\n${baseSelector}`
        : baseSelector;
      sections.push(`${rootSelector} {\n  font-family: ${defaultStack} !important;\n}`);
    }

    // 4. Language-specific rules (:lang()) for Han Unification & per-language fallback disambiguation
    // Ordered so specific regional tags (zh-HK / zh-MO) override generic zh-Hant.
    const commonOtherScripts = [
      ...cyrillicStack,
      ...greekStack,
      ...arabicStack,
      ...hebrewStack,
      ...devanagariStack,
      ...thaiStack
    ];

    const langVariants = [
      {
        langs: [':lang(zh-CN)', ':lang(zh-SG)', ':lang(zh-Hans)'],
        stack: buildFontStack(
          [...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack, ...commonOtherScripts],
          resolveFallbackKeyword(fonts.zhSC, config.fallbackFamily)
        ),
        enabled: zhSCStack.length > 0
      },
      {
        langs: [':lang(zh-TW)', ':lang(zh-Hant)'],
        stack: buildFontStack(
          [
            ...latinStack,
            ...jaKanaStack,
            ...(zhTCStack.length > 0 ? zhTCStack : zhSCStack),
            ...koHangulStack,
            ...commonOtherScripts
          ],
          resolveFallbackKeyword(fonts.zhTC, config.fallbackFamily)
        ),
        enabled: zhTCStack.length > 0
      },
      {
        langs: [':lang(zh-HK)', ':lang(zh-MO)'],
        stack: buildFontStack(
          [
            ...latinStack,
            ...jaKanaStack,
            ...(zhHKStack.length > 0 ? zhHKStack : zhTCStack),
            ...koHangulStack,
            ...commonOtherScripts
          ],
          resolveFallbackKeyword(fonts.zhHK, config.fallbackFamily)
        ),
        enabled: zhHKStack.length > 0
      },
      {
        langs: [':lang(ja)'],
        stack: buildFontStack(
          [...latinStack, ...jaFullStack, ...koHangulStack, ...zhSCStack, ...commonOtherScripts],
          resolveFallbackKeyword(fonts.ja, config.fallbackFamily)
        ),
        enabled: jaFullStack.length > 0
      },
      {
        langs: [':lang(ko)'],
        stack: buildFontStack(
          [...latinStack, ...koFullStack, ...jaKanaStack, ...zhSCStack, ...commonOtherScripts],
          resolveFallbackKeyword(fonts.ko, config.fallbackFamily)
        ),
        enabled: koFullStack.length > 0
      },
      {
        langs: [':lang(ru)', ':lang(uk)', ':lang(bg)', ':lang(sr)', ':lang(be)', ':lang(kk)', ':lang(mk)', ':lang(mn)'],
        stack: buildFontStack(
          [...cyrillicStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.cyrillic, config.fallbackFamily)
        ),
        enabled: cyrillicStack.length > 0
      },
      {
        langs: [':lang(el)'],
        stack: buildFontStack(
          [...greekStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.greek, config.fallbackFamily)
        ),
        enabled: greekStack.length > 0
      },
      {
        langs: [':lang(vi)'],
        stack: buildFontStack(
          [...vietnameseStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.vietnamese, config.fallbackFamily)
        ),
        enabled: vietnameseStack.length > 0
      },
      {
        langs: [':lang(ar)', ':lang(fa)', ':lang(ur)', ':lang(ps)'],
        stack: buildFontStack(
          [...arabicStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.arabic, config.fallbackFamily)
        ),
        enabled: arabicStack.length > 0
      },
      {
        langs: [':lang(he)', ':lang(iw)'],
        stack: buildFontStack(
          [...hebrewStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.hebrew, config.fallbackFamily)
        ),
        enabled: hebrewStack.length > 0
      },
      {
        langs: [':lang(hi)', ':lang(mr)', ':lang(ne)', ':lang(sa)'],
        stack: buildFontStack(
          [...devanagariStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.devanagari, config.fallbackFamily)
        ),
        enabled: devanagariStack.length > 0
      },
      {
        langs: [':lang(th)'],
        stack: buildFontStack(
          [...thaiStack, ...latinStack, ...jaKanaStack, ...zhSCStack, ...koHangulStack],
          resolveFallbackKeyword(fonts.thai, config.fallbackFamily)
        ),
        enabled: thaiStack.length > 0
      },
      {
        langs: [':lang(en)', ':lang(fr)', ':lang(de)', ':lang(es)', ':lang(pt)', ':lang(it)', ':lang(nl)', ':lang(pl)', ':lang(sv)', ':lang(tr)'],
        stack: buildFontStack(
          defaultVirtuals,
          resolveFallbackKeyword(fonts.latin, config.fallbackFamily)
        ),
        enabled: latinStack.length > 0 && fonts.latin.fallback !== 'inherit'
      }
    ];

    for (const variant of langVariants) {
      if (!variant.enabled) {
        continue;
      }
      const selectors = variant.langs.map((langPseudo) => `${baseSelector}${langPseudo}`).join(',\n');
      sections.push(`${selectors} {\n  font-family: ${variant.stack} !important;\n}`);
    }

    // 5. Monospace code block rule (excludes icon fonts inside editors such as Monaco codicons)
    if (monoEnabled && monoStackFamilies.length > 0) {
      const codeTargetList = buildCodeExcludeSelectors().join(', ');
      const codeExcludeList = config.forceOverride
        ? ['svg', 'svg *', ...extraExcludes].join(', ')
        : [...ICON_EXCLUDE_SELECTORS, ...extraExcludes].join(', ');
      const monoFallback = resolveFallbackKeyword(fonts.mono, 'monospace');
      const monoStack = buildFontStack(monoStackFamilies, monoFallback);
      const monoSelector = config.forceOverride
        ? `${forcePrefix} :is(${codeTargetList}):not(${codeExcludeList})`
        : `:is(${codeTargetList}):not(${codeExcludeList})`;
      sections.push(
        `${monoSelector} {\n  font-family: ${monoStack} !important;\n}`
      );
    }

    return sections.filter(Boolean).join('\n\n');
  }

  globalThis.CFOP_ENGINE = Object.freeze({
    parseFontNames,
    parseExtraExcludeSelectors,
    intersectUnicodeRanges,
    generateCss
  });
})();
