MineTune v1.4.3

## 修复

- 修复点击 DIY 按钮后按空格会再次开关 DIY、点击最小化恢复后按空格会再次最小化的问题。根因是鼠标点击留下的按钮焦点在 `Space` 到达局内播放热键之前被按钮原生激活消费；点一下空白区域只是让焦点回到 `body`，所以之前看起来点空白后才恢复。
- 统一 `Space` 的判定入口并提前到 document capture 阶段：现在只有文字输入框、文本区域、可编辑文本，以及通过键盘 Tab 聚焦的控件可以让出空格；鼠标点击后保留焦点的按钮、链接、自定义可交互控件、复选框、滑杆不再抢占播放/暂停。
- 焦点来源在 `focusin` 时缓存，避免 Chromium 在随后按键时把 live `:focus-visible` 翻成 true 而误判；键盘 Tab 聚焦按钮后空格激活按钮的无障碍行为保留。
- 同步修正 `isPlaybackSpaceKey` 的旧重复判断；搜索来源/专辑封面等内联 `onkeydown` 不再先于局内热键触发。启动画面按空格跳过、热键录制弹窗仍然有效。

## 验证

- 单元/静态测试、`npm run check`、`npm run test:e2e`、`npm run check:full` 全过；E2E 使用真实 CDP 鼠标和键盘事件覆盖 DIY、Tab 焦点、内联 `onkeydown`、checkbox、range 与启动画面 Space。
