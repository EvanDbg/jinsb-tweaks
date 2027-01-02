# CornerMenu 0.9 需求与执行计划文档 (PRD)

- **版本**：0.9（基于 0.8 演进）
- **日期**：2027-01-02
- **目标环境**：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

---

## 1. 用户需求与本次目标

在 CornerMenu 0.8 基础上新增两大核心管理能力：

1. **所有按钮支持自由排序**：内置系统动作与所有自定义 App 统一参与排序，决定它们在弧形菜单中的实际排布顺序。
2. **应用搜索选择 + 手动强制填写 + 动态无限增删**：
   - 不再局限于手动输入固定数量槽位的 Bundle ID；
   - 支持按**应用名称（中文/英文/拼音）或 Bundle ID** 实时搜索本机已安装应用并一键添加；
   - 保留**手动强制填写 Bundle ID**（含可选自定义名称与一键粘贴剪贴板）能力；
   - 自定义应用个数不再受 5 个槽位限制，支持**动态无限添加与删除**。

---

## 2. 技术方案设计

### 2.1 原生可视化管理面板（SpringBoard 内置液态玻璃弹窗）
因 jinsb 自带设置页仅支持静态 `switch`/`slider`/`text`/`choice`，本次利用 jinsb 常驻引擎已验证的 `newClass` + `UIWindow` + `UITableView` 能力，在 SpringBoard 内直接构建原生可交互管理面板，并提供 **2 个便捷入口**：
- **入口 1**：CornerMenu 弧形菜单内置「**管理**」按钮（`slider.horizontal.3`，可在设置中开关，默认开启），任意界面一滑即开。
- **入口 2**：jinsb 设置页开关「**打开按钮排序与应用管理**」（每次拨动即在当前界面弹出管理面板）。

### 2.2 面板三大视图模式
1. **主视图：全部按钮排序与管理**
   - `UITableView` 开启原生编辑模式（`editing = true`，`allowsSelectionDuringEditing = true`），全部按钮（内置动作 + 动态添加的自定义 App）按实际弧形顺序编号（`#1`, `#2`, ...）展示，带原生图标与显示状态。
   - **拖拽排序**：实现 `tableView:canMoveRowAtIndexPath:` 与 `tableView:moveRowAtIndexPath:toIndexPath:`，按住右侧 `≡` 手柄自由拖动任意按钮调整顺序。
   - **显示切换**：点击任意行即时切换「显示中 / 已隐藏」。
   - **动态删除**：自定义 App 行提供原生红色删除按钮（`editingStyle = Delete`），内置动作不提供删除防误删。
   - 顶部工具条提供 **`+ 搜索添加应用`**、**`手动输入ID`**、**`重置排序`**、**`完成`**。

2. **应用搜索选择器（按名称 / 拼音 / Bundle ID 搜索）**
   - 读取本机已安装应用：优先 `SBApplicationController.sharedInstance().allApplications()`（读取 `bundleIdentifier()`、`displayName()`），兜底 `LSApplicationWorkspace.defaultWorkspace().allInstalledApplications()`（读取 `applicationIdentifier()`、`localizedName()`）。
   - 自动区分为「**第三方应用**」与「**系统应用**」，默认第三方优先排序。
   - 顶部配备实时 `UITextField` 搜索框（监听 `UIControlEventEditingChanged`）+ 分类切换按钮（`全部` / `第三方` / `系统`）。
   - 搜索同时匹配：应用本地化名称、Bundle ID、以及经 Foundation `NSString.stringByApplyingTransform:reverse:`（`"Any-Latin; Latin-ASCII"`）生成的拼音全拼与首字母（如输入 `wx` / `weixin` / `微信` 均可命中微信）。
   - 点击任意应用行即一键添加/移除（显示 `✓ 已添加`），支持连续动态添加任意数量应用。

3. **手动强制输入视图**
   - 提供 Bundle ID 输入框（必填）、自定义显示名输入框（选填，留空自动查应用名）、**`从剪贴板粘贴`** 快捷按钮、**`强制添加`** 确认按钮。
   - 即使目标应用未出现在已安装列表（如特殊系统应用或侧载应用），仍可强制添加进动态列表。
   - 同时保留 jinsb 设置页中的 `customApp` 手动输入框与 `buttonOrder` 手动排序框作为文本级兜底入口。

### 2.3 配置持久化与实时同步
- 使用 SpringBoard 可写且跨注销/重启持久化的 `NSUserDefaults.standardUserDefaults()`（键名 `"com.evan.cornermenu.config.v1"`）保存 `{ order, apps, hidden }` JSON。
- 自动迁移并合并 jinsb 设置页中手动填写的 `customApp`（含逗号多条与 `=名称` 语法）。
- 面板内每次拖拽排序、增删应用或显隐切换均**立即持久化并实时重建弧形菜单**，关闭面板时自动播放预览展示最新排序与按钮。

---

## 3. 安全与验证清单
1. 严格遵守 jinsb 内存安全规范：不使用 `setShadowPath:` / `CGPath`，全部 `.CGColor()` 均来自模块级常驻 `COLORS` 缓存。
2. 面板关闭时执行 `endEditing_(true)` + `resignKeyWindow()` + `setHidden_(true)`，确保键盘与焦点干净归还前台应用；`teardown()` 同步销毁管理窗口与重置状态。
3. 自动化测试覆盖：
   - 全部按钮拖拽排序（内置与自定义 App 混排）及 `NSUserDefaults` 持久化恢复；
   - 已安装应用列表加载、按中文名 / 拼音首字母 / Bundle ID 搜索过滤；
   - 动态连续添加 6+ 个自定义 App、删除指定 App、手动强制添加未安装/隐藏 Bundle ID；
   - 排序结果直接反映在 CornerMenu 弧形按钮数组顺序中。

---

## 4. 0.10 范围精简（2027-01-02）

- **用户调整**：去掉「按名称搜索已安装应用并获取 ID」选择器功能；**保留**全部按钮拖拽排序功能与**动态无限添加/删除多个自定义应用**能力。
- **变更**：
  - 彻底移除 `loadInstalledApps` / `toPinyinKeys` / 搜索框 / 分类筛选标签等扫描与搜索选择器代码。
  - 管理面板精简为两个清晰视图：主列表（全部按钮拖拽排序、点击切换显隐、自定义 App 红圈删除）与「`+ 添加应用（可加多个）`」输入表单（填写 Bundle ID、选填自定义名、支持剪贴板粘贴与逗号批量添加，不限数量）。

