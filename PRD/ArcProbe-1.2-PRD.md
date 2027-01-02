# ArcProbe 1.2 只读探查方案 (PRD)

- **版本**：1.2（基于 1.1 扩充第三轮只读探查）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0
- **安全原则**：100% 只读探查，不注册手势、不 hook、不调用任何修改状态的方法、不 `alloc().init()` 私有控制器，日志统一使用 `[ArcProbe]` 前缀。

---

## 1. 本轮探查目标

一次性采集 5 组关键私有 API 的真实存活与签名，为 CornerMenu 后续功能与修复提供确凿依据：

1. **状态栏回顶（`scrolltop`）**：
   - `UIStatusBarTapAction` 初始化与属性签名（如 `initWithType:xPosition:`）；
   - `FBSceneManager` 单例与活跃 `FBScene` 列表（是否支持 `sendActions:`、如何识别当前前台 App 场景）；
   - `SBStatusBarTapManager` / `SBWindowSceneStatusBarManager` / `UIStatusBarServer` 存活情况。
2. **活跃场景对象（`scene`）**：
   - `UIApplication.sharedApplication().windowSceneManager().activeDisplayWindowScene()` 的实际类名及持有控制器方法（`controlCenter` / `coverSheet` / `switcher` / `homeScreen` / `statusBar`）。
3. **返回 Home（`home`）**：
   - `SBUIController`、`SBMainWorkspace`、`SBHomeHardwareButton`、`SpringBoard` 相关的返回主屏幕方法。
4. **控制中心 & 通知中心（`cc_nc`）**：
   - 定位活跃 `SBControlCenterController` 持有者（`scene` / `SpringBoard` / 类单例 / 视图响应链）；
   - `SBCoverSheetPresentationManager` 的呈现方法与当前 `isPresented` 状态。
5. **返回上一 App（`prevapp`）**：
   - `SBApplicationController.sharedInstance().recentlyUsedBundleIDs()` 的实际返回类型、长度与前 5 项；
   - `_accessibilityFrontMostApplication()` 返回值及 `switcherController` 的 `recentAppLayouts` / `appLayouts`。
