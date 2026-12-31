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

**当前版本：1.4.11**（Tag `v1.4.11`） · **下载：** [Releases · MineTune v1.4.11](https://github.com/ZLPJKL/MineTune/releases/tag/v1.4.11)（`MineTune-1.4.11-Setup.exe` / `MineTune-1.4.11-Portable.exe` 与 SHA-256 校验文件）

> 软件内更新检查只查询本仓库 Releases，不会拉取原作者仓库；更新结果只用于提示新版本并打开对应发布页，不在客户端内下载安装包。安装包仅在本仓库发布，未做代码签名，SmartScreen 可能提示；其他第三方“MineTune 下载站”均非本项目渠道。

## 安装与卸载

- 安装向导使用系统标准页面，并提供“选择安装位置”页，可以自由选择盘符和父目录；程序始终安装在该位置下独立的 `MineTune` 文件夹中（例如选择 `D:\Apps` 会装到 `D:\Apps\MineTune`）。默认沿用已有有效安装目录，否则优先 `D:\MineTune`，没有 D 盘时回退到 C 盘的 `%LOCALAPPDATA%\Programs\MineTune`。
- 如果电脑里已经装过 MineTune（包括被移动或改名的安装），覆盖安装会先清理旧版本的安装目录、快捷方式和卸载登记，不会留下两份安装或重复卸载入口。
- 需要移动时，先完全退出 MineTune（包括托盘和桌面歌词），把整个 `MineTune` 文件夹移到新位置，再从新位置运行一次 `MineTune.exe`；桌面/开始菜单快捷方式和卸载入口会自动更新到新位置。移动后首次启动前，旧快捷方式仍可能指向旧位置。
- 卸载前会关闭正在运行的 MineTune，移除安装目录、快捷方式和缓存；`%APPDATA%\MineTune` 中的个人配置与登录状态默认保留。

## 核心特性

- 首页包含每日推荐、平台推荐、继续听、听歌画像和我的歌单入口
- 完整桌面模式保留播放器、主页、歌单和桌面交互
- 支持本地 MP4 与 Wallpaper Engine 视觉内容
- 播放后切换到 Emily / 默认播放态视觉，歌词舞台与粒子舞台同步工作
- 基于节奏的电影镜头视觉系统
- 面向长播客和 DJ 曲目的专属视觉模式
- 歌词舞台、自定义歌词、歌词位置与视觉控制；桌面歌词会记住上次拖到的位置
- Windows 系统媒体控制（SMTC）：媒体浮层显示曲目、歌手与封面，硬件播放/暂停、上一首、下一首经系统分发，不再独占媒体键
- 自定义专辑封面上传与裁剪
- 右键唤起 3D 歌单架，支持歌单队列浏览
- 网易云音乐账号、搜索、歌单、播客等体验接入
- QQ 音乐搜索、登录态与音源补充接入
- 酷狗音乐官方登录窗口、Cookie 导入与本地曲库接入
- 本地音乐库、内置歌单与 Cuefield AutoMix（可选）

## 数据与隐私

- 用户数据目录：`%APPDATA%\MineTune`（改名后与旧 Mineradio 的数据目录相互独立）
- 节奏分析缓存默认位于 `D:\MineTuneCache`（无 D 盘时回退到用户数据目录）
- 登录 Cookie、令牌、搜索历史、自定义封面/歌词、节奏分析缓存等**只保存在本机**
- 更多说明见 [PRIVACY.md](./PRIVACY.md)

## 第三方音乐平台说明

MineTune 不是网易云音乐、QQ 音乐、酷狗音乐或任何音乐平台的官方客户端，也不隶属于任何音乐平台。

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
