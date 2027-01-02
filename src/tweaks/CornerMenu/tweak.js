// CornerMenu 0.9 - Liquid-glass corner arc menu, pure JS in SpringBoard.
// Improvements in 0.9:
//   - Native SpringBoard Liquid-Glass Button & App Manager panel (opened from arc "管理" button
//     or jinsb Settings "打开按钮排序与应用管理面板" switch):
//     1) Drag-to-reorder ALL buttons (built-in actions + dynamic custom apps) with live persistence
//     2) Searchable installed App Picker (search by Chinese/English name, Pinyin/initials, or Bundle ID)
//     3) Dynamic unlimited custom apps (add/delete freely, no fixed slot cap)
//     4) Manual force-add Bundle ID (with optional custom name & 1-tap clipboard paste)
//   - Persists configuration in SpringBoard NSUserDefaults ("com.evan.cornermenu.config.v1")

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
let loggedGlass = false, loggedAnim = false;

// Persisted user configuration: { order: string[], apps: [{bundle, name}], hidden: {id: bool} }
let userConfig = null;
let lastOpenMgrPref = null;
let lastBtnPrefs = {};

// Visual Manager panel state
let mgrWin = null, mgrCard = null, mgrTable = null, mgrHandler = null;
let mgrBackBtn = null, mgrTitleLbl = null, mgrDoneBtn = null;
let mgrMainBar = null, mgrHintLbl = null;
let mgrPickerBar = null, mgrSearchField = null;
let mgrFilterBtns = [];
let mgrManualBox = null, mgrManualId = null, mgrManualName = null, mgrManualStatus = null;
let mgrMode = "main";        // "main" | "picker" | "manual"
let mgrFilterTab = "all";    // "all" | "user" | "system"
let mgrSearchQuery = "";
let installedApps = null;    // cached installed app records
let filteredApps = [];       // filtered installed apps for picker table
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
    pillBg:          rgba(1.0, 1.0, 1.0, 0.14),
    pillBlue:        rgba(0.18, 0.56, 1.0, 0.88),
    pillActive:      rgba(0.24, 0.62, 1.0, 0.78),
    fieldBg:         rgba(1.0, 1.0, 1.0, 0.13),
    subText:         rgba(1.0, 1.0, 1.0, 0.68),
    hintText:        rgba(1.0, 1.0, 1.0, 0.58),
    greenText:       rgba(0.45, 0.95, 0.62, 1.0),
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
function regionSize()  { return Number(pref("region")) || 200; }
function triggerPos()  { return pref("triggerPos") || "右下角"; }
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

  // Merge any manual entries from jinsb "customApp" text pref
  for (const m of parseAppEntriesText(pref("customApp"))) {
    const key = m.bundle.toLowerCase();
    if (!appMap[key]) {
      appMap[key] = m;
      uniqueApps.push(m);
    } else if (m.name && !appMap[key].name) {
      appMap[key].name = m.name;
    }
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
  // Re-normalize to pull in any new manual customApp pref entries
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

function hasDynamicApp(bundleId) {
  if (!userConfig || !bundleId) return false;
  const lower = String(bundleId).toLowerCase();
  return userConfig.apps.some(a => a.bundle.toLowerCase() === lower);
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

// ---------- Installed App Discovery & Search (Name / Pinyin / Bundle ID) ----------
function toPinyinKeys(text) {
  if (!text) return { full: "", initials: "" };
  try {
    const ns = cls("NSString").stringWithString_(String(text));
    if (ns && ns.respondsToSelector_("stringByApplyingTransform:reverse:")) {
      const latin = ns.stringByApplyingTransform_reverse_("Any-Latin; Latin-ASCII", false);
      if (latin) {
        const cleaned = String(latin).toLowerCase().replace(/[^a-z0-9\s]+/g, " ").trim();
        const words = cleaned.split(/\s+/).filter(Boolean);
        return {
          full: words.join(""),
          initials: words.map(w => w[0]).join(""),
        };
      }
    }
  } catch (e) {}
  return { full: "", initials: "" };
}

function loadInstalledApps() {
  const list = [];
  const seen = {};

  function pushApp(bundleId, displayName, isSystem) {
    if (!bundleId) return;
    const bid = String(bundleId).trim();
    if (!bid || bid === "com.apple.springboard") return;
    const lower = bid.toLowerCase();
    if (seen[lower]) return;
    const name = displayName ? String(displayName).trim() : "";
    if (!name) return;
    seen[lower] = true;
    const py = toPinyinKeys(name);
    list.push({
      bundle: bid,
      name,
      isSystem: !!isSystem,
      searchHaystack: (name + " " + bid + " " + py.full + " " + py.initials).toLowerCase(),
      sortKey: (py.full || name).toLowerCase(),
    });
  }

  // 1) Primary: SBApplicationController.allApplications
  try {
    const ac = cls("SBApplicationController").sharedInstance();
    if (ac && ac.respondsToSelector_("allApplications")) {
      for (const app of toJSArray(ac.allApplications())) {
        try {
          if (app.respondsToSelector_("isInternalApplication") && app.isInternalApplication()) continue;
          const bid = app.respondsToSelector_("bundleIdentifier") ? app.bundleIdentifier() : null;
          const dn  = app.respondsToSelector_("displayName") ? app.displayName() : null;
          let isSys = bid ? String(bid).startsWith("com.apple.") : false;
          if (app.respondsToSelector_("isSystemApplication")) {
            isSys = !!app.isSystemApplication();
          }
          pushApp(bid, dn, isSys);
        } catch (e) {}
      }
    }
  } catch (e) {
    log("[CornerMenu] allApplications err: " + e);
  }

  // 2) Fallback / Supplement: LSApplicationWorkspace.allInstalledApplications
  if (list.length < 5) {
    try {
      const ws = cls("LSApplicationWorkspace").defaultWorkspace();
      if (ws && ws.respondsToSelector_("allInstalledApplications")) {
        for (const proxy of toJSArray(ws.allInstalledApplications())) {
          try {
            const bid = proxy.respondsToSelector_("applicationIdentifier")
              ? proxy.applicationIdentifier()
              : (proxy.respondsToSelector_("bundleIdentifier") ? proxy.bundleIdentifier() : null);
            const name = proxy.respondsToSelector_("localizedName") ? proxy.localizedName() : null;
            let isSys = bid ? String(bid).startsWith("com.apple.") : false;
            if (proxy.respondsToSelector_("applicationType")) {
              isSys = String(proxy.applicationType()) === "System";
            }
            pushApp(bid, name, isSys);
          } catch (e) {}
        }
      }
    } catch (e) {
      log("[CornerMenu] allInstalledApplications err: " + e);
    }
  }

  // User/Third-party apps first, then Apple System apps; alphabetical within each group
  list.sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
    return a.sortKey < b.sortKey ? -1 : (a.sortKey > b.sortKey ? 1 : 0);
  });

  installedApps = list;
  log("[CornerMenu] loaded installed apps: " + list.length);
  return list;
}

function refreshFilteredApps() {
  if (!installedApps) loadInstalledApps();
  const q = (mgrSearchQuery || "").trim().toLowerCase();
  filteredApps = installedApps.filter(app => {
    if (mgrFilterTab === "user" && app.isSystem) return false;
    if (mgrFilterTab === "system" && !app.isSystem) return false;
    if (!q) return true;
    return app.searchHaystack.indexOf(q) !== -1;
  });
}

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

// ---------- Native Visual Manager UI (Reorder + Search Picker + Manual Force-Add) ----------
function makePillBtn(frame, title, bgColor, actionSel) {
  const C = initColors();
  const b = cls("UIButton").buttonWithType_(1);
  b.setFrame_(frame);
  b.setTitle_forState_(title, 0);
  b.setTitleColor_forState_(C.white, 0);
  b.setBackgroundColor_(bgColor);
  b.layer().setCornerRadius_(frame[3] / 2);
  b.setClipsToBounds_(true);
  try { b.titleLabel().setFont_(cls("UIFont").systemFontOfSize_weight_(13, 0.23)); } catch (e) {}
  if (mgrHandler && actionSel) {
    b.addTarget_action_forControlEvents_(mgrHandler, actionSel, 64);
  }
  return b;
}

function updateFilterBtnStyles() {
  const C = initColors();
  const tabs = ["all", "user", "system"];
  for (let i = 0; i < mgrFilterBtns.length; i++) {
    mgrFilterBtns[i].setBackgroundColor_(mgrFilterTab === tabs[i] ? C.pillActive : C.pillBg);
  }
}

function setManagerMode(mode) {
  mgrMode = mode;
  if (!mgrCard) return;
  try { mgrWin.endEditing_(true); } catch (e) {}

  const CW = device.width - 28;
  const CH = device.height - 110;

  const isMain   = mode === "main";
  const isPicker = mode === "picker";
  const isManual = mode === "manual";

  mgrBackBtn.setHidden_(isMain);
  mgrMainBar.setHidden_(!isMain);
  mgrHintLbl.setHidden_(!isMain);
  mgrPickerBar.setHidden_(!isPicker);
  mgrManualBox.setHidden_(!isManual);
  mgrTable.setHidden_(isManual);

  if (isMain) {
    mgrTitleLbl.setText_("按钮排序与管理 (" + userConfig.order.length + ")");
    mgrTable.setFrame_([0, 124, CW, CH - 124]);
    mgrTable.setEditing_(true);
    mgrTable.setAllowsSelectionDuringEditing_(true);
    mgrTable.reloadData();
  } else if (isPicker) {
    mgrSearchQuery = "";
    try { mgrSearchField.setText_(""); } catch (e) {}
    mgrFilterTab = "all";
    updateFilterBtnStyles();
    if (!installedApps) loadInstalledApps();
    refreshFilteredApps();
    mgrTitleLbl.setText_("搜索添加应用 (" + filteredApps.length + ")");
    mgrTable.setFrame_([0, 146, CW, CH - 146]);
    mgrTable.setEditing_(false);
    mgrTable.reloadData();
  } else if (isManual) {
    mgrTitleLbl.setText_("手动强制添加应用");
    try { mgrManualId.setText_(""); mgrManualName.setText_(""); } catch (e) {}
    mgrManualStatus.setText_("可填写任意 Bundle ID（即使未在列表中也能强制添加）");
    mgrManualStatus.setTextColor_(initColors().subText);
  }
}

function ensureManagerHandler() {
  if (mgrHandler) return mgrHandler;
  if (typeof newClass !== "function") {
    log("[CornerMenu] manager UI requires resident mode (newClass)");
    return null;
  }
  const MgrCls = newClass("CornerMenuManagerDelegate", "NSObject", {
    "cm_close:": ["v24@0:8@16", () => closeManager(true)],
    "cm_back:": ["v24@0:8@16", () => setManagerMode("main")],
    "cm_openPicker:": ["v24@0:8@16", () => setManagerMode("picker")],
    "cm_openManual:": ["v24@0:8@16", () => setManagerMode("manual")],
    "cm_resetOrder:": ["v24@0:8@16", () => {
      userConfig.order = defaultOrder();
      userConfig = normalizeConfig(userConfig);
      saveConfig();
      if (win) buildButtons();
      hapticSelect();
      setManagerMode("main");
    }],
    "cm_filterAll:": ["v24@0:8@16", () => {
      mgrFilterTab = "all"; updateFilterBtnStyles(); refreshFilteredApps();
      mgrTitleLbl.setText_("搜索添加应用 (" + filteredApps.length + ")");
      mgrTable.reloadData();
    }],
    "cm_filterUser:": ["v24@0:8@16", () => {
      mgrFilterTab = "user"; updateFilterBtnStyles(); refreshFilteredApps();
      mgrTitleLbl.setText_("搜索添加应用 (" + filteredApps.length + ")");
      mgrTable.reloadData();
    }],
    "cm_filterSys:": ["v24@0:8@16", () => {
      mgrFilterTab = "system"; updateFilterBtnStyles(); refreshFilteredApps();
      mgrTitleLbl.setText_("搜索添加应用 (" + filteredApps.length + ")");
      mgrTable.reloadData();
    }],
    "cm_searchChanged:": ["v24@0:8@16", (self, orig, tf) => {
      try { mgrSearchQuery = String(tf.text() || ""); } catch (e) { mgrSearchQuery = ""; }
      refreshFilteredApps();
      mgrTitleLbl.setText_("搜索添加应用 (" + filteredApps.length + ")");
      mgrTable.reloadData();
    }],
    "cm_pasteBundle:": ["v24@0:8@16", () => {
      try {
        const pb = cls("UIPasteboard").generalPasteboard();
        const txt = pb ? String(pb.string() || "").trim() : "";
        if (txt) {
          mgrManualId.setText_(txt);
          mgrManualStatus.setText_("已从剪贴板填入：" + txt);
          mgrManualStatus.setTextColor_(initColors().greenText);
        } else {
          mgrManualStatus.setText_("剪贴板为空，请先复制 Bundle ID 或直接输入");
        }
      } catch (e) {
        mgrManualStatus.setText_("读取剪贴板失败: " + e);
      }
    }],
    "cm_confirmManual:": ["v24@0:8@16", () => {
      let bid = "", cname = "";
      try { bid = String(mgrManualId.text() || "").trim(); } catch (e) {}
      try { cname = String(mgrManualName.text() || "").trim(); } catch (e) {}
      if (!bid) {
        mgrManualStatus.setText_("请输入 Bundle ID（例如 com.tencent.xin）");
        return;
      }
      // Support pasting comma-separated multiple IDs into manual input too
      const entries = parseAppEntriesText(cname ? (bid + "=" + cname) : bid);
      for (const e of entries) addDynamicApp(e.bundle, e.name);
      hapticConfirm();
      setManagerMode("main");
    }],
    "textFieldShouldReturn:": ["B24@0:8@16", (self, orig, tf) => {
      try { tf.resignFirstResponder(); } catch (e) {}
      return true;
    }],
    "numberOfSectionsInTableView:": ["q24@0:8@16", () => 1],
    "tableView:numberOfRowsInSection:": ["q32@0:8@16q24", () => {
      if (mgrMode === "picker") return filteredApps.length;
      return userConfig ? userConfig.order.length : 0;
    }],
    "tableView:cellForRowAtIndexPath:": ["@32@0:8@16@24", (self, orig, tv, ip) => {
      const C = initColors();
      const row = Number(ip.row());
      const reuse = mgrMode === "picker" ? "cm_pick" : "cm_main";
      let cell = tv.dequeueReusableCellWithIdentifier_(reuse);
      if (!cell) {
        cell = cls("UITableViewCell").alloc().initWithStyle_reuseIdentifier_(3, reuse);
        cell.setBackgroundColor_(C.clear);
        cell.textLabel().setTextColor_(C.white);
        cell.textLabel().setFont_(cls("UIFont").systemFontOfSize_weight_(15, 0.23));
        cell.detailTextLabel().setTextColor_(C.subText);
        cell.detailTextLabel().setFont_(cls("UIFont").systemFontOfSize_(12));
        cell.setSelectionStyle_(1);
      }

      const iv = cell.imageView();
      if (mgrMode === "picker") {
        const app = filteredApps[row];
        if (!app) return cell;
        const added = hasDynamicApp(app.bundle);
        cell.textLabel().setText_(app.name);
        cell.detailTextLabel().setText_(app.bundle + (app.isSystem ? "  [系统]" : "  [第三方]"));
        cell.setAccessoryType_(added ? 3 : 0); // Checkmark when added
        const img = getAppIcon(app.bundle) || cls("UIImage").systemImageNamed_("app.fill");
        iv.setImage_(img);
        iv.setTintColor_(C.white);
        iv.layer().setCornerRadius_(8);
        iv.setClipsToBounds_(true);
      } else {
        const id = userConfig.order[row];
        const def = getButtonDef(id);
        if (!def) return cell;
        const vis = isButtonVisible(id);
        cell.textLabel().setText_("#" + (row + 1) + "  " + def.name);
        const subPrefix = def.bundle ? def.bundle : "内置功能";
        cell.detailTextLabel().setText_(subPrefix + (vis ? " · ✓ 显示中" : " · ○ 已隐藏"));
        cell.detailTextLabel().setTextColor_(vis ? C.greenText : C.hintText);
        cell.setAccessoryType_(0);
        if (def.bundle) {
          const img = getAppIcon(def.bundle) || cls("UIImage").systemImageNamed_("app.fill");
          iv.setImage_(img);
          iv.layer().setCornerRadius_(8);
          iv.setClipsToBounds_(true);
        } else {
          iv.setImage_(cls("UIImage").systemImageNamed_(def.symbol));
          iv.setTintColor_(C.white);
          iv.layer().setCornerRadius_(0);
        }
      }
      return cell;
    }],
    "tableView:didSelectRowAtIndexPath:": ["v32@0:8@16@24", (self, orig, tv, ip) => {
      const row = Number(ip.row());
      try { tv.deselectRowAtIndexPath_animated_(ip, true); } catch (e) {}
      if (mgrMode === "picker") {
        const app = filteredApps[row];
        if (!app) return;
        if (hasDynamicApp(app.bundle)) removeDynamicApp(app.bundle);
        else addDynamicApp(app.bundle, app.name);
        hapticSelect();
        tv.reloadData();
      } else if (mgrMode === "main") {
        const id = userConfig.order[row];
        if (!id) return;
        userConfig.hidden[id] = isButtonVisible(id); // toggle
        saveConfig();
        if (win) buildButtons();
        hapticSelect();
        tv.reloadData();
      }
    }],
    "tableView:canEditRowAtIndexPath:": ["B32@0:8@16@24", () => mgrMode === "main"],
    "tableView:canMoveRowAtIndexPath:": ["B32@0:8@16@24", () => mgrMode === "main"],
    "tableView:shouldIndentWhileEditingRowAtIndexPath:": ["B32@0:8@16@24", () => false],
    "tableView:editingStyleForRowAtIndexPath:": ["q32@0:8@16@24", (self, orig, tv, ip) => {
      if (mgrMode !== "main") return 0;
      const id = userConfig.order[Number(ip.row())];
      return (id && id.startsWith("app:")) ? 1 : 0; // Delete only for dynamic custom apps
    }],
    "tableView:commitEditingStyle:forRowAtIndexPath:": ["v40@0:8@16q24@32", (self, orig, tv, style, ip) => {
      if (mgrMode !== "main" || Number(style) !== 1) return;
      const id = userConfig.order[Number(ip.row())];
      if (id && id.startsWith("app:")) {
        removeDynamicApp(id.slice(4));
        hapticSelect();
        mgrTitleLbl.setText_("按钮排序与管理 (" + userConfig.order.length + ")");
        tv.reloadData();
      }
    }],
    "tableView:moveRowAtIndexPath:toIndexPath:": ["v40@0:8@16@24@32", (self, orig, tv, src, dst) => {
      if (mgrMode !== "main") return;
      const from = Number(src.row()), to = Number(dst.row());
      if (from === to || from < 0 || to < 0 || from >= userConfig.order.length || to >= userConfig.order.length) return;
      const [moved] = userConfig.order.splice(from, 1);
      userConfig.order.splice(to, 0, moved);
      saveConfig();
      if (win) buildButtons();
      hapticSelect();
      // Refresh index numbers (#1, #2...) cleanly on next tick
      after(0.05, () => { if (mgrTable && mgrMode === "main") mgrTable.reloadData(); });
    }],
  });
  mgrHandler = MgrCls.alloc().init();
  return mgrHandler;
}

function buildManagerWindow() {
  if (mgrWin) return true;
  if (!ensureManagerHandler()) return false;
  const C = initColors();
  const W = device.width, H = device.height;
  const CW = W - 28, CH = H - 110;

  const sc = activeScene();
  mgrWin = sc
    ? cls("UIWindow").alloc().initWithWindowScene_(sc)
    : cls("UIWindow").alloc().initWithFrame_([0, 0, W, H]);
  mgrWin.setFrame_([0, 0, W, H]);
  mgrWin.setWindowLevel_(2050);
  mgrWin.setBackgroundColor_(C.dimBackdrop);
  mgrWin.setRootViewController_(cls("UIViewController").alloc().init());

  // Glass modal card
  let cardFx = null;
  try {
    cardFx = cls("UIBlurEffect").effectWithStyle_(18); // systemMaterialDark
  } catch (e) {
    cardFx = cls("UIBlurEffect").effectWithStyle_(2);
  }
  mgrCard = cls("UIVisualEffectView").alloc().initWithEffect_(cardFx);
  mgrCard.setFrame_([14, 68, CW, CH]);
  mgrCard.layer().setCornerRadius_(24);
  mgrCard.setClipsToBounds_(true);
  mgrCard.layer().setBorderWidth_(1);
  mgrCard.layer().setBorderColor_(C.cardBorder.CGColor());
  mgrWin.addSubview_(mgrCard);

  const cv = mgrCard.contentView();

  // Header
  mgrBackBtn = makePillBtn([14, 13, 68, 30], "← 返回", C.pillBg, "cm_back:");
  cv.addSubview_(mgrBackBtn);

  mgrTitleLbl = cls("UILabel").alloc().initWithFrame_([86, 12, CW - 172, 32]);
  mgrTitleLbl.setTextAlignment_(1);
  mgrTitleLbl.setTextColor_(C.white);
  mgrTitleLbl.setFont_(cls("UIFont").systemFontOfSize_weight_(16, 0.3));
  cv.addSubview_(mgrTitleLbl);

  mgrDoneBtn = makePillBtn([CW - 76, 13, 62, 30], "完成", C.pillBlue, "cm_close:");
  cv.addSubview_(mgrDoneBtn);

  // Main View action bar
  mgrMainBar = cls("UIView").alloc().initWithFrame_([14, 56, CW - 28, 38]);
  const bw = Math.floor((CW - 28 - 16) / 3);
  mgrMainBar.addSubview_(makePillBtn([0, 2, bw, 34], "+ 搜索应用", C.pillBlue, "cm_openPicker:"));
  mgrMainBar.addSubview_(makePillBtn([bw + 8, 2, bw, 34], "手动输入ID", C.pillBg, "cm_openManual:"));
  mgrMainBar.addSubview_(makePillBtn([(bw + 8) * 2, 2, bw, 34], "重置顺序", C.pillBg, "cm_resetOrder:"));
  cv.addSubview_(mgrMainBar);

  mgrHintLbl = cls("UILabel").alloc().initWithFrame_([14, 98, CW - 28, 22]);
  mgrHintLbl.setText_("按住右侧 ≡ 拖动排序 · 点行切换显隐 · 自定义App可删除");
  mgrHintLbl.setTextAlignment_(1);
  mgrHintLbl.setFont_(cls("UIFont").systemFontOfSize_(11.5));
  mgrHintLbl.setTextColor_(C.hintText);
  cv.addSubview_(mgrHintLbl);

  // Picker View search & filter bar
  mgrPickerBar = cls("UIView").alloc().initWithFrame_([14, 56, CW - 28, 86]);
  mgrSearchField = cls("UITextField").alloc().initWithFrame_([0, 0, CW - 28, 38]);
  mgrSearchField.setBackgroundColor_(C.fieldBg);
  mgrSearchField.setTextColor_(C.white);
  mgrSearchField.setPlaceholder_("搜索应用名 / 拼音首字母 / Bundle ID...");
  mgrSearchField.setFont_(cls("UIFont").systemFontOfSize_(14));
  mgrSearchField.layer().setCornerRadius_(12);
  mgrSearchField.setClipsToBounds_(true);
  mgrSearchField.setClearButtonMode_(1);
  mgrSearchField.setReturnKeyType_(6); // Search
  mgrSearchField.setAutocorrectionType_(1);
  mgrSearchField.setAutocapitalizationType_(0);
  mgrSearchField.setLeftView_(cls("UIView").alloc().initWithFrame_([0, 0, 12, 38]));
  mgrSearchField.setLeftViewMode_(3); // Always
  mgrSearchField.setDelegate_(mgrHandler);
  mgrSearchField.addTarget_action_forControlEvents_(mgrHandler, "cm_searchChanged:", 131072);
  mgrPickerBar.addSubview_(mgrSearchField);

  const fw = Math.floor((CW - 28 - 24) / 4);
  const bAll  = makePillBtn([0, 48, fw, 32], "全部", C.pillActive, "cm_filterAll:");
  const bUser = makePillBtn([fw + 8, 48, fw, 32], "第三方", C.pillBg, "cm_filterUser:");
  const bSys  = makePillBtn([(fw + 8) * 2, 48, fw, 32], "系统", C.pillBg, "cm_filterSys:");
  const bMan  = makePillBtn([(fw + 8) * 3, 48, fw, 32], "手动输入", C.pillBg, "cm_openManual:");
  mgrFilterBtns = [bAll, bUser, bSys];
  mgrPickerBar.addSubview_(bAll);
  mgrPickerBar.addSubview_(bUser);
  mgrPickerBar.addSubview_(bSys);
  mgrPickerBar.addSubview_(bMan);
  cv.addSubview_(mgrPickerBar);

  // Manual Force-Add form
  mgrManualBox = cls("UIView").alloc().initWithFrame_([18, 66, CW - 36, CH - 80]);
  const MW = CW - 36;
  const lbl1 = cls("UILabel").alloc().initWithFrame_([0, 4, MW, 22]);
  lbl1.setText_("应用 Bundle ID（必填，可逗号填多个）");
  lbl1.setTextColor_(C.white);
  lbl1.setFont_(cls("UIFont").systemFontOfSize_weight_(13.5, 0.23));
  mgrManualBox.addSubview_(lbl1);

  mgrManualId = cls("UITextField").alloc().initWithFrame_([0, 30, MW, 42]);
  mgrManualId.setBackgroundColor_(C.fieldBg);
  mgrManualId.setTextColor_(C.white);
  mgrManualId.setPlaceholder_("例如 com.tencent.xin");
  mgrManualId.layer().setCornerRadius_(12);
  mgrManualId.setClearButtonMode_(1);
  mgrManualId.setAutocorrectionType_(1);
  mgrManualId.setAutocapitalizationType_(0);
  mgrManualId.setLeftView_(cls("UIView").alloc().initWithFrame_([0, 0, 12, 42]));
  mgrManualId.setLeftViewMode_(3);
  mgrManualId.setDelegate_(mgrHandler);
  mgrManualBox.addSubview_(mgrManualId);

  const lbl2 = cls("UILabel").alloc().initWithFrame_([0, 88, MW, 22]);
  lbl2.setText_("自定义显示名称（选填，留空自动识别）");
  lbl2.setTextColor_(C.white);
  lbl2.setFont_(cls("UIFont").systemFontOfSize_weight_(13.5, 0.23));
  mgrManualBox.addSubview_(lbl2);

  mgrManualName = cls("UITextField").alloc().initWithFrame_([0, 114, MW, 42]);
  mgrManualName.setBackgroundColor_(C.fieldBg);
  mgrManualName.setTextColor_(C.white);
  mgrManualName.setPlaceholder_("例如 微信（留空自动读取）");
  mgrManualName.layer().setCornerRadius_(12);
  mgrManualName.setClearButtonMode_(1);
  mgrManualName.setLeftView_(cls("UIView").alloc().initWithFrame_([0, 0, 12, 42]));
  mgrManualName.setLeftViewMode_(3);
  mgrManualName.setDelegate_(mgrHandler);
  mgrManualBox.addSubview_(mgrManualName);

  const hw = Math.floor((MW - 12) / 2);
  mgrManualBox.addSubview_(makePillBtn([0, 174, hw, 40], "从剪贴板粘贴", C.pillBg, "cm_pasteBundle:"));
  mgrManualBox.addSubview_(makePillBtn([hw + 12, 174, hw, 40], "强制添加", C.pillBlue, "cm_confirmManual:"));

  mgrManualStatus = cls("UILabel").alloc().initWithFrame_([0, 228, MW, 44]);
  mgrManualStatus.setNumberOfLines_(2);
  mgrManualStatus.setFont_(cls("UIFont").systemFontOfSize_(12.5));
  mgrManualStatus.setTextColor_(C.subText);
  mgrManualBox.addSubview_(mgrManualStatus);
  cv.addSubview_(mgrManualBox);

  // Shared TableView (main reorder + picker search)
  mgrTable = cls("UITableView").alloc().initWithFrame_style_([0, 124, CW, CH - 124], 0);
  mgrTable.setBackgroundColor_(C.clear);
  mgrTable.setRowHeight_(56);
  mgrTable.setDataSource_(mgrHandler);
  mgrTable.setDelegate_(mgrHandler);
  cv.addSubview_(mgrTable);

  return true;
}

function openManager() {
  if (!userConfig) loadConfig();
  if (!buildManagerWindow()) return;
  const sc = activeScene();
  if (sc) {
    try { mgrWin.setWindowScene_(sc); } catch (e) {}
  }
  installedApps = null; // refresh installed apps list on open
  setManagerMode("main");
  mgrWin.setHidden_(false);
  try { mgrWin.makeKeyAndVisible(); } catch (e) {}
  log("[CornerMenu] manager opened");
}

function closeManager(showPreview) {
  if (!mgrWin) return;
  try { mgrWin.endEditing_(true); } catch (e) {}
  try { mgrWin.resignKeyWindow(); } catch (e) {}
  try { mgrWin.setHidden_(true); } catch (e) {}
  log("[CornerMenu] manager closed");
  if (showPreview && win) {
    buildButtons();
    openMenu(true);
  }
}

function destroyManager() {
  if (mgrTable) {
    try { mgrTable.setDataSource_(null); mgrTable.setDelegate_(null); } catch (e) {}
    mgrTable = null;
  }
  if (mgrWin) {
    try { mgrWin.endEditing_(true); mgrWin.resignKeyWindow(); mgrWin.setHidden_(true); } catch (e) {}
    mgrWin = null;
  }
  mgrCard = null;
  mgrBackBtn = null; mgrTitleLbl = null; mgrDoneBtn = null;
  mgrMainBar = null; mgrHintLbl = null;
  mgrPickerBar = null; mgrSearchField = null; mgrFilterBtns = [];
  mgrManualBox = null; mgrManualId = null; mgrManualName = null; mgrManualStatus = null;
  installedApps = null; filteredApps = []; iconCache = {};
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

function goHome() {
  const app = sb();
  try {
    const UIC = cls("SBUIController");
    if (UIC) {
      const ui = (UIC.respondsToSelector_("sharedInstanceIfExists") ? UIC.sharedInstanceIfExists() : null)
        || (UIC.respondsToSelector_("sharedInstance") ? UIC.sharedInstance() : null);
      if (ui) {
        if (ui.respondsToSelector_("handleHomeButtonSinglePressUp")) {
          const ok = ui.handleHomeButtonSinglePressUp();
          log("[CornerMenu] home via SBUIController.handleHomeButtonSinglePressUp -> " + ok);
          if (ok) return;
        }
        if (ui.respondsToSelector_("clickedMenuButton")) {
          const ok = ui.clickedMenuButton();
          log("[CornerMenu] home via SBUIController.clickedMenuButton -> " + ok);
          if (ok) return;
        }
      }
    }
  } catch (e) {
    log("[CornerMenu] home SBUIController err: " + e);
  }
  try {
    const sc = activeScene();
    if (sc && sc.respondsToSelector_("switcherController")) {
      const sw = sc.switcherController();
      if (sw && sw.respondsToSelector_("dismissSwitcherNoninteractively")) {
        sw.dismissSwitcherNoninteractively();
      }
    }
  } catch (e) {}
  if (app && app.respondsToSelector_("_simulateHomeButtonPress")) {
    app._simulateHomeButtonPress();
    log("[CornerMenu] home via _simulateHomeButtonPress");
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
  try {
    const sc = activeScene();
    const sw = (sc && sc.respondsToSelector_("switcherController")) ? sc.switcherController() : null;
    if (sw) {
      const layouts = sw.respondsToSelector_("recentAppLayouts")
        ? toJSArray(sw.recentAppLayouts())
        : (sw.respondsToSelector_("appLayouts") ? toJSArray(sw.appLayouts()) : []);
      for (const lay of layouts) pushId(bundleIDFromAppLayout(lay));
    }
  } catch (e) {}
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
  let front = null;
  try {
    const fApp = sb()._accessibilityFrontMostApplication();
    if (fApp && fApp.respondsToSelector_("bundleIdentifier")) {
      front = String(fApp.bundleIdentifier() || "");
    }
  } catch (e) {}
  let pick = list[0] || null;
  if (front) {
    const alt = list.find(x => x !== front);
    if (alt) pick = alt;
  }
  log("[CornerMenu] prevapp front=" + front + " list=" + JSON.stringify(list.slice(0, 5)) + " pick=" + pick);
  if (pick) launchApp(pick);
}

function runAction(id) {
  log("[CornerMenu] action " + id);
  if (id === "cancel") return;
  if (id === "manage") {
    after(0.05, () => step("open manager", () => openManager()));
    return;
  }
  after(0.02, () => {
    step("action " + id, () => {
      if (id.startsWith("app:")) { launchApp(id.slice(4)); return; }
      switch (id) {
        case "home": goHome(); break;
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

// ---------- Liquid Glass Effects ----------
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
  if (dist <= Math.max(DEADZONE, hitR * 0.9) || !btnItems.length) {
    return exitItem ? EXIT_IDX : -1;
  }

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
  log("[CornerMenu] buttons(" + buttons.length + ")=" + buttons.map(b => b.id).join(",") +
      (ringSplitDist > 0 ? " [dual-ring]" : " [single-ring]") +
      (exitItem ? " +exit@(" + arcCX + "," + arcCY + ")" : ""));
}

// ---------- Menu Transitions ----------
function openMenu(isPreview) {
  if (!win || !btnItems.length) return;
  animGen++;
  computeSlots();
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

  const anyArcSel = newIdx >= 0;
  const exitSel   = newIdx === EXIT_IDX;
  const anySel    = anyArcSel || exitSel;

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
  if (!win) return;
  animGen++;
  const gen = animGen;
  highlighted = -1;

  if (animStyle() === "关闭" || !btnItems.length) {
    win.setHidden_(true);
    return;
  }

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
  destroyManager();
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
  log("[CornerMenu] ==== setup 0.9 ====");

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
  log("[CornerMenu] ==== ready 0.9: trigger=" + triggerPos() + " apps=" + userConfig.apps.length + " ====");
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
