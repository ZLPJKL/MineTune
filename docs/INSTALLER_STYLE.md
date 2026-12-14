# MineTune 安装器基线

> 当前状态（2026-12）：使用 electron-builder 自带的标准 NSIS 页面，不自绘欢迎页、目录页或卸载页。

## 当前安装流程

- 首次安装直接进入标准进度页和完成页；不提供安装目录选择页面。
- 安装目录由 `build/installer.nsh` 决定：命令行 `/D=` 参数优先；否则沿用已注册且通过校验的安装目录；否则按 D–Z 顺序使用第一个存在的盘下的 `MineTune` 文件夹（例如 `D:\MineTune`）；这些盘都不存在时回退到 `%LOCALAPPDATA%\Programs\MineTune`。
- `package.json` 中 `build.nsis.allowToChangeInstallationDirectory` 保持 `false`，避免原生目录页读取旧注册表后回填到 `AppData\Local\Programs\MineTune`。
- 覆盖安装和卸载前都会先检测并关闭运行中的 MineTune（按安装目录匹配）；静默安装同样执行这一步。
- 品牌资源保持为 `build/installerHeader.bmp`、`build/installerSidebar.bmp`、`build/uninstallerSidebar.bmp` 与 `build/icon.ico`。

### 为什么不再自绘页面

当前 NSIS 模板的 `nsDialogs::Create 1018` 页面实际可用高度极小（高 DPI 下内容会被裁切），按 300×150 对话框单位排版的欢迎页、目录页和卸载勾选页都会出现文字重叠或控件不可见。除非更换安装器技术栈，否则不要恢复自绘控件页面。

## 卸载与安全边界

- 安装器只接受独立的 `MineTune` 安装目录，并写入 `.minetune-install-root` 标记；混合目录、盘符根目录和无法识别的目录必须阻止安装。
- 新安装器遇到没有安全标记的旧版本时，跳过旧卸载器并清理旧卸载注册表，避免触发旧安装包的整目录递归删除。
- 卸载器必须先验证安装目录与标记，再删除已知的 MineTune/Electron 顶层文件；不要使用 `RMDir /r $INSTDIR` 递归删除未知内容。
- 删除失败时保留备份的 `Uninstall MineTune.exe` 与标记，放回原目录并保留卸载注册表项，提示用户关闭占用后重试；静默卸载以非零错误码结束。
- 卸载会关闭正在运行的 MineTune，并始终清理缓存（`D:\MineTuneCache`、`%APPDATA%\MineTune\cache`、`%LOCALAPPDATA%\MineTune`）；`%APPDATA%\MineTune` 中的个人配置与登录状态默认保留。界面上不再提供“同时删除个人配置”的勾选。

## 发布前验证

- 改安装器或卸载器后运行 `npm run build:win` 与 `npm run check:installer`（全新安装 → 运行中覆盖安装 → 卸载 → 目录/注册表/缓存/个人配置检查）。
- 交互界面发版前手动打开一次安装包，确认系统标准页面显示正常；不要为了增加自定义文案/图标恢复自绘页面。
