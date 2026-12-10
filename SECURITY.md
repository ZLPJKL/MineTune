# Security Policy

## Supported Versions

本二创项目按现状维护，不承诺固定更新周期；Windows 安装包仅通过本仓库 GitHub Releases 发布。安全问题请通过本仓库的 Issue 反馈。

## 与上游的关系

MineTune 是 [Mineradio](https://github.com/XxHuberrr/Mineradio) 的非官方二创版本，**上游作者不负责本二创版本的任何问题**。安全问题请提交到本二创仓库，不要打扰原作者。

## Installer Safety Notice

- 本二创项目**仅在本仓库 GitHub Releases 发布安装包**；网盘、第三方下载站或“MineTune 下载页”均非本项目渠道，请自行评估风险。
- 安装包未做代码签名，运行前请核对 Release 页公布的 SHA-256，并对 SmartScreen 提示选择“更多信息 → 仍要运行”。
- 上游 Mineradio 的 `v1.0.10` 及更早安装包存在安全风险，已不建议安装；相关说明见上游仓库。
- 本项目从源码构建时默认关闭代码签名（`signAndEditExecutable: false`），自行构建的产物可能触发 SmartScreen 提示。

## 敏感数据

请勿在 Issue、日志或截图中提交 Cookie、Token、二维码、账号信息或本地绝对路径中的用户名。`%APPDATA%\MineTune` 下的登录凭据文件不应上传或分享。

## Reporting a Vulnerability

请通过本仓库的 Issue 私下联系维护者（涉及敏感信息时请先说明，避免直接贴出凭据）。请在报告中包含：受影响版本、复现步骤、预期与实际行为、必要的日志片段（脱敏后）。

## 免责声明

完整的使用风险与责任限制见 [DISCLAIMER.md](./DISCLAIMER.md)。
