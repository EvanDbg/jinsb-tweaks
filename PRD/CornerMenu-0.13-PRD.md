# CornerMenu 0.13 需求与执行计划文档

## 1. 背景与目标

基于 `CornerMenu 0.12` 与 `ArcProbe 1.3` 在真机（`iPhone18,2`，`iOS 27.0.1`，Face ID 机型）上的实测结果：
- **「回顶部」(`scrolltop`)**：用户已真机验证好用。
- **「上个App」(`prevapp`)**：已验证 100% 稳定可用。
- **「Home」(`home`)**：0.12 使用的 `switcherController.handleHomeButtonPress` 在普通前台 App 中返回 `false`，且 `SBHomeHardwareButton` 在 Face ID 机型（`homeButtonType=2`）上 `buttonActions.performSinglePressUpActions` 不生效；原 `SBUIController` 在 iOS 27 已被移除。

`ArcProbe 1.3` 实测发现了两条 iOS 27.0.1 上真实存活且无需 ObjC Block 的返回主屏幕路径：
1. `SpringBoard.homeButtonPressHandler`（`SBHomeButtonPressHandler`）：苹果在 iOS 27 将原 `SBUIController` 的 `-handleHomeButtonSinglePressUpForWindowScene:` 迁移至此活体对象。
2. `SBMainWorkspace` + `SBMainWorkspaceTransitionRequest` + `SBWorkspaceApplicationSceneTransitionContext` + `SBHomeScreenEntity (+entity)`：可通过 `createRequestWithOptions_(0)` → `setActivatingEntity_(SBHomeScreenEntity.entity())` → `finalize()` → `canExecuteTransitionRequest:` → `executeTransitionRequest:` 无 Block 直接触发原生回桌面过渡动画。

本版本（`CornerMenu 0.13`）据此重写 `goHome()`，在 Face ID iOS 27 机型上稳定实现一键返回主屏幕。

## 2. 实现方案

更新 `src/tweaks/CornerMenu/tweak.js` 的 `goHome()`，采用三层有序链路并打印清晰诊断日志：
1. **多任务切换器可见时**：若 `activeDisplayWindowScene.switcherController.isMainSwitcherVisible()` 为 `true`，优先调用 `sw.handleHomeButtonPress()` 退出切换器返回桌面。
2. **主路径（iOS 27 官方 `SBHomeButtonPressHandler`）**：调用 `sb().homeButtonPressHandler().handleHomeButtonSinglePressUpForWindowScene_(activeScene())`。记录返回值；若未返回 `false`/`0` 则结束（同时原生支持关弹窗、退 App、收文件夹、回主屏第一页）。
3. **无 Block 原生过渡兜底（`SBMainWorkspace` + `SBHomeScreenEntity`）**：若当前不在主屏（`!sb().isShowingHomescreen()`）且主路径返回 `false`/`0` 或不可用，构造 `SBMainWorkspaceTransitionRequest`：
   - `req = mw.createRequestWithOptions_(0)`
   - 复用 `req.applicationContext()` 或创建 `SBWorkspaceApplicationSceneTransitionContext`
   - 设置 `activatingEntity = SBHomeScreenEntity.entity()`
   - 设置 `eventLabel = "CornerMenuHome"`、`source = 0`，调用 `req.finalize()`
   - 校验 `mw.canExecuteTransitionRequest_(req)` 后调用 `mw.executeTransitionRequest_(req)`。

## 3. 版本与验证计划

1. 升级 `src/tweaks/CornerMenu/package.json` 版本号至 `0.13`，更新描述与 `tweak.js` 版本日志标识 `ready 0.13`。
2. 运行 `python3 build_source.py src -o .` 生成 `repo.json` 与 `packages/com.evan.cornermenu-0.13.json`。
3. 校验 `node --check` 语法、静态安全检查（禁用 `setShadowPath`/`CGPath`/`makeKeyAndVisible`/`UITableView`），并在 Node.js Mock 环境中覆盖测试：
   - 切换器打开时走 `switcherController.handleHomeButtonPress`
   - 前台 App 时走 `homeButtonPressHandler.handleHomeButtonSinglePressUpForWindowScene:`
   - `homeButtonPressHandler` 返回 `false` 时自动回退 `SBMainWorkspace` + `SBHomeScreenEntity` 过渡链路且校验 `canExecuteTransitionRequest:`
   - 已在主屏时不误触额外过渡请求
4. 提交并推送至 `origin/main`，由用户真机更新验证「Home」按钮（并可关闭 `ArcProbe` 开关）。
