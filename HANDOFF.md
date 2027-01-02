# CornerMenu 交接文档（给 agy 继续开发）

日期：2027-01-01
用户：杨帆（Evan，GitHub: EvanDbg）
设备：iPhone18,2，iOS 27.0.1 (24A446)，440×956 @3x，jinsb 2.6.0

## 1. 项目目标

在 jinsb（iOS 27 SpringBoard 注入工具，34306/jinsb）上复刻一个 Arc 风格的角落弧形菜单插件：
从屏幕角落滑入 → 弧形按钮展开 → 拖到按钮松手触发动作。

背景：Muirey03 的 Arc 是 2020 年付费越狱插件、非开源。用户提供了 deb 做结构分析
（只看包结构/类名/设置项，未复制代码与素材，解包副本已删）。
**红线：clean-room 重写。用原创代码、原创名字（现名 CornerMenu）、系统图标；
不要用 Arc 的素材、SCP* 类名或原版实现细节。**

## 2. 当前状态（已实测，不是猜测）

插件源已发布并在用户手机上跑通：
- 仓库：https://github.com/EvanDbg/jinsb-tweaks （公开，main 分支，GitHub Pages 已开）
- 源地址（jinsb → Sources 添加）：https://evandbg.github.io/jinsb-tweaks/
- 源里三个插件：
  - **ArcProbe 1.4**：只读探查第五轮（背景明暗自适应：`_UILumaTrackingBackdropView` / `MTLumaDodgePillView` / `SBHomeGrabberView` GPU 区域亮度、`SBWallpaperController` / `PBUIWallpaperController` / `_UILegibilitySettings`、前景 `FBScene` `userInterfaceStyle` & `statusBarStyle`）
  - **ArcTest 0.2**：JS 可行性原型，已证明全链通，可留作参考
  - **CornerMenu 0.13**：正式版当前版本（基于 ArcProbe 1.3 实测修复 Face ID 返回主屏幕 Home：主路径 `SpringBoard.homeButtonPressHandler.handleHomeButtonSinglePressUpForWindowScene:` + 无 Block `SBMainWorkspace` / `SBHomeScreenEntity` 兜底；已真机验证「回顶部」与「上个App」好用）

用户实测反馈（按时间）：
1. 0.1 左下角底边触发：触发困难（与 Home 手势抢）、没看到图标。
   但日志证明触发成功 4 次（锁屏×2、上个App、播放暂停均执行）。
2. 用户要求改右下角 → 0.2 改右边缘下部触发、一触发全展开、窗口挂 scene、启动闪现预览。
3. 用户反馈图标丑、挤在一起分不清、按钮不能设置 → 0.3 液态玻璃 + 半径 290 拉开间距
   + SF Symbols + 中文名 + 每按钮开关。
4. 用户提出参考原版新增 4 项能力：动画效果、正常/选中态液态玻璃、震动效果、多个自定义 App → 0.4 已实现并构建入源，**0.4 待真机实测反馈。**

## 3. 已验证的技术链路（核心资产，勿重新摸索）

### jinsb JS API（官方 source_template/README.md）
- `cls("Name")` 拿 SpringBoard 类；`obj.methodName_(args)` 发消息（`_` = `:`）；
  `obj.call("sel:", args)` 等价；结构体用扁平数组（CGRect=[x,y,w,h]，CGPoint=[x,y]，
  CGAffineTransform=[a,b,c,d,tx,ty]）
- `views("Name")`、`hook("Name","sel:",(self,orig,...args)=>{})`（"+Name" 为类方法）、
  `after(sec,fn)`、`every(sec,fn)` 返回停止函数、`pref("key")`、`onPrefs(fn)`、
  `setPref`、`onSwitch(fn)`、`log(...)`、`device` {model,system,width,height,scale,duo}
- **block 不能传给 SpringBoard**；无新建类、无 target-action 辅助
- 脚本常驻 SpringBoard 直到 respring；hook 只在主线程、单次约 1ms 内
- package.json prefs kind：switch / slider(min,max,step) / text / choice(options) / note
- 源构建：`tools/make_source.py <src> -o public` 生成 repo.json + packages/*.json（带 sha256）；
  本项目有等价脚本 build_source.py（见 §6）

### 手势注册全链（ArcTest 0.2 实测成功）
```js
const identity = cls("UIScreen").mainScreen().displayIdentity();        // "Main"
const mgr = cls("_UISystemGestureManager").sharedInstance()
  ._systemGestureManagerForDisplayWithIdentityCreatingIfNeeded_(identity);
  // -> __UISystemGestureManager 实例
const target = cls("UIViewController").alloc().init();                  // 只作 target，永不显示
const rec = cls("SBScreenEdgePanGestureRecognizer").alloc()
  .initWithTarget_action_(target, "viewWillAppear:");                   // selector 传字符串 OK
rec.setEdges_(8);            // UIRectEdge: top=1 left=2 bottom=4 right=8
rec._setEdgeRegionSize_(220);
mgr.addGestureRecognizer_(rec);
```
- 回调：`hook("UIViewController","viewWillAppear:",...)`，用 `self.isEqual_(target)`
  区分自己的 target，其余走 orig。回调里读 `rec.state()`（1 began / 2 changed /
  3 ended / 4 cancelled / 5 failed）、`rec.locationInView_(null)`、
  `rec.translationInView_(null)`，坐标连续流动（实测 180+ 次回调无丢失）。
- 注销：`mgr.removeGestureRecognizer_(rec)` + `rec.setEnabled_(false)`（onSwitch 关时做）。
- 管家层 `_UISystemGestureManager` 实例本身**没有** addGestureRecognizer:，
  另有 `addGestureRecognizer:toDisplayWithIdentity:` /
  `removeGestureRecognizer:fromDisplayWithIdentity:` /
  `windowForSystemGesturesForDisplayWithIdentity:`。
- `SBScreenEdgePanGestureRecognizer` 的 `setEdges:` / `_setEdgeRegionSize:` /
  `_setBottomEdgeRegionSize:` 在 iOS 27 全存活；region 语义未完全摸清（疑似沿边缘的
  触发区长度），现默认 220。
- 底边（edges=4）与 Home 手势抢、触发困难；左右边缘灵敏。现用右边缘。

### 窗口
- `UIWindow.alloc().initWithFrame_([0,0,W,H])` 可建；须 `setWindowLevel_(2000)`、
  `setUserInteractionEnabled_(false)`、从 `views("UIWindow")[0].windowScene()` 挂 scene、
  `setRootViewController_(新建 VC)`，否则可能不显示。
- 锁屏安全窗口：`SBSecureMainScreenActiveInterfaceOrientationWindow` 类存在，
  但 `initWithFrame:` 被 SBWindow 拒绝（NSInternalInconsistencyException）。
  可用 init：`initWithRole:debugName:`、`initWithWindowScene:role:debugName:`（在
  SBMainScreenActiveInterfaceOrientationWindow / SBWindow 上），**role 取值未查**。
  `UIWindow` 有 `_isSecure` / `_setSecure:`。锁屏上显示菜单尚未实现。

### 动作路径（探查 + 实测）
| 动作 | 路径 | 状态 |
|---|---|---|
| Home | `UIApplication.sharedApplication()._simulateHomeButtonPress()` | 类/方法存活 |
| 锁屏 | `sb._simulateLockButtonPress()` | ✅ 实测执行 |
| 截图 | `sb.takeScreenshot()` | 存活 |
| Siri | `sb._toggleSiriWithSourceIfPossible_(0)`；另有 `sb.assistantController()`、`SBAssistantController.sharedInstance()` | 参数语义未验 |
| 通知中心 | `SBCoverSheetPresentationManager.sharedInstance().setCoverSheetPresented_animated_withCompletion_(true,true,null)` | 存活，block 传 null 未验 |
| 控制中心 | `SBControlCenterController` 的 `presentAnimated:`/`dismissAnimated:` 存活，**单例访问器未找到**（无 sharedInstance/currentInstance）；0.3 暂新建实例 present，未验 | ⚠️ 待攻 |
| 手电 | `SBUIFlashlightController.sharedInstance().turnFlashlightOnForReason_(str)` / `turnFlashlightOffForReason_` | 存活 |
| 播放/暂停 | `SBMediaController.sharedInstance().togglePlayPauseForEventSource_(0)`；`isPlaying` 可读 | ✅ 实测执行 |
| 静音 | `sb.ringerControl().setRingerMuted_(bool)`；`sb.ringerSwitchState()` 语义未验（0.3 取反用） | ⚠️ 待验 |
| 上个 App | `SBApplicationController.sharedInstance().recentlyUsedBundleIDs()` 取第一个非 springboard → `LSApplicationWorkspace.defaultWorkspace().openApplicationWithBundleID_(id)` | ✅ 实测执行（注意：列表第一位是当前 App，0.3 取法可能切回自己，待修） |
| 任意 App | 同上 openApplicationWithBundleID_；图标 `UIImage._applicationIconImageForBundleIdentifier_format_scale_(id,0,scale)` | 存活 |
| App 切换器 | `SBMainSwitcherViewController` 已消失；`SBFluidSwitcherViewController` 存在（appLayouts/recentAppLayouts 存活，无 toggle、views=0 拿不到实例）；`SBSwitcherViewController` 小类存在 | ⚠️ 未实现 |
| 录屏 | `RPControlCenterClient`：`startRecordingWithHandler:`（block 传不了，需找无 block 路径）/`stopCurrentSession:`/`recordingOn` | 未实现 |

### 液态玻璃
- 0.3 用 `cls("UIGlassEffect").effectWithStyle_(0)` + `setIsInteractive_(true)`，
  失败退回 `UIBlurEffect.effectWithStyle_(15)`（systemUltraThinMaterial），
  日志打 `[CornerMenu] UIGlassEffect in use` 或失败原因。**用户尚未反馈是否生效。**
- 按钮结构：UIVisualEffectView（圆角 S/2、clipsToBounds、1px 白 55% 边框）
  → contentView → UIImageView（SF Symbol，白色 tint）+ UILabel（中文名）。
- 用户的设计偏好：液态玻璃为默认参考（真实折射/高光/弹簧感，忌平坦空底）；
  界面要能一眼分辨、按钮可设置。SF Symbols 已用：
  house.fill / lock.fill / switch.2 / bell.fill / camera.fill /
  flashlight.on.fill / playpause.fill / arrow.uturn.backward / waveform /
  bell.slash.fill / xmark。

## 4. 探查原始结论（ArcProbe 两轮，iOS 27.0.1）

- 第一轮 ok=43 miss=17，第二轮 ok=37 miss=12。完整分析在仓库外
  `~/workspace/arc-jinsb/ANALYSIS.md`（助手沙盒内，agy 若拿不到以本文为准）。
- 存活：SBSystemGestureManager（注册 API 变单参）、SBScreenEdgePanGestureRecognizer
  三方法、SBSecure 窗口类、SpringBoard 的 simulateHome/Lock/takeScreenshot、
  SBControlCenterController present/dismiss、SBCoverSheetPresentationManager 全套、
  SBMediaController、SBUIFlashlightController、RPControlCenterClient、
  SBApplicationController（applicationWithBundleIdentifier:/recentlyUsedBundleIDs）、
  SBMainWorkspace handleOpenApplicationRequest、SBAssistantController、
  SBRingerControl.setRingerMuted:、UIImage 私有图标方法、LSApplicationWorkspace。
- 消失：SBMainSwitcherViewController、AXPISystemActionHelper、activateSiri、
  SBIconController 的 openApplicationWithBundleID:/图标方法、
  addGestureRecognizer:toDisplayWithIdentity:（旧式）、_canShowWhileLocked。
- 附带观察：jinsb 原生插件能在 SB 运行时新建窗口子类并给现有 view 挂手势
  （MilkyWayReborn 的 MWPassthroughWindow）；脚本引擎常驻 SB。

## 5. 代码结构（仓库内）

```
jinsb-tweaks/
  repo.json                  # 源索引（构建生成，勿手改）
  packages/*.json            # 各插件打包（构建生成，含 tweak.js 全文）
  index.html / README.md / .nojekyll
  src/                       # 源码（改这里）
    source.json
    tweaks/ArcProbe/   {package.json, tweak.js}
    tweaks/ArcTest/    {package.json, tweak.js}
    tweaks/CornerMenu/ {package.json, tweak.js}   # 主开发对象
```

CornerMenu tweak.js 要点：
- ACTIONS 数组定义 11 个动作（id/symbol/中文名）；enabledButtons() 按
  `pref("btn_"+id)` 过滤 + customApp 插入；buildButtons() 重建全部按钮视图
- layout(r)：右下角为圆心，角度 90°→0° 均布，x=W-r·cos，y=H-r·sin；
  高亮 scale 1.22
- onGesture()：state 1 显示+全展开；2 按角度算 highlighted（dist>50）；
  3 松手触发/取消；4/5 隐藏
- setup() 注册手势+建窗口+buildButtons+闪现预览 1.5s；teardown() 注销+隐藏；
  onSwitch/onPrefs 钩子齐全（改设置立即重建+预览）

## 6. 发布流程（每次改版照做）

1. 改 `src/tweaks/CornerMenu/tweak.js`（和/或 package.json），**升 version**
2. 构建：直接运行仓库根目录 `python3 build_source.py src -o .`（与 jinsb 官方
   `tools/make_source.py` 完全兼容，自动生成 `repo.json` 与 `packages/<id>-<version>.json` 及 sha256）
3. 把 public/repo.json、public/packages/*.json 覆盖回仓库根对应位置，
   src/ 同步源码，commit + push main
4. GitHub Pages 自动部署（约 30 秒）；验证
   https://evandbg.github.io/jinsb-tweaks/repo.json 返回新版本
5. 用户在 jinsb 刷新源 → 更新插件 → Inject → 实测 → 回传日志
   （日志行前缀 `[CornerMenu]` / `[ArcTest]` / `[ArcProbe]`）

注意：GitHub App 集成无建仓权限（create_repository 403），但对已有仓库
push_files 正常；网页操作需用户两步验证码。

## 7. 待办（按优先级）

1. **等 0.3 用户反馈**：液态玻璃是否生效（看日志 UIGlassEffect in use）、
   间距/辨识度、右下角触发手感。先修反馈再加功能。
2. 控制中心单例：找 SBControlCenterController 实例的持有者
   （探 SpringBoard 的 controlCenter 相关 property、SBMainDisplaySceneManager、
   views 里找其 view 的 nextResponder 链等）；或验证新建实例 present 是否真有效。
3. 上个 App 取法修正：recentlyUsedBundleIDs 第一位是当前前台 App，
   应取第二位或与当前前台 bundle id 比对后取下一个。
4. App 切换器按钮：攻 SBFluidSwitcherViewController 实例获取与呈现，
   或模拟 Home 键双击类路径。
5. 锁屏显示：查 SBWindow initWithRole: 的 role 取值（探查现有 SB 窗口的 role），
   实现锁屏上也能唤出（Arc 原版有此能力，另有 lockscreenOnly 设置）。
6. 录屏按钮：找无 block 的 start 路径（stopCurrentSession: 可用）。
7. 静音状态语义、Siri 参数、通知中心 block=null 三处实测确认。
8. 体验打磨：展开/收起动画（UIView animateWithDuration 需 block 传不了，
   可用定时器插值或 CALayer 动画）、高亮跟随的弹簧感、按钮顺序可调、
   左右角可选（choice pref）、触发区语义摸清后做角落限定。
9. 多个自定义 App、按钮长按二级动作等，按用户需求再加。

## 8. 协作约定

- 用户中文沟通，直接干练：先做后报、给结论和证据、没验证不说完成。
- 拼好的链接以纯文本返回，不要只给链接卡片。
- 每版改动升版本号、推源后告诉用户更新点和测试方法；
  用户回传 jinsb_log.txt 后先 grep `[CornerMenu]` 行分析再下结论。
- 不确定的私有 API 先写探查（ArcProbe 模式：只读、打日志）再实测，
  不要猜着上线；危险动作（注册系统手势等）必须有关开关可撤销。
