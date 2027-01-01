#!/usr/bin/env python3
"""Build jinsb source artifacts (repo.json + packages/*.json) from src/."""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys

KINDS = {"switch", "slider", "text", "choice", "note"}
INDEX = ("id", "name", "version", "author", "description", "section", "only", "app")


def die(msg):
    sys.exit("build_source: " + msg)


def load_json(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        die("%s: %s" % (path, e))


def main():
    ap = argparse.ArgumentParser(description="Build jinsb tweak source.")
    ap.add_argument("folder", nargs="?", default="src", help="Source folder (default: src)")
    ap.add_argument("-o", "--out", default=".", help="Output folder (default: .)")
    args = ap.parse_args()

    src = load_json(os.path.join(args.folder, "source.json"))
    if not isinstance(src.get("name"), str) or not src["name"]:
        die('source.json needs "name"')

    tweaks_dir = os.path.join(args.folder, "tweaks")
    packages = []
    for name in sorted(os.listdir(tweaks_dir)) if os.path.isdir(tweaks_dir) else []:
        d = os.path.join(tweaks_dir, name)
        pkg_path = os.path.join(d, "package.json")
        if not os.path.isfile(pkg_path):
            continue
        p = load_json(pkg_path)
        for k in ("id", "name", "version"):
            if not isinstance(p.get(k), str) or not p[k]:
                die('%s/package.json needs "%s" (text)' % (name, k))
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", p["id"]):
            die('%s: invalid "id": %s' % (name, p["id"]))
        if any(q["id"] == p["id"] for q, _, _ in packages):
            die('%s: duplicate id %s' % (name, p["id"]))
        if p.get("only") not in (None, "duo", "bar"):
            die('%s: invalid "only"' % name)
        if "app" in p and not (isinstance(p["app"], str) and re.fullmatch(r"[A-Za-z0-9.-]+", p["app"])):
            die('%s: invalid "app"' % name)

        js_path = os.path.join(d, "tweak.js")
        if not os.path.isfile(js_path):
            die("%s: missing tweak.js" % name)

        for r in p.get("prefs", []):
            kind = r.get("kind")
            if kind not in KINDS:
                die('%s: invalid pref kind "%s"' % (name, kind))
            if kind != "note" and not r.get("key"):
                die('%s: pref missing "key"' % name)
            if kind == "choice" and not (isinstance(r.get("options"), list) and r["options"]):
                die('%s: choice pref "%s" needs non-empty "options"' % (name, r.get("key")))

        with open(js_path, "r", encoding="utf-8") as f:
            js = f.read()
        icon_path = os.path.join(d, "icon.png")
        packages.append((p, js, icon_path if os.path.isfile(icon_path) else None))

    if not packages:
        die("no tweaks found in " + tweaks_dir)

    os.makedirs(os.path.join(args.out, "packages"), exist_ok=True)
    repo = {
        "name": src["name"],
        "description": src.get("description", ""),
        "packages": [],
    }

    src_icon = os.path.join(args.folder, src.get("icon", "icon.png"))
    if os.path.isfile(src_icon):
        shutil.copyfile(src_icon, os.path.join(args.out, "icon.png"))
        repo["icon"] = "icon.png"

    for p, js, icon in packages:
        body = {k: p[k] for k in INDEX if k in p}
        body["prefs"] = p.get("prefs", [])
        body["script"] = js
        data = json.dumps(body, ensure_ascii=False, indent=1).encode("utf-8")
        rel = "packages/%s-%s.json" % (p["id"], p["version"])
        with open(os.path.join(args.out, rel), "wb") as f:
            f.write(data)
        entry = {k: p[k] for k in INDEX if k in p}
        entry["file"] = rel
        entry["sha256"] = hashlib.sha256(data).hexdigest()
        if icon:
            os.makedirs(os.path.join(args.out, "icons"), exist_ok=True)
            shutil.copyfile(icon, os.path.join(args.out, "icons", p["id"] + ".png"))
            entry["icon"] = "icons/%s.png" % p["id"]
        repo["packages"].append(entry)

    repo_path = os.path.join(args.out, "repo.json")
    with open(repo_path, "w", encoding="utf-8") as f:
        json.dump(repo, f, ensure_ascii=False, indent=1)
    print("%s: built %d tweak(s)" % (repo_path, len(packages)))


if __name__ == "__main__":
    main()
