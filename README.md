# Multi-Lang Serif Font Switcher

一个基于 Chrome Manifest V3 的轻量级扩展程序：**纯 CSS 注入，零 DOM 修改**，按字符集与语言属性自动将网页正文切换为你指定的本地衬线字体，同时独立保护图标字体与等宽代码区域，尽可能保持页面原有排版与布局完整。

## 核心特性

- **纯 CSS 注入，严禁修改 DOM**：仅通过 `content_scripts` 在 `document_start` 动态维护单个 `<style id="cfop-injected-style">` 标签，绝不使用 `TreeWalker` 遍历或包裹 `<span>`，在 React / Vue / Next.js 等现代 SPA 上无性能负担、不触发水合异常。
- **双管齐下的分语言机制**：
  - **Unicode 范围切片（`unicode-range`）**：借助 `@font-face` + `local()` 按拉丁字母、日文假名、CJK 汉字、韩文谚文自动分流，并主动避开图标字体常用的私有区（PUA）与 Emoji 区块。
  - **语言伪类（`:lang()`）**：补充 `:lang(zh-CN)`、`:lang(zh-TW)`、`:lang(zh-HK)`、`:lang(ja)`、`:lang(ko)` 规则，解决汉字统一（Han Unification）问题，使带 `lang` 属性的页面或局部区块（如 X/Twitter 推文）精确匹配地区字形。
- **防破版与防翻车护栏**：
  - 精细化覆盖常见正文与排版标签，通过 `:not()` 严格绕开 `i`、`[class*="icon"]`、Font Awesome、Material Icons / Symbols、Codicon、Octicon、Glyphicon、`[data-icon]` 以及数学公式容器（KaTeX / MathJax）。
  - 独立保护 `code`、`pre`、`kbd`、`samp`、`tt`、`.CodeMirror`、`.cm-editor`、`.monaco-editor`、`.blob-code` 等代码与编辑器区域，默认应用 `Cascadia Mono` 并支持一键开关「接管代码块字体」（同时保留编辑器内部图标不被覆盖）。
  - 内置 `size-adjust` 与可选的 `ascent-override` / `descent-override` / `line-gap-override` 度量覆盖，便于微调基线高度与字面视觉平衡。
- **自适应深色模式 Popup 设置面板**：
  - 使用 `chrome.storage.sync` 跨设备同步配置，滑块拖动与开关切换实时生效，无需刷新页面。
  - 支持全局总开关、一键「在当前网站禁用」、域名豁免名单、额外排除 CSS 选择器（带实时语法校验）及一键恢复默认配置。

## 默认字体配置

> 本扩展通过 CSS `local()` 直接调用操作系统中**已安装**的本地字体，请提前在系统中安装对应字体（或在 Popup 中修改为你本机已有的字体名称）。

| 语言 / 区域 | 默认字体 | 默认 `size-adjust` |
| --- | --- | --- |
| 英文 / 拉丁（衬线） | `"Baskervville"` | `106%` |
| 简体中文（衬线） | `"Source Han Serif SC", "Noto Serif SC", "Noto Serif CJK SC", "思源宋体"` | `100%` |
| 繁体中文 · 台湾（衬线） | `"Source Han Serif TC", "Noto Serif TC", "Noto Serif CJK TC", "思源宋體"` | `100%` |
| 繁体中文 · 香港（衬线） | `"Source Han Serif HC", "Source Han Serif HK", "Noto Serif HK", "Noto Serif CJK HK"` | `100%` |
| 日文（衬线） | `"Hina Mincho"` | `104%` |
| 韩文（衬线） | `"Source Han Serif K", "Source Han Serif KR", "Noto Serif KR", "Noto Serif CJK KR"` | `100%` |
| 等宽 / 代码字体 | `"Cascadia Mono"` | `100%` |

## 文件目录结构

```text
custom_font_on_page/
├── manifest.json     # Manifest V3 扩展清单
├── defaults.js       # 默认字体配置、Unicode 区间、排除选择器常量与域名匹配工具
├── css-engine.js     # 纯 CSS 生成引擎（@font-face、:lang()、图标与代码保护规则）
├── content.js        # 内容脚本（document_start 注入、实时消息与 storage 同步）
├── popup.html        # Popup 设置面板结构
├── popup.css         # Popup 自适应浅色 / 深色样式
├── popup.js          # Popup 交互逻辑、实时预览与配置持久化
├── icons/            # 扩展图标资源（16 / 32 / 48 / 128 px PNG）
├── AGENTS.md         # 协作者与 AI Agent 开发规范
├── README.md         # 项目说明文档
└── .gitignore        # Git 忽略规则
```

## 安装步骤（Chrome 开发者模式）

1. 下载或克隆本仓库到本地。
2. 在 Chrome 地址栏输入 `chrome://extensions/` 并回车。
3. 打开右上角的 **开发者模式（Developer mode）**。
4. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择本项目根目录。
5. 将扩展固定到浏览器工具栏，点击图标即可实时调整字体、缩放比例与豁免域名。

## 实测验收清单

### 1. GitHub（验证代码块、编辑器与图标保护）
- 打开任意含代码仓库页面（如带 `README.md` 与源码文件的仓库）。
- **正文**：检查 `README.md` 中的英文标题、段落是否显示为 `Baskervville` 衬线体，中文段落是否显示为思源宋体。
- **代码块**：检查 Markdown `pre > code`、行内 `code` 及文件详情页 `.blob-code` / `.react-code-text` 是否为 `Cascadia Mono` 等宽字体。
- **开关验证**：在 Popup 中关闭「接管代码块字体」，确认代码块立即恢复为 GitHub 原生等宽字体，而不会误变成衬线体。
- **图标验证**：检查导航栏、仓库操作栏、文件树中的 `.octicon` 图标是否完整显示，无 `□` 豆腐块。

### 2. X (Twitter) / 哔哩哔哩（验证中日英混排、假名分流与布局稳定）
- 在 X 或 B 站同时包含英文、简体中文、日文假名/汉字的动态或评论区页面上打开 DevTools → **Elements → Computed → Rendered Fonts**。
- **拉丁与假名分流**：确认混排句子中英文单词渲染为 `Baskervville`（`106%` 字面平衡）、日文平/片假名渲染为 `Hina Mincho`（`104%`），简体中文渲染为 `Source Han Serif SC` / `Noto Serif SC`。
- **`:lang()` 汉字区分**：在 X 上找一条带 `lang="ja"` 的日文推文，确认其中的日文汉字也由 `Hina Mincho` 渲染；找一条 `lang="zh-TW"` 或 `lang="zh-HK"` 的繁中内容，确认切换到对应的 TC / HK 宋体变体。
- **防破版与豁免测试**：拖动 Popup 中的 `size-adjust` 滑块观察页面无刷新实时变化；检查顶部导航栏与按钮文字无严重偏移（如有需要可在高级选项中微调 `ascent-override` / `descent-override`）；点击「在当前网站禁用」确认 `<style id="cfop-injected-style">` 立即移除，页面恢复原状。

## License

MIT
