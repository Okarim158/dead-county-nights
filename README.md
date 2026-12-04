# Dead County Nights

A shader pack for [Project Viewpoint](https://steamcommunity.com/sharedfiles/filedetails/?id=3809306528), the mod that
renders Project Zomboid (Build 42) in 3D. It makes the night dark. How dark depends on the moon actually in the sky
(its phase, its height and the clouds in front of it) and on the mains power: a full moon lights the way, a new moon
after the power cut leaves only a few metres around you, and lamps and lit windows keep their light. On a moonless
night a flashlight lights one soft, warm spot; while the grid is up, a warm glow sits low on the horizon towards
Louisville. Days stay natural: a little richer colour and deeper shade, with no heavy filter.

One setting, "Dead County Nights: Look presets" (`ocLook`), changes the whole mood at once, separately from the
quality presets: Default; Silent County for a stronger, more cinematic day (a light fog always in the distance, muted,
greyish colours; nights as in Default); Kinder Nights if you do not want total darkness (about half way to Viewpoint's
own night, the distance visible); Blackout for the hardest nights.

The pack also adds ground mist, thick fog that closes in, raindrops on the view and steadier eye adaptation. Some of
its options draw things that Viewpoint 0.1.7 now draws itself as well (stars and a Milky Way, a wet look after rain,
sun rays, bushes in the wind); they add to Viewpoint's and can be turned off. The pack's own Potato and Low presets
(in its options) keep the night and colour and drop the expensive passes, for integrated graphics (Potato also turns
off the stars and the Louisville glow); Viewpoint's Potato graphics preset is a different setting: it switches
Viewpoint to Vanilla, where no shader pack runs.

The pack is built on Viewpoint's default pack (`base=default`): light and shadows are Viewpoint's, and so are the shapes
of the sky and clouds; the pack only changes their colour and tone (a grey sky in rain and in Silent County) and adds
the night sky (stars, Milky Way, the Louisville glow).
This repository contains no Project Viewpoint files.

## Requirements

- [Project Viewpoint](https://steamcommunity.com/sharedfiles/filedetails/?id=3809306528) (made for 0.1.7, game Build 42.22)
- [ZombieBuddy](https://steamcommunity.com/sharedfiles/filedetails/?id=3619862853) (loads the mod's Java part)
- Optional, not needed: [Project Viewpoint: True Weathers & Lighting](https://steamcommunity.com/sharedfiles/filedetails/?id=3813908957).
  The pack works without it: rain, snow, fog, wet ground, wind and cloud cover come from the game and Viewpoint, and
  storms, blizzards, fog haze and approaching fronts are worked out from the game's weather (simpler than with True
  Weathers). Its Workshop version was made for an older Viewpoint, and on 0.1.7 only part of it works with this pack.
  On 0.1.7 the pack uses its cloud cover; its fog (drawn grey, without the pink glow Viewpoint gives fog); its storms,
  wet ground and wind next to the game's own; and two of its options, `gameDay` and `twilight`. The other four options
  for it (`realLights`, `indoorLight`, `wetWalls`, `leafGlow`) do nothing on 0.1.7: True Weathers does not turn them on
  for this pack (its console says the pack draws them itself). Its comets do not show on 0.1.7 with any pack, and the
  rainbow button in its control panel picks an hour after sunset, so it gives no rainbow. The lightning flash
  (`ocLightning`) works with or without True Weathers.

## Installation

### From the Steam Workshop

1. Subscribe to Dead County Nights and its requirements, enable the mods, start the game.
2. On the very first start the pack may only appear after one restart.
3. Choose **Dead County Nights** in Project Viewpoint's shader pack settings.
4. ZombieBuddy asks you to approve the mod's jar. The jar copies the pack into `Zomboid/viewpoint-shaderpacks/`
   (Viewpoint reads packs only from there) and passes a few values from the running game to the shaders: the wind, the
   player's position, the lit share of the player's room, whether the mains power and a flashlight are on, the
   direction and strength of Louisville's glow, and the positions and walking speeds of up to 16 characters near the
   player (players, zombies and animals within 30 squares). With them it adds the wind to bushes, which Viewpoint leaves
   still (it sways grass and small plants itself), and lets grass and bushes part around anyone walking through them.
   These values only go to the shaders while you play; nothing is saved or sent anywhere, and the jar uses no network.
   It also keeps the weather's fog out of cellars and sewers (below ground Viewpoint builds the frame's air as if
   there were no fog; the game's weather is not changed), keeps True Weathers' weather-softened sun shadows from
   lighting an unlit cellar in snow or rain (below ground only) and, with Viewpoint's frame generation on, draws the pack's
   raindrops, vignette and grain only after Viewpoint has copied the picture for frame generation, so they stay on the screen.
   Viewpoint's clouds stay as Viewpoint draws them; only its lightning glow inside the clouds, which wanders over the
   sky, is turned off. When another Java mod keeps Viewpoint from getting the game's lightning strikes, the pack's
   flash follows the game's own lightning instead.

### Manually (shader pack only)

Copy `Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights` into the `viewpoint-shaderpacks` folder
in your Zomboid user folder (`Zomboid/viewpoint-shaderpacks/DeadCountyNights`) and restart the game. Without the Java
part the pack falls back to simpler values: it cannot tell whether the power or a flashlight is on, bushes do not move
in the wind, there is no Louisville glow, ground mist, night sight distance and underground are measured from the
camera, and a lamp-lit room at night gets no extra relief.
If the Workshop mod is enabled too, its installer recognises its own copy by the first line of `pack.properties`.
A folder whose first line was changed counts as hand-made and is left alone; delete it to let the mod install and
update its own copy.
On every game start the installer restores its own copy of the pack: edits to its files and files added to it
disappear as long as the first line of `pack.properties` is unchanged. To keep your own changes, change that first
line or copy the pack into a folder with another name.

## Known limitations

- Made for Project Viewpoint 0.1.7 (game Build 42.22).
- The Cat's Eyes trait, and the "Cat's Eyes" and "Night Owl" effects of the
  [Immersive Effects for Viewpoint 0.1.7 FIX](https://steamcommunity.com/sharedfiles/filedetails/?id=3846455506) mod, brighten
  the night a lot. For real darkness, turn those effects off in Mod Options.
- With Viewpoint's frame generation on, the eye noise of tense moments (`ocNightEye`) is switched off (with the Java
  part): frame generation would move it with the world. Without the Java part, cellars and sewers can get
  brighter in fog, and with frame generation the vignette and raindrops on the view slide with the world when you turn.

## Performance

Not measured again on Viewpoint 0.1.7; every number below was measured on Viewpoint 0.1.6.1, before the pack's
changes for 0.1.7. At 1600x900 on a 12 GB graphics card the whole pack took about 0.7–1.0 ms of GPU time per frame.
Turning off "Air and weather effects" (`ocAtmosphere`) saved at most about 0.25 ms; raindrops on the view (`ocLensDrops`)
cost about 0.1 ms in rain and ground mist (`ocGroundMist`) about 0.1 ms at night; lightning (`ocLightning`) and sun
rays (`ocSunRays`) cost next to nothing. Viewpoint's reflections, which come with the base pack, cost about
0.7–0.8 ms, as much as the whole pack. Viewpoint's Ultra preset was about 3.5 ms slower than Default, almost all of
it in Viewpoint's own effects.

The pack sets none of Viewpoint's cloud settings: high clouds and cloud resolution start at Viewpoint's own values.

On a weaker card, turn off "Air and weather effects" or use the pack's Low preset.

## Multiplayer

The pack is a client-side visual effect and does not need to be on the server. A server that blocks shader packs
(for example with a mod lock) stops it from working.

## Building the jar

The Java part (package `deadcountynights`: pack installer and Viewpoint patches) is in `java/`. It needs a JDK 25 or
newer, the ZombieBuddy jar and the game's `projectzomboid.jar` (for LWJGL's OpenGL classes) to compile against
(compile time only, neither is packed):

```sh
JDK=/path/to/jdk ZB=/path/to/ZombieBuddy.jar PZJAR=/path/to/ProjectZomboid/projectzomboid.jar bash java/build.sh
```

The jar is written to `Contents/mods/DeadCountyNights/42/media/java/client/DeadCountyNights.jar`. The patches check
Viewpoint's version: they are applied only for the versions listed in `ViewpointVersion.TESTED` (now 0.1.7) and
stay off on any other version.

## Options

All options are in the pack's settings in Project Viewpoint, each with a description. "Potato / Low" is the value
the pack's Potato and Low presets set (– : unchanged).

| Option | Key | Default | Range | Potato / Low | What it does |
|---|---|---|---|---|---|
| Dead County Nights: Look presets | `ocLook` | default | default, silent, kinder, blackout | – / – | A whole look at once, on top of the other options (they keep their values); changes only the look, not the cost. Default: the pack as it is. Silent County: grey and drab by day (about half the colour, a grey sky), a light fog always in the distance with the near ground clear, a duller sun; nights as in Default. Kinder Nights: a gentler Default, if Default is too dark for you: days as in Default; at night about half way between Default and Viewpoint's own night, the distance visible, colours muted, a dark blue sky under the moon. Blackout: darker nights, the sight radius in total darkness about half and almost nothing beyond it; days a little paler. No quality preset sets it. |
| Air and weather effects | `ocAtmosphere` | true | on/off | false / false | The pack's extra full-screen pass: grime and surface detail, wet ground after rain, distance haze, sun rays and ground mist. Lightning, raindrops on the view, the night sky and every colour and darkness step work without it. Off on the Potato and Low presets for integrated graphics. |
| Brightness | `ocBrightness` | 1.0 | 0.7–1.5 | – / – | Lifts or lowers the whole picture, the shadows most and the highlights least (like a monitor's gamma). Raise it if nights and interiors are too dark on your screen. |
| Shadow detail on screen | `ocShadowDetail` | 1.0 | 0–1 | – / – | Project Zomboid's own screen contrast, which the pack applies as its last step, turns the darkest tones black (nights, rooms, deep shade). This undoes it in the shadows only, fully at night and in half-light and only a little by day, so dark scenes keep their detail; bright parts keep the game's contrast. |
| Steady eyes | `ocSteadyEye` | 1.0 | 0–1 | – / – | Viewpoint's eyes re-expose for whatever fills the view, so the same wall gets brighter when you look at the floor and darker when you look at a window or the sky. This slows that down, so a quick glance up or down changes the picture less; after a long look at the sky the ground takes longer to brighten again. 0: Viewpoint's eyes. |
| Mood | `ocMood` | 0.6 | 0–1 | – / – | How grim the picture is: darker midtones and a little more contrast, a touch darker again under heavy cloud and in storms, and a greyer blue sky. Daytime rain stays grey but light: its flat light gets shallower shadows. 0: off. |
| Colour | `ocColour` | 1.15 | 0.6–1.6 | – / – | Colour strength in lit areas; dull colours gain the most. Shadows stay a little muted either way, and rain and heavy cloud take some colour away too. 1: close to Viewpoint's colours. |
| Light and shadow tint | `ocWarmth` | 0.5 | 0–1 | – / – | Warm sunlight and cool shade. Weaker in rain and in lamp light; no sun warmth under heavy cloud or at night. 0: no tint. |
| Grime in corners | `ocGrit` | 0.6 | 0–1 | 0 / 0 | Darkens cracks, kerbs, the foot of walls and grass at ground level, so the ground looks worn and lived-in; at night also the ground under eaves and trees and along walls. Fades out by about 80 m. |
| Surface detail | `ocDetail` | 0.5 | 0–1 | 0 / 0 | More local contrast on nearby ground, walls and plants: rougher, dirtier textures up close (within about 20 m, not at night). |
| Distance haze | `ocAir` | 0.35 | 0–1 | 0 / 0 | A light haze over far scenery, from about 40 m (nearer in rain and fog), tinted by the sky and denser in rain and fog. None below ground. 0: none. Thick fog closes in around you whatever this is set to (a few metres in True Weathers' dense fog). |
| Distance meets the sky | `ocSkyBlend` | 1.0 | 0–1 | 0 / 0 | Far scenery takes on the colour of the sky just above it, so distant trees and houses do not stand out as pale cut-outs against a dark, rainy sky. Stronger in rain and fog, none below ground. 0: off. |
| Clear the white veil | `ocDehaze` | 0.5 | 0–1 | 0 / 0 | Takes back some of the grey-white wash beyond about 30 m so colours there stay visible; less in rain, and it fades out in fog (there the veil is the weather). 0: off. |
| Night colour | `ocNight` | 0.3 | 0–1 | – / – | A slight cool tint in the dark parts at night. Most colour still fades in the dark (see Eyes in the dark), so the night looks grey rather than blue. Lamp light keeps its own colour. 0: no tint. |
| Eyes in the dark | `ocNightEye` | 0.7 | 0–1 | – / – | At night and in dark places you do not see black, you see less: the darkest parts lose their colour and some contrast, black lifts to a very dark grey and the middle of your view is a little dimmer than its edges. Lamp-lit places keep their colour. In tense moments (see Grain in tense moments) a faint, flickering eye noise joins in (not with Viewpoint's frame generation on, which would slide it with the world). Shapes and movement stay readable. 0: off. |
| Night sight distance | `ocNightReach` | 0.6 | 0–1 | – / – | At night the dark swallows the distance: the further away, the darker, while lamps and lit windows still shine. 0: everything as bright as nearby. |
| Night sky | `ocStars` | 1.0 | 0–2 | 0 / – | A clear night shows the Milky Way, a dense field of faint stars and the brightest real stars. Hidden by clouds, rain, fog and twilight; moonlight washes the Milky Way out. While the power grid is up, Louisville glows warm low on the horizon in its direction (not from inside the city). 0: off. |
| Real darkness | `ocDarkness` | 0.6 | 0–1 | – / – | Viewpoint's eyes get used to the dark and brighten the night. This takes part of that back, so the night is as dark as the light really is: a full moon still lights the way, a new moon or a house without power is properly dark, full cloud darkens it further. In a dark room you still make out yourself and the nearest furniture, and what light from outside reaches. Bright lamps keep their glow; by day a building gets only a little of it. 0: Viewpoint's eyes. |
| Sight radius in total darkness | `ocDarkSight` | 0.5 | 0.25–1 | – / – | On a moonless night with no mains power you still make out the ground and walls right round you, and little further away. This sets how far that reaches: 1 is about 8 m at its very edge, 0.5 about 4 m. Nights with the moon or with power, and rooms, do not change. |
| Darkness starts at | `ocDarkFloor` | 0.08 | 0.01–0.5 | – / – | How dim the scene must be before real darkness kicks in (higher: darkness starts earlier, around dusk; lower: only deep night). Does nothing while Real darkness is 0. |
| Dark corners | `ocIndoorDark` | 0.4 | 0–1 | – / – | Deepens the darkest parts of the picture (unlit rooms, deep shade, cellars), fully at night and below ground; by day only lightly in buildings and barely outdoors. 0: off. |
| Vignette | `ocVignette` | 0.2 | 0–0.6 | – / – | Darker picture corners. 0: off. |
| Grain in tense moments | `ocGrain` | 0.02 | 0–0.08 | 0 / 0 | Film grain that appears only in tense moments, when a hit or a blast shakes the camera, and fades with the shake; never all the time. 0: never. |
| Plants in the wind | `ocWaving` | 1.0 | 0–2 | 0 / 0 | Bushes lean with the wind, gusts roll through them and the leaves flutter; stronger in a storm. Grass, small plants and trees sway with Viewpoint's own wind. Grass and bushes still part around anyone walking through them, even at 0. 0: no swaying of bushes. |
| Lightning | `ocLightning` | 1.0 | 0–1.5 | 0 / 0 | In a thunderstorm each lightning strike lights the world for a moment in cold, white light from one side of the sky: the whole sky flashes at once and trees and roofs stand black against it. Indoors only what you see through windows. 0: off. Works with or without True Weathers & Lighting. |
| Ground mist | `ocGroundMist` | 1.0 | 0–2 | 0 / 0 | A low, knee-high mist in calm weather at dawn, in the evening, at night and after rain (then by day too, thinner in sunshine). It drifts in patches with the wind, fills the distance near the ground and leaves the sky and the area right around you clear. Only while you are outdoors and above ground. 0: off. |
| Wet after rain | `ocWetLook` | 1.0 | 0–1.5 | 0 / 0 | After rain the ground and roofs look soaked: darker earth and asphalt, a sheen of the sky at low angles and shiny patches of standing water here and there (not on grass). Dries with the weather; not drawn while you are indoors. 0: off. |
| Raindrops on the view | `ocLensDrops` | 0.3 | 0–1 | 0 / 0 | A few small raindrops on the "lens" when you are outside in the rain, not under a roof: each lasts a few seconds, some cling and others run down, and each shows a tiny upside-down image of what is behind it. With Viewpoint's frame generation on they stay in place on the screen too (needs the Java part). 0: off. |
| Sun rays | `ocSunRays` | 0.5 | 0–1.5 | 0 / 0 | Beams of sunlight through gaps in the trees, between houses, over fences and through holes in the clouds when you look towards the sun. Weaker under clouds; none in rain, snow, fog or at night. 0: off. |
| Daylight on the game's schedule | `gameDay` | true | on/off | – / – | The sun comes up and goes down at the times the game itself uses for dawn and dusk. Off: Viewpoint's own sun times. Requires True Weathers & Lighting. |
| Light at dawn and dusk | `twilight` | 1 | 0–2 | – / – | Brightness left in the sky while the sun sits just below the horizon. 0: dark, as in Viewpoint; 1: true to life; 2: the long, bright transition of the base game. Requires True Weathers & Lighting. |
| Lamps like real fixtures | `realLights` | 1 | 0–1 | – / – | How far True Weathers' own lamp lighting takes over from Viewpoint's: street lamps, room lights and fires light their surroundings more like real fixtures. 0: Viewpoint's lamps. Read by True Weathers & Lighting, which on Viewpoint 0.1.7 does not turn it on for this pack: no effect. |
| Lamp strength indoors | `indoorLight` | 0.6 | 0.4–1.2 | – / – | Brightness of lamps inside buildings (1: the game's own level). Only with Lamps like real fixtures above 0. Read by True Weathers & Lighting, which on Viewpoint 0.1.7 does not turn it on for this pack: no effect. |
| Rain streaks on walls | `wetWalls` | true | on/off | – / – | Outside walls show patchy dark water marks while it rains. Off: walls stay dry. Read by True Weathers & Lighting, which on Viewpoint 0.1.7 does not turn it on for this pack: no effect. |
| Backlit foliage | `leafGlow` | 0.6 | 0–1 | – / – | Foliage with the sun behind it lets the light through and brightens. 0: off. Read by True Weathers & Lighting, which on Viewpoint 0.1.7 does not turn it on for this pack: no effect. |
| Ambient occlusion reach | `occlusionRadius` | 0.5 | 0.25–3 | – / – | Scales the distance at which nearby walls, objects and plants count as blocking light from the surroundings; 1 is Viewpoint's setting, roughly a tile and a half. Higher values spread a broader, softer shadow around big shapes, lower ones keep it tight. |
| Ambient occlusion depth | `occlusionStrength` | 0.7 | 0–2 | – / – | How dark the contact shadow gets where surfaces meet and beneath objects. 1: full, physically based depth; 0: no shadow. |

For testing: in single player started with `-debug` and with True Weathers loaded, the Sky tab of its Weather control
panel gets buttons for the moon phase and the mains power (they move the save's date and its power shut-off day). They
work on Viewpoint 0.1.7.

## Repository layout

| Path | What it is |
|---|---|
| `Contents/mods/DeadCountyNights/42/` | `mod.info`, poster, icon and the built jar (`media/java/client/`) |
| `Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights/` | the shader pack: `pack.properties` and `shaders/` |
| `java/` | source of the Java part and `build.sh` |
| `tools/` | generators for the Milky Way map and the bright-star table embedded in `oc_sky.frag` and `oc_grade.frag` ([tools/README.md](tools/README.md)) |
| `scripts/workshop.sh` | assembles a Steam Workshop upload folder from the committed files, jar included |
| `workshop/` | Workshop page: `workshop.txt`, description, title, tags, preview image and screenshots |

## Generators

`tools/milky_way.py` computes the Milky Way glow from a simple model of the Galaxy (star discs, a barred bulge and
clumpy dust), with no photographs or third-party sky maps. `tools/bright_stars.py` builds the table of the brightest stars
from the Yale Bright Star Catalogue, 5th Revised Ed. (public domain, not included). See [tools/README.md](tools/README.md).

## Workshop folder

```sh
bash scripts/workshop.sh <empty target folder>
```

Copies `workshop/workshop.txt`, `workshop/preview.png` and the git-tracked files under `Contents/`, including the jar.
The jar is taken from the last commit (`HEAD`), not from the working tree. It refuses to run when the repository
has uncommitted changes or the jar is missing from `HEAD`. Set `CHECK="<command>"` to run a check on the result; the
target folder is passed as its last argument.

## License

Copyright (C) 2026 Okarim

Licensed under GPL-3.0-or-later (GNU General Public License v3 or any later version), see [LICENSE](LICENSE).
A copy of it is in the mod folder (`Contents/mods/DeadCountyNights/LICENSE`), so it ships with the Workshop upload.
The star data is derived from a public-domain catalogue; the Milky Way map is computed by our own model.
Project Viewpoint, True Weathers & Lighting and ZombieBuddy are separate mods by their own authors; none of their
files are included here.
