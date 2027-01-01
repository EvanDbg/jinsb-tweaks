// CornerMenu 0.2 - Arc-like corner arc menu, pure JS in SpringBoard.
// Swipe in from the RIGHT edge near the bottom corner: buttons fan out
// along an arc; drag to a button and release to run it.

const BUTTONS = [
  { id: "home",       label: "⌂",  name: "Home" },
  { id: "lock",       label: "🔒", name: "Lock" },
  { id: "cc",         label: "🎛", name: "Control Center" },
  { id: "nc",         label: "🔔", name: "Notifications" },
  { id: "screenshot", label: "📷", name: "Screenshot" },
  { id: "flashlight", label: "🔦", name: "Flashlight" },
  { id: "playpause",  label: "⏯", name: "Play/Pause" },
  { id: "prevapp",    label: "↩",  name: "Previous App" },
  { id: "siri",       label: "🎙", name: "Siri" },
  { id: "ringer",     label: "🔕", name: "Silent" },
  { id: "cancel",     label: "✕",  name: "Cancel" },
];
const BTN = 60;           // button diameter
let target = null, recognizer = null, win = null, mgr = null, identity = null;
let btnViews = [], highlighted = -1, flashOn = false;

function sb() { return cls("UIApplication").sharedApplication(); }
function step(name, fn) {
  try { const r = fn(); log("[CornerMenu] OK " + name); return r; }
  catch (e) { log("[CornerMenu] FAIL " + name + ": " + e); return null; }
}

function runAction(id) {
  log("[CornerMenu] action " + id);
  step("action " + id, () => {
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
        const rc = sb().ringerControl();
        const muted = sb().ringerSwitchState();
        log("[CornerMenu] ringerSwitchState=" + muted);
        rc.setRingerMuted_(!muted);
        break;
      }
      case "prevapp": {
        const ids = cls("SBApplicationController").sharedInstance().recentlyUsedBundleIDs();
        log("[CornerMenu] recent=" + JSON.stringify(ids));
        const list = Array.isArray(ids) ? ids : [];
        const pick = list.find(x => x && x !== "com.apple.springboard");
        if (pick) cls("LSApplicationWorkspace").defaultWorkspace()
          .openApplicationWithBundleID_(pick);
        break;
      }
      case "cc": {
        // Singleton accessor still unknown; try a fresh controller.
        const cc = cls("SBControlCenterController").alloc().init();
        log("[CornerMenu] cc instance=" + cc);
        cc.presentAnimated_(true);
        break;
      }
      case "cancel": break;
    }
  });
}

function layout(radius) {
  const W = device.width, H = device.height, n = BUTTONS.length;
  for (let i = 0; i < n; i++) {
    const ang = (Math.PI / 2) * (1 - i / (n - 1));   // 90deg(up) -> 0deg(left)
    const x = W - radius * Math.cos(ang), y = H - radius * Math.sin(ang);
    btnViews[i].setFrame_([x - BTN / 2, y - BTN / 2, BTN, BTN]);
    btnViews[i].setAlpha_(i === highlighted ? 1.0 : 0.75);
    const s = i === highlighted ? 1.25 : 1.0;
    btnViews[i].setTransform_([s, 0, 0, s, 0, 0]);
  }
}

function onGesture() {
  if (!recognizer) return;
  const state = recognizer.state();
  const loc = recognizer.locationInView_(null);
  const H = device.height;
  const dx = Math.max(device.width - loc[0], 0), dy = Math.max(H - loc[1], 0);
  const dist = Math.hypot(dx, dy);
  const maxR = pref("radius") || 150;

  if (state === 1) {           // began
    highlighted = -1;
    win.setHidden_(false);
    layout(maxR);
    log("[CornerMenu] began loc=" + JSON.stringify(loc));
  } else if (state === 2) {    // changed
    if (dist > 50) {
      const ang = Math.atan2(dy, dx);                    // 0..90deg
      const frac = 1 - ang / (Math.PI / 2);
      highlighted = Math.round(frac * (BUTTONS.length - 1));
    } else highlighted = -1;
    layout(maxR);
  } else if (state === 3) {    // ended
    const pick = highlighted;
    win.setHidden_(true);
    highlighted = -1;
    if (pick >= 0 && dist > 50) runAction(BUTTONS[pick].id);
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
  log("[CornerMenu] ==== setup 0.2 ====");
  target = step("target", () => cls("UIViewController").alloc().init());
  recognizer = step("recognizer", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, "viewWillAppear:"));
  if (!recognizer) return;
  step("edges right", () => { recognizer.setEdges_(8); });
  step("edge region", () => { recognizer._setEdgeRegionSize_(pref("region") || 110); });
  step("bottom edge region", () => { recognizer._setBottomEdgeRegionSize_(pref("region") || 110); });
  step("name", () => { recognizer.setName_("CornerMenu"); });

  identity = step("display identity", () => cls("UIScreen").mainScreen().displayIdentity());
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
      log("[CornerMenu] windowScene attached=" + !!scene);
    }
    win.setRootViewController_(cls("UIViewController").alloc().init());
  });
  btnViews = BUTTONS.map(b => {
    const v = cls("UIView").alloc().initWithFrame_([0, 0, BTN, BTN]);
    v.setBackgroundColor_(cls("UIColor").colorWithRed_green_blue_alpha_(0.08, 0.35, 0.95, 0.95));
    v.layer().setCornerRadius_(BTN / 2);
    v.layer().setBorderWidth_(2);
    v.layer().setBorderColor_(cls("UIColor").whiteColor().CGColor());
    const label = cls("UILabel").alloc().initWithFrame_([0, 0, BTN, BTN]);
    label.setText_(b.label);
    label.setTextAlignment_(1);
    label.setFont_(cls("UIFont").systemFontOfSize_(24));
    label.setTextColor_(cls("UIColor").whiteColor());
    v.addSubview_(label);
    win.addSubview_(v);
    return v;
  });
  // Preview flash so the user can confirm the icons render.
  layout(pref("radius") || 150);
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
onPrefs(() => { if (recognizer) step("region pref", () => {
  recognizer._setEdgeRegionSize_(pref("region") || 110);
  recognizer._setBottomEdgeRegionSize_(pref("region") || 110);
}); });
