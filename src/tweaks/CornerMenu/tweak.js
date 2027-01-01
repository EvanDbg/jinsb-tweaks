// CornerMenu 0.5 - Liquid-glass corner arc menu, pure JS in SpringBoard.
// Fixes in 0.5:
//   - Remove setShadowPath: (CGPath dangling pointer crash across autorelease pool)
//   - Retain all UIColor instances in COLORS before reading .CGColor()
//   - Enforce safe right & bottom screen margins + dynamic dual-ring capacity so
//     first/last buttons are never clipped off-screen at any radius or button count
//   - Keep icon + label cleanly inside the circular safe zone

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

let isEnabled = false;
let buttons = [];       // active button definitions
let btnItems = [];      // rendered button wrappers & state
let target = null, recognizer = null, win = null, mgr = null;
let highlighted = -1, flashOn = false;
let animGen = 0;        // generation counter to guard delayed hide timers
let ringSplitDist = 0;  // radial threshold between inner & outer ring (0 = single ring)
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
    clear:          UC.clearColor(),
    white:          UC.whiteColor(),
    black:          UC.blackColor(),
    borderNormal:   rgba(1.0, 1.0, 1.0, 0.50),
    borderDim:      rgba(1.0, 1.0, 1.0, 0.34),
    borderSelected: rgba(1.0, 1.0, 1.0, 0.94),
    shadowSelected: rgba(0.40, 0.78, 1.0, 1.0),
    topSheen:       rgba(1.0, 1.0, 1.0, 0.09),
    glowSelected:   rgba(0.42, 0.80, 1.0, 0.25),
    tintNormal:     rgba(1.0, 1.0, 1.0, 0.09),
    tintClear:      rgba(1.0, 1.0, 1.0, 0.03),
    tintDark:       rgba(0.06, 0.07, 0.11, 0.44),
    tintSelLight:   rgba(0.28, 0.68, 1.0, 0.36),
    tintSelDark:    rgba(0.32, 0.72, 1.0, 0.48),
  };
  return COLORS;
}

// ---------- Preferences ----------
function btnSize()    { return Number(pref("btnSize")) || 54; }
function radius()     { return Number(pref("radius")) || 290; }
function regionSize() { return Number(pref("region")) || 220; }
function glassStyle() { return pref("glassStyle") || "标准液态玻璃"; }
function animStyle()  { return pref("animStyle") || "弹簧"; }
function layoutMode() { return pref("layoutMode") || "自动双弧"; }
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
  haptics.light = makeFeedbackGen("UIImpactFeedbackGenerator", 0); // light
  haptics.med   = makeFeedbackGen("UIImpactFeedbackGenerator", 1); // medium
  haptics.heavy = makeFeedbackGen("UIImpactFeedbackGenerator", 2); // heavy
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
  const list = ACTIONS.filter(a => pref("btn_" + a.id) !== false);
  const apps = parseCustomApps();
  if (apps.length) {
    const cancelIdx = list.findIndex(a => a.id === "cancel");
    if (cancelIdx >= 0) list.splice(cancelIdx, 0, ...apps);
    else list.push(...apps);
  }
  return list.length ? list : ACTIONS.slice();
}

// ---------- Actions ----------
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

// ---------- Liquid Glass Effects ----------
function makeGlassEffect(selected) {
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
      if (!e) e = GE.effectWithStyle_(0); // regular

      let okInteractive = false, okTint = false;
      try { e.setInteractive_(true); okInteractive = true; }
      catch (err) {
        try { e.setIsInteractive_(true); okInteractive = true; } catch (err2) {}
      }

      try {
        let tint = C.tintNormal;
        if (selected) tint = isDark ? C.tintSelDark : C.tintSelLight;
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
  // Fallback: system materials
  if (isDark) return cls("UIBlurEffect").effectWithStyle_(selected ? 18 : 16);
  return cls("UIBlurEffect").effectWithStyle_(selected ? 13 : 15);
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

  // Always use bounds + center + transform (never setFrame_ while transformed)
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
    fxLayer.setBorderColor_(C.borderSelected.CGColor());
    cLayer.setShadowColor_(C.shadowSelected.CGColor());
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

// ---------- Arc Slot Geometry & Hit Testing ----------
function ringAngles(rr, padRight, padBottom) {
  // Ensure every button center stays inside [0, W - padRight] x [0, H - padBottom]
  const safeR = Math.max(rr, Math.max(padRight, padBottom) + 12);
  let aStart = Math.acos(Math.min(0.85, padRight / safeR));   // near right bezel (top of arc)
  let aEnd   = Math.asin(Math.min(0.85, padBottom / safeR));  // near bottom bezel (left of arc)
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

  // Keep every orb (including 1.26x selected scale) fully inside bezel & above Home Indicator
  const padRight  = Math.ceil(S * 0.66 + 12);
  const padBottom = Math.ceil(S * 0.66 + 24);

  const rOuter = Math.max(R, padBottom + 60);
  const outerBounds = ringAngles(rOuter, padRight, padBottom);
  const outerArcLen = rOuter * (outerBounds.aStart - outerBounds.aEnd);
  const maxOnOuter  = Math.max(5, Math.floor(outerArcLen / (S * 1.02)) + 1);

  const useDual = (layoutMode() !== "强制单弧") && (n > maxOnOuter);
  const outerCount = useDual ? Math.min(maxOnOuter, n - 2) : n;
  const innerCount = n - outerCount;
  const rInner = Math.max(padBottom + 44, rOuter - Math.max(S * 1.42, 76));
  ringSplitDist = useDual ? (rOuter + rInner) / 2 : 0;

  function placeRing(startIdx, count, rr, ringId) {
    const { aStart, aEnd } = ringAngles(rr, padRight, padBottom);
    for (let k = 0; k < count; k++) {
      const ang = count === 1
        ? (aStart + aEnd) / 2
        : aStart - (aStart - aEnd) * (k / (count - 1));
      const item = btnItems[startIdx + k];
      item.ring  = ringId;
      item.ringR = rr;
      item.ang   = ang;
      item.baseX = Math.min(W - padRight, Math.max(padRight, W - rr * Math.cos(ang)));
      item.baseY = Math.min(H - padBottom, Math.max(padBottom, H - rr * Math.sin(ang)));
    }
  }

  placeRing(0, outerCount, rOuter, 0);
  if (useDual && innerCount > 0) placeRing(outerCount, innerCount, rInner, 1);
}

function hitTest(dx, dy, dist) {
  if (dist <= DEADZONE || !btnItems.length) return -1;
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

// ---------- Build Buttons ----------
function buildButtons() {
  const C = initColors();
  for (const item of btnItems) {
    step("remove old button", () => item.container.removeFromSuperview());
  }
  buttons = enabledButtons();
  const S = btnSize();
  const W = device.width, H = device.height;

  let capsuleCfg = null;
  try {
    const CC = cls("UICornerConfiguration");
    if (CC && CC.respondsToSelector_("capsuleConfiguration")) {
      capsuleCfg = CC.capsuleConfiguration();
    }
  } catch (e) {}

  const sharedFxNormal   = makeGlassEffect(false);
  const sharedFxSelected = makeGlassEffect(true);

  btnItems = buttons.map(b => {
    // 1) Shadow & transform host (no setShadowPath_ to avoid CGPath autorelease crash)
    const container = cls("UIView").alloc().initWithFrame_([0, 0, S, S]);
    container.setBounds_([0, 0, S, S]);
    container.setBackgroundColor_(C.clear);
    container.setClipsToBounds_(false);
    const cLayer = container.layer();
    cLayer.setShadowColor_(C.black.CGColor());
    cLayer.setShadowOpacity_(0.26);
    cLayer.setShadowRadius_(10);
    cLayer.setShadowOffset_([0, 4]);

    // 2) Liquid glass orb
    const fx = cls("UIVisualEffectView").alloc().initWithEffect_(sharedFxNormal);
    fx.setFrame_([0, 0, S, S]);
    fx.setClipsToBounds_(true);
    if (capsuleCfg && fx.respondsToSelector_("setCornerConfiguration:")) {
      try { fx.setCornerConfiguration_(capsuleCfg); } catch (e) {}
    }
    fx.layer().setCornerRadius_(S / 2);
    fx.layer().setBorderWidth_(0.85);
    fx.layer().setBorderColor_(C.borderNormal.CGColor());

    const content = fx.contentView();

    // 2a) Subtle top specular sheen for glass lens depth
    const topSheen = cls("UIView").alloc().initWithFrame_([S * 0.22, 2, S * 0.56, S * 0.15]);
    topSheen.setBackgroundColor_(C.topSheen);
    topSheen.layer().setCornerRadius_(S * 0.075);
    content.addSubview_(topSheen);

    // 2b) Selected-state luminous refraction overlay
    const glow = cls("UIView").alloc().initWithFrame_([0, 0, S, S]);
    glow.setBackgroundColor_(C.glowSelected);
    glow.setAlpha_(0.0);
    content.addSubview_(glow);

    // 2c) Icon (full-color rounded icon for custom Apps; white SF Symbol for system actions)
    const isApp = !!b.bundle;
    const iconFrame = isApp
      ? [S * 0.27, S * 0.13, S * 0.46, S * 0.46]
      : [S * 0.25, S * 0.14, S * 0.50, S * 0.42];
    const icon = cls("UIImageView").alloc().initWithFrame_(iconFrame);
    icon.setContentMode_(1); // aspectFit
    let img = null;
    if (isApp) {
      img = step("app icon " + b.bundle, () =>
        cls("UIImage")._applicationIconImageForBundleIdentifier_format_scale_(b.bundle, 0, device.scale));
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
      img = cls("UIImage").systemImageNamed_(b.symbol);
      if (img) icon.setImage_(img);
      icon.setTintColor_(C.white);
      icon.layer().setShadowColor_(C.black.CGColor());
      icon.layer().setShadowOpacity_(0.35);
      icon.layer().setShadowRadius_(2);
      icon.layer().setShadowOffset_([0, 1]);
    }
    content.addSubview_(icon);

    // 2d) Label inset inside circular safe zone so curved rim never clips text
    const label = cls("UILabel").alloc().initWithFrame_([S * 0.10, S * 0.58, S * 0.80, S * 0.26]);
    label.setText_(b.name);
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
      fxNormal: sharedFxNormal,
      fxSelected: sharedFxSelected,
      isSelected: false,
      glowAlpha: 0.0,
      cx: W, cy: H, scale: 0.36, alpha: 0.0,
      ring: 0, ringR: radius(), ang: Math.PI / 4, baseX: W, baseY: H,
    };
  });

  computeSlots();
  log("[CornerMenu] buttons(" + buttons.length + ")=" + buttons.map(b => b.id).join(",") +
      (ringSplitDist > 0 ? " [dual-ring]" : " [single-ring]"));
}

// ---------- Menu Transitions ----------
function openMenu(isPreview) {
  if (!win || !btnItems.length) return;
  animGen++;
  highlighted = -1;
  computeSlots();
  win.setHidden_(false);

  const W = device.width, H = device.height;
  const n = btnItems.length;
  const animated = animStyle() !== "关闭";

  for (let i = 0; i < n; i++) {
    const item = btnItems[i];
    applyButtonVisual(item, false, false, false);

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

  if (isPreview) {
    const gen = animGen;
    const demoIdx = Math.floor(n / 2);
    after(0.55, () => { if (gen === animGen) updateHighlight(demoIdx, true); });
    after(1.25, () => { if (gen === animGen) updateHighlight(-1, true); });
    after(1.75, () => { if (gen === animGen) closeMenu(-1); });
  }
}

function updateHighlight(newIdx, silent) {
  if (newIdx === highlighted) return;
  const prevIdx = highlighted;
  highlighted = newIdx;

  if (!silent && newIdx >= 0 && newIdx !== prevIdx) hapticSelect();

  const W = device.width, H = device.height;
  const S = btnSize();
  const padRight  = Math.ceil(S * 0.66 + 12);
  const padBottom = Math.ceil(S * 0.66 + 24);
  const anySel = newIdx >= 0;

  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    const isSel = (i === newIdx);
    const popDist = isSel ? 14 : 0;
    const toX = Math.min(W - padRight, Math.max(padRight, item.baseX - popDist * Math.cos(item.ang)));
    const toY = Math.min(H - padBottom, Math.max(padBottom, item.baseY - popDist * Math.sin(item.ang)));
    const toScale = isSel ? 1.26 : (anySel ? 0.94 : 1.0);
    const toAlpha = isSel ? 1.0 : (anySel ? 0.74 : 0.96);

    applyButtonVisual(item, isSel, anySel, true);
    setItemMotion(item, toX, toY, toScale, toAlpha, {
      mass: 0.76,
      stiffness: 430,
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

  after(0.21, () => {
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
    openMenu(false);
    log("[CornerMenu] began loc=" + JSON.stringify(loc));
  } else if (state === 2) {
    const idx = hitTest(dx, dy, dist);
    updateHighlight(idx, false);
  } else if (state === 3) {
    const pick = highlighted;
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
  log("[CornerMenu] ==== setup 0.5 ====");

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
  openMenu(true);
  log("[CornerMenu] ==== ready 0.5: swipe in from RIGHT edge, bottom corner ====");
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
    openMenu(true);
  }
});
