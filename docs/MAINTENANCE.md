# 维护说明（MineTune 二创版）

本仓库是 **Mineradio** 的非官方二创版本，上游已停更、作者公开源码供二创。以下是接手开发时需要知道的运行方式、设计决策与本次整理记录。原作者与项目地址见 [DISCLAIMER.md](../DISCLAIMER.md)。

> 源码文件夹在桌面的 `ZZZ\MineTune`；已安装的运行目录在 `%LOCALAPPDATA%\Programs\MineTune`，桌面与开始菜单的快捷方式都指向后者。

## 环境要求

- Windows 10/11 x64
- Node.js 22+（本机验证于 Node 24 / npm 11）
- 首次拉取后执行 `npm install`

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 以 Electron 启动桌面端 |
| `npm test` | 运行 `tests/*.test.js` 全部单元/静态回归测试 |
| `npm run check` | 快速静态自检（不启动 Electron，约 10 秒） |
| `npm run check:full` | 完整自检：静态检查 + 离屏 Electron 渲染冒烟 + 真实主进程启动恢复检查（约 1 分钟） |
| `npm run build:win` | 生成 NSIS 安装包到 `dist/` |
| `npm run build:win:dir` | 只生成免安装目录 `dist/win-unpacked/` |

注意：如果当前终端设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成纯 Node，`npm run check:full` 与打包后的冒烟会失败。运行前先清除该变量：

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
```

## 品牌与身份

- 当前版本：**1.3.1**（Tag `v1.3.1`，基于上游 Mineradio 2.2.0 源码）
- v1.3.1 Release 资产：`MineTune-1.3.1-Setup.exe`、`MineTune-1.3.1-Portable.exe`（未签名）+ `SHA256SUMS.txt` + GitHub 自动生成的源码归档
- 应用名 / 可执行文件 / 安装器 / 快捷方式：**MineTune**
- 包名：`minetune`；Windows AppUserModelId：`com.minetune.desktop`
- 用户数据目录：`%APPDATA%\MineTune`（与旧 Mineradio 独立，不会自动迁移旧设置）
- 节奏分析缓存：`D:\MineTuneCache`（无 D 盘时回退到用户数据目录）
- 环境变量前缀：`MINETUNE_*`（如 `MINETUNE_LOGIN_EASTER_EGG_GATE_FILE`、`MINETUNE_UPDATE_*`、`MINETUNE_STARTUP_QA_*`）
- 软件内更新：只查询本仓库 `ZLPJKL/MineTune` 的 Release（`provider = "github"`），不下载安装包、不查询上游仓库

改名时保留的受保护标识（不要改写）：

- 域名 `mineradio.cn` / `mineradio.art` / `mineradiobfq.cn`
- 上游仓库 `XxHuberrr/Mineradio`、`XxHuberrr/Mineradio-paused`
- 社区移植仓库 `Wx2yZx/Mineradio-Qishui-QR-Login`、`ww085213/Mineradio-LX-Music`、`SLYysl/cuefield-mineradio`

## 已确认的设计决策（不要当成 bug）

- **Spotify 与酷狗已移除**：`server.js` 对 `/api/spotify/*` 与 `/api/kugou/*` 统一返回 `404 PROVIDER_REMOVED`；前端的登录入口、账号 tab、搜索模式、平台推荐 tab 与搜索/回退清单都已移除，可用平台只剩网易云、QQ 音乐、汽水音乐。1.2.3 起 `spotify-api.js`、`kugou-api.js` 及零调用的登录实现已删除，只保留旧数据迁移/清理与前端旧快照兼容分支。
- **歌词整曲行会停在画面外**：多行模式下，整曲 track 行会为滚动预留位置，屏幕外的行通过 `mesh.visible=false` / 透明度 0 剔除。判断"幽灵译文行"时必须同时满足"可见且有透明度"，不能只看 y 坐标。
- **更新只跳转浏览器**：`/api/update/download`、`/api/update/patch` 固定返回 410；安装包不在客户端内下载。本二创版只查询本仓库 Release，更新按钮只跳转浏览器。
- **登录彩蛋门禁已删除**：不再有登录彩蛋解锁界面，也没有 `MINETUNE_LOGIN_EASTER_EGG_GATE_FILE` 环境变量；登录按钮直接打开登录面板，服务端登录路由不再返回 423。升级自旧版本时用户目录里的 `login-easter-egg.json` 可安全删除。
- **首次启动免责声明**：`public/js/modules/10-shell/06-startup-disclaimer.js` 只弹一次，确认状态存于 localStorage `minetune-disclaimer-accepted-v1`；更新面板底部有"关于 MineTune · 免责声明"可再次打开。自检脚本的 preload 会预置该键，避免遮挡 QA。

## 本次整理记录

1. **自检脚本误报（阻塞完整自检）**
   `scripts/quick-check.js` 把"屏幕外且已剔除的整曲译文行"判定为失控行，导致 `quick-check.bat full` 必然失败。现只统计真正在渲染（`mesh.visible` 且透明度 > 0.02）且距离过远的译文行，并在失败信息里带上行文本/父索引/坐标/透明度。
2. **自检日志全部为空**
   Electron 新版 `console-message` 事件改为单一事件对象，旧写法取不到消息。现同时兼容新旧两种签名。
3. **汽水接口错误码语义**
   `/api/qishui/song/like`、`/playlist/collect`、`/playlist/add-song`、`/album/collect`、`/song/comments` 对缺少参数的请求返回 500。现按 `qishuiWriteErrorStatus()` 区分：缺参数 400、未登录 401、缺少桌面运行时 503、其余 500。
4. **汽水扫码登录在纯 Node 下崩溃**
   `qishui-auth-v6.js` 直接解构 `require('electron')`，在 `node server.js` 下得到 `undefined`，首个 `app.isReady()` 抛出 `Cannot read properties of undefined`。现检测运行时并抛出带错误码的 `QISHUI_QR_ELECTRON_REQUIRED`，HTTP 层返回 503 与可读提示。
5. **扫码失败后状态卡在 pending**
   `createQrCode()` 失败时未复位 `qrPending`，会让已有的有效 Cookie 显示成未登录。现失败即复位（仅当没有更新的一代请求）。
6. **过期测试对齐**
   `tests/home-hero-mp4-platform-recommend.test.js` 仍要求 Spotify 推荐 tab；`tests/lyric-active-line-viewport-fit.test.js` 未接受新增的 `lyricLiveViewportFit` 开关。两处均按当前产品行为修正。
7. **重复旧函数清理**
   `00-preset-archive-data.js` 有 8 个、`06-custom-background-colorlab.js` 有 1 个被后定义覆盖的旧函数，永远不可达；已删除（约 3.4 KB，无行为变化）。
8. **改名 MineTune**
   代码、配置、安装器、界面文案统一改名；新增免责声明（`DISCLAIMER.md` + 应用内弹窗）；关闭软件内更新检查。
9. **删除登录彩蛋门禁**
   移除登录彩蛋解锁界面、桌面端 `login-easter-egg-gate.js`、服务端 423 拦截、相关 IPC 与 CSS（约 16 KB 样式），登录按钮现在直接打开登录面板。

10. **移除酷狗平台**
   `/api/kugou/*` 返回 404；删除搜索模式 KG、登录平台 tab、账号 tab/补登按钮、平台推荐 tab，并从搜索顺序、账号顺序与音源回退清单中移除；1.2.3 起 `kugou-api.js` 与主进程酷狗登录实现已删除。

11. **免责声明调整**
   按维护者要求删除“未获得原作者的官方背书、审核或技术支持”一句，并把平台列表收敛为网易云 / QQ 音乐 / 汽水音乐。

12. **重做应用图标**
    应用图标改为渐变 M + 音符的图形标识（深色圆角底），替代此前的 MT 字母与唱片环方案；ICO 含 16–256 px 多尺寸，安装器头图与侧边图同步更新。


## 已知环境噪音（非产品缺陷）

在 `file://` 或自建 preload 的离屏测试环境里，Electron 自身的 `node:electron/js2c/sandbox_bundle` 会报一条 `Uncaught (in promise) TypeError: Failed to construct 'URL': Invalid URL`。调用栈完全位于 Electron 内部，正常从 `http://127.0.0.1:<port>` 加载的应用不受影响，无需修改业务代码。

## 版本说明规范

- 每个版本的 Release 说明与 `CHANGELOG.md` 只写用户可见的「修复」和「优化」。
- 不写实现细节、测试/CI 流程、工程对话、排查过程或开发计划。
- 下载地址与 SHA-256 属于发布必要信息，可以保留。
- 建议固定结构：`修复` → `优化` → `下载与校验`。

## CI 与发布自动化


- `.github/workflows/release.yml`：推送 `v*` tag 时在 `windows-latest` 上执行 `npm test`、`npm run check`、`npm run build:win`，生成 `SHA256SUMS.txt` 并上传到同名 GitHub Release。
- 可选代码签名：在仓库 Secrets 中配置 `CSC_LINK`（base64 PFX 或证书地址）与 `CSC_KEY_PASSWORD`；未配置时生成未签名安装包，并保留 SHA-256 校验。
- 本地 E2E：`npm run test:e2e` 启动隔离用户目录的 Electron，通过 CDP 验证启动、API 鉴权、登录面板、H 沉浸切换、免责声明和 Cookie 密文落盘。

