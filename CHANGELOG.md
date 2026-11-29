# Changelog

All notable changes to LCA Explorer. Versions follow [semantic versioning](https://semver.org/):
a patch (1.0.x) fixes bugs, a minor (1.x.0) adds features without breaking your projects, a major (x.0.0)
may need you to do something when you update. Each version is a git tag; the latest release is the stable
version, `main` can be ahead of it with work in progress.

## Unreleased

Changes on `dev`, not released yet.

- **View options in Explore**: a process tab's view options are no longer a window of their own but the **view
  options strip** at the top of its *Explore* panel (docked tab and floating process window alike): one line of icons,
  one per section (*Display*, whose icon is the display shown; *Cut-off*, with its value; *Organise by*, *Group by*,
  *Color by*, *Rows*, a dot when something is chosen), with *Reset* and *Save ▾* at its end. A click on an icon shows
  that section's choices under the line, one at a time; again or Esc hides them. Its sliders icon collapses the strip
  to a thin line (kept by the browser). Key v and the sliders icon of a tab in the *Tabs* panel show *Explore* and
  expand the strip. `ViewOptionsWindow` is gone (`ViewStrip` in `js/tree.js`).
