# CornerMenu 0.6 需求与执行计划文档 (PRD)

- **版本**：0.6（基于 0.5 演进）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

---

## 1. 用户反馈与本次目标

基于 CornerMenu 0.5 真机实测，本次解决以下 2 项核心体验问题：

1. **启动应用速度奇慢**：自定义 App 与「上个 App」松手后等待数秒才打开。
2. **启动位置增加退出按钮**：在手势起始位置放置独立的液态玻璃「退出」按钮，激活后松手即可退出菜单，无需再寻找弧上取消按钮或盲滑回角落。

---

## 2. 技术方案设计

### 2.1 应用启动加速（消除 SpringBoard 主线程 XPC 阻塞）
- **根因**：0.5 在 SpringBoard 主线程手势回调中同步调用 `LSApplicationWorkspace.defaultWorkspace().openApplicationWithBundleID_()`，会向 `lsd` 发起同步 XPC 请求，而 `lsd` 又需回连 SpringBoard 的 `FBSystemService`，造成主线程半死锁直至超时（约 2–5 秒）。
- **优化方案**：
  1. **首选进程内直启**：使用已在 iOS 27（jinsb 内置插件 `RealActionButton`）验证存活的 SpringBoard 原生接口 `UIApplication.sharedApplication().launchApplicationWithIdentifier_suspended_(bundleId, false)`，零 XPC 往返，毫秒级拉起应用。
  2. **次选异步降级**：若直启不可用，使用异步非阻塞的 `FBSOpenApplicationService.serviceWithDefaultShellEndpoint().openApplication_withOptions_completion_(bundleId, null, null)`。
  3. **兜底路径**：最后退回 `LSApplicationWorkspace.defaultWorkspace().openApplicationWithBundleID_()`。
  4. **脱离手势回调执行**：松手后先触发 `closeMenu()` 收起菜单，通过 `after(0.01, ...)` 在手势识别器结束后的下一主线程循环执行 `launchApp()`，避免与系统边缘手势收尾争抢转场管线。
  5. **顺带修正「上个 App」取法**：通过 `_accessibilityFrontMostApplication().bundleIdentifier()` 识别当前前台 App，若 `recentlyUsedBundleIDs` 首位为当前前台 App 则自动取下一位。

### 2.2 启动位置退出按钮（激活后松手退出）
- **定位策略**：
  - 手势触发（`state === 1`）时，在手势起始坐标附近（自动钳制到屏幕安全边距与内弧净空区内，确保永不与弧上按钮重叠）渲染独立的圆形液态玻璃退出按钮（SF Symbol `xmark` + 中文「退出」）。
  - 预览模式下固定显示在右下角安全锚点 `(W - padRight, H - padBottom)`。
- **交互与视觉状态**：
  - **命中判定**：手指位于退出按钮命中半径内（`max(S * 0.92, 50) pt`）或死区（`dist <= 52`）时，激活退出按钮（`highlighted = EXIT_IDX`）。
  - **激活态（选中退出）**：切换为暖珊瑚红液态玻璃（`UIGlassEffect` 红橙折射 tint + 内发光叠层 + 亮边框 + 外光晕）并弹簧放大至 `1.22x` + 触发选择震动反馈。
  - **松手退出**：只要退出按钮处于激活态（包括刚唤出未拖离时松手，或滑过其他按钮后拖回退出按钮激活再松手），松手即播放收拢动画并关闭菜单，不执行任何动作。
  - **未激活态（手指滑向弧上按钮时）**：退出按钮平滑缩回 `0.90x` 普通液态玻璃态，避免干扰目标按钮。
- **配置项**：
  - 新增开关 `showExitBtn`（`启动位置显示退出按钮`，默认 `true`）。
  - 弧上原有的 `btn_cancel` 默认调整为 `false`（减少重复，仍可在设置中按需打开）。

---

## 3. 验证清单
1. `python3 build_source.py src -o .` 构建成功，生成 `packages/com.evan.cornermenu-0.6.json` 与更新 `repo.json`。
2. `node --check` 语法无误，且不含 `setShadowPath` / `CGPath`。
3. 模拟测试覆盖：
   - 唤出即激活退出按钮 → 直接松手不触发任何动作。
   - 拖出至自定义 App → 激活 App 按钮 → 拖回退出按钮 → 激活退出按钮并触发震动 → 松手不启动 App。
   - 拖出至自定义 App 松手 → 通过 `launchApplicationWithIdentifier_suspended_` 立即启动且不调用 `LSApplicationWorkspace`。
   - 退出按钮与任意弧按钮保持安全间距不重叠，且所有 `UIColor` 常驻 `COLORS` 缓存。

---

## 4. 0.7 同心圆弧对称优化（2027-01-02）

- **用户反馈**：取消/退出按钮不在圆弧的几何圆心上，看起来不对称。
- **优化**：
  - 将退出按钮中心 `(arcCX, arcCY) = (W - padRight, H - padBottom)` 直接作为所有弧形按钮（外弧与内弧）的**唯一同心圆心**。
  - 弧形角度严格铺满 `90° -> 0°`：顶部按钮与退出按钮垂直对齐（同 `x = arcCX`），底部按钮与退出按钮水平对齐（同 `y = arcCY`），每个按钮到退出按钮的欧氏距离严格相等（`=== ringR`），且全在屏幕安全边距内。
  - 展开/收拢动画均从退出按钮圆心径向射出与收回；极坐标命中判定同样以 `(arcCX, arcCY)` 为原点。

