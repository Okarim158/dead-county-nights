# Mask views of `oc_grade.frag` (developer only)

`oc_grade.frag` guesses from Viewpoint's finished picture what lights a pixel (a lamp, the flashlight, the moon, fog,
a room) and keeps the answers in masks. Later steps change those masks and read them in dozens of places, so a wrong
picture rarely says which mask went wrong. The mask view shows the masks themselves.

The shader file is
`Contents/mods/DeadCountyNights/common/shaderpacks/DeadCountyNights/shaders/oc_grade.frag`.

## Switching a view on

Insert one line right after the `#version` line of `oc_grade.frag` in the copy of the pack under test:

```glsl
#define OC_DEBUG <id>
```

`<id>` is a whole number from the tables below. The pass then returns that view instead of the picture. Nothing in
the repository defines `OC_DEBUG`, there is no option for it in `pack.properties`, and the player never sees it.
Never commit a shader with the line in it.

Without `OC_DEBUG` the preprocessor removes every line of the mask view: the shader is the same as before, token for
token, in every look and Windows HDR state. An id outside the tables stops the compilation with `#error`.

## What a view holds

- One value per colour channel, in 0..1, written as it is: no grading, grain, dither, vignette, lens drops or
  lightning. A value shown with a divisor (`lightRatio / 4`) is divided by it before it is written. Values above 1 are
  clipped.
- A pixel that the step setting a value did not visit holds 0 in that channel. The "Notes" column says when 0 is not
  the value the variable itself has there.
- Alpha is the picture's own, as in the normal pass.
- Take screenshots with `ocHdr = off`. The view is written after the Windows HDR step and replaces its result, so with
  `ocHdr` on, or on Auto with HDR found, the pass still writes the same numbers: they are not encoded for Windows' sRGB
  curve and get no HDR dither. Only the monitor then shows them through that curve, with dark values lifted.
- The game's HUD is drawn over the view as over any picture.
- View 27 is a calibration chart. Capture it once per setup and compare it with what it should hold (below) before
  trusting numbers read off a screenshot: it shows what the rest of the chain (Viewpoint's hand-over to the game, the
  game's own screen shader, the capture) does to this pass's output.

Ids are stable: an id is never reused or renumbered, a new view takes the next free id.

## Views of masks

"Line" is the line of the `OC_DBG_*` call that captures the value, in the commit that added this file. Lines move
with every edit of the shader: search for `OC_DBG_R(7,` (channel, id) to find a capture. Step names (`1b2`, `7g`) are
the step numbers in the comments of `main()`.

| Id | Ch | Variable | Meaning | Line | Range | Notes |
|---|---|---|---|---|---|---|
| 1 | R | `lampLit` | Lamp light, straight from the lamp mask (picture / albedo) | 914 | 0..1 | 0 on the sky (mask not computed) |
| 1 | G | `lampLit` | After the flashlight-on-a-pane cut (`paneBeam`) and the lit room (`roomLitN`) | 1057 | 0..1 | |
| 1 | B | `lampLit` | After the thick fog (step 1b2); what every later step reads | 1203 | 0..1 | |
| 2 | R | `strength` | Brightness of the lighting: picture / albedo, mean of 3 x 3 | 914 | 0..4, clipped at 1 | 0 on the sky |
| 2 | G | `warm` | Outdoor lamp test: stronger than the night background and warm, confirmed on the ring | 914 | 0..1 | 0 on the sky |
| 2 | B | `lightRatio / 4` | Lighting against the night background (`strength / ambient`) | 914 | ratio 0..4 | 0 on the sky; ratio 1.5 = 0.375, 3 = 0.75 |
| 3 | R | `pixIn` | The pixel is indoors (final value) | 788 | 0..1 | |
| 3 | G | `underP` | The pixel is below ground | 788 | 0..1 | |
| 3 | B | `unknownPix` | The floor plan does not hold the point (far world, sky, beyond 80 m) | 788 | 0 or 1 | |
| 4 | R | `roomLitN` | A room the game counts as lit, at night: the whole room is lamp light | 1057 | 0..1 | |
| 4 | G | `litLv` | Storey gate of the lit room: `inside` for a storey above the player's, else 1 | 1057 | 0..1 | 1 almost everywhere |
| 4 | B | `roomLit` | Weight of the lit room's floor in step 7g | 2111 | 0..1 | 0 on the sky (7g not run) |
| 5 | R | `skyK` | Fraction of sky in the pixel, before the thick fog | 677 | 0..1 | |
| 5 | G | `skyK` | The same after step 1b3 (in thick fog the sky is graded as far world) | 1214 | 0..1 | |
| 5 | B | `skyT` | How clear the sky is in front of the stars (clouds of Viewpoint's sky) | 1653 | 0..1 | 0 where step 7c did not run; the variable itself is 1 there |
| 6 | R | `isSky` | `skyK > 0.5` after step 1b3 | 1214 | 0 or 1 | before 1b3 it is view 5 R above 0.5 |
| 6 | G | `skyStarsK` | Strength of the night sky without the cloud mask | 1653 | 0..`OPTION_OC_STARS`, clipped at 1 | 0 where step 7c did not run |
| 6 | B | `k` (step 7c) | Strength of the stars and the Milky Way on this pixel | 1661 | 0..1 | 0 where it is below 0.001 |
| 7 | R | `flashFar` | The flashlight's light outdoors that obeys the night's far limit | 1025 | 0..1 | views 7-11: 0 with the flashlight off unless noted |
| 7 | G | `flashOwn` | The cone where no lamp lights the surface | 1025 | 0..1 | |
| 7 | B | `flashWet` | `flashFar` in mist, rain and snow | 1025 | 0..1 | |
| 8 | R | `flashOut` | The beam's light outdoors in dense fog, without mains power | 1025 | 0..1 | |
| 8 | G | `flashOutAll` | The beam's own share of the pixel's light (used with mains power) | 1025 | 0..1 | |
| 8 | B | `flashVeil` | The beam's glow in dense fog (drawn in step 10d) | 1203 | 0..1 | 0 where step 1b2 did not run |
| 9 | R | `flashAhead` | The flashlight's cone ahead of the camera, world pixels | 1026 | 0..1 | 0 on the sky |
| 9 | G | `flashCone` | The beam's core, sky included | 1026 | 0..1 | |
| 9 | B | `flashSky` | The sky in the cone, in mist | 1026 | 0..1 | |
| 10 | R | `paneBeam` | The beam on a window pane: the outdoors behind it beyond the beam's reach | 960 | 0..1 | |
| 10 | G | `beamK` | The beam's share of the pixel's light, for the floor of step 7g | 2111 | 0..1 | 0 on the sky |
| 10 | B | `beamS` | The faint spill round the beam's spot | 2111 | 0..0.35 | 0 on the sky |
| 11 | R | `beamNear` | Ahead of the camera and within the beam's reach, seen from a building | 960 | 0..1 | |
| 11 | G | `flashWetK` | Darkening of the beam-lit outdoors and the sky in the cone, in mist | 1534 | 0..1 | 1 = no change, also with the flashlight off |
| 11 | B | `ringRatio / 4` | Lighting on the ring round the pixel against the night background | 939 | ratio 0..4 | 0 without a ring; not zero with the flashlight off |
| 12 | R | `bright` | Light in Viewpoint's picture (the bright-point rule of step 7g) | 2111 | 0..1 | 0 on the sky |
| 12 | G | `poolK` | A lamp's pool on a moonless night with mains power (final value). With `OC_NIGHT2`: `localLit`, the local share of the pixel's light as the night steps use it | 2111 | 0..1 | 0 on the sky |
| 12 | B | `outFromIn` | The outdoors seen from a building at night | 939 | 0..1 | |
| 13 | R | `fireLit` | Fire light (a torch, a campfire) | 939 | 0..1 | |
| 13 | G | `moonPatch` | Moonlight through a window on the floor of a dark room | 939 | 0..1 | |
| 13 | B | `warmSrc` | Warm lamp light that keeps Viewpoint's colour (step 7g) | 2111 | 0..1 | 0 on the sky |
| 14 | R | `fogCover` | How much of the pixel the thick fog has replaced beyond its visual range | 1203 | 0..1 | |
| 14 | G | `fogRoom` | The same for a room seen from outdoors or a point the plan does not hold | 1203 | 0..1 | |
| 14 | B | `denseFog` | Dense fog at this pixel (visual range under 15-30 m, not below ground) | 1026 | 0..1 | |
| 15 | R | `fogK` | Amount of thick fog mixed into the pixel | 1200 | 0..1 | views 15 and 16 R: 0 where step 1b2 did not run |
| 15 | G | `roomClear` | A room that keeps its clear air | 1200 | 0..1 | |
| 15 | B | `lampNear` | Lamp light that stays readable in the fog | 1200 | 0..1 | |
| 16 | R | `beamOut` | The beam's out-and-back fog (dense fog) | 1200 | 0..1 | |
| 16 | G | `lampGlowK` | The lamps' glow in dense fog at night (drawn in step 10d) | 1203 | 0..1 | 0 where step 1b2 did not run |
| 16 | B | `farWet` | Far away in rain and fog: colour taken out (step 7g1) | 2162 | 0..1 | |
| 17 | R | `floorK` | The night's floor: the share of Viewpoint's picture the pixel keeps (final value) | 2112 | 0..1 | 0 on the sky |
| 17 | G | `whiteFar` | White light of a house's own lamps, moonless and without mains power | 1042 | 0..1 | 0 on the sky |
| 17 | B | `farDark / 1.2` | The night's darkening with the distance, without the lamps' exemption (step 7a) | 1517 | value 0..1.2 | |
| 18 | R | `nightK` (step 7g) | Outdoors at night: `(1 - day) * (1 - pixIn) * (1 - underP)` | 2112 | 0..1 | view 18: 0 on the sky |
| 18 | G | `moonless` | A night without the moon, rain and snow counted in | 2112 | 0..1 | its value before rain is a bar of view 25 |
| 18 | B | `farML` | The moonless distance given back its darkness | 2112 | 0..1 | |
| 19 | R | `nightIn` | A room at night | 2113 | 0..1 | view 19: 0 on the sky |
| 19 | G | `moonIn` | Moonlit patches in a dark room | 2113 | 0..0.55 | |
| 19 | B | `glowIn` | The faint glow round the moon's shafts in a room | 2113 | 0..1 | |
| 20 | R | `distEye / 100` | Distance from the character's eyes | 2556 | 0..100 m | 1 on the sky |
| 20 | G | `dist / 100` | Distance from the camera (far world included) | 2556 | 0..100 m | 1 on the sky |
| 20 | B | `z < 1` | The near depth holds the pixel | 2556 | 0 or 1 | 0 on the sky and on Viewpoint's far world |

## Views of pictures

| Id | Ch | Variable | Meaning | Line | Range |
|---|---|---|---|---|---|
| 21 | RGB | `src.rgb` | "Viewpoint's picture" as the last steps see it: smoothed sky (step 0), thick fog mixed in (1b2), darkened for the outdoor eye (1d); with `OC_NIGHT2` 2 also the sky's share of the light brought to a lamp-free frame's exposure (`eyeKN`), so at night it is not the picture Viewpoint handed over (that is view 22) | 2557 | 0..1 |
| 22 | RGB | `srcVP` | Viewpoint's picture as it came into the pass | 2558 | 0..1 |
| 23 | RGB | `uLight` | The game's own light on the surface (pack input `light`): lamps and the night, not the flashlight | 2559 | 0..1, clipped |
| 24 | RGB | `uAlbedo` | The surface colour without light | 2560 | 0..1 |

## Views of the light (28-36)

These views do not show a mask of the pass. They show the light on a pixel in the units of the game's light grid,
worked out in `lib/oc_light.glsl` from what Viewpoint hands to a pack: the input `light` (rgb: the game's own light on
the surface, alpha: the share of the sky that reaches the square), the sky's light in the grid (`uSkyLevel`), the
exposure and the tone curve. Viewpoint itself splits the game's light the same way (`skyPartOf` in its
`lib/shade.glsl`). All of them are 0 on the sky.

| Id | Ch | Value | Meaning | Range |
|---|---|---|---|---|
| 28 | R | alpha of `light` | The share of the sky that reaches the square | 0 deep indoors .. 1 under the open sky |
| 28 | G | sky part x 4 | The sky's part of the game's light | a moonless night's 0.15 shows as 0.6 |
| 28 | B | lamp part | The rest of the game's light: lamps | 0..1, clipped |
| 29 | R | light in the picture / 2 | Viewpoint's picture as it came, back through the tone curve and the exposure, divided by the surface colour: all the light the pixel shows | clipped at 2 |
| 29 | G | the game's light / 2 | Sky part + lamp part | |
| 29 | B | left over / 2 | Light in the picture minus the game's light: flashlight, headlights, sun and moon, bounce, the air | |
| 30 | R | sky's share | Sky part / light in the picture | 0..1 |
| 30 | G | lamps' share | Lamp part / light in the picture | 0..1 |
| 30 | B | share left over | Left over / light in the picture | 0..1 |
| 31 | R | Viewpoint's picture | Its brightness (luma) | 0..1 |
| 31 | G | the picture from `light` alone | Surface colour x the game's light, through the exposure and the tone curve | 0..1 |
| 31 | B | difference x 4 | Where the two disagree: light that is not in `light`, or the air | |
| 33 | R | share of local light | Lamps' share + the share of flashlights and headlights (`ocLightSplit` on one pixel; not `localLit`, see below the table) | 0..1 |
| 33 | G | the lamps' share | The game's lamp light as far as the picture shows it (up to 1.35 times the game's) | 0..1 |
| 33 | B | share of flashlights and headlights | What neither the game's light nor the sky's extra budget explains | 0..1 |
| 34 | R | light / the open sky's light / 4 | All the light in the picture, as a multiple of the sky's light under the open sky | a pixel lit like the open ground shows 0.25 |
| 34 | G | light over the sky's own part, the same scale | On moonlit open ground this is the moon's direct light and bounce: the budget views 33 and 34 need | |
| 34 | B | share given to the sky's extra | The part of the light the budget for the moon and for bounced light took | 0..1 |

`ocLightSplit` (in `lib/oc_light.glsl`) gives the sky its own part of the game's light first, then the lamps theirs,
then lets the sky take what is left up to a budget (the moon's direct light and bounced light, which a pack is not
given), and calls the rest flashlights and headlights. Views 33 and 34 use that budget (`ocSkyExtra`, with
`OC_SKY_BOUNCE` and `OC_SKY_MOON` in `lib/oc_light.glsl`), but they are a rough first look at one pixel, not the share
of local light the night of `OC_NIGHT2` uses (`localLit`; that one is view 12, green, with `OC_NIGHT2`). Unlike the
night's accounting they take one point instead of the mean of nine, give no budget for the air's light in fog and
mist, give the moon's budget indoors as well, do not read the headlight records, count the rest everywhere (in the
player's flashlight cone, through window panes, in the faint reflections of the night sky), divide by the plain total
light instead of at least a quarter of the open sky's light, and do not fade out by day. So view 33 can show a local
share of 0.1-0.2 where `localLit` is 0 (measured).

View 32 is a bar view like 25 and 26 (rows from the top):

| Row | Value |
|---|---|
| 0 | 0.25 |
| 1 | the sky's light in the grid x 4 (`skyL`) |
| 2 | the game's moon brightness (`uMoonLight`) |
| 3 | the moon in the sky (`moonGeo`) |
| 4 | Viewpoint's exposure, logarithmic |
| 5 | Viewpoint's eye (`uAdapted`), logarithmic |
| 6 | what a white surface under the open sky shows by the sky's light and the exposure |
| 7 | the night background the steps use (`ambient`); should be near row 6 if the steps and the exposure agree |
| 8 | row 6 for a grey surface (18 %), x 4 |
| 9 | row 7 for a grey surface (18 %), x 4 |
| 10 | Viewpoint's Contrast option / 2, as this pass has it |
| 11 | 1 when Viewpoint handed that option over, 0 when the pass uses its own default (1.25) |
| 12 | Viewpoint's Exposure option / 2; 0 when not handed over |
| 13 | Viewpoint's tone curve as (id + 1) / 4; 0 when not handed over |
| 14 | Viewpoint's Night colour option; 0 when not handed over |
| 15 | the blue share of the sky's light |

View 35 is a bar view too. It asks whether a pack's pass can read Viewpoint's block of the sky's light (`SkyLight`,
its `lib/sky_light.glsl`); if the rows are empty or make no sense, it cannot. "The body" is the sun or the moon.
"Wide log" rows show `(log10(value) + 10) / 14`: 1e-10 at the left edge, 1 at 0.71.

| Row | Value |
|---|---|
| 0 | 0.25 |
| 1 | the body's light on the ground against the sky's level there (ratio / 4) |
| 2 | that ratio, logarithmic: `(log10 + 3) / 6`, 1 in the middle |
| 3 | the body's direct light in the grid's units (the sky's light x the ratio) |
| 4 | row 3 x 4 |
| 5 | the body's light, wide log |
| 6 | the sky's level on the ground, wide log |
| 7 | the first entry of the block, wide log |
| 8 | the height of the disc lighting the scene: 0.5 = the horizon, 1 = overhead |
| 9 | the sun's strength |
| 10-12 | the red, green and blue share of the body's light |
| 13-15 | 0 |

## View 36, the cars' headlights

View 36 exists only with `OC_NIGHT2` (stage 2 is the pack's default since 2.0); with the old night
(`dev/define.sh <n> OC_NIGHT2 off`) the whole frame is magenta. It
asks whether the pass reads Viewpoint's spot records (block `SpotRecords`: the player's flashlight, the cars' low
beams and rear lamps) and whether the count the mod's Java part hands over (`uOcSpotCount`) matches them. Viewpoint
does not give a pack's pass its own count, and records past the count keep old data, so only the first
`uOcSpotCount` records may light anything.

| Part of the frame | Ch | Value | Range |
|---|---|---|---|
| everything above the strips | R | `ocHeadlights` at the pixel: the cars' low beams and rear lamps without shadows and without the surface's facing (the flashlight is left out), logarithmic | 0.01 at 0, 1 at 0.5, 100 at 1; 0 where no beam reaches |
| | G | records with a reach above 0 in the whole block, old ones included / 16 | |
| | B | `uOcSpotCount` / 16 | 0 when the Java part does not run |
| bottom 5 % (strip 1), a cell per record, 33 from the left | R | the record's reach / 64 | |
| | G | its kind / 2: flashlight 0, low beam 0.5, rear lamp 1 | |
| | B | the luma of its colour, logarithmic | 0.1 at 0, 1000 at 1 |
| the next 1 % | RGB | white over the cells the count covers | |
| the next 5 % (strip 2) | R | the record's distance from the scene's origin (the player) / 64 | |
| | G | its height / 8 + 0.5 | |
| | B | its axis' y + 0.5 (a low beam points slightly down: just under 0.5) | |

With the car's lights on, R should light the same patch of road as Viewpoint's picture (view 22) shows; after they go
off, B drops to the value without cars and R to 0 while G keeps counting the old records.

## Views of the frame's state (bars)

Views 25 and 26 show values that are the same for every pixel. The screen is cut into 16 rows from the top. Each row
is white from the left edge up to x = value (so a value of 0.5 ends in the middle of the screen) and black after it.
Along the lower edge of each row runs a ruler in blue, a step every 0.1 of the width. Row 0 is always 0.25: it tells
the first row and checks the scale. Values outside 0..1 are clipped.

Logarithmic rows show `(log10(value) + 6) / 10`: one ruler step per decade, 1e-6 at the left edge, 1e-3 at 0.3, 1 at
0.6.

View 25, time, place and light:

| Row | Value | Meaning |
|---|---|---|
| 0 | 0.25 | Fixed |
| 1 | `uNight` | Viewpoint's night |
| 2 | `day` | Sun strength x (1 - night) |
| 3 | `dayS` | The day as the sun gives it (counts the sun's height in dense fog) |
| 4 | `seenIn` | Night or half-light: the pixel decides indoors or outdoors, not the player's place |
| 5 | `smoothstep(0.1, 0.7, uNight)` | `nightK` of step 1b2 (computed again for the bar) |
| 6 | `inside` | The player is in a building (`oc_frame`) |
| 7 | `under` | The player is below ground (`oc_frame`) |
| 8 | `powerK` | Mains power at the player or a lit room |
| 9 | `smoothstep(0, 1, uOcFrame texel 1 b)` | Lit share of the player's room (computed again for the bar) |
| 10 | `unknownOut` | Points the floor plan does not hold count as outdoors |
| 11 | `ocMoonless(moonGeo, skyL)` | A night without the moon, before rain and snow (`moonlessSky` of step 7g) |
| 12 | `max(moonGeo, 0)` | The moon in the sky: lit share x height x clouds (0 also when unknown) |
| 13 | `skyL` | Sky light of the scene |
| 14 | `ambient` | Night background of the lamp mask |
| 15 | `uAdapted`, logarithmic | Brightness Viewpoint's eye has adapted to (0 when not provided) |

View 26, weather, eye and inputs:

| Row | Value | Meaning |
|---|---|---|
| 0 | 0.25 | Fixed |
| 1 | `rain` | Rain, the game's or True Weathers' |
| 2 | `storm` | Storm |
| 3 | `ocHaze()` | Haze and fog |
| 4 | `ocThickFog(rain)` | Thick fog |
| 5 | `log10(uSceneFog.y) / 4` | Far end of Viewpoint's fog: 10 m = 0.25, 100 m = 0.5, 1000 m = 0.75 |
| 6 | `uMist` | Viewpoint's mist |
| 7 | `uOvercast` | Cloud cover of Viewpoint's sky |
| 8 | `uOcGridPower` | Mains power round the player |
| 9 | `uOcFlashlight` | The flashlight is on |
| 10 | `steadyK / 2` | Steady eyes correction: 0.5 = none |
| 11 | `uExposure`, logarithmic | Viewpoint's exposure this frame |
| 12 | `uEyeSky` | Viewpoint's eye under the sky |
| 13 | `stress` | Camera shake ("strong moment") |
| 14 | `uOcPlayer.w` | The player's position is known (the mod's Java part runs) |
| 15 | `uOcFrame` texel 1 g | The player is in a building by the floor plan at the feet |

## View 27, calibration

Five rows from the top of the screen, each over the full width:

| Row | Content |
|---|---|
| 0 | Grey ramp, 0 at the left edge to 1 at the right |
| 1 | The same ramp in R alone |
| 2 | The same ramp in G alone |
| 3 | The same ramp in B alone |
| 4 | Eleven grey steps: 0, 0.1, 0.2 ... 1 |

A screenshot of it shows what happens to the pass's output on its way to the screen: a bend in row 0 or uneven steps
in row 4 mean a tone curve or clipping, colour in rows 1-3 outside their own channel means the channels are mixed
(the game's screen shader takes a little saturation off). Correct the numbers read from the other views by it.

## Adding a view

1. Take the next free id and raise the limit in the `#if OC_DEBUG < 1 || OC_DEBUG > ...` check at the end of `main()`.
2. Put `OC_DBG_R(id, value)`, `OC_DBG_G` or `OC_DBG_B` (or `OC_DBG_RGB(id, vec3)`) on a line of its own, without a
   semicolon, right after the statement that gives the mask the value to show. Not between an `if (...)` and its
   statement.
3. Add the view to the list in the comment at the end of `main()` and to the tables here.
4. Check that the shader without `OC_DEBUG` is unchanged after the preprocessor, and that the new id compiles in
   every look and Windows HDR state.

## Not checked in the game yet

The views were compiled (`glslangValidator`, every id in the 4 looks x 4 Windows HDR states) and the shader without
`OC_DEBUG` was compared with the previous commit after the preprocessor. Nothing here has been run in the game. Still
to confirm there:

- that Viewpoint loads the pack with `OC_DEBUG` defined (in a view most of the pass has no effect on the output, so
  the driver drops most uniforms and samplers);
- that row 0 of views 25-27 is at the top of the screen;
- how the output reaches a screenshot (view 27): the game's contrast, its slight desaturation, 8-bit rounding;
- that nothing after this pass (anti-aliasing, upscaling, frame generation) blurs or moves the masks;
- views 33-35: written after the first run in the game and only compiled so far.

Confirmed in the game (9 December 2026, Viewpoint 0.1.7): Viewpoint loads the pack with `OC_DEBUG` defined and reloads
it when the line changes; the alpha of the input `light` reaches the pass (view 28, red: 1.0 on open ground, about
0.5-0.75 in a hall, where the sky's part of the light is already 0); on open ground on a moonless night without lamps
the light in the picture and the game's light agree (view 29: 0.141 against 0.133; view 31: red and green equal).
