// ArcTest 0.1 - JS feasibility prototype for an Arc-like tweak.
// Tests, step by step with logs:
//   1. create objects (UIViewController target, gesture recognizer, window, view)
//   2. pass a selector as a string to initWithTarget:action:
//   3. register the recognizer as a system gesture
//   4. receive the gesture callback through a hooked method on our own target
//   5. poll recognizer state as a fallback signal
// Switch the tweak off to unregister and hide everything.

let target = null;      // our own UIViewController, used only as gesture target
let recognizer = null;
let win = null;
let stopPoll = null;
let lastState = -1;
let callbackCount = 0;

function step(name, fn) {
  try {
    const r = fn();
    log("[ArcTest] OK   " + name + (r !== undefined ? " -> " + r : ""));
    return r;
  } catch (e) {
    log("[ArcTest] FAIL " + name + " : " + e);
    return null;
  }
}

function describeGesture(tag) {
  if (!recognizer) return;
  try {
    const st = recognizer.state();
    const loc = recognizer.locationInView_(null);
    const tr = recognizer.translationInView_(null);
    log("[ArcTest] " + tag + " state=" + st +
        " loc=" + JSON.stringify(loc) + " trans=" + JSON.stringify(tr));
  } catch (e) {
    log("[ArcTest] " + tag + " read failed: " + e);
  }
}

// Callback receiver: hook a method on UIViewController; only our own
// instance (never shown) is treated as the gesture callback, every
// other view controller goes to the original implementation.
hook("UIViewController", "viewWillAppear:", (self, orig, animated) => {
  let mine = false;
  try { mine = target !== null && self.isEqual_(target); } catch (e) {}
  if (mine) {
    callbackCount++;
    if (callbackCount <= 30 || callbackCount % 30 === 0) {
      describeGesture("CALLBACK #" + callbackCount);
    }
    return;
  }
  return orig(animated);
});

function setup() {
  log("[ArcTest] ==== setup ==== " + device.model + " iOS " + device.system +
      " " + device.width + "x" + device.height);

  target = step("create target UIViewController", () =>
    cls("UIViewController").alloc().init());
  if (!target) return;

  recognizer = step("create SBScreenEdgePanGestureRecognizer target/action", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, "viewWillAppear:"));
  if (!recognizer) return;

  step("setEdges left (2)", () => { recognizer.setEdges_(2); });
  step("_setEdgeRegionSize 60", () => { recognizer._setEdgeRegionSize_(60); });
  step("setName ArcTest", () => { recognizer.setName_("ArcTest"); });

  let registered = false;
  const mgr1 = step("_UISystemGestureManager sharedInstance", () =>
    cls("_UISystemGestureManager").sharedInstance());
  if (mgr1) {
    registered = step("register via _UISystemGestureManager", () => {
      mgr1.addGestureRecognizer_(recognizer); return true;
    }) === true;
  }
  if (!registered) {
    const mgr2 = step("SBSystemGestureManager systemGestureManager", () =>
      cls("SBSystemGestureManager").systemGestureManager());
    if (mgr2) {
      registered = step("register via SBSystemGestureManager", () => {
        mgr2.addGestureRecognizer_(recognizer); return true;
      }) === true;
    }
  }
  log("[ArcTest] registered=" + registered);

  // Window + visible marker (bottom-left translucent red square).
  win = step("create UIWindow", () =>
    cls("UIWindow").alloc().initWithFrame_([0, 0, device.width, device.height]));
  if (win) {
    step("configure window", () => {
      win.setWindowLevel_(2000);
      win.setUserInteractionEnabled_(false);
      win.setBackgroundColor_(cls("UIColor").clearColor());
    });
    const marker = step("create marker view", () =>
      cls("UIView").alloc().initWithFrame_([0, device.height - 120, 120, 120]));
    if (marker) {
      step("style + add marker", () => {
        marker.setBackgroundColor_(cls("UIColor").redColor());
        marker.setAlpha_(0.45);
        win.addSubview_(marker);
      });
    }
    step("show window", () => { win.setHidden_(false); });
  }

  // Secure window class creation only (not shown) - lock screen route.
  step("create SBSecure window (not shown)", () =>
    cls("SBSecureMainScreenActiveInterfaceOrientationWindow").alloc()
      .initWithFrame_([0, 0, device.width, device.height]));

  // Fallback: poll recognizer state, log changes only.
  stopPoll = every(0.05, () => {
    if (!recognizer) return;
    try {
      const st = recognizer.state();
      if (st !== lastState) {
        lastState = st;
        describeGesture("POLL");
      }
    } catch (e) {}
  });

  log("[ArcTest] ==== ready: swipe in from the LEFT edge ====");
}

function teardown() {
  log("[ArcTest] ==== teardown ====");
  if (stopPoll) { try { stopPoll(); } catch (e) {} stopPoll = null; }
  if (recognizer) {
    step("unregister recognizer", () => {
      const m = cls("_UISystemGestureManager").sharedInstance();
      if (m) m.removeGestureRecognizer_(recognizer);
    });
    step("disable recognizer", () => { recognizer.setEnabled_(false); });
  }
  if (win) step("hide window", () => { win.setHidden_(true); });
}

setup();
onSwitch(on => { if (on) setup(); else teardown(); });
