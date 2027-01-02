# CornerMenu 0.12 需求与实现文档 (PRD)

- **版本**：0.12（基于 ArcProbe 1.2 iOS 27.0.1 真机日志实测结果落地）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

---

## 1. ArcProbe 1.2 真机日志核心发现

基于本机 iOS 27.0.1 实测 `[ArcProbe]` 日志，全部待定私有 API 已获得确凿证据：

1. **状态栏回顶（`scrolltop`）**：
   - `UIStatusBarTapAction` 存活，具备 `-initWithType:xPosition:`、`type`、`xPosition`（继承自 `BSAction`）。
   - `FBScene` 存活，具备 `-sendActions:`、`-clientProcess`、`-isActive`、`-settings`。
   - `activeDisplayWindowScene`（`SBWindowScene`）直接持有属性 **`lastInteractedScene`**（返回 `FBScene *`），同时 `FBSceneManager.sharedInstance().sceneWithIdentifier:` 与 `SBMainSwitcherControllerCoordinator.sharedInstance().recentAppLayouts` 全部存活。
2. **返回 Home（`home`）**：
   - `SBUIController` 在 iOS 27 已不存在，`_simulateHomeButtonPress` 在 `UIApplication` 实例上报错 `no method`。
   - `activeDisplayWindowScene().switcherController()` 具备 **`-handleHomeButtonPress`**。
   - `SpringBoard` 具备 `homeHardwareButton` → `SBHomeHardwareButton.buttonActions` → `SBHomeHardwareButtonActions` 具备 **`-performSinglePressUpActions`**。
3. **返回上一 App（`prevapp`）**：
   - `_accessibilityFrontMostApplication` 在 iOS 27 已不存在，导致此前 `front` 始终为 `null` 而总切回 `list[0]`（当前前台 App）。
   - `SpringBoard` 具备 **`-isShowingHomescreen`**，且 `activeDisplayWindowScene().lastInteractedScene().clientProcess().bundleIdentifier()` 可精确识别当前前台 App。

---

## 2. 本次功能与修复设计

### 2.1 新增「回顶部」按钮（`scrolltop`）
- 按钮定义：`{ id: "scrolltop", symbol: "arrow.up.to.line", name: "回顶部" }`，默认开启（可由设置开关 `btn_scrolltop` 控制，并自动纳入管理面板排序列表）。
- 实现链路（松手后 `after(0.05)` 脱离手势回调执行）：
  1. 定位当前前台 App 的 `FBScene`：
     - 路径 1（首选）：`activeScene().lastInteractedScene()`（排除 `com.apple.springboard`）；
     - 路径 2：`SBMainSwitcherControllerCoordinator.sharedInstance().recentAppLayouts()` 首个 `SBAppLayout` 的 `uniqueIdentifier` → `FBSceneManager.sharedInstance().sceneWithIdentifier_(uid)`；
     - 路径 3：`recentlyUsedBundleIDs()[0]` → `FBSceneManager.sharedInstance().sceneWithIdentifier_("sceneID:" + bid + "-default")`。
  2. 创建原生状态栏点击动作：`cls("UIStatusBarTapAction").alloc().initWithType_xPosition_(0, device.width * 0.5)`（降级 `initWithType_(0)`）。
  3. 打包 `NSSet.setWithObject_(action)`，调用 `fbScene.sendActions_(actions)`，触发前台 App 原生 `scrollsToTop` 滚回顶部。

### 2.2 修复「返回 Home」（`home`）
- 优先调用 `activeScene().switcherController().handleHomeButtonPress()`；
- 次选调用 `sb().homeHardwareButton().buttonActions().performSinglePressUpActions()`；
- 兜底仅在 `respondsToSelector_("_simulateHomeButtonPress")` 为真时调用，彻底消除报错日志。

### 2.3 修复「上个 App」（`prevapp`）
- 先判断 `sb().isShowingHomescreen()`：
  - 若在桌面（`true`）：直接启动 `list[0]`（最近使用的 App）。
  - 若在 App 内（`false`）：先尝试用 `activeScene().lastInteractedScene().clientProcess().bundleIdentifier()` 获取当前前台 App 并选列表中第一个不等于当前前台的 App；若无法读出当前前台，则直接跳过 `list[0]` 选 `list[1]`。
- 依然走已实测秒开的 `launchApplicationWithIdentifier:suspended:` 直启。

---

## 3. 验证清单
1. `python3 build_source.py src -o .` & `node --check` 通过。
2. 自动化测试覆盖：
   - `scrolltop` 正确通过 `lastInteractedScene` 及 `FBSceneManager.sceneWithIdentifier:` 两条路径发送 `UIStatusBarTapAction(0, 220)`；
   - `home` 正确调用 `switcherController().handleHomeButtonPress()`（及次选 `homeHardwareButton.buttonActions.performSinglePressUpActions()`）；
   - `prevapp` 在 App 内准确跳过当前前台并切换至上一应用，在桌面时准确切回最近应用。
