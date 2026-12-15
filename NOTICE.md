# NOTICE

## 二创说明（Derivative Work）

本项目 **MineTune** 是 **Mineradio** 的非官方二创版本（Fork），修改与再分发遵循 **GPL-3.0-only**。

- 原作者：**XxHuberrr**
- 原项目：<https://github.com/XxHuberrr/Mineradio>
- 原作者停更说明仓库：<https://github.com/XxHuberrr/Mineradio-paused>
- 原始代码 Copyright (C) 2026 XxHuberrr，许可证全文见 `LICENSE`。

本二创版本仅做命名调整、工程整理与缺陷修复，也不代表原作者观点。完整的免责与授权说明见 `DISCLAIMER.md`。

## 第三方 Libraries

MineTune 使用了以下第三方项目或服务。各项目版权归其原作者所有。

- Electron
- Three.js
- GSAP
- music-tempo
- NeteaseCloudMusicApi
- mpg123-decoder
- MediaPipe (`@mediapipe/camera_utils@0.3.1675466862`、`@mediapipe/hands@0.4.1675469240`，Apache-2.0；运行文件固定版本随应用本地提供，见 `public/vendor/mediapipe/` 与 `public/vendor/transformers/LICENSE`)
- Transformers.js (`@xenova/transformers@2.17.2`，Apache-2.0；浏览器运行文件与 WASM 随应用本地提供，见 `public/vendor/transformers/`；AI 深度模型权重仍从 Hugging Face 下载)

## Community Contributions（上游 Mineradio 的移植说明）

以下内容来自上游 Mineradio 项目及其社区移植，本项目在二创时原样保留相应署名：

- Cuefield AutoMix planner/runtime: adapted for experimental local testing from [SLYysl/cuefield-mineradio](https://github.com/SLYysl/cuefield-mineradio) at revision `c16f05a0bc731a49da7d42c135337fcac58f6dba` (GPL-3.0). The optional remote-feedback component from that repository is not included; MineTune stores Cuefield ratings locally in the current user's data directory.
- Wallpaper Engine local-library detection and import UX: independently adapted from the approach used by [ww085213/Mineradio-LX-Music](https://github.com/ww085213/Mineradio-LX-Music) at commit `a5ef80a219709080700be5b1d00f1ea71a5a2576` (GPL-3.0). MineTune only indexes local `project.json` metadata; it does not execute imported Web/Application projects or replace the user's existing background-media settings.
- Full-desktop main-window mode and home-dashboard information hierarchy: initially adapted from [ww085213/Mineradio-LX-Music](https://github.com/ww085213/Mineradio-LX-Music) at commit `82826df814c32853d99697c0ee60f749a2fcad79`, with the homepage refreshed against `812e2dc2e18bbc263e61dbd0206cb765e003d6e9` (GPL-3.0). MineTune keeps its own provider, queue, playlist, listening-history, WorkerW validation, DPI, lifecycle, and cleanup implementations; see `docs/THIRD_PARTY_PORTS.md` in the corresponding source distribution.
- Qishui Passport Web QR authentication bridge: focused port from [Wx2yZx/Mineradio-Qishui-QR-Login](https://github.com/Wx2yZx/Mineradio-Qishui-QR-Login) at commit `aaadaab7d011714f94fbe45b382ba8dcc7cf17b9` (declared `GPL-3.0-only`). Only the official QR create/poll, security-signing host, session persistence, and second-verification path are integrated; MineTune keeps its own catalogue, playlist, entitlement, and playback adapters. The bundled ByteDance/Qishui web security runtime resources remain the property of their respective rights holders and are used only to interoperate with the user's own official account session.

## Third-party Services

MineTune 可能与网易云音乐、QQ 音乐、汽水音乐等第三方音乐服务进行用户自有账号相关的本地客户端交互。

MineTune 不是任何音乐平台的官方客户端，也不隶属于网易云音乐、QQ 音乐、腾讯音乐娱乐集团或字节跳动。请用户自行遵守对应平台的服务协议、版权规则和会员权益规则。

## Original Design

**Mineradio** 名称、MR Logo、界面视觉设计、启动动画方向、粒子视觉体验和电影镜头系统的产品表达属于原作者 **XxHuberrr** 的原创设计。

emily 作为 Mineradio 早期视觉底层想法与 `emily` 视觉预设改进方向的共创者和灵感来源之一，特此致谢。

感谢小天才e宝、应春日、锋将军、軌跡、林中、骊、风痕、花椰菜🥦在 Mineradio 早期体验、测试反馈和发布准备中的帮助。
