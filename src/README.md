# ArcProbe — iOS 27 SpringBoard 类探查 (jinsb 插件源)

只读探查: 不 hook、不改任何状态。启用后把结果写进 jinsb 日志,
每行以 `[ArcProbe]` 开头。

## 它查什么
Arc (iOS 13) 用到的类/方法在当前 iOS 上是否还存在, 分四组:
- gesture: SBSystemGestureManager / SBScreenEdgePanGestureRecognizer 等 (手势注册, 最关键)
- window: 锁屏安全窗口类 / SpringBoard 本体的 home/lock/screenshot/siri
- action: 切换器 / 控制中心 / 通知中心 / 媒体 / 手电 / 录屏
- app: 打开 App / App 图标 / 上一个 App 相关

每个类还会输出方法表里的关键词命中, 用来找改名后的替代方法。

## 用法 (插件源方式)
1. 在 jinsb 仓库目录里构建这个源:
   `tools/make_source.py <本目录> -o public`
2. 把生成的 `public/` 放到任意静态托管 (GitHub Pages 即可)
3. jinsb → Sources 页签添加该地址 → 启用 ArcProbe → 点 Inject
4. Log 页签里复制全部 `[ArcProbe]` 行发回

## 用法 (临时方式)
也可以把 `tweaks/ArcProbe/tweak.js` 的内容通过 rl_cmd 机制执行:
以 `inject cmd` 参数启动 jinsb, 往 `Documents/rl_cmd.txt` 写一行 `js <代码>`。
代码较长, 插件源方式更省事。

## 注意
- 探查本身只调用 `_shortMethodDescription()` / `respondsToSelector:` / `views()`,
  不应引起 respring; 若日志中途断掉, 记下最后一条 [ArcProbe] 行发回, 那也是信息。
- 跑完即可关闭/删除该插件, 无残留。
