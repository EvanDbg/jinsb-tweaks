// ArcProbe 1.2 - Read-only round 3 diagnostic for iOS 27.0.1 SpringBoard.
// Hooks nothing and mutates nothing. Probes:
//   1. Status-bar tap-to-scroll-to-top (UIStatusBarTapAction, FBSceneManager, SBStatusBarTapManager)
//   2. activeDisplayWindowScene controllers (CC, NC, Switcher, HomeScreen, StatusBar)
//   3. Home screen return paths (SBUIController, SBMainWorkspace, SBHomeHardwareButton)
//   4. Control Center & Notification Center live instances & selectors
//   5. PrevApp data sources (recentlyUsedBundleIDs, frontmost app, switcher recentAppLayouts)

const TARGETS = [
  // --- 1. Status bar scroll-to-top ---
  { group: "scrolltop", name: "UIStatusBarTapAction",
    selectors: ["initWithType:xPosition:", "initWithType:", "type", "xPosition"],
    keywords: ["init", "type", "position", "tap", "status", "action"] },
  { group: "scrolltop", name: "FBSceneManager",
    selectors: ["sharedInstance", "scenes", "scenesPassingTest:", "sceneWithIdentifier:"],
    keywords: ["shared", "scene", "foreground", "active", "external", "all"] },
  { group: "scrolltop", name: "FBScene",
    selectors: ["sendActions:", "identifier", "clientProcess", "isActive", "settings"],
    keywords: ["sendaction", "action", "client", "foreground", "active", "bundle"] },
  { group: "scrolltop", name: "SBStatusBarTapManager",
    selectors: ["sharedInstance"],
    keywords: ["tap", "scroll", "status", "handle", "action", "shared", "scene"] },
  { group: "scrolltop", name: "SBWindowSceneStatusBarManager",
    selectors: [],
    keywords: ["tap", "scroll", "status", "handle", "action", "manager"] },
  { group: "scrolltop", name: "UIStatusBarServer",
    selectors: ["postStatusBarTapEvent"],
    keywords: ["tap", "scroll", "post", "status"] },

  // --- 2. Home return paths ---
  { group: "home", name: "SBUIController",
    selectors: ["sharedInstance", "sharedInstanceIfExists",
                "handleHomeButtonSinglePressUp", "clickedMenuButton"],
    keywords: ["home", "menu", "singlepress", "activate", "dismiss", "workspace"] },
  { group: "home", name: "SBMainWorkspace",
    selectors: ["sharedInstance", "currentTransaction"],
    keywords: ["home", "switcher", "dismiss", "transition", "request", "activate", "launcher"] },
  { group: "home", name: "SBHomeHardwareButton",
    selectors: [],
    keywords: ["singlepress", "home", "perform", "action", "simulate", "shared"] },
  { group: "home", name: "SBHomeHardwareButtonActions",
    selectors: [],
    keywords: ["singlepress", "home", "perform", "action"] },
  { group: "home", name: "SpringBoard",
    selectors: ["_simulateHomeButtonPress", "controlCenterController",
                "windowSceneManager", "_accessibilityFrontMostApplication"],
    keywords: ["home", "controlcenter", "coversheet", "frontmost", "statusbar", "workspace"] },

  // --- 3. Control Center & Notification Center ---
  { group: "cc_nc", name: "SBControlCenterController",
    selectors: ["sharedInstance", "sharedInstanceIfExists", "currentInstance",
                "presentAnimated:", "presentAnimated:completion:", "dismissAnimated:", "isVisible"],
    keywords: ["shared", "instance", "present", "dismiss", "toggle", "visible", "window", "scene"] },
  { group: "cc_nc", name: "SBCoverSheetPresentationManager",
    selectors: ["sharedInstance", "isPresented",
                "setCoverSheetPresented:animated:withCompletion:",
                "setCoverSheetPresented:animated:options:withCompletion:",
                "setCoverSheetPresented:animated:"],
    keywords: ["shared", "present", "dismiss", "coversheet", "notification", "toggle", "reveal"] },
  { group: "cc_nc", name: "SBMainDisplaySceneManager",
    selectors: ["sharedInstance"],
    keywords: ["foreground", "scene", "active", "application", "shared"] },
  { group: "cc_nc", name: "SBMainSwitcherControllerCoordinator",
    selectors: ["sharedInstance", "sharedInstanceIfExists"],
    keywords: ["shared", "recent", "layout", "toggle", "dismiss", "home", "activate"] },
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

function methodList(objOrCls) {
  try { return String(objOrCls._shortMethodDescription()); }
  catch (e) { return ""; }
}

function extractKeywordHits(desc, keywords, maxHits) {
  const hits = [];
  if (!desc || !keywords.length) return hits;
  const lines = desc.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const low = trimmed.toLowerCase();
    for (const k of keywords) {
      if (low.indexOf(k) !== -1) {
        // Extract compact selector or full short line
        const m = trimmed.match(/^[+-]\s*\([^)]+\)\s*(.+?)(?:;.*)?$/);
        const entry = m ? (trimmed[0] + m[1].replace(/\([^)]+\)\s*arg\d+/g, "").replace(/\s+/g, "")) : trimmed;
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

function toJSArray(col) {
  if (!col) return [];
  if (Array.isArray(col)) return col;
  try { if (col.respondsToSelector_("array")) { const a = col.array(); if (Array.isArray(a)) return a; } } catch (e) {}
  try { if (col.respondsToSelector_("allObjects")) { const a = col.allObjects(); if (Array.isArray(a)) return a; } } catch (e) {}
  try {
    if (col.respondsToSelector_("count") && col.respondsToSelector_("objectAtIndex:")) {
      const n = Number(col.count()), out = [];
      for (let i = 0; i < Math.min(n, 50); i++) out.push(col.objectAtIndex_(i));
      return out;
    }
  } catch (e) {}
  return [];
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
  const hits = extractKeywordHits(desc, t.keywords, 32);
  let viewCount = -1;
  try { viewCount = views(t.name).length; } catch (e) {}
  log("[ArcProbe] OK class", t.group, t.name, "views=" + viewCount, "methods=" + desc.length + "ch");
  for (const line of lines) log("[ArcProbe]" + line);
  if (hits.length) log("[ArcProbe]   hits:", hits.join(" | "));
  return { ok, miss };
}

function probeLiveInstances() {
  log("[ArcProbe] ---- LIVE READ-ONLY CHECKS ----");
  const app = cls("UIApplication").sharedApplication();

  // 1) activeDisplayWindowScene inspection
  let activeSc = null;
  try {
    if (app && app.respondsToSelector_("windowSceneManager")) {
      const mgr = app.windowSceneManager();
      log("[ArcProbe] LIVE windowSceneManager=" + classNameOf(mgr));
      if (mgr && mgr.respondsToSelector_("activeDisplayWindowScene")) {
        activeSc = mgr.activeDisplayWindowScene();
        log("[ArcProbe] LIVE activeDisplayWindowScene=" + classNameOf(activeSc));
        if (activeSc) {
          const hits = extractKeywordHits(methodList(activeSc),
            ["controlcenter", "coversheet", "switcher", "homescreen", "statusbar", "assistant", "home", "scene"], 35);
          log("[ArcProbe] LIVE scene hits:", hits.join(" | "));
          for (const prop of ["controlCenterController", "coverSheetPresentationManager",
                              "switcherController", "statusBarManager", "homeScreenController",
                              "sceneManager"]) {
            try {
              if (activeSc.respondsToSelector_(prop)) {
                const v = activeSc.call(prop);
                log("[ArcProbe] LIVE scene." + prop + " -> " + classNameOf(v));
              }
            } catch (e) { log("[ArcProbe] LIVE scene." + prop + " ERR " + e); }
          }
        }
      }
    }
  } catch (e) { log("[ArcProbe] LIVE windowSceneManager ERR " + e); }

  // 2) FBSceneManager active foreground app scenes (for UIStatusBarTapAction -> sendActions:)
  try {
    const FSM = cls("FBSceneManager");
    if (FSM && FSM.respondsToSelector_("sharedInstance")) {
      const sm = FSM.sharedInstance();
      log("[ArcProbe] LIVE FBSceneManager=" + classNameOf(sm));
      let scenes = [];
      if (sm && sm.respondsToSelector_("scenes")) {
        const raw = sm.scenes();
        log("[ArcProbe] LIVE sm.scenes type=" + classNameOf(raw));
        scenes = toJSArray(raw);
      } else if (sm) {
        log("[ArcProbe] LIVE sm hits:", extractKeywordHits(methodList(sm), ["scene", "all", "foreground"], 20).join(" | "));
      }
      log("[ArcProbe] LIVE FBScene count=" + scenes.length);
      let shown = 0;
      for (const s of scenes) {
        if (shown >= 8) break;
        try {
          const sid = s.respondsToSelector_("identifier") ? safeStr(s.identifier()) : "?";
          const act = s.respondsToSelector_("isActive") ? !!s.isActive() : "?";
          const canSend = s.respondsToSelector_("sendActions:");
          let proc = "";
          if (s.respondsToSelector_("clientProcess")) {
            const p = s.clientProcess();
            if (p && p.respondsToSelector_("bundleIdentifier")) proc = safeStr(p.bundleIdentifier());
          }
          let fg = "?";
          if (s.respondsToSelector_("settings")) {
            const st = s.settings();
            if (st && st.respondsToSelector_("isForeground")) fg = !!st.isForeground();
          }
          // Prefer logging foreground or app scenes first
          if (fg === true || shown < 4) {
            log("[ArcProbe] LIVE scene[" + shown + "] id=" + sid + " proc=" + proc +
                " active=" + act + " fg=" + fg + " sendActions=" + canSend);
            shown++;
          }
        } catch (e) {}
      }
    }
  } catch (e) { log("[ArcProbe] LIVE FBSceneManager ERR " + e); }

  // 3) Frontmost app + recentlyUsedBundleIDs + switcher recentAppLayouts
  try {
    if (app && app.respondsToSelector_("_accessibilityFrontMostApplication")) {
      const f = app._accessibilityFrontMostApplication();
      const fbid = (f && f.respondsToSelector_("bundleIdentifier")) ? safeStr(f.bundleIdentifier()) : "nil";
      log("[ArcProbe] LIVE frontMostApp=" + classNameOf(f) + " bid=" + fbid);
    }
  } catch (e) { log("[ArcProbe] LIVE frontMostApp ERR " + e); }

  try {
    const AC = cls("SBApplicationController");
    if (AC && AC.respondsToSelector_("sharedInstance")) {
      const ac = AC.sharedInstance();
      if (ac && ac.respondsToSelector_("recentlyUsedBundleIDs")) {
        const raw = ac.recentlyUsedBundleIDs();
        const arr = toJSArray(raw);
        log("[ArcProbe] LIVE recentlyUsedBundleIDs type=" + classNameOf(raw) +
            " isArray=" + Array.isArray(raw) + " len=" + arr.length +
            " top5=" + JSON.stringify(arr.slice(0, 5).map(safeStr)));
      }
    }
  } catch (e) { log("[ArcProbe] LIVE recentlyUsedBundleIDs ERR " + e); }

  try {
    if (activeSc && activeSc.respondsToSelector_("switcherController")) {
      const sw = activeSc.switcherController();
      if (sw) {
        log("[ArcProbe] LIVE switcherController hits:", extractKeywordHits(methodList(sw), ["recent", "layout", "home", "dismiss", "activate"], 20).join(" | "));
        for (const m of ["recentAppLayouts", "appLayouts"]) {
          if (sw.respondsToSelector_(m)) {
            const raw = sw.call(m);
            const arr = toJSArray(raw);
            const bids = arr.slice(0, 5).map(lay => {
              try {
                if (lay.respondsToSelector_("allItems")) {
                  const its = toJSArray(lay.allItems());
                  if (its.length && its[0].respondsToSelector_("bundleIdentifier")) return safeStr(its[0].bundleIdentifier());
                }
              } catch (e) {}
              return "?";
            });
            log("[ArcProbe] LIVE sw." + m + " type=" + classNameOf(raw) + " len=" + arr.length + " top5=" + JSON.stringify(bids));
          }
        }
      }
    }
  } catch (e) { log("[ArcProbe] LIVE switcherController ERR " + e); }

  // 4) SBControlCenterController responder / window discovery (read-only)
  try {
    for (const vName of ["SBControlCenterWindow", "CCUIModularControlCenterOverlayViewController", "CCUIContentModuleContainerView"]) {
      const vs = views(vName);
      if (vs && vs.length) log("[ArcProbe] LIVE views(" + vName + ")=" + vs.length);
    }
    const CC = cls("SBControlCenterController");
    if (CC) {
      for (const m of ["sharedInstance", "sharedInstanceIfExists", "currentInstance"]) {
        if (CC.respondsToSelector_(m)) {
          log("[ArcProbe] LIVE CC." + m + " -> " + classNameOf(CC.call(m)));
        }
      }
    }
    const PM = cls("SBCoverSheetPresentationManager");
    if (PM && PM.respondsToSelector_("sharedInstance")) {
      const pm = PM.sharedInstance();
      const pres = (pm && pm.respondsToSelector_("isPresented")) ? !!pm.isPresented() : "?";
      log("[ArcProbe] LIVE CoverSheetPM=" + classNameOf(pm) + " isPresented=" + pres);
    }
  } catch (e) { log("[ArcProbe] LIVE cc_nc ERR " + e); }
}

log("[ArcProbe] ==== start 1.2 ====", device.model, "iOS", device.system,
    device.width + "x" + device.height, "scale", device.scale, "duo", device.duo);
let totalOk = 0, totalMiss = 0;
for (const t of TARGETS) {
  const r = probeClass(t);
  totalOk += r.ok; totalMiss += r.miss;
}
probeLiveInstances();
log("[ArcProbe] ==== done 1.2 ==== ok=" + totalOk, "miss=" + totalMiss);
log("[ArcProbe] Copy every [ArcProbe] line from the log and send it back.");
