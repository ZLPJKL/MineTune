# MineTune 安装器基线

> 当前状态（2026-12）：安装器使用 electron-builder 标准 NSIS 页面；“选择安装位置”使用标准 MUI 目录页，不再使用会被高 DPI 裁切的自绘控件页。

## 当前安装流程

- 目录选择页由 `nsis.allowToChangeInstallationDirectory: true` 启用；可以选择盘符和父目录。
- 程序始终安装到独立的 `MineTune` 文件夹。选中位置后，`MineTuneInstallDirConfirmPage` 会归一化路径（必要时补 `\MineTune`）并校验：
  - 不存在、为空或已经是 MineTune 安装的目录：通过；
  - 非空且没有 MineTune 标记的目录：提示返回上一步重新选择。
  - 校验通过时该页自动跳过；失败时停留在错误页，下一步按钮禁用。
- 默认目录：已有有效安装目录优先，否则按 D–Z 顺序取第一个存在的盘，没有可用盘时回退到 `%LOCALAPPDATA%\Programs\MineTune`。
- 静默安装继续在 `customInit` 中校验同一规则，`/D=` 可指定目录；失败以非零错误码退出。
- 覆盖安装会先由旧版本的卸载器清理旧安装目录、快捷方式和卸载登记，再安装新版本；选择其它目录时也是一致流程，不会留下第二份安装。
- 安装器和卸载器都会先按安装目录关闭运行中的 MineTune；静默安装同样执行。
- 品牌资源保持为 `build/installerHeader.bmp`、`build/installerSidebar.bmp`、`build/uninstallerSidebar.bmp` 与 `build/icon.ico`。

### 为什么不再自绘页面

当前 NSIS 模板的 `nsDialogs::Create 1018` 页面实际可用高度极小（高 DPI 下内容会被裁切），按 300×150 对话框单位排版的欢迎页、目录页和卸载勾选页都会出现文字重叠或控件不可见。除非更换安装器技术栈，否则不要恢复自绘欢迎/目录/卸载页。

## 移动安装目录

1. 先完全退出 MineTune（包括托盘和桌面歌词），再移动整个安装文件夹；运行中的 exe/dll 会被锁定。
2. 把整个 `MineTune` 文件夹移动到新位置，从新位置运行一次 `MineTune.exe`。
3. 应用启动时 `ensureInstallRegistryEntry()` 会用当前路径修复：
   - `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{GUID}` 的安装位置、卸载命令、图标等；
   - `HKCU\Software\{GUID}` 与 `HKCU\Software\MineTune` 的安装位置；
   - 已存在的桌面、开始菜单和任务栏固定快捷方式（`MineTune.lnk`）。

移动后、启动新位置之前，旧快捷方式仍可能指向旧路径（Windows `.lnk` 保存绝对路径）；这是当前已接受的限制。卸载器按 `.minetune-install-root` 标记确认目录归属，因此移动或改名后的独立 MineTune 文件夹仍可卸载；用安装器升级时仍建议保留 `MineTune` 文件夹名。

## 卸载与安全边界

- 安装器只接受独立的 `MineTune` 安装目录，并写入 `.minetune-install-root` 标记；混合目录、盘符根目录和无法识别的目录必须阻止安装。
- 带安装标记的旧安装（包括被移动或改名的目录）会交给它自己的卸载器处理，并清理旧目录与卸载登记。只有没有安全标记、路径也无法确认归属的旧版本才会跳过旧卸载器并清理旧卸载注册表，避免触发不安全的整目录递归删除。
- 卸载器必须先验证当前安装目录带有 MineTune 安装标记，再递归删除该安装目录；任何无法确认归属的路径都必须阻止卸载。
- 删除失败时保留备份的 `Uninstall MineTune.exe` 与标记，放回原目录并保留卸载注册表项，提示用户关闭占用后重试；静默卸载以非零错误码结束。
- 卸载会关闭正在运行的 MineTune，并始终清理缓存（正式版 `D:\MineTuneCache`、内测版 `D:\MineTune_BeatCache`、`%APPDATA%\MineTune\cache`、`%LOCALAPPDATA%\MineTune`）；`%APPDATA%\MineTune` 中的个人配置与登录状态默认保留。界面上不再提供“同时删除个人配置”的勾选。

## 发布前验证

- 改安装器或卸载器后运行 `npm run build:win` 与 `npm run check:installer`（全新安装 → 运行中同路径覆盖 → 运行中换目录覆盖并清理旧目录 → 移动/改名后自愈并重装清理 → 不带 `/D` 复用已有安装目录 → 运行中卸载 → 目录/快捷方式/注册表/缓存/个人配置检查）。验证旧版本升级可运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/installer-qa.ps1 -PreviousSetup <旧版 Setup>`。
- 交互界面发版前手动打开一次安装包，确认标准目录页正常显示；不要为了增加自定义文案/图标恢复自绘页面。
- 移动目录后从新位置启动一次，检查快捷方式、卸载项和安装登记是否都指向新路径。
