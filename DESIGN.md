# Code Map 设计文档

当前面向 **插件 API 1.26.0**（`engines.openidea = "^1.26"`，为声明 `[[screenshots]]`；1.25 及更早的 IDE 停留在 0.3.1），插件 id `sugar-is-everythong.code-map`，版本 0.3.2。
0.1.x 那一版面向 API 1.10（OpenIDEA 0.1.47），只画语法着色 + 可见区域色块；1.19 起才有诊断、改动、选区、行数几何与 `tabSize`；0.3.0 加了 wasm 侧（设置、when 上下文、悬停预览转发）与 overlay；0.3.1 按发布评审移除大文件 hide（`when` 卸载不可恢复，见 §5/§6）；0.3.2 把悬停预览改为停留 1s，原文改英文、中文走 `locales/zh-CN.json`，并加了 `[[screenshots]]`（两张 `docs/*.png`，因此 `engines` 抬到 `^1.26`）。

## 1. 约束

- **不修改 IDE 任何代码**：`crates/`、`src/`、`src-tauri/`、`wit/`、`sdk/`、`docs/` 只作参考，全部新代码在本目录内。
- 只用桥接（bridge）已提供的能力。`editorPanels` 字段仅 `{id, web, width, when?, frames?}`，width 40–400，需 `editor.read`；**没有 resizable**。
- 面板页 iframe 是 `sandbox="allow-scripts"`（无 same-origin），opaque origin 连 `localStorage` 都没有 —— 设置必须走 wasm 侧：`host::settings` 读设置、`settings-changed` 事件推变更、`set_context` 驱动 `when`、`post_view_message` 与页面对话。
- wasm 侧刻意**无状态**（一个实例服务所有窗口）：收到 `ready` 就推配置，面板自己上报 `lens-*`，转发动作之外不做缓存。SDK 用 git tag `v0.1.56`。
- 契约细节与源码位置见 [docs/API-1.19.md](docs/API-1.19.md)（协作 AI 直接看那份，不必翻 IDE 仓库）；打包与发布步骤见 [docs/RELEASE.md](docs/RELEASE.md)。

## 2. 功能

参照 CodeGlance Pro 的代码缩略图：每个文本编辑器组右缘一条 120px 面板，整文件按 **每视觉行 3px（可配 2–6）、1px/字符** 绘制，用编辑器**真实语法着色**（已调浅：语法色 70%、淡灰词块 16%），并在其上标出光标/选区、错误与警告、Git 改动、当前可见区域；可拖拽、点击跳转、滚轮滚动编辑器。设置面板改动即时生效；鼠标在地图上停留 1s，在**地图左侧**弹出语法高亮的代码预览卡片（overlay 实现）。超过行数阈值的大文件降级为只画侧栏、选区与可见区（跳过逐行着色），切回小文件自动恢复。

## 3. 架构：web 页面 + 一层薄 wasm

```
plugin.toml          # editorPanels(code-map, when=!hidden) + overlays(code-lens, when=lensVisible, interactive=false) + contributes.settings + [[screenshots]] + wasm 入口
Cargo.toml
src/lib.rs           # wasm 侧：MapConfig 读取夹取、推 config、set_context(hidden=enabled 总开关/lensVisible)、lens-show 原样转发；MockHost 测试
settings.schema.json # 宿主设置页；数字项仍是字符串 enum 固定值下拉（1.19 时代的做法，现在 engines 已是 ^1.26、1.21 的 presentation/enumOptions/bounds 可用但尚未迁移），真夹取在 config.ts 与 lib.rs 两侧兜老数据
locales/zh-CN.json    # 宿主 i18n（API 1.3 起支持，无需清单声明）：英文原文 → 中文；清单、设置页与 change-notes 的原文一律写英文，中文环境由宿主查表，插件自己拼的文本（wasm 的 View::message）不受影响
web-src/             # TS + Vite + vitest 的独立项目（自带 pnpm-lock.yaml）
  src/map.ts         # 纯数学：RowModel（行→视觉行）、layout / frameTopToLine / visibleSlice / chunks / isGrey / columnX（layout/visibleSlice 带 px 参数）
  src/render.ts      # paint(ctx, input)：只依赖结构化 ctx 接口，返回缺失着色的行区间；MUTED_ALPHA / TOKEN_ALPHA / degrade
  src/config.ts      # Config 类型、DEFAULT_CONFIG、normalizeConfig（页面侧兜底夹取，宿主没发话时照旧绘制）
  src/lens.ts        # sliceLens / dedentLines / expandTabs：预览切片算法（形状移植自 CodeGlance Pro，Apache-2.0）
  src/main.ts        # start(deps)：状态、reload 与懒加载、事件、pointer/wheel、config 处理、悬停 payload；deps 全部可注入
  src/lensPage.ts    # lens.html 页面本体：收 lens-show、绘制卡片、按 width+gap 调 overlay.place
  src/bridge.ts      # 桥接类型 + themeVar()（1.19 成员全为可选类型；新增 postMessage/onMessage/overlay 声明）
  src/testing.ts     # 记录型 fake ctx
web/                 # 构建产物（gitignore）：index.html + lens.html 两个入口
dist/plugin.wasm     # 构建产物（gitignore）：cargo --release --target wasm32-wasip2
build.sh             # 两步串起来
icon.svg             # 插件图标：只能 SVG（宿主 read_text + sanitize_svg，≤16KiB），manifest `icon` 一声明就自动进包；iconfont 的原始导出过不了校验，得先删掉 DOCTYPE / t= / p-id
docs/API-1.19.md     # 桥接契约快照
docs/RELEASE.md       # 打包与发布步骤
docs/*.png            # `[[screenshots]]` 引用的两张插件页截图（≤1MiB、边长 ≤4096）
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
- **配置通道**：页面启动发 `{op:"ready"}`，wasm 回推 `{op:"config"}`；`settings-changed` 再广播。页面用 `normalizeConfig` 再夹一遍每个字段（schema 描述、config.ts 与 lib.rs 的夹取范围一致），没有 wasm 的老安装退化为 0.2.0 的默认外观。`pixelsPerRow` 经 `layout/paint` 的 `px` 参数贯穿；`realVisualRows` 关时不再问 `wrapped`、行模型拍平，但折叠行仍算 0 行。
- **大文件规则（0.3.1 起只有 degrade）**：面板按自己组的 `lineCount` 判超限 —— 超阈值就 `degrade` 只画侧栏、选区与色块，跳过逐行着色。这纯粹是页面内的绘制决定，**不再发 `{op:"state"}`、不再碰 `hidden` 上下文**：宿主在 `when` 转假时是销毁面板 iframe（`editorPanel.tsx:470–486`），而 iframe 正是 `editor.onTarget` 的唯一持有者 —— 一旦 hide 卸载，切回小文件再没人发恢复信号（本插件在帧外只订阅 `settings-changed`，换文件不触发），地图永久消失；`hidden` 又是窗口级、无组 id，hide 还会连累同窗口其它组。`enabled=false` 总开关仍由 wasm 按 `!enabled` 写 `hidden`，靠 `settings-changed` 恢复，不受此问题影响。
- **悬停预览**：pointermove 停稳 1s 后，`sliceLens` 从页面缓存的 `colors` 取上下文，发 `{op:"lens-show", fileName, focusLine, anchor, width, gap, y, items:[{line,text,trim,isFocus,spans}]}`（`y` 是鼠标在面板内的 offsetY），wasm 原样转发给 `code-lens` overlay（着色数据在页面侧，wasm 只是中继）。卡片打开后 pointermove 按 rAF 节流重发（换行或漂移 ≥3px），**卡片实时跟随鼠标纵向移动**。缩进整块去掉公共前导（dedent），spans 按原始 UTF-16 列寻址、页面减 `trim` 夹取。卡片行缺色才补 `load`，取完 `load` 重发一次 lens —— 重发时色已齐，不会再触发 load，避免自激往返（有专门测试盯住这点）。
- **overlay 跟随的做法**：宿主 `overlay.place` 只有九个锚点、尺寸 40–800，帧本身贴不住鼠标；做法是帧钉 top-right、高取满 800、宽 = 卡片宽 + gap，右侧 gap 透明且 `interactive=false` 透传指针 —— **卡片在帧内用 CSS `top` 滑动**（`y + Y_CAL` 对齐焦点行，Y_CAL≈26 补 tab 栏高度差，主题不同差几个 px），跟手不需要宿主往返。横向仍由 gap 决定（卡片右缘距窗口右缘 gap）：分屏时左边那组的地图离窗口右缘远，卡片到不了它的左侧 —— 沙箱页拿不到自己在窗口里的 x，宿主也没有每帧的组 id，无解。`anchor` 设置只在 payload 缺 `y` 时兜底。
- **着色变浅**：`paint` 里淡灰词块 alpha 0.2→`MUTED_ALPHA`=0.16，语法色 span 1→`TOKEN_ALPHA`=0.7，循环后统一还原 1；预览卡片文字不变浅。

## 6. 已知限制

- **宽度不可拖**：`editorPanels` 的 `width` 是声明期常量，宿主布局后没有 resizer，桥接也没有 resize op，沙箱 iframe 更碰不到父容器 —— 插件侧无法实现真拖宽。"声明 400 再只画一部分"的假拖会永久占用编辑区宽度，已否决。
- **设置页仍是朴素控件**：`presentation`（slider/segmented）、`enumOptions`、设置联动 `when`、`minimum/maximum/step` 都是 1.21 新增，现在 `engines` 已是 `^1.26`、可以用了，但 schema 还没迁移 —— 数字项仍是**字符串 `enum` 固定值下拉**（1.19 时代的做法，从源头杜绝越界输入），老安装里存着的自由数字仍由 config.ts / lib.rs 两侧夹取。宿主也没有设置回写 API（runtime 只有只读 `setting()`），插件改不了输入框里的旧值。
- **预览卡片只纵向跟、横向钉窗口右缘**：overlay 只能贴九个锚点，iframe 也出不了自己的框；纵向用透明 gap 帧 + CSS 滑动跟随，横向沙箱页拿不到自己在窗口里的真实位置（Chromium 的 `screenX/Y` 是窗口屏幕原点，各 iframe 同值），只能由 gap 设置手动对齐（见第 5 节）。
- 无搜索结果/书签标记：桥接不提供。
- `hidden` 是窗口级上下文，但 0.3.1 起只承载 `enabled=false` 总开关 —— 大文件 degrade 留在面板内部，各分组互不影响（评审 P2：hide 靠 `when` 卸载面板不可恢复，已移除，见第 5 节）。
- 视口外的 `wrapped` 是宿主的**估算值**（真正测量要等该行被画出来），超长段落折行数可能微调，滚动到附近即自校正。
- 非 BMP 字符仍占 2px（UTF-16 码元计数），预览卡片同理。
- 抬到 `^1.26` 的代价（为 `[[screenshots]]`）：1.25 及更早的 IDE 装不上 0.3.2。市场侧的正规做法是保留旧版本的 `[[versions]]` 条目（0.3.1 给 1.19–1.25，0.1.x 给更早的 IDE），让旧 IDE 用旧版。

## 7. 测试与发布

发布评审后（0.3.1）：vitest 去掉 hide/state 相关断言，改为「超阈值即 degrade、从不发 `{op:"state"}`、换文件自动恢复」；cargo test 删掉 `state_report_sets_hidden_from_size_rules`，`enabled` 总开关的 hidden 直接由 activate/settings-changed 验证，并去掉 `large_file_mode` 相关行。具体计数见下。

68 个 vitest（node 环境、无 DOM，靠 fake 桥接与记录型 ctx）：布局数学与夹取、坐标↔行号往返、行模型（折行数、折叠隐藏、增删行后保留已知、软换行开关）、`columnX` tab 展开、侧栏与选区/光标的绘制与 alpha（含新 MUTED/TOKEN 值）、px 参数化与 degrade、缺失区间返回、懒加载去重、过期写回、1.19 各事件、老宿主缺 op 时的退化路径、折叠即时生效 + 折行延迟重读、拖拽/点击/滚轮、按帧合并重绘、`normalizeConfig` 夹取、`sliceLens/dedentLines`、ready/lens-show/lens-hide 消息流与悬停 payload。

7 个 cargo test（SDK MockHost）：设置夹取与枚举白名单、activate/ready 推 config 与播种上下文、enabled=false 总开关经 activate 设定且面板消息（含旧 `state`）动不了 hidden、悬停关时 settings-changed 清 lensVisible、lens-show 原样转发 + lensVisible、关预览时不转发、settings-changed 重推。

发布前：`bash build.sh`（页面 → `web/`，wasm → `dist/plugin.wasm`）→ `openidea-plugin check .` → `openidea-plugin pack . --key <publisher>.key --publisher sugar-is-everythong` → 附到 release 并在注册表加 `[[versions]]`。完整步骤、CLI 版本要求与坑见 [docs/RELEASE.md](docs/RELEASE.md)。`dist/` 与 `web/` 都已 gitignore。
