# Code Map 设计文档

当前面向 **插件 API 1.19.0**（`engines.openidea = "^1.19"`），插件 id `sugar-is-everythong.code-map`，版本 0.2.0。
0.1.x 那一版面向 API 1.10（OpenIDEA 0.1.47），只画语法着色 + 可见区域色块；1.19 起才有诊断、改动、选区、行数几何与 `tabSize`。

## 1. 约束

- **不修改 IDE 任何代码**：`crates/`、`src/`、`src-tauri/`、`wit/`、`sdk/`、`docs/` 只作参考，全部新代码在本目录内。
- 只用桥接（bridge）已提供的能力。`editorPanels` 字段仅 `{id, web, width, when?, frames?}`，width 40–400，需 `editor.read`；**没有 resizable**。
- 本插件**没有 wasm 组件**，只受声明字段与桥接契约约束，因此不存在 SDK 版本问题。
- 契约细节、源码位置与发布流程见 [docs/API-1.19.md](docs/API-1.19.md)（协作 AI 直接看那份，不必翻 IDE 仓库）。

## 2. 功能

参照 CodeGlance Pro 的代码缩略图：每个文本编辑器组右缘一条 120px 面板，整文件按 **3px/视觉行、1px/字符** 绘制，用编辑器**真实语法着色**，并在其上标出光标/选区、错误与警告、Git 改动、当前可见区域；可拖拽、点击跳转、滚轮滚动编辑器。

## 3. 架构：纯 web，无 wasm

```
plugin.toml          # 一条 [[contributes.editorPanels]]：id / web / width=120；capabilities: editor.read
web-src/             # TS + Vite + vitest 的独立项目（自带 pnpm-lock.yaml）
  src/map.ts         # 纯数学：RowModel（行→视觉行）、layout / frameTopToLine / visibleSlice / chunks / isGrey / columnX
  src/render.ts      # paint(ctx, input)：只依赖结构化 ctx 接口，返回缺失着色的行区间
  src/main.ts        # start(deps)：状态、reload 与懒加载、事件、pointer/wheel；deps 全部可注入
  src/bridge.ts      # 桥接类型 + themeVar()（1.19 成员全为可选类型）
  src/testing.ts     # 记录型 fake ctx
web/                 # 构建产物（gitignore）
icon.svg             # 插件图标：只能 SVG（宿主 read_text + sanitize_svg，≤16KiB），manifest `icon` 一声明就自动进包；iconfont 的原始导出过不了校验，得先删掉 DOCTYPE / t= / p-id
docs/API-1.19.md     # 桥接契约快照
```

移植源是仓库自带的可运行原型 `crates/ide-plugin/tests/fixtures/editor-panel/web/index.html`，算法逐行保留，只做工程化拆分（纯函数 + 可注入 deps + 类型）。

## 4. 桥接契约

1.10 就有：`get()`、`document.get()/onChange`、`viewport()/onViewport`、`scrollTo(line)`、`scrollBy(px)`、`highlights(from,to)`（≤2000 行，UTF-16 列）、`onHighlights`、`onTarget`、`theme.vars`/`onThemeChange`。
1.19 新增（本插件用）：`problems()/onProblems`、`changes()/onChanges`、`selections()/onSelections`、`folded()`、`wrapped(from,to)`（软换行关闭时返回 `null`，被折叠隐藏的行为 0）、`onLayout({folded, softWrap})`，以及 `get().tabSize`。
宿主按帧合并事件推送；版本只在切换文件或文档变更时 bump，滚动不变。

## 5. 关键设计

- **行模型（真实行高）**：`RowModel` 持 `base`（每行的软换行行数，未取到的行是 1）、`folds`、`rows = base` 去掉被折叠隐藏的行、`prefix` 前缀和与 `total`。地图高度按**视觉行**算，行↔像素往返用 `lineToRow` / `rowToLine`（前缀和二分，跳过 0 行的折叠区）。没有模型（老宿主）时所有函数退化成 1 行 = 1 视觉行，与 0.1.x 行为完全一致。
- **折叠即时、折行延迟**：`onLayout` 带 `{folded, softWrap}`，折叠立刻重算 `rows`（无网络往返，手感跟手）；`wrapped` 需要按 2000 行分块问宿主，所以只在布局稳定 200ms 后整篇重读一次，且同时只允许一个在途请求（期间到达的变化记 `rowsAgain`，补一次）。软换行关闭时直接 `base = 1`，不发请求。
- **懒加载着色**：只取可见切片的行色，缺哪几行取哪几行；`loading` 集合按 `from:to` 去重；被折叠隐藏的行不请求。
- **过期写回守卫**：每次 reload 递增 `generation`，着色/行模型/标记的异步回写都先比对该代号，换文件后旧回包直接丢弃；`document.onChange` 里同步 `view.version = doc.version`，版本守卫才真正生效（有专门测试）。
- **地图滑动**：文件高于面板时按滚动进度平移地图，视口色块始终留在面板内；`range` 是色块顶端的可行程，点击/拖拽坐标经 `frameTopToLine` 反算成行号（按视觉行，不再是按行数线性缩放），且该换算不依赖 `offset`，拖拽不会自激抖动。
- **灰色抑制**：通道极差 <24 的颜色（正文、注释）不覆盖淡灰词块，只有真正的语法色上色。
- **两条侧栏**：左侧 3px 是 VCS 改动（`--openidea-change-added/-modified/-deleted`，删除只画 2px 小刻痕，因为它标在被删文本下方那行），右侧 3px 是诊断（error→`--openidea-danger`、warning→`--openidea-warning`、weak→`--openidea-info`），按严重度弱→强绘制，让 error 覆盖 hint。文本从 x=3 起画，两条侧栏不与代码重叠，右缘 1px 分割线仍留给 `--openidea-border`。
- **光标与选区**：`selections()` 主选区在前；`anchor == head` 画 1px 文本色竖条（`--openidea-fg`），否则按覆盖到的每一行画 accent 35% 的块，起止行只画被选中的列区间，中间行画到行尾（不铺满整行宽度）。列经 `columnX` 按 `tabSize` 展开，tab 缩进不再偏左。
- **视觉约定**：背景取 `--openidea-bg`（与编辑区 `--bg-editor` 同一个 token，不声明则沙箱 iframe 露白底）；右缘自画 1px `--openidea-border` 分割线（宿主只在编辑区那侧画）；可见区域是 accent 色 10% 透明填充、拖拽时 20%，不描边。
- **缺色就少画一层**：所有宿主 token 都可能是空串（主题没给、宿主版本低），空色直接跳过，不会画成黑块。

## 6. 已知限制

- **宽度不可拖**：`editorPanels` 的 `width` 是声明期常量，宿主布局后没有 resizer，桥接也没有 resize op，沙箱 iframe 更碰不到父容器 —— 插件侧无法实现真拖宽。"声明 400 再只画一部分"的假拖会永久占用编辑区宽度，已否决。
- **无设置界面**：宽度与行高是常量，图层也不能关；面板 iframe 是 opaque origin，连 `localStorage` 都没有，做设置必须加 wasm 侧 + `storage`。
- 无悬停原文预览、无搜索结果/书签标记：桥接不提供。
- 视口外的 `wrapped` 是宿主的**估算值**（真正测量要等该行被画出来），超长段落折行数可能微调，滚动到附近即自校正。
- 非 BMP 字符仍占 2px（UTF-16 码元计数）。
- 抬到 `^1.19` 的代价：0.1.47 这类旧 IDE 装不上 0.2.0。市场侧的正规做法是保留 0.1.x 的 `[[versions]]` 条目，让旧 IDE 用旧版。

## 7. 测试与发布

50 个 vitest（node 环境、无 DOM，靠 fake 桥接与记录型 ctx）：布局数学与夹取、坐标↔行号往返、行模型（折行数、折叠隐藏、增删行后保留已知、软换行开关）、`columnX` tab 展开、侧栏与选区/光标的绘制与 alpha、缺失区间返回、懒加载去重、过期写回、1.19 各事件、老宿主缺 op 时的退化路径、折叠即时生效 + 折行延迟重读、拖拽/点击/滚轮、按帧合并重绘。

发布前：`pnpm --dir web-src build`（`tsc --noEmit` + `vite build` → `web/`）→ `openidea-plugin check` → `openidea-plugin pack . --key <publisher>.key --publisher sugar-is-everythong` → 附到 release 并在注册表加 `[[versions]]`（见 docs/API-1.19.md 第 5 节）。
