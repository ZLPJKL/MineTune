# 维护说明（MineTune 二创版）

本仓库是 **Mineradio** 的非官方二创版本，上游已停更、作者公开源码供二创。以下是接手开发时需要知道的运行方式、设计决策与本次整理记录。原作者与项目地址见 [DISCLAIMER.md](../DISCLAIMER.md)。

> 源码文件夹在桌面的 `ZZZ\MineTune`；实际运行目录由安装器记录在注册表与 `.minetune-install-root` 标记中（已有有效安装沿用原目录，全新安装默认 `D:\MineTune`，没有 D 盘时回退 C 盘的 `%LOCALAPPDATA%\Programs\MineTune`）。桌面与开始菜单快捷方式指向该实际目录。

## 桌面歌词冻结约定（用户明确要求）

**除非用户在当前请求里明确说明要改桌面歌词，否则不要改动桌面歌词的任何行为、交互、命中区、锁定逻辑或视觉。** 修其它功能时也不要顺手"优化"桌面歌词；如因编译、安全等原因必须触碰，先向用户说明并获得明确同意。

当前基线（自提交 `4d3e15d` 起）：

- 锁定态：完全鼠标穿透，不安装裁剪形状，只清一次 shape。
- 解锁态：可拖动区域为**歌词文字 + 提示条周围一圈加宽带**（左右约 30px、上下约 24px）；中键锁定/解锁热区同步覆盖这一圈；远处舞台保持穿透。
- 提示条约悬停 1.5 秒出现，关闭按钮仅提示可见时加入命中区；拖动后记住位置。
- 锁定状态由中键全局轮询与主窗口开关同步；`check:lyrics-hit` 固化上述断言。

## 环境要求

- Windows 10/11 x64
- Node.js 22.12+（Electron 45 的安装要求；本机验证于 Node 24 / npm 12）
- Electron 45.8.3
- 首次拉取后执行 `npm install`

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 以 Electron 启动桌面端 |
| `npm test` | 运行 `tests/*.test.js` 全部单元/静态回归测试 |
| `npm run check` | 快速静态自检（不启动 Electron，约 10 秒） |
| `npm run check:full` | 完整自检：静态检查 + 离屏 Electron 渲染冒烟 + 真实主进程启动恢复检查（约 1 分钟） |
| `npm run check:lyrics-hit` | 桌面歌词命中区实测：真实 Electron 窗口里验证锁定态不下发 shape、解锁态下发歌词文字周围的加宽带/提示矩形（远处舞台必须穿透）可开始拖动、鼠标移动不刷 IPC |
| `npm run check:installer` | 安装流程检查：全新安装 → 运行中覆盖安装 → 卸载 → 目录/注册表/缓存/个人配置检查 |
| `npm run test:e2e` | 隔离用户目录的 Electron 端到端冒烟 |
| `npm run build:win` | 生成 NSIS 安装包到 `dist/` |
| `npm run build:win:portable` | 生成便携版到 `dist/` |
| `npm run build:win:dir` | 只生成免安装目录 `dist/win-unpacked/` |

注意：如果当前终端设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成纯 Node。`npm run check:full` 与 `npm run test:e2e` 会为子进程清除该变量，但直接运行 `check:lyrics-hit`、打包后的手工冒烟或其它需要真实 Electron 主进程的命令前，仍应先清除：

```powershell
$env:ELECTRON_RUN_AS_NODE = $null
```

## 品牌与身份

- 当前版本：**1.4.10**（Tag `v1.4.10`，基于上游 Mineradio 2.2.0 源码）
- v1.4.10 Release 资产：`MineTune-1.4.10-Setup.exe`、`MineTune-1.4.10-Portable.exe`（未签名）+ `SHA256SUMS.txt` + GitHub 自动生成的源码归档
- 应用名 / 可执行文件 / 安装器 / 快捷方式：**MineTune**
- 包名：`minetune`；Windows AppUserModelId：`com.minetune.desktop`
- 用户数据目录：`%APPDATA%\MineTune`（与旧 Mineradio 独立，不会自动迁移旧设置）
- 节奏分析缓存：正式版默认 `D:\MineTuneCache`；内测版默认 `D:\MineTune_BeatCache`（无 D 盘时回退到用户数据目录）
- 环境变量前缀：`MINETUNE_*`（如 `MINETUNE_LOGIN_EASTER_EGG_GATE_FILE`、`MINETUNE_UPDATE_*`、`MINETUNE_STARTUP_QA_*`）
- 软件内更新：只查询本仓库 `ZLPJKL/MineTune` 的 Release（`provider = "github"`），不下载安装包、不查询上游仓库

改名时保留的受保护标识（不要改写）：

- 域名 `mineradio.cn` / `mineradio.art` / `mineradiobfq.cn`
- 上游仓库 `XxHuberrr/Mineradio`、`XxHuberrr/Mineradio-paused`
- 社区移植仓库 `ww085213/Mineradio-LX-Music`、`SLYysl/cuefield-mineradio`

## 已确认的设计决策（不要当成 bug）

- **平台范围**：1.4.0 起可用平台为网易云、QQ 音乐、酷狗音乐。汽水音乐已整块移除：`/api/qishui/*` 不再存在，登录凭证/配置文件和 `persist:minetune-qishui-auth-v6` 会话会在启动时清理；`qishui-api.js`、`qishui-auth-v6.js`、`qishui-qr-login.js`、`qishui-auth-v6/`、`qishui-audio-decryptor/` 已删除。`spotify-api.js` 仍不应恢复为可用入口，`/api/spotify/*` 保持 `404 PROVIDER_REMOVED`。
- **歌词整曲行会停在画面外**：多行模式下，整曲 track 行会为滚动预留位置，屏幕外的行通过 `mesh.visible=false` / 透明度 0 剔除。判断"幽灵译文行"时必须同时满足"可见且有透明度"，不能只看 y 坐标。
- **更新只跳转浏览器**：`/api/update/download`、`/api/update/patch` 固定返回 410；安装包不在客户端内下载。本二创版只查询本仓库 Release，更新按钮只跳转浏览器。
- **登录彩蛋门禁已删除**：不再有登录彩蛋解锁界面，也没有 `MINETUNE_LOGIN_EASTER_EGG_GATE_FILE` 环境变量；登录按钮直接打开登录面板，服务端登录路由不再返回 423。升级自旧版本时用户目录里的 `login-easter-egg.json` 可安全删除。
- **首次启动免责声明**：`public/js/modules/10-shell/06-startup-disclaimer.js` 只弹一次，确认状态存于 localStorage `minetune-disclaimer-accepted-v1`；更新面板底部有"关于 MineTune · 免责声明"可再次打开。该 localStorage 与 `safeStorage` 加密钥匙（`Local State`）都在稳定 Chromium sessionData 内，不要放回会随升级清理的缓存目录。自检脚本的 preload 会预置该键，避免遮挡 QA。
- **Chromium sessionData 必须固定在稳定用户目录**：1.4.1 起 `chromiumSessionDataPath()` 固定返回 `%APPDATA%\MineTune\chromium-profile`，不随可配置缓存根目录移动。历史版本曾把 sessionData 放在 `D:\MineTuneCache\chromium\MineTune`，而安装器每次覆盖升级都会删该缓存目录，导致 `safeStorage` 的 oscrypt 钥匙丢失、`secret.key` 被误判为损坏并轮换（所有 `.cookie` 解不开），也清掉了免责声明 localStorage。启动时 `migrateLegacyChromiumSessionData()` 会把旧缓存目录中的 profile 移/复制到稳定目录；安装器 `customCheckAppRunning` 必须在关闭旧实例后、旧卸载器清理缓存前调用 `MineTunePreserveLegacyChromiumProfile` 先复制旧 profile（`customInit` 太早，旧 app 仍可能锁住文件）。
- **CSP 必须保留 `worker-src 'self' blob:` 并维持默认自限**：节拍分析把 MusicTempo 跑在由 Blob URL 创建的 worker 里，缺了 `blob:` 时 worker 能建但立刻报错，异常被吞掉后全站只剩频带启发式（表现为"鼓点/运镜没以前准"）。`npm run test:e2e` 里有真实 worker 往返断言守着这条。CSP 现在是 `default-src 'self'`、`connect-src 'self'`、`media-src 'self' blob: data: minetune-local:`、`img-src` 仅放行本地协议/内置资源和各音乐平台封面 CDN；新增第三方接口或 CDN 时必须同步维护白名单，不要用 `*` 或去掉 `default-src`。可选的手势（MediaPipe）与 AI 深度（@xenova/transformers）运行文件固定版本放在 `public/vendor/mediapipe/` 与 `public/vendor/transformers/`，由同源静态资源提供；`script-src` 只需 `'self'`、`'unsafe-inline'` 与 `'wasm-unsafe-eval'`，不要再向第三方 CDN 放开脚本来源或加入 `'unsafe-eval'`。
- **主窗口启用 sandbox，HTML 输出统一转义**：主窗口 preload 只通过受信任 IPC 使用剪贴板（`minetune-clipboard-read-text` / `minetune-clipboard-write-text`），不要在 preload 里直接 `require('electron').clipboard`。`escHtml` 必须转义 `& < > " '`，封面/头像等 URL 进入 `innerHTML` 前必须调用 `escHtml`；不要在模板字符串里直接拼 URL、昵称或外部平台返回的字段。
- **高刷新率下 Chromium 150+ 关闭 SVG 玻璃折射滤镜**：Chromium 150 起，给大量控件使用 `backdrop-filter: url(#…)` 会把 Windows 240Hz 屏幕上的主帧率从 240fps 拖到约 50–60fps，表现为 DIY 控制台/歌单面板点击发粘、面板开关和 3D 歌单详情关闭动画发慢。`supportsControlGlassSvgFilter()` 在 `Chrome/150+` 返回 false，回退到普通 `blur()` 玻璃；不要在性能回归修复前恢复这一路径。若未来 Chromium 修复，应先在 240Hz 真机上对比基线帧率再调整版本阈值。
- **登录 Cookie 导出与网络定位**：`minetune-export-login-cookie` 会先在主进程弹出不可被页面脚本绕过的明文风险确认；不要删除该系统确认，也不要把 Cookie 明文写入日志。使用明文 HTTP 的 IP 定位接口已移除，具体天气功能继续使用 HTTPS 的 Open-Meteo 或用户提供的坐标。
- **出站抓取在校验后锁定 IP**：`security/network-guard.js` 先校验协议、重定向、端口和所有 DNS 解析地址，再把已校验地址交给 `undici.Agent` 的 `connect.lookup`，后续 TCP 连接不会重新解析域名，避免 DNS 重绑定 TOCTOU。`undici` 是运行时依赖，缺失时外发请求会直接失败（`OUTBOUND_DNS_PINNING_UNAVAILABLE`），不会退回裸 `fetch`；测试只能通过 `testFetchImpl` + `allowUnpinnedFetch` 显式绕过。`/api/cover`、`/api/audio`、DJ 分析和播放 URL 探针都必须走这层校验；打包时不要移除 `undici`。**代理 fake-IP 兼容**：TUN 代理会把公共域名解析到 `198.18.0.0/15`；只有 `isProviderMediaCdnHostname()` 列出的官方音乐媒体 CDN 后缀（网易云 `music.126.net`；QQ `qqmusic.qq.com` / `aqqmusic.tc.qq.com` / `y.qq.com` / `y.gtimg.cn` / 头像 `qlogo.cn`；酷狗 `kugou.com`）在这个网段内可以连接；其他主机、回环、内网地址和任意 IP 字面量仍必须拒绝。不要加入没有实际音频/封面/头像用途的网页资源、登录脚本或已移除平台的域名（汽水的 `qishui.com` / `douyinvod.com` / `douyinpic.com` / `byteimg.com` 已移除）；不要把判断放宽成任意域名。
- **写接口使用 POST 与来源校验**：`/api/logout`、`/api/qq/logout`、`/api/kugou/logout`、`/api/login/cookie`、`/api/qq/login/cookie`、`/api/kugou/login/cookie`、`/api/kugou/song/like`、`/api/kugou/playlist/add-song`、收藏/喜欢、创建歌单、加歌、评论点赞等写接口只接受 POST（其他方法返回 405）。所有非 GET/HEAD/OPTIONS 的 `/api` 请求，如果没有 `X-MineTune-Token`/Bearer 令牌，就必须携带应用自己的 `Origin`；带 Cookie 但无 Origin 的写请求返回 403 `WRITE_ORIGIN_REQUIRED`。渲染层用同源 `fetch` 时会自动带 Origin，不要为了方便恢复 GET 写接口。
- **请求与重媒体代理有硬上限**：请求体上限 8 MiB（413）；`/api/cover` 与 `/api/audio` 共享 4 个并发槽并允许排队 64 个，`/api/podcast/dj-beatmap` 并发 1、排队 4，超限返回 429 与 `Retry-After`；`/api/audio` 整条代理上限 1 GiB / 2 小时。等待中的客户端断开必须释放队列项；不要把限流放到鉴权之前。
- **背景媒体统一以 id 存 IndexedDB**：图片和视频上传成功后把 Blob 写入 `minetune-custom-background-v1`，自动存档只写 `{type,id,name,mime,size}`，不写 data URL；IDB 写入失败时标记为 `runtimeOnly` 并明确提示，本次运行可继续显示，但自动存档仍保留上一次可持久背景引用（没有旧引用时才丢弃临时媒体），重启后回退到旧背景。旧存档中的 base64 图片/视频会在启动后迁移到 IndexedDB，然后强制保存一次只含引用的存档；应用背景时要等待 IDB 取回 Blob。启动迁移完成后会清理未引用且不在上传保护中的 Blob，被取消的上传/迁移会删除自己刚写入的 Blob。图片读取失败会提示、冷却重试，自动重试最多 3 次；重置视觉或应用预设会取消尚在进行的背景上传。不要恢复“直接保存 base64 背景”的路径。
- **登录与主窗口的顶层导航有守卫**：主窗口、网易云、QQ（含预热窗口）和酷狗登录窗口都同时拦截 `will-navigate` 与 `will-redirect` 的顶层跳转。酷狗登录窗口只允许 HTTPS 的酷狗域名及其官方 QQ/微信登录链路；弹窗在可信域名时回到当前登录窗口，其他 HTTPS 链接交给系统浏览器，禁止加载未校验页面。修改登录窗口时不要退回只处理 `window.open`。
- **酷狗登录与凭据**：酷狗使用独立 `persist:minetune-kugou-login` 官方网页登录窗口，读取 `.kugou-cookie` 并交给 `kugou-api.js`；`openKugouMusicLoginWindow` / `clearKugouMusicLoginSession` 的 IPC 与 preload 名称必须保持一致。`/api/kugou/*` 包括搜索、推荐 FM、播放地址、歌词、登录状态/保存/退出、歌单、喜欢、加歌；`tests/kugou-login-bridge.test.js`、`tests/kugou-api-resilience.test.js`、`tests/kugou-vip-hardening.test.js` 保护这一链路。汽水登录代码和二维码资源已删除，不要恢复。
- **QQ 播放票据自动续期**：QQ 音乐 `qm_keyst` / `qqmusic_key` 只有约 3 天有效期。`qq-refresh-api.js` 用保存的 `psrf_qqrefresh_token` / `wxrefresh_token` 调用 `music.login.LoginServer/Login`（`loginMode=2`）换新票据，**只允许请求单一固定端点 `u.y.qq.com`**，失败后不得换主机重放同一凭证。只有票据带有有效的 `psrf_musickey_createtime` 且满 24 小时才触发；失败（包括落盘失败）后本次运行不再尝试，并在稳定用户目录写入 `.qq-refresh-state.json`（仅 Cookie 哈希与 24 小时冷却截止时间，不含 Cookie），重启后冷却未过期也不尝试；成功或用户改用新凭据后解除。状态查询最多等 1.2 秒、播放取 URL 最多等 8 秒（单请求超时 7 秒），QQ 取地址请求前端超时为 22 秒；必须保证“续期等待 + vkey + 探测”仍小于前端超时。续期响应校验同账号后必须**先落盘再替换内存凭据**；旧登录分区或旧登录窗口快照不得覆盖同账号更新的票据（`existingQQCredentialIsNewer`）。
- **自定义歌词字体存 IndexedDB**：字体二进制以 data URL 存在 `minetune-lyric-fonts` 的 `fonts` object store，localStorage 的 `minetune-custom-lyric-fonts-index-v1` 只保存 id/name/family/size/savedAt 小索引；旧的 `minetune-custom-lyric-fonts-v1` 全量键会在启动 hydration 时迁移并删除。不要把 data URL 重新塞回 localStorage，否则大字体容易超过配额并在重启后丢失。
- **不可解密的旧凭据先留底，密钥损坏后自愈**：读取 `.cookie`、`.qq-cookie`、`.kugou-cookie` 的密文失败时，先保留一个 `.unreadable-<时间>.enc` 副本，再按未登录处理；内容相同的重复读取不堆积副本，凭据被替换成另一段不可解密密文时会再留一份。若 `secret.key` 存在但无法解析或 DPAPI 解不开，先尝试 `loadBackupKeys()` 中可用的历史密钥并重新包装为当前 key，找不到任何可用备份时才把旧密钥保留为 `secret.key.unreadable-<时间>.enc` 并原子生成新的 DPAPI 包装密钥；读取旧凭据时会尝试历史密钥备份，能用旧密钥解开的立即用当前密钥重新加密。当前密钥可读时不要轮换，也不要删除旧密钥或旧凭据备份。汽水旧凭据会在升级启动时由 `removeQishuiUserDataFiles` / `cleanupRemovedQishuiData` 删除。
- **启动模块包缓存与指针/货架优化**：打包态 `/js/minetune-index-bundle.js` 缓存源码与 ETag，源码运行按文件大小/mtime 签名失效。指针 UI 命中优先使用 `event.target.closest()`，只有合成坐标才调用 `elementFromPoint` 并做 80ms 缓存；关闭的面板不读取 `getBoundingClientRect()`，底部控制条矩形缓存 50ms；货架卡片的屏幕拾取复用向量/排序缓冲。货架 hover cue 只由主循环推进，idle guide 只读取当前值；没有 idle 背景且没有货架 cue 时停止 idle guide 的 rAF 轮询，由主循环负责唤醒。
- **桌面歌词锁定态不下发 shape**：Electron 的 `setShape()` 同时裁剪绘制，锁定态本来就完全鼠标穿透，再设形状只会把提示药丸和鼓点两端切掉。形状只在解锁态生效，范围是歌词文字加提示条周围的一圈加宽区域（横向约 30px、纵向约 24px；既能容易抓住拖动，又不会像整块舞台那样挡住一大片桌面）；关闭按钮的命中区只在提示可见时加入，否则会留下一个看不见却吞点击的洞。
- **桌面歌词锁定默认值的迁移**：1.3.3 把 `desktopLyricsClickThrough` 默认值改成 `true`，但 schema 仍是 `desktop-lyrics-v3`。老存档靠独立标记 `desktopLyricsLockMigration: 'locked-by-default-v1'` 只在缺失时重置这一个开关；**不要直接升 schema 版本**，那会连带重置 cinema/highlight/fps。
- **完整桌面模式的退出入口**：Esc 由主进程负责——桌面模式激活时注册全局 `Escape`，并用焦点窗口的 `before-input-event` 兜底；退出后必须注销，否则会一直抢占系统的 Esc。桌面控制器里另有可见的"退出桌面模式"按钮，与热键、fx 面板共用 `setWallpaperModeFromUi(false)`；渲染层不要再重复接管 Esc。
- **鼠标点击留下的焦点不能劫持空格局内热键**：空格的统一路由在 `10-shell/01-viewport-resize-shortcuts.js` 的 `handleSpaceKeyboardShortcut()` 中，用 document capture 监听，早于按钮原生激活和搜索/封面等目标元素的内联 `onkeydown`。是否让给控件由 `shouldYieldSpaceToFocusedControl()` 决定：真正的文字输入永远让给输入，其他控件只认键盘 Tab 焦点。不要用 `isInteractiveActivationTarget(e.target)` 直接放行所有焦点控件——那会让点击 DIY 后空格再次开关 DIY、点击最小化后空格再次最小化（1.3.10–1.4.2 的回归）。也不要在 Space keydown 里直接查 live `:focus-visible`：Chromium 在随后按键时可能把鼠标聚焦按钮的 live 状态翻成 true，必须在 `focusin` 时缓存焦点来源（`spaceKeyboardFocusTargets`），并在 pointerdown 时移除旧的键盘焦点标记。`04-shelf/06` 的 `isPlaybackSpaceKey` 使用同一谓词；`07-fx/06` 的 `handleConfiguredLocalHotkey` 只对 `isTypingTarget` 为 Space 加这个例外。`03-splash.js` 的 Space 跳过监听必须保持 capture，否则会被统一的 capture Space 路由截停。E2E 用真实 CDP 鼠标/键盘输入覆盖 DIY、键盘 Tab、内联 onkeydown、checkbox、range 与 splash。
- **系统媒体会话（SMTC）**：媒体浮层和硬件媒体键走 Windows 的 System Media Transport Controls。渲染层 `05-playback/19-media-session.js` 通过 `navigator.mediaSession` 发布元数据与播放状态，并注册 play/pause/next/prev/stop/seek；主进程必须保留 `MediaSessionService` 与 `HardwareMediaKeyHandling` 两个 Chromium 特性，否则页面有 `mediaSession` 但 Windows 不会登记会话。渲染层报告可用后，主进程会注销 `globalShortcut` 的三个媒体键（在此之前它们会从所有播放器手里抢键）；只有在渲染层报告不可用时才继续用全局快捷键兜底。
- **桌面歌词窗口可能"建了但没显示"**：透明无边框窗口在启动阶段不保证触发 `ready-to-show`，因此可见性不能只押在它上面。主进程在 `did-finish-load`、每次状态推送和 2.5s 看门狗里都会检查并补 `showInactive()`；渲染层启动 1.6s 后也会再同步一次。看到 `[DesktopLyrics] window was still hidden at …` 属于正常自愈日志。
- **桌面歌词位置记忆**：用户拖动后的窗口位置存在用户目录 `desktop-lyrics-bounds.json`。只由真实拖动路径（`minetune-desktop-lyrics-move-by`）写入；启动定位和滑杆定位都是程序性移动，不能当作偏好保存（Windows 上无边框窗口的 `move` 事件对程序性定位也会触发，不能拿它当用户拖动依据）。每次创建时校验位置仍落在已连接显示器内；改动"桌面歌词高度"滑杆会清除这份记忆，让滑杆重新接管。
- **桌面歌词高度滑杆的两端**：歌词窗口比文字高（上方要留提示药丸和入场动画的空间），文字在窗口内垂直居中。如果要求窗口整体留在屏幕内，"高度"滑杆在顶端/底端就会有一段拖了没反应的死区。因此 `constrainDesktopLyricsBounds()` 对桌面歌词开放 `verticalSlack`（允许窗口上下各探出半个窗口高），让文字中心真正能到达 0.08～0.92 的屏幕高度；拖动保存的位置同样按这个规则校验。
- **后台内存压缩跳过正在显示的部分**：自动压缩（后台每 5 秒的 keepalive、进入后台时的自动触发）会跳过当前可见窗口的渲染进程（桌面歌词、壁纸等）和音频服务，避免它们被清出工作集后又立刻重载；GPU 进程、主进程、最小化的主窗口渲染进程以及网络/视频采集等其余 Utility 服务仍参与自动压缩，以控制总内存。手动"压缩内存"仍然处理全部进程。
- **QA 实例必须独占 Chromium sessionData**：两个 Electron 实例共用同一个 `sessionData`（1.4.1 起默认 `%APPDATA%\MineTune\chromium-profile`）时 profile 会被锁住，浏览器级服务（媒体会话/SMTC）会静默失效，表现为"页内一切正常但 Windows 看不到会话"。用 `MINETUNE_STARTUP_QA_USER_DATA`（它同时隔离 `chromium-profile`）+ `MINETUNE_STARTUP_QA_VISIBLE` + `MINETUNE_STARTUP_QA_CACHE_ROOT` 起独立实例再验证。
- **卸载删不掉文件时保留重试入口**：`RMDir /r` 遇到被占用或被安全软件拦截的文件会静默失败。卸载器现在会先备份 `Uninstall MineTune.exe` 与 `.minetune-install-root`，删除失败时最多重试 6 次，仍失败时把入口文件放回、提示原因并**不删除卸载注册项**，避免出现"应用和功能里没有了、文件还在"；关闭占用后重试即可。`un.MineTuneHasLeftovers` 的结果直接写在 `$0`，调用方不要再 `Pop $0`，否则会误判删除成功。卸载会**始终清理缓存**（正式版 `D:\MineTuneCache`、内测版 `D:\MineTune_BeatCache`、`%APPDATA%\MineTune\cache`、`%LOCALAPPDATA%\MineTune`），`%APPDATA%\MineTune` 里的个人配置与登录状态（含 `chromium-profile`）保留。用户自定义缓存根目录时，应用会在根目录写入带 `appId=<当前应用 ID>` 的 `.minetune-cache-root`，并且只对本次由应用新建的 `lyrics`、`chromium`、`beatmaps`、`native-helper-temp` 写入 `.minetune-cache-dir` 目录所有权标记。卸载器会读取配置、校验根标记的 appId，并只删除带目录标记的缓存目录；用户选择根目录时已经存在的同名文件夹，以及旧版本升级前留下的无标记缓存目录，都不会被递归删除。内测版的 AppData 目录和标记应用 ID 与正式版互相独立。v1.4.1 安装器还会在旧卸载器清理缓存前迁移旧 `chromium` 目录中的 Chromium 资料到 `chromium-profile`，避免本次修复升级再重复掉登录/免责声明。
- **正式包启用 asar**：`app.asar` 减少安装文件数，主进程通过 Node/Electron 的 fs 读取源码与静态资源。应用的 PowerShell 原生 helper 本来就写入临时目录或以 `-Command` 运行，不依赖从 asar 路径直接 `exec` 可执行文件；新增随包原生可执行文件或脚本时，必须改为临时目录执行或配置 `asarUnpack`。
- **安装/卸载前先关闭正在运行的实例**：安装器与卸载器都会按安装目录结束仍在运行的 `MineTune.exe`，避免 exe/dll 被占用导致覆盖安装或卸载失败。
- **安装流程自动化检查**：`npm run check:installer` 会做"全新安装 → 运行中同路径覆盖 → 运行中换目录覆盖并清理旧目录 → 移动/改名后自愈并重装清理 → 不带 `/D` 复用已有安装目录 → 运行中卸载 → 目录/快捷方式/注册表/缓存/个人配置检查"。运行前需关闭已安装的 MineTune；测试使用 `D:\MineTuneQA`、独立用户目录和缓存备份，结束后恢复真实安装的注册表、快捷方式与缓存。验证旧版本升级可用 `-PreviousSetup <旧版 Setup>`。
- **NSIS 路径检测的寄存器陷阱**：安装器的路径辅助函数（Trim/Normalize/Adopted）会改写 `$1`–`$4`。`MineTuneOldInstallPathNeedsQuarantine` 和 `MineTuneExistingInstallPathCanBeAdopted` 必须把中间值放进专用 `Var` 或栈里，不能直接依赖调用方的临时寄存器；否则旧安装会被统统判成“不安全”，导致旧卸载器被跳过、旧目录残留，默认目录也无法复用已有安装。
- **安装界面使用系统标准页面，并恢复原生目录选择**：自定义 nsDialogs 页面在当前 NSIS 模板里可用高度极小（实测约 110px），按对话框单位排版的布局会被裁掉；因此安装位置改用 electron-builder 自带的目录页（`allowToChangeInstallationDirectory: true`），只用一个校验页兜底，正常路径自动跳过。程序仍必须装进独立的 `MineTune` 文件夹：非空且不属于 MineTune 的目录会提示返回重选，默认值仍是已有安装 → `/D=` → D 盘可用时 `D:\MineTune` → 没有 D 盘时 C 盘的 `%LOCALAPPDATA%\Programs\MineTune`（不再自动尝试 E–Z）。强制当前用户安装的模板会在安装模式页的 PRE 里调用 `setInstallModePerUser` 并把 `$INSTDIR` 重置为 per-user 默认，因此 `customInstallmode` 必须在安装器分支自己显式执行这一步、随后调用 `MineTuneUsePreferredInstallDir` 再 `Abort` 跳过安装模式页；不要在顶层定义 `MUI_PAGE_CUSTOMFUNCTION_*`（会先被安装模式页消费）或改 `MUI_PAGE_CUSTOMFUNCTION_PRE`（会被 `skipPageIfUpdated` 覆盖）。已显式指定或已进入过目录页后不要再次覆盖。在目录页只选择盘符（如 `D:\` 或 `D:`）时，`.onVerifyInstDir` 会立即把路径补全为该盘下的 `MineTune` 文件夹；安装时自动创建该文件夹。

## 移动安装目录

- 先完全退出 MineTune（包括托盘和桌面歌词），再移动整个安装文件夹；运行中的 exe/dll 会被锁定。
- 从新位置运行一次 `MineTune.exe` 后，`ensureInstallRegistryEntry()` 会按当前可执行文件路径更新：`HKCU\Software\{GUID}`、`HKCU\Software\MineTune` 与卸载项（`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{GUID}`）的安装位置/卸载命令，以及已存在的桌面、开始菜单和任务栏固定快捷方式。
- 移动后、启动新位置之前，旧快捷方式仍可能指向旧路径；Windows `.lnk` 是绝对路径。
- 卸载器按 `.minetune-install-root` 标记确认目录归属，因此移动或改名后的独立 MineTune 文件夹仍可卸载；用安装器升级时仍建议保留 `MineTune` 文件夹名。

## 本次整理记录

1. **自检脚本误报（阻塞完整自检）**
   `scripts/quick-check.js` 把"屏幕外且已剔除的整曲译文行"判定为失控行，导致 `quick-check.bat full` 必然失败。现只统计真正在渲染（`mesh.visible` 且透明度 > 0.02）且距离过远的译文行，并在失败信息里带上行文本/父索引/坐标/透明度。
2. **自检日志全部为空**
   Electron 新版 `console-message` 事件改为单一事件对象，旧写法取不到消息。现同时兼容新旧两种签名。
3. **1.4.0 平台替换**
   汽水音乐已从代码、资源、路由、界面、测试、白名单和本机旧凭据中整块移除；原来的汽水接口/扫码条目不再适用。酷狗音乐的后端、官方登录窗口和界面入口从移除前版本恢复，并按当前安全/凭据架构适配。
6. **过期测试对齐**
   `tests/home-hero-mp4-platform-recommend.test.js` 仍要求 Spotify 推荐 tab；`tests/lyric-active-line-viewport-fit.test.js` 未接受新增的 `lyricLiveViewportFit` 开关。两处均按当前产品行为修正。
7. **重复旧函数清理**
   `00-preset-archive-data.js` 有 8 个、`06-custom-background-colorlab.js` 有 1 个被后定义覆盖的旧函数，永远不可达；已删除（约 3.4 KB，无行为变化）。
8. **改名 MineTune**
   代码、配置、安装器、界面文案统一改名；新增免责声明（`DISCLAIMER.md` + 应用内弹窗）。当时关闭过软件内更新检查；后续版本已重新开启，仅查询本仓库 GitHub Releases。
9. **删除登录彩蛋门禁**
   移除登录彩蛋解锁界面、桌面端 `login-easter-egg-gate.js`、服务端 423 拦截、相关 IPC 与 CSS（约 16 KB 样式），登录按钮现在直接打开登录面板。

4. **重做应用图标**
    应用图标改为渐变 M + 音符的图形标识（深色圆角底），替代此前的 MT 字母与唱片环方案；ICO 含 16–256 px 多尺寸，安装器头图与侧边图同步更新。


## 已知环境噪音（非产品缺陷）

在 `file://` 或自建 preload 的离屏测试环境里，Electron 自身的 `node:electron/js2c/sandbox_bundle` 会报一条 `Uncaught (in promise) TypeError: Failed to construct 'URL': Invalid URL`。调用栈完全位于 Electron 内部，正常从 `http://127.0.0.1:<port>` 加载的应用不受影响，无需修改业务代码。

## 版本说明规范

- 每个版本的 Release 说明与 `CHANGELOG.md` 只写用户可见的「修复」和「优化」。
- 不写实现细节、测试/CI 流程、工程对话、排查过程或开发计划。
- 不写「下载与校验」段落：文件清单、大小、SHA-256、SmartScreen 提示都不进说明正文，资产由 Release 页面本身承载。
- 固定结构只有两段：`修复` → `优化`。
- 发布正文优先取 `docs/RELEASE_NOTES_<tag>.md`（release 工作流已支持），没有时才会退回自动生成。

## CI 与发布自动化


- `.github/workflows/ci.yml`：推送到 `main`、向 `main` 提 PR 或手动触发时，在 `windows-latest` 上按顺序执行 `npm test`、`npm run check`、`npm run test:e2e`、`npm run check:full`；只读权限，不打包、不上传产物、不发布。
- `.github/workflows/release.yml`：推送 `v*` tag 时校验 tag 与 `package.json` 版本一致，在 `windows-latest` 上执行 `npm test`、`npm run check`、`npm run test:e2e`、`npm run check:full`，然后构建 NSIS 安装包和便携版，生成 `SHA256SUMS.txt`，使用 `docs/RELEASE_NOTES_<tag>.md` 作为说明并上传到同名 GitHub Release；手动触发的 `workflow_dispatch` 只运行检查，不构建或发布。CI 通过 `MINETUNE_SKIP_GPU_QA=1` 跳过依赖 GPU 的 Electron runtime smoke check（该检查仍保留给本地发版前执行）；无 WebGL 启动降级由 `test:e2e` 覆盖，任何环境下 WebGL 上下文不可用时该检查也会明确 `[SKIP]` 而不是挂起。`check:lyrics-hit` 与安装生命周期 QA 仍在发版前本地执行。
- 可选代码签名：在仓库 Secrets 中配置 `CSC_LINK`（base64 PFX 或证书地址）与 `CSC_KEY_PASSWORD`；未配置时生成未签名安装包，并保留 SHA-256 校验。
- 本地 E2E：`npm run test:e2e` 启动隔离用户目录的 Electron，通过 CDP 验证启动、API 鉴权、登录面板、H 沉浸切换、免责声明和 Cookie 密文落盘。设置 `MINETUNE_E2E_EXECUTABLE=dist\win-unpacked\MineTune.exe` 后，同一套断言会针对打包后的可执行文件再跑一遍，用于验证 asar 内的资源读取与模块加载。
