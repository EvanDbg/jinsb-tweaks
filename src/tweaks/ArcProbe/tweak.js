// ArcProbe 1.4 - Read-only round 5 diagnostic for iOS 27.0.1 background luminance detection.
// Hooks nothing and mutates nothing. Probes:
//   1. Region-level GPU luma tracking (_UILumaTrackingBackdropView, MTLumaDodgePillView,
//      MTLumaDodgePillSettings, SBHomeGrabberView, MTMaterialView)
//   2. Wallpaper / Home Screen legibility (_UILegibilitySettings, SBWallpaperController,
//      PBUIWallpaperController, PBUIColorStatistics, SBHomeScreenController legibility)
//   3. Foreground FBScene settings/clientSettings (userInterfaceStyle, statusBarStyle)
//      and statusBarManager style requests

const TARGETS = [
  // --- 1. GPU real-time luminance sampling ---
  { group: "luma", name: "_UILumaTrackingBackdropView", dumpAll: true,
    selectors: ["initWithTransitionBoundaries:delegate:frame:", "backgroundLuminance",
                "backgroundLuminanceLevel", "isPaused", "setPaused:", "transitionBoundaries",
                "unpauseAfterSeedingWithLumaLevel:"],
    keywords: [] },
  { group: "luma", name: "MTLumaDodgePillView",
    selectors: ["initWithFrame:settings:", "initWithFrame:settings:graphicsQuality:",
                "style", "setStyle:", "backgroundLuminance", "backgroundLuminanceBias",
                "setBackgroundLuminanceBias:", "backgroundLumninanceObserver",
                "setBackgroundLumninanceObserver:", "resetBackgroundLuminanceHysteresis"],
    keywords: ["luma", "luminance", "background", "style", "init", "observer", "delegate", "sample", "setting", "bias", "pause", "reset"] },
  { group: "luma", name: "MTLumaDodgePillSettings",
    selectors: ["sharedInstance"],
    keywords: ["shared", "default", "bright", "dark", "luma", "min", "max", "threshold", "color", "style"] },
  { group: "luma", name: "MTLumaDodgePillDomain",
    selectors: ["rootSettings"],
    keywords: ["root", "setting", "shared"] },
  { group: "luma", name: "SBHomeGrabberView",
    selectors: ["color", "setColorBias:", "autoHides"],
    keywords: ["luma", "luminance", "pill", "color", "style", "background", "observer", "bias", "settings"] },
  { group: "luma", name: "MTMaterialView",
    selectors: [],
    keywords: ["luma", "luminance", "legibility", "recipe", "backdrop", "color", "observer"] },

  // --- 2. Wallpaper & Home Screen legibility ---
  { group: "wallpaper", name: "_UILegibilitySettings", dumpAll: true,
    selectors: ["style", "primaryColor", "secondaryColor", "shadowColor"],
    keywords: [] },
  { group: "wallpaper", name: "SBWallpaperController",
    selectors: ["sharedInstance", "legibilitySettingsForVariant:", "activeVariant",
                "averageColorForVariant:", "contrastForVariant:"],
    keywords: ["shared", "legibility", "variant", "color", "average", "contrast", "luma", "bright", "home", "statistics"] },
  { group: "wallpaper", name: "PBUIWallpaperController",
    selectors: ["sharedInstance", "legibilitySettingsForVariant:", "activeVariant"],
    keywords: ["shared", "legibility", "variant", "color", "average", "contrast", "luma", "statistics"] },
  { group: "wallpaper", name: "PBUIColorStatistics", dumpAll: true,
    selectors: ["averageColor", "averageContrast"],
    keywords: [] },
  { group: "wallpaper", name: "SBFWallpaperConfigurationManager",
    selectors: ["sharedInstance"],
    keywords: ["shared", "legibility", "color", "variant", "home"] },

  // --- 3. Foreground Scene & Status Bar appearance ---
  { group: "scene", name: "UIApplicationSceneSettings",
    selectors: ["userInterfaceStyle", "interfaceOrientation", "isForeground"],
    keywords: ["userinterface", "style", "appearance", "color", "dark", "light", "luma", "status"] },
  { group: "scene", name: "UIApplicationSceneClientSettings",
    selectors: ["statusBarStyle", "statusBarHidden", "backgroundStyle", "homeIndicatorAutoHidden"],
    keywords: ["status", "style", "background", "color", "dark", "light", "home", "indicator", "luma"] },
  { group: "scene", name: "SBWindowSceneStatusBarManager",
    selectors: ["leadingStatusBarStyleRequest", "trailingStatusBarStyleRequest", "statusBarOrientation"],
    keywords: ["style", "legibility", "color", "foreground", "dark", "light", "request"] },
];

function safeStr(v) {
  try { return String(v); } catch (e) { return "<err>"; }
}

function classNameOf(obj) {
  if (!obj) return "nil";
  try {
    if (obj.respondsToSelector_("class")) return safeStr(obj.class());
  } catch (e) {}
  return safeStr(obj).slice(0, 50);
}

function superclassNameOf(C) {
  if (!C) return "nil";
  try {
    if (C.respondsToSelector_("superclass")) return safeStr(C.superclass());
  } catch (e) {}
  return "?";
}

function methodList(objOrCls) {
  try { return String(objOrCls._shortMethodDescription()); }
  catch (e) { return ""; }
}

function parseMethods(desc, maxCount) {
  const out = [];
  if (!desc) return out;
  const lines = desc.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^([+-])\s*\([^)]+\)\s*(.+?)(?:;.*)?$/);
    if (!m) continue;
    const entry = m[1] + m[2].replace(/\([^)]+\)\s*arg\d+/g, "").replace(/\s+/g, "");
    if (entry.length > 2 && out.indexOf(entry) === -1) {
      out.push(entry);
      if (out.length >= (maxCount || 45)) return out;
    }
  }
  return out;
}

function extractKeywordHits(desc, keywords, maxHits) {
  const hits = [];
  if (!desc || !keywords || !keywords.length) return hits;
  const lines = desc.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const low = trimmed.toLowerCase();
    for (const k of keywords) {
      if (low.indexOf(k) !== -1) {
        const m = trimmed.match(/^([+-])\s*\([^)]+\)\s*(.+?)(?:;.*)?$/);
        const entry = m ? (m[1] + m[2].replace(/\([^)]+\)\s*arg\d+/g, "").replace(/\s+/g, "")) : trimmed;
        if (entry.length > 2 && hits.indexOf(entry) === -1) {
          hits.push(entry);
          if (hits.length >= (maxHits || 35)) return hits;
        }
        break;
      }
    }
  }
  return hits;
}

function probeClass(t) {
  let C = null;
  try { C = cls(t.name); } catch (e) { C = null; }
  if (!C) {
    log("[ArcProbe] MISS class", t.group, t.name);
    return { ok: 0, miss: 1 + t.selectors.length };
  }
  const desc = methodList(C);
  let ok = 1, miss = 0;
  const lines = [];
  for (const sel of t.selectors) {
    let found = desc.indexOf(sel) !== -1;
    if (!found) { try { found = !!C.instancesRespondToSelector_(sel); } catch (e) {} }
    if (!found) { try { found = !!C.respondsToSelector_(sel); } catch (e) {} }
    lines.push((found ? "  OK   " : "  MISS ") + sel);
    if (found) ok++; else miss++;
  }
  const hits = t.dumpAll ? parseMethods(desc, 50) : extractKeywordHits(desc, t.keywords, 34);
  log("[ArcProbe] OK class", t.group, t.name, "super=" + superclassNameOf(C), "methods=" + desc.length + "ch");
  for (const line of lines) log("[ArcProbe]" + line);
  if (hits.length) log("[ArcProbe]   " + (t.dumpAll ? "all:" : "hits:"), hits.join(" | "));
  return { ok, miss };
}

function fmtRect(r) {
  if (Array.isArray(r) && r.length >= 4) {
    return "[" + r.map(n => Math.round(Number(n) * 10) / 10).join(",") + "]";
  }
  return safeStr(r);
}

function probeLiveInstances() {
  log("[ArcProbe] ---- LIVE READ-ONLY CHECKS ----");
  const app = cls("UIApplication").sharedApplication();

  // 1) Existing luma / home grabber views in SpringBoard hierarchy
  for (const vName of ["MTLumaDodgePillView", "_UILumaTrackingBackdropView", "SBHomeGrabberView"]) {
    try {
      const vs = views(vName) || [];
      log("[ArcProbe] LIVE views(" + vName + ")=" + vs.length);
      for (let i = 0; i < Math.min(vs.length, 4); i++) {
        const v = vs[i];
        let info = "idx=" + i;
        try { if (v.respondsToSelector_("frame")) info += " frame=" + fmtRect(v.frame()); } catch (e) {}
        try { if (v.respondsToSelector_("alpha")) info += " alpha=" + safeStr(v.alpha()); } catch (e) {}
        try { if (v.respondsToSelector_("isHidden")) info += " hidden=" + !!v.isHidden(); } catch (e) {}
        try { if (v.respondsToSelector_("window")) info += " win=" + classNameOf(v.window()); } catch (e) {}
        for (const p of ["backgroundLuminance", "backgroundLuminanceLevel", "style", "isPaused", "color"]) {
          try {
            if (v.respondsToSelector_(p)) info += " " + p + "=" + safeStr(v.call(p));
          } catch (e) {}
        }
        log("[ArcProbe]   " + vName + " " + info);
      }
    } catch (e) { log("[ArcProbe] LIVE views(" + vName + ") ERR " + e); }
  }

  // 2) MTLumaDodgePillSettings default/shared settings check
  try {
    const Dom = cls("MTLumaDodgePillDomain");
    if (Dom && Dom.respondsToSelector_("rootSettings")) {
      const rs = Dom.rootSettings();
      log("[ArcProbe] LIVE MTLumaDodgePillDomain.rootSettings=" + classNameOf(rs));
    }
    const Set = cls("MTLumaDodgePillSettings");
    if (Set && Set.respondsToSelector_("sharedInstance")) {
      const ss = Set.sharedInstance();
      log("[ArcProbe] LIVE MTLumaDodgePillSettings.sharedInstance=" + classNameOf(ss));
    }
  } catch (e) { log("[ArcProbe] LIVE MTLumaDodgePillSettings ERR " + e); }

  // 3) Wallpaper & HomeScreen legibility
  for (const wCls of ["SBWallpaperController", "PBUIWallpaperController"]) {
    try {
      const W = cls(wCls);
      if (W && W.respondsToSelector_("sharedInstance")) {
        const wc = W.sharedInstance();
        let line = "LIVE " + wCls + "=" + classNameOf(wc);
        if (wc) {
          if (wc.respondsToSelector_("activeVariant")) line += " activeVariant=" + safeStr(wc.activeVariant());
          for (const v of [0, 1]) {
            if (wc.respondsToSelector_("legibilitySettingsForVariant:")) {
              const ls = wc.legibilitySettingsForVariant_(v);
              const st = (ls && ls.respondsToSelector_("style")) ? safeStr(ls.style()) : "nil";
              line += " leg[" + v + "].style=" + st;
            }
          }
        }
        log("[ArcProbe] " + line);
      }
    } catch (e) { log("[ArcProbe] LIVE " + wCls + " ERR " + e); }
  }

  // 4) activeDisplayWindowScene: homeScreenController, statusBarManager, lastInteractedScene, traitCollection
  let activeSc = null;
  try {
    if (app && app.respondsToSelector_("windowSceneManager")) {
      const mgr = app.windowSceneManager();
      if (mgr && mgr.respondsToSelector_("activeDisplayWindowScene")) {
        activeSc = mgr.activeDisplayWindowScene();
      }
    }
  } catch (e) {}

  if (activeSc) {
    try {
      if (activeSc.respondsToSelector_("traitCollection")) {
        const tc = activeSc.traitCollection();
        const uis = (tc && tc.respondsToSelector_("userInterfaceStyle")) ? safeStr(tc.userInterfaceStyle()) : "?";
        log("[ArcProbe] LIVE activeScene.traitCollection.userInterfaceStyle=" + uis);
      }
    } catch (e) {}

    try {
      if (activeSc.respondsToSelector_("homeScreenController")) {
        const hsc = activeSc.homeScreenController();
        let info = "LIVE hsc=" + classNameOf(hsc);
        if (hsc) {
          for (const p of ["legibilitySettings", "homeScreenViewController", "rootViewController"]) {
            try {
              if (hsc.respondsToSelector_(p)) {
                const obj = hsc.call(p);
                info += " " + p + "=" + classNameOf(obj);
                if (obj && obj.respondsToSelector_("legibilitySettings")) {
                  const ls = obj.legibilitySettings();
                  const st = (ls && ls.respondsToSelector_("style")) ? safeStr(ls.style()) : "nil";
                  info += "(leg.style=" + st + ")";
                } else if (p === "legibilitySettings" && obj && obj.respondsToSelector_("style")) {
                  info += "(style=" + safeStr(obj.style()) + ")";
                }
              }
            } catch (e) {}
          }
        }
        log("[ArcProbe] " + info);
      }
    } catch (e) { log("[ArcProbe] LIVE hsc legibility ERR " + e); }

    try {
      if (activeSc.respondsToSelector_("statusBarManager")) {
        const sbm = activeSc.statusBarManager();
        let info = "LIVE sbm=" + classNameOf(sbm);
        for (const p of ["leadingStatusBarStyleRequest", "trailingStatusBarStyleRequest"]) {
          try {
            if (sbm && sbm.respondsToSelector_(p)) {
              const req = sbm.call(p);
              info += " " + p + "=" + safeStr(req).slice(0, 70);
            }
          } catch (e) {}
        }
        log("[ArcProbe] " + info);
      }
    } catch (e) { log("[ArcProbe] LIVE sbm style ERR " + e); }

    try {
      if (activeSc.respondsToSelector_("lastInteractedScene")) {
        const lis = activeSc.lastInteractedScene();
        let info = "LIVE lastInteractedScene=" + classNameOf(lis);
        if (lis) {
          if (lis.respondsToSelector_("clientProcess")) {
            const p = lis.clientProcess();
            if (p && p.respondsToSelector_("bundleIdentifier")) info += " proc=" + safeStr(p.bundleIdentifier());
          }
          if (lis.respondsToSelector_("settings")) {
            const st = lis.settings();
            info += " settings=" + classNameOf(st);
            if (st && st.respondsToSelector_("userInterfaceStyle")) info += " uiStyle=" + safeStr(st.userInterfaceStyle());
            if (st && st.respondsToSelector_("isForeground")) info += " fg=" + !!st.isForeground();
          }
          if (lis.respondsToSelector_("clientSettings")) {
            const cs = lis.clientSettings();
            info += " clientSettings=" + classNameOf(cs);
            if (cs && cs.respondsToSelector_("statusBarStyle")) info += " sbStyle=" + safeStr(cs.statusBarStyle());
            if (cs && cs.respondsToSelector_("backgroundStyle")) info += " bgStyle=" + safeStr(cs.backgroundStyle());
            if (cs && cs.respondsToSelector_("homeIndicatorAutoHidden")) info += " hiAutoHide=" + !!cs.homeIndicatorAutoHidden();
          }
        }
        log("[ArcProbe] " + info);
      }
    } catch (e) { log("[ArcProbe] LIVE lastInteractedScene ERR " + e); }
  }

  // 5) UIScreen traitCollection & SpringBoard isShowingHomescreen
  try {
    const scr = cls("UIScreen").mainScreen();
    const tc = scr && scr.respondsToSelector_("traitCollection") ? scr.traitCollection() : null;
    const uis = tc && tc.respondsToSelector_("userInterfaceStyle") ? safeStr(tc.userInterfaceStyle()) : "?";
    const onHome = app && app.respondsToSelector_("isShowingHomescreen") ? !!app.isShowingHomescreen() : "?";
    log("[ArcProbe] LIVE UIScreen.uiStyle=" + uis + " isShowingHomescreen=" + onHome);
  } catch (e) {}
}

log("[ArcProbe] ==== start 1.4 ====", device.model, "iOS", device.system,
    device.width + "x" + device.height, "scale", device.scale, "duo", device.duo);
let totalOk = 0, totalMiss = 0;
for (const t of TARGETS) {
  const r = probeClass(t);
  totalOk += r.ok; totalMiss += r.miss;
}
probeLiveInstances();
log("[ArcProbe] ==== done 1.4 ==== ok=" + totalOk, "miss=" + totalMiss);
log("[ArcProbe] Copy every [ArcProbe] line from the end of the log and send it back.");
