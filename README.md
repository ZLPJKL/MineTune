# MineTune

> **MineTune 是 [Mineradio](https://github.com/XxHuberrr/Mineradio) 的非官方二创版本（Fork），不是 Mineradio 官方版本，也不代表原作者立场。**
>
> - 原作者：**XxHuberrr**
> - 原项目：<https://github.com/XxHuberrr/Mineradio>
> - 原作者停更说明：<https://github.com/XxHuberrr/Mineradio-paused>
> - 许可证：**GPL-3.0-only**（沿用原项目）
>
> 原作者已公开说明允许个人玩家自由使用、修改和修复 bug，本项目在此基础上做个人二创。
> 使用前请完整阅读 **[免责声明（DISCLAIMER.md）](./DISCLAIMER.md)**，安装或运行即表示你已阅读并同意。

MineTune 是一款 Windows 桌面沉浸式音乐播放器：搜索播放、歌词舞台、粒子视觉、3D 歌单架与完整桌面模式组合成一个更接近现场感的私人音乐空间。本项目基于 **Mineradio 2.2.0** 源码，保留原有全部核心体验，并做了命名、稳定性与工程流程上的整理。

**当前版本：1.3.0**（Tag `v1.3`） · **下载：** [Releases · MineTune v1.3](https://github.com/ZLPJKL/MineTune/releases/tag/v1.3)（`MineTune-1.3.0-Setup.exe` / `MineTune-1.3.0-Portable.exe` 与 SHA-256 校验文件）

> 软件内更新检查只查询本仓库 Releases，不会拉取原作者仓库；安装包仅在本仓库发布，未做代码签名，SmartScreen 可能提示；其他第三方“MineTune 下载站”均非本项目渠道。

## 核心特性

- 首页包含每日推荐、平台推荐、继续听、听歌画像和我的歌单入口
- 完整桌面模式保留播放器、主页、歌单和桌面交互
- 支持本地 MP4 与 Wallpaper Engine 视觉内容
- 播放后切换到 Emily / 默认播放态视觉，歌词舞台与粒子舞台同步工作
- 基于节奏的电影镜头视觉系统
- 面向长播客和 DJ 曲目的专属视觉模式
- 歌词舞台、自定义歌词、歌词位置与视觉控制
- 自定义专辑封面上传与裁剪
- 右键唤起 3D 歌单架，支持歌单队列浏览
- 网易云音乐账号、搜索、歌单、播客等体验接入
- QQ 音乐搜索、登录态与音源补充接入
- 汽水音乐扫码登录与本地曲库接入
- 本地音乐库、内置歌单与 Cuefield AutoMix（可选）

## 运行与构建

需要 Windows 10/11 x64 与 Node.js 22+。

```bash
npm install
npm start            # 开发运行（Electron）
npm test             # 单元 / 静态回归测试（185 项）
npm run check        # 快速静态自检
npm run check:full   # 静态 + 离屏 Electron 冒烟 + 真实主进程启动检查
npm run build:win    # NSIS 安装包 -> dist/
npm run build:win:dir # 免安装目录 -> dist/win-unpacked/
```

> 如果终端里存在 `ELECTRON_RUN_AS_NODE=1`，Electron 会退化成纯 Node，导致 `check:full` 与打包产物行为异常。运行前执行 `$env:ELECTRON_RUN_AS_NODE = $null`（PowerShell）。

## 数据与隐私

- 用户数据目录：`%APPDATA%\MineTune`（改名后与旧 Mineradio 的数据目录相互独立）
- 节奏分析缓存默认位于 `D:\MineTuneCache`（无 D 盘时回退到用户数据目录）
- 登录 Cookie、令牌、搜索历史、自定义封面/歌词、节奏分析缓存等**只保存在本机**
- 更多说明见 [PRIVACY.md](./PRIVACY.md)

## 第三方音乐平台说明

MineTune 不是网易云音乐、QQ 音乐、汽水音乐（抖音）或任何音乐平台的官方客户端，也不隶属于任何音乐平台。

项目中的第三方平台接入仅用于个人学习、本地客户端体验和用户自有账号的播放辅助。请遵守对应平台的用户协议、版权规则和会员权益规则。本项目不会提供绕过付费、绕过会员、破解音质或重新分发音乐内容的能力。

## 致谢

- **原作者**：XxHuberrr —— Mineradio 的主要设计与开发者，本项目的全部基础来自其开源工作。
- **emily**：Mineradio 早期视觉底层想法与 `emily` 视觉预设改进方向的共创者与灵感来源之一。
- **小天才e宝、应春日、锋将军、軌跡、林中、骊、风痕、花椰菜🥦**：在 Mineradio 早期体验、测试反馈与发布准备中的帮助。
- 第三方开源项目与社区移植说明见 [NOTICE.md](./NOTICE.md) 与 [docs/THIRD_PARTY_PORTS.md](./docs/THIRD_PARTY_PORTS.md)。

## 版权与授权

- 原始项目 Copyright (C) 2026 **XxHuberrr**，采用 **GPL-3.0** 授权，详见 [LICENSE](./LICENSE)。
- Mineradio 名称、MR Logo、原始界面视觉设计与原创视觉表达归原作者所有。
- MineTune 名称仅用于区分本二创版本；本二创项目的修改部分同样以 GPL-3.0 授权发布。
- 完整免责与授权说明见 [DISCLAIMER.md](./DISCLAIMER.md)。
