# CornerMenu 0.11 需求与修复文档 (PRD)

- **版本**：0.11（基于 0.10 修复卡死并重构面板）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

---

## 1. 问题反馈与技术边界说明

1. **jinsb 设置页平台限制**：
   - jinsb 主程序的插件设置页（`PrefsUI.m`）仅支持 `package.json` 声明的 5 种静态控件（`switch`/`slider`/`text`/`choice`/`note`），无法在不修改 jinsb 主程序源码的前提下，于 jinsb 设置页内直接插入动态增删行或拖拽排序列表。
2. **0.10 弹出管理对话框卡死的根因定位**：
   - **根因 1（主因：全屏遮挡拦截触摸）**：0.10 给 `mgrWin` 同时调用了 `setRootViewController_` 与 `mgrWin.addSubview_(mgrCard)`，随后调用 `makeKeyAndVisible()`。UIKit 延迟加载 `rootViewController.view` 并将其插入到 `mgrCard` 之上，直接拦截了 100% 触摸事件，导致包括「完成」按钮在内的整个界面无法点击、形同卡死。
   - **根因 2（Key Window 抢占）**：在 SpringBoard 内对 `windowLevel = 2050` 的覆盖窗口调用 `makeKeyAndVisible()` 会干扰前台应用与 SpringBoard 的响应链（对比 jinsb 自带且在 iOS 27 稳定运行的 `ClipLog`：仅用 `windowLevel = 1101`、无 `rootViewController`、无 `makeKeyAndVisible()`、窗口尺寸仅覆盖卡片区域）。
   - **根因 3（`UITableView` 编辑态高频转发）**：`UITableView` 在 `editing = true` 时会同步高频回调多个返回 `BOOL`/`NSInteger` 的代理方法（在 `resident.js` 中走慢速 `_objc_msgForward` 通道）。

---

## 2. 0.11 无卡死架构方案

1. **严格复用 `ClipLog` 在 iOS 27 验证稳定的窗口模式**：
   - `mgrWin` 使用 `initWithWindowScene_(scene)`、`windowLevel = 1101`、窗口 `frame` 仅等于卡片大小 `[14, 76, W - 28, H - 130]`，**不调用 `setRootViewController_`，不调用 `makeKeyAndVisible()`**，仅通过 `setHidden_(false)` 显示、点「完成」`setHidden_(true)` 隐藏，绝不锁死全屏。
2. **纯 `UIScrollView` + `UIView` 行实现拖拽排序与动态增删（零 `UITableView` 转发）**：
   - 所有交互仅使用 `v24@0:8@16`（`void`）回调（在 `resident.js` 中走快速 capture 路径，无 `_objc_msgForward` 开销）。
   - **自由拖拽排序**：每行左侧配备 `≡` 拖拽手柄（独立 `UIPanGestureRecognizer`），按住拖动即可实时悬浮移动该行并与相邻行平滑换位 + 震动反馈；松手立即落位并持久化到 `NSUserDefaults`、实时刷新弧形菜单。
   - **一键微调与管理**：每行右侧同时提供 `↑` / `↓` 精准移位按钮、`显/隐` 开关，自定义 App 行额外带红色 `删` 按钮。
3. **零键盘卡死风险的无限动态添加应用**：
   - **方式 A（面板内一键粘贴添加）**：复制任意 Bundle ID（或 `BundleID=名称`，支持逗号一次多个），点面板顶部 **`+ 粘贴添加App`** 立即动态加入并自动识别名称与图标。
   - **方式 B（jinsb 设置页原生键盘追加）**：在 jinsb 设置页「添加自定义App」输入框（使用 jinsb 原生键盘）填写任意 Bundle ID，CornerMenu 自动将其**追加**保存到动态列表；之后随时可清空继续填下一个，实现无限动态添加，已添加的应用均可在面板中自由排序或单独删除。

---

## 3. 验证清单
1. 代码静态检查确保 `mgrWin` 不调用 `makeKeyAndVisible`、`setRootViewController_`、`UITableView`。
2. 自动化测试覆盖：`≡` 拖拽手柄跨行拖拽排序、`↑`/`↓` 移位、`显/隐` 切换、动态连续添加多个应用（剪贴板粘贴 + jinsb 设置框追加）、删除单个动态应用、重启后从 `NSUserDefaults` 完整恢复顺序与列表。
