# 构建与本地发布说明（MineTune 二创版）

## 本二创项目的发布边界

- 当前版本：**1.1.8**（Tag `v1.1.8`，基于上游 Mineradio 2.2.0 源码）。
- 许可证：**GPL-3.0-only**，详见 `LICENSE`；原作者与项目地址见 `DISCLAIMER.md`。
- **本项目仅在本仓库 GitHub Release 发布 Windows 安装包 `MineTune-<version>-Setup.exe`（未签名）与源码归档**，不提供网盘下载入口；第三方下载站均非本项目渠道。
- 软件内更新检查已关闭（`package.json` 的 `minetune.update.provider = "none"`），不会向上游仓库发起版本查询。
- 如你自行构建并分发，必须遵守 GPL-3.0：保留原作者版权与许可声明、提供完整对应源代码、同样以 GPL-3.0 授权，并自行承担分发责任。

## 构建命令

```bash
npm install
npm run build:win      # NSIS 安装包 -> dist/MineTune-<version>-Setup.exe
npm run build:win:dir  # 免安装目录 -> dist/win-unpacked/MineTune.exe
```

构建前请确认：

1. 终端未设置 `ELECTRON_RUN_AS_NODE=1`；
2. `npm test` 与 `npm run check:full` 全部通过；
3. `package.json` 中的 `productName`、`build.appId`、`win.executableName`、`nsis.shortcutName` 均为 MineTune。

## 上游历史发布流程（存档，仅作参考）

以下内容来自上游 Mineradio 2.2.0 的发布流程记录，其中的版本号、安装包名称、网盘链接与 SHA-256 均属于上游历史产物，**与本二创项目无关，不要用于本项目分发**。

- 上游正式版本：`2.2.0`，Git tag `v2.2.0`
- 上游安装包：`Mineradio-2.2.0-Setup.exe`
- 上游下载入口：夸克盘 / 百度云（提取码 `SJHP`），仅在上游公告中有效
- 上游备用检测依赖 `docs/update/latest.yml`（仅记录版本号与发布时间）

上游历史细节见上游仓库的 `RELEASE.md` 与 `CHANGELOG.md`。
