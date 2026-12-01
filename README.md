# code-map

A minimap beside every text editor, in the spirit of CodeGlance Pro: the whole
file at three pixels per *visual row*, coloured with the editor's own syntax
colours, with the caret, the problems, the VCS changes and the visible area
marked on it.

中文简介：每个文本编辑器右侧的代码缩略图（CodeGlance 式），用编辑器真实的语法着色；
标记光标与选区、错误/警告、Git 改动色条，半透明色块标示可见区域，可拖拽、点击跳转、
滚轮滚动编辑器；背景与编辑区同色，右缘有分割线。宽度 120、每个视觉行 3 像素为固定参数。

- **Drag the tinted block** to scroll the file; the block deepens while held.
- **Press anywhere else** on the map to centre the editor there.
- **Wheel over the map** scrolls the editor, not the map.

## What the map shows

| Layer | Where | From |
| --- | --- | --- |
| Syntax colours | the text itself, faint grey for plain text and comments | `editor.highlights`, 2000 lines per call |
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
layout settles, so typing does not restyle it every frame.

The map slides when the file is taller than the panel, so the block always stays
inside it. The map carries no colour of its own: the page paints the IDE's editor
background (an undeclared iframe background would show up white) and the IDE
draws the separator on the editor side, so the map draws its own 1px line on the
right to keep clear of the activity bar. Colours are fetched lazily for the lines
the panel shows and refreshed when the IDE invalidates them. Switching tabs loads
the new file, a non-text editor hides the panel, and a theme change recolours
every layer.

Grant: `editor.read`. **Needs the plugin API 1.19**, so OpenIDEA builds before the
one that ships it refuse the install — keep the 0.1.x package listed for them. The
panel is a web page only — no WebAssembly component — and declares one
`editorPanels` contribution, 120 pixels wide at the right edge of each editor group.
Every 1.19 call is optional: a host that does not answer it just gets the plain map.

## What this plugin does not do

- No settings: width (120) and pixels per row (3) are fixed at declaration time,
  and no layer can be turned off. A toggle needs a wasm side and a settings page.
- No drag-resize: `editorPanels` has no resizable field and the bridge has no op
  to change a panel's width, so a plugin cannot offer it.
- No hover preview of the original text, and no search-result or bookmark marks:
  the editor-panel bridge exposes neither.
- No re-wrapping of the text: `editor.wrapped` says how many rows a line takes but
  not where it breaks, so a soft-wrapped line is drawn as one band across its own
  columns instead of as the rows the editor shows. A Markdown file therefore reads
  as unusually tall blocks — the height is the real one, the shape is not.
- Rows of lines far outside the viewport are the editor's *estimate* until it
  draws them, so a very long wrapped paragraph can shift the map slightly until
  you scroll near it.

## Building

From the repository root:

```sh
pnpm --dir web-src install --frozen-lockfile
pnpm --dir web-src build
pnpm --dir web-src test
```

The first command installs `web-src/` (its `pnpm-lock.yaml` is committed); the
second builds the page into `web/`, which is gitignored but must exist before
packaging. The tests run in node against recording fakes of the canvas and the
bridge; no DOM is needed.

Install it through Settings › Plugins › Install from Disk — the plugin folder, a
`.zip` of it (`plugin.toml`, `icon.svg`, `README.md`, `LICENSE` and `web/` at the
root, which is exactly what `pack` puts in the package), or the signed
`sugar-is-everythong.code-map-0.2.0.oiplugin` from a release.
See the [plugin guide](https://github.com/l0ng-ai/openidea/blob/main/plugins/README.md)
and [docs/API-1.19.md](docs/API-1.19.md) for the bridge this plugin is written against.
