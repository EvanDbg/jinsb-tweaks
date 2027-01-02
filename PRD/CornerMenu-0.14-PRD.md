# CornerMenu 0.14 需求与执行计划文档

## 1. 背景与目标

- 用户确认 `CornerMenu 0.13` 的 **Home** 按钮在 Face ID iOS 27.0.1 上已好用（全部核心功能已打通）。
- 用户提出新体验需求：**触发菜单时自动识别菜单弹出区域的背景明暗**——
  - 浅色背景（亮底）→ 自动切换为**深色液态玻璃**（高对比清晰可读）；
  - 深色背景（暗底）→ 自动切换为**浅色透明液态玻璃**（通透精致）。

基于 `ArcProbe 1.4` 在 `iPhone18,2`（`iOS 27.0.1`）上的真机探查结果，确认以下三层亮度能力全部存活：
1. `_UILumaTrackingBackdropView`（GPU 级不可见亮度采样视图，含 `-backdropLayer:didChangeLuma:`、`-backgroundLuminanceLevel`、`-setPaused:`、`-unpauseAfterSeedingWithLumaLevel:`、`-_backdropLayer`）。
2. `activeDisplayWindowScene.homeScreenController.legibilitySettings.style`（桌面壁纸可读性，`1=暗底亮字`，`2=亮底暗字`）。
3. `activeDisplayWindowScene.lastInteractedScene` 的 `clientSettings.statusBarStyle` 与 `settings.userInterfaceStyle`（前台 App 场景兜底）。

## 2. 技术设计

### 2.1 弹出区域 GPU 实时亮度采样层（零视觉干扰、不拦截触摸）
- 新增设置项选项：`glassStyle` 新增并默认 **`自动自适应`**（保留 `标准液态玻璃`、`清透玻璃`、`深色磨砂` 手动锁定）。
- 仅在 `glassStyle === "自动自适应"` 时创建透明采样窗口 `lumaWin`：
  - `windowLevel = 1990`（严格位于菜单窗口 `2000` 之下，确保菜单自身玻璃按钮永不污染采样；位于所有 App / 桌面 / 控制中心之上）。
  - `frame = menuPopupRegionRect()`：精确覆盖右下角弧形菜单弹出区域，随 `radius` / `btnSize` 变更自动同步大小与位置。
  - `userInteractionEnabled = false`、`opaque = false`、`backgroundColor = clearColor`（无 `makeKeyAndVisible()`）。
- 在 `lumaWin` 内放置 `_UILumaTrackingBackdropView`（标准 `initWithFrame:` 初始化，零自定义结构体 ABI 风险），调用 `unpauseAfterSeedingWithLumaLevel_(0)` + `setPaused_(false)`（并检查 `_backdropLayer.setTracksLuma_(true)`）。
- 安装一次性 Hook `hook("_UILumaTrackingBackdropView", "backdropLayer:didChangeLuma:")`（注意 `orig(layer, luma)` 不传 `self`）：当 `self.isEqual_(lumaView)` 时记录连续浮点亮度 `lastRegionLuma`（`0.0 ~ 1.0`）。
- 当用户切换为手动玻璃风格或关闭插件时，自动暂停并隐藏/销毁 `lumaWin`，零后台开销。

### 2.2 四级明暗判定优先级（`detectMenuRegionIsLight()`）
在 `openMenu()` 呼出瞬间（< 0.1ms）依次判定：
1. **GPU 连续亮度 `lastRegionLuma`**（带防抖迟滞区间：`>= 0.55` 判定浅底、`<= 0.45` 判定深底，中间保持上次结果防边缘抖动）。
2. **`_UILumaTrackingBackdropView.backgroundLuminanceLevel()`**（`2=亮底`，`1=暗底`）。
3. **主屏幕壁纸可读性**（当 `sb().isShowingHomescreen()` 为 `true` 时，读 `homeScreenController.legibilitySettings.style`：`2=浅色壁纸`，`1=深色壁纸`）。
4. **前台 App 场景样式兜底**（读 `lastInteractedScene` 的 `clientSettings.statusBarStyle` 与 `settings.userInterfaceStyle`）。

### 2.3 双套装预缓存与零闪烁切换
- `buildButtons()` 时预构建并缓存两套 `UIGlassEffect` 套装（仅 6 个共享对象，零重复分配）：
  - **浅底用深色液态玻璃 (`dark`)**：深色半透 tint (`rgba(0.05, 0.06, 0.10, 0.56)`)、克制顶部高光、偏深投影与柔和边框，白底微信/网页上高对比醒目。
  - **深底用浅色透明液态玻璃 (`clear`)**：清透 `UIGlassEffect(style=1)` + 柔和白透 tint (`rgba(1, 1, 1, 0.14)`)、明亮边框与通透高光，暗底上通透精致。
- `openMenu()` 展示窗口前同步切换所有按钮与退出按钮的主题套装，零闪烁、零卡顿，并输出 `[CornerMenu] adaptive glass: bg=... -> ... via ...` 日志便于实测观察。

## 3. 验证与发布计划

1. 升级 `src/tweaks/CornerMenu/package.json` 至 `0.14`，新增 `自动自适应` 默认选项。
2. 运行 `python3 build_source.py src -o .` 更新 `repo.json` 与 `packages/com.evan.cornermenu-0.14.json`。
3. 执行 `node --check`、静态安全扫描与 Node.js Mock 单元测试（覆盖 GPU luma 迟滞判定、lumaLevel、桌面壁纸 legibility、前台 App 兜底及双套装主题切换）。
4. 提交并推送至 `origin/main`，由用户真机体验浅色界面（如微信浅色页）与深色界面（如暗色 App/深色壁纸）切换效果。
