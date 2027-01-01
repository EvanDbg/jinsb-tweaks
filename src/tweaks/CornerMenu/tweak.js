// CornerMenu 0.3 - Arc-like corner arc menu, pure JS in SpringBoard.
// Swipe in from the RIGHT edge near the bottom corner; drag to a glass
// button and release to run it. Buttons are configurable in settings.

const ACTIONS = [
  { id: "home",       symbol: "house.fill",            name: "Home" },
  { id: "lock",       symbol: "lock.fill",             name: "锁屏" },
  { id: "cc",         symbol: "switch.2",              name: "控制中心" },
  { id: "nc",         symbol: "bell.fill",             name: "通知" },
  { id: "screenshot", symbol: "camera.fill",           name: "截图" },
  { id: "flashlight", symbol: "flashlight.on.fill",    name: "手电" },
  { id: "playpause",  symbol: "playpause.fill",        name: "播放" },
  { id: "prevapp",    symbol: "arrow.uturn.backward",  name: "上个App" },
  { id: "siri",       symbol: "waveform",              name: "Siri" },
  { id: "ringer",     symbol: "bell.slash.fill",       name: "静音" },
  { id: "cancel",     symbol: "xmark",                 name: "取消" },
];
let buttons = [];        // enabled subset, in order
let target = null, recognizer = null, win = null, mgr = null;
let btnViews = [], highlighted = -1, flashOn = false;

function sb() { return cls("UIApplication").sharedApplication(); }
function step(name, fn) {
  try { const r = fn(); log("[CornerMenu] OK " + name); return r; }
  catch (e) { log("[CornerMenu] FAIL " + name + ": " + e); return null; }
}
function btnSize() { return pref("btnSize") || 54; }
function radius() { return pref("radius") || 290; }

function enabledButtons() {
  const list = ACTIONS.filter(a => pref("btn_" + a.id) !== false);
  const appId = (pref("customApp") || "").trim();
  if (appId) list.splice(Math.max(list.length - 1, 0), 0,
    { id: "app:" + appId, symbol: null, name: "App", bundle: appId });
  return list.length ? list : ACTIONS.slice();
}

function runAction(id) {
  log("[CornerMenu] action " + id);
  step("action " + id, () => {
    if (id.startsWith("app:")) {
      cls("LSApplicationWorkspace").defaultWorkspace()
        .openApplicationWithBundleID_(id.slice(4));
      return;
    }
    switch (id) {
      case "home": sb()._simulateHomeButtonPress(); break;
      case "lock": sb()._simulateLockButtonPress(); break;
      case "screenshot": sb().takeScreenshot(); break;
      case "siri": sb()._toggleSiriWithSourceIfPossible_(0); break;
      case "nc":
        cls("SBCoverSheetPresentationManager").sharedInstance()
          .setCoverSheetPresented_animated_withCompletion_(true, true, null);
        break;
      case "flashlight": {
        const fc = cls("SBUIFlashlightController").sharedInstance();
        flashOn = !flashOn;
        if (flashOn) fc.turnFlashlightOnForReason_("CornerMenu");
        else fc.turnFlashlightOffForReason_("CornerMenu");
        break;
      }
      case "playpause":
        cls("SBMediaController").sharedInstance().togglePlayPauseForEventSource_(0);
        break;
      case "ringer": {
        const muted = sb().ringerSwitchState();
        log("[CornerMenu] ringerSwitchState=" + muted);
        sb().ringerControl().setRingerMuted_(!muted);
        break;
      }
      case "prevapp": {
        const ids = cls("SBApplicationController").sharedInstance().recentlyUsedBundleIDs();
        const list = Array.isArray(ids) ? ids : [];
        const pick = list.find(x => x && x !== "com.apple.springboard");
        log("[CornerMenu] prevapp=" + pick);
        if (pick) cls("LSApplicationWorkspace").defaultWorkspace()
          .openApplicationWithBundleID_(pick);
        break;
      }
      case "cc": {
        const cc = cls("SBControlCenterController").alloc().init();
        cc.presentAnimated_(true);
        break;
      }
      case "cancel": break;
    }
  });
}

function glassEffect() {
  // Real Liquid Glass on iOS 26+; fall back to ultra-thin material blur.
  const GE = cls("UIGlassEffect");
  if (GE) {
    try {
      const e = GE.effectWithStyle_(0);       // regular
      try { e.setIsInteractive_(true); } catch (err) {}
      log("[CornerMenu] UIGlassEffect in use");
      return e;
    } catch (err) { log("[CornerMenu] UIGlassEffect failed: " + err); }
  }
  return cls("UIBlurEffect").effectWithStyle_(15);  // systemUltraThinMaterial
}

function buildButtons() {
  for (const v of btnViews) step("remove old button", () => v.removeFromSuperview());
  buttons = enabledButtons();
  const S = btnSize();
  btnViews = buttons.map(b => {
    const fx = cls("UIVisualEffectView").alloc().initWithEffect_(glassEffect());
    fx.setFrame_([0, 0, S, S]);
    fx.layer().setCornerRadius_(S / 2);
    fx.setClipsToBounds_(true);
    fx.layer().setBorderWidth_(1);
    fx.layer().setBorderColor_(
      cls("UIColor").colorWithRed_green_blue_alpha_(1, 1, 1, 0.55).CGColor());
    const content = fx.contentView();

    const icon = cls("UIImageView").alloc().initWithFrame_([S * 0.24, S * 0.14, S * 0.52, S * 0.44]);
    icon.setContentMode_(1);  // aspectFit
    let img = null;
    if (b.bundle) {
      img = step("app icon " + b.bundle, () =>
        cls("UIImage")._applicationIconImageForBundleIdentifier_format_scale_(b.bundle, 0, device.scale));
    } else {
      img = cls("UIImage").systemImageNamed_(b.symbol);
    }
    if (img) icon.setImage_(img);
    icon.setTintColor_(cls("UIColor").whiteColor());
    content.addSubview_(icon);

    const label = cls("UILabel").alloc().initWithFrame_([0, S * 0.62, S, S * 0.3]);
    label.setText_(b.name);
    label.setTextAlignment_(1);
    label.setFont_(cls("UIFont").systemFontOfSize_(Math.max(9, S * 0.19)));
    label.setTextColor_(cls("UIColor").whiteColor());
    content.addSubview_(label);

    win.addSubview_(fx);
    return fx;
  });
  layout(radius());
  log("[CornerMenu] buttons=" + buttons.map(b => b.id).join(","));
}

function layout(r) {
  const W = device.width, H = device.height, n = buttons.length, S = btnSize();
  for (let i = 0; i < n; i++) {
    const ang = n === 1 ? Math.PI / 4 : (Math.PI / 2) * (1 - i / (n - 1));
    const x = W - r * Math.cos(ang), y = H - r * Math.sin(ang);
    btnViews[i].setFrame_([x - S / 2, y - S / 2, S, S]);
    btnViews[i].setAlpha_(i === highlighted ? 1.0 : 0.88);
    const s = i === highlighted ? 1.22 : 1.0;
    btnViews[i].setTransform_([s, 0, 0, s, 0, 0]);
  }
}

function onGesture() {
  if (!recognizer || !win) return;
  const state = recognizer.state();
  const loc = recognizer.locationInView_(null);
  const dx = Math.max(device.width - loc[0], 0);
  const dy = Math.max(device.height - loc[1], 0);
  const dist = Math.hypot(dx, dy);

  if (state === 1) {
    highlighted = -1;
    win.setHidden_(false);
    layout(radius());
    log("[CornerMenu] began loc=" + JSON.stringify(loc));
  } else if (state === 2) {
    if (dist > 50) {
      const frac = 1 - Math.atan2(dy, dx) / (Math.PI / 2);
      highlighted = Math.round(frac * (buttons.length - 1));
    } else highlighted = -1;
    layout(radius());
  } else if (state === 3) {
    const pick = highlighted;
    win.setHidden_(true);
    highlighted = -1;
    if (pick >= 0 && dist > 50) runAction(buttons[pick].id);
    else log("[CornerMenu] cancelled dist=" + Math.round(dist));
  } else if (state === 4 || state === 5) {
    win.setHidden_(true);
    highlighted = -1;
  }
}

hook("UIViewController", "viewWillAppear:", (self, orig, animated) => {
  let mine = false;
  try { mine = target !== null && self.isEqual_(target); } catch (e) {}
  if (mine) { onGesture(); return; }
  return orig(animated);
});

function setup() {
  log("[CornerMenu] ==== setup 0.3 ====");
  target = step("target", () => cls("UIViewController").alloc().init());
  recognizer = step("recognizer", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, "viewWillAppear:"));
  if (!recognizer) return;
  step("edges right", () => { recognizer.setEdges_(8); });
  step("edge region", () => { recognizer._setEdgeRegionSize_(pref("region") || 220); });
  step("name", () => { recognizer.setName_("CornerMenu"); });

  const identity = step("display identity", () =>
    cls("UIScreen").mainScreen().displayIdentity());
  mgr = step("gesture manager", () =>
    cls("_UISystemGestureManager").sharedInstance()
      ._systemGestureManagerForDisplayWithIdentityCreatingIfNeeded_(identity));
  if (mgr) step("register", () => { mgr.addGestureRecognizer_(recognizer); });

  win = step("window", () =>
    cls("UIWindow").alloc().initWithFrame_([0, 0, device.width, device.height]));
  if (!win) return;
  step("window config", () => {
    win.setWindowLevel_(2000);
    win.setUserInteractionEnabled_(false);
    win.setBackgroundColor_(cls("UIColor").clearColor());
    const existing = views("UIWindow");
    if (existing && existing.length) {
      const scene = existing[0].windowScene();
      if (scene) win.setWindowScene_(scene);
    }
    win.setRootViewController_(cls("UIViewController").alloc().init());
  });
  buildButtons();
  win.setHidden_(false);
  after(1.5, () => { if (win) win.setHidden_(true); });
  log("[CornerMenu] ==== ready: swipe in from RIGHT edge, bottom corner ====");
}

function teardown() {
  log("[CornerMenu] ==== teardown ====");
  if (recognizer) step("disable", () => { recognizer.setEnabled_(false); });
  if (mgr && recognizer) step("unregister", () => { mgr.removeGestureRecognizer_(recognizer); });
  if (win) step("hide", () => { win.setHidden_(true); });
}

setup();
onSwitch(on => { if (on) setup(); else teardown(); });
onPrefs(() => {
  if (recognizer) step("region pref", () =>
    recognizer._setEdgeRegionSize_(pref("region") || 220));
  if (win) { buildButtons(); win.setHidden_(false);
             after(1.5, () => { if (win) win.setHidden_(true); }); }
});
