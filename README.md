<p align="center"><img src="web/icon.svg" width="112" alt=""></p>

<h1 align="center">Millfly</h1>

<p align="center">
  Free software for GRBL CNC routers. Draw something or pick a design, check every pass in 3D, then run the machine.
</p>

<p align="center">
  <a href="https://ionicabizau.github.io/millfly/app/"><b>Open the app</b></a> ·
  <a href="https://github.com/IonicaBizau/millfly/releases/latest">Download for Mac</a> ·
  <a href="https://ionicabizau.github.io/millfly/">Website</a> ·
  <a href="https://paypal.me/ionicabizau">Donate</a>
</p>

![A flower being carved in the 3D simulation](site/img/simulate.webp)

> [!WARNING]
> **This is an early version.** Cutting has been tested against simulated GRBL controllers, not on a real machine yet. Do a first
> run in the air with the spindle off, then in foam or scrap, and check that Pause and Stop work on your machine.

## Get it

**In the browser:** [open Millfly](https://ionicabizau.github.io/millfly/app/) in Chrome or Edge on a computer. There is nothing to
install. Safari and Firefox can design and export G-code, but they cannot reach USB devices.

**On a Mac:** download `Millfly-Mac.zip` from the [latest release](https://github.com/IonicaBizau/millfly/releases/latest). It runs on
Intel and Apple silicon and is built for macOS 11 or newer. It is not notarised, so macOS may block it until you allow it in
*System Settings → Privacy & Security* (on older versions, right-click it and choose *Open*).

## Start from a design

There are 1,073 adjustable designs, from signs, clocks and coasters to puzzles, cutting boards and 3D pictures. Change the sizes, the
wood and any lettering. In most of them you can also swap the picture.

![Signs, a clock, coasters, a puzzle and other designs](site/img/designs.webp)

The clipart library has 858 outlines and 861 3D reliefs, with search. V-carve them, cut them out or carve them in 3D.

![The clipart library](site/img/clipart.webp)

## Or draw your own

![The drawing sheet with a workshop sign](site/img/design.webp)

- **Draw:** shapes, pen and point editing, text with the included fonts or your own, join, cut away, overlap, offset and snapping.
- **Import:** SVG, DXF, STL, OBJ, pictures, and height maps as PNG, PGM or ESRI ASCII grids.
- **Use a picture:** trace it in black and white, V-carve it, carve a photo as lines of changing width, or make a height map from it.
- **Go 3D:** any outline can become a dome, bevel or raised shape and be merged with models and height maps.
- **Follow a wizard:** flatten a board or the spoilboard, cut an exact rectangle or circle, or make rows of holes.

## See how deep every cut goes

![Toolpaths of the sign, with the depth in a side view](site/img/toolpaths.webp)

Cut out with tabs, pocket, V-carve, engrave, drill, or rough and finish in 3D. Every toolpath shows its depth in the list, on the
drawing and in a side view.

The simulation plays the actual G-code and removes the material as it goes. It warns about fast moves through material, cuts into the
bed, a spindle that is off and bits that are too short. It also plays G-code from other programs.

## Keep the bits you own

![The bit collection, with a drawing of a 6 mm end mill](site/img/bits.webp)

Make collections in millimetres or inches, or start from a ready-made set. Each bit is drawn with its sizes, and you can save its
speeds and pass depth for each material. Collections can be imported and exported.

## Run the machine

![The machine screen with its checklist and controls](site/img/machine.webp)

A checklist takes you through homing, zeroing, the touch plate and tracing the outline. During the job you see live progress, can
adjust the feed and spindle, and are guided through each bit change. For a new machine there are 13 checks, with a report to save. You
can try all of it on the built-in practice machine.

Millfly is made for GRBL 1.1 and compatible controllers. The TwoTrees TTC6050 is the default, and there are presets for the TTC450 and
the 3018. On connecting, the work area, speeds, acceleration and spindle range are read from the machine (`$$`) and replace the preset.

<details>
<summary>About the TTC6050 preset</summary>

It uses the published values for the standard 500 W spindle: 600 × 500 × 100 mm, 5000 mm/min, 500 mm/s² and 12,000 rpm. With the 800 W
spindle, set its speed on the spindle itself and enter its range in the machine settings.
</details>

<details>
<summary>About the G-code</summary>

True arcs (G2/G3), ramps instead of straight plunges, constant depth of cut, short travel, a plunge limit that also applies to slopes,
and no repeated words. It is plain GRBL 1.1, so other senders can run it too.
</details>

## Donate

Millfly is free. If it is useful in your workshop, please consider
[a donation with PayPal](https://paypal.me/ionicabizau). Any amount helps me spend more time testing and improving it.

## Develop

There are no dependencies, and the app itself has no build step.

```sh
npm start        # the app at http://localhost:8137
npm test         # simulates the G-code and checks it against the drawing
npm run site     # the website with the app, in dist/site
npm run mac      # the Mac app, in dist (needs the Xcode command line tools)
```

`web/js/core` holds geometry, toolpaths, G-code and simulation; `web/js/grbl` the sender and the practice machine; `web/js/ui` the
interface; `mac/main.m` the Mac shell; `site` the website.

Every push to `main` runs the tests and publishes the website, with the app in `app/`. In a fork, first choose
*Settings → Pages → Source: GitHub Actions*.

## Licence

MIT. Includes [Clipper](http://www.angusj.com) (Boost), [opentype.js](https://opentype.js.org) (MIT),
[Delaunator](https://github.com/mapbox/delaunator) (ISC), and fonts from Google Fonts under the SIL Open Font License or Apache 2.0.
Their full licence texts are in [web/licenses.txt](web/licenses.txt).
