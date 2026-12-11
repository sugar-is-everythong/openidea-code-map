# code-map

A minimap beside every text editor, in the spirit of CodeGlance Pro: the whole
file at three pixels per *visual row* (configurable 2–6), coloured with the
editor's own syntax colours at a light 70%, with the caret, the problems, the
VCS changes and the visible area marked on it — plus a settings panel and a
hover code lens pinned to the left of the map.

中文简介：每个文本编辑器右侧的代码缩略图（CodeGlance 式），用编辑器真实的语法着色（已调浅）；
标记光标与选区、错误/警告、Git 改动色条，半透明色块标示可见区域，可拖拽、点击跳转、
滚轮滚动编辑器；背景与编辑区同色，右缘有分割线。0.3.0 起带设置面板（每行像素、真实视觉行开关、
大文件降级阈值、悬停预览），鼠标在地图上停留会在地图左侧弹出语法高亮的代码预览卡片。

- **Drag the tinted block** to scroll the file; the block deepens while held.
- **Press anywhere else** on the map to centre the editor there.
- **Wheel over the map** scrolls the editor, not the map.

## What the map shows

| Layer | Where | From |
| --- | --- | --- |
| Syntax colours | the text itself — coloured runs at 70% alpha, faint grey words at 16% | `editor.highlights`, 2000 lines per call |
| VCS changes | a 3px lane on the left: green added, blue modified, a tick where text was deleted | `editor.changes` + `--openidea-change-*` |
| Problems | a 3px lane on the right: red error, amber warning, faint hint | `editor.problems` + `--openidea-danger/-warning/-info` |
| Caret | a 1px bar of the editor's own text colour | `editor.selections` |
| Selection | the covered text, at 35% of the accent colour | the same |
| Visible area | a translucent block, 10% of the accent, 20% while dragged | `editor.viewport` |

Rows, not lines: a soft-wrapped line takes as many rows as the editor gives it
(`editor.wrapped`), a folded-away line takes none (`editor.folded`), and a tab is
as wide as the editor draws it (`editor.get().tabSize`). The map therefore stays
in proportion with what the editor actually shows, and the frame lands where the
viewport is. Rows of the whole file are re-read on a 200ms debounce after the
layout settles, so typing does not restyle it every frame. Turning **real visual
rows** off in the settings gives every physical line the same height instead —
soft-wrapped markdown stops producing towers.

The map slides when the file is taller than the panel, so the block always stays
inside it. The map carries no colour of its own: the page paints the IDE's editor
background (an undeclared iframe background would show up white) and the IDE
draws the separator on the editor side, so the map draws its own 1px line on the
right to keep clear of the activity bar. Colours are fetched lazily for the lines
the panel shows and refreshed when the IDE invalidates them. Switching tabs loads
the new file, a non-text editor hides the panel, and a theme change recolours
every layer.

Grant: `editor.read` for the panel and `events` for the wasm relay. **Needs the
plugin API 1.19**, so OpenIDEA builds before the one that ships it refuse the
install — keep the 0.1.x package listed for them. 0.3.0 added a small wasm side:
it pushes the settings to every panel, maintains the `hidden` / `lensVisible`
`when` contexts and forwards the lens payloads to the overlay; it holds no state
of its own. Every 1.19 call is still optional: a host that does not answer it
just gets the plain map, and with no wasm built the page falls back to its
default look.

## Settings

Settings › Plugins › Code Map — everything applies live, no reload. The
numeric options are fixed-value dropdowns (plugin API 1.21 would be needed for
sliders or bounded number fields; free values stay clamped anyway):

- **显示代码地图** — master switch (hides every panel through a `when` context).
- **每行像素** — 2…6, how tall one visual row is.
- **按真实视觉行绘制** — on: rows as the editor draws them (soft wrap tall, folds
  zero); off: one fixed-height band per physical line.
- **大文件行数阈值** — past the limit a file degrades to lanes and marker bars
  only; the panel stays mounted and any smaller file restores the full map.
- **悬停代码预览** — switch, line count (5–21 odd), card width and the gap
  between the card's right edge and the *window's* right edge (the card follows
  the pointer vertically; horizontally it is pinned to the window edge, so
  widen the gap when a right-side tool window or split pushes the map leftward).

## What this plugin does not do

- The hover lens follows the pointer **vertically** but is pinned horizontally:
  host overlays only accept nine window anchors, and a sandboxed panel cannot
  learn its own position in the window, so the card's distance from the window
  edge is the (adjustable) gap setting.
- No drag-resize: `editorPanels` has no resizable field and the bridge has no op
  to change a panel's width, so a plugin cannot offer it.
- No search-result or bookmark marks: the editor-panel bridge exposes neither.
- No re-wrapping of the text: `editor.wrapped` says how many rows a line takes but
  not where it breaks, so a soft-wrapped line is drawn as one band across its own
  columns instead of as the rows the editor shows. A Markdown file therefore reads
  as unusually tall blocks — the height is the real one, the shape is not.
- Rows of lines far outside the viewport are the editor's *estimate* until it
  draws them, so a very long wrapped paragraph can shift the map slightly until
  you scroll near it.

## Building

From the repository root, `bash build.sh` does the whole thing, or run the steps
by hand:

```sh
pnpm --dir web-src install --frozen-lockfile
pnpm --dir web-src build      # tsc --noEmit + vite → web/ (index.html + lens.html)
pnpm --dir web-src test
cargo build --release --target wasm32-wasip2
mkdir -p dist && cp target/wasm32-wasip2/release/code_map.wasm dist/plugin.wasm
cargo test
```

The page build writes `web/`, which is gitignored but must exist before
packaging; the wasm build needs the `wasm32-wasip2` target (`rustup target add
wasm32-wasip2`) and writes `dist/plugin.wasm`, also gitignored. The page tests
run in node against recording fakes of the canvas and the bridge; no DOM is
needed. The Rust tests run against the SDK's MockHost.

Install it through Settings › Plugins › Install from Disk — the plugin folder, a
`.zip` of it (`plugin.toml`, `settings.schema.json`, `icon.svg`, `README.md`,
`LICENSE`, `web/` and `dist/plugin.wasm` at the root, which is exactly what
`pack` puts in the package), or the signed
`sugar-is-everythong.code-map-0.3.1.oiplugin` from a release.
See the [plugin guide](https://github.com/l0ng-ai/openidea/blob/main/plugins/README.md)
and [docs/API-1.19.md](docs/API-1.19.md) for the bridge this plugin is written against.
