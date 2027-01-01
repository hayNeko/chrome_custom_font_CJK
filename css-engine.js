(() => {
  'use strict';

  const {
    UNICODE_RANGES,
    TEXT_TARGET_SELECTORS,
    ICON_EXCLUDE_SELECTORS,
    CODE_CONTAINER_SELECTORS,
    normalizeMetricOverride,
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
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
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
   * Build @font-face declarations for a virtual font family.
   * Declares normal (400), plus optional bold (700), italic, and bold-italic local faces.
   * If a font only has a Regular face installed (e.g., Baskervville, Hina Mincho), the
   * bold/italic local() lists fail cleanly and Chromium synthesizes bold/italic from the
   * normal face rather than suppressing bold weight.
   */
  function buildFontFaceGroup(virtualFamily, fontCfg, unicodeRange) {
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
        // Recover from an unclosed bracket/paren/quote so later valid selectors are not swallowed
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

  function buildFontStack(virtualFamilies, fallbackKeyword) {
    const list = virtualFamilies.filter(Boolean).map((name) => `"${name}"`);
    list.push(fallbackKeyword);
    if (fallbackKeyword !== 'monospace') {
      list.push('"Apple Color Emoji"', '"Segoe UI Emoji"', '"Segoe UI Symbol"', '"Noto Color Emoji"');
    }
    return list.join(', ');
  }

  /**
   * Generate the complete stylesheet for the current configuration.
   */
  function generateCss(rawConfig) {
    const config = mergeConfig(rawConfig);
    if (!config.enabled) {
      return '';
    }

    const { fonts } = config;
    const sections = [];

    const hasLatin = parseFontNames(fonts.latin.family).length > 0;
    const hasZhSC = parseFontNames(fonts.zhSC.family).length > 0;
    const hasZhTC = parseFontNames(fonts.zhTC.family).length > 0;
    const hasZhHK = parseFontNames(fonts.zhHK.family).length > 0;
    const hasJa = parseFontNames(fonts.ja.family).length > 0;
    const hasKo = parseFontNames(fonts.ko.family).length > 0;
    const hasMono = parseFontNames(fonts.mono.family).length > 0;

    // 1. @font-face declarations with unicode-range slicing & font metrics overrides
    if (hasLatin) {
      sections.push(buildFontFaceGroup('__cfop_latin', fonts.latin, UNICODE_RANGES.latin));
    }
    if (hasJa) {
      sections.push(buildFontFaceGroup('__cfop_ja_kana', fonts.ja, UNICODE_RANGES.jaKana));
      sections.push(
        buildFontFaceGroup(
          '__cfop_ja_full',
          fonts.ja,
          `${UNICODE_RANGES.jaKana}, ${UNICODE_RANGES.cjkIdeographs}`
        )
      );
    }
    if (hasZhSC) {
      sections.push(buildFontFaceGroup('__cfop_zh_sc', fonts.zhSC, UNICODE_RANGES.cjkIdeographs));
    }
    if (hasZhTC) {
      sections.push(buildFontFaceGroup('__cfop_zh_tc', fonts.zhTC, UNICODE_RANGES.cjkIdeographs));
    }
    if (hasZhHK) {
      sections.push(buildFontFaceGroup('__cfop_zh_hk', fonts.zhHK, UNICODE_RANGES.cjkIdeographs));
    }
    if (hasKo) {
      sections.push(buildFontFaceGroup('__cfop_ko', fonts.ko, UNICODE_RANGES.koHangul));
      sections.push(
        buildFontFaceGroup(
          '__cfop_ko_full',
          fonts.ko,
          `${UNICODE_RANGES.koHangul}, ${UNICODE_RANGES.cjkIdeographs}`
        )
      );
    }
    if (config.takeOverCodeFont && hasMono) {
      sections.push(buildFontFaceGroup('__cfop_mono', fonts.mono, ''));
    }

    // 2. Build exclusion list (icons + code containers & descendants + user custom exclusions)
    const { valid: extraExcludes } = parseExtraExcludeSelectors(config.extraExcludeSelectors);
    const serifExcludeList = [
      ...ICON_EXCLUDE_SELECTORS,
      ...buildCodeExcludeSelectors(),
      ...extraExcludes
    ];
    const targetList = TEXT_TARGET_SELECTORS.join(', ');
    const serifExclusionClause = `:not(${serifExcludeList.join(', ')})`;
    const baseSelector = `:is(${targetList})${serifExclusionClause}`;

    // 3. Default multilingual serif rule (Unicode-range routing across mixed text)
    const defaultStack = buildFontStack(
      [
        hasLatin ? '__cfop_latin' : '',
        hasJa ? '__cfop_ja_kana' : '',
        hasZhSC ? '__cfop_zh_sc' : '',
        hasKo ? '__cfop_ko' : ''
      ],
      'serif'
    );
    sections.push(`${baseSelector} {\n  font-family: ${defaultStack} !important;\n}`);

    // 4. Language-specific rules (:lang()) for Han Unification disambiguation
    // Ordered so specific regional tags (zh-HK / zh-MO) override generic zh-Hant.
    const langVariants = [
      {
        langs: [':lang(zh-CN)', ':lang(zh-SG)', ':lang(zh-Hans)'],
        stack: buildFontStack(
          [
            hasLatin ? '__cfop_latin' : '',
            hasJa ? '__cfop_ja_kana' : '',
            hasZhSC ? '__cfop_zh_sc' : '',
            hasKo ? '__cfop_ko' : ''
          ],
          'serif'
        ),
        enabled: hasZhSC
      },
      {
        langs: [':lang(zh-TW)', ':lang(zh-Hant)'],
        stack: buildFontStack(
          [
            hasLatin ? '__cfop_latin' : '',
            hasJa ? '__cfop_ja_kana' : '',
            hasZhTC ? '__cfop_zh_tc' : hasZhSC ? '__cfop_zh_sc' : '',
            hasKo ? '__cfop_ko' : ''
          ],
          'serif'
        ),
        enabled: hasZhTC
      },
      {
        langs: [':lang(zh-HK)', ':lang(zh-MO)'],
        stack: buildFontStack(
          [
            hasLatin ? '__cfop_latin' : '',
            hasJa ? '__cfop_ja_kana' : '',
            hasZhHK ? '__cfop_zh_hk' : hasZhTC ? '__cfop_zh_tc' : '',
            hasKo ? '__cfop_ko' : ''
          ],
          'serif'
        ),
        enabled: hasZhHK
      },
      {
        langs: [':lang(ja)'],
        stack: buildFontStack(
          [
            hasLatin ? '__cfop_latin' : '',
            hasJa ? '__cfop_ja_full' : '',
            hasKo ? '__cfop_ko' : '',
            hasZhSC ? '__cfop_zh_sc' : ''
          ],
          'serif'
        ),
        enabled: hasJa
      },
      {
        langs: [':lang(ko)'],
        stack: buildFontStack(
          [
            hasLatin ? '__cfop_latin' : '',
            hasKo ? '__cfop_ko_full' : '',
            hasJa ? '__cfop_ja_kana' : '',
            hasZhSC ? '__cfop_zh_sc' : ''
          ],
          'serif'
        ),
        enabled: hasKo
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
    if (config.takeOverCodeFont && hasMono) {
      const codeTargetList = buildCodeExcludeSelectors().join(', ');
      const codeExcludeList = [...ICON_EXCLUDE_SELECTORS, ...extraExcludes].join(', ');
      const monoStack = buildFontStack(['__cfop_mono'], 'monospace');
      sections.push(
        `:is(${codeTargetList}):not(${codeExcludeList}) {\n  font-family: ${monoStack} !important;\n}`
      );
    }

    return sections.filter(Boolean).join('\n\n');
  }

  globalThis.CFOP_ENGINE = Object.freeze({
    parseFontNames,
    parseExtraExcludeSelectors,
    generateCss
  });
})();
