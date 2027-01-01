// ArcTest 0.2 - find how to register a system gesture from JS.
// 0.1 proved object/window creation and selector strings. Registration
// failed: _UISystemGestureManager is a manager-of-managers keyed by
// display identity. This version introspects that chain and tries each
// plausible route, logging every step. Switch off to unregister/hide.

let target = null;
let recognizer = null;
let win = null;
let registeredVia = null;
let stopPoll = null;
let lastState = -1;
let callbackCount = 0;

function step(name, fn) {
  try {
    const r = fn();
    log("[ArcTest] OK   " + name + (r !== undefined && r !== null ? " -> " + r : ""));
    return r;
  } catch (e) {
    log("[ArcTest] FAIL " + name + " : " + e);
    return null;
  }
}

function methodsWith(obj, keywords) {
  try {
    const desc = String(obj._shortMethodDescription());
    const hits = [];
    for (const line of desc.split("\n")) {
      const low = line.toLowerCase();
      if (keywords.some(k => low.includes(k))) hits.push(line.trim());
    }
    return hits.slice(0, 40).join(" | ");
  } catch (e) { return "ERR " + e; }
}

function describeGesture(tag) {
  if (!recognizer) return;
  try {
    log("[ArcTest] " + tag + " state=" + recognizer.state() +
        " loc=" + JSON.stringify(recognizer.locationInView_(null)) +
        " trans=" + JSON.stringify(recognizer.translationInView_(null)));
  } catch (e) { log("[ArcTest] " + tag + " read failed: " + e); }
}

hook("UIViewController", "viewWillAppear:", (self, orig, animated) => {
  let mine = false;
  try { mine = target !== null && self.isEqual_(target); } catch (e) {}
  if (mine) {
    callbackCount++;
    if (callbackCount <= 30 || callbackCount % 30 === 0)
      describeGesture("CALLBACK #" + callbackCount);
    return;
  }
  return orig(animated);
});

function tryRegister(label, mgr) {
  if (!mgr || registeredVia) return;
  const ok = step("register via " + label, () => {
    mgr.addGestureRecognizer_(recognizer); return true;
  });
  if (ok === true) registeredVia = label;
}

function setup() {
  log("[ArcTest] ==== setup 0.2 ====");

  target = step("create target", () => cls("UIViewController").alloc().init());
  recognizer = step("create recognizer", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, "viewWillAppear:"));
  if (!recognizer) return;
  step("setEdges left", () => { recognizer.setEdges_(2); });
  step("setName", () => { recognizer.setName_("ArcTest"); });

  const uiMgr = step("_UISystemGestureManager sharedInstance", () =>
    cls("_UISystemGestureManager").sharedInstance());
  if (uiMgr) {
    log("[ArcTest] uiMgr methods: " +
        methodsWith(uiMgr, ["gesture", "display", "manager", "window"]));
    step("uiMgr description", () => String(uiMgr.description()).slice(0, 600));
  }

  // Hunt for a display identity.
  let identity = null;
  const screen = step("UIScreen mainScreen", () => cls("UIScreen").mainScreen());
  if (screen) {
    log("[ArcTest] UIScreen methods: " +
        methodsWith(screen, ["display", "identity"]));
    identity = step("screen _displayIdentity", () => screen._displayIdentity()) ||
               step("screen displayIdentity", () => screen.displayIdentity());
  }
  if (!identity) {
    const fbdm = step("FBDisplayManager sharedInstance", () =>
      cls("FBDisplayManager").sharedInstance());
    if (fbdm) {
      log("[ArcTest] FBDisplayManager methods: " +
          methodsWith(fbdm, ["display", "identity", "main"]));
      const main = step("FBDisplayManager mainDisplay", () => fbdm.mainDisplay());
      if (main) {
        log("[ArcTest] mainDisplay methods: " +
            methodsWith(main, ["identity", "display"]));
        identity = step("mainDisplay identity", () => main.identity()) ||
                   step("mainDisplay displayIdentity", () => main.displayIdentity());
      }
    }
  }
  log("[ArcTest] identity=" + identity);

  if (uiMgr && identity) {
    const sbMgr = step("uiMgr _systemGestureManagerForDisplayWithIdentityCreatingIfNeeded", () =>
      uiMgr._systemGestureManagerForDisplayWithIdentityCreatingIfNeeded_(identity));
    tryRegister("SBSystemGestureManager(from uiMgr)", sbMgr);
    if (!registeredVia) {
      const w = step("uiMgr windowForSystemGesturesForDisplayWithIdentity", () =>
        uiMgr.windowForSystemGesturesForDisplayWithIdentity_(identity));
      if (w) {
        step("add recognizer to system gesture window", () => {
          w.addGestureRecognizer_(recognizer); return true;
        }) === true && (registeredVia = "systemGestureWindow.addGestureRecognizer");
      }
    }
  }

  // Who else might own the SBSystemGestureManager?
  if (!registeredVia) {
    const app = step("UIApplication sharedApplication", () =>
      cls("UIApplication").sharedApplication());
    if (app) {
      log("[ArcTest] SpringBoard gesture methods: " +
          methodsWith(app, ["gesturemanager", "systemgesture"]));
      tryRegister("app.systemGestureManager",
        step("app systemGestureManager", () => app.systemGestureManager()));
    }
  }
  log("[ArcTest] registeredVia=" + registeredVia);

  // SBWindow init variants (lock-screen window route).
  for (const name of ["SBSecureMainScreenActiveInterfaceOrientationWindow",
                      "SBMainScreenActiveInterfaceOrientationWindow", "SBWindow"]) {
    const c = cls(name);
    if (c) log("[ArcTest] " + name + " init methods: " +
               methodsWith(c, ["init", "window", "secure"]));
    else log("[ArcTest] " + name + " MISS class");
  }

  // Visible marker window again (proves window route still fine).
  win = step("create UIWindow", () =>
    cls("UIWindow").alloc().initWithFrame_([0, 0, device.width, device.height]));
  if (win) {
    step("show marker window", () => {
      win.setWindowLevel_(2000);
      win.setUserInteractionEnabled_(false);
      win.setBackgroundColor_(cls("UIColor").clearColor());
      const marker = cls("UIView").alloc()
        .initWithFrame_([0, device.height - 120, 120, 120]);
      marker.setBackgroundColor_(cls("UIColor").redColor());
      marker.setAlpha_(0.45);
      win.addSubview_(marker);
      win.setHidden_(false);
    });
  }

  stopPoll = every(0.05, () => {
    if (!recognizer) return;
    try {
      const st = recognizer.state();
      if (st !== lastState) { lastState = st; describeGesture("POLL"); }
    } catch (e) {}
  });

  log("[ArcTest] ==== ready: swipe in from the LEFT edge ====");
}

function teardown() {
  log("[ArcTest] ==== teardown ====");
  if (stopPoll) { try { stopPoll(); } catch (e) {} stopPoll = null; }
  if (recognizer) step("disable recognizer", () => { recognizer.setEnabled_(false); });
  if (win) step("hide window", () => { win.setHidden_(true); });
}

setup();
onSwitch(on => { if (on) setup(); else teardown(); });
