# ArcProbe 1.3 需求与执行计划文档

## 1. 背景与目标

在 `CornerMenu 0.12` 真机实测（`iPhone18,2`，`iOS 27.0.1`，Face ID 机型）的日志中：
- **「上个App」(`prevapp`)** 已验证 100% 正常工作（可在微信 / X / B 站 / jinsb 间稳定来回切换）。
- **「回顶部」(`scrolltop`)** 已成功命中前台场景并发送 `UIStatusBarTapAction`（零异常），视觉滚动效果待用户进一步口头确认。
- **「Home」(`home`)** 连续触发 8 次均返回 `switcherController.handleHomeButtonPress -> false` 并退回到 `homeHardwareButton.buttonActions.performSinglePressUpActions`，但在全面屏 Face ID 机型上**未真正返回主屏幕**。

为避免猜测私有 API 导致无效改动或 SpringBoard 崩溃，本版本发布第四轮**纯只读诊断脚本 `ArcProbe 1.3`**，一次性查清：
1. Face ID 机型（`iOS 27.0.1`）在无 ObjC Block 约束（jinsb 限制）下，真正可用的**返回主屏幕（Home）API 路径**。
2. 状态栏点击回顶（`scrolltop`）的备用路径与 `UIStatusBarTapAction` 完整签名（若用户反馈 `0.12` 的 `scrolltop` 未实际滚动，可直接用于 `0.13` 补强）。

## 2. 安全约束（只读红线）

- **零 Hook**：不调用 `hook(...)`，不修改任何系统方法实现。
- **零状态变更**：不触发实际跳桌面、不发送真实 `sendActions:`、不弹出控制中心/通知中心，只读取类方法描述（`_shortMethodDescription`）、类响应能力（`respondsToSelector:` / `instancesRespondToSelector:`）以及安全只读属性/单例引用。
- **异常隔离**：所有探查步骤均使用 `try / catch` 包裹，单点失败不影响后续输出。
- **日志紧凑**：限制单类输出命中条数与行长，方便用户复制或导出 `[ArcProbe]` 行回传。

## 3. 探查清单

### 3.1 返回主屏幕（Home）候选路径
1. **事件处理器与硬件键链路**
   - `SBHomeButtonPressHandler`（全量紧凑方法列表 + `SpringBoard.homeButtonPressHandler` 活体检查）
   - `SBHomeHardwareButton`（`homeButtonType`、`singlePressUp:`、`_singlePressUp:`、`acceleratedSinglePressUp:`、`emulateHomeButtonEventsIfNeeded:`）
   - `SBHomeHardwareButtonActions`（`performSinglePressUpActionsWithSourceType:`、`performInitialButtonDownActions`、`performInitialButtonUpActions`、`performFinalButtonUpActions`、`performDoublePressDownActions`）
2. **主屏幕与切换器控制器**
   - `SBHomeScreenController`（`activeDisplayWindowScene.homeScreenController` 活体及 `home/present/dismiss/activate/return/transition/icon/root` 方法）
   - `SBSwitcherController` & `SBMainSwitcherControllerCoordinator`（无 block 的 `home/activate/dismiss/transition/layout/handle/button` 方法 + `layoutState` 活体检查）
   - `SBUIController`（`sharedInstanceIfExists` 活体检查及 `handleHomeButtonSinglePressUp` / `clickedMenuButton`）
3. **Workspace 过渡请求（无 Block 构造可行性）**
   - `SBMainWorkspace`（`createRequestWithOptions:`、`executeTransitionRequest:` 等无 block 执行入口）
   - `SBMainWorkspaceTransitionRequest` & `SBWorkspaceApplicationSceneTransitionContext`（设置实体/布局的无 block setter）
   - `SBAppLayout`（验证 `+homeScreenAppLayout` 是否可用并返回有效实例）
   - `SBWorkspaceEntity` / `SBHomeScreenEntity` / `SBEmptyWorkspaceEntity`
4. **辅助服务与系统动作**
   - `AXSpringBoardServer`（`+server` 活体及 `goHome` / `pressHomeButton` / `performAction` 类方法）
   - `SBSystemActionExecutor` / `SBIconController`（`sharedInstance` 及回桌面/滚回首页方法）

### 3.2 状态栏回顶（scrolltop）补充诊断
1. `UIStatusBarTapAction` 全量方法列表与父类名检查（确认 `type` 枚举/构造参数）。
2. `activeDisplayWindowScene.statusBarManager` 活体属性（`statusBarWindow`、`statusBar` 等）以及 `UIStatusBarWindow` / `UIStatusBar_Modern` / `_UIStatusBar` 的点击处理方法。
3. `activeDisplayWindowScene.lastInteractedScene` 活体状态（`identifier`、`isActive`、`clientProcess.bundleIdentifier`、`settings.isForeground`、`sendActions:`、`pui_safelySendActions:outError:`）。
4. `SpringBoard` 状态栏点击相关方法（`_application:statusBarTouchesEnded:`、`statusBar` 关键词命中）。

## 4. 验收与发布计划

1. 更新 `src/tweaks/ArcProbe/tweak.js` 与 `src/tweaks/ArcProbe/package.json`（版本 `1.3`）。
2. 运行 `python3 build_source.py src -o .` 重新生成 `repo.json` 与 `packages/com.evan.arcprobe-1.3.json`。
3. 使用 `node --check` 校验语法，并通过 Node.js Mock SpringBoard 运行 `tweak.js`，确认零未捕获异常且完整输出 `==== start 1.3 ====` 至 `==== done 1.3 ====`。
4. 提交并推送至 `origin/main`，由用户在真机更新 ArcProbe 1.3 并回传 `[ArcProbe]` 日志，随后据实测结果发布 `CornerMenu 0.13`。
