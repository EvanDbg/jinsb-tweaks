# ArcProbe 1.4 需求与执行计划文档

## 1. 背景与目标

用户希望为 `CornerMenu` 增加「弹出区域背景明暗自适应液态玻璃」能力：
- 当菜单弹出区域背景为**浅色（亮底）**时，自动切换为**深色高对比液态玻璃**；
- 当菜单弹出区域背景为**深色（暗底）**时，自动切换为**浅色透明液态玻璃**。

为避免盲猜 iOS 27.0.1 私有 API，本版本发布第五轮**纯只读诊断脚本 `ArcProbe 1.4`**，一次查清三层背景明暗感知链路在真机（`iPhone18,2`，`iOS 27.0.1`）上的真实可用性：
1. **方案 1（弹出区域独立 GPU 像素亮度采样）**：`_UILumaTrackingBackdropView`、`MTLumaDodgePillView`、`MTLumaDodgePillSettings`、`CALayer` 亮度追踪能力。
2. **方案 2（系统活体亮度 + 壁纸可读性）**：
   - App 内现存 `views("MTLumaDodgePillView")` / `views("_UILumaTrackingBackdropView")` / `views("SBHomeGrabberView")` 活体实例的 `frame` 与 `backgroundLuminance`；
   - 主屏壁纸亮度：`SBWallpaperController` / `PBUIWallpaperController` / `PBUIColorStatistics` / `_UILegibilitySettings` 与 `SBHomeScreenController` / `SBIconController` 的 `legibilitySettings`。
3. **方案 3（前台场景深浅色模式与状态栏样式兜底）**：`activeDisplayWindowScene.lastInteractedScene` 的 `settings.userInterfaceStyle`、`clientSettings.statusBarStyle` 与 `statusBarManager` 样式请求。

## 2. 安全约束（只读红线）

- 零 Hook，不创建或挂载任何窗口，不修改任何系统视图或状态。
- 所有探查调用均使用 `try / catch` 包裹，输出紧凑 `[ArcProbe]` 日志。

## 3. 验收与发布计划

1. 更新 `src/tweaks/ArcProbe/tweak.js` 与 `src/tweaks/ArcProbe/package.json`（版本 `1.4`）。
2. 运行 `python3 build_source.py src -o .` 更新 `repo.json` 与 `packages/com.evan.arcprobe-1.4.json`。
3. 使用 `node --check` 校验语法并通过 Node.js Mock SpringBoard 完整跑通，确认无异常且输出 `==== start 1.4 ====` 至 `==== done 1.4 ====`。
4. 提交并推送至 `origin/main`，由用户在真机运行一次并回传末尾 `[ArcProbe]` 日志。
