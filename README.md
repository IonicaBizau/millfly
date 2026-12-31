<p align="center"><img src="web/icon.svg" width="112" alt=""></p>

<h1 align="center">Millfly</h1>

<p align="center">
  Free software for GRBL CNC routers. Draw something or pick a design, check every pass in 3D, then run the machine.
</p>

<p align="center">
  <a href="https://ionicabizau.github.io/millfly/app/"><b>Open the app</b></a> ·
  <a href="https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Windows.exe">Windows</a> ·
  <a href="https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Mac.zip">Mac</a> ·
  <a href="https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Linux.deb">Linux</a> ·
  <a href="https://ionicabizau.github.io/millfly/">Website</a> ·
  <a href="https://paypal.me/ionicabizau">Donate</a>
</p>

<p align="center">
  Have a laser too? <a href="https://ionicabizau.github.io/kerfly/">Kerfly</a> is Millfly's sister app for GRBL lasers (<a href="https://github.com/IonicaBizau/kerfly">source</a>).
</p>

![A flower being carved in the 3D simulation](site/img/shots/simulate.webp)

<p align="center"><a href="https://ionicabizau.github.io/millfly/#screenshots"><b>More screenshots on the website</b></a></p>

## Get it

**In the browser:** [open Millfly](https://ionicabizau.github.io/millfly/app/) in Chrome or Edge on a computer. There is nothing to
install. Safari and Firefox can design and export G-code, but they cannot reach USB devices.

**Windows:** download and open [Millfly-Windows.exe](https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Windows.exe). It is for 64-bit Windows 10 and 11. If Windows shows a blue
SmartScreen window, choose *More info*, then *Run anyway*.

**Mac:** download [Millfly-Mac.zip](https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Mac.zip), unzip it and open Millfly. It runs on Intel and Apple silicon and is built for
macOS 11 or newer. If macOS blocks it the first time, allow it in *System Settings → Privacy & Security* (on older versions,
right-click it and choose *Open*).

**Linux:** for 64-bit PCs, take [Millfly-Linux.deb](https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Linux.deb) for Ubuntu, Debian and Mint, or
[Millfly-Linux.AppImage](https://github.com/IonicaBizau/millfly/releases/latest/download/Millfly-Linux.AppImage) for others. To connect a machine, your user has to be in the `dialout` group: run
`sudo usermod -aG dialout $USER`, then log out and in again.

## What it does

**Start from a design.** There are 1,073 adjustable designs, from signs, clocks and coasters to puzzles, cutting boards and 3D
pictures. Change the sizes, the wood and any lettering. The clipart library adds 858 outlines and 861 3D reliefs, with search.

**Or draw your own.**

- **Draw:** shapes, pen and point editing, text with the included fonts or your own, join, cut away, overlap, offset and snapping.
- **Import:** SVG, DXF, STL, OBJ, pictures, and height maps as PNG, PGM or ESRI ASCII grids.
- **Use a picture:** trace it in black and white, V-carve it, carve a photo as lines of changing width, or make a height map from it.
- **Go 3D:** any outline can become a dome, bevel or raised shape and be merged with models and height maps.
- **Follow a wizard:** flatten a board or the spoilboard, cut an exact rectangle or circle, or make rows of holes.

**See how deep every cut goes.** Cut out with tabs, pocket, V-carve, engrave, drill, or rough and finish in 3D. Every toolpath shows
its depth in the list, on the drawing and in a side view.

**Waste little time.** The bit stays inside a pocket between layers, V-carved corners are cut without a lift for each one, and in 3D
work the roughing bit finishes flat floors so the fine pass only covers the shaped parts.

**Watch it first.** The simulation plays the actual G-code and removes the material as it goes. It warns about fast moves through
material, cuts into the bed, a spindle that is off and bits that are too short. It also plays G-code from other programs.

**Keep the bits you own.** Make collections in millimetres or inches, or start from a ready-made set. Each bit is drawn with its
sizes. What you change in a toolpath is remembered for that bit in that material, and you can add materials of your own.

**Run the machine.** A checklist takes you through homing, zeroing, the touch plate and tracing the outline. During the job you see
live progress and can adjust the feed and spindle. For a bit change the machine waits at the zero point, and you can move it to set
Z where the surface is untouched. For a new machine there are 13 checks, with a report to save. You can try all of it on the
built-in practice machine.

**Let an AI app prepare the job.** In the Mac, Windows and Linux apps, ChatGPT, Claude or another app that supports MCP can choose a
design, set the sizes, add toolpaths, check them in the simulation and correct them. It is off until you turn it on under *AI apps* in
the menu. The AI cannot connect to, move or start the machine.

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

<details>
<summary>About AI apps</summary>

Open the menu at the top right, choose *AI apps*, turn it on and follow the steps for your app. Keep Millfly open while you work. The
connection is a small MCP server (stdio) inside Millfly: it opens no network port, and only programs of your own user can reach it.
Every change shows up in Millfly and can be undone. What the AI app reads, such as names, sizes and pictures of the project, goes to
the company behind it. It is not available in the browser version.
</details>

## Donate

Millfly is free. If it is useful in your workshop, please consider
[a donation with PayPal](https://paypal.me/ionicabizau). Any amount helps me spend more time testing and improving it.

## Develop

The app itself has no dependencies and no build step. Only the Windows and Linux versions need Electron.

```sh
npm start        # the app at http://localhost:8137
npm test         # simulates the G-code and checks it against the drawing
npm run site     # the website with the app, in dist/site
npm run mac      # the Mac app, in dist (needs the Xcode command line tools)

cd desktop && npm install && npm run build    # the Windows or Linux app, on that system
```

`web/js/core` holds geometry, toolpaths, G-code and simulation; `web/js/grbl` the sender and the practice machine; `web/js/ui` the
interface; `web/mcp` and `web/js/assistant.js` what AI apps can use; `mac/main.m` the Mac shell; `desktop` the Windows and Linux shell; `site` the website.

Every push to `main` runs the tests and publishes the website, with the app in `app/`. In a fork, first choose
*Settings → Pages → Source: GitHub Actions*.

## Licence

MIT. Includes [Clipper](http://www.angusj.com) (Boost), [opentype.js](https://opentype.js.org) (MIT),
[Delaunator](https://github.com/mapbox/delaunator) (ISC), and fonts from Google Fonts under the SIL Open Font License or Apache 2.0.
Their full licence texts are in [web/licenses.txt](web/licenses.txt).
