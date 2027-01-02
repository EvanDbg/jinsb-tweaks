// CornerMenu 0.16 - Liquid-glass corner arc menu, pure JS in SpringBoard.
// Improvements in 0.16:
//   - Long-press corner Exit button (default 0.5s, configurable in prefs) to pop up
//     Layer 2: up to 5 recent apps excluding configured custom apps & current foreground app.
//   - Plan A layered visuals: Layer 1 smoothly recedes inward, scales down & dims to 0.22
//     while the 5 same-sized recent app buttons spring into focus on the primary outer arc;
//     long-pressing Exit again toggles back to Layer 1, releasing on Exit closes cleanly.
//   - Preserves 0.15 zero-touch-blocking on-demand GPU adaptive liquid glass.

const ACTIONS = [
  { id: "home",       symbol: "house.fill",           name: "Home" },
  { id: "scrolltop",  symbol: "arrow.up.to.line",     name: "回顶部" },
  { id: "lock",       symbol: "lock.fill",            name: "锁屏" },
  { id: "cc",         symbol: "switch.2",             name: "控制中心" },
  { id: "nc",         symbol: "bell.fill",            name: "通知" },
  { id: "screenshot", symbol: "camera.fill",          name: "截图" },
  { id: "flashlight", symbol: "flashlight.on.fill",   name: "手电" },
  { id: "playpause",  symbol: "playpause.fill",       name: "播放" },
  { id: "prevapp",    symbol: "arrow.uturn.backward", name: "上个App" },
  { id: "siri",       symbol: "waveform",             name: "Siri" },
  { id: "ringer",     symbol: "bell.slash.fill",      name: "静音" },
  { id: "manage",     symbol: "slider.horizontal.3",  name: "管理" },
  { id: "cancel",     symbol: "xmark",                name: "取消" },
];
const ACTION_MAP = {};
for (const a of ACTIONS) ACTION_MAP[a.id] = a;

const CONFIG_UD_KEY = "com.evan.cornermenu.config.v1";
const DEADZONE = 52;
const EXIT_IDX = -2;
const EDGE_STRIP_DEPTH = 30;

let isEnabled = false;
let buttons = [];       // active arc button definitions (ordered)
let btnItems = [];      // rendered arc button wrappers & state
let exitItem = null;    // dedicated corner exit button at exact arc center
let target = null, recognizer = null, win = null, mgr = null;
let usesCustomBridge = false;
let highlighted = -1, flashOn = false;
let animGen = 0;        // generation counter to guard delayed hide timers
let ringSplitDist = 0;  // radial threshold between inner & outer ring (0 = single ring)
let arcCX = 392;        // exact geometric center X of both exit button & arc(s)
let arcCY = 896;        // exact geometric center Y of both exit button & arc(s)
let outerArcR = 260;    // resolved safe outer arc radius shared with Layer 2 recent apps
let loggedGlass = false, loggedAnim = false;

// Layer 2 (Recent 5 unlisted apps via long-pressing Exit button)
let activeLayer = 0;       // 0 = primary menu, 1 = recent 5 apps overlay
let recentButtons = [];    // [{ id: "app:...", bundle, name }]
let recentItems = [];      // rendered Layer 2 button items
let holdGen = 0;           // generation counter for cancelling exit long-press timers
let holdArmed = false;
let holdCharging = false;
let isPreviewActive = false;
let nameCache = {};        // bundleId -> localized display name

// Real-time menu-region GPU luminance sensor state (auto-adaptive glass)
let lumaWin = null, lumaView = null;
let lumaHooked = false;
let menuIsOpen = false;
let lastRegionLuma = null;
let adaptiveIsLight = false;
let adaptiveDecided = false;
let lumaLogCount = 0;
let activeGlassMode = "normal"; // "normal" | "clear" | "autoClear" | "dark"
let fxPalettes = null;          // cached { normal, clear, autoClear, dark } UIGlassEffect triples

// Persisted user configuration: { order: string[], apps: [{bundle, name}], hidden: {id: bool} }
let userConfig = null;
let lastOpenMgrPref = null;
let lastBtnPrefs = {};

// Visual Manager panel state (freeze-free ClipLog-style floating card + UIScrollView)
const MGR_ROW_H = 56;
let mgrWin = null, mgrCard = null, mgrScroll = null, mgrHandler = null;
let mgrTitleLbl = null, mgrStatusLbl = null;
let mgrRowViews = [];        // ordered row objects aligned with userConfig.order
let dragState = null;        // { idx, origY, rowObj } during active ≡ handle drag
let iconCache = {};          // bundleId -> UIImage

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
    dimBackdrop:     rgba(0.0, 0.0, 0.0, 0.48),
    cardBorder:      rgba(1.0, 1.0, 1.0, 0.24),
    rowBg:           rgba(1.0, 1.0, 1.0, 0.08),
    rowDragBg:       rgba(0.22, 0.58, 1.0, 0.34),
    pillBg:          rgba(1.0, 1.0, 1.0, 0.15),
    pillBlue:        rgba(0.18, 0.56, 1.0, 0.88),
    pillRed:         rgba(0.92, 0.26, 0.30, 0.82),
    pillActive:      rgba(0.24, 0.62, 1.0, 0.78),
    fieldBg:         rgba(1.0, 1.0, 1.0, 0.13),
    subText:         rgba(1.0, 1.0, 1.0, 0.68),
    hintText:        rgba(1.0, 1.0, 1.0, 0.58),
    greenText:       rgba(0.45, 0.95, 0.62, 1.0),
    borderNormal:    rgba(1.0, 1.0, 1.0, 0.50),
    borderLightBg:   rgba(1.0, 1.0, 1.0, 0.30),
    borderDarkBg:    rgba(1.0, 1.0, 1.0, 0.62),
    borderDim:       rgba(1.0, 1.0, 1.0, 0.34),
    borderSelected:  rgba(1.0, 1.0, 1.0, 0.94),
    borderExitSel:   rgba(1.0, 0.82, 0.84, 0.96),
    borderHoldRing:  rgba(0.54, 0.82, 1.0, 0.98),
    shadowSelected:  rgba(0.40, 0.78, 1.0, 1.0),
    shadowExitSel:   rgba(1.0, 0.30, 0.36, 1.0),
    shadowHoldRing:  rgba(0.42, 0.74, 1.0, 1.0),
    topSheen:        rgba(1.0, 1.0, 1.0, 0.09),
    topSheenDark:    rgba(1.0, 1.0, 1.0, 0.06),
    topSheenLight:   rgba(1.0, 1.0, 1.0, 0.16),
    glowSelected:    rgba(0.42, 0.80, 1.0, 0.25),
    glowExitSel:     rgba(1.0, 0.32, 0.38, 0.30),
    tintNormal:      rgba(1.0, 1.0, 1.0, 0.09),
    tintClear:       rgba(1.0, 1.0, 1.0, 0.03),
    tintAutoClear:   rgba(1.0, 1.0, 1.0, 0.14),
    tintDark:        rgba(0.05, 0.06, 0.10, 0.54),
    tintSelLight:    rgba(0.28, 0.68, 1.0, 0.38),
    tintSelDark:     rgba(0.16, 0.50, 0.94, 0.64),
    tintExitLight:   rgba(1.0, 0.26, 0.34, 0.42),
    tintExitDark:    rgba(0.86, 0.18, 0.28, 0.66),
  };
  return COLORS;
}

// ---------- Preferences ----------
function btnSize()     { return Number(pref("btnSize")) || 54; }
function radius()      { return Number(pref("radius")) || 290; }
function regionSize()  { return Number(pref("region")) || 200; }
function triggerPos()  { return pref("triggerPos") || "右下角"; }
function glassStyle()  { return pref("glassStyle") || "自动自适应"; }
function animStyle()   { return pref("animStyle") || "弹簧"; }
function layoutMode()  { return pref("layoutMode") || "自动双弧"; }
function showExitBtn()       { return pref("showExitBtn") !== false; }
function enableRecentLayer() { return pref("enableRecentLayer") !== false; }
function recentHoldSec() {
  const v = Number(pref("recentHoldSec"));
  if (!isFinite(v) || v <= 0) return 0.5;
  return Math.max(0.25, Math.min(v, 1.2));
}
function hapticLevel() {
  const v = pref("haptic") || "适中";
  if (v === "关闭") return 0;
  if (v === "轻柔") return 1;
  if (v === "强劲") return 3;
  return 2;
}

// ---------- Trigger Zone Filtering ----------
function edgesForTriggerPos() {
  return triggerPos() === "右下角" ? (8 | 4) : 8;
}

function isPointInTriggerZone(loc) {
  if (!Array.isArray(loc) || loc.length < 2) return true;
  const x = loc[0], y = loc[1];
  const W = device.width, H = device.height;
  const pos = triggerPos();
  const span = Math.max(90, Math.min(regionSize(), 360));

  if (pos === "右侧全边") return x >= W - 80;
  if (pos === "下方右侧") return x >= W - 80 && y >= H - span;
  const cornerSpan = Math.min(span, Math.round(W * 0.44));
  const onRightBottom = (x >= W - 70) && (y >= H - span);
  const onBottomRight = (y >= H - 70) && (x >= W - cornerSpan);
  return onRightBottom || onBottomRight;
}

function gestureStartPoint(g) {
  const loc = g.locationInView_(null);
  if (!Array.isArray(loc) || loc.length < 2) return loc;
  try {
    const tr = g.translationInView_(null);
    if (Array.isArray(tr) && tr.length >= 2 && isFinite(tr[0]) && isFinite(tr[1])) {
      return [loc[0] - tr[0], loc[1] - tr[1]];
    }
  } catch (e) {}
  return loc;
}

function shouldBeginGesture(g) {
  try {
    if (!isEnabled || !recognizer) return false;
    if (mgrWin && !mgrWin.isHidden()) return false;
    return isPointInTriggerZone(gestureStartPoint(g)) === true;
  } catch (e) {
    return false;
  }
}

// ---------- SpringBoard Scene & Collection Helpers ----------
function activeScene() {
  try {
    const m = sb().windowSceneManager();
    if (m && m.respondsToSelector_("activeDisplayWindowScene")) {
      const s = m.activeDisplayWindowScene();
      if (s) return s;
    }
  } catch (e) {}
  try {
    const existing = views("UIWindow");
    if (existing && existing.length) {
      const s = existing[0].windowScene();
      if (s) return s;
    }
  } catch (e) {}
  return null;
}

function toJSArray(col) {
  if (!col) return [];
  if (Array.isArray(col)) return col;
  try {
    if (col.respondsToSelector_("array")) {
      const a = col.array();
      if (Array.isArray(a)) return a;
    }
  } catch (e) {}
  try {
    if (col.respondsToSelector_("allObjects")) {
      const a = col.allObjects();
      if (Array.isArray(a)) return a;
    }
  } catch (e) {}
  try {
    if (col.respondsToSelector_("count") && col.respondsToSelector_("objectAtIndex:")) {
      const n = Number(col.count());
      const out = [];
      for (let i = 0; i < n; i++) out.push(col.objectAtIndex_(i));
      return out;
    }
  } catch (e) {}
  return [];
}

function bundleIDFromAppLayout(layout) {
  if (!layout) return null;
  try {
    if (layout.respondsToSelector_("allItems")) {
      const items = toJSArray(layout.allItems());
      for (const it of items) {
        if (it && it.respondsToSelector_("bundleIdentifier")) {
          const bid = it.bundleIdentifier();
          if (bid) return String(bid);
        }
      }
    }
  } catch (e) {}
  try {
    if (layout.respondsToSelector_("centerItem")) {
      const it = layout.centerItem();
      if (it && it.respondsToSelector_("bundleIdentifier")) {
        const bid = it.bundleIdentifier();
        if (bid) return String(bid);
      }
    }
  } catch (e) {}
  return null;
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

// ---------- Persisted Config: Dynamic Order + Unlimited Custom Apps ----------
function defaultOrder() {
  return ACTIONS.map(a => a.id);
}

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

function parseAppEntriesText(raw) {
  const out = [];
  if (!raw || !String(raw).trim()) return out;
  for (const entry of String(raw).trim().split(/[,，;；\n]+/)) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    let bundleId = trimmed, label = "";
    const eq = trimmed.search(/[=＝]/);
    if (eq > 0) {
      bundleId = trimmed.slice(0, eq).trim();
      label = trimmed.slice(eq + 1).trim();
    }
    if (bundleId) out.push({ bundle: bundleId, name: label });
  }
  return out;
}

function defaultHiddenForAction(id) {
  const val = pref("btn_" + id);
  if (id === "cancel") return val !== true;
  return val === false;
}

function normalizeConfig(cfg) {
  const clean = {
    order: Array.isArray(cfg && cfg.order) ? cfg.order.slice() : defaultOrder(),
    apps: Array.isArray(cfg && cfg.apps) ? cfg.apps.filter(a => a && a.bundle) : [],
    hidden: (cfg && cfg.hidden && typeof cfg.hidden === "object") ? Object.assign({}, cfg.hidden) : {},
    lastManualPref: (cfg && typeof cfg.lastManualPref === "string") ? cfg.lastManualPref : "",
  };

  // Deduplicate apps
  const appMap = {};
  const uniqueApps = [];
  for (const a of clean.apps) {
    const key = String(a.bundle).toLowerCase();
    if (!key || appMap[key]) continue;
    const item = { bundle: String(a.bundle).trim(), name: a.name ? String(a.name).trim() : "" };
    appMap[key] = item;
    uniqueApps.push(item);
  }

  // Only append from jinsb "customApp" text pref when its text actually changes
  // (so deleting an app in the panel stays deleted even if the text box still holds old text)
  const curManual = String(pref("customApp") || "").trim();
  if (curManual && curManual !== clean.lastManualPref) {
    clean.lastManualPref = curManual;
    for (const m of parseAppEntriesText(curManual)) {
      const key = m.bundle.toLowerCase();
      if (!appMap[key]) {
        appMap[key] = m;
        uniqueApps.push(m);
      } else if (m.name && !appMap[key].name) {
        appMap[key].name = m.name;
      }
    }
  } else if (!curManual && clean.lastManualPref) {
    clean.lastManualPref = "";
  }
  clean.apps = uniqueApps;

  // Build valid ID set: all built-ins + all dynamic custom apps
  const validIds = {};
  for (const a of ACTIONS) validIds[a.id] = true;
  for (const app of clean.apps) validIds["app:" + app.bundle] = true;

  // Clean & deduplicate order array
  const seen = {};
  const nextOrder = [];
  for (const id of clean.order) {
    if (validIds[id] && !seen[id]) {
      seen[id] = true;
      nextOrder.push(id);
    }
  }
  // Ensure any new built-ins or newly added apps are present in order
  for (const a of ACTIONS) {
    if (!seen[a.id]) {
      seen[a.id] = true;
      nextOrder.push(a.id);
    }
  }
  for (const app of clean.apps) {
    const aid = "app:" + app.bundle;
    if (!seen[aid]) {
      seen[aid] = true;
      const cancelIdx = nextOrder.indexOf("cancel");
      if (cancelIdx >= 0) nextOrder.splice(cancelIdx, 0, aid);
      else nextOrder.push(aid);
    }
  }
  clean.order = nextOrder;

  // Seed default hidden flags for built-ins if not yet set
  for (const a of ACTIONS) {
    if (clean.hidden[a.id] === undefined) {
      clean.hidden[a.id] = defaultHiddenForAction(a.id);
    }
  }
  return clean;
}

function loadConfig() {
  let parsed = null;
  try {
    const ud = cls("NSUserDefaults").standardUserDefaults();
    const raw = ud ? ud.stringForKey_(CONFIG_UD_KEY) : null;
    if (raw && String(raw).trim()) parsed = JSON.parse(String(raw));
  } catch (e) {
    log("[CornerMenu] config load err: " + e);
  }
  userConfig = normalizeConfig(parsed);
  snapshotBtnPrefs();
  return userConfig;
}

function saveConfig() {
  if (!userConfig) return;
  try {
    const ud = cls("NSUserDefaults").standardUserDefaults();
    if (ud) {
      ud.setObject_forKey_(JSON.stringify(userConfig), CONFIG_UD_KEY);
      ud.synchronize();
    }
  } catch (e) {
    log("[CornerMenu] config save err: " + e);
  }
}

function snapshotBtnPrefs() {
  lastBtnPrefs = {};
  for (const a of ACTIONS) lastBtnPrefs[a.id] = pref("btn_" + a.id);
}

function syncChangedBtnPrefs() {
  if (!userConfig) return;
  let changed = false;
  for (const a of ACTIONS) {
    const cur = pref("btn_" + a.id);
    if (cur !== lastBtnPrefs[a.id]) {
      lastBtnPrefs[a.id] = cur;
      userConfig.hidden[a.id] = defaultHiddenForAction(a.id);
      changed = true;
    }
  }
  const prevManual = userConfig.lastManualPref || "";
  const curManual = String(pref("customApp") || "").trim();
  if (curManual !== prevManual) changed = true;
  userConfig = normalizeConfig(userConfig);
  if (changed) saveConfig();
}

function getButtonDef(id) {
  if (ACTION_MAP[id]) return ACTION_MAP[id];
  if (id.startsWith("app:")) {
    const bundle = id.slice(4);
    const found = (userConfig.apps || []).find(a => a.bundle === bundle);
    return {
      id,
      symbol: null,
      bundle,
      name: resolveAppName(bundle, found && found.name ? found.name : ""),
    };
  }
  return null;
}

function isButtonVisible(id) {
  if (!userConfig) return true;
  return userConfig.hidden[id] !== true;
}

function addDynamicApp(bundleId, customName) {
  const bid = String(bundleId || "").trim();
  if (!bid) return false;
  if (!userConfig) loadConfig();
  const lower = bid.toLowerCase();
  const existing = userConfig.apps.find(a => a.bundle.toLowerCase() === lower);
  const id = "app:" + (existing ? existing.bundle : bid);
  if (existing) {
    if (customName) existing.name = customName;
    userConfig.hidden[id] = false;
  } else {
    userConfig.apps.push({ bundle: bid, name: customName ? String(customName).trim() : "" });
    userConfig.hidden[id] = false;
    const cancelIdx = userConfig.order.indexOf("cancel");
    if (cancelIdx >= 0) userConfig.order.splice(cancelIdx, 0, id);
    else userConfig.order.push(id);
  }
  saveConfig();
  if (win) buildButtons();
  return true;
}

function removeDynamicApp(bundleId) {
  if (!userConfig || !bundleId) return false;
  const lower = String(bundleId).toLowerCase();
  const targetApp = userConfig.apps.find(a => a.bundle.toLowerCase() === lower);
  const id = "app:" + (targetApp ? targetApp.bundle : bundleId);
  userConfig.apps = userConfig.apps.filter(a => a.bundle.toLowerCase() !== lower);
  userConfig.order = userConfig.order.filter(x => x.toLowerCase() !== id.toLowerCase());
  delete userConfig.hidden[id];
  saveConfig();
  if (win) buildButtons();
  return true;
}

function enabledButtons() {
  if (!userConfig) loadConfig();
  let orderedIds = userConfig.order.slice();

  // Optional manual order override from jinsb text pref
  const manualOrderRaw = (pref("buttonOrder") || "").trim();
  if (manualOrderRaw) {
    const manualIds = manualOrderRaw.split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean);
    const seen = {};
    const merged = [];
    for (const id of manualIds) {
      if (orderedIds.indexOf(id) >= 0 && !seen[id]) { seen[id] = true; merged.push(id); }
    }
    for (const id of orderedIds) {
      if (!seen[id]) { seen[id] = true; merged.push(id); }
    }
    orderedIds = merged;
  }

  const list = [];
  for (const id of orderedIds) {
    if (!isButtonVisible(id)) continue;
    const def = getButtonDef(id);
    if (def) list.push(def);
  }
  return list.length ? list : [ACTION_MAP.home, ACTION_MAP.manage];
}

// ---------- App Icon & Display Name Cache ----------
function getAppIcon(bundleId) {
  if (!bundleId) return null;
  if (iconCache[bundleId] !== undefined) return iconCache[bundleId];
  let img = null;
  try {
    img = cls("UIImage")._applicationIconImageForBundleIdentifier_format_scale_(bundleId, 0, device.scale);
  } catch (e) {}
  iconCache[bundleId] = img || null;
  return iconCache[bundleId];
}

function getAppDisplayName(bundleId) {
  if (!bundleId) return "";
  if (nameCache[bundleId]) return nameCache[bundleId];
  const name = resolveAppName(bundleId, "");
  nameCache[bundleId] = name;
  return name;
}

function collectRecentUnlistedApps(limit) {
  const maxN = limit || 5;
  const raw = collectRecentBundleIDs();
  if (!raw.length) return [];

  const excluded = { "com.apple.springboard": true };
  if (userConfig && Array.isArray(userConfig.apps)) {
    for (const a of userConfig.apps) {
      if (a && a.bundle) excluded[String(a.bundle).trim()] = true;
    }
  }

  let onHome = false;
  try {
    if (sb().respondsToSelector_("isShowingHomescreen")) {
      onHome = !!sb().isShowingHomescreen();
    }
  } catch (e) {}

  let front = null;
  if (!onHome) {
    try {
      const sc = activeScene();
      if (sc && sc.respondsToSelector_("lastInteractedScene")) {
        const bid = sceneBundleID(sc.lastInteractedScene());
        if (bid && bid !== "com.apple.springboard") front = bid;
      }
    } catch (e) {}
    if (!front) {
      try {
        if (sb().respondsToSelector_("_accessibilityFrontMostApplication")) {
          const fa = sb()._accessibilityFrontMostApplication();
          if (fa && fa.respondsToSelector_("bundleIdentifier")) {
            const fbid = fa.bundleIdentifier();
            if (fbid) front = String(fbid);
          }
        }
      } catch (e) {}
    }
    if (front) excluded[front] = true;
  }

  const out = [];
  for (const bid of raw) {
    const s = String(bid || "").trim();
    if (!s || excluded[s]) continue;
    excluded[s] = true;
    out.push({ id: "app:" + s, bundle: s, name: getAppDisplayName(s) });
    if (out.length >= maxN) break;
  }
  return out;
}

// ---------- Freeze-Free Native Visual Manager (ClipLog-Style Window + UIScrollView) ----------
function makePillBtn(frame, title, bgColor, actionSel, tag) {
  const C = initColors();
  const b = cls("UIButton").buttonWithType_(1);
  b.setFrame_(frame);
  b.setTitle_forState_(title, 0);
  b.setTitleColor_forState_(C.white, 0);
  b.setBackgroundColor_(bgColor);
  b.layer().setCornerRadius_(frame[3] / 2);
  b.setClipsToBounds_(true);
  if (tag !== undefined) b.setTag_(tag);
  try { b.titleLabel().setFont_(cls("UIFont").systemFontOfSize_weight_(12.5, 0.23)); } catch (e) {}
  if (mgrHandler && actionSel) {
    b.addTarget_action_forControlEvents_(mgrHandler, actionSel, 64);
  }
  return b;
}

function setMgrStatus(text, isHighlight) {
  if (!mgrStatusLbl) return;
  const C = initColors();
  mgrStatusLbl.setText_(text);
  mgrStatusLbl.setTextColor_(isHighlight ? C.greenText : C.hintText);
}

function updateRowLabelsAndTags() {
  for (let i = 0; i < mgrRowViews.length; i++) {
    const r = mgrRowViews[i];
    const id = userConfig.order[i];
    const def = getButtonDef(id);
    if (!def) continue;
    const vis = isButtonVisible(id);
    r.id = id;
    r.titleLbl.setText_("#" + (i + 1) + "  " + def.name);
    const subPrefix = def.bundle ? def.bundle : "内置功能";
    r.subLbl.setText_(subPrefix + (vis ? " · 显示中" : " · 已隐藏"));
    r.subLbl.setTextColor_(vis ? initColors().greenText : initColors().hintText);
    r.toggleBtn.setTitle_forState_(vis ? "隐藏" : "显示", 0);
    r.toggleBtn.setTag_(1000 + i);
    r.upBtn.setTag_(2000 + i);
    r.downBtn.setTag_(3000 + i);
    if (r.delBtn) r.delBtn.setTag_(4000 + i);
    r.grip.setTag_(5000 + i);
  }
  if (mgrTitleLbl) {
    mgrTitleLbl.setText_("按钮排序与管理 (" + userConfig.order.length + ")");
  }
}

function layoutMgrRows(skipIdx, animate) {
  const CW = device.width - 28;
  const RW = CW - 20;
  for (let i = 0; i < mgrRowViews.length; i++) {
    if (i === skipIdx) continue;
    const r = mgrRowViews[i];
    const targetCY = i * MGR_ROW_H + (MGR_ROW_H - 6) / 2 + 3;
    const prevCY = r.cy;
    r.cy = targetCY;
    r.rowView.setCenter_([10 + RW / 2, targetCY]);
    if (animate && Math.abs(targetCY - prevCY) > 0.5) {
      attachAnim(r.rowView.layer(), "position.y", prevCY, targetCY, "mgr_y", {
        spring: true, mass: 0.75, stiffness: 420, damping: 26, duration: 0.18,
      });
    }
  }
  if (mgrScroll) {
    const contentH = Math.max(120, mgrRowViews.length * MGR_ROW_H + 16);
    mgrScroll.setContentSize_([CW, contentH]);
  }
}

function rebuildManagerRows() {
  if (!mgrScroll || !userConfig) return;
  dragState = null;
  for (const r of mgrRowViews) {
    try { r.rowView.removeFromSuperview(); } catch (e) {}
  }
  mgrRowViews = [];

  const C = initColors();
  const CW = device.width - 28;
  const RW = CW - 20;
  const RH = MGR_ROW_H - 6;

  for (let i = 0; i < userConfig.order.length; i++) {
    const id = userConfig.order[i];
    const def = getButtonDef(id);
    if (!def) continue;
    const isCustom = !!def.bundle;
    const cy = i * MGR_ROW_H + RH / 2 + 3;

    const rowView = cls("UIView").alloc().initWithFrame_([10, i * MGR_ROW_H + 3, RW, RH]);
    rowView.setBounds_([0, 0, RW, RH]);
    rowView.setCenter_([10 + RW / 2, cy]);
    rowView.setBackgroundColor_(C.rowBg);
    rowView.layer().setCornerRadius_(14);
    rowView.setClipsToBounds_(true);

    // Left ≡ drag grip (dedicated UIPanGestureRecognizer so scrolling never conflicts)
    const grip = cls("UIView").alloc().initWithFrame_([0, 0, 38, RH]);
    grip.setTag_(5000 + i);
    const gripLbl = cls("UILabel").alloc().initWithFrame_([0, 0, 38, RH]);
    gripLbl.setText_("≡");
    gripLbl.setTextAlignment_(1);
    gripLbl.setTextColor_(C.subText);
    gripLbl.setFont_(cls("UIFont").systemFontOfSize_weight_(20, 0.23));
    grip.addSubview_(gripLbl);
    const pan = cls("UIPanGestureRecognizer").alloc().initWithTarget_action_(mgrHandler, "cm_drag:");
    grip.addGestureRecognizer_(pan);
    rowView.addSubview_(grip);

    // Icon
    const iv = cls("UIImageView").alloc().initWithFrame_([40, (RH - 30) / 2, 30, 30]);
    iv.setContentMode_(1);
    if (isCustom) {
      const img = getAppIcon(def.bundle) || cls("UIImage").systemImageNamed_("app.fill");
      if (img) iv.setImage_(img);
      iv.setTintColor_(C.white);
      iv.layer().setCornerRadius_(7);
      iv.setClipsToBounds_(true);
    } else {
      const img = cls("UIImage").systemImageNamed_(def.symbol);
      if (img) iv.setImage_(img);
      iv.setTintColor_(C.white);
    }
    rowView.addSubview_(iv);

    // Right controls: [↑] [↓] [显/隐] ([删] for custom apps)
    const rightSpace = isCustom ? 156 : 114;
    const textW = Math.max(80, RW - 78 - rightSpace);

    const titleLbl = cls("UILabel").alloc().initWithFrame_([78, 6, textW, 20]);
    titleLbl.setTextColor_(C.white);
    titleLbl.setFont_(cls("UIFont").systemFontOfSize_weight_(14, 0.23));
    rowView.addSubview_(titleLbl);

    const subLbl = cls("UILabel").alloc().initWithFrame_([78, 27, textW, 16]);
    subLbl.setFont_(cls("UIFont").systemFontOfSize_(11));
    rowView.addSubview_(subLbl);

    let rx = RW - 8;
    let delBtn = null;
    if (isCustom) {
      rx -= 38;
      delBtn = makePillBtn([rx, (RH - 26) / 2, 38, 26], "删", C.pillRed, "cm_rowBtn:", 4000 + i);
      rowView.addSubview_(delBtn);
      rx -= 5;
    }
    rx -= 44;
    const toggleBtn = makePillBtn([rx, (RH - 26) / 2, 44, 26], "隐藏", C.pillBg, "cm_rowBtn:", 1000 + i);
    rowView.addSubview_(toggleBtn);
    rx -= 5;
    rx -= 28;
    const downBtn = makePillBtn([rx, (RH - 26) / 2, 28, 26], "↓", C.pillBg, "cm_rowBtn:", 3000 + i);
    rowView.addSubview_(downBtn);
    rx -= 4;
    rx -= 28;
    const upBtn = makePillBtn([rx, (RH - 26) / 2, 28, 26], "↑", C.pillBg, "cm_rowBtn:", 2000 + i);
    rowView.addSubview_(upBtn);

    mgrScroll.addSubview_(rowView);
    mgrRowViews.push({ id, rowView, grip, titleLbl, subLbl, toggleBtn, upBtn, downBtn, delBtn, cy });
  }

  updateRowLabelsAndTags();
  layoutMgrRows(-1, false);
}

function swapRows(fromIdx, toIdx) {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 ||
      fromIdx >= userConfig.order.length || toIdx >= userConfig.order.length) return;
  const [movedId] = userConfig.order.splice(fromIdx, 1);
  userConfig.order.splice(toIdx, 0, movedId);
  const [movedRow] = mgrRowViews.splice(fromIdx, 1);
  mgrRowViews.splice(toIdx, 0, movedRow);
  updateRowLabelsAndTags();
}

function handleRowDrag(g) {
  if (!g || !mgrScroll) return;
  const st = Number(g.state());
  if (st === 1) {
    const tag = Number(g.view().tag());
    const idx = tag - 5000;
    if (idx < 0 || idx >= mgrRowViews.length) return;
    const rowObj = mgrRowViews[idx];
    dragState = { idx, startCY: rowObj.cy, rowObj };
    try { mgrScroll.setScrollEnabled_(false); } catch (e) {}
    try { mgrScroll.bringSubviewToFront_(rowObj.rowView); } catch (e) {}
    rowObj.rowView.setBackgroundColor_(initColors().rowDragBg);
    rowObj.rowView.setTransform_([1.03, 0, 0, 1.03, 0, 0]);
    hapticOpen();
  } else if (st === 2 && dragState) {
    const tr = g.translationInView_(mgrScroll);
    const dy = Array.isArray(tr) && tr.length >= 2 ? tr[1] : 0;
    const CW = device.width - 28, RW = CW - 20;
    const maxCY = (mgrRowViews.length - 1) * MGR_ROW_H + (MGR_ROW_H - 6) / 2 + 3;
    const newCY = Math.max(24, Math.min(maxCY, dragState.startCY + dy));
    dragState.rowObj.cy = newCY;
    dragState.rowObj.rowView.setCenter_([10 + RW / 2, newCY]);

    const targetIdx = Math.max(0, Math.min(mgrRowViews.length - 1, Math.floor(newCY / MGR_ROW_H)));
    if (targetIdx !== dragState.idx) {
      swapRows(dragState.idx, targetIdx);
      dragState.idx = targetIdx;
      layoutMgrRows(dragState.idx, true);
      hapticSelect();
    }
  } else if ((st === 3 || st === 4 || st === 5) && dragState) {
    const rowObj = dragState.rowObj;
    dragState = null;
    try { mgrScroll.setScrollEnabled_(true); } catch (e) {}
    rowObj.rowView.setBackgroundColor_(initColors().rowBg);
    rowObj.rowView.setTransform_([1, 0, 0, 1, 0, 0]);
    layoutMgrRows(-1, true);
    saveConfig();
    if (win) buildButtons();
    hapticConfirm();
    setMgrStatus("排序已保存（共 " + userConfig.order.length + " 项）", true);
  }
}

function handleRowButton(sender) {
  if (!sender || !userConfig) return;
  const tag = Number(sender.tag());
  const kind = Math.floor(tag / 1000);
  const idx = tag % 1000;
  if (idx < 0 || idx >= userConfig.order.length) return;
  const id = userConfig.order[idx];

  if (kind === 1) {
    userConfig.hidden[id] = isButtonVisible(id);
    saveConfig();
    if (win) buildButtons();
    updateRowLabelsAndTags();
    hapticSelect();
  } else if (kind === 2 && idx > 0) {
    swapRows(idx, idx - 1);
    layoutMgrRows(-1, true);
    saveConfig();
    if (win) buildButtons();
    hapticSelect();
  } else if (kind === 3 && idx < userConfig.order.length - 1) {
    swapRows(idx, idx + 1);
    layoutMgrRows(-1, true);
    saveConfig();
    if (win) buildButtons();
    hapticSelect();
  } else if (kind === 4 && id && id.startsWith("app:")) {
    removeDynamicApp(id.slice(4));
    rebuildManagerRows();
    hapticSelect();
    setMgrStatus("已删除应用：" + id.slice(4), true);
  }
}

function ensureManagerHandler() {
  if (mgrHandler) return mgrHandler;
  if (typeof newClass !== "function") {
    log("[CornerMenu] manager UI requires resident mode (newClass)");
    return null;
  }
  const MgrCls = newClass("CornerMenuPanelHandler", "NSObject", {
    "cm_close:": ["v24@0:8@16", () => closeManager(true)],
    "cm_pasteAdd:": ["v24@0:8@16", () => {
      try {
        const pb = cls("UIPasteboard").generalPasteboard();
        const txt = pb ? String(pb.string() || "").trim() : "";
        const entries = parseAppEntriesText(txt);
        if (!entries.length) {
          setMgrStatus("剪贴板为空：先复制 Bundle ID（如 com.tencent.xin），或去 jinsb 设置页输入", false);
          return;
        }
        for (const e of entries) addDynamicApp(e.bundle, e.name);
        rebuildManagerRows();
        hapticConfirm();
        setMgrStatus("已动态添加 " + entries.length + " 个应用：" + entries.map(e => e.bundle).join(", "), true);
      } catch (e) {
        setMgrStatus("粘贴添加失败: " + e, false);
      }
    }],
    "cm_reset:": ["v24@0:8@16", () => {
      userConfig.order = defaultOrder();
      userConfig = normalizeConfig(userConfig);
      saveConfig();
      if (win) buildButtons();
      rebuildManagerRows();
      hapticSelect();
      setMgrStatus("已重置默认排序", true);
    }],
    "cm_rowBtn:": ["v24@0:8@16", (self, orig, sender) => handleRowButton(sender)],
    "cm_drag:": ["v24@0:8@16", (self, orig, g) => handleRowDrag(g)],
  });
  mgrHandler = MgrCls.alloc().init();
  return mgrHandler;
}

function buildManagerWindow() {
  if (mgrWin) return true;
  if (!ensureManagerHandler()) return false;
  const C = initColors();
  const W = device.width, H = device.height;
  const CW = W - 28, CH = H - 130;

  // Match ClipLog's proven iOS 27 window setup: level 1101, card-sized, NO rootVC, NO makeKeyAndVisible
  const sc = activeScene();
  mgrWin = sc
    ? cls("UIWindow").alloc().initWithWindowScene_(sc)
    : cls("UIWindow").alloc().initWithFrame_([14, 72, CW, CH]);
  mgrWin.setFrame_([14, 72, CW, CH]);
  mgrWin.setWindowLevel_(1101);
  mgrWin.setBackgroundColor_(C.clear);
  mgrWin.layer().setCornerRadius_(24);
  mgrWin.setClipsToBounds_(true);

  let cardFx = null;
  try {
    cardFx = cls("UIBlurEffect").effectWithStyle_(18);
  } catch (e) {
    cardFx = cls("UIBlurEffect").effectWithStyle_(2);
  }
  mgrCard = cls("UIVisualEffectView").alloc().initWithEffect_(cardFx);
  mgrCard.setFrame_([0, 0, CW, CH]);
  mgrCard.layer().setCornerRadius_(24);
  mgrCard.setClipsToBounds_(true);
  mgrCard.layer().setBorderWidth_(1);
  mgrCard.layer().setBorderColor_(C.cardBorder.CGColor());
  mgrWin.addSubview_(mgrCard);

  const cv = mgrCard.contentView();

  // Header
  mgrTitleLbl = cls("UILabel").alloc().initWithFrame_([16, 14, CW - 92, 30]);
  mgrTitleLbl.setTextColor_(C.white);
  mgrTitleLbl.setFont_(cls("UIFont").systemFontOfSize_weight_(16, 0.3));
  cv.addSubview_(mgrTitleLbl);

  cv.addSubview_(makePillBtn([CW - 76, 13, 62, 30], "完成", C.pillBlue, "cm_close:"));

  // Top action pills: 1-tap paste dynamic add + reset order
  const addW = Math.floor((CW - 28 - 10) * 0.68);
  const rstW = (CW - 28 - 10) - addW;
  cv.addSubview_(makePillBtn([14, 54, addW, 34], "+ 粘贴添加App（可加多个）", C.pillBlue, "cm_pasteAdd:"));
  cv.addSubview_(makePillBtn([14 + addW + 10, 54, rstW, 34], "重置顺序", C.pillBg, "cm_reset:"));

  // Status / hint line
  mgrStatusLbl = cls("UILabel").alloc().initWithFrame_([14, 94, CW - 28, 28]);
  mgrStatusLbl.setNumberOfLines_(2);
  mgrStatusLbl.setTextAlignment_(1);
  mgrStatusLbl.setFont_(cls("UIFont").systemFontOfSize_(11));
  mgrStatusLbl.setTextColor_(C.hintText);
  mgrStatusLbl.setText_("按住左侧 ≡ 上下拖动排序 · 也可用 ↑↓ 微调 · 亦可在jinsb设置页输入Bundle ID追加");
  cv.addSubview_(mgrStatusLbl);

  // ScrollView holding interactive draggable rows
  mgrScroll = cls("UIScrollView").alloc().initWithFrame_([0, 126, CW, CH - 126]);
  mgrScroll.setBackgroundColor_(C.clear);
  mgrScroll.setAlwaysBounceVertical_(true);
  cv.addSubview_(mgrScroll);

  return true;
}

function openManager() {
  if (!userConfig) loadConfig();
  if (!buildManagerWindow()) return;
  const sc = activeScene();
  if (sc) {
    try { mgrWin.setWindowScene_(sc); } catch (e) {}
  }
  rebuildManagerRows();
  setMgrStatus("按住左侧 ≡ 上下拖动排序 · 也可用 ↑↓ 微调 · 亦可在jinsb设置页输入Bundle ID追加", false);
  mgrWin.setHidden_(false);
  log("[CornerMenu] manager opened (rows=" + mgrRowViews.length + ")");
}

function closeManager(showPreview) {
  if (!mgrWin) return;
  dragState = null;
  try { if (mgrScroll) mgrScroll.setScrollEnabled_(true); } catch (e) {}
  try { mgrWin.setHidden_(true); } catch (e) {}
  log("[CornerMenu] manager closed");
  if (showPreview && win) {
    buildButtons();
    openMenu(true);
  }
}

function destroyManager() {
  dragState = null;
  for (const r of mgrRowViews) {
    try { r.rowView.removeFromSuperview(); } catch (e) {}
  }
  mgrRowViews = [];
  if (mgrWin) {
    try { mgrWin.setHidden_(true); } catch (e) {}
    mgrWin = null;
  }
  mgrCard = null;
  mgrScroll = null;
  mgrTitleLbl = null;
  mgrStatusLbl = null;
  iconCache = {};
}

// ---------- Actions (iOS 27 Safe Implementations) ----------
function launchApp(bundleId) {
  if (!bundleId) return;
  const app = sb();
  try {
    if (app && app.respondsToSelector_("launchApplicationWithIdentifier:suspended:")) {
      const ok = app.launchApplicationWithIdentifier_suspended_(bundleId, false);
      log("[CornerMenu] launch direct " + bundleId + " -> " + ok);
      if (ok) return;
    }
  } catch (e) {
    log("[CornerMenu] launch direct err: " + e);
  }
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
  log("[CornerMenu] launch LS fallback " + bundleId);
  cls("LSApplicationWorkspace").defaultWorkspace()
    .openApplicationWithBundleID_(bundleId);
}

function sceneBundleID(fbScene) {
  if (!fbScene) return "";
  try {
    if (fbScene.respondsToSelector_("clientProcess")) {
      const proc = fbScene.clientProcess();
      if (proc && proc.respondsToSelector_("bundleIdentifier")) {
        return String(proc.bundleIdentifier() || "");
      }
    }
  } catch (e) {}
  try {
    if (fbScene.respondsToSelector_("identifier")) {
      const sid = String(fbScene.identifier() || "");
      const m = sid.match(/^sceneID:([^-]+)-/);
      if (m) return m[1];
    }
  } catch (e) {}
  return "";
}

function findForegroundFBScene() {
  // 1) Primary: SBWindowScene.lastInteractedScene (confirmed alive on iOS 27.0.1)
  try {
    const sc = activeScene();
    if (sc && sc.respondsToSelector_("lastInteractedScene")) {
      const fs = sc.lastInteractedScene();
      if (fs && fs.respondsToSelector_("sendActions:")) {
        const bid = sceneBundleID(fs);
        if (bid && bid !== "com.apple.springboard") {
          return { scene: fs, via: "lastInteractedScene", bid };
        }
      }
    }
  } catch (e) {}

  const FSM = cls("FBSceneManager");
  const sm = (FSM && FSM.respondsToSelector_("sharedInstance")) ? FSM.sharedInstance() : null;
  if (!sm || !sm.respondsToSelector_("sceneWithIdentifier:")) return null;

  // 2) Secondary: SBMainSwitcherControllerCoordinator.recentAppLayouts -> uniqueIdentifier
  try {
    const Coord = cls("SBMainSwitcherControllerCoordinator");
    const coord = (Coord && Coord.respondsToSelector_("sharedInstanceIfExists"))
      ? Coord.sharedInstanceIfExists()
      : ((Coord && Coord.respondsToSelector_("sharedInstance")) ? Coord.sharedInstance() : null);
    if (coord && coord.respondsToSelector_("recentAppLayouts")) {
      for (const lay of toJSArray(coord.recentAppLayouts())) {
        if (!lay || !lay.respondsToSelector_("allItems")) continue;
        for (const item of toJSArray(lay.allItems())) {
          const uid = item && item.respondsToSelector_("uniqueIdentifier") ? String(item.uniqueIdentifier() || "") : "";
          const bid = item && item.respondsToSelector_("bundleIdentifier") ? String(item.bundleIdentifier() || "") : "";
          if (!uid || bid === "com.apple.springboard") continue;
          const fs = sm.sceneWithIdentifier_(uid);
          if (fs && fs.respondsToSelector_("sendActions:")) {
            let isFg = true;
            try {
              if (fs.respondsToSelector_("settings")) {
                const st = fs.settings();
                if (st && st.respondsToSelector_("isForeground")) isFg = !!st.isForeground();
              }
            } catch (e) {}
            if (isFg) return { scene: fs, via: "switcher.recentAppLayouts", bid };
          }
        }
      }
    }
  } catch (e) {}

  // 3) Fallback: recentlyUsedBundleIDs[0] -> sceneID:<bundleId>-default
  try {
    const recents = collectRecentBundleIDs();
    for (let i = 0; i < Math.min(recents.length, 3); i++) {
      const bid = recents[i];
      const fs = sm.sceneWithIdentifier_("sceneID:" + bid + "-default");
      if (fs && fs.respondsToSelector_("sendActions:")) {
        return { scene: fs, via: "recentDefaultScene", bid };
      }
    }
  } catch (e) {}

  return null;
}

function scrollToTop() {
  const found = findForegroundFBScene();
  if (!found || !found.scene) {
    log("[CornerMenu] scrolltop: foreground FBScene not found");
    return;
  }
  const TapCls = cls("UIStatusBarTapAction");
  if (!TapCls) {
    log("[CornerMenu] scrolltop: UIStatusBarTapAction missing");
    return;
  }
  let tapAction = null;
  if (TapCls.instancesRespondToSelector_("initWithType:xPosition:")) {
    tapAction = TapCls.alloc().initWithType_xPosition_(0, device.width * 0.5);
  } else if (TapCls.instancesRespondToSelector_("initWithType:")) {
    tapAction = TapCls.alloc().initWithType_(0);
  }
  if (!tapAction) {
    log("[CornerMenu] scrolltop: failed to create UIStatusBarTapAction");
    return;
  }
  const actions = cls("NSSet").setWithObject_(tapAction);
  found.scene.sendActions_(actions);
  log("[CornerMenu] scrolltop sent to " + found.bid + " via " + found.via);
}

function goHome() {
  const app = sb();
  const sc = activeScene();
  let onHome = false;
  try {
    if (app && app.respondsToSelector_("isShowingHomescreen")) {
      onHome = !!app.isShowingHomescreen();
    }
  } catch (e) {}

  // 1) If App Switcher is currently visible, dismiss it via switcherController
  try {
    if (sc && sc.respondsToSelector_("switcherController")) {
      const sw = sc.switcherController();
      if (sw && sw.respondsToSelector_("isMainSwitcherVisible") && sw.isMainSwitcherVisible()) {
        if (sw.respondsToSelector_("handleHomeButtonPress")) {
          const ok = sw.handleHomeButtonPress();
          log("[CornerMenu] home via switcherController.handleHomeButtonPress -> " + ok);
          if (ok) return;
        }
        if (sw.respondsToSelector_("dismissMainSwitcherWithSource:animated:")) {
          sw.dismissMainSwitcherWithSource_animated_(0, true);
          log("[CornerMenu] home via switcherController.dismissMainSwitcher");
          return;
        }
      }
    }
  } catch (e) {
    log("[CornerMenu] home switcherController err: " + e);
  }

  // 2) Primary (iOS 27.0.1 verified): SpringBoard.homeButtonPressHandler
  try {
    if (app && app.respondsToSelector_("homeButtonPressHandler")) {
      const h = app.homeButtonPressHandler();
      if (h && sc && h.respondsToSelector_("handleHomeButtonSinglePressUpForWindowScene:")) {
        const r = h.handleHomeButtonSinglePressUpForWindowScene_(sc);
        log("[CornerMenu] home via homeButtonPressHandler -> " + r + " onHome=" + onHome);
        if (r !== false && r !== 0) return;
      }
    }
  } catch (e) {
    log("[CornerMenu] home homeButtonPressHandler err: " + e);
  }

  // 3) Zero-block SBMainWorkspace transition to SBHomeScreenEntity (iOS 27.0.1 verified)
  if (!onHome) {
    try {
      let mw = null;
      if (app && app.respondsToSelector_("mainWorkspace")) mw = app.mainWorkspace();
      if (!mw) {
        const MW = cls("SBMainWorkspace");
        if (MW && MW.respondsToSelector_("sharedInstance")) mw = MW.sharedInstance();
      }
      const HSE = cls("SBHomeScreenEntity");
      const CtxCls = cls("SBWorkspaceApplicationSceneTransitionContext");
      if (mw && HSE && CtxCls &&
          mw.respondsToSelector_("createRequestWithOptions:") &&
          mw.respondsToSelector_("executeTransitionRequest:")) {
        const req = mw.createRequestWithOptions_(0);
        if (req) {
          const homeEnt = HSE.respondsToSelector_("entity") ? HSE.entity() : HSE.alloc().init();
          let ctx = null;
          try {
            if (req.respondsToSelector_("applicationContext")) ctx = req.applicationContext();
          } catch (e) {}
          if (!ctx) ctx = CtxCls.alloc().init();
          if (ctx && homeEnt) {
            if (ctx.respondsToSelector_("setActivatingEntity:")) {
              ctx.setActivatingEntity_(homeEnt);
            } else if (ctx.respondsToSelector_("setEntity:forLayoutRole:")) {
              ctx.setEntity_forLayoutRole_(homeEnt, 1);
            }
            if (req.respondsToSelector_("setApplicationContext:")) req.setApplicationContext_(ctx);
            if (req.respondsToSelector_("setEventLabel:")) req.setEventLabel_("CornerMenuHome");
            if (req.respondsToSelector_("setSource:")) req.setSource_(0);
            if (req.respondsToSelector_("finalize")) req.finalize();
            let canExec = true;
            if (mw.respondsToSelector_("canExecuteTransitionRequest:")) {
              canExec = !!mw.canExecuteTransitionRequest_(req);
            }
            log("[CornerMenu] home via mainWorkspace canExec=" + canExec);
            if (canExec) {
              const execOk = mw.executeTransitionRequest_(req);
              log("[CornerMenu] home via mainWorkspace.executeTransitionRequest -> " + execOk);
              if (execOk !== false && execOk !== 0) return;
            }
          }
        }
      }
    } catch (e) {
      log("[CornerMenu] home mainWorkspace err: " + e);
    }
  }

  // 4) Last-resort fallback
  if (app && app.respondsToSelector_("_simulateHomeButtonPress")) {
    app._simulateHomeButtonPress();
    log("[CornerMenu] home via _simulateHomeButtonPress");
  } else {
    log("[CornerMenu] home: no available handler (onHome=" + onHome + ")");
  }
}

function openControlCenter() {
  let cc = null, via = "";
  const sc = activeScene();
  if (!cc && sc && sc.respondsToSelector_("controlCenterController")) {
    try { cc = sc.controlCenterController(); if (cc) via = "scene.controlCenterController"; } catch (e) {}
  }
  const app = sb();
  if (!cc && app && app.respondsToSelector_("controlCenterController")) {
    try { cc = app.controlCenterController(); if (cc) via = "sb.controlCenterController"; } catch (e) {}
  }
  const CC = cls("SBControlCenterController");
  if (!cc && CC) {
    if (CC.respondsToSelector_("sharedInstanceIfExists")) {
      try { cc = CC.sharedInstanceIfExists(); if (cc) via = "CC.sharedInstanceIfExists"; } catch (e) {}
    }
    if (!cc && CC.respondsToSelector_("sharedInstance")) {
      try { cc = CC.sharedInstance(); if (cc) via = "CC.sharedInstance"; } catch (e) {}
    }
  }
  if (!cc) {
    log("[CornerMenu] cc live instance not found (skipped safely)");
    return;
  }
  log("[CornerMenu] cc found via " + via);
  try {
    let visible = false;
    if (cc.respondsToSelector_("isVisible")) visible = !!cc.isVisible();
    if (visible && cc.respondsToSelector_("dismissAnimated:")) { cc.dismissAnimated_(true); return; }
    if (cc.respondsToSelector_("presentAnimated:")) { cc.presentAnimated_(true); return; }
    if (cc.respondsToSelector_("presentAnimated:completion:")) { cc.presentAnimated_completion_(true, null); return; }
  } catch (e) {
    log("[CornerMenu] cc present err: " + e);
  }
}

function openNotificationCenter() {
  let pm = null, via = "";
  const sc = activeScene();
  if (!pm && sc && sc.respondsToSelector_("coverSheetPresentationManager")) {
    try { pm = sc.coverSheetPresentationManager(); if (pm) via = "scene.coverSheetPresentationManager"; } catch (e) {}
  }
  const PM = cls("SBCoverSheetPresentationManager");
  if (!pm && PM && PM.respondsToSelector_("sharedInstance")) {
    try { pm = PM.sharedInstance(); if (pm) via = "PM.sharedInstance"; } catch (e) {}
  }
  if (!pm) { log("[CornerMenu] nc manager not found"); return; }
  let presented = false;
  try { if (pm.respondsToSelector_("isPresented")) presented = !!pm.isPresented(); } catch (e) {}
  log("[CornerMenu] nc via=" + via + " isPresented=" + presented);
  if (pm.respondsToSelector_("setCoverSheetPresented:animated:withCompletion:")) {
    pm.setCoverSheetPresented_animated_withCompletion_(!presented, true, null);
  } else if (pm.respondsToSelector_("setCoverSheetPresented:animated:")) {
    pm.setCoverSheetPresented_animated_(!presented, true);
  }
}

function toggleRinger() {
  const r = sb().ringerControl();
  if (!r) { log("[CornerMenu] ringerControl nil"); return; }
  let muted = false;
  if (r.respondsToSelector_("_accessibilityIsRingerMuted")) muted = !!r._accessibilityIsRingerMuted();
  else if (r.respondsToSelector_("isRingerMuted")) muted = !!r.isRingerMuted();
  else if (sb().respondsToSelector_("ringerSwitchState")) muted = !sb().ringerSwitchState();
  log("[CornerMenu] ringer muted=" + muted + " -> " + !muted);
  if (r.respondsToSelector_("setRingerMuted:withFeedback:reason:clientType:")) {
    r.setRingerMuted_withFeedback_reason_clientType_(!muted, true, "CornerMenu", 0);
  } else if (r.respondsToSelector_("setRingerMuted:")) {
    r.setRingerMuted_(!muted);
  }
}

function toggleFlashlight() {
  const fc = cls("SBUIFlashlightController").sharedInstance();
  if (!fc) return;
  if (fc.respondsToSelector_("level") && fc.respondsToSelector_("setLevel:")) {
    const lv = Number(fc.level()) || 0;
    fc.setLevel_(lv ? 0 : 4);
    log("[CornerMenu] flashlight level " + lv + " -> " + (lv ? 0 : 4));
    return;
  }
  flashOn = !flashOn;
  if (flashOn) fc.turnFlashlightOnForReason_("CornerMenu");
  else fc.turnFlashlightOffForReason_("CornerMenu");
}

function collectRecentBundleIDs() {
  const out = [];
  const seen = {};
  const pushId = (bid) => {
    if (!bid) return;
    const s = String(bid);
    if (!s || s === "com.apple.springboard" || seen[s]) return;
    seen[s] = true;
    out.push(s);
  };
  // 1) SBMainSwitcherControllerCoordinator.recentAppLayouts (verified iOS 27.0.1)
  try {
    const Coord = cls("SBMainSwitcherControllerCoordinator");
    const coord = (Coord && Coord.respondsToSelector_("sharedInstanceIfExists"))
      ? Coord.sharedInstanceIfExists()
      : ((Coord && Coord.respondsToSelector_("sharedInstance")) ? Coord.sharedInstance() : null);
    if (coord && coord.respondsToSelector_("recentAppLayouts")) {
      for (const lay of toJSArray(coord.recentAppLayouts())) pushId(bundleIDFromAppLayout(lay));
    }
  } catch (e) {}
  // 2) SBApplicationController.recentlyUsedBundleIDs (verified iOS 27.0.1, returns NSArray)
  try {
    const ac = cls("SBApplicationController").sharedInstance();
    if (ac && ac.respondsToSelector_("recentlyUsedBundleIDs")) {
      for (const bid of toJSArray(ac.recentlyUsedBundleIDs())) pushId(bid);
    }
  } catch (e) {}
  return out;
}

function switchPreviousApp() {
  const list = collectRecentBundleIDs();
  if (!list.length) { log("[CornerMenu] prevapp: empty recent list"); return; }

  let onHome = false;
  try {
    if (sb().respondsToSelector_("isShowingHomescreen")) {
      onHome = !!sb().isShowingHomescreen();
    }
  } catch (e) {}

  let front = null;
  if (!onHome) {
    try {
      const sc = activeScene();
      if (sc && sc.respondsToSelector_("lastInteractedScene")) {
        const bid = sceneBundleID(sc.lastInteractedScene());
        if (bid && bid !== "com.apple.springboard") front = bid;
      }
    } catch (e) {}
  }

  let pick = list[0];
  if (!onHome) {
    if (front) {
      const alt = list.find(x => x !== front);
      if (alt) pick = alt;
    } else if (list.length > 1) {
      // Inside an app: list[0] is the current app, so list[1] is the previous app
      pick = list[1];
    }
  }
  log("[CornerMenu] prevapp onHome=" + onHome + " front=" + front +
      " list=" + JSON.stringify(list.slice(0, 4)) + " pick=" + pick);
  if (pick) launchApp(pick);
}

function runAction(id) {
  log("[CornerMenu] action " + id);
  if (id === "cancel") return;
  if (id === "manage") {
    after(0.05, () => step("open manager", () => openManager()));
    return;
  }
  const delay = id === "scrolltop" ? 0.05 : 0.02;
  after(delay, () => {
    step("action " + id, () => {
      if (id.startsWith("app:")) { launchApp(id.slice(4)); return; }
      switch (id) {
        case "home": goHome(); break;
        case "scrolltop": scrollToTop(); break;
        case "lock": sb()._simulateLockButtonPress(); break;
        case "screenshot": sb().takeScreenshot(); break;
        case "siri": sb()._toggleSiriWithSourceIfPossible_(0); break;
        case "cc": openControlCenter(); break;
        case "nc": openNotificationCenter(); break;
        case "flashlight": toggleFlashlight(); break;
        case "playpause":
          cls("SBMediaController").sharedInstance().togglePlayPauseForEventSource_(0);
          break;
        case "ringer": toggleRinger(); break;
        case "prevapp": switchPreviousApp(); break;
      }
    });
  });
}

// ---------- Real-Time Menu-Region Luminance Sensor & Adaptive Liquid Glass ----------
function menuPopupRegionRect() {
  const W = device.width, H = device.height;
  const S = btnSize();
  const pads = screenPads(S);
  const cx = W - pads.right;
  const cy = H - pads.bottom;
  const maxSafeR = Math.max(120, Math.min(cx - pads.right, cy - pads.bottom));
  const r = Math.min(Math.max(radius(), 110), maxSafeR);
  const x = Math.max(12, Math.round(cx - r - S * 0.30));
  const y = Math.max(60, Math.round(cy - r - S * 0.30));
  const w = Math.max(120, Math.min(W - x - 8, Math.round(r + S * 0.60)));
  const h = Math.max(120, Math.min(H - y - 8, Math.round(r + S * 0.60)));
  return [x, y, w, h];
}

function pauseAndHideLumaSensor() {
  if (lumaView) {
    try { if (lumaView.respondsToSelector_("setPaused:")) lumaView.setPaused_(true); } catch (e) {}
  }
  if (lumaWin) {
    try { lumaWin.setHidden_(true); } catch (e) {}
  }
}

function destroyLumaSensor() {
  pauseAndHideLumaSensor();
  if (lumaView) {
    try { lumaView.removeFromSuperview(); } catch (e) {}
    lumaView = null;
  }
  lumaWin = null;
  lastRegionLuma = null;
  adaptiveDecided = false;
}

function ensureLumaSensor() {
  if (glassStyle() !== "自动自适应") {
    pauseAndHideLumaSensor();
    return false;
  }

  const rect = menuPopupRegionRect();
  if (lumaWin && lumaView) {
    try {
      lumaWin.setFrame_(rect);
      lumaView.setFrame_([0, 0, rect[2], rect[3]]);
      if (!menuIsOpen) pauseAndHideLumaSensor();
    } catch (e) {}
    return true;
  }

  const LumaCls = cls("_UILumaTrackingBackdropView");
  if (!LumaCls) {
    log("[CornerMenu] luma sensor: _UILumaTrackingBackdropView unavailable (using scene/wallpaper fallback)");
    return false;
  }

  step("luma sensor", () => {
    const C = initColors();
    if (!lumaHooked) {
      lumaHooked = true;
      hook("_UILumaTrackingBackdropView", "backdropLayer:didChangeLuma:", (self, orig, layer, luma) => {
        try {
          if (lumaView && self.isEqual_(lumaView)) {
            const val = Number(luma);
            if (isFinite(val)) {
              lastRegionLuma = val;
              if (lumaLogCount < 4) {
                lumaLogCount++;
                log("[CornerMenu] gpuLuma update=" + val.toFixed(3) + " open=" + menuIsOpen);
              }
              if (menuIsOpen && glassStyle() === "自动自适应") {
                const isLight = (val >= 0.55) ? true : ((val <= 0.45) ? false : (adaptiveDecided ? adaptiveIsLight : val >= 0.50));
                adaptiveIsLight = isLight;
                adaptiveDecided = true;
                const wantMode = isLight ? "dark" : "autoClear";
                if (wantMode !== activeGlassMode) {
                  applyThemeToAllItems(wantMode);
                  refreshAllButtonVisuals();
                  log("[CornerMenu] adaptive gpuLuma live switch: luma=" + val.toFixed(3) +
                      " -> " + (isLight ? "darkGlass" : "lightGlass"));
                }
              }
            }
          }
        } catch (e) {}
        return orig(layer, luma);
      });
    }

    lumaWin = cls("UIWindow").alloc().initWithFrame_(rect);
    lumaWin.setWindowLevel_(1990);
    lumaWin.setUserInteractionEnabled_(false);
    lumaWin.setBackgroundColor_(C.clear);
    lumaWin.setOpaque_(false);
    try {
      if (lumaWin.layer() && lumaWin.layer().respondsToSelector_("setAllowsHitTesting:")) {
        lumaWin.layer().setAllowsHitTesting_(false);
      }
    } catch (e) {}
    const sc = activeScene();
    if (sc) lumaWin.setWindowScene_(sc);
    lumaWin.setRootViewController_(cls("UIViewController").alloc().init());

    lumaView = LumaCls.alloc().initWithFrame_([0, 0, rect[2], rect[3]]);
    lumaView.setUserInteractionEnabled_(false);
    lumaView.setBackgroundColor_(C.clear);
    lumaView.setOpaque_(false);
    lumaWin.addSubview_(lumaView);

    // IMPORTANT: Keep hidden & paused whenever the menu is closed so touches ALWAYS pass through!
    if (lumaView.respondsToSelector_("setPaused:")) lumaView.setPaused_(true);
    lumaWin.setHidden_(true);
    log("[CornerMenu] luma sensor prepared (hidden until open) rect=" + JSON.stringify(rect));
  });
  return !!(lumaWin && lumaView);
}

function activateLumaSensorForOpen() {
  if (!ensureLumaSensor() || !lumaWin || !lumaView) return;
  try {
    const rect = menuPopupRegionRect();
    lumaWin.setFrame_(rect);
    lumaView.setFrame_([0, 0, rect[2], rect[3]]);
    lumaWin.setHidden_(false);
    try {
      if (lumaView.respondsToSelector_("_backdropLayer")) {
        const bl = lumaView._backdropLayer();
        if (bl && bl.respondsToSelector_("setTracksLuma:")) bl.setTracksLuma_(true);
      }
    } catch (e) {}
    if (lumaView.respondsToSelector_("unpauseAfterSeedingWithLumaLevel:")) {
      try { lumaView.unpauseAfterSeedingWithLumaLevel_(0); } catch (e) {}
    }
    if (lumaView.respondsToSelector_("setPaused:")) lumaView.setPaused_(false);
  } catch (e) {
    pauseAndHideLumaSensor();
  }
}

function syncLumaSensor() {
  if (glassStyle() !== "自动自适应") {
    pauseAndHideLumaSensor();
  } else {
    ensureLumaSensor();
  }
}

function refreshAllButtonVisuals() {
  const anySel = (highlighted >= 0) || (highlighted === EXIT_IDX);
  if (activeLayer === 1) {
    for (let i = 0; i < recentItems.length; i++) {
      applyButtonVisual(recentItems[i], i === highlighted, anySel, false);
    }
    for (let i = 0; i < btnItems.length; i++) {
      applyDimmedLayer1Visual(btnItems[i]);
    }
  } else {
    for (let i = 0; i < btnItems.length; i++) {
      applyButtonVisual(btnItems[i], i === highlighted, anySel, false);
    }
  }
  if (exitItem) {
    applyButtonVisual(exitItem, highlighted === EXIT_IDX, anySel, false);
  }
}

function detectMenuRegionIsLight() {
  // 1) Real-time GPU continuous luma float (0.0 dark .. 1.0 bright) with hysteresis
  if (typeof lastRegionLuma === "number" && isFinite(lastRegionLuma)) {
    if (lastRegionLuma >= 0.55) adaptiveIsLight = true;
    else if (lastRegionLuma <= 0.45) adaptiveIsLight = false;
    else if (!adaptiveDecided) adaptiveIsLight = (lastRegionLuma >= 0.50);
    adaptiveDecided = true;
    return { isLight: adaptiveIsLight, via: "gpuLuma(" + lastRegionLuma.toFixed(3) + ")" };
  }

  // 2) _UILumaTrackingBackdropView discrete luminance level (only when actively running, 1=Dark, 2=Light)
  try {
    if (lumaView &&
        (!lumaView.respondsToSelector_("isPaused") || !lumaView.isPaused()) &&
        lumaView.respondsToSelector_("backgroundLuminanceLevel")) {
      const lvl = Number(lumaView.backgroundLuminanceLevel());
      if (lvl === 2) { adaptiveIsLight = true;  return { isLight: true,  via: "lumaLevel(2)" }; }
      if (lvl === 1) { adaptiveIsLight = false; return { isLight: false, via: "lumaLevel(1)" }; }
    }
  } catch (e) {}

  // 3) Home Screen wallpaper legibility (style 2 = DarkContent/light wallpaper, 1 = LightContent/dark wallpaper)
  const app = sb();
  let onHome = false;
  try {
    if (app && app.respondsToSelector_("isShowingHomescreen")) onHome = !!app.isShowingHomescreen();
  } catch (e) {}

  const sc = activeScene();
  if (onHome && sc && sc.respondsToSelector_("homeScreenController")) {
    try {
      const hsc = sc.homeScreenController();
      if (hsc && hsc.respondsToSelector_("legibilitySettings")) {
        const ls = hsc.legibilitySettings();
        if (ls && ls.respondsToSelector_("style")) {
          const st = Number(ls.style());
          if (st === 2) { adaptiveIsLight = true;  return { isLight: true,  via: "homeLegibility(2)" }; }
          if (st === 1) { adaptiveIsLight = false; return { isLight: false, via: "homeLegibility(1)" }; }
        }
      }
    } catch (e) {}
  }

  // 4) Foreground App scene statusBarStyle & userInterfaceStyle fallback
  if (!onHome && sc && sc.respondsToSelector_("lastInteractedScene")) {
    try {
      const lis = sc.lastInteractedScene();
      if (lis) {
        if (lis.respondsToSelector_("clientSettings")) {
          const cs = lis.clientSettings();
          if (cs && cs.respondsToSelector_("statusBarStyle")) {
            const sbs = Number(cs.statusBarStyle());
            if (sbs === 3) { adaptiveIsLight = true;  return { isLight: true,  via: "statusBarStyle(3)" }; }
            if (sbs === 1) { adaptiveIsLight = false; return { isLight: false, via: "statusBarStyle(1)" }; }
          }
        }
        if (lis.respondsToSelector_("settings")) {
          const st = lis.settings();
          if (st && st.respondsToSelector_("userInterfaceStyle")) {
            const uis = Number(st.userInterfaceStyle());
            if (uis === 1) { adaptiveIsLight = true;  return { isLight: true,  via: "sceneUIStyle(1)" }; }
            if (uis === 2) { adaptiveIsLight = false; return { isLight: false, via: "sceneUIStyle(2)" }; }
          }
        }
      }
    } catch (e) {}
  }

  // 5) Fallback to system traitCollection
  try {
    if (sc && sc.respondsToSelector_("traitCollection")) {
      const tc = sc.traitCollection();
      if (tc && tc.respondsToSelector_("userInterfaceStyle")) {
        const uis = Number(tc.userInterfaceStyle());
        const isLight = (uis !== 2);
        adaptiveIsLight = isLight;
        return { isLight, via: "traitUIStyle(" + uis + ")" };
      }
    }
  } catch (e) {}

  return { isLight: false, via: "default" };
}

function resolveStaticGlassMode() {
  const s = glassStyle();
  if (s === "深色磨砂") return "dark";
  if (s === "清透玻璃") return "clear";
  return "normal";
}

function makeGlassEffect(variant, modeOverride) {
  const C = initColors();
  const mode = modeOverride || resolveStaticGlassMode();
  const isClear = (mode === "clear" || mode === "autoClear");
  const isAutoClear = (mode === "autoClear");
  const isDark  = (mode === "dark");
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
        else if (isAutoClear) tint = C.tintAutoClear;
        else if (isClear) tint = C.tintClear;
        e.setTintColor_(tint);
        okTint = true;
      } catch (err) {}

      if (!loggedGlass) {
        loggedGlass = true;
        log("[CornerMenu] UIGlassEffect active style=" + glassStyle() + " mode=" + mode +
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

function buildFxPalettes() {
  const mk = (m) => ({
    normal:   makeGlassEffect("normal", m),
    selected: makeGlassEffect("selected", m),
    exitSel:  makeGlassEffect("exitSelected", m),
  });
  fxPalettes = {
    normal:    mk("normal"),
    clear:     mk("clear"),
    autoClear: mk("autoClear"),
    dark:      mk("dark"),
  };
  return fxPalettes;
}

function applyThemeToAllItems(mode) {
  if (!fxPalettes) buildFxPalettes();
  const pal = fxPalettes[mode] || fxPalettes.normal;
  const C = initColors();
  const isDark = (mode === "dark");
  const isClear = (mode === "clear" || mode === "autoClear");
  activeGlassMode = mode;

  const updateItem = (item) => {
    if (!item) return;
    item.fxNormal   = pal.normal;
    item.fxSelected = item.isExit ? pal.exitSel : pal.selected;
    item.themeMode  = mode;
    if (item.topSheen) {
      try {
        item.topSheen.setBackgroundColor_(isDark ? C.topSheenDark : (isClear ? C.topSheenLight : C.topSheen));
      } catch (e) {}
    }
    try { item.fx.setEffect_(item.isSelected ? item.fxSelected : item.fxNormal); } catch (e) {}
  };

  for (const item of btnItems) updateItem(item);
  for (const item of recentItems) updateItem(item);
  if (exitItem) updateItem(exitItem);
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
    const isDarkGlass  = (item.themeMode === "dark");
    const isClearGlass = (item.themeMode === "clear" || item.themeMode === "autoClear");
    const normBorder = isDarkGlass ? C.borderLightBg : (isClearGlass ? C.borderDarkBg : C.borderNormal);
    fxLayer.setBorderWidth_(isClearGlass ? 1.0 : 0.85);
    fxLayer.setBorderColor_((anySelected ? C.borderDim : normBorder).CGColor());
    cLayer.setShadowColor_(C.black.CGColor());
    cLayer.setShadowOpacity_(isDarkGlass ? 0.36 : 0.26);
    cLayer.setShadowRadius_(isDarkGlass ? 12 : 10);
    cLayer.setShadowOffset_([0, 4]);
  }
}

// ---------- Arc Slot Geometry (Concentric Around Exit Center) & Hit Testing ----------
function screenPads(S) {
  return {
    right:  Math.ceil(S * 0.66 + 12),
    bottom: Math.ceil(S * 0.66 + 24),
  };
}

function exitHitRadius() {
  return Math.max(btnSize() * 0.96, 52);
}

function computeSlots() {
  const W = device.width, H = device.height;
  const n = btnItems.length, S = btnSize(), R = radius();
  const pads = screenPads(S);

  arcCX = W - pads.right;
  arcCY = H - pads.bottom;

  if (exitItem) {
    exitItem.baseX = arcCX;
    exitItem.baseY = arcCY;
  }
  if (!n) return;

  const maxSafeR = Math.max(120, Math.min(arcCX - pads.right, arcCY - pads.bottom));
  const minSafeR = Math.max(S * 1.65, 92);
  const rOuter = Math.min(Math.max(R, minSafeR), maxSafeR);
  outerArcR = rOuter;

  const outerArcLen = rOuter * (Math.PI / 2);
  const maxOnOuter  = Math.max(5, Math.floor(outerArcLen / (S * 1.05)) + 1);

  const useDual = (layoutMode() !== "强制单弧") && (n > maxOnOuter);
  const outerCount = useDual ? Math.min(maxOnOuter, n - 2) : n;
  const innerCount = n - outerCount;
  const rInner = Math.max(minSafeR, rOuter - Math.max(S * 1.44, 78));
  ringSplitDist = useDual ? (rOuter + rInner) / 2 : 0;

  function placeRing(startIdx, count, rr, ringId) {
    for (let k = 0; k < count; k++) {
      const ang = count === 1
        ? Math.PI / 4
        : (Math.PI / 2) * (1 - k / (count - 1));
      const item = btnItems[startIdx + k];
      item.ring  = ringId;
      item.ringR = rr;
      item.ang   = ang;
      item.baseX = arcCX - rr * Math.cos(ang);
      item.baseY = arcCY - rr * Math.sin(ang);
    }
  }

  placeRing(0, outerCount, rOuter, 0);
  if (useDual && innerCount > 0) placeRing(outerCount, innerCount, rInner, 1);
}

function hitTest(locX, locY) {
  const hitR = exitHitRadius();
  const rawDist = Math.hypot(locX - arcCX, locY - arcCY);
  if (rawDist <= hitR || (locX >= arcCX - 10 && locY >= arcCY - 10)) {
    return exitItem ? EXIT_IDX : -1;
  }

  const dx = Math.max(arcCX - locX, 0);
  const dy = Math.max(arcCY - locY, 0);
  const dist = Math.hypot(dx, dy);
  const activeArr = (activeLayer === 1) ? recentItems : btnItems;
  if (dist <= Math.max(DEADZONE, hitR * 0.9) || !activeArr.length) {
    return exitItem ? EXIT_IDX : -1;
  }

  const fingerAng = Math.atan2(dy, dx);
  const useDual = (activeLayer === 0 && ringSplitDist > 0);
  const wantRing = (useDual && dist < ringSplitDist) ? 1 : 0;

  let bestIdx = -1, bestDiff = 999;
  for (let i = 0; i < activeArr.length; i++) {
    if (useDual && activeArr[i].ring !== wantRing) continue;
    const diff = Math.abs(fingerAng - activeArr[i].ang);
    if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
  }
  return bestIdx;
}

// ---------- Build Arc Buttons ----------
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
  if (isApp) {
    const img = getAppIcon(def.bundle);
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
    const img = cls("UIImage").systemImageNamed_(def.symbol);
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

  buildFxPalettes();
  const initMode = (glassStyle() === "自动自适应") ? "autoClear" : resolveStaticGlassMode();
  const initPal  = fxPalettes[initMode] || fxPalettes.normal;

  btnItems = buttons.map(b =>
    createButtonItem(b, S, capsuleCfg, initPal.normal, initPal.selected, false));

  if (showExitBtn()) {
    const exitS = Math.max(44, Math.round(S * 0.92));
    exitItem = createButtonItem(
      { id: "__exit__", symbol: "xmark", name: "退出" },
      exitS, capsuleCfg, initPal.normal, initPal.exitSel, true
    );
  }
  applyThemeToAllItems(initMode);

  computeSlots();
  syncLumaSensor();
  log("[CornerMenu] buttons(" + buttons.length + ")=" + buttons.map(b => b.id).join(",") +
      (ringSplitDist > 0 ? " [dual-ring]" : " [single-ring]") +
      (exitItem ? " +exit@(" + arcCX + "," + arcCY + ")" : ""));
}

// ---------- Layer 2: Recent 5 Unlisted Apps Overlay (Plan A) ----------
function applyDimmedLayer1Visual(item) {
  if (!item) return;
  const C = initColors();
  item.isSelected = false;
  try { item.fx.setEffect_(item.fxNormal); } catch (e) {}
  item.glowAlpha = 0.0;
  try { item.glow.setAlpha_(0.0); } catch (e) {}
  try {
    const fxLayer = item.fx.layer();
    const cLayer  = item.container.layer();
    fxLayer.setBorderWidth_(0.5);
    fxLayer.setBorderColor_(C.borderDim.CGColor());
    cLayer.setShadowColor_(C.black.CGColor());
    cLayer.setShadowOpacity_(0.08);
    cLayer.setShadowRadius_(6);
    cLayer.setShadowOffset_([0, 2]);
  } catch (e) {}
}

function clearRecentItemsNow() {
  for (const item of recentItems) {
    try { item.container.removeFromSuperview(); } catch (e) {}
  }
  recentItems = [];
  recentButtons = [];
}

function cancelExitHold() {
  holdGen++;
  const wasCharging = holdCharging;
  holdArmed = false;
  holdCharging = false;
  if (wasCharging && exitItem && menuIsOpen) {
    const anySel = (highlighted >= 0) || (highlighted === EXIT_IDX);
    applyButtonVisual(exitItem, highlighted === EXIT_IDX, anySel, true);
  }
}

function applyExitHoldChargingVisual() {
  if (!exitItem || !menuIsOpen) return;
  const C = initColors();
  try {
    const fxLayer = exitItem.fx.layer();
    const cLayer  = exitItem.container.layer();
    fxLayer.setBorderWidth_(2.2);
    fxLayer.setBorderColor_(C.borderHoldRing.CGColor());
    cLayer.setShadowColor_(C.shadowHoldRing.CGColor());
    cLayer.setShadowOpacity_(0.72);
    cLayer.setShadowRadius_(18);
    cLayer.setShadowOffset_([0, 0]);
  } catch (e) {}
  setItemMotion(exitItem, arcCX, arcCY, 1.30, 1.0, {
    mass: 0.70, stiffness: 460, damping: 20, duration: 0.16, alphaDuration: 0.12,
  });
}

function startExitHold() {
  if (!menuIsOpen || isPreviewActive || !enableRecentLayer() || !exitItem) return;
  if (highlighted !== EXIT_IDX || holdArmed) return;

  holdGen++;
  const myHoldGen = holdGen;
  const myAnimGen = animGen;
  const holdSec = recentHoldSec();
  const chargeDelay = Math.min(0.15, holdSec * 0.35);
  holdArmed = true;
  holdCharging = false;

  after(chargeDelay, () => {
    if (myHoldGen !== holdGen || myAnimGen !== animGen || !menuIsOpen || highlighted !== EXIT_IDX) return;
    holdCharging = true;
    applyExitHoldChargingVisual();
    try { if (hapticLevel() > 0 && haptics.light) haptics.light.impactOccurred(); } catch (e) {}
  });

  after(holdSec, () => {
    if (myHoldGen !== holdGen || myAnimGen !== animGen || !menuIsOpen || highlighted !== EXIT_IDX) return;
    holdArmed = false;
    holdCharging = false;
    if (activeLayer === 0) enterRecentLayer();
    else exitRecentLayer();
  });
}

function computeRecentAngles(count) {
  if (count <= 0) return [];
  if (count === 1) return [Math.PI / 4];
  if (count === 2) return [Math.PI * 0.36, Math.PI * 0.14];
  if (count === 3) return [Math.PI * 0.43, Math.PI * 0.25, Math.PI * 0.07];
  const out = [];
  for (let k = 0; k < count; k++) {
    out.push((Math.PI / 2) * (1 - k / (count - 1)));
  }
  return out;
}

function enterRecentLayer() {
  if (!win || !menuIsOpen) return;
  const list = collectRecentUnlistedApps(5);
  if (!list.length) {
    log("[CornerMenu] recent layer: no unlisted recent apps available");
    hapticSelect();
    if (exitItem) {
      try { exitItem.label.setText_("无最近"); } catch (e) {}
      const myGen = animGen;
      after(0.7, () => {
        if (myGen === animGen && exitItem) {
          try { exitItem.label.setText_("退出"); } catch (e) {}
        }
      });
      applyButtonVisual(exitItem, highlighted === EXIT_IDX, true, true);
      setItemMotion(exitItem, arcCX, arcCY, 1.18, 1.0, {
        mass: 0.72, stiffness: 420, damping: 22, duration: 0.16, alphaDuration: 0.12,
      });
    }
    return;
  }

  clearRecentItemsNow();
  activeLayer = 1;
  recentButtons = list;

  const S = btnSize();
  const animated = animStyle() !== "关闭";
  let capsuleCfg = null;
  try {
    const CC = cls("UICornerConfiguration");
    if (CC && CC.respondsToSelector_("capsuleConfiguration")) {
      capsuleCfg = CC.capsuleConfiguration();
    }
  } catch (e) {}

  if (!fxPalettes) buildFxPalettes();
  const curPal = fxPalettes[activeGlassMode] || fxPalettes.normal;
  const angles = computeRecentAngles(list.length);
  const rRecent = outerArcR;

  // Plan A: Recede & dim Layer 1 inward into a quiet dark underlay
  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    applyDimmedLayer1Visual(item);
    const pullIn = Math.min(26, item.ringR * 0.16);
    const dimR = Math.max(54, item.ringR - pullIn);
    const dimX = arcCX - dimR * Math.cos(item.ang);
    const dimY = arcCY - dimR * Math.sin(item.ang);
    setItemMotion(item, dimX, dimY, 0.74, 0.22, {
      immediate: !animated,
      spring: false,
      duration: 0.20,
      alphaDuration: 0.18,
      timing: "easeOut",
    });
  }

  // Build & pop out the 5 recent app buttons at full size on the primary outer arc
  recentItems = list.map((b, k) => {
    const item = createButtonItem(b, S, capsuleCfg, curPal.normal, curPal.selected, false);
    item.themeMode = activeGlassMode;
    item.ring  = 0;
    item.ringR = rRecent;
    item.ang   = angles[k];
    item.baseX = arcCX - rRecent * Math.cos(item.ang);
    item.baseY = arcCY - rRecent * Math.sin(item.ang);
    try { win.bringSubviewToFront_(item.container); } catch (e) {}
    return item;
  });

  if (exitItem) {
    try { win.bringSubviewToFront_(exitItem.container); } catch (e) {}
    try { exitItem.label.setText_("退出"); } catch (e) {}
    applyButtonVisual(exitItem, highlighted === EXIT_IDX, true, true);
    setItemMotion(exitItem, arcCX, arcCY, 1.18, 1.0, {
      mass: 0.72, stiffness: 420, damping: 22, duration: 0.18, alphaDuration: 0.14,
    });
  }

  const n = recentItems.length;
  for (let i = 0; i < n; i++) {
    const item = recentItems[i];
    applyButtonVisual(item, false, highlighted === EXIT_IDX, false);
    if (animated) {
      item.cx = arcCX; item.cy = arcCY; item.scale = 0.34; item.alpha = 0.0;
      item.container.setCenter_([arcCX, arcCY]);
      item.container.setTransform_([0.34, 0, 0, 0.34, 0, 0]);
      item.container.setAlpha_(0.0);
      const frac = n > 1 ? i / (n - 1) : 0;
      setItemMotion(item, item.baseX, item.baseY, 1.0, 0.98, {
        fromExact: true,
        mass: 0.72 + frac * 0.24,
        stiffness: 380,
        damping: 22,
        duration: 0.22 + frac * 0.05,
        alphaDuration: 0.14,
      });
    } else {
      setItemMotion(item, item.baseX, item.baseY, 1.0, 0.98, { immediate: true });
    }
  }

  hapticConfirm();
  log("[CornerMenu] recent layer open(" + n + "): " + list.map(a => a.bundle).join(","));
}

function exitRecentLayer() {
  if (!win || !menuIsOpen || activeLayer !== 1) return;
  activeLayer = 0;
  const animated = animStyle() !== "关闭";
  const oldRecent = recentItems.slice();
  recentItems = [];
  recentButtons = [];

  for (const item of oldRecent) {
    if (animated) {
      setItemMotion(item, arcCX, arcCY, 0.34, 0.0, {
        spring: false, duration: 0.16, alphaDuration: 0.14, timing: "easeIn",
      });
    } else {
      try { item.container.removeFromSuperview(); } catch (e) {}
    }
  }
  if (animated && oldRecent.length) {
    after(0.18, () => {
      for (const item of oldRecent) {
        try { item.container.removeFromSuperview(); } catch (e) {}
      }
    });
  }

  const anySel = (highlighted === EXIT_IDX);
  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    applyButtonVisual(item, false, anySel, true);
    setItemMotion(item, item.baseX, item.baseY, 1.0, 0.96, {
      immediate: !animated,
      mass: 0.76, stiffness: 360, damping: 23, duration: 0.22, alphaDuration: 0.16,
    });
  }
  if (exitItem) {
    applyButtonVisual(exitItem, highlighted === EXIT_IDX, anySel, true);
    setItemMotion(exitItem, arcCX, arcCY, 1.18, 1.0, {
      mass: 0.72, stiffness: 420, damping: 22, duration: 0.18, alphaDuration: 0.14,
    });
  }
  hapticOpen();
  log("[CornerMenu] recent layer closed -> back to layer 1");
}

// ---------- Menu Transitions ----------
function openMenu(isPreview) {
  if (!win || !btnItems.length) return;
  cancelExitHold();
  clearRecentItemsNow();
  activeLayer = 0;
  isPreviewActive = !!isPreview;
  animGen++;
  menuIsOpen = true;
  computeSlots();

  if (glassStyle() === "自动自适应") {
    // Reset stale luma from previous app/page before fresh on-demand sampling
    lastRegionLuma = null;
    adaptiveDecided = false;
    const det = detectMenuRegionIsLight();
    const targetMode = det.isLight ? "dark" : "autoClear";
    applyThemeToAllItems(targetMode);
    activateLumaSensorForOpen();
    log("[CornerMenu] adaptive glass: bg=" + (det.isLight ? "light" : "dark") +
        " -> " + (det.isLight ? "darkGlass" : "lightGlass") + " via " + det.via);
  } else {
    pauseAndHideLumaSensor();
  }

  win.setHidden_(false);

  const n = btnItems.length;
  const animated = animStyle() !== "关闭";

  const initialExitActive = !isPreview && !!exitItem;
  highlighted = initialExitActive ? EXIT_IDX : -1;

  for (let i = 0; i < n; i++) {
    const item = btnItems[i];
    applyButtonVisual(item, false, initialExitActive, false);

    if (animated) {
      item.cx = arcCX; item.cy = arcCY; item.scale = 0.34; item.alpha = 0.0;
      item.container.setCenter_([arcCX, arcCY]);
      item.container.setTransform_([0.34, 0, 0, 0.34, 0, 0]);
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
    try { exitItem.label.setText_("退出"); } catch (e) {}
    applyButtonVisual(exitItem, initialExitActive, initialExitActive, false);
    const targetScale = initialExitActive ? 1.18 : 0.96;
    const targetAlpha = initialExitActive ? 1.0 : 0.92;
    if (animated) {
      exitItem.cx = arcCX;
      exitItem.cy = arcCY;
      exitItem.scale = 0.36;
      exitItem.alpha = 0.0;
      exitItem.container.setCenter_([arcCX, arcCY]);
      exitItem.container.setTransform_([0.36, 0, 0, 0.36, 0, 0]);
      exitItem.container.setAlpha_(0.0);
      setItemMotion(exitItem, arcCX, arcCY, targetScale, targetAlpha, {
        fromExact: true,
        mass: 0.72,
        stiffness: 420,
        damping: 22,
        duration: 0.20,
        alphaDuration: 0.14,
      });
    } else {
      setItemMotion(exitItem, arcCX, arcCY, targetScale, targetAlpha, { immediate: true });
    }
    if (initialExitActive) startExitHold();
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

  if (newIdx === EXIT_IDX && !silent) {
    startExitHold();
  } else {
    cancelExitHold();
  }

  if (!silent && newIdx !== -1 && newIdx !== prevIdx) hapticSelect();

  const anyArcSel = newIdx >= 0;
  const exitSel   = newIdx === EXIT_IDX;
  const anySel    = anyArcSel || exitSel;

  if (activeLayer === 1) {
    for (let i = 0; i < recentItems.length; i++) {
      const item = recentItems[i];
      const isSel = (i === newIdx);
      const popDist = isSel ? 14 : 0;
      const toX = item.baseX - popDist * Math.cos(item.ang);
      const toY = item.baseY - popDist * Math.sin(item.ang);
      const toScale = isSel ? 1.26 : (anyArcSel ? 0.94 : 1.0);
      const toAlpha = isSel ? 1.0 : (anyArcSel ? 0.74 : 0.98);

      applyButtonVisual(item, isSel, anySel, true);
      setItemMotion(item, toX, toY, toScale, toAlpha, {
        mass: 0.76,
        stiffness: 430,
        damping: 24,
        duration: 0.18,
        alphaDuration: 0.14,
      });
    }
  } else {
    for (let i = 0; i < btnItems.length; i++) {
      const item = btnItems[i];
      const isSel = (i === newIdx);
      const popDist = isSel ? 14 : 0;
      const toX = item.baseX - popDist * Math.cos(item.ang);
      const toY = item.baseY - popDist * Math.sin(item.ang);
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
  }

  if (exitItem) {
    applyButtonVisual(exitItem, exitSel, anySel, true);
    const exScale = exitSel ? 1.22 : (anyArcSel ? 0.88 : 0.96);
    const exAlpha = exitSel ? 1.0 : (anyArcSel ? 0.72 : 0.92);
    setItemMotion(exitItem, arcCX, arcCY, exScale, exAlpha, {
      mass: 0.74,
      stiffness: 440,
      damping: 24,
      duration: 0.18,
      alphaDuration: 0.14,
    });
  }
}

function closeMenu(triggeredIdx) {
  cancelExitHold();
  const wasRecent = (activeLayer === 1);
  activeLayer = 0;
  isPreviewActive = false;
  menuIsOpen = false;
  pauseAndHideLumaSensor();
  if (!win) {
    clearRecentItemsNow();
    return;
  }
  animGen++;
  const gen = animGen;
  highlighted = -1;

  const closingRecent = recentItems.slice();
  recentItems = [];
  recentButtons = [];

  if (animStyle() === "关闭" || (!btnItems.length && !closingRecent.length)) {
    for (const item of closingRecent) {
      try { item.container.removeFromSuperview(); } catch (e) {}
    }
    win.setHidden_(true);
    return;
  }

  for (let i = 0; i < btnItems.length; i++) {
    const item = btnItems[i];
    if (!wasRecent && i === triggeredIdx) {
      const toX = item.baseX - 22 * Math.cos(item.ang);
      const toY = item.baseY - 22 * Math.sin(item.ang);
      setItemMotion(item, toX, toY, 1.44, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.16,
        timing: "easeOut",
      });
    } else {
      setItemMotion(item, arcCX, arcCY, 0.34, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.15,
        timing: "easeIn",
      });
    }
  }

  for (let i = 0; i < closingRecent.length; i++) {
    const item = closingRecent[i];
    if (wasRecent && i === triggeredIdx) {
      const toX = item.baseX - 22 * Math.cos(item.ang);
      const toY = item.baseY - 22 * Math.sin(item.ang);
      setItemMotion(item, toX, toY, 1.44, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.16,
        timing: "easeOut",
      });
    } else {
      setItemMotion(item, arcCX, arcCY, 0.34, 0.0, {
        spring: false,
        duration: 0.18,
        alphaDuration: 0.15,
        timing: "easeIn",
      });
    }
  }

  if (exitItem) {
    setItemMotion(exitItem, arcCX, arcCY, 0.36, 0.0, {
      spring: false,
      duration: 0.16,
      alphaDuration: 0.14,
      timing: "easeIn",
    });
  }

  after(0.20, () => {
    for (const item of closingRecent) {
      try { item.container.removeFromSuperview(); } catch (e) {}
    }
    if (gen === animGen && win) win.setHidden_(true);
  });
}

// ---------- Gesture Handler ----------
function onGesture() {
  if (!recognizer || !win) return;
  const state = recognizer.state();
  const loc = recognizer.locationInView_(null);

  if (state === 1) {
    if (!usesCustomBridge && !isPointInTriggerZone(gestureStartPoint(recognizer))) {
      try { recognizer.setEnabled_(false); recognizer.setEnabled_(true); } catch (e) {}
      return;
    }
    hapticPrepare();
    hapticOpen();
    openMenu(false);
    log("[CornerMenu] began pos=" + triggerPos() + " loc=" + JSON.stringify(loc));
  } else if (state === 2) {
    const idx = hitTest(loc[0], loc[1]);
    updateHighlight(idx, false);
  } else if (state === 3) {
    const pick = highlighted;
    if (pick === EXIT_IDX) {
      closeMenu(-1);
      log("[CornerMenu] exited via exit button");
      return;
    }
    if (activeLayer === 1) {
      const targetApp = (pick >= 0 && recentButtons[pick]) ? recentButtons[pick] : null;
      if (targetApp) hapticConfirm();
      closeMenu(targetApp ? pick : -1);
      if (targetApp) {
        log("[CornerMenu] action recent:" + targetApp.bundle);
        after(0.02, () => step("action recent:" + targetApp.bundle, () => launchApp(targetApp.bundle)));
      } else {
        log("[CornerMenu] cancelled (recent layer)");
      }
      return;
    }
    const valid = pick >= 0 && buttons[pick];
    const isRealAction = valid && buttons[pick].id !== "cancel";
    if (isRealAction) hapticConfirm();
    closeMenu(isRealAction ? pick : -1);
    if (valid) runAction(buttons[pick].id);
    else log("[CornerMenu] cancelled");
  } else if (state === 4 || state === 5) {
    closeMenu(-1);
  }
}

hook("UIViewController", "viewWillAppear:", (self, orig, animated) => {
  if (usesCustomBridge) return orig(animated);
  let mine = false;
  try { mine = target !== null && self.isEqual_(target); } catch (e) {}
  if (mine) { onGesture(); return; }
  return orig(animated);
});

// ---------- Lifecycle ----------
function configureRecognizerEdges() {
  if (!recognizer) return;
  const edges = edgesForTriggerPos();
  step("edges=" + edges + " (" + triggerPos() + ")", () => { recognizer.setEdges_(edges); });
  step("edge strip depth", () => { recognizer._setEdgeRegionSize_(EDGE_STRIP_DEPTH); });
  if (recognizer.respondsToSelector_("_setBottomEdgeRegionSize:")) {
    try { recognizer._setBottomEdgeRegionSize_(EDGE_STRIP_DEPTH); } catch (e) {}
  }
}

function cleanupPrevious() {
  animGen++;
  cancelExitHold();
  clearRecentItemsNow();
  activeLayer = 0;
  isPreviewActive = false;
  menuIsOpen = false;
  destroyManager();
  destroyLumaSensor();
  fxPalettes = null;
  if (recognizer) {
    try { recognizer.setEnabled_(false); } catch (e) {}
    try { recognizer.setDelegate_(null); } catch (e) {}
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
  usesCustomBridge = false;
  highlighted = -1;
}

function setup() {
  cleanupPrevious();
  initColors();
  loadConfig();
  lastOpenMgrPref = pref("openManager");
  isEnabled = true;
  loggedGlass = false;
  loggedAnim = false;
  log("[CornerMenu] ==== setup 0.12 ====");

  let actionSel = "viewWillAppear:";
  if (typeof newClass === "function") {
    try {
      const Bridge = newClass("CornerMenuGestureBridge", "NSObject", {
        "cm_gesture:": ["v24@0:8@16", () => { onGesture(); }],
        "gestureRecognizerShouldBegin:": ["B24@0:8@16", (self, orig, g) => shouldBeginGesture(g)],
      });
      if (Bridge) {
        target = Bridge.alloc().init();
        actionSel = "cm_gesture:";
        usesCustomBridge = true;
        log("[CornerMenu] OK custom delegate bridge");
      }
    } catch (e) {
      log("[CornerMenu] custom bridge fallback: " + e);
    }
  }
  if (!target) {
    target = step("target", () => cls("UIViewController").alloc().init());
  }

  recognizer = step("recognizer", () =>
    cls("SBScreenEdgePanGestureRecognizer").alloc()
      .initWithTarget_action_(target, actionSel));
  if (!recognizer) return;
  if (usesCustomBridge) {
    step("setDelegate", () => { recognizer.setDelegate_(target); });
  }
  configureRecognizerEdges();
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
    const sc = activeScene();
    if (sc) win.setWindowScene_(sc);
    win.setRootViewController_(cls("UIViewController").alloc().init());
  });

  initHaptics();
  buildButtons();
  openMenu(true);
  log("[CornerMenu] ==== ready 0.16: trigger=" + triggerPos() + " glass=" + glassStyle() + " hold=" + recentHoldSec() + "s apps=" + userConfig.apps.length + " ====");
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
  const curOpen = pref("openManager");
  const openTriggered = (curOpen !== lastOpenMgrPref);
  lastOpenMgrPref = curOpen;

  syncChangedBtnPrefs();
  configureRecognizerEdges();
  if (win) {
    loggedGlass = false;
    buildButtons();
    if (openTriggered) {
      openManager();
    } else {
      openMenu(true);
    }
  }
});
