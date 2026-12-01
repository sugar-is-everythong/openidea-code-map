# OpenIDEA 插件 API 1.19 速查（给协作 AI 的交接文档）

> 这份文档是把 IDE 源码里读到的事实抄出来的快照，**不需要再打开 IDE 仓库**就能改这个插件。
> 快照来源：OpenIDEA 主仓库工作区（`D:\我的开发\openidea`），2026-12 的 HEAD。
> 每条都给了源码位置，怀疑过时再去核实那一条。

## 1. 版本与安装

| 事实 | 值 | 位置 |
| --- | --- | --- |
| 当前插件 API（engine）版本 | **1.19.0** | `crates/ide-extension/src/manifest.rs:37` (`ENGINE_VERSION`) |
| 已发布安装包 v0.1.47 | API **1.10.0** | tag `v0.1.47` |
| manifest 版本检查 | `engines.openidea` 不匹配 → **安装失败** | `manifest.rs:366-374` |
| 组件 ABI 检查 | 只要求组件的 WIT 接口 ≤ 宿主实现（1.10 组件能跑在 1.19 上） | `crates/ide-plugin/src/runtime.rs:729-742` |

写 `engines.openidea = "^1.19"` = `>=1.19.0 <2.0.0`：**0.1.47 之类的旧 IDE 装不上**。
注册表可以保留多个 `[[versions]]`，旧 IDE 会挑它能加载的最后一个版本，所以「新旧并存」是正规做法。

## 2. 编辑器面板的页面桥 `window.openidea.editor`

纯 web 插件（无 wasm）能做的事 = 这个桥的 op。`[[contributes.editorPanels]]` 的字段只有
`{ id, web, width, when?, frames? }`（`deny_unknown_fields`），`width` 40..=400，
**没有 resizable/resize**——面板宽度不可拖，这是插件层的硬限制。

### 2.1 1.10 就有

| 成员 | 返回 / 载荷 | 备注 |
| --- | --- | --- |
| `get()` / `onTarget(fn)` | `{ path, language, version, lineCount }` 或 `null` | 切换 tab、组内换文件、无编辑器时触发 |
| `document.get()` / `document.onChange(fn)` | `{ version, text }` | 面板内只读，`edit`/`replace` 会 reject |
| `viewport()` / `onViewport(fn)` | `{ firstLine, lastLine, lineCount, scrollTop, scrollHeight, clientHeight }` | 行号 0 基、**可为小数**；像素是滚动几何 |
| `scrollTo(line)` | — | `line` 可为小数，把该行顶到可视区顶部 |
| `scrollBy(pixels)` | — | 正值向下 |
| `highlights(from, to)` | `[{ from, to, color }][]` | **每次 ≤2000 行**；列是 UTF-16 码元 |
| `onHighlights(fn)` | `{ fromLine, toLine }` | 这些行颜色可能变了 |
| `window.openidea.theme` | `{ dark, vars }` | `onThemeChange(fn)` 换肤 |
| `saveFile()` / `openFile()` | — | 与地图无关 |

### 2.2 1.19 新增（本插件正在用）

| 成员 | 返回 / 载荷 | 语义 |
| --- | --- | --- |
| `get()` 多了 `tabSize` | number | 编辑器给一个 tab 的宽度；`onTarget` 也会在 tab 尺寸变化时触发 |
| `problems()` / `onProblems(fn)` | `[{ line, lastLine, severity }]` | severity ∈ `error \| warning \| weakWarning`，0 基行号，就是标记条里的诊断 |
| `folded()` | `[{ fromLine, toLine }]` | `fromLine` 是仍可见的那行（显示占位符），`toLine` 是被隐藏的最后一条；嵌套折叠会被合并 |
| `wrapped(from, to)` | `number[] \| null` | 每行占几个视觉行；**软换行关闭时返回 null**；被折叠隐藏的行是 0；每次 ≤2000 行 |
| `onLayout(fn)` | `{ folded, softWrap }` | 折叠变化、软换行开关、可能改变折行数时触发 |
| `selections()` / `onSelections(fn)` | `[{ anchor: {line, column}, head: {line, column} }]` | **主选区在前**；`anchor == head` 就是光标；列是 UTF-16 码元 |
| `changes()` / `onChanges(fn)` | `[{ line, lastLine, kind }]` | kind ∈ `added \| modified \| deleted`；`deleted` 时 `lastLine == line`，标记在被删文本**下方那行**的位置 |

参考实现（宿主侧，权威）：
- op 名单与参数校验：`src/features/plugins/views/WebView.tsx:483-510`（`fromLine/toLine` 必须是非负整数、`to ≥ from`、跨度 ≤ 2000）
- 数据结构注释：`src/features/plugins/views/WebView.tsx:99-137`
- 取值实现：`src/features/plugins/views/editorPanel.tsx:205-371`
- 页面侧包装：`src/features/plugins/views/frame-bridge.js:158-195`

**事件都按动画帧合并**（一帧内多次变化只发一次），所以插件里自己再 rAF 合并一次即可。

## 3. 页面能拿到的主题 token

`window.openidea.theme.vars` 只有白名单里的变量（`src/features/plugins/views/frame.ts:33-53`），
值已解析成具体颜色（iframe 里没有 IDE 样式表，`var()` 无用）：

```
--openidea-bg  --openidea-bg-elevated  --openidea-bg-hover  --openidea-bg-selected  --openidea-bg-input
--openidea-fg  --openidea-fg-strong  --openidea-fg-muted
--openidea-border  --openidea-accent  --openidea-fg-on-accent  --openidea-link  --openidea-focus-ring
--openidea-danger  --openidea-warning  --openidea-success  --openidea-info
--openidea-change-added  --openidea-change-modified  --openidea-change-deleted   ← 1.19，取自 --gutter-*
--openidea-font-ui  --openidea-font-mono  --openidea-font-size
```

约定：页面背景写 `background: var(--openidea-bg, transparent)`（`--openidea-bg` = `--bg-island`
= 编辑区背景）。不声明背景会得到 iframe 的白底——这个坑踩过。

## 4. 其它 1.19 能力（file-mark 那边用得上）

- 装饰（`wit/decorations.wit`）：`set-styled` + `decoration-colors`（1.17）**只对编辑器装饰有效**；
  树装饰仍是 `set-file`（徽章/样式/tooltip）、`set-file-note`（1.7，名字后一行文字）、
  `set-file-icon`/`set-file-icons`（1.8）。
  **颜色 + 备注在树上依旧互斥**：`src/features/plugins/decorations.ts:87-114` 每次 `updateTree`
  覆盖整条记录，`src/workbench/contributions.ts:1330-1338` 的合并用 `{...out, ...d}` 展开显式
  `undefined`，后写的字段会抹掉前一个。跨插件也一样。
- 文件监听：`watch-paths` / `watched-files-changed`、`subscribe-paths-with-options`（带 debounce）、
  `project.generation`、`invoking-project`、`vcs.roots`。
- 交互面：`dialogs` / `overlays` / `runAnything`（1.18）、`status-menu-entry`、
  `SearchProvider`（`wit/search.wit`）、`pick_file`、`read_clipboard`（能力 `ClipboardRead`，Medium）。
- 设置：`[contributes.settings]` + `settings.get`（1.10 就有）、`settings.open` /
  `settings.open-permissions`、`settings-changed`（1.19）。
- `[capabilities.reasons]`（1.19）：给每个高权限能力写一句理由，安装时展示；单条 ≤500 字符
  （`MAX_CAPABILITY_REASON`，`manifest.rs:39`）。
- 命令面板菜单：**没有 `group` 字段**，插件无法给上下文菜单加分组分割线（1.10 和 1.19 都没有）。

## 5. 发布（注册表 `l0ng-ai/openidea-plugins`）

1. `openidea-plugin keygen alice.key` → 公钥写进 `publishers/<id>.toml`；
2. `openidea-plugin build`（有 wasm 组件时）+ `openidea-plugin pack . --key <key> --publisher <id>`；
3. 把 `.oiplugin` 附到**自己仓库**的 release，算 `sha256`；
4. PR 到注册表：`publishers/sugar-is-everythong.toml`（首次）+ `plugins/sugar-is-everythong.code-map.toml`：

   ```toml
   repository = "https://github.com/<you>/code-map"
   suggest = ["..."]        # 可选，≤8 个项目相对路径，命中时进 “Suggested for This Project”

   [[versions]]
   version = "0.2.0"
   package = "https://github.com/.../releases/download/v0.2.0/sugar-is-everythong.code-map-0.2.0.oiplugin"
   sha256 = "<sha-256>"
   ```

5. CI 会下载、校 sha256、跑 `openidea-plugin check`、验签，然后合进 `index.json`（一小时内进市场）。
   新版本 = 加一个 `[[versions]]` 表，**旧版本留着**：每条记录自己的 `engines.openidea`，旧 IDE 自动挑能加载的最新版本。
   换密钥用 `openidea-plugin endorse`；密钥丢了就找人吊销。

## 6. 改这个插件时的约定

- 页面代码在 `web-src/src`，纯 TS，`pnpm --dir web-src build` 产出 `web/`（gitignore 了，打包前必须存在）。
- 逻辑拆成可测模块：`map.ts`（几何/行模型）+ `render.ts`（只依赖 `PaintContext` 接口）+
  `main.ts`（状态机与事件），`testing.ts` 提供记录型 canvas 假对象，`vitest` 在 node 里跑，不需要 DOM。
- 1.19 的桥成员在类型里都是**可选**的：老宿主不回答，页面就退化成没有标记层的地图（别无条件 await）。
- 别改 IDE 仓库的任何文件；它只是参考。
