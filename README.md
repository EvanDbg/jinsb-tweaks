# Evan Tweaks — jinsb source

A [jinsb](https://github.com/34306/jinsb) tweak source, served by GitHub Pages.
Add `https://evandbg.github.io/jinsb-tweaks/` in jinsb → Sources.

## Tweaks
- **ArcProbe** 1.0 — read-only diagnostic: checks which SpringBoard
  classes/methods needed for an Arc-like corner shortcut menu exist on
  the current iOS. Enable it, tap Inject, and read the `[ArcProbe]`
  lines in the Log tab. It hooks nothing and changes nothing.

## Layout
- `repo.json`, `packages/` — built source served to jinsb
- `src/` — tweak sources (`source.json`, `tweaks/<Name>/package.json` + `tweak.js`)
