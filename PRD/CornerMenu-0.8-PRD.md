# CornerMenu 0.8 需求与执行计划文档 (PRD)

- **版本**：0.8（基于 0.7 演进）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

---

## 1. 用户反馈与本次目标

基于 CornerMenu 0.7 真机实测，本次聚焦以下 2 组核心需求：

1. **触发位置支持设置为「下方右侧」与「右下角」**（默认精准限定在右下角/下方右侧，避免中上部误触与 Home 条冲突）。
2. **修复 5 项异常系统动作**：
   - 控制中心点击崩溃（高优先级消除崩溃）
   - 静音不好用
   - 返回 Home 不好用
   - 通知不好用
   - 返回上一 App 不好用

---

## 2. 技术方案设计

### 2.1 精准触发位置（右下角 / 下方右侧 / 右侧全边）
- **根因分析**：
  - 0.7 将 `region`（220pt）传给 `_setEdgeRegionSize_`，该参数控制的是距屏边**水平感应深度**而非垂直长度，且缺少 `gestureRecognizerShouldBegin:` 区域过滤，导致整条右边缘乃至右半屏都可能误触发。
- **方案设计**：
  - 固定边缘感应深度 `_setEdgeRegionSize_(30)`（同时在支持时 `_setBottomEdgeRegionSize_(30)`），让手势紧贴屏边。
  - 利用 jinsb 常驻引擎提供的 `newClass` 注册独立代理类 `CornerMenuGestureBridge`（继承 `NSObject`，不支持时自动退回原有 `UIViewController` hook + `state===1` 校验），实现 `gestureRecognizerShouldBegin:` 在识别启动前精确裁决：
    - **右下角**（默认，`edges = 8 | 4` 右边+底边）：仅当起点落在右下角范围（右缘底段 `x >= W-60 && y >= H-cornerSize`，或底缘右段 `y >= H-60 && x >= W-cornerSize`）返回 `true`，底边中部 Home 条与右边缘中上部 100% 放行。
    - **下方右侧**（`edges = 8` 仅右边缘）：仅当 `y >= H - region` 返回 `true`，右边缘中上部 100% 放行。
    - **右侧全边**（`edges = 8`）：右边缘任意高度均触发。
  - 偏好设置新增 `triggerPos`（choice：`["右下角", "下方右侧", "右侧全边"]`，默认 `"右下角"`），滑块「触发区范围」控制右下角/下方右侧的长度（`90..360`，默认 `200`）。

### 2.2 五项系统动作修复 + 只读诊断日志
全部导航/系统动作统一经 `after(0.02, ...)` 在边缘手势回调结束后执行，避免与 `SBScreenEdgePanGestureRecognizer` 收尾争抢转场：

1. **静音（`ringer`）**：改用已在 iOS 27 `RealActionButton` 验证存活的接口：
   `r = sb().ringerControl()` → `r.setRingerMuted_withFeedback_reason_clientType_(!r._accessibilityIsRingerMuted(), true, "CornerMenu", 0)`。
   （顺带将手电筒升级为 `RealActionButton` 已验证的 `fc.setLevel_(fc.level() ? 0 : 4)`。）
2. **控制中心（`cc`）**：
   - **彻底移除**导致 SpringBoard 崩溃的 `SBControlCenterController.alloc().init()`。
   - 改为只从活跃对象获取现成实例：`activeDisplayWindowScene().controlCenterController()` → `sb().controlCenterController()` → `SBControlCenterController.sharedInstanceIfExists()` / `sharedInstance()`；拿到真实实例后再调用 `presentAnimated_(true)`，未找到则安全打日志绝不崩溃。
3. **返回 Home（`home`）**：
   - 脱离手势回调后按优先级安全尝试：`SBUIController.sharedInstance().handleHomeButtonSinglePressUp()` → `clickedMenuButton()` → `sb()._simulateHomeButtonPress()`，记录命中路径。
4. **通知中心（`nc`）**：
   - 脱离手势回调后优先取 `activeDisplayWindowScene().coverSheetPresentationManager()`，再退回 `SBCoverSheetPresentationManager.sharedInstance()`，兼容三参 `setCoverSheetPresented:animated:withCompletion:` 与两参 `setCoverSheetPresented:animated:`，并打印当前 `isPresented` 状态。
5. **返回上一 App（`prevapp`）**：
   - 新增 `toJSArray()` 兼容 `NSArray` / `NSOrderedSet` / `NSSet`（修复 `Array.isArray` 对非数组集合直接判空的问题）。
   - 同时支持从 `activeDisplayWindowScene().switcherController()` / `SBMainSwitcherControllerCoordinator` 读取 `recentAppLayouts`（通过 `allItems()[0].bundleIdentifier()` 提取真实切换器 MRU 顺序）与 `SBApplicationController.recentlyUsedBundleIDs()`。
   - 跳过当前前台 App（`_accessibilityFrontMostApplication().bundleIdentifier()`），使用 0.6 已验证秒开的 `launchApplicationWithIdentifier:suspended:` 直启。
6. **启动只读探测日志（`probeActionAPIs`）**：
   - 在 `setup()` 末尾执行一次只读探测（<2ms，无副作用），将 `activeDisplayWindowScene`、`SBUIController`、`SBControlCenterController`、`SBCoverSheetPresentationManager` 与 `recentlyUsedBundleIDs` 的实时类/方法命中输出至 `[CornerMenu] [Probe]`，便于若某项在 iOS 27.0.1 上签名有变时一次定位。

---

## 3. 验证清单
1. `python3 build_source.py src -o .` & `node --check` 通过。
2. 模拟测试覆盖：
   - 触发区裁决：`右下角` 放行右下角（右边底段 & 底边右段）、拒绝底部中部 Home 条与右边缘上部；`下方右侧` 放行右缘下半段、拒绝右缘上半段。
   - 控制中心在找不到单例时绝不调用 `alloc().init()`、不崩溃；找到 `activeDisplayWindowScene().controlCenterController()` 时正常调用 `presentAnimated_(true)`。
   - 静音调用 `setRingerMuted_withFeedback_reason_clientType_`；手电调用 `setLevel_`。
   - `prevapp` 兼容 `NSOrderedSet` / `recentAppLayouts` 且跳过当前前台 App 直启上一应用。
