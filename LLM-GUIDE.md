# Dead County Nights: guide for LLM assistants and developers

Technical notes for anyone (person or LLM) changing this repository. Player-facing information is in
[README.md](README.md) and on the Workshop page.

## What this is

- A shader pack for Project Viewpoint 0.1.7, 0.1.7.1 and 0.1.7.2 (Project Zomboid Build 42.22 and 42.23) plus a small Java part loaded by ZombieBuddy.
- The pack is built on Viewpoint's default pack (`base=default` in `pack.properties`). Light, shadows, sky and cloud
  shapes are Viewpoint's; the pack changes colour and tone, adds the night (darkness, night sky, Louisville glow),
  fog, mist, raindrops on the view and other screen effects. No Viewpoint files are in this repository.
- Without the Java part the pack still runs: the uniforms the jar sets stay 0 and every shader falls back to simpler
  values (no power or flashlight detection, no Louisville glow, mist and sight distance from the camera, not the player).

## Layout

| Path | What it is |
|---|---|
| `Contents/mods/DeadCountyNights/42/mod.info` | mod id `DeadCountyNights`, `require=\ZombieBuddy,\Viewpoint` |
| `Contents/mods/DeadCountyNights/42/media/java/client/DeadCountyNights.jar` | the built jar (committed) |
| `Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights/pack.properties` | options, labels, tooltips, presets |
| `.../shaders/oc_grade.frag` | the main post pass: colour, night, darkness, fog, lightning, drops, vignette and grain |
| `.../shaders/oc_air.frag` | extra full-screen pass ("World: Air and distance effects"): grime, detail, wet ground, haze, sun rays, ground mist |
| `.../shaders/oc_sky.frag`, `oc_frame.frag` | night sky (stars, Milky Way) and the frame measurements other passes read |
| `.../shaders/oc_glow.frag`, `oc_glow_h.frag`, `oc_glow_v.frag` | the glow of lamps and lit windows in dense fog at night (quarter resolution) |
| `.../shaders/lib/` | shared GLSL: looks (`oc_look.glsl`), distance, plant sway (`oc_wave.glsl`), cars' low beams (`oc_headlights.glsl`), light that stops at walls (`oc_walls.glsl`, `oc_bounce.glsl`), precipitation look |
| `java/src/deadcountynights/` | `Main`, `PackInstaller`, `ViewpointVersion`, `ViewpointHooks`, `patches/` |
| `java/build.sh` | builds the jar |
| `tools/` | generators for the Milky Way map and the bright-star table ([tools/README.md](tools/README.md)) |
| `scripts/workshop.sh` | assembles a Workshop upload folder from the committed files |
| `dev/` | test tools: compile check, test copies, scenes, comparison with a reference ([dev/README.md](dev/README.md)) |
| `workshop/` | Workshop page: `workshop.txt`, `description.bbcode`, title, tags, preview, screenshots |

## oc_grade.frag

The pass is a numbered list of steps (`// 1.`, `// 1b2.`, `// 7g3.` and so on), applied in file order. The numbers are
labels, not a strict sequence (7e stands before 7d); other files refer to them (e.g. `FrameGenOverlayLogic.java`
repeats step 7f), so do not renumber. Main groups: 0–1d distance, fog and sky; 2–5 mood, colour, warmth, night tint;
6–7j real darkness, eyes in the dark, night sky, lightning, drops, the floor of the night, the look; 8 vignette and
grain; 9–10d the game's screen contrast and what must survive it (Milky Way, horizon glow, dusk sky, glow in fog). The
Windows HDR encoding (option `ocHdr`, see below) is the very last step and must stay after everything else.

## The Java part

`PackInstaller` copies the pack to `Zomboid/viewpoint-shaderpacks/DeadCountyNights` (Viewpoint reads packs only from
there). It recognises its own copy by the first line of `pack.properties` and restores it on every start; a folder
whose first line was changed counts as hand-made and is left alone.

`ViewpointVersion` decides whether the patches go on, and the console line says which way it went. On a version listed
in `ViewpointVersion.TESTED` (tried in the game: now 0.1.7, 0.1.7.1 and 0.1.7.2) they go on. On any other version, or
when the version can't be read, `ViewpointHooks` first looks whether everything the patches hook into is unchanged:

- the class and method of every `@Patch` in `patches/`, with what its advice takes from that method (arguments, the
  returned value, the object). This is read from the patch classes themselves, so a new patch is covered without being
  listed anywhere;
- the fields and methods of Viewpoint and the game that the `*Logic` classes look up by reflection, and the patched
  methods with the argument types those classes rely on. Nothing in the patch classes names them, so they are listed by
  hand in `ViewpointHooks.REFLECTED`: change that list together with the lookup;
- the lines of Viewpoint's `lib/mesh_vertex.glsl` and `lib/plant.glsl` that `OvercastSwayLogic` extends, and of its
  `lib/spots.glsl`, its `lib/flash_bounce.glsl` and the default pack's `light.frag` that `HeadlightsLogic` and
  `WallLightLogic` extend (one more line of `light.frag` is not checked: without it only the reflection of headlights on a
  wet road is too bright).

If all of Viewpoint's places are there, the patches go on. If one is missing or changed, no patch is applied and the
console names it. A place in the game or in another mod (True Weathers) that is not as expected is only named: the same
game and mods are there on a tested version too, and the part of a `*Logic` class that reads it switches itself off. It
is all of the patches or none, because they depend on each other (`OvercastWind` hands the other patches' values to the
shaders, `UndergroundAir` opens a window in one patched method and closes it in another). Add a version to `TESTED`
after it was tested in the game.

`ViewpointHooks` loads no class: it reads the class files as resources of the class path. A class loaded before the
patches are on is patched by retransformation, and classes first loaded during that stay unpatched for every mod (see
`ViewpointVersion.describeLoadedTargets`). Keep it that way.

Patches (`patches/`, each `X` with its logic in `XLogic`, because the patch code is pasted into Viewpoint's classes and
may only call public methods):

| Patch | What it does |
|---|---|
| `OvercastWind` | sets the pack's uniforms on every program that declares them (list below) |
| `OvercastSway` | injects `lib/oc_wave.glsl` into Viewpoint's vegetation shader: bushes in the wind, plants parting around characters |
| `HeadlightsLogic` | called from `OvercastSway`: injects `lib/oc_headlights.glsl` into `spotLight` of Viewpoint's `lib/spots.glsl` (more light from cars' low beams on surfaces; the light in the air and on rain stays Viewpoint's, and so does the mirror reflection of an oncoming car's lamps on wet ground, `spotHighlight` in the `light.frag` of Viewpoint's default pack) and works out `uOcHeadlights` from the weather (more on a wet road, none in dense fog and by day) |
| `WallLightLogic` | called from `OvercastSway`: includes `lib/oc_walls.glsl` in `light.frag` and `lib/oc_bounce.glsl` in `lib/flash_bounce.glsl`, where the flashlight's bounced light (`lib/flash_bounce.glsl`) and lamps without a shadow map (`lib/spots.glsl`: cars past Viewpoint's "Headlight shadows") then stop at the walls, doors and floors of Viewpoint's floor plan. The include has to stand alone on its line: Viewpoint does not see it otherwise and the program does not compile |
| `FirstPersonTorch` | first person only: gives the big yellow flashlight (`Base.Torch`, the one with a cone over 50 degrees) a softer beam, so it does not flood the whole picture as Viewpoint's 70 degree cone does with the lens at the eye. Third person is not touched |
| `BushFoliage` | gives bush meshes foliage normals so they take light like leaves and can sway |
| `CityGlowLogic` | direction and strength of Louisville's glow (`uOcCity`) |
| `LocalPowerLogic` | mains power round the player (`uOcGridPower`): the grid at the player's square, full within 40 squares of a building or 16 of a lit street lamp, none beyond 90 and 30, so the wilds stay dark while the grid is up |
| `NativeWeather` | storm, lightning and approaching fronts from the game's own weather (without True Weathers) |
| `UndergroundAir` | below ground, Viewpoint builds the frame's air as if there were no fog; True Weathers' softened sun shadows do not light cellars |
| `FrameGenOverlay` | with Viewpoint's frame generation, draws raindrops, vignette and grain after Viewpoint's copy of the picture, so they stay on the screen; with the Windows HDR encoding on, it decodes the copy, adds them and encodes again |
| `WindowsHdrLogic` | not a patch: whether Windows HDR is on for the game's screen (`uOcHdr`), checked on its own low-priority thread every few seconds through JNA (shipped with the game): user32 `QueryDisplayConfig` and `DisplayConfigGetDeviceInfo` for the monitor of the game window; one log line per result |

Uniforms set by the jar (0 without it): `uOcGridPower` (mains power round the player, 0 to 1, see `LocalPowerLogic`), `uOcFlashlight`, `uOcRoomLight`
(lit share of the player's room, -1 outdoors), `uOcPlayer` (position, w = valid), `uOcCity`, `uOcWeather`,
`uOcFires`/`uOcFireCount` (lit torches from the Dead County mod), `uOcFrameGen`, `uOcHdr` (1 while Windows HDR is on
for the game's screen), plus wind and nearby characters (up to 16 within 30 squares). The jar saves nothing besides its
copy of the pack and uses no network; for `uOcHdr` it only reads Windows' display configuration.

## Options and presets

All options are in `pack.properties`, each with a label and a tooltip shown in Viewpoint's pack settings. Keep the
tooltips in plain English and describe what the player sees. `option.<key>.preset.low=` and `.preset.potato=` set the
values for Viewpoint's Low and Potato shader pack presets; Potato is not selectable in Viewpoint 0.1.7's menu, so player
texts mention only Low. Viewpoint shows a pack's options as one flat list below its own (no headings, no pages), in
the order of `options=`, so the groups are prefixes in the labels ("Screen:", "Night:", "Picture:", "World:", "True
Weathers:") and the first row is "Dead County Nights: Look".

`kept=true` means that Viewpoint's quality presets do not set the option and that choosing a preset keeps the player's
value. Every option that costs nothing has it: `ocLook` (Standard, Silent County, Kinder Nights, Blackout; the value
keys are still `default silent kinder blackout`), `ocHdr`, `ocFlashReach`, `ocHeadlights` and the screen, night and picture sliders,
`ocHaze`, `ocFog`, `gameDay` and `twilight`. Options that cost frames have preset lines instead (an option cannot have both).
A player's saved value of a `kept` option also survives a later change of its default.

Never reuse the key of a removed option for something else: its old value is still in the players'
`viewpoint-live.properties` and would come back with the key. Removed so far in this layout: `ocAir`, `ocDehaze` (now
`ocHaze`: one slider, 1 is the old defaults of both), `ocDetail` (now `ocGrit / 1.2`), `ocSkyBlend` and `ocDarkFloor`
(fixed values in `oc_grade.frag`), `realLights`, `indoorLight`, `wetWalls`, `leafGlow`. The key `ocMood` must stay: the
jar recognises the pack by it (`OvercastSwayLogic.PACK_OPTION`).

`ocNightColours` ("Night: Colours", default 0) gives surfaces their own colour back at night, away from lamps (step
7i1 of `oc_grade.frag`, the same surface colour Kinder Nights uses). `ocFlashReach` ("Night: Flashlight reach": Short,
Medium, Long; default Medium) is the flashlight's reach on a dry night; `oc_grade.frag` turns it into `OC_FLASH_RANGE`
1, 2 or 3.

`ocHeadlights` ("Night: Headlights", 0 to 1.5, default 1, `kept=true`; 0 is Viewpoint's own headlights) scales the light
of `lib/oc_headlights.glsl`. It is read in two places that must agree: Viewpoint's surface passes (through the Java
part) and `ocHeadlightsOpen` in `oc_grade.frag`, which tells the night how much of a pixel's light is the headlights'.
Without the Java part it does nothing.

`ocFog` ("World: Fog density", 0.5 to 1.5, default 1, `kept=true`) is read in two places. `lib/distance.glsl`
(`ocFogSlider`) multiplies the optical depth of the game's fog and of the mist by it in Viewpoint's own passes: only in
fog, not in clear weather and not in falling rain or snow. Step 1b2 of `oc_grade.frag` multiplies the density of the
thick fog it lays over the picture (the game's fog from about 0.9, True Weathers' "Fog" and "Dense fog") by it, below 1
by its square, because that layer is the densest one. At 1 both products are the old values to the bit. The far end of
Viewpoint's fog is not moved (Viewpoint draws no characters or far world past it) and the fog there is still opaque at
0.5; that is why the range stops at 0.5. `dev/compile.sh` does not
compile Viewpoint's passes that include `lib/distance.glsl`: after a change there, look for "did not compile" in the
game's `console.txt` and at a frame with rain and one without. The value is read through a function in both files: an
option named inside one of the pack's own `#define` lines makes Viewpoint build the pack again at every step of a
slider.

`ocHdr` ("Windows HDR": Auto, On, Off; default Auto, `kept=true`) is for Windows HDR, which shows an SDR game through
the piecewise sRGB curve; the pack is tuned on screens that behave like gamma 2.2, and the sRGB curve lifts near-black
(a new-moon night several times brighter). The last lines of `oc_grade.frag` then output `sRGB(c^2.2)` (exact,
piecewise) plus a static dither just under one 8-bit step, so the screen shows the gamma 2.2 brightness. Auto applies
it while `uOcHdr` is 1 (no jar: never); with Auto on an SDR screen and with Off the output is the same as without the
option. A choice is a compile-time define (Viewpoint makes only number options live), so changing it recompiles the
pack. The game's UI is drawn after the pack and is not encoded.

True Weathers & Lighting is optional. On 0.1.7 the pack uses its clouds, fog, storms, wet ground and wind, and its
`gameDay` and `twilight` options. Do not describe the rest of its options to players.

## Building and releasing

```sh
JDK=/path/to/jdk ZB=/path/to/ZombieBuddy.jar PZJAR=/path/to/projectzomboid.jar bash java/build.sh
bash scripts/workshop.sh <empty folder>
```

`build.sh` compiles with `-Xlint:all` (JDK 25+, ZombieBuddy and `projectzomboid.jar` at compile time only) and writes
the jar into the mod folder. `workshop.sh` copies `workshop/workshop.txt`, `workshop/preview.png` and the git-tracked
files under `Contents/`; it takes the jar from `HEAD` and refuses to run with uncommitted changes. Set `CHECK="<command>"`
to run a check on the result (the target folder is passed as its last argument).

## Conventions

- Comments in code say why, in the present tense. No dates, test measurements, test locations or change history in
  comments; that belongs in commit messages.
- English everywhere in the repository. GPL-3.0-or-later; every source file starts with the copyright and SPDX lines.
- Change the look only with screenshots in the same place, time and weather, with True Weathers and without.
