# Millfly

Design, make toolpaths, preview and run a GRBL CNC router. The same app runs in the browser and as a small Mac app.

![Simulating a V-carved sign](docs/preview.png)

> **Early version.** Cutting has been tested against simulated GRBL controllers, not on a real machine yet. Do a first run in
> the air with the spindle off, then in foam or scrap, and check that Pause and Stop work on your machine.

## Use it

- **Browser:** [open Millfly](https://ionicabizau.github.io/millfly/) in Chrome or Edge on a computer, nothing to install. Safari and Firefox can design and export G-code, but they
  cannot reach USB devices.
- **Mac app:** download `Millfly-Mac.zip` from the [latest release](https://github.com/IonicaBizau/millfly/releases/latest)
  (Intel and Apple silicon, built for macOS 11 or newer), or build it with `sh mac/build.sh`.
  It is not notarised, so macOS may block it on other Macs until you allow it in *System Settings → Privacy & Security*
  (on older versions, right-click it and choose *Open*).

## What it does

| | |
| --- | --- |
| **Design** | Shapes, pen and point editing, text with bundled or your own fonts, join / cut away / overlap, offset, copies, snapping. Imports SVG, DXF, PNG and JPG (traced or as relief), STL and OBJ |
| **Templates** | 34 adjustable designs: signs, clock, trays, trivet, ornaments, name tags, games, compass rose, mandala, finger-joint box, clamps, test pieces, and 3D bowls and reliefs |
| **Surfacing wizard** | Flattens a board, cuts it to an exact thickness, or levels the spoilboard |
| **Toolpaths** | Cut out with tabs, pocket (with an optional larger clearing bit), V-carve with sharp corners and optional flat floor, engrave, drill, 3D roughing and finishing |
| **3D** | Any outline can become a dome, bevel or raised shape and be merged with models and pictures |
| **Simulate** | Plays the actual G-code and removes the material as it goes, up to 300× speed, with position, feed and the current line. Warns about fast moves through material, cuts into the bed, a spindle that is off, and bits that are too short. Works on G-code from other programs too |
| **Machine test** | 13 guided checks: connection, settings, end switches, touch plate, motor directions, homing, pause, full speed, measured distances, spindle and emergency stop, with a report to save |
| **Machine** | A step-by-step checklist before each job, USB, jogging, zeroing, touch plate, outline trace, live progress, feed and spindle adjustment, guided bit changes (lifts, moves to the front, then calls you with a sound and a notification), practice machine |

### About the G-code

True arcs (G2/G3), ramps instead of straight plunges, constant depth of cut, short travel, a plunge limit that also applies
to slopes, and no repeated words. Plain GRBL 1.1, so other senders can run it too.

## Machines

Made for GRBL 1.1 and compatible controllers. The TwoTrees TTC6050 is the default; TTC450 and 3018 presets are included.
On connecting, the work area, speeds, acceleration and spindle range are read from the machine (`$$`) and replace the preset.

**TTC6050:** the preset uses the published values for the standard 500 W spindle: 600 x 500 x 100 mm, 5000 mm/min, 500 mm/s² and
12,000 rpm. With the 800 W spindle, set its speed on the spindle itself and enter its range in the machine settings.

## Publish on GitHub Pages

Every push to `main` runs the tests and publishes the `web` folder as it is; there is no build step. In a fork, first choose
*Settings → Pages → Source: GitHub Actions*.

## Develop

```sh
npm start      # http://localhost:8137
npm test       # simulates the G-code and checks it against the drawing
sh mac/build.sh
```

`web/js/core` holds geometry, toolpaths, G-code and simulation; `web/js/grbl` the sender and the practice machine; `web/js/ui`
the interface; `mac/main.m` the Mac shell.

## Licence

MIT. Includes [Clipper](http://www.angusj.com) (Boost), [opentype.js](https://opentype.js.org) (MIT),
[Delaunator](https://github.com/mapbox/delaunator) (ISC), and fonts from Google Fonts under the SIL Open Font License or Apache 2.0.
Their full licence texts are in [web/licenses.txt](web/licenses.txt).
