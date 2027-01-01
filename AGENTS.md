# 执行代码测试时，统一将临时文件放到 `/.temp/`下，验证文件放在 `/.verify/`下，执行完毕后确认最终成果无误并 **删除临时文件和验证文件**，如果被明确告知无需删除就无需清理

# 不要把任何临时文件放在工作区目录下，也不要随便新建文件夹用于存储测试文件和验证文件

---

## 项目开发规范（AI Agent & 协作者指南）

### 1. 项目概述
本项目是一个零依赖、无需构建步骤（no-build）的 Chrome Manifest V3 扩展程序，用于通过纯 CSS 注入按语言与 Unicode 区间自动切换网页衬线字体，同时保护图标字体与等宽代码区域。

### 2. 硬性架构约束
- **严禁修改页面 DOM 结构**：`content.js` 只能创建、更新或移除自身的 `<style id="cfop-injected-style">` 标签，禁止遍历页面文本节点（如 `TreeWalker`）或插入包裹元素（如 `<span>`）。
- **避免暴力全局选择器**：禁止使用 `* { font-family: ... !important; }`，必须维持精细化标签列表 + `:not()` 图标/代码排除规则。
- **保持无构建直接加载**：所有脚本（`defaults.js`、`css-engine.js`、`content.js`、`popup.js`）使用原生 ES6+ IIFE 并在 `globalThis` 挂载命名空间（`CFOP_DEFAULTS`、`CFOP_ENGINE`），确保用户可直接通过 Chrome「加载已解压的扩展程序」运行。
- **图标与代码双向保护**：
  - 衬线规则必须排除所有常见图标选择器与代码容器（含其子元素），确保关闭「接管代码块字体」时代码区域保持网页原生等宽字体。
  - 等宽代码规则同样必须排除图标选择器（如 `.monaco-editor` 内的 `.codicon`），防止代码编辑器图标变为豆腐块。
- **用户自定义排除选择器校验**：在写入 `:not(...)` 前必须使用 `CSS.supports('selector(:not(...))')` 过滤非法选择器，避免因单条语法错误导致整条规则失效。

### 3. 核心文件职责
- `manifest.json`：MV3 清单，声明 `storage` / `activeTab` 权限与 `document_start` 内容脚本。
- `defaults.js`：统一管理默认配置、`UNICODE_RANGES`、排除选择器常量、域名归一化与配置合并。
- `css-engine.js`：纯函数式 CSS 生成器，负责 `@font-face`（`local()` + `unicode-range` + 字体度量覆盖）、默认混排规则、`:lang()` 变体规则与等宽代码规则。
- `content.js`：页面侧样式注入与移除，监听 `chrome.storage.onChanged` 与 `chrome.runtime.onMessage` 实现跨标签页与当前页实时更新。
- `popup.html` / `popup.css` / `popup.js`：支持深色模式自适应的配置面板，通过实时消息预览 + 防抖写入 `chrome.storage.sync` 避免触发写入配额限制。

### 4. 修改后验证要求
- 修改 JS 文件后，在 `/.verify/` 下编写临时验证脚本对 `defaults.js` 和 `css-engine.js` 进行语法与输出断言测试（覆盖默认配置、`:lang()` 顺序、图标/代码排除、非法选择器过滤、域名豁免匹配与度量覆盖）。
- 校验 `manifest.json` JSON 合法性及所有引用文件（含 `icons/*.png`）存在且非空。
- 验证完成后立即清理 `/.temp/` 和 `/.verify/` 目录。
