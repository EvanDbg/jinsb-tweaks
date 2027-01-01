// ArcProbe round 2 - read-only probe for an Arc-like corner menu on jinsb.
// It hooks nothing and changes nothing: it only asks SpringBoard which
// classes/methods from the iOS 13 era still exist on this iOS version,
// and writes the answer to the jinsb log with an [ArcProbe] prefix.

const TARGETS = [
  // --- round 2: fill the gaps from round 1 ---
  // gesture manager instance access + new registration API
  { group: "gesture2", name: "SBSystemGestureManager",
    selectors: ["addGestureRecognizer:", "removeGestureRecognizer:",
                "systemGestureManager", "windowForSystemGestures",
                "gestureRecognizerOfType:", "_initWithDisplayIdentity:"],
    keywords: ["shared", "manager", "instance", "display"] },
  { group: "gesture2", name: "_UISystemGestureManager",
    selectors: ["addGestureRecognizer:", "sharedInstance"],
    keywords: ["shared", "gesture"] },
  { group: "gesture2", name: "SpringBoard",
    selectors: ["systemGestureManager", "_systemGestureManager",
                "ringerSwitchState", "isLocked"],
    keywords: ["siri", "assistant", "voice", "ringer"] },

  // app switcher: SBMainSwitcherViewController is gone, find its successor
  { group: "switcher", name: "SBFluidSwitcherViewController",
    selectors: ["toggleSwitcherNoninteractivelyWithSource:",
                "appLayouts", "recentAppLayouts"],
    keywords: ["toggle", "present", "dismiss", "layout", "shared"] },
  { group: "switcher", name: "SBAppSwitcherViewController",
    selectors: [], keywords: ["toggle", "present", "layout"] },
  { group: "switcher", name: "SBSwitcherViewController",
    selectors: [], keywords: ["toggle", "present", "layout"] },
  { group: "switcher", name: "SBFluidSwitcherItemContainer",
    selectors: [], keywords: ["layout"] },
  { group: "switcher", name: "SBMainSwitcherCoordinator",
    selectors: [], keywords: ["toggle", "present", "shared"] },
  { group: "switcher", name: "SBSwitcherCoordinator",
    selectors: [], keywords: ["toggle", "present", "shared"] },

  // control center singleton access
  { group: "cc", name: "SBControlCenterController",
    selectors: ["sharedInstanceIfExists", "currentInstance"],
    keywords: ["shared", "instance", "current", "manager"] },

  // Siri activation
  { group: "siri", name: "SBAssistantController",
    selectors: [], keywords: ["siri", "activate", "present", "start", "shared"] },
  { group: "siri", name: "AFUISiriViewController",
    selectors: [], keywords: ["siri", "activate"] },
  { group: "siri", name: "SBVoiceControlController",
    selectors: [], keywords: ["voice", "activate", "shared"] },
  { group: "siri", name: "SiriPresentationController",
    selectors: [], keywords: ["siri", "present"] },

  // ringer / silent switch
  { group: "ringer", name: "SBRingerControl",
    selectors: [], keywords: ["ringer", "silent", "mute", "state"] },

  // app launch + icon image + previous app
  { group: "app2", name: "UIImage",
    selectors: ["_applicationIconImageForBundleIdentifier:format:scale:"],
    keywords: ["applicationIcon", "iconImage"] },
  { group: "app2", name: "SBHIconImageCache",
    selectors: [], keywords: ["icon", "image", "cache", "shared"] },
  { group: "app2", name: "SBApplication",
    selectors: [], keywords: ["launch", "activate", "open", "bundleIdentifier"] },
  { group: "app2", name: "LSApplicationWorkspace",
    selectors: ["openApplicationWithBundleID:", "defaultWorkspace"],
    keywords: ["open", "launch", "workspace"] },
  { group: "app2", name: "FBSOpenApplicationService",
    selectors: [], keywords: ["open", "launch", "shared"] },
  { group: "app2", name: "SBApplicationController",
    selectors: ["recentlyUsedBundleIDs"],
    keywords: ["recent"] },
  { group: "app2", name: "SBIconController",
    selectors: ["iconPathForIconWithDisplayID:"],
    keywords: ["iconImage", "imageForIcon"] },

  // lock-screen visibility of a custom window
  { group: "window2", name: "UIWindow",
    selectors: ["_canShowWhileLocked", "setCanShowWhileLocked:"],
    keywords: ["canShowWhileLocked", "secure"] },
  { group: "window2", name: "SBSecureMainScreenActiveInterfaceOrientationWindow",
    selectors: ["_canShowWhileLocked"], keywords: ["secure", "lock"] },
];

function methodList(C) {
  // Documented introspection: lists the methods of a class.
  try { return String(C._shortMethodDescription()); }
  catch (e) { return ""; }
}

function probe(t) {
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
    // A selector counts as present if it shows in the method list,
    // or the class/instances answer to it directly.
    let found = desc.indexOf(sel) !== -1;
    if (!found) {
      try { found = !!C.instancesRespondToSelector_(sel); } catch (e) {}
    }
    if (!found) {
      try { found = !!C.respondsToSelector_(sel); } catch (e) {}
    }
    lines.push((found ? "  OK   " : "  MISS ") + sel);
    if (found) ok++; else miss++;
  }
  // Keyword hits from the method list: hints for renamed replacements.
  const hits = [];
  if (desc && t.keywords.length) {
    const words = desc.split(/[^A-Za-z0-9_:]+/);
    for (const w of words) {
      const lw = w.toLowerCase();
      for (const k of t.keywords) {
        if (lw.indexOf(k) !== -1 && w.length > 3 && hits.indexOf(w) === -1) {
          hits.push(w);
        }
      }
    }
  }
  let viewCount = -1;
  try { viewCount = views(t.name).length; } catch (e) {}
  log("[ArcProbe] OK class", t.group, t.name,
      "views=" + viewCount, "methods=" + desc.length + "ch");
  for (const line of lines) log("[ArcProbe]" + line);
  if (hits.length) {
    log("[ArcProbe]   keyword hits:", hits.slice(0, 40).join(" "));
  }
  return { ok: ok, miss: miss };
}

log("[ArcProbe] ==== start ====", device.model, "iOS", device.system,
    device.width + "x" + device.height, "scale", device.scale,
    "duo", device.duo);
let totalOk = 0, totalMiss = 0;
for (const t of TARGETS) {
  const r = probe(t);
  totalOk += r.ok; totalMiss += r.miss;
}
log("[ArcProbe] ==== done ==== ok=" + totalOk, "miss=" + totalMiss);
log("[ArcProbe] Copy every [ArcProbe] line from the log and send it back.");
