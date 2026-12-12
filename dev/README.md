# dev: test tools

One set of scripts for testing the shader pack in a test copy of the game: compile every shader variant, drive a copy
through its Lua channel, take the same screenshots every time, and compare their numbers with a reference. The pack
itself does not need any of this.

The scripts are written for WSL (bash on Windows; the game runs on Windows) and for a machine that has numbered
**test copies** of the game data folder, each started with `-cachedir`, with Viewpoint's test channel (`vptest/`) and
ZombieBuddy set up. Nothing here creates such a copy.

## Files

| File | What it does |
|---|---|
| `local.env.example` | every machine-dependent path; copy to `local.env` (ignored by git) and fill in |
| `compile.sh [shaders dir]` | glslangValidator on all 112 variants (7 passes x 4 looks x 4 Windows HDR states); `DEFINES="OC_DEBUG=3"` adds defines after `#version` |
| `compile-options.sh [shaders dir]` | `compile.sh` once more for each preprocessor branch outside that matrix, one axis at a time: night model 0 and 1, Viewpoint's tone curve as an option, air effects off, flashlight reach Short and Long, Exposure as an option, all of the pack's numeric options defined (9 runs x 112) |
| `lib.sh` | the library: Lua channel, date and hour, teleport, body turn, weather with True Weathers and without, power, moon, flashlight, checked screenshots, game count, start and stop of a copy, hot reload, mask switch, pack options, scene runner |
| `copy.sh <n> prepare\|restore\|check\|install-pack [ref]\|start\|stop\|status` | backup and restore of a copy with md5, test set-up, install of the pack from this repository, start and stop |
| `option.sh <n> <option> <value\|default>` | one of the pack's options (`ocLowMist`, `ocSunRays`, `ocAtmosphere`, `ocStars`, `ocLook`, `ocHdr` ...) in a closed copy's Viewpoint settings, checked against `pack.properties`; applies at the copy's next start (see "Pack options") |
| `define.sh <n> <NAME> <value\|off\|default>` | developer switch: puts `#define NAME value` after `#version` in the copy's installed `oc_grade.frag`. `OC_NIGHT2` (the night's model) is 2 in the shader since 2.0: `off` writes `#define OC_NIGHT2 0` (the night as before 2.0, for A/B), `1` the light accounting alone, `2` or `default` the shipped night; offline: `DEFINES="OC_NIGHT2=0" bash dev/compile.sh` |
| `masks.sh <n> <id\|off>` | mask preview: puts `#define OC_DEBUG <id>` after `#version` in the copy's installed `oc_grade.frag`, or removes it (ids: `MASKS.md`) |
| `scene.sh <n> <id> [--masks[=ids]] [--dry-run] [--out dir]` | runs one scene in the running copy; `--dry-run` only prints the commands |
| `run.sh <n> <out dir> [id...] [--masks[=ids]] [--dry-run]` | runs many scenes (default: all) in one game session |
| `compare.py <reference> <new>` | measures the screenshots, prints the table of deviations, exit code 1 when a tolerance is exceeded; `--record` writes reference numbers |
| `scenes/<id>.scene` | one file per point of the Quick test (the project's regression checklist); the id is the point's number |
| `reference/<tw\|notw>/<id>.txt` | reference numbers per scene (tracked). Full-size screenshots are not kept in git: they go to `DCN_REF_SHOTS` |
| `viewpoint-baseline.properties` | the Viewpoint settings every reference screenshot is taken with |

## Configuration

`cp dev/local.env.example dev/local.env`, then set the paths. Every script says which variable it misses.
`compile.sh` needs only `DCN_GLSLANG` and `DCN_VP_SHADERS` (an unpacked Viewpoint 0.1.7 with its `lib/` shaders);
`compare.py` needs a python with numpy and Pillow (`DCN_PYTHON`); everything else needs the copies' paths.

## Safety rules

The scripts enforce these; do not work around them.

- **Never the player's own game folder.** Only numbered copies under `DCN_COPIES` are touched. A path inside a user's
  `Zomboid` folder or inside `DCN_PLAYER_DIR` is refused.
- **Game limit.** `copy.sh start` refuses while `DCN_MAX_GAMES` games (default 2, the player's own game counts) already
  run. During a run, if more games than the limit appear, the script closes its own copy and stops.
- **Window and focus.** A copy starts only in a 1600x900 window (not full screen, not borderless) and only with the
  focus guard (`DCN_FOCUS_GUARD`), so it never takes the focus from whoever uses the computer. Never click or type into
  the copy's window; everything goes through the channel.
- **Closing.** Only the process whose PID is in the copy's `pid.txt`, and only when its command line names that copy's
  cache dir. Anything else is left alone.
- **Backup first.** `copy.sh prepare` backs the copy up before it changes anything; `restore` puts it back and checks
  md5. Restore the copy when you are done with it.
- **No frozen clock.** Nothing sets `minutesPerDay` to 9000; the hour is set again before every screenshot.
- **Lua.** Code that calls into a mod checks the function exists first (with `-debug` a Lua error stops the game).
- **Nothing goes to the Steam Workshop** from these scripts, ever, and nothing is pushed.

## The order of work

1. Changes, one reported fault at a time, each checked only in the conditions the fault was reported in.
2. A quick check, about five minutes: `compile.sh` (112 of 112), the released path identical after the preprocessor,
   the copy starts without a compile error of this pack, one screenshot.
3. The maintainer's own test in the game.
4. One full check (below) at the end, after all the changes, with True Weathers and without. Never a full check after
   each single change: it costs an hour and the next change makes it void.

When the full check forces a change of the picture, the maintainer looks at that one frame before and after, not at everything
again. When the maintainer is away (a night's work, "work without me"), step 3 does not block: the changes go on and the one
full check still comes last.

## A full check

```sh
bash dev/compile.sh                                    # 112 compilations
bash dev/compile-options.sh                            # 9 more runs: the options and the night models outside that matrix
TW=1 bash dev/copy.sh 2 prepare                        # backup, set-up, pack of the working tree
bash dev/copy.sh 2 start
bash dev/run.sh 2 /path/out/tw                         # all scenes, with True Weathers
bash dev/copy.sh 2 stop
TW=0 bash dev/copy.sh 2 prepare && bash dev/copy.sh 2 start
bash dev/run.sh 2 /path/out/notw                       # the same without True Weathers
bash dev/copy.sh 2 stop && bash dev/copy.sh 2 restore
python3 dev/compare.py dev/reference/tw /path/out/tw
python3 dev/compare.py dev/reference/notw /path/out/notw
```

Old and new pack in one session, as the bug register asks: `copy.sh <n> install-pack <commit>`, `run.sh <n> out/old`,
`copy.sh <n> install-pack`, `run.sh <n> out/new`, `compare.py out/old out/new`. While the copy runs `install-pack`
replaces only the shaders (Viewpoint reloads them with `dev=true`); a changed jar or Lua file needs a restart.

## Scene files

Plain text, one `key value` line each, `#` starts a comment. Positions are world squares of the save `DCN_WORLD`.

```
id       L1                      # the file name without .scene; the Quick test point
title    ...                     # one line
expect   ...                     # what a person should see (from the bug register)
date     1993-09-20              # calendar date; the moon line then moves it to the nearest date with that phase
hour     22.0                    # decimal hour, 21.5 = 21:30
moon     0                       # 0 new ... 4 full ... 7 (omit to keep the date's own moon)
power    0                       # grid: 0 off, 1 on
weather  clear                   # clear light_fog dense_fog light_rain rain heavy_rain storm snow blizzard cloud:0.5
                                 # preset:<True Weathers preset id>; custom:<precip>,<cloud>,<fog>[,<wind>] (below)
                                 # weather_tw / weather_notw give a variant its own
tw       both                    # both: the scene runs with True Weathers and without; only / none restrict it
settle   7                       # seconds before the first screenshot (later ones: 5)
weather_settle 18                # seconds the weather is given to settle
masks    1 3                     # mask view ids shot with --masks (MASKS.md); without the line: all of ids 1-20
tolerance luma=1.5 luma_rel=0.04 rgb=2.0 rgb_rel=0.05 grid=4.0 grid_rel=0.10 mask=2.0   # these are the defaults
step     <name> pos=x,y[,z] yaw=<rad> pitch=<rad> [flashlight=on|off] [power=0|1] [hour=h] [moon=k] [date=Y-M-D]
                [weather=name] [wet=wetness,hours] [lights=1:x0,x1,y0,y1[,z0,z1]] [switch=x,y,on|off]
                [generator=x,y] [body=<rad>] [tw=only|none] [settle=s] [dark=1]
field    <step> <name> x0 y0 x1 y1 [luma=t] [rgb=t] [mask=t]   # a rectangle in fractions of the frame (0..1)
todo     ...                     # printed as a warning on every run; a step with pos=TODO is skipped
```

Each step is one screenshot, `<id>_<step>.png`: teleport, world changes (lights, generator, wet ground, flashlight),
pose, the hour once more, wait, shot. Yaw 0 looks east, 1.5708 south; pitch below 0 looks down. `dark=1` accepts a
legitimately black frame (otherwise a blank shot stops the run). A step keeps what earlier steps set, except `body`.

- `body=<rad>` turns the character's body, and the torch in its hand, to its own direction (radians, like yaw) after
  the pose, while the camera keeps `yaw` and `pitch`: `yaw=0 body=3.1416` looks east with the torch pointing west.
  The library calls only what the player object has (`faceLocationF`, `setForwardDirection`, `setDirectionAngle`) and
  stops the scene when it has none of them or when the body's angle read back is more than 5 degrees off. After the
  shot it reads the angle again and writes a `WARNING body` line to the log when the body has turned back (for
  example towards the camera); `info.txt` has the body's angle of every shot (`angle`, in degrees). Without `body`
  the body faces `yaw`, as before.
- `weather custom:<precip>,<cloud>,<fog>[,<wind>]` (also `weather=` in a step) is a weather from numbers, each 0..1,
  for a weather no name has (rain with fog 0.45: `custom:0.52,0.92,0.45`). With True Weathers it is a custom True
  Weathers weather like the named ones (humidity 0.9, no snow, 20 C); the wind, a share of the climate's top wind
  speed, is turned into the km/h True Weathers takes, and without it the wind is 6 km/h as in every named weather.
  Without True Weathers the same numbers go to the game's climate admin values, the wind 0.3 when not given.

### Adding a scene (ten minutes)

1. Copy the nearest existing file to `dev/scenes/<id>.scene`; set the conditions from the bug register's line.
2. Poses: take them from the register or from an earlier screenshot's `info.txt`. Do not guess coordinates: write
   `pos=TODO` and a `todo` line instead.
3. `bash dev/scene.sh <n> <id> --dry-run` and read the commands.
4. Run it once in a copy, open the screenshots, and draw one to three `field` rectangles over what the point is about
   (the lamp's pool, the fog behind it, the sky). The frame as a whole and an 8 x 6 grid are always measured.
5. Record the reference (below) and commit the scene with its numbers.

## Pack options

`option.sh <n> <option> <value|default>` sets one of the options listed in `options=` of the pack's
`pack.properties` in test copy `<n>`. It writes `pack.DeadCountyNights.<option>=<value>` into the copy's
`viewpoint-live.properties` (the key is added when missing) and into each file of `DCN_EXTRA_PACK_FILES` that already
has that key, because VPFix's settings guard puts the values of its file back at every start. Before writing, the value
is checked against the option's declaration in the installed pack's `pack.properties` (the repository's when none is
installed): a number inside the option's range (a number off its step is written with a note), one of its values, or
`true`/`false` for a switch. `default` writes the option's default. Unknown options and values outside the range are
refused.

The copy must be closed. Viewpoint reads `viewpoint-live.properties` when the game starts and writes its own values
over it later: the file's header says "Edit by hand only with the game closed", Viewpoint polls only
`viewpoint-tuning.properties` for changes, and neither Viewpoint's Lua classes nor the test channel can set an option.
So `option.sh` refuses a running copy, and the new value applies at the copy's next start. There is no shader reload
to wait for, unlike `define.sh`. It also needs the backup of `copy.sh prepare`.

```sh
bash dev/copy.sh 4 stop
bash dev/option.sh 4 ocLowMist 1.0          # ground mist on (default 0)
bash dev/option.sh 4 ocStars 0              # no night sky
bash dev/copy.sh 4 start
# ... shots ...
bash dev/copy.sh 4 stop
bash dev/option.sh 4 ocLowMist default
bash dev/option.sh 4 ocStars default
```

`copy.sh prepare` sets every option back to `viewpoint-baseline.properties`, and `copy.sh restore` puts back the copy's
own settings. `DCN_DRY=1 bash dev/option.sh ...` only checks the value and prints what it would write.

## Recording the reference

With the released pack installed (`copy.sh <n> install-pack <release commit>`), once per variant:

```sh
bash dev/run.sh <n> "$DCN_REF_SHOTS/<release>/tw" --masks
python3 dev/compare.py --record "$DCN_REF_SHOTS/<release>/tw"      # writes dev/reference/tw/<id>.txt
```

Run it twice and compare the two runs with each other first: that difference is the noise of the scene (TAA, rain,
grain). A tolerance below the noise is useless; raise it in the scene's `tolerance` line or on the field.
Record again after changing a scene, `viewpoint-baseline.properties`, or anything that is meant to change the picture.

## Reading the table

```
  shot            field    metric      ref      new     diff     tol
! L1_ground       spot     luma      77.80    71.20    -6.60    3.11
  L1_ground       grid     c4r3      87.96    84.66    -3.30    8.80
```

One row per value: `luma` is mean brightness 0..255, `r g b` the mean colour, `grid` the worst cell of the 8 x 6 grid
(`c4r3` = column 4, row 3, counted from 0 at the top left), `cover_r/g/b` on a `.mask<k>` shot the share of pixels (%)
where that channel of the mask view is above half and `mean_r/g/b` that channel's mean in % (each channel of a view
is one mask, see `MASKS.md`). `!` marks a value outside its tolerance: look at that screenshot
next to the reference one. No `!` means the numbers agree, not that the picture is right: a person still looks at
the points the numbers cannot judge. `--quiet` prints only the `!` rows.

## Not tested yet

These tools were assembled from the working scripts of earlier test rounds on a day when no game copy could be
started. Verified without the game: `compile.sh`, `compare.py`, the dry runs, and `copy.sh` / `masks.sh` on a
stand-in folder. Everything that talks to a running game (`copy.sh start|stop|status`, `scene.sh`, `run.sh`, the hot
reload wait, `--masks`) still needs its first real run. `reference/` is empty until then.

Added later and checked the same way, without the game (dry runs, stand-in folders, the library's functions with a
stand-in Lua channel); not tested in the game yet:

- **`body=`**: whether the game turns the body with these calls, and whether Viewpoint's eye view or an animation
  turns it back towards the camera before the shot (look for `WARNING body` in the log and compare `angle` in
  `info.txt` with `body`). Also whether Viewpoint's torch beam follows the body or the camera: open the shot.
- **`weather custom:`**: the values reach the game (`info.txt` lists precipitation, cloud, fog and wind of every
  shot), and the wind with True Weathers comes out as the share asked for.
- **`option.sh`**: that the option takes effect at the next start of the copy. Evidence for the file and key: the
  copies keep the pack's options as `pack.DeadCountyNights.<option>` in `viewpoint-live.properties` (the keys
  `copy.sh prepare` writes), and Viewpoint's header in that file and VPFix's settings guard both say hand edits work
  only with the game closed. Check it on a screenshot (for example `ocStars 0`: no stars at night), and that
  `viewpoint-live.properties` still has the value after the copy is closed.
