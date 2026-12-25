# 打包与发布

## 0. 前置

- **版本号**：`plugin.toml` 和 `Cargo.toml` 的 `version` 一起改。
- **更新说明**：`plugin.toml` 的 `change-notes` 写英文原文；中文放 `locales/zh-CN.json`，键必须和英文原文逐字一致（多行文本连换行一起算）。
- **截图**：`[[screenshots]]` 的 `path` 相对包目录，PNG/JPEG/WebP，每张 ≤1MiB、边长 ≤4096，最多 5 张；`alt` 必填（≤300 字符，英文原文 + 中文译文）。声明截图要求 `engines.openidea = "^1.26"`，更早的 IDE 会拒绝整份清单。
- **CLI 版本要 ≥ 目标 API**：WSL 里的 `openidea-plugin` 是 0.1.56（API 1.19），不认 `[[screenshots]]`；用 IDE 仓库里的 `D:/我的开发/openidea/target/debug/openidea-plugin.exe`（0.1.63 / API 1.26）。

## 1. 构建

```bash
bash build.sh    # web-src → web/，cargo → dist/plugin.wasm
```

## 2. 校验

```bash
openidea-plugin check .
```

## 3. 打包（签名）

```bash
openidea-plugin pack . --key "D:/我的开发/openidea 插件/keys/sugar-is-everythong.key" --publisher sugar-is-everythong
```

产物是 `sugar-is-everythong.code-map-<版本>.oiplugin`。包内只收清单引用的文件加 LICENSE/README，所以图片必须被 `[[screenshots]]` 引用才会进包。

## 4. 算 sha256

```bash
sha256sum sugar-is-everythong.code-map-<版本>.oiplugin
```

## 5. GitHub release

tag 用纯版本号（`0.3.2`，不带 `v`），把 `.oiplugin` 附上去。

## 6. 注册表 PR

仓库 `l0ng-ai/openidea-plugins`，在 `plugins/sugar-is-everythong.code-map.toml` 追加一段，旧版本留着别删：

```toml
[[versions]]
version = "0.3.2"
package = "https://github.com/sugar-is-everythong/openidea-code-map/releases/download/0.3.2/sugar-is-everythong.code-map-0.3.2.oiplugin"
sha256 = "<第 4 步的 sha256>"
```

CI 会下载、校验 sha256、跑 `check`、验签，然后合进 `index.json`。

## 本地试用

```bash
openidea-plugin link .     # 直接加载目录，不用安装
```

同版本号已装时 IDE 可能拒绝覆盖安装，先卸载或用 `link`。

## 坑

- 别跑不带参数的 `openidea-plugin pack`：会打未签名包并覆盖目录里同名的签名包。
- `engines` 抬到 `^1.26` 后，1.25 及更早的 IDE 装不了新版本，靠注册表里保留的旧版本条目继续用。
