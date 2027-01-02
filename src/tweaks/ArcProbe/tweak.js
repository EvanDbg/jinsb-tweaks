// ArcProbe 1.3 - Read-only round 4 diagnostic for iOS 27.0.1 Face ID SpringBoard.
// Hooks nothing and mutates nothing. Probes:
//   1. Face ID Home return paths (SBHomeButtonPressHandler, SBHomeScreenController,
//      SBAppLayout, SBMainWorkspaceTransitionRequest, SBWorkspaceApplicationSceneTransitionContext,
//      SBHomeScreenEntity, SBSwitcherController, SBMainSwitcherControllerCoordinator,
//      SBHomeHardwareButton / Actions, SBUIController, AXSpringBoardServer, SBIconController)
//   2. Status-bar tap-to-scroll-to-top verification (UIStatusBarTapAction full methods,
//      statusBarManager -> statusBarWindow/statusBar, lastInteractedScene, SpringBoard statusBar)

const TARGETS = [
  // --- 1. Home return paths (Face ID iOS 27) ---
  { group: "home", name: "SBHomeButtonPressHandler", dumpAll: true,
    selectors: [],
    keywords: [] },
  { group: "home", name: "SBHomeScreenController",
    selectors: ["presentHomeScreen", "dismissPresentedViewController", "activateHomeScreen"],
    keywords: ["home", "present", "dismiss", "activate", "return", "transition", "show", "root", "icon", "page", "workspace", "unlock", "reveal"] },
  { group: "home", name: "SBAppLayout",
    selectors: ["homeScreenAppLayout"],
    keywords: ["home", "shared", "layout", "default", "empty", "init"] },
  { group: "home", name: "SBWorkspaceEntity",
    selectors: ["entity"],
    keywords: ["entity", "home", "empty", "previous", "init", "layout"] },
  { group: "home", name: "SBHomeScreenEntity", dumpAll: true,
    selectors: ["entity"],
    keywords: [] },
  { group: "home", name: "SBEmptyWorkspaceEntity", dumpAll: true,
    selectors: ["entity"],
    keywords: [] },
  { group: "home", name: "SBMainWorkspace",
    selectors: ["sharedInstance", "createRequestWithOptions:", "executeTransitionRequest:",
                "requestTransitionWithOptions:displayConfiguration:builder:validator:",
                "requestTransitionWithBuilder:"],
    keywords: ["create", "execute", "transition", "request", "home", "switcher", "dismiss", "activate", "layout", "entity"] },
  { group: "home", name: "SBMainWorkspaceTransitionRequest",
    selectors: ["initWithDisplayConfiguration:", "setApplicationContext:", "setSource:",
                "setEventLabel:", "finalize"],
    keywords: ["init", "context", "application", "entity", "layout", "home", "source", "event", "final", "set", "modify", "switcher"] },
  { group: "home", name: "SBWorkspaceApplicationSceneTransitionContext",
    selectors: ["setEntity:forLayoutRole:", "setActivatingEntity:", "setBackground:",
                "setAnimationDisabled:"],
    keywords: ["entity", "layout", "role", "activat", "home", "set", "previous", "background", "animat", "scene"] },
  { group: "home", name: "SBSwitcherController",
    selectors: ["handleHomeButtonPress", "handleHomeButtonDoublePress",
                "activateMainSwitcherWithSource:animated:", "dismissMainSwitcherWithSource:animated:",
                "isMainSwitcherVisible", "layoutState"],
    keywords: ["home", "activate", "dismiss", "transition", "perform", "switcher", "layout", "request", "handle", "button", "gesture", "toggle", "unlock"] },
  { group: "home", name: "SBMainSwitcherControllerCoordinator",
    selectors: ["sharedInstance", "sharedInstanceIfExists"],
    keywords: ["home", "activate", "dismiss", "transition", "perform", "request", "toggle", "layout", "handle", "button"] },
  { group: "home", name: "SBHomeHardwareButton",
    selectors: ["homeButtonType", "buttonActions", "singlePressUp:", "_singlePressUp:",
                "acceleratedSinglePressUp:", "emulateHomeButtonEventsIfNeeded:",
                "performWhenMenuButtonIsUpUsingBlock:"],
    keywords: ["single", "press", "home", "button", "action", "emulate", "type", "perform", "simulate"] },
  { group: "home", name: "SBHomeHardwareButtonActions",
    selectors: ["performSinglePressUpActions", "performSinglePressUpActionsWithSourceType:",
                "performInitialButtonDownActions", "performInitialButtonUpActions",
                "performFinalButtonUpActions", "performFinalButtonUpActionsWithSourceType:",
                "performDoublePressDownActions"],
    keywords: ["single", "press", "perform", "action", "home", "up", "down", "source", "double"] },
  { group: "home", name: "SBUIController",
    selectors: ["sharedInstance", "sharedInstanceIfExists",
                "handleHomeButtonSinglePressUp", "handleHomeButtonSinglePressUpForWindowScene:",
                "clickedMenuButton"],
    keywords: ["home", "menu", "single", "press", "dismiss", "activate", "workspace", "scene"] },
  { group: "home", name: "AXSpringBoardServer",
    selectors: ["server", "goHome", "pressHomeButton", "activateSiri", "toggleAppSwitcher"],
    keywords: ["server", "shared", "home", "press", "button", "switcher", "action", "perform", "system", "unlock", "scroll"] },
  { group: "home", name: "SBIconController",
    selectors: ["sharedInstance", "sharedInstanceIfExists"],
    keywords: ["home", "root", "dismiss", "scroll", "page", "present", "activate", "return", "today", "library"] },
  { group: "home", name: "SBSystemActionExecutor",
    selectors: [],
    keywords: ["home", "action", "execute", "perform", "shared", "init"] },

  // --- 2. Status bar scroll-to-top verification ---
  { group: "scrolltop", name: "UIStatusBarTapAction", dumpAll: true,
    selectors: ["initWithType:xPosition:", "type", "xPosition", "UIActionType"],
    keywords: [] },
  { group: "scrolltop", name: "UIStatusBarWindow",
    selectors: ["statusBar", "touchesEnded:withEvent:"],
    keywords: ["tap", "touch", "scroll", "status", "action", "handle", "event", "hit"] },
  { group: "scrolltop", name: "UIStatusBar_Modern",
    selectors: [],
    keywords: ["tap", "touch", "scroll", "status", "action", "handle", "event"] },
  { group: "scrolltop", name: "_UIStatusBar",
    selectors: [],
    keywords: ["tap", "touch", "scroll", "status", "action", "handle", "event"] },
  { group: "scrolltop", name: "SpringBoard",
    selectors: ["homeButtonPressHandler", "homeHardwareButton", "mainWorkspace",
                "_application:statusBarTouchesEnded:", "_simulateHomeButtonPress"],
    keywords: ["statusbar", "scroll", "homebutton", "homescreen", "presshandler"] },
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
  const hits = t.dumpAll ? parseMethods(desc, 50) : extractKeywordHits(desc, t.keywords, 36);
  log("[ArcProbe] OK class", t.group, t.name, "super=" + superclassNameOf(C), "methods=" + desc.length + "ch");
  for (const line of lines) log("[ArcProbe]" + line);
  if (hits.length) log("[ArcProbe]   " + (t.dumpAll ? "all:" : "hits:"), hits.join(" | "));
  return { ok, miss };
}

function probeLiveInstances() {
  log("[ArcProbe] ---- LIVE READ-ONLY CHECKS ----");
  const app = cls("UIApplication").sharedApplication();

  // 1) SpringBoard homeButtonPressHandler & homeHardwareButton & mainWorkspace
  try {
    if (app && app.respondsToSelector_("homeButtonPressHandler")) {
      const h = app.homeButtonPressHandler();
      log("[ArcProbe] LIVE sb.homeButtonPressHandler=" + classNameOf(h));
      if (h) log("[ArcProbe] LIVE homeButtonPressHandler all:", parseMethods(methodList(h), 40).join(" | "));
    } else {
      log("[ArcProbe] LIVE sb.homeButtonPressHandler: selector missing");
    }
  } catch (e) { log("[ArcProbe] LIVE homeButtonPressHandler ERR " + e); }

  try {
    if (app && app.respondsToSelector_("homeHardwareButton")) {
      const hb = app.homeHardwareButton();
      let hbType = "?";
      if (hb && hb.respondsToSelector_("homeButtonType")) hbType = safeStr(hb.homeButtonType());
      log("[ArcProbe] LIVE sb.homeHardwareButton=" + classNameOf(hb) + " homeButtonType=" + hbType);
      if (hb && hb.respondsToSelector_("buttonActions")) {
        const ba = hb.buttonActions();
        log("[ArcProbe] LIVE hb.buttonActions=" + classNameOf(ba));
        if (ba) log("[ArcProbe] LIVE ba hits:", extractKeywordHits(methodList(ba), ["single", "press", "home", "perform", "action"], 30).join(" | "));
      }
    }
  } catch (e) { log("[ArcProbe] LIVE homeHardwareButton ERR " + e); }

  try {
    let mw = null;
    if (app && app.respondsToSelector_("mainWorkspace")) mw = app.mainWorkspace();
    if (!mw) {
      const MW = cls("SBMainWorkspace");
      if (MW && MW.respondsToSelector_("sharedInstance")) mw = MW.sharedInstance();
    }
    log("[ArcProbe] LIVE mainWorkspace=" + classNameOf(mw));
    if (mw) {
      const checks = ["createRequestWithOptions:", "executeTransitionRequest:",
                      "currentTransaction", "transientOverlayPresentationManager"];
      const res = checks.map(s => s + "=" + (mw.respondsToSelector_(s) ? "Y" : "N"));
      log("[ArcProbe] LIVE mainWorkspace sels: " + res.join(" "));
    }
  } catch (e) { log("[ArcProbe] LIVE mainWorkspace ERR " + e); }

  // 2) SBAppLayout +homeScreenAppLayout & SBHomeScreenEntity
  try {
    const AL = cls("SBAppLayout");
    if (AL && AL.respondsToSelector_("homeScreenAppLayout")) {
      const hsl = AL.homeScreenAppLayout();
      log("[ArcProbe] LIVE SBAppLayout.homeScreenAppLayout=" + classNameOf(hsl) + " desc=" + safeStr(hsl).slice(0, 80));
    } else {
      log("[ArcProbe] LIVE SBAppLayout.homeScreenAppLayout: missing");
    }
  } catch (e) { log("[ArcProbe] LIVE homeScreenAppLayout ERR " + e); }

  try {
    const HSE = cls("SBHomeScreenEntity");
    if (HSE) {
      const hasEntity = HSE.respondsToSelector_("entity");
      const ent = hasEntity ? HSE.entity() : null;
      log("[ArcProbe] LIVE SBHomeScreenEntity +entity=" + hasEntity + " -> " + classNameOf(ent));
    }
  } catch (e) { log("[ArcProbe] LIVE SBHomeScreenEntity ERR " + e); }

  // 3) SBUIController & AXSpringBoardServer & SBIconController live singletons
  try {
    const UIC = cls("SBUIController");
    if (UIC) {
      let ui = null;
      if (UIC.respondsToSelector_("sharedInstanceIfExists")) ui = UIC.sharedInstanceIfExists();
      else if (UIC.respondsToSelector_("sharedInstance")) ui = UIC.sharedInstance();
      log("[ArcProbe] LIVE SBUIController=" + classNameOf(ui));
      if (ui) {
        log("[ArcProbe] LIVE SBUIController home hits:",
            extractKeywordHits(methodList(ui), ["home", "menu", "single", "press", "dismiss"], 25).join(" | "));
      }
    }
  } catch (e) { log("[ArcProbe] LIVE SBUIController ERR " + e); }

  try {
    const AX = cls("AXSpringBoardServer");
    if (AX && AX.respondsToSelector_("server")) {
      const srv = AX.server();
      log("[ArcProbe] LIVE AXSpringBoardServer.server=" + classNameOf(srv));
      if (srv) {
        log("[ArcProbe] LIVE AX server hits:",
            extractKeywordHits(methodList(srv), ["home", "press", "button", "switcher", "scroll", "action", "go"], 25).join(" | "));
      }
    }
  } catch (e) { log("[ArcProbe] LIVE AXSpringBoardServer ERR " + e); }

  // 4) activeDisplayWindowScene: homeScreenController, switcherController, statusBarManager, lastInteractedScene
  let activeSc = null;
  try {
    if (app && app.respondsToSelector_("windowSceneManager")) {
      const mgr = app.windowSceneManager();
      if (mgr && mgr.respondsToSelector_("activeDisplayWindowScene")) {
        activeSc = mgr.activeDisplayWindowScene();
        log("[ArcProbe] LIVE activeDisplayWindowScene=" + classNameOf(activeSc));
      }
    }
  } catch (e) { log("[ArcProbe] LIVE activeDisplayWindowScene ERR " + e); }

  if (activeSc) {
    try {
      if (activeSc.respondsToSelector_("homeScreenController")) {
        const hsc = activeSc.homeScreenController();
        log("[ArcProbe] LIVE scene.homeScreenController=" + classNameOf(hsc));
        if (hsc) {
          log("[ArcProbe] LIVE hsc hits:",
              extractKeywordHits(methodList(hsc), ["home", "present", "dismiss", "activate", "return", "transition", "show", "root", "icon", "page", "workspace"], 30).join(" | "));
        }
      }
    } catch (e) { log("[ArcProbe] LIVE homeScreenController ERR " + e); }

    try {
      if (activeSc.respondsToSelector_("switcherController")) {
        const sw = activeSc.switcherController();
        let vis = "?";
        if (sw && sw.respondsToSelector_("isMainSwitcherVisible")) vis = safeStr(sw.isMainSwitcherVisible());
        let ls = null;
        if (sw && sw.respondsToSelector_("layoutState")) ls = sw.layoutState();
        log("[ArcProbe] LIVE scene.switcherController=" + classNameOf(sw) + " visible=" + vis + " layoutState=" + classNameOf(ls));
        if (sw) {
          log("[ArcProbe] LIVE sw home/transition hits:",
              extractKeywordHits(methodList(sw), ["home", "activate", "dismiss", "transition", "perform", "handle", "button", "request", "toggle", "layout"], 30).join(" | "));
        }
      }
    } catch (e) { log("[ArcProbe] LIVE switcherController ERR " + e); }

    try {
      if (activeSc.respondsToSelector_("statusBarManager")) {
        const sbm = activeSc.statusBarManager();
        log("[ArcProbe] LIVE scene.statusBarManager=" + classNameOf(sbm));
        if (sbm) {
          log("[ArcProbe] LIVE sbm hits:",
              extractKeywordHits(methodList(sbm), ["tap", "touch", "scroll", "status", "window", "bar", "handle", "action"], 25).join(" | "));
          for (const prop of ["statusBarWindow", "statusBar", "reusePool", "assertionManager"]) {
            try {
              if (sbm.respondsToSelector_(prop)) {
                const v = sbm.call(prop);
                log("[ArcProbe] LIVE sbm." + prop + " -> " + classNameOf(v));
              }
            } catch (e) {}
          }
        }
      }
    } catch (e) { log("[ArcProbe] LIVE statusBarManager ERR " + e); }

    try {
      if (activeSc.respondsToSelector_("lastInteractedScene")) {
        const lis = activeSc.lastInteractedScene();
        let sid = "?", act = "?", fg = "?", proc = "?";
        if (lis) {
          if (lis.respondsToSelector_("identifier")) sid = safeStr(lis.identifier());
          if (lis.respondsToSelector_("isActive")) act = safeStr(!!lis.isActive());
          if (lis.respondsToSelector_("clientProcess")) {
            const p = lis.clientProcess();
            if (p && p.respondsToSelector_("bundleIdentifier")) proc = safeStr(p.bundleIdentifier());
          }
          if (lis.respondsToSelector_("settings")) {
            const st = lis.settings();
            if (st && st.respondsToSelector_("isForeground")) fg = safeStr(!!st.isForeground());
          }
        }
        const canSend = lis ? !!lis.respondsToSelector_("sendActions:") : false;
        const canSafeSend = lis ? !!lis.respondsToSelector_("pui_safelySendActions:outError:") : false;
        log("[ArcProbe] LIVE lastInteractedScene=" + classNameOf(lis) +
            " id=" + sid + " proc=" + proc + " active=" + act + " fg=" + fg +
            " sendActions=" + canSend + " puiSafeSend=" + canSafeSend);
      }
    } catch (e) { log("[ArcProbe] LIVE lastInteractedScene ERR " + e); }
  }
}

log("[ArcProbe] ==== start 1.3 ====", device.model, "iOS", device.system,
    device.width + "x" + device.height, "scale", device.scale, "duo", device.duo);
let totalOk = 0, totalMiss = 0;
for (const t of TARGETS) {
  const r = probeClass(t);
  totalOk += r.ok; totalMiss += r.miss;
}
probeLiveInstances();
log("[ArcProbe] ==== done 1.3 ==== ok=" + totalOk, "miss=" + totalMiss);
log("[ArcProbe] Copy every [ArcProbe] line from the end of the log and send it back.");
