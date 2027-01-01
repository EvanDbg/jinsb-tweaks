# CornerMenu 0.4 需求与执行计划文档 (PRD)

- **版本**：0.4（基于 0.3 演进）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0
- **开发红线**：Clean-room 独立实现，仅参考 Arc 交互形态与设置项体验；全原创代码、原生系统图标（SF Symbols / 系统 App 图标），不使用原版代码、素材或类名。

---

## 1. 背景与本次目标

在 CornerMenu 0.3 已验证手势注册、液态玻璃基础视图与动作分发链路的基础上，本次迭代重点升级交互质感与实用扩展能力，实现以下 4 项核心需求：

1. **动画效果**：为菜单展开、按钮悬停选中/失焦、动作确认及取消收起增加原生级流畅动画。
2. **液态玻璃效果升级（正常态 & 选中态）**：补全正常显示与被选中状态的视觉层次、玻璃折射交互态、边框高光与环境阴影，同时修复 0.3 存在的边缘裁切与 `transform`/`frame` 冲突问题。
3. **触觉震动反馈**：在菜单唤出、手指划过切换按钮、松手确认执行等关键交互节点提供分级触觉反馈，并支持偏好设置调节强度或关闭。
4. **多个自定义 App 支持**：支持配置多个自定义 App（含真实图标与自动名称解析），并在按钮较多时自动采用双弧布局避免重叠。

---

## 2. 功能详细设计

### 2.1 动画效果
由于 jinsb JS 桥接不支持向 Objective-C 传递 block（无法直接调用 `UIView.animateWithDuration:animations:`），采用 **CoreAnimation（`CASpringAnimation` / `CABasicAnimation`）直接驱动 `CALayer`** 的方案，实现无 block 的原生高帧率动画，并做安全降级保护：

- **展开动画（`state === 1` 及预览）**：
  - 所有按钮从右下角原点附近（缩放 `0.38`、透明度 `0`）以弹簧物理曲线向目标弧形位置扇形展开。
  - 通过逐按钮递增 `mass`（`0.78 -> 1.12`）形成自然的波浪式展开节奏，同时保持 `t=0` 即刻响应，无延迟卡顿感。
- **悬停/切换高亮动画（`state === 2`）**：
  - 被选中按钮弹簧放大至 `1.28x`，并沿径向向外弹出 `+14pt`。
  - 未选中按钮平滑收缩至 `0.94x`、`alpha = 0.74`，失焦按钮弹回基准位与 `1.0x`。
  - 读取 `presentationLayer`（失败则使用 JS 追踪的当前状态）作为 `fromValue`，确保快速滑动打断动画时不跳变。
  - **底层修复**：按钮使用 `bounds` + `center` + `transform` 定位，彻底避免非单位 `transform` 下调用 `setFrame_` 导致的 UIKit 形变偏移。
- **触发确认 & 取消收起动画（`state === 3 / 4 / 5`）**：
  - 选中有效动作松手时：被选按钮短暂放大淡出（确认脉冲），其余按钮同步收缩回角落并淡出；约 `0.20s` 后隐藏窗口。
  - 取消或手势中断时：全部按钮平滑收拢回角落并淡出后隐藏窗口。
  - 引入递增 `animGen` 令牌，防止用户连续快速唤出时旧的隐藏定时器误隐藏新菜单。
- **偏好设置**：
  - `animStyle`（choice）：`spring`（弹簧，默认）/ `smooth`（柔和）/ `none`（无动画）。

### 2.2 液态玻璃效果（正常态 & 选中态）
- **API 修正与探测日志**：
  - 修正 0.3 中 `setIsInteractive:` 错误，改用正确的 ObjC setter `setInteractive:`（`UIGlassEffect` 在 iOS 26+ 的标准属性），并按需设置 `tintColor`；若系统支持 `UICornerConfiguration.capsuleConfiguration()` 优先启用原生胶囊圆角折射，同时保留 `cornerRadius = S/2` 兜底。
  - 启动时记录一次 `[CornerMenu] glass caps: ...` 日志，便于真机回传日志确认各项能力激活情况。
  - 降级策略：若 `UIGlassEffect` 不可用，自动退回 `UIBlurEffect`（`systemUltraThinMaterial` / `systemMaterial`）。
- **视图分层结构**（每个按钮）：
  - 外层 `container`（`UIView`）：承载外投影/外发光（不被圆角裁剪），统一负责 `center` 与 `transform` 动画。
  - 中层 `fx`（`UIVisualEffectView`）：承载 `UIGlassEffect`，圆形裁切与玻璃高光描边。
  - 内层 `fx.contentView()`：
    - `glowView`：选中态内部高光折射叠层（默认 `alpha=0`，选中时平滑亮起）。
    - `icon`（`UIImageView`）：系统动作使用 SF Symbols（白色 + 轻微阴影保证浅色壁纸可读）；自定义 App 使用原生彩色应用图标（圆角裁切，不染色）。
    - `label`（`UILabel`）：中文名称/App 名称，带柔和投影保证高对比度。
- **正常态 vs 选中态差异**：
  | 视觉维度 | 正常态（Normal） | 选中态（Selected） | 其他未选按钮（有选中时） |
  |---|---|---|---|
  | 玻璃材质 | `UIGlassEffect(style)` + 轻量底色 | `UIGlassEffect(style)` + 冰蓝/亮白折射 `tintColor` + 内部 `glowView` 亮起 | 同正常态 |
  | 描边高光 | `0.8pt` 白 45% | `1.8pt` 白 92% | `0.8pt` 白 35% |
  | 外部光晕 | 柔和黑色环境投影 (`opacity 0.26, radius 10`) | 亮色环境外发光 (`opacity 0.60, radius 16`) | 同正常态 |
  | 尺寸与位置 | `1.0x`，标准弧半径 | `1.28x`，沿径向弹出 `+14pt` | `0.94x`，`alpha 0.74` |
- **偏好设置**：
  - `glassStyle`（choice）：`regular`（标准液态玻璃，默认）/ `clear`（清透玻璃）/ `dark`（深色磨砂）。

### 2.3 触觉震动效果
基于 UIKit 标准反馈生成器（无需 block），并做全链路异常捕获：
- **反馈节点**：
  1. **菜单唤出（`state === 1`）**：`prepare()` 预热生成器，并触发轻触感（`UIImpactFeedbackGenerator` light/soft）。
  2. **滑动切换按钮（`highlighted` 变化且 `>= 0`）**：触发 `UISelectionFeedbackGenerator.selectionChanged()`，提供清脆刻度感；每次触发后重新 `prepare()`。
  3. **松手确认触发动作（非 cancel）**：触发确认触感（`UIImpactFeedbackGenerator` medium/heavy，随强度设置变化）。
- **兼容性**：优先尝试 iOS 17.5+ `feedbackGeneratorForView:` 绑定菜单窗口（若可用），否则回退 `alloc().init()` / `alloc().initWithStyle_()`。
- **偏好设置**：
  - `haptic`（choice）：`medium`（适中，默认）/ `light`（轻柔）/ `heavy`（强劲）/ `off`（关闭）。

### 2.4 多个自定义 App 与布局防重叠
- **多 App 配置能力**：
  - 提供 5 个独立输入框：`customApp`（兼容 0.3 槽位 1）、`customApp2`、`customApp3`、`customApp4`、`customApp5`。
  - 每个输入框同时支持用英文/中文逗号或分号分隔填写多个条目（支持突破 5 个上限）。
  - 支持可选自定义名称语法：`BundleID=显示名`（例如 `com.tencent.xin=微信`）。
  - 未指定名称时，自动依次通过 `SBApplicationController.sharedInstance().applicationWithBundleIdentifier_(id).displayName()`、`LSApplicationProxy.applicationProxyForIdentifier_(id).localizedName()` 获取 App 真实显示名，最终兜底取 Bundle ID 末段。
  - 自动去重；图标通过 `UIImage._applicationIconImageForBundleIdentifier_format_scale_(id, 0, device.scale)` 获取，失败兜底 SF Symbol `app.fill`。
- **弧形防重叠与边缘安全区**：
  - 修复 0.3 中首尾按钮 `x=W` / `y=H` 被屏幕边缘裁切一半的问题：引入安全边距 `padAngle`，保证所有按钮即使放大至 `1.28x` 仍完整留在屏内。
  - 支持 `layoutMode`（choice：`auto` 自动双弧 / `single` 单弧，默认 `auto`）：
    - 当按钮总数 `<= 8`（或强制单弧）时使用单弧布局。
    - 当按钮总数 `> 8` 且为 `auto` 时自动分配为外弧 + 内弧（内弧半径 `max(105, R - S * 1.42)`），滑动时结合角度与径向距离 `dist` 自动判断命中外弧还是内弧，自定义 App 优先或顺排无重叠显示。

---

## 3. 执行计划与验证清单

1. **保存需求文档**：创建 [PRD/CornerMenu-0.4-PRD.md](file:///Users/evan/jinsb-tweaks/PRD/CornerMenu-0.4-PRD.md)。
2. **代码实现**：
   - 更新 [src/tweaks/CornerMenu/package.json](file:///Users/evan/jinsb-tweaks/src/tweaks/CornerMenu/package.json)（版本号升至 `0.4`，新增动画/玻璃风格/震动强度/布局模式及 5 个自定义 App 配置项）。
   - 更新 [src/tweaks/CornerMenu/tweak.js](file:///Users/evan/jinsb-tweaks/src/tweaks/CornerMenu/tweak.js)（实现上述 4 大功能与边缘安全区、双弧布局及 `bounds/center` 修复）。
3. **源构建工具与打包**：
   - 在仓库根目录新增可复用的 `build_source.py`，自动读取 `src/source.json` 和 `src/tweaks/*`，生成 `repo.json`（含 sha256）与 `packages/<id>-<version>.json`。
   - 执行构建生成 `packages/com.evan.cornermenu-0.4.json` 并更新 `repo.json`。
4. **本地静态验证**：
   - 使用 `node --check` 校验 `tweak.js` 语法。
   - 校验 `repo.json` 与 `packages/com.evan.cornermenu-0.4.json` 的 JSON 合法性及 sha256 一致性。
5. **文档同步与发布说明**：
   - 更新 `HANDOFF.md` 当前状态，向用户明确说明 0.4 更新内容与真机测试要点。

---

## 4. 风险与注意事项

- **私有 API 降级**：`UIGlassEffect` 的 `setInteractive:`、`setTintColor:` 及 `UICornerConfiguration` 均做独立 `try/catch` 保护并输出探测日志，确保在任意 iOS 27 小版本都不会引起 SpringBoard 崩溃。
- **主线程性能**：动画由 CoreAnimation 渲染服务接管，手势移动仅在 `highlighted` 索引真正变化时才触发选中态切换、动画重算与震动，避免每帧重复创建效果对象或频繁震动。
- **资源释放**：`teardown()` 同步停止动画、注销手势、隐藏窗口，确保关闭开关可干净撤销。

---

## 5. 0.5 真机问题修复记录（2027-01-02）

根据真机反馈与截图定位到两处根因并修复（版本升至 **0.5**）：

1. **SpringBoard 崩溃（`setShadowPath:`）**：
   - 根因：`UIBezierPath.bezierPathWithOvalInRect_().CGPath()` 返回的 `CGPathRef` 为非 ObjC 裸指针，jinsb `resident.js` 每次调用带自动释放池，临时 `UIBezierPath` 立即释放导致 `setShadowPath:` 解引用悬空指针触发 `EXC_BAD_ACCESS (0x105)`。
   - 修复：彻底移除 `UIBezierPath` / `setShadowPath:`，并将全部 `UIColor` 持久保存在模块级 `COLORS` 缓存中，确保所有 `.CGColor()` 引用背后对象常驻不被释放。
2. **原有布局显示不完整与高亮按钮变形**：
   - 根因：0.3 起止角度为 `90° -> 0°`，首按钮 `x=W` 被右边缘切半、尾按钮 `y=H` 被底边缘切半；同时高亮态带 `transform` 时调用 `setFrame_` 引发 UIKit 变形裁切。
   - 修复：强制安全边距（右侧 `S*0.66+12`、底部 `S*0.66+24` 避开 Home Indicator），按实际有效弧长动态计算外弧容量与自动双弧切换；彻底改用 `bounds + center + transform` 定位；图标与文字内缩至圆形安全区防止被圆角边缘切字。

