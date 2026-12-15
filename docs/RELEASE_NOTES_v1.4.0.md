MineTune v1.4.0

## 平台调整

- **移除汽水音乐**：删除汽水 API、扫码登录、音频解密器、认证运行时资源、专用路由、界面入口与样式、构建项、测试、白名单域名及相关文档。
- **升级清理旧汽水本地数据**：启动时删除旧版汽水 Cookie、Token、二维码/OAuth 配置文件（`.qishui-cookie`、`.qishui-token`、`.qishui-oauth.json`、`.qishui-qr-identity.json`、`.qishui-qr-login.json`、`qishui-oauth.json`）以及专用 Electron 会话 `persist:minetune-qishui-auth-v6`。此清理不可恢复。
- **恢复酷狗音乐**：接回搜索、官方网页登录窗口、Cookie 导入、播放、歌词、推荐 FM、歌单、喜欢与账号状态，并按当前凭据加密、登录分区与可信导航架构适配。

## 白名单与安全

- 代理 fake-IP 兼容白名单移除汽水的全部域名，仅加回酷狗实际需要的官方媒体域名 `kugou.com`；不恢复 Spotify。
- 酷狗登录窗口使用独立登录分区，禁用不必要权限，并将顶层导航和弹窗限制在可信官方域名；凭据保存失败会明确提示。

## 验证

- 更新并补充单元测试、E2E、quick-check、静态安全守卫与发布校验。
