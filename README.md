# Multi-Lang Custom Font Switcher

一个基于 Chrome Manifest V3 的轻量级扩展程序：**纯 CSS 注入，零 DOM 修改**，按字符集与语言属性自由定制网页字体（不再局限于衬线 + 等宽），支持**本地字体优先、未安装字体自动从网络获取（Google Fonts 或自定义字体 URL）**，并覆盖 13 种常用语言/文字与代码区域的独立开关和精细配置。

## 核心特性

- **自由自定义任意字体，不限衬线或无衬线**：
  - 支持任意风格字体（无衬线、衬线、楷体/手写、等宽、装饰体等），内置「无衬线现代」「衬线经典」「人文楷体」三套快捷预设。
  - 支持全局兜底字体族（`sans-serif` / `serif` / `system-ui` / `monospace` / `cursive` / `fantasy`）及各语言独立兜底字体族。
- **本地优先 + 缺失字体自动网络获取**：
  - 优先使用操作系统已安装的本地字体（通过内存离屏 Canvas 检测，零 DOM 改动）。
  - 若目标字体未在本机安装，且开启了「未安装字体自动从网络获取」，后台 Service Worker（`background.js`）会自动从 Google Fonts 拉取对应字体的 `@font-face` 子集并缓存到 `chrome.storage.local`（7 天 TTL）。
  - 支持为每种语言单独填写**自定义网络字体 URL**（支持直接 `.woff2` / `.woff` / `.ttf` / `.otf` 链接，或任意第三方 CSS 字体表如 jsDelivr、Fontsource、Bunny Fonts 等）。
  - 自动对网络字体的 `unicode-range` 与目标语言区间做交集裁剪，避免跨语种串字或误伤私有区图标/Emoji。
- **多语言支持与独立精细设置**：
  - 覆盖 13 种常用语言/文字 + 1 组等宽代码字体：英文/拉丁、简体中文、繁体中文（台湾）、繁体中文（香港）、日文、韩文、俄文/西里尔、希腊文、越南文、阿拉伯文、希伯来文、印地文/天城文、泰文、等宽/代码。
  - 每种语言均可**单独开启/关闭**，并独立配置字体名、缩放比例（`size-adjust`）、自定义网络字体 URL、兜底字体族与度量覆盖（`ascent-override` / `descent-override` / `line-gap-override`）。
- **纯 CSS 注入，防破版与图标/代码双向保护**：
  - 仅维护单个 `<style id="cfop-injected-style">` 标签，绝不遍历或修改页面 DOM。
  - 精细排除常见图标字体（Font Awesome、Material Icons/Symbols、Codicon、Octicon、Glyphicon、`[class*="icon"]`、`[data-icon]` 等）与数学公式容器（KaTeX / MathJax）。
  - 独立保护代码与编辑器区域（`code`、`pre`、`.CodeMirror`、`.cm-editor`、`.monaco-editor`、`.blob-code` 等），关闭代码字体开关时自动保持网页原生等宽字体。

## 支持的语言与默认配置（无衬线现代预设）

| 分类 | 语言 / 文字 | 默认字体 | 识别机制 |
| --- | --- | --- | --- |
| 欧美 | 英文 / 拉丁 | `"Inter", "Segoe UI"` | `unicode-range` + `:lang(en/fr/de/es/...)` |
| 欧美 | 俄文 / 西里尔 | `"Inter", "Noto Sans"` | `unicode-range` + `:lang(ru/uk/bg/sr/...)` |
| 欧美 | 希腊文 | `"Inter", "Noto Sans"` | `unicode-range` + `:lang(el)` |
| 东亚 | 简体中文 | `"Noto Sans SC", "Source Han Sans SC", "PingFang SC"` | `unicode-range` + `:lang(zh-CN/SG/Hans)` |
| 东亚 | 繁体中文 · 台湾 | `"Noto Sans TC", "Source Han Sans TC", "PingFang TC"` | `unicode-range` + `:lang(zh-TW/Hant)` |
| 东亚 | 繁体中文 · 香港 | `"Noto Sans HK", "Source Han Sans HC", "PingFang HK"` | `unicode-range` + `:lang(zh-HK/MO)` |
| 东亚 | 日文 | `"Noto Sans JP", "Hiragino Sans"` | 假名 `unicode-range` + `:lang(ja)` |
| 东亚 | 韩文 | `"Noto Sans KR", "Apple SD Gothic Neo"` | 谚文 `unicode-range` + `:lang(ko)` |
| 中东与南亚 | 越南文 | `"Be Vietnam Pro", "Noto Sans"` | 越南文扩展区间 + `:lang(vi)` |
| 中东与南亚 | 阿拉伯文 | `"Noto Sans Arabic", "Cairo"` | `unicode-range` + `:lang(ar/fa/ur/ps)` |
| 中东与南亚 | 希伯来文 | `"Noto Sans Hebrew", "Heebo"` | `unicode-range` + `:lang(he/iw)` |
| 中东与南亚 | 印地文 / 天城文 | `"Noto Sans Devanagari"` | `unicode-range` + `:lang(hi/mr/ne/sa)` |
| 中东与南亚 | 泰文 | `"Noto Sans Thai"` | `unicode-range` + `:lang(th)` |
| 代码 | 等宽 / 代码字体 | `"JetBrains Mono", "Cascadia Mono"` | 代码容器选择器（排除编辑器图标） |

## 文件目录结构

```text
chrome_custom_font_CJK/
├── manifest.json     # Manifest V3 扩展清单（含 background service_worker 与 host_permissions）
├── defaults.js       # 默认配置、多语言预设、Unicode 区间、排除选择器常量与归一化工具
├── background.js     # Service Worker：负责 Google Fonts / 自定义 CSS 网络字体拉取、解析与缓存
├── css-engine.js     # 纯 CSS 生成引擎（本地+网络 @font-face、unicode-range 交集、:lang()、图标/代码保护）
├── content.js        # 内容脚本（离屏本地字体检测、document_start 注入、异步网络字体补全与实时同步）
├── popup.html        # Popup 设置面板结构（分类筛选、预设切换、各语言折叠详情）
├── popup.css         # Popup 自适应浅色 / 深色样式
├── popup.js          # Popup 交互逻辑、实时预览、本地装态指示与缓存管理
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
5. 将扩展固定到浏览器工具栏，点击图标即可自由选择预设、单独开关各语言或填写自定义字体与网络字体 URL。

## License

MIT
