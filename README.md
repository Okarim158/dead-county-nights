# Dead County Nights

A shader pack for [Project Viewpoint](https://steamcommunity.com/sharedfiles/filedetails/?id=3809306528), the mod that
renders Project Zomboid (Build 42) in 3D. It makes nights naturally dark: how dark depends on the moon (phase, height,
clouds), with or without mains power. Lamps and lit windows light what they reach, in full colour, and days stay
natural.

Steam Workshop: [Dead County Nights](https://steamcommunity.com/sharedfiles/filedetails/?id=3850612804)

Technical details for developers and LLM assistants: [LLM-GUIDE.md](LLM-GUIDE.md).

## Requirements

- [Project Viewpoint](https://steamcommunity.com/sharedfiles/filedetails/?id=3809306528) 0.1.7, 0.1.7.1 and 0.1.7.2, game Build 42.22 and 42.23
- [ZombieBuddy](https://steamcommunity.com/sharedfiles/filedetails/?id=3619862853) (loads the Java part)
- Optional: [True Weathers & Lighting](https://steamcommunity.com/sharedfiles/filedetails/?id=3813908957)

## Installation

Subscribe on the Workshop, enable the mods and choose **Dead County Nights** in Viewpoint's shader pack settings.
ZombieBuddy asks you to approve the mod's jar. On the very first start the pack may only appear after one restart.

Without the Workshop: copy `Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights` to
`Zomboid/viewpoint-shaderpacks/`. Without the jar the pack still works, with simpler values (no power or flashlight
detection, no Louisville glow, no bushes in the wind, no Windows HDR detection).

## Performance

On a weaker graphics card, choose Viewpoint's Low shader pack preset or turn off "World: Air and distance effects".
The pack's options are at the bottom of Viewpoint's Graphics > Advanced page, from "Dead County Nights: Look" down.

## What the jar does

- Copies the pack to `Zomboid/viewpoint-shaderpacks/` (the installer restores its own copy on every start; change the
  first line of `pack.properties` to keep your edits).
- Passes game values to the shaders: wind, player position, room light, power and flashlight, Louisville's glow,
  nearby characters.
- Sways bushes in the wind and lets grass and bushes part around characters.
- Gives cars' headlights a stronger, longer and wider low beam on the road ("Night: Headlights"), except in dense fog.
- Treats the land far from houses and street lamps as without power, so the wilds stay dark while the grid is up.
- Keeps weather fog out of cellars and sewers, and keeps raindrops, vignette and grain on the screen with frame
  generation.
- Checks whether Windows HDR is on for the game's screen (it only reads Windows' display settings), for the pack's
  "Windows HDR" option on Auto: with HDR on, Windows shows the game with lifted, greyish darks, and the pack corrects
  that.
- Saves nothing besides its copy of the pack and uses no network. Its patches run on the tested Viewpoint versions and
  on any other version in which nothing they hook into has changed; otherwise they stay off and the console says what
  changed.

## Building the jar

Needs JDK 25+, the ZombieBuddy jar and the game's `projectzomboid.jar` (compile time only):

```sh
JDK=/path/to/jdk ZB=/path/to/ZombieBuddy.jar PZJAR=/path/to/projectzomboid.jar bash java/build.sh
```

`bash scripts/workshop.sh <empty folder>` assembles a Workshop upload folder from the committed files.

## Repository layout

| Path | What it is |
|---|---|
| `Contents/mods/DeadCountyNights/` | the mod: `mod.info`, jar, shader pack (`common/shaderpacks/DeadCountyNights/`) |
| `java/` | source of the Java part |
| `tools/` | generators for the Milky Way map and the bright-star table ([tools/README.md](tools/README.md)) |
| `dev/` | test tools: compile check, test copies, scenes, comparison with a reference ([dev/README.md](dev/README.md)) |
| `workshop/` | Workshop page files |

## License

Copyright (C) 2026 Okarim. GPL-3.0-or-later, see [LICENSE](LICENSE). The star data comes from the public-domain Yale
Bright Star Catalogue; the Milky Way map is computed by our own model. No files of Project Viewpoint, True Weathers or
ZombieBuddy are included.
