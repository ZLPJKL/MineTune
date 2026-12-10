# 维护说明（二创向）

本仓库已停更，作者公开源码供二创。以下是本地接手开发时需要知道的运行方式，以及一次缺陷清理的记录。

## 环境要求

- Windows 10/11 x64
- Node.js 22+（本机验证于 Node 24 / npm 11）
- 首次拉取后执行 `npm install`

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 以 Electron 启动桌面端（等同 `electron .`） |
| `npm test` | 运行 `tests/*.test.js` 全部单元/静态回归测试 |
| `npm run check` | 快速静态自检（不启动 Electron，约 10 秒） |
| `npm run check:full` | 完整自检：静态检查 + 离屏 Electron 渲染冒烟 + 真实主进程启动恢复检查（约 1 分钟） |
| `npm run build:win` | 生成 NSIS 安装包到 `dist/` |
| `npm run build:win:dir` | 只生成免安装目录 `dist/win-unpacked/`（无需签名） |

注意：如果当前终端设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成纯 Node，`npm run check:full` 与打包后的冒烟会失败。运行前先清除该变量：

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
```

## 已确认的设计决策（不要当成 bug）

- **Spotify 平台已移除**：`server.js` 对所有 `/api/spotify/*` 返回 `404 PROVIDER_REMOVED`，前端也移除了登录入口与推荐 tab。`public/js` 中仍残留部分 Spotify 代码，属于历史遗留，恢复该平台需要同时恢复服务端路由。
- **歌词整曲行会停在画面外**：多行模式下，整曲 track 行会为滚动预留位置，屏幕外的行通过 `mesh.visible=false` / 透明度 0 剔除。判断"幽灵译文行"时必须同时满足"可见且透明度过低以外"的条件，不能只看 y 坐标。
- **更新只跳转浏览器**：`/api/update/download`、`/api/update/patch` 固定返回 410；安装包不在客户端内下载。
- **登录彩蛋门禁**：桌面端会先清空历史登录态，需在界面输入口令解锁后才能调用登录接口。`MINERADIO_LOGIN_EASTER_EGG_GATE_FILE` 未设置时（例如直接 `node server.js`）门禁放行。

## 本次缺陷清理记录

1. **自检脚本误报（阻塞完整自检）**
   `scripts/quick-check.js` 把"屏幕外且已剔除的整曲译文行"判定为失控行，导致 `quick-check.bat full` 必然失败。现只统计真正在渲染（`mesh.visible` 且透明度 > 0.02）且距离过远的译文行，并在失败信息里带上行文本/父索引/坐标/透明度。
2. **自检日志全部为空**
   Electron 新版 `console-message` 事件改为单一事件对象，旧写法取不到消息，失败时看不到渲染进程日志。现同时兼容新旧两种签名。
3. **汽水接口错误码语义**
   `/api/qishui/song/like`、`/playlist/collect`、`/playlist/add-song`、`/album/collect`、`/song/comments` 对缺少参数的请求返回 500（看起来像服务端崩溃）。现按 `qishuiWriteErrorStatus()` 区分：缺参数 400、未登录 401、缺少桌面运行时 503、其余 500。
4. **汽水扫码登录在纯 Node 下崩溃**
   `qishui-auth-v6.js` 直接解构 `require('electron')`，在 `node server.js` 下得到 `undefined`，首个 `app.isReady()` 抛出 `Cannot read properties of undefined`。现检测运行时并抛出带错误码的 `QISHUI_QR_ELECTRON_REQUIRED`，HTTP 层返回 503 与可读提示。
5. **扫码失败后状态卡在 pending**
   `createQrCode()` 失败时未复位 `qrPending`，而 `getStatus().loggedIn` 依赖 `!qrPending`，会让已有的有效 Cookie 显示成未登录。现失败即复位（仅当没有更新的一代请求）。
6. **过期测试对齐**
   `tests/home-hero-mp4-platform-recommend.test.js` 仍要求 Spotify 推荐 tab；`tests/lyric-active-line-viewport-fit.test.js` 未接受新增的 `lyricLiveViewportFit` 开关。两处均按当前产品行为修正。
7. **新增可执行入口**
   `package.json` 增加 `test` / `check` / `check:full` 脚本；新增 `tests/qishui-error-status.test.js` 覆盖上面第 3、5 项。

## 已知环境噪音（非产品缺陷）

在 `file://` 或自建 preload 的离屏测试环境里，Electron 自身的 `node:electron/js2c/sandbox_bundle` 会报一条 `Uncaught (in promise) TypeError: Failed to construct 'URL': Invalid URL`。调用栈完全位于 Electron 内部，正常从 `http://127.0.0.1:<port>` 加载的应用不受影响，无需修改业务代码。
