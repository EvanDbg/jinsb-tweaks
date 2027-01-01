// ArcProbe - read-only probe for an Arc-like corner menu on jinsb.
// It hooks nothing and changes nothing: it only asks SpringBoard which
// classes/methods from the iOS 13 era still exist on this iOS version,
// and writes the answer to the jinsb log with an [ArcProbe] prefix.

const TARGETS = [
  // --- gesture registration (the make-or-break part) ---
  { group: "gesture", name: "SBSystemGestureManager",
    selectors: ["addGestureRecognizer:toDisplayWithIdentity:",
                "mainDisplayManager", "sharedInstance"],
    keywords: ["gesture", "display", "edge", "pan"] },
  { group: "gesture", name: "SBScreenEdgePanGestureRecognizer",
    selectors: ["setEdges:", "_setEdgeRegionSize:", "_setBottomEdgeRegionSize:"],
    keywords: ["edge", "region", "pan"] },
  { group: "gesture", name: "UIScreenEdgePanGestureRecognizer",
    selectors: ["setEdges:"], keywords: ["edge"] },
  { group: "gesture", name: "UIPanGestureRecognizer",
    selectors: ["translationInView:", "locationInView:"], keywords: [] },

  // --- window / presentation ---
  { group: "window", name: "SBSecureMainScreenActiveInterfaceOrientationWindow",
    selectors: [], keywords: ["orientation", "lock"] },
  { group: "window", name: "UIWindow",
    selectors: ["setWindowLevel:", "makeKeyAndVisible"], keywords: [] },
  { group: "window", name: "SpringBoard",
    selectors: ["_simulateHomeButtonPress", "_simulateLockButtonPress",
                "takeScreenshot", "activateSiri"],
    keywords: ["home", "lock", "screenshot", "siri", "ringer"] },

  // --- actions ---
  { group: "action", name: "SBMainSwitcherViewController",
    selectors: ["toggleMainSwitcherNoninteractivelyWithSource:animated:",
                "toggleSwitcherNoninteractivelyWithSource:",
                "recentAppLayouts", "appLayouts"],
    keywords: ["toggle", "switcher", "recent", "layout"] },
  { group: "action", name: "SBControlCenterController",
    selectors: ["presentAnimated:", "dismissAnimated:", "sharedInstance"],
    keywords: ["present", "dismiss", "shared"] },
  { group: "action", name: "SBCoverSheetPresentationManager",
    selectors: ["setCoverSheetPresented:animated:withCompletion:", "sharedInstance"],
    keywords: ["cover", "present", "lock"] },
  { group: "action", name: "SBMediaController",
    selectors: ["isPlaying", "sharedInstance"],
    keywords: ["play", "pause", "nowPlaying", "shared"] },
  { group: "action", name: "SBUIFlashlightController",
    selectors: ["turnFlashlightOnForReason:", "turnFlashlightOffForReason:",
                "sharedInstance"],
    keywords: ["flashlight", "torch", "shared"] },
  { group: "action", name: "AXPISystemActionHelper",
    selectors: ["_simulateHomeButtonPress", "_simulateLockButtonPress",
                "activateSiri", "openSiri"],
    keywords: ["home", "lock", "siri", "action"] },
  { group: "action", name: "RPControlCenterClient",
    selectors: ["startRecordingWithHandler:", "stopCurrentSession:", "recordingOn"],
    keywords: ["record", "session"] },

  // --- app launching / icons / previous app ---
  { group: "app", name: "SBIconController",
    selectors: ["openApplicationWithBundleID:",
                "_applicationIconImageForBundleIdentifier:format:scale:",
                "sharedInstance"],
    keywords: ["open", "icon", "application", "shared"] },
  { group: "app", name: "SBApplicationController",
    selectors: ["applicationWithBundleIdentifier:", "sharedInstance"],
    keywords: ["application", "bundle", "shared"] },
  { group: "app", name: "SBMainWorkspace",
    selectors: ["systemService:handleOpenApplicationRequest:withCompletion:"],
    keywords: ["open", "application", "workspace"] },
  { group: "app", name: "SBWorkspace",
    selectors: [], keywords: ["open", "application"] },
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
