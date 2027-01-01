// CornerMenu 0.6 - Liquid-glass corner arc menu, pure JS in SpringBoard.
// Improvements in 0.6:
//   - Instant app launching via SpringBoard's in-process
//     launchApplicationWithIdentifier:suspended: (eliminates lsd XPC stall)
//   - Dedicated Liquid Glass Exit button at the gesture start position:
//     activates under/near finger (or when dragged back) and exits cleanly on release
//   - Smarter prevapp selection skipping the current frontmost app

const ACTIONS = [
  { id: "home",       symbol: "house.fill",           name: "Home" },
  { id: "lock",       symbol: "lock.fill",            name: "锁屏" },
  { id: "cc",         symbol: "switch.2",             name: "控制中心" },
  { id: "nc",         symbol: "bell.fill",            name: "通知" },
  { id: "screenshot", symbol: "camera.fill",          name: "截图" },
  { id: "flashlight", symbol: "flashlight.on.fill",   name: "手电" },
  { id: "playpause",  symbol: "playpause.fill",       name: "播放" },
  { id: "prevapp",    symbol: "arrow.uturn.backward", name: "上个App" },
  { id: "siri",       symbol: "waveform",             name: "Siri" },
  { id: "ringer",     symbol: "bell.slash.fill",      name: "静音" },
  { id: "cancel",     symbol: "xmark",                name: "取消" },
];
const CUSTOM_APP_KEYS = ["customApp", "customApp2", "customApp3", "customApp4", "customApp5"];
const DEADZONE = 52;
const EXIT_IDX = -2;

let isEnabled = false;
let buttons = [];       // active arc button definitions
let btnItems = [];      // rendered arc button wrappers & state
let exitItem = null;    // dedicated corner/start-position exit button
let target = null, recognizer = null, win = null, mgr = null;
let highlighted = -1, flashOn = false;
let animGen = 0;        // generation counter to guard delayed hide timers
let ringSplitDist = 0;  // radial threshold between inner & outer ring (0 = single ring)
let minRingR = 290;     // innermost arc radius (used to keep exit button clear of arc)
let loggedGlass = false, loggedAnim = false;

// Retained UIColor palette (prevents temporary UIColor autorelease before CGColor use)
let COLORS = null;
// Haptic generators
let haptics = { sel: null, light: null, med: null, heavy: null };

function sb() { return cls("UIApplication").sharedApplication(); }
function step(name, fn) {
  try { const r = fn(); log("[CornerMenu] OK " + name); return r; }
  catch (e) { log("[CornerMenu] FAIL " + name + ": " + e); return null; }
}
function rgba(r, g, b, a) {
  return cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a);
}
function initColors() {
  if (COLORS) return COLORS;
  const UC = cls("UIColor");
  COLORS = {
    clear:           UC.clearColor(),
    white:           UC.whiteColor(),
    black:           UC.blackColor(),
    borderNormal:    rgba(1.0, 1.0, 1.0, 0.50),
    borderDim:       rgba(1.0, 1.0, 1.0, 0.34),
    borderSelected:  rgba(1.0, 1.0, 1.0, 0.94),
    borderExitSel:   rgba(1.0, 0.82, 0.84, 0.96),
    shadowSelected:  rgba(0.40, 0.78, 1.0, 1.0),
    shadowExitSel:   rgba(1.0, 0.30, 0.36, 1.0),
    topSheen:        rgba(1.0, 1.0, 1.0, 0.09),
    glowSelected:    rgba(0.42, 0.80, 1.0, 0.25),
    glowExitSel:     rgba(1.0, 0.32, 0.38, 0.30),
    tintNormal:      rgba(1.0, 1.0, 1.0, 0.09),
    tintClear:       rgba(1.0, 1.0, 1.0, 0.03),
    tintDark:        rgba(0.06, 0.07, 0.11, 0.44),
    tintSelLight:    rgba(0.28, 0.68, 1.0, 0.36),
    tintSelDark:     rgba(0.32, 0.72, 1.0, 0.48),
    tintExitLight:   rgba(1.0, 0.26, 0.34, 0.40),
    tintExitDark:    rgba(1.0, 0.28, 0.36, 0.52),
  };
  return COLORS;
}

// ---------- Preferences ----------
function btnSize()     { return Number(pref("btnSize")) || 54; }
function radius()      { return Number(pref("radius")) || 290; }
function regionSize()  { return Number(pref("region")) || 220; }
function glassStyle()  { return pref("glassStyle") || "标准液态玻璃"; }
function animStyle()   { return pref("animStyle") || "弹簧"; }
function layoutMode()  { return pref("layoutMode") || "自动双弧"; }
function showExitBtn() { return pref("showExitBtn") !== false; }
function hapticLevel() {
  const v = pref("haptic") || "适中";
  if (v === "关闭") return 0;
  if (v === "轻柔") return 1;
  if (v === "强劲") return 3;
  return 2;
}

// ---------- Haptics ----------
function makeFeedbackGen(className, style) {
  try {
    const C = cls(className);
    if (!C) return null;
    if (style !== undefined) {
      if (win && C.respondsToSelector_("feedbackGeneratorWithStyle:forView:")) {
        try { return C.feedbackGeneratorWithStyle_forView_(style, win); } catch (e) {}
      }
      return C.alloc().initWithStyle_(style);
    }
    if (win && C.respondsToSelector_("feedbackGeneratorForView:")) {
      try { return C.feedbackGeneratorForView_(win); } catch (e) {}
    }
    return C.alloc().init();
  } catch (e) {
    return null;
  }
}

function initHaptics() {
  haptics.sel   = makeFeedbackGen("UISelectionFeedbackGenerator");
  haptics.light = makeFeedbackGen("UIImpactFeedbackGenerator", 0);
  haptics.med   = makeFeedbackGen("UIImpactFeedbackGenerator", 1);
  haptics.heavy = makeFeedbackGen("UIImpactFeedbackGenerator", 2);
  log("[CornerMenu] haptics sel=" + (!!haptics.sel) +
      " impact=" + (!!haptics.light) + "/" + (!!haptics.med) + "/" + (!!haptics.heavy));
}

function hapticPrepare() {
  if (hapticLevel() === 0) return;
  try { if (haptics.sel)   haptics.sel.prepare(); } catch (e) {}
  try { if (haptics.light) haptics.light.prepare(); } catch (e) {}
  try { if (haptics.med)   haptics.med.prepare(); } catch (e) {}
  try { if (haptics.heavy) haptics.heavy.prepare(); } catch (e) {}
}

function fireImpact(gen, intensity) {
  if (!gen) return;
  try {
    if (gen.respondsToSelector_("impactOccurredWithIntensity:")) {
      gen.impactOccurredWithIntensity_(intensity);
    } else {
      gen.impactOccurred();
    }
  } catch (e) {
    try { gen.impactOccurred(); } catch (e2) {}
  }
}

function hapticOpen() {
  const lv = hapticLevel();
  if (lv === 0) return;
  const gen = lv === 3 ? (haptics.med || haptics.light) : haptics.light;
  fireImpact(gen, lv === 1 ? 0.55 : (lv === 3 ? 0.85 : 0.72));
}

function hapticSelect() {
  const lv = hapticLevel();
  if (lv === 0) return;
  if (lv === 3 && haptics.light) {
    fireImpact(haptics.light, 0.75);
    try { haptics.light.prepare(); } catch (e) {}
    return;
  }
  if (haptics.sel) {
    try { haptics.sel.selectionChanged(); haptics.sel.prepare(); } catch (e) {}
  } else if (haptics.light) {
    fireImpact(haptics.light, 0.45);
  }
}

function hapticConfirm() {
  const lv = hapticLevel();
  if (lv === 0) return;
  if (lv === 1) fireImpact(haptics.light, 0.75);
  else if (lv === 3) fireImpact(haptics.heavy || haptics.med, 1.0);
  else fireImpact(haptics.med || haptics.light, 0.9);
}

// ---------- Multiple Custom Apps ----------
function resolveAppName(bundleId, customName) {
  if (customName) return customName;
  try {
    const ac = cls("SBApplicationController").sharedInstance();
    if (ac) {
      const app = ac.applicationWithBundleIdentifier_(bundleId);
      if (app) {
        const dn = app.displayName();
        if (dn && String(dn).trim()) return String(dn).trim();
      }
    }
  } catch (e) {}
  try {
    const proxy = cls("LSApplicationProxy").applicationProxyForIdentifier_(bundleId);
    if (proxy) {
      const ln = proxy.localizedName();
      if (ln && String(ln).trim()) return String(ln).trim();
    }
  } catch (e) {}
  const parts = bundleId.split(".");
  return parts[parts.length - 1] || "App";
}

function parseCustomApps() {
  const result = [];
  const seen = {};
  for (const key of CUSTOM_APP_KEYS) {
    const raw = (pref(key) || "").trim();
    if (!raw) continue;
    const entries = raw.split(/[,，;；\n]+/);
    for (const entry of entries) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      let bundleId = trimmed;
      let label = "";
      const eq = trimmed.search(/[=＝]/);
      if (eq > 0) {
        bundleId = trimmed.slice(0, eq).trim();
        label = trimmed.slice(eq + 1).trim();
      }
      if (!bundleId) continue;
      const lower = bundleId.toLowerCase();
      if (seen[lower]) continue;
      seen[lower] = true;
      result.push({
        id: "app:" + bundleId,
        symbol: null,
        name: resolveAppName(bundleId, label),
        bundle: bundleId,
      });
    }
  }
  return result;
}

function enabledButtons() {
  const list = ACTIONS.filter(a => {
    const val = pref("btn_" + a.id);
    if (a.id === "cancel") return val === true;
    return val !== false;
  });
  const apps = parseCustomApps();
  if (apps.length) {
    const cancelIdx = list.findIndex(a => a.id === "cancel");
    if (cancelIdx >= 0) list.splice(cancelIdx, 0, ...apps);
    else list.push(...apps);
  }
  return list.length ? list : ACTIONS.slice(0, ACTIONS.length - 1);
}

// ---------- Fast App Launch & Actions ----------
function launchApp(bundleId) {
  if (!bundleId) return;
  const app = sb();
  // 1) Primary: SpringBoard in-process direct launcher (instant, zero lsd XPC stall)
  try {
    if (app && app.respondsToSelector_("launchApplicationWithIdentifier:suspended:")) {
      const ok = app.launchApplicationWithIdentifier_suspended_(bundleId, false);
      log("[CornerMenu] launch direct " + bundleId + " -> " + ok);
      if (ok) return;
    }
  } catch (e) {
    log("[CornerMenu] launch direct err: " + e);
  }
  // 2) Secondary: async non-blocking FrontBoardServices open
  try {
    const FBS = cls("FBSOpenApplicationService");
    if (FBS && FBS.respondsToSelector_("serviceWithDefaultShellEndpoint")) {
      const svc = FBS.serviceWithDefaultShellEndpoint();
      if (svc && svc.respondsToSelector_("openApplication:withOptions:completion:")) {
        svc.openApplication_withOptions_completion_(bundleId, null, null);
        log("[CornerMenu] launch FBS " + bundleId);
        return;
      }
    }
  } catch (e) {
    log("[CornerMenu] launch FBS err: " + e);
  }
  // 3) Final fallback: LaunchServices workspace
  log("[CornerMenu] launch LS fallback " + bundleId);
  cls("LSApplicationWorkspace").defaultWorkspace()
    .openApplicationWithBundleID_(bundleId);
}

function runAction(id) {
  log("[CornerMenu] action " + id);
  if (id.startsWith("app:")) {
    const bundleId = id.slice(4);
    // Run on next tick so the edge-pan gesture finishes teardown before app transition
    after(0.01, () => step("launch " + bundleId, () => launchApp(bundleId)));
    return;
  }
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
        const muted = sb().ringerSwitchState();
        log("[CornerMenu] ringerSwitchState=" + muted);
        sb().ringerControl().setRingerMuted_(!muted);
        break;
      }
      case "prevapp": {
        const ids = cls("SBApplicationController").sharedInstance().recentlyUsedBundleIDs();
        const list = (Array.isArray(ids) ? ids : []).filter(x => x && x !== "com.apple.springboard");
        let front = null;
        try {
          const fApp = sb()._accessibilityFrontMostApplication();
          if (fApp) front = String(fApp.bundleIdentifier() || "");
        } catch (e) {}
        let pick = list[0];
        if (front && list.length > 1 && list[0] === front) pick = list[1];
        log("[CornerMenu] prevapp front=" + front + " pick=" + pick);
        if (pick) after(0.01, () => step("launch " + pick, () => launchApp(pick)));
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

// ---------- Liquid Glass Effects ----------
// variant: "normal" | "selected" | "exitSelected"
function makeGlassEffect(variant) {
  const C = initColors();
  const style = glassStyle();
  const isClear = style === "清透玻璃";
  const isDark  = style === "深色磨砂";
  const GE = cls("UIGlassEffect");
  if (GE) {
    try {
      let e = null;
      if (isClear) {
        try { e = GE.effectWithStyle_(1); } catch (err) {}
      }
      if (!e) e = GE.effectWithStyle_(0);

      let okInteractive = false, okTint = false;
      try { e.setInteractive_(true); okInteractive = true; }
      catch (err) {
        try { e.setIsInteractive_(true); okInteractive = true; } catch (err2) {}
      }

      try {
        let tint = C.tintNormal;
        if (variant === "exitSelected") tint = isDark ? C.tintExitDark : C.tintExitLight;
        else if (variant === "selected") tint = isDark ? C.tintSelDark : C.tintSelLight;
        else if (isDark) tint = C.tintDark;
        else if (isClear) tint = C.tintClear;
        e.setTintColor_(tint);
        okTint = true;
      } catch (err) {}

      if (!loggedGlass) {
        loggedGlass = true;
        log("[CornerMenu] UIGlassEffect active style=" + style +
            " interactive=" + okInteractive + " tint=" + okTint);
      }
      return e;
    } catch (err) {
      if (!loggedGlass) {
        loggedGlass = true;
        log("[CornerMenu] UIGlassEffect failed: " + err);
      }
    }
  }
  const isSel = variant !== "normal";
  if (isDark) return cls("UIBlurEffect").effectWithStyle_(isSel ? 18 : 16);
  return cls("UIBlurEffect").effectWithStyle_(isSel ? 13 : 15);
}

// ---------- CoreAnimation Helpers ----------
function attachAnim(layer, keyPath, fromVal, toVal, animKey, opts) {
  const mode = animStyle();
  if (mode === "关闭" || !layer) return;
  if (Math.abs(toVal - fromVal) < 0.0005) return;
  try {
    let anim = null;
    if (mode === "弹簧" && (!opts || opts.spring !== false)) {
      const CA = cls("CASpringAnimation");
      if (CA) {
        anim = CA.animationWithKeyPath_(keyPath);
        anim.setMass_(opts && opts.mass ? opts.mass : 0.9);
        anim.setStiffness_(opts && opts.stiffness ? opts.stiffness : 360);
        anim.setDamping_(opts && opts.damping ? opts.damping : 23);
        anim.setInitialVelocity_(0);
        let dur = 0.36;
        try { dur = Math.min(Math.max(anim.settlingDuration(), 0.16), 0.56); } catch (e) {}
        anim.setDuration_(dur);
      }
    }
    if (!anim) {
      const CB = cls("CABasicAnimation");
      if (!CB) return;
      anim = CB.animationWithKeyPath_(keyPath);
      anim.setDuration_(opts && opts.duration ? opts.duration : 0.20);
      try {
        const tf = cls("CAMediaTimingFunction").functionWithName_(
          opts && opts.timing ? opts.timing : "easeOut");
        if (tf) anim.setTimingFunction_(tf);
      } catch (e) {}
    }
    anim.setFromValue_(fromVal);
    anim.setToValue_(toVal);
    anim.setRemovedOnCompletion_(true);
    layer.addAnimation_forKey_(anim, animKey);
    if (!loggedAnim) {
      loggedAnim = true;
      log("[CornerMenu] animation active mode=" + mode);
    }
  } catch (e) {
    if (!loggedAnim) {
      loggedAnim = true;
      log("[CornerMenu] animation fallback (immediate): " + e);
    }
  }
}

function readVisualState(item) {
  let vx = item.cx, vy = item.cy, vs = item.scale, va = item.alpha;
  try {
    const pres = item.container.layer().presentationLayer();
    if (pres) {
      const pos = pres.position();
      if (Array.isArray(pos) && pos.length >= 2 && isFinite(pos[0]) && isFinite(pos[1])) {
        vx = pos[0]; vy = pos[1];
      }
      const op = pres.opacity();
      if (typeof op === "number" && isFinite(op)) va = op;
      const sc = pres.valueForKeyPath_("transform.scale");
      if (typeof sc === "number" && isFinite(sc) && sc > 0.05) vs = sc;
    }
  } catch (e) {}
  return { x: vx, y: vy, s: vs, a: va };
}

function setItemMotion(item, toX, toY, toScale, toAlpha, opts) {
  const layer = item.container.layer();
  const cur = (opts && opts.fromExact)
    ? { x: item.cx, y: item.cy, s: item.scale, a: item.alpha }
    : readVisualState(item);

  item.cx = toX; item.cy = toY; item.scale = toScale; item.alpha = toAlpha;

  item.container.setCenter_([toX, toY]);
  item.container.setTransform_([toScale, 0, 0, toScale, 0, 0]);
  item.container.setAlpha_(toAlpha);

  if (!opts || opts.immediate) {
    try { layer.removeAllAnimations(); } catch (e) {}
    return;
  }

  attachAnim(layer, "position.x", cur.x, toX, "cm_px", opts);
  attachAnim(layer, "position.y", cur.y, toY, "cm_py", opts);
  attachAnim(layer, "transform.scale", cur.s, toScale, "cm_scale", opts);
  attachAnim(layer, "opacity", cur.a, toAlpha, "cm_alpha", {
    spring: false,
    duration: opts.alphaDuration || 0.16,
    timing: "easeOut",
  });
}

// ---------- Normal & Selected Glass Visuals ----------
function applyButtonVisual(item, selected, anySelected, animate) {
  const C = initColors();
  const needEffect = (item.isSelected !== selected);
  item.isSelected = selected;

  const fxLayer = item.fx.layer();
  const cLayer  = item.container.layer();

  if (needEffect) {
    try { item.fx.setEffect_(selected ? item.fxSelected : item.fxNormal); } catch (e) {}
  }

  const prevGlow = item.glowAlpha;
  const nextGlow = selected ? 1.0 : 0.0;
  item.glowAlpha = nextGlow;
  item.glow.setAlpha_(nextGlow);
  if (animate && Math.abs(nextGlow - prevGlow) > 0.01) {
    attachAnim(item.glow.layer(), "opacity", prevGlow, nextGlow, "cm_glow", {
      spring: false, duration: 0.16, timing: "easeOut",
    });
  }

  if (selected) {
    fxLayer.setBorderWidth_(1.8);
    fxLayer.setBorderColor_((item.isExit ? C.borderExitSel : C.borderSelected).CGColor());
    cLayer.setShadowColor_((item.isExit ? C.shadowExitSel : C.shadowSelected).CGColor());
    cLayer.setShadowOpacity_(0.62);
    cLayer.setShadowRadius_(16);
    cLayer.setShadowOffset_([0, 0]);
    try { win.bringSubviewToFront_(item.container); } catch (e) {}
  } else {
    fxLayer.setBorderWidth_(0.85);
    fxLayer.setBorderColor_((anySelected ? C.borderDim : C.borderNormal).CGColor());
    cLayer.setShadowColor_(C.black.CGColor());
    cLayer.setShadowOpacity_(0.26);
    cLayer.setShadowRadius_(10);
    cLayer.setShadowOffset_([0, 4]);
  }
}

// ---------- Arc Slot Geometry, Exit Anchor & Hit Testing ----------
function screenPads(S) {
  return {
    right:  Math.ceil(S * 0.66 + 12),
    bottom: Math.ceil(S * 0.66 + 24),
  };
}

function ringAngles(rr, padRight, padBottom) {
  const safeR = Math.max(rr, Math.max(padRight, padBottom) + 12);
  let aStart = Math.acos(Math.min(0.85, padRight / safeR));
  let aEnd   = Math.asin(Math.min(0.85, padBottom / safeR));
  if (aStart - aEnd < 0.25) {
    const mid = Math.PI / 4;
    aStart = mid + 0.125;
    aEnd   = mid - 0.125;
  }
  return { aStart, aEnd };
}

function computeSlots() {
  const W = device.width, H = device.height;
  const n = btnItems.length, S = btnSize(), R = radius();
  if (!n) return;

  const pads = screenPads(S);
  const rOuter = Math.max(R, pads.bottom + 60);
  const outerBounds = ringAngles(rOuter, pads.right, pads.bottom);
  const outerArcLen = rOuter * (outerBounds.aStart - outerBounds.aEnd);
  const maxOnOuter  = Math.max(5, Math.floor(outerArcLen / (S * 1.02)) + 1);

  const useDual = (layoutMode() !== "强制单弧") && (n > maxOnOuter);
  const outerCount = useDual ? Math.min(maxOnOuter, n - 2) : n;
  const innerCount = n - outerCount;
  const rInner = Math.max(pads.bottom + 44, rOuter - Math.max(S * 1.42, 76));
  ringSplitDist = useDual ? (rOuter + rInner) / 2 : 0;
  minRingR = useDual ? rInner : rOuter;

  function placeRing(startIdx, count, rr, ringId) {
    const { aStart, aEnd } = ringAngles(rr, pads.right, pads.bottom);
    for (let k = 0; k < count; k++) {
      const ang = count === 1
        ? (aStart + aEnd) / 2
        : aStart - (aStart - aEnd) * (k / (count - 1));
      const item = btnItems[startIdx + k];
      item.ring  = ringId;
      item.ringR = rr;
      item.ang   = ang;
      item.baseX = Math.min(W - pads.right, Math.max(pads.right, W - rr * Math.cos(ang)));
      item.baseY = Math.min(H - pads.bottom, Math.max(pads.bottom, H - rr * Math.sin(ang)));
    }
  }

  placeRing(0, outerCount, rOuter, 0);
  if (useDual && innerCount > 0) placeRing(outerCount, innerCount, rInner, 1);
}

function placeExitAnchor(startLoc) {
  if (!exitItem) return;
  const W = device.width, H = device.height, S = btnSize();
  const pads = screenPads(S);
  // Default clean bottom-right hub inside screen margins
  const hubX = W - pads.right;
  const hubY = H - pads.bottom;

  let ex = hubX, ey = hubY;
  if (Array.isArray(startLoc) && startLoc.length >= 2 && isFinite(startLoc[0]) && isFinite(startLoc[1])) {
    ex = Math.min(hubX, Math.max(pads.right, startLoc[0]));
    ey = Math.min(hubY, Math.max(pads.bottom, startLoc[1]));
    // Keep exit button inside the inner clear zone of the arc
    const maxExitDist = Math.max(78, minRingR - Math.max(S * 1.45, 78));
    const edx = W - ex, edy = H - ey;
    const edist = Math.hypot(edx, edy);
    if (edist > maxExitDist && edist > 1) {
      const k = maxExitDist / edist;
      ex = Math.min(hubX, Math.max(pads.right, W - edx * k));
      ey = Math.min(hubY, Math.max(pads.bottom, H - edy * k));
    }
    // Guarantee no overlap with any arc button
    const minSep = S * 1.18;
    for (let i = 0; i < btnItems.length; i++) {
      if (Math.hypot(ex - btnItems[i].baseX, ey - btnItems[i].baseY) < minSep) {
        ex = hubX; ey = hubY;
        break;
      }
    }
  }
  exitItem.baseX = ex;
  exitItem.baseY = ey;
}

function hitTest(locX, locY, dx, dy, dist) {
  if (exitItem) {
    const exitHitR = Math.max(btnSize() * 0.92, 50);
    if (Math.hypot(locX - exitItem.baseX, locY - exitItem.baseY) <= exitHitR) {
      return EXIT_IDX;
    }
  }
  if (dist <= DEADZONE || !btnItems.length) return exitItem ? EXIT_IDX : -1;

  const fingerAng = Math.atan2(dy, dx);
  const wantRing = (ringSplitDist > 0 && dist < ringSplitDist) ? 1 : 0;

  let bestIdx = -1, bestDiff = 999;
  for (let i = 0; i < btnItems.length; i++) {
    if (ringSplitDist > 0 && btnItems[i].ring !== wantRing) continue;
    const diff = Math.abs(fingerAng - btnItems[i].ang);
    if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
  }
  return bestIdx;
}

// ---------- Build Button Helper ----------
function createButtonItem(def, S, capsuleCfg, fxNormal, fxSelected, isExit) {
  const C = initColors();
  const W = device.width, H = device.height;

  const container = cls("UIView").alloc().initWithFrame_([0, 0, S, S]);
  container.setBounds_([0, 0, S, S]);
  container.setBackgroundColor_(C.clear);
  container.setClipsToBounds_(false);
  const cLayer = container.layer();
  cLayer.setShadowColor_(C.black.CGColor());
  cLayer.setShadowOpacity_(0.26);
  cLayer.setShadowRadius_(10);
  cLayer.setShadowOffset_([0, 4]);

  const fx = cls("UIVisualEffectView").alloc().initWithEffect_(fxNormal);
  fx.setFrame_([0, 0, S, S]);
  fx.setClipsToBounds_(true);
  if (capsuleCfg && fx.respondsToSelector_("setCornerConfiguration:")) {
    try { fx.setCornerConfiguration_(capsuleCfg); } catch (e) {}
  }
  fx.layer().setCornerRadius_(S / 2);
  fx.layer().setBorderWidth_(0.85);
  fx.layer().setBorderColor_(C.borderNormal.CGColor());

  const content = fx.contentView();

  const topSheen = cls("UIView").alloc().initWithFrame_([S * 0.22, 2, S * 0.56, S * 0.15]);
  topSheen.setBackgroundColor_(C.topSheen);
  topSheen.layer().setCornerRadius_(S * 0.075);
  content.addSubview_(topSheen);

  const glow = cls("UIView").alloc().initWithFrame_([0, 0, S, S]);
  glow.setBackgroundColor_(isExit ? C.glowExitSel : C.glowSelected);
  glow.setAlpha_(0.0);
  content.addSubview_(glow);

  const isApp = !!def.bundle;
  const iconFrame = isApp
    ? [S * 0.27, S * 0.13, S * 0.46, S * 0.46]
    : [S * 0.25, S * 0.14, S * 0.50, S * 0.42];
  const icon = cls("UIImageView").alloc().initWithFrame_(iconFrame);
  icon.setContentMode_(1);
  let img = null;
  if (isApp) {
    img = step("app icon " + def.bundle, () =>
      cls("UIImage")._applicationIconImageForBundleIdentifier_format_scale_(def.bundle, 0, device.scale));
    if (img) {
      icon.setImage_(img);
      icon.layer().setCornerRadius_(S * 0.10);
      icon.setClipsToBounds_(true);
    } else {
      const fb = cls("UIImage").systemImageNamed_("app.fill");
      if (fb) icon.setImage_(fb);
      icon.setTintColor_(C.white);
    }
  } else {
    img = cls("UIImage").systemImageNamed_(def.symbol);
    if (img) icon.setImage_(img);
    icon.setTintColor_(C.white);
    icon.layer().setShadowColor_(C.black.CGColor());
    icon.layer().setShadowOpacity_(0.35);
    icon.layer().setShadowRadius_(2);
    icon.layer().setShadowOffset_([0, 1]);
  }
  content.addSubview_(icon);

  const label = cls("UILabel").alloc().initWithFrame_([S * 0.10, S * 0.58, S * 0.80, S * 0.26]);
  label.setText_(def.name);
  label.setTextAlignment_(1);
  label.setAdjustsFontSizeToFitWidth_(true);
  label.setMinimumScaleFactor_(0.65);
  label.setFont_(cls("UIFont").systemFontOfSize_weight_(Math.max(9, S * 0.18), 0.23));
  label.setTextColor_(C.white);
  label.layer().setShadowColor_(C.black.CGColor());
  label.layer().setShadowOpacity_(0.45);
  label.layer().setShadowRadius_(2);
  label.layer().setShadowOffset_([0, 1]);
  content.addSubview_(label);

  container.addSubview_(fx);
  win.addSubview_(container);

  return {
    container, fx, glow, topSheen, icon, label,
    fxNormal, fxSelected,
    isExit: !!isExit,
    isSelected: false,
    glowAlpha: 0.0,
    cx: W, cy: H, scale: 0.36, alpha: 0.0,
    ring: 0, ringR: radius(), ang: Math.PI / 4, baseX: W, baseY: H,
  };
}

function buildButtons() {
  initColors();
  for (const item of btnItems) {
    step("remove old button", () => item.container.removeFromSuperview());
  }
  if (exitItem) {
    step("remove old exit", () => exitItem.container.removeFromSuperview());
    exitItem = null;
  }

  buttons = enabledButtons();
  const S = btnSize();

  let capsuleCfg = null;
  try {
    const CC = cls("UICornerConfiguration");
    if (CC && CC.respondsToSelector_("capsuleConfiguration")) {
      capsuleCfg = CC.capsuleConfiguration();
    }
  } catch (e) {}

  const sharedFxNormal   = makeGlassEffect("normal");
  const sharedFxSelected = makeGlassEffect("selected");
  const sharedFxExitSel  = makeGlassEffect("exitSelected");

  btnItems = buttons.map(b =>
    createButtonItem(b, S, capsuleCfg, sharedFxNormal, sharedFxSelected, false));

  if (showExitBtn()) {
    const exitS = Math.max(44, Math.round(S * 0.92));
    exitItem = createButtonItem(
      { id: "__exit__", symbol: "xmark", name: "退出" },
      exitS, capsuleCfg, sharedFxNormal, sharedFxExitSel, true
    );
  }

  computeSlots();
  placeExitAnchor(null);
  log("[CornerMenu] buttons(" + buttons.length + ")=" + buttons.map(b => b.id).join(",") +
      (ringSplitDist > 0 ? " [dual-ring]" : " [single-ring]") +
      (exitItem ? " +exit" : ""));
}

// ---------- Menu Transitions ----------
function openMenu(isPreview, startLoc) {
  if (!win || !btnItems.length) return;
  animGen++;
  highlighted = -1;
  computeSlots();
  placeExitAnchor(isPreview ? null : startLoc);
  win.setHidden_(false);

  const W = device.width, H = device.height;
  const n = btnItems.length;
  const animated = animStyle() !== "关闭";

  // Check if finger starts on the exit button so it activates immediately on began
  let initialExitActive = false;
  if (!isPreview && exitItem && Array.isArray(startLoc) && startLoc.length >= 2) {
    const exitHitR = Math.max(btnSize() * 0.92, 50);
    if (Math.hypot(startLoc[0] - exitItem.baseX, startLoc[1] - exitItem.baseY) <= exitHitR) {
      initialExitActive = true;
      highlighted = EXIT_IDX;
    }
  }

  for (let i = 0; i < n; i++) {
    const item = btnItems[i];
    applyButtonVisual(item, false, initialExitActive, false);

    if (animated) {
      const startR = 28;
      const sx = W - startR * Math.cos(item.ang);
      const sy = H - startR * Math.sin(item.ang);
      item.cx = sx; item.cy = sy; item.scale = 0.36; item.alpha = 0.0;
      item.container.setCenter_([sx, sy]);
      item.container.setTransform_([0.36, 0, 0, 0.36, 0, 0]);
      item.container.setAlpha_(0.0);

      const frac = n > 1 ? i / (n - 1) : 0;
      setItemMotion(item, item.baseX, item.baseY, 1.0, 0.96, {
        fromExact: true,
        mass: 0.78 + frac * 0.34,
        stiffness: 340,
        damping: 22,
        duration: 0.24 + frac * 0.06,
        alphaDuration: 0.16,
      });
    } else {
      setItemMotion(item, item.baseX, item.baseY, 1.0, 0.96, { immediate: true });
    }
  }

  if (exitItem) {
    applyButtonVisual(exitItem, initialExitActive, initialExitActive, false);
    const targetScale = initialExitActive ? 1.18 : 0.96;
    const targetAlpha = initialExitActive ? 1.0 : 0.92;
    if (animated) {
      exitItem.cx = exitItem.baseX;
      exitItem.cy = exitItem.baseY;
      exitItem.scale = 0.36;
      exitItem.alpha = 0.0;
      exitItem.container.setCenter_([exitItem.baseX, exitItem.baseY]);
      exitItem.container.setTransform_([0.36, 0, 0, 0.36, 0, 0]);
      exitItem.container.setAlpha_(0.0);
      setItemMotion(exitItem, exitItem.baseX, exitItem.baseY, targetScale, targetAlpha, {
        fromExact: true,
        mass: 0.72,
        stiffness: 420,
        damping: 22,
        duration: 0.20,
        alphaDuration: 0.14,
      });
    } else {
      setItemMotion(exitItem, exitItem.baseX, exitItem.baseY, targetScale, targetAlpha, { immediate: true });
    }
  }

  if (isPreview) {
    const gen = animGen;
    const demoIdx = Math.floor(n / 2);
    after(0.55, () => { if (gen === animGen) updateHighlight(demoIdx, true); });
    after(1.25, () => { if (gen === animGen) updateHighlight(exitItem ? EXIT_IDX : -1, true); });
    after(1.85, () => { if (gen === animGen) closeMenu(-1); });
  }
}

function updateHighlight(newIdx, silent) {
  if (newIdx === highlighted) return;
  const prevIdx = highlighted;
  highlighted = newIdx;

  if (!silent && newIdx !== -1 && newIdx !== prevIdx) hapticSelect();

  const W = device.width, H = device.height;
  const pads = screenPads(btnSize());
  const anyArcSel = newIdx >= 0;
  const exitSel   = newIdx === EXIT_IDX;
  const anySel    = anyArcSel || exitSel;

  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    const isSel = (i === newIdx);
    const popDist = isSel ? 14 : 0;
    const toX = Math.min(W - pads.right, Math.max(pads.right, item.baseX - popDist * Math.cos(item.ang)));
    const toY = Math.min(H - pads.bottom, Math.max(pads.bottom, item.baseY - popDist * Math.sin(item.ang)));
    const toScale = isSel ? 1.26 : (anyArcSel ? 0.94 : 1.0);
    const toAlpha = isSel ? 1.0 : (anyArcSel ? 0.74 : 0.96);

    applyButtonVisual(item, isSel, anySel, true);
    setItemMotion(item, toX, toY, toScale, toAlpha, {
      mass: 0.76,
      stiffness: 430,
      damping: 24,
      duration: 0.18,
      alphaDuration: 0.14,
    });
  }

  if (exitItem) {
    applyButtonVisual(exitItem, exitSel, anySel, true);
    const exScale = exitSel ? 1.22 : (anyArcSel ? 0.88 : 0.96);
    const exAlpha = exitSel ? 1.0 : (anyArcSel ? 0.72 : 0.92);
    setItemMotion(exitItem, exitItem.baseX, exitItem.baseY, exScale, exAlpha, {
      mass: 0.74,
      stiffness: 440,
      damping: 24,
      duration: 0.18,
      alphaDuration: 0.14,
    });
  }
}

function closeMenu(triggeredIdx) {
  if (!win) return;
  animGen++;
  const gen = animGen;
  highlighted = -1;

  if (animStyle() === "关闭" || !btnItems.length) {
    win.setHidden_(true);
    return;
  }

  const W = device.width, H = device.height;
  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    if (i === triggeredIdx) {
      const toX = item.baseX - 22 * Math.cos(item.ang);
      const toY = item.baseY - 22 * Math.sin(item.ang);
      setItemMotion(item, toX, toY, 1.44, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.16,
        timing: "easeOut",
      });
    } else {
      const endR = 24;
      const toX = W - endR * Math.cos(item.ang);
      const toY = H - endR * Math.sin(item.ang);
      setItemMotion(item, toX, toY, 0.36, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.15,
        timing: "easeIn",
      });
    }
  }

  if (exitItem) {
    setItemMotion(exitItem, exitItem.baseX, exitItem.baseY, 0.36, 0.0, {
      spring: false,
      duration: 0.16,
      alphaDuration: 0.14,
      timing: "easeIn",
    });
  }

  after(0.20, () => {
    if (gen === animGen && win) win.setHidden_(true);
  });
}

// ---------- Gesture Handler ----------
function onGesture() {
  if (!recognizer || !win) return;
  const state = recognizer.state();
  const loc = recognizer.locationInView_(null);
  const dx = Math.max(device.width - loc[0], 0);
  const dy = Math.max(device.height - loc[1], 0);
  const dist = Math.hypot(dx, dy);

  if (state === 1) {
    hapticPrepare();
    hapticOpen();
    openMenu(false, loc);
    log("[CornerMenu] began loc=" + JSON.stringify(loc));
  } else if (state === 2) {
    const idx = hitTest(loc[0], loc[1], dx, dy, dist);
    updateHighlight(idx, false);
  } else if (state === 3) {
    const pick = highlighted;
    if (pick === EXIT_IDX) {
      closeMenu(-1);
      log("[CornerMenu] exited via exit button");
      return;
    }
    const valid = pick >= 0 && dist > DEADZONE && buttons[pick];
    const isRealAction = valid && buttons[pick].id !== "cancel";
    if (isRealAction) hapticConfirm();
    closeMenu(isRealAction ? pick : -1);
    if (valid) runAction(buttons[pick].id);
    else log("[CornerMenu] cancelled dist=" + Math.round(dist));
  } else if (state === 4 || state === 5) {
    closeMenu(-1);
  }
}

hook("UIViewController", "viewWillAppear:", (self, orig, animated) => {
  let mine = false;
  try { mine = target !== null && self.isEqual_(target); } catch (e) {}
  if (mine) { onGesture(); return; }
  return orig(animated);
});

// ---------- Lifecycle ----------
function cleanupPrevious() {
  animGen++;
  if (recognizer) {
    try { recognizer.setEnabled_(false); } catch (e) {}
    if (mgr) { try { mgr.removeGestureRecognizer_(recognizer); } catch (e) {} }
    recognizer = null;
  }
  if (win) {
    try { win.setHidden_(true); } catch (e) {}
    for (const item of btnItems) {
      try { item.container.removeFromSuperview(); } catch (e) {}
    }
    if (exitItem) {
      try { exitItem.container.removeFromSuperview(); } catch (e) {}
      exitItem = null;
    }
    btnItems = [];
    win = null;
  }
  target = null;
  mgr = null;
  highlighted = -1;
}

function setup() {
  cleanupPrevious();
  initColors();
  isEnabled = true;
  loggedGlass = false;
  loggedAnim = false;
  log("[CornerMenu] ==== setup 0.6 ====");

  target = step("target", () => cls("UIViewController").alloc().init());
  recognizer = step("recognizer", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, "viewWillAppear:"));
  if (!recognizer) return;
  step("edges right", () => { recognizer.setEdges_(8); });
  step("edge region", () => { recognizer._setEdgeRegionSize_(regionSize()); });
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
    win.setBackgroundColor_(initColors().clear);
    const existing = views("UIWindow");
    if (existing && existing.length) {
      const scene = existing[0].windowScene();
      if (scene) win.setWindowScene_(scene);
    }
    win.setRootViewController_(cls("UIViewController").alloc().init());
  });

  initHaptics();
  buildButtons();
  openMenu(true, null);
  log("[CornerMenu] ==== ready 0.6: swipe in from RIGHT edge, bottom corner ====");
}

function teardown() {
  log("[CornerMenu] ==== teardown ====");
  isEnabled = false;
  cleanupPrevious();
}

setup();
onSwitch(on => { if (on) setup(); else teardown(); });
onPrefs(() => {
  if (!isEnabled) return;
  if (recognizer) step("region pref", () =>
    recognizer._setEdgeRegionSize_(regionSize()));
  if (win) {
    loggedGlass = false;
    buildButtons();
    openMenu(true, null);
  }
});
