# CornerMenu 0.15 需求与执行计划文档

## 1. 问题根因分析

用户在 `CornerMenu 0.14` 真机测试中反馈：
> 菜单消失以后，按钮出现过的区域无法点击。

根因定位非常明确：
- `0.14` 引入的 GPU 亮度采样窗口 `lumaWin`（`frame = [86, 590, 322, 322]`，正好是按钮弹出区域）一直保持 `hidden = false` 常驻显示。
- 在 iOS SpringBoard 中，普通 `UIWindow` 只要处于 `hidden = false` 状态，即使设置了 `setUserInteractionEnabled_(false)`，`WindowServer` 仍会将该 `frame` 内的触摸事件拦截到 SpringBoard 并吞掉，不会穿透给下方的第三方 App 或桌面图标。

## 2. 修复方案（按需激活采样 + 菜单关闭零常驻窗口）

彻底消除任何非菜单弹出期间的可见 `UIWindow`：
1. **常驻状态 100% 隐藏**：`ensureLumaSensor()` 创建 `lumaWin` 时始终保持 `lumaWin.setHidden_(true)`、`lumaView.setPaused_(true)`，菜单关闭时屏幕上**没有任何额外可见窗口**，从根源上保证 0% 挡点击、同时省去后台持续 GPU 采样开销。
2. **仅在菜单弹出期间按需采样**：
   - `openMenu()` 开始时（`menuIsOpen = true`）：
     1. 0ms 立即用零窗口数据源（主屏 `homeScreenController.legibilitySettings` / 前台 App `statusBarStyle` & `userInterfaceStyle`）应用首帧自适应玻璃风格。
     2. 同步将 `lumaWin`（level `1990`，位于菜单 `win` 的 level `2000` 之下，并设置 `layer.allowsHitTesting = false`）调整至 `menuPopupRegionRect()` 并短暂 `setHidden_(false)` + `unpauseAfterSeedingWithLumaLevel_(0)` + `setPaused_(false)`。
   - 在菜单展开动画期间（约 16–50ms 内），`WindowServer` 触发 `_UILumaTrackingBackdropView` 的 `backdropLayer:didChangeLuma:` 回调返回弹出区域真实像素亮度 `luma`：若与首帧猜测不一致（例如浅色模式 App 内的深色视频/深色界面），立即平滑切换全部按钮的玻璃套装、边框与投影。
3. **菜单关闭首行立即隐藏**：
   - `closeMenu()` **第一行同步执行** `menuIsOpen = false` 与 `pauseAndHideLumaSensor()`（立刻 `setPaused_(true)` + `setHidden_(true)`，不等 0.20s 收起动画结束）。
   - 切换为手动玻璃风格、打开管理面板、关闭插件开关（`teardown`）时均同步暂停并隐藏/销毁 `lumaWin`。

## 3. 验证与发布计划

1. 升级 `src/tweaks/CornerMenu/package.json` 版本号至 `0.15`，更新 `tweak.js` 版本标识 `ready 0.15`。
2. 运行 `python3 build_source.py src -o .` 更新 `repo.json` 与 `packages/com.evan.cornermenu-0.15.json`。
3. 执行 `node --check`、静态安全扫描与 Node.js Mock 单元测试（重点验证：`ensureLumaSensor` 后 `lumaWin.isHidden() === true`、`openMenu` 期间实时 GPU luma 回调可动态纠偏、`closeMenu` 调用瞬间立即同步隐藏 `lumaWin`）。
4. 提交并推送至 `origin/main`。
