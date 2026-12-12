#!/bin/bash
# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
# lib.sh: the one library of the test tools. Source it, do not run it:
#   . dev/lib.sh; copy_use <n>          binds the functions below to test copy <n> (see dev/README.md)
#
# What is here: configuration (dev/local.env), the Lua channel of a copy (chan, lua), date and hour, teleport and
# facing, weather with True Weathers and without, power, moon phase, flashlight, light switches and a generator,
# checked screenshots, the count of running games, start of a copy in a 1600x900 window with the focus guard, closing
# of the copy by its own PID only, hot reload of the installed shaders, the mask preview switch, the pack's options in
# a closed copy's Viewpoint settings, and the scene runner used by scene.sh and run.sh.
#
# Safety rules built in (dev/README.md has the full list):
#   - Only numbered copies under DCN_COPIES are ever touched; the player's own game folder is refused.
#   - A copy is not started while DCN_MAX_GAMES games already run, nor without a 1600x900 window and the focus guard.
#   - Only the process whose PID is in the copy's pid.txt AND whose command line names the copy's cache dir is closed.
#   - The clock is never frozen (no minutesPerDay 9000): the hour is set again right before every screenshot.
#   - Lua that calls into a mod (True Weathers, Viewpoint, this mod) checks that the function exists first: with
#     -debug a Lua error stops the game.
#   - DCN_DRY=1 prints every channel command instead of sending it and touches nothing.

DEV_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(dirname "$DEV_DIR")
MOD_REL=Contents/mods/DeadCountyNights
PACK_REL=$MOD_REL/common/shaderpacks/DeadCountyNights
JAR_REL=$MOD_REL/42/media/java/client/DeadCountyNights.jar
DCN_DRY=${DCN_DRY:-0}
[ "$DCN_DRY" = 1 ] && exec 3>&1

die() { echo "dev: $*" >&2; exit 1; }
_dry() { printf '%s\n' "$*" >&3; }
# nap <seconds>: sleep (fractions allowed); printed, not slept, in a dry run
nap() { if [ "$DCN_DRY" = 1 ]; then _dry "WAIT $1 s"; else sleep "$1"; fi; }

# ---------------------------------------------------------------------------------------------- configuration
# dcn_env VAR...: load dev/local.env (or the file named by DCN_ENV) and require the listed variables
dcn_env() {
    local f=${DCN_ENV:-$DEV_DIR/local.env} v miss=""
    [ -f "$f" ] || die "missing $f
  Copy dev/local.env.example to dev/local.env and set the paths of this machine.
  Needed here: $*"
    # shellcheck disable=SC1090
    . "$f"
    for v in "$@"; do [ -n "${!v:-}" ] || miss="$miss $v"; done
    [ -z "$miss" ] || die "$f: not set:$miss (see dev/local.env.example)"
}

# copy_use <n>: bind the library to copy <n>. Sets N, Z (the copy's folder), ZW (its Windows path), G_PACK and G_SH
# (the installed pack and its shaders), CH (the channel folder), PY, PSH, TASKLIST, TASKKILL.
copy_use() {
    local n=${1:-} real
    case "$n" in ''|*[!0-9]*) die "copy number expected, got '$n'" ;; esac
    if [ "$DCN_DRY" = 1 ] && [ ! -f "${DCN_ENV:-$DEV_DIR/local.env}" ]; then
        DCN_COPIES='<copies>'; DCN_COPIES_WIN='<copies>'; DCN_WINSYS='<system32>'; DCN_PYTHON=python3
    else
        dcn_env DCN_COPIES DCN_COPIES_WIN DCN_WINSYS DCN_PYTHON
    fi
    N=$n; Z=$DCN_COPIES/$n; ZW="$DCN_COPIES_WIN\\$n"
    G_PACK=$Z/viewpoint-shaderpacks/DeadCountyNights; G_SH=$G_PACK/shaders; CH=$Z/vptest
    PY=$DCN_PYTHON; PSH=$DCN_WINSYS/WindowsPowerShell/v1.0/powershell.exe
    TASKLIST=$DCN_WINSYS/tasklist.exe; TASKKILL=$DCN_WINSYS/taskkill.exe
    GAME_IMAGE=${DCN_GAME_EXE:-ProjectZomboid64.exe}; GAME_IMAGE=${GAME_IMAGE##*\\}
    HAS_TW=""; RES0=0
    [ "$DCN_DRY" = 1 ] && return 0
    [ -d "$Z" ] || die "no such copy: $Z"
    real=$(readlink -f "$Z")
    case "$real/" in */Users/*/Zomboid/*) die "refused: $Z is inside a player's own game folder" ;; esac
    if [ -n "${DCN_PLAYER_DIR:-}" ] && [ -e "$DCN_PLAYER_DIR" ]; then
        case "$real/" in "$(readlink -f "$DCN_PLAYER_DIR")"/*) die "refused: $Z is inside DCN_PLAYER_DIR" ;; esac
    fi
    [ -d "$CH" ] || die "copy $n has no test channel folder ($CH): not a prepared test copy"
    RES0=$(grep -a -c 'Screen resolution changed' "$Z/console.txt" 2>/dev/null); RES0=${RES0:-0}
}

# ---------------------------------------------------------------------------------------------- Lua channel
# chan <command>: send one command through the copy's channel (a .cmd file in vptest/in, written as .tmp and renamed),
# wait up to 60 s for the answer in vptest/out and print it. Commands the channel knows and this library uses:
# ping, lua <code>, look <yaw> <pitch>, vpshot (Viewpoint's screenshot), mouse <button> down|up, release.
chan() {
    if [ "$DCN_DRY" = 1 ]; then _dry "CHAN $1"; return 0; fi
    local f i; f="s_$(date +%s%N)"
    printf '%s' "$1" > "$CH/in/$f.tmp"; mv "$CH/in/$f.tmp" "$CH/in/$f.cmd"
    for i in $(seq 1 300); do
        [ -f "$CH/out/$f.out" ] && { cut -f2- "$CH/out/$f.out" | tr -d '\r'; return 0; }
        sleep 0.2
    done
    echo timeout; return 1
}
# lua <code>: run Lua in the game inside pcall, print what it returns ("ERR ..." on an error, "timeout" on no answer)
lua() {
    if [ "$DCN_DRY" = 1 ]; then _dry "LUA  $1"; return 0; fi
    chan "$(printf 'lua\nlocal ok, r = pcall(function()\n%s\nend)\nif ok then return r end return "ERR " .. tostring(r)' "$1")"
}
# lua_do <code>: lua for its effect; fails loudly when the answer is an error, a missing function ("NO ...") or a timeout
lua_do() {
    local r; r=$(lua "$1" | tr -d '\n')
    case "$r" in ERR*|NO\ *|timeout) echo "lua_do: $r :: $(printf '%s' "$1" | head -c 100)" >&2; return 1 ;; esac
    return 0
}

# ---------------------------------------------------------------------------------------------- time and date
# has_tw: True Weathers is loaded in the running copy (in a dry run: TW=1 or unset means yes, TW=0 no)
has_tw() {
    if [ "$DCN_DRY" = 1 ]; then [ "${TW:-1}" = 1 ]; return; fi
    [ -n "$HAS_TW" ] || HAS_TW=$(lua 'return (VTW and VTW.WeatherControl) and "tw" or "no"' | tr -d '\n')
    [ "$HAS_TW" = tw ]
}
# set_date <year> <month 1-12> <day 1-31> (the game counts months and days from 0)
set_date() { lua_do "local gt=getGameTime() gt:setYear($1) gt:setMonth($((10#$2 - 1))) gt:setDay($((10#$3 - 1))) return 1"; }
# set_hour <hour as a decimal, 21.5 = 21:30>: through True Weathers when it is loaded (it owns the clock), else the game
set_hour() {
    if has_tw; then
        lua_do "if not (VTW and VTW.WeatherControl and VTW.WeatherControl.setTime) then return 'NO VTW.WeatherControl.setTime' end
VTW.WeatherControl.setTime($1) return 1"
    else lua_do "getGameTime():setTimeOfDay($1) return 1"; fi
}
# time_run: the clock at one game day per real hour, so weather settles; the hour is set again before every shot
time_run() { lua_do 'getGameTime():setMinutesPerDay(60) return 1'; }
# Freezing the clock (minutesPerDay 9000) is forbidden by the project's copy rules. These stubs make an old script fail.
time_stop() { echo "lib.sh: freezing the clock is forbidden; set the hour again before each shot" >&2; return 1; }
stoj() { time_stop; }
# set_season <year> <month 1-12> <day 1-31>: the erosion season (leaves, bare trees) for that date
set_season() {
    lua "local e=ErosionMain.getInstance() e:getSeasons():setDay($((10#$3 - 1)),$((10#$2 - 1)),$1) e:mainTimer()
pcall(function() e:DebugUpdateMapNow() end) return e:getSeasons():getSeason()"
}

# ---------------------------------------------------------------------------------------------- player
# tp <x> <y> [z]
tp() {
    lua_do "local p=getPlayer() if not p then return 'NO player' end
p:setX($1) p:setY($2) p:setZ(${3:-0}) p:setLastX($1) p:setLastY($2) p:setLastZ(${3:-0}) return 1"
}
# face <yaw rad>: head and body towards yaw (0 = east, 1.5708 = south)
face() {
    lua_do "local p=getPlayer() if not p then return 'NO player' end local a=$1
p:faceLocationF(p:getX()+5*math.cos(a), p:getY()+5*math.sin(a))
pcall(function() p:setForwardDirection(math.cos(a), math.sin(a)) end)
pcall(function() p:setDirectionAngle(math.deg(a)) end) return 1"
}
# _angle_off <degrees> <radians>: how far apart the two directions are, in degrees (0..180)
_angle_off() {
    awk -v g="$1" -v r="$2" 'BEGIN { d = g - r * 57.2957795; d -= 360 * int(d / 360); if (d < 0) d += 360
        if (d > 180) d = 360 - d; printf "%.1f", d }'
}
# body_angle: the direction of the character's body in degrees, as the game reports it (empty in a dry run)
body_angle() {
    lua "local p=getPlayer() if not p then return 'NO player' end
if not p.getDirectionAngle then return 'NO IsoPlayer.getDirectionAngle' end return string.format('%.1f', p:getDirectionAngle())" | tr -d '\n'
}
# body_turn <yaw rad>: the character's body (and the torch in its hand) towards yaw, independently of the camera.
# The calls of face, each one only when the player object has it; fails when it has none of them, or when the body's
# angle read back afterwards is more than 5 degrees off. The camera is not touched: pose and shoot aim it with look.
body_turn() {
    local r d
    r=$(lua "local p=getPlayer() if not p then return 'NO player' end local a=$1 local n=0
if p.faceLocationF then p:faceLocationF(p:getX()+5*math.cos(a), p:getY()+5*math.sin(a)) n=n+1 end
if p.setForwardDirection then pcall(function() p:setForwardDirection(math.cos(a), math.sin(a)) end) n=n+1 end
if p.setDirectionAngle then p:setDirectionAngle(math.deg(a)) n=n+1 end
if n == 0 then return 'NO IsoPlayer.faceLocationF, setForwardDirection or setDirectionAngle' end
if not p.getDirectionAngle then return 'NO IsoPlayer.getDirectionAngle' end
return string.format('%.1f', p:getDirectionAngle())" | tr -d '\n')
    [ "$DCN_DRY" = 1 ] && return 0
    case "$r" in ''|ERR*|NO\ *|timeout) echo "body_turn: the body could not be turned: ${r:-no answer}" >&2; return 1 ;; esac
    d=$(_angle_off "$r" "$1")
    awk -v d="$d" 'BEGIN { exit !(d <= 5) }' && return 0
    echo "body_turn: asked for $1 rad, the game reports a body angle of $r degrees ($d degrees off)" >&2; return 1
}
# body_check <yaw rad>: after a shot, warn (stderr and the log) when the body no longer faces yaw: something turned it
# back towards the camera between body_turn and the shot (the eye view, an animation), so the shot does not show the pose
body_check() {
    local r d
    r=$(body_angle); [ "$DCN_DRY" = 1 ] && return 0
    case "$r" in ''|ERR*|NO\ *|timeout) echo "$(date +%T) WARNING body_check: ${r:-no answer}" | tee -a "${LOG:-/dev/null}" >&2; return 0 ;; esac
    d=$(_angle_off "$r" "$1")
    awk -v d="$d" 'BEGIN { exit !(d > 5) }' || return 0
    echo "$(date +%T) WARNING body: asked for $1 rad, at the shot the body is at $r degrees ($d degrees off)" | tee -a "${LOG:-/dev/null}" >&2
}
# look <yaw> <pitch>: the camera (radians; pitch below 0 looks down)
look() { chan "look $1 $2" >/dev/null; }
# pose <x> <y> <z> <yaw> <pitch>: stand there, body and camera to yaw
pose() { tp "$1" "$2" "$3"; nap 1; face "$4"; tp "$1" "$2" "$3"; face "$4"; look "$4" "$5"; }
# flashlight <true|false>: a hand torch in the primary hand (added when missing), battery full, on or off
flashlight() {
    lua_do "local p=getPlayer() if not p then return 'NO player' end local it=p:getPrimaryHandItem()
if not it or it:getFullType()~='Base.HandTorch' then it=instanceItem('Base.HandTorch') p:getInventory():AddItem(it) p:setPrimaryHandItem(it) end
it:setActivated($1) pcall(function() it:setBatteryPower(1) it:setUsedDelta(1) end) return tostring(it:isActivated())"
}

# ---------------------------------------------------------------------------------------------- world state
# power <0|1>: the grid (the sandbox shut-off day and the world's hydro power flag)
power() {
    if [ "$1" = 1 ]; then lua_do 'getSandboxOptions():getOptionByName("ElecShutModifier"):setValue(14) getWorld():setHydroPowerOn(true) return 1'
    else lua_do 'getSandboxOptions():getOptionByName("ElecShutModifier"):setValue(0) getWorld():setHydroPowerOn(false) return 1'; fi
}
# moon <0..7>: 0 new, 2 first quarter, 4 full; moves the calendar to the nearest date with that phase (this mod's
# DCNMoon, debug mode only), so call it after set_date
moon() { lua_do "if not (DCNMoon and DCNMoon.set) then return 'NO DCNMoon.set' end return DCNMoon.set($1)"; }
# wet <wetness 0..1> <hours since rain>: True Weathers' wet ground (does nothing without True Weathers)
wet() {
    has_tw || return 0
    lua_do "if not (VTWJ and VTWJ.setWetness and VTWJ.setSinceRain) then return 'NO VTWJ.setWetness' end
VTWJ.setWetness($1) VTWJ.setSinceRain($2) return 1"
}
# lights <0|1> <x0> <x1> <y0> <y1> [z0 z1]: every light switch in the box off or on; prints "on/all"
lights() {
    lua "local c=getCell() local n,on=0,0 for x=$2,$3 do for y=$4,$5 do for z=${6:-0},${7:-0} do local s=c:getGridSquare(x,y,z)
if s then local ob=s:getObjects() for i=0,ob:size()-1 do local o=ob:get(i) if instanceof(o,'IsoLightSwitch') then n=n+1
pcall(function() o:setActive($([ "$1" = 1 ] && echo true || echo false)) end) if o:isActivated() then on=on+1 end end end end end end end
return on..'/'..n"
}
# light_switch <x> <y> <true|false>: the light switch on one square
light_switch() {
    lua "local s=getCell():getGridSquare($1,$2,0) if not s then return 'NO square' end local ob=s:getObjects()
for i=0,ob:size()-1 do local o=ob:get(i) if instanceof(o,'IsoLightSwitch') then o:setActive($3) return tostring(o:isActivated()) end end
return 'NO switch'"
}
# generator <x> <y>: a generator on that square (placed when none), connected, full, running
generator() {
    lua "local c=getCell() local s=c:getGridSquare($1,$2,0) if not s then return 'NO square' end local g=s:getGenerator()
if not g then g=IsoGenerator.new(instanceItem('Base.Generator'), c, s) end
pcall(function() g:setConnected(true) end) pcall(function() g:setFuel(100) end) pcall(function() g:setCondition(100) end)
g:setActivated(true) return string.format('gen %s fuel %s', tostring(g:isActivated()), tostring(g:getFuel()))"
}

# ---------------------------------------------------------------------------------------------- weather
# tw_custom <precip> <cloud> <fog> <snow true|false> <hour> <temp> [wind 0..1]: a custom True Weathers weather at that
# hour. True Weathers takes the wind in km/h and divides it by the climate's top wind speed (getMaxWindspeedKph, 120
# when it has none); a wind given here as 0..1 is multiplied by the same number, so the game gets that share. Without
# it: 6 km/h, as every named weather.
tw_custom() {
    local pre="" wind=6
    if [ -n "${7:-}" ]; then
        pre="local cm=getClimateManager() local mw=(cm and cm.getMaxWindspeedKph and cm:getMaxWindspeedKph()) or 120
"
        wind="$7*mw"
    fi
    lua_do "${pre}local W=VTW and VTW.WeatherControl
if not (W and W.stopWeather and W.applyPreset and W.setTime) then return 'NO VTW.WeatherControl' end
W.stopWeather() W.applyPreset({id='c', name='Custom', precip=$1, wind=$wind, cloud=$2, fog=$3, hum=0.9, stop=true, snow=$4, temp=$6}, 2)
W.setTime($5) return 1"
}
# tw_preset <id> <hour>: one of True Weathers' own presets (clear, fog, densefog, heavy, severe, blizzard ...)
tw_preset() {
    lua_do "local W=VTW and VTW.WeatherControl
if not (W and W.stopWeather and W.applyPreset and W.setTime and W.PRESETS) then return 'NO VTW.WeatherControl' end
local hit=false W.stopWeather() for _, p in ipairs(W.PRESETS) do if p.id == '$1' then W.applyPreset(p, 2) hit=true end end
W.setTime($2) if not hit then return 'NO preset $1' end return 1"
}
# climate <precip> <fog> <wind> <cloud> <snow 0|1> <temp>: without True Weathers, the game's climate admin values
# (what the debug "Climate debugger" sets)
climate() {
    lua_do "local cm = getClimateManager() cm:stopWeatherAndThunder()
for i = 0, 12 do cm:getClimateFloat(i):setEnableAdmin(false) end cm:getClimateBool(0):setEnableAdmin(false)
local function f(i, v) local c = cm:getClimateFloat(i) c:setEnableAdmin(true) c:setAdminValue(v) end
f(3, $1) f(5, $2) f(6, $3) f(8, $4) f(4, $6) local b = cm:getClimateBool(0) b:setEnableAdmin(true) b:setAdminValue($5 == 1)
return 1"
}
# _weather_nums <precip,cloud,fog[,wind]>: the numbers of weather custom:..., each 0..1, into CW_P CW_C CW_F CW_W
# (CW_W empty when no wind is given); fails with a message on anything else
_weather_nums() {
    local a b c d e n
    IFS=, read -r a b c d e <<< "$1"
    [ -n "$c" ] && [ -z "$e" ] || { echo "weather: custom:$1: give precip,cloud,fog[,wind], each 0..1" >&2; return 1; }
    for n in "$a" "$b" "$c" ${d:+"$d"}; do
        case "$n" in ''|.|*[!0-9.]*|*.*.*) echo "weather: custom:$1: '$n' is not a number 0..1" >&2; return 1 ;; esac
        awk -v v="$n" 'BEGIN { exit !(v + 0 <= 1) }' || { echo "weather: custom:$1: $n is above 1" >&2; return 1; }
    done
    CW_P=$a; CW_C=$b; CW_F=$c; CW_W=$d
}
# weather <name> <hour> [settle s]: the same named weather with True Weathers (custom values or a preset) and without
# (climate admin values). The clock runs while the weather settles, then the hour is set again.
# Names: clear light_fog dense_fog light_rain rain heavy_rain storm snow blizzard, cloud:<0..1> (dry, that cloud
# cover), preset:<id> (a True Weathers preset as it is; True Weathers only), custom:<precip>,<cloud>,<fog>[,<wind>]
# (each 0..1, no snow, 20 C; without the wind: 6 km/h with True Weathers, 0.3 without, as the named rain).
weather() {
    local w=$1 h=$2 s=${3:-18} c
    case $w in custom:*) _weather_nums "${w#custom:}" || return 1 ;; esac
    time_run
    if has_tw; then
        case $w in
            clear)      tw_custom 0 0.05 0 false "$h" 15 ;;
            light_fog)  tw_custom 0 0.4 0.35 false "$h" 12 ;;
            dense_fog)  tw_custom 0 0.6 1.0 false "$h" 10 ;;
            light_rain) tw_custom 0.2 0.8 0.02 false "$h" 12 ;;
            rain)       tw_custom 0.55 0.9 0.05 false "$h" 12 ;;
            heavy_rain) tw_custom 1.0 1.0 0.15 false "$h" 12 ;;
            snow)       tw_custom 0.5 0.9 0.1 true "$h" -5 ;;
            storm)      tw_preset severe "$h" ;;
            blizzard)   tw_preset blizzard "$h" ;;
            cloud:*)    tw_custom 0 "${w#cloud:}" 0 false "$h" 8 ;;
            preset:*)   tw_preset "${w#preset:}" "$h" ;;
            custom:*)   tw_custom "$CW_P" "$CW_C" "$CW_F" false "$h" 20 "$CW_W" ;;
            *) echo "weather: unknown name $w" >&2; return 1 ;;
        esac || return 1
    else
        set_hour "$h"
        case $w in
            clear)      climate 0 0 0.1 0.05 0 15 ;;
            light_fog)  climate 0 0.35 0.05 0.4 0 12 ;;
            dense_fog)  climate 0 1.0 0.05 0.6 0 10 ;;
            light_rain) climate 0.2 0.02 0.2 0.8 0 12 ;;
            rain)       climate 0.55 0.05 0.3 0.9 0 12 ;;
            heavy_rain) climate 1.0 0.15 0.5 1.0 0 12 ;;
            snow)       climate 0.5 0.1 0.3 0.9 1 -5 ;;
            storm)      climate 1.0 0.1 0.9 1.0 0 14 ;;
            blizzard)   climate 1.0 0.5 1.0 1.0 1 -12 ;;
            cloud:*)    c=${w#cloud:}; climate 0 0 0.1 "$c" 0 15 ;;
            preset:*)   echo "weather: $w needs True Weathers; give the scene a weather_notw line" >&2; return 1 ;;
            custom:*)   climate "$CW_P" "$CW_F" "${CW_W:-0.3}" "$CW_C" 0 20 ;;
            *) echo "weather: unknown name $w" >&2; return 1 ;;
        esac || return 1
    fi
    nap "$s"; set_hour "$h"; nap 1
}
# conditions: one line with what the game has now (hour, date, weather values, power, moon, player, flashlight)
conditions() {
    lua 'local cm=getClimateManager() local gt=getGameTime() local p=getPlayer() local it=p and p:getPrimaryHandItem()
local m=(DCNMoon and DCNMoon.describe) and DCNMoon.describe() or "-"
return string.format("%.2f h, %d-%02d-%02d, precip %.2f snow %s fog %.2f cloud %.2f wind %.2f temp %.1f, power %s, TW %s, at %.1f,%.1f,%d angle %.1f, flashlight %s | %s",
gt:getTimeOfDay(), gt:getYear(), gt:getMonth()+1, gt:getDay()+1, cm:getPrecipitationIntensity(), tostring(cm:getPrecipitationIsSnow()),
cm:getFogIntensity(), cm:getCloudIntensity(), cm:getWindIntensity(), cm:getTemperature(), tostring(getWorld():isHydroPowerOn()), tostring(VTW ~= nil),
p and p:getX() or -1, p and p:getY() or -1, p and p:getZ() or -1, p and p:getDirectionAngle() or 0, tostring(it and it:isActivated()), m)' | tr -d '\n'
}

# ---------------------------------------------------------------------------------------------- screenshots
# stop_run <reason>: stop the script with exit code 9 (the copy is left running)
stop_run() { echo "$(date +%T) STOP: $*" | tee -a "${LOG:-/dev/null}" >&2; exit 9; }
# shot_raw <png>: Viewpoint's own screenshot (the frame without the game's UI), copied to <png>
shot_raw() {
    if [ "$DCN_DRY" = 1 ]; then _dry "CHAN vpshot   -> $1"; return 0; fi
    local before now f n k s1 s2
    before=$(ls -t "$Z/viewpoint-shots" 2>/dev/null | head -1)
    chan vpshot >/dev/null
    for n in $(seq 1 40); do
        now=$(ls -t "$Z/viewpoint-shots" 2>/dev/null | head -1)
        if [ -n "$now" ] && [ "$now" != "$before" ]; then
            f="$Z/viewpoint-shots/$now"; s1=-1
            for k in $(seq 1 20); do
                sleep 0.3; s2=$(stat -c %s "$f" 2>/dev/null || echo 0)
                [ "$s2" = "$s1" ] && [ "$s2" -gt 0 ] && break; s1=$s2
            done
            cp "$f" "$1"; for k in 1 2 3 4 5; do rm -f "$f" 2>/dev/null && break; sleep 0.5; done
            return 0
        fi
        sleep 0.25
    done
    return 1
}
# shot_bad <png>: prints why the shot is unusable (wrong size, blank, white), nothing when it is fine.
# DARK_OK=1 lets a legitimately black frame through (a basement, a room without light): only the size is checked.
shot_bad() {
    "$PY" - "$1" "${DARK_OK:-0}" "${SHOT_W:-1600}" "${SHOT_H:-900}" <<'PYC'
import sys
from PIL import Image
import numpy as np
f, dark, w, h = sys.argv[1], sys.argv[2] == '1', int(sys.argv[3]), int(sys.argv[4])
im = Image.open(f); a = np.asarray(im.convert('RGB')).astype(float)
ok = im.size == (w, h)
if ok and not dark:
    ok = a.max() > 4 and a.mean() < 250 and (a.min(axis=2) >= 252).mean() < 0.5
print('' if ok else 'BAD SHOT %s %dx%d mean %.1f max %.0f' % (f.split('/')[-1], im.size[0], im.size[1], a.mean(), a.max()))
PYC
}
# shot <png>: a checked screenshot. Two tries; stops the run when the shot is missing or bad, or when the game logged
# "Screen resolution changed" since copy_use (the window was resized: every later shot would be a different frame).
shot() {
    [ "$DCN_DRY" = 1 ] && { shot_raw "$1"; return 0; }
    local n r
    for n in 1 2; do
        shot_raw "$1" || { [ $n = 2 ] && stop_run "no screenshot for $1"; continue; }
        [ "$(grep -a -c 'Screen resolution changed' "$Z/console.txt")" -gt "$RES0" ] \
            && stop_run "Screen resolution changed in console.txt ($1)"
        r=$(shot_bad "$1"); [ -z "$r" ] && return 0
        echo "$(date +%T) $r (try $n)" >> "${LOG:-/dev/null}"
        [ $n = 2 ] && stop_run "$r"
        sleep 2
    done
}
# shoot <png> <yaw> <pitch> [settle s]: aim the camera, let the picture settle, aim again, checked screenshot
shoot() { look "$2" "$3"; nap "${4:-${SETTLE:-5}}"; look "$2" "$3"; nap 0.5; shot "$1"; }

# ---------------------------------------------------------------------------------------------- processes
# game_pids: PIDs of every running game on this machine (the player's own game included)
game_pids() {
    "$TASKLIST" /FI "IMAGENAME eq $GAME_IMAGE" /FO CSV /NH 2>/dev/null | tr -d '\r' | grep -a -F "$GAME_IMAGE" | cut -d'"' -f4
}
games_count() { game_pids | grep -c . ; }
# copy_pid: the PID in the copy's pid.txt; copy_alive: that PID is a running game
copy_pid() { [ -f "$Z/pid.txt" ] && tr -d '\r\n ' < "$Z/pid.txt"; }
copy_alive() {
    local p; p=$(copy_pid); [ -n "$p" ] || return 1
    "$TASKLIST" /FI "PID eq $p" /FO CSV /NH 2>/dev/null | grep -q -a -F "$GAME_IMAGE"
}
# foreign_games: PIDs of running games that are in no copy's pid.txt (the player's own game, as a rule)
foreign_games() {
    local ours p; ours=" $(cat "$DCN_COPIES"/[0-9]*/pid.txt 2>/dev/null | tr -d '\r' | tr '\n' ' ') "
    game_pids | while read -r p; do case "$ours" in *" $p "*) ;; *) echo "$p" ;; esac; done
}
# copy_owns_pid <pid>: the process was started with this copy's cache dir (read from its command line)
copy_owns_pid() {
    local cl
    cl=$("$PSH" -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \"ProcessId=$1\").CommandLine" < /dev/null | tr -d '\r')
    case "${cl,,}" in *"-cachedir=${ZW,,}"|*"-cachedir=${ZW,,} "*|*"-cachedir=${ZW,,}\""*) return 0 ;; esac
    return 1
}
# limit_check: fails when DCN_MAX_GAMES (default 2) games already run. Call it before a start.
limit_check() {
    local c
    # no answer from tasklist at all (wrong DCN_WINSYS, no Windows interop) must not read as "no game runs"
    "$TASKLIST" /FO CSV /NH 2>/dev/null | grep -q -a . \
        || { echo "REFUSED: $TASKLIST gives no answer, the number of running games is unknown" >&2; return 1; }
    c=$(games_count)
    [ "$c" -lt "${DCN_MAX_GAMES:-2}" ] && return 0
    echo "REFUSED: $c games already run (limit ${DCN_MAX_GAMES:-2}): PIDs $(game_pids | tr '\n' ' ')" >&2; return 1
}
# limit_watch: during a run. More games than the limit (someone started one) -> close OUR copy and stop the run.
limit_watch() {
    [ "$DCN_DRY" = 1 ] && return 0
    local c; c=$(games_count)
    [ "$c" -le "${DCN_MAX_GAMES:-2}" ] && return 0
    echo "$(date +%T) $c games run (limit ${DCN_MAX_GAMES:-2}): closing copy $N" | tee -a "${LOG:-/dev/null}" >&2
    stop_copy; exit 9
}
# guard_status: is the focus guard running for the copy's PID
guard_status() {
    local p g; p=$(copy_pid); g=${DCN_FOCUS_GUARD##*\\}; g=${g%.ps1}
    "$PSH" -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { \$_.CommandLine -like '*$g*' -and \$_.CommandLine -like '* $p *' -and \$_.ProcessId -ne \$PID } | ForEach-Object { \$_.ProcessId }" < /dev/null \
        | tr -d '\r' | grep -q '[0-9]' && echo "focus guard OK (game $p)" || { echo "focus guard MISSING (game $p)"; return 1; }
}
guard_start() {
    "$PSH" -NoProfile -Command "Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','$DCN_FOCUS_GUARD','$1','${DCN_FOCUS_GUARD_SECONDS:-14400}'" < /dev/null >/dev/null 2>&1
}
# window_ok: the copy's options.ini asks for a 1600x900 window, not full screen, not borderless
window_ok() {
    local o k; o=$(tr -d '\r' < "$Z/options.ini")
    for k in width=1600 height=900 fullScreen=false borderless=false; do
        echo "$o" | grep -q -x "$k" || { echo "options.ini of copy $N: expected $k (run: dev/copy.sh $N prepare)" >&2; return 1; }
    done
}
# stop_copy: close THIS copy only: the PID from its pid.txt, and only when that process was started with its cache dir
stop_copy() {
    local p i; p=$(copy_pid)
    [ -n "$p" ] || { echo "copy $N: no pid.txt, nothing closed"; return 1; }
    copy_alive || { echo "copy $N is not running (pid.txt: $p)"; return 0; }
    copy_owns_pid "$p" || { echo "REFUSED: PID $p from pid.txt was not started with -cachedir=$ZW; nothing closed" >&2; return 1; }
    "$TASKKILL" /PID "$p" /F 2>&1 | tr -d '\r'
    for i in $(seq 1 30); do copy_alive || break; sleep 2; done
    copy_alive && { echo "copy $N: PID $p still runs" >&2; return 1; }
    echo "copy $N closed (PID $p)"
}
# no_debug_ui: the Lua debugger window and the debug console stay closed on an error
no_debug_ui() {
    lua 'pcall(function() UIManager.setShowLuaDebuggerOnError(false) end)
pcall(function() UIManager.getDebugConsole():setVisible(false) end) return 1' >/dev/null
}
# start_copy: launch the copy with -debug and its cache dir, focus guard on, load the save DCN_WORLD, eye view,
# godmode, zombies do not attack, a hand torch (off), clothes. Refuses: game limit reached, the copy already runs,
# window not 1600x900. Exit codes: 1 refused or failed, 2 ZombieBuddy's approval window is waiting, 3 process vanished.
start_copy() {
    dcn_env DCN_GAME_EXE DCN_FOCUS_GUARD DCN_COPIES DCN_COPIES_WIN DCN_WINSYS
    local gdir=${DCN_GAME_EXE%\\*} args pid i v cfg
    copy_alive && { echo "copy $N already runs (PID $(copy_pid))" >&2; return 1; }
    limit_check || return 1
    window_ok || return 1
    args="-debug -cachedir=$ZW"
    if [ -n "${DCN_EXE_CONFIG:-}" ]; then
        # shellcheck disable=SC2059
        cfg=$(printf "$DCN_EXE_CONFIG" "$N")
        [ -f "$(wslpath -u "$gdir")/$cfg" ] && args="-pzexeconfig $cfg $args"
    fi
    echo "mods: $(grep 'mod =' "$Z/mods/default.txt" | tr -d ' ,\r' | cut -d= -f2 | tr '\n' ' ')"
    rm -f "$CH/in/"* "$CH/out/"* 2>/dev/null
    pid=$("$PSH" -NoProfile -Command "\$env:SteamAppId='108600'; \$env:SteamGameId='108600'; (Start-Process -FilePath '$DCN_GAME_EXE' -WorkingDirectory '$gdir' -ArgumentList '$args' -PassThru).Id" < /dev/null | tr -d '\r\n')
    case "$pid" in ''|*[!0-9]*) echo "start failed: no PID ($pid)" >&2; return 1 ;; esac
    echo "$pid" > "$Z/pid.txt"; echo "copy $N: PID $pid $(date +%T)"
    guard_start "$pid"; sleep 3
    guard_status || { guard_start "$pid"; sleep 3; guard_status || { echo "no focus guard: closing the copy" >&2; stop_copy; return 1; }; }
    HAS_TW=""
    for i in $(seq 1 120); do
        sleep 3
        grep -a -q 'Waiting for Java mods approval' "$Z/console.txt" 2>/dev/null && { echo "ZombieBuddy approval window is waiting" >&2; return 2; }
        copy_alive || { echo "process vanished" >&2; return 3; }
        [ "$(lua 'return (MainScreen and MainScreen.instance and not getPlayer()) and "menu" or "no"' | tr -d '\n')" = menu ] && break
    done
    echo "menu $(date +%T)"; sleep 5
    lua "getWorld():setGameMode('Sandbox') getWorld():setMap('DEFAULT') getWorld():setWorld('${DCN_WORLD:-demo}')
GameWindow.doRenderEvent(false) forceChangeState(LoadingQueueState.new()) return 1" >/dev/null
    for i in $(seq 1 200); do [ "$(lua 'return getPlayer() and "yes" or "no"' | tr -d '\n')" = yes ] && break; sleep 3; done
    [ "$(lua 'return getPlayer() and "yes" or "no"' | tr -d '\n')" = yes ] || { echo "the save did not load" >&2; return 1; }
    sleep 5
    # "Click to start": a click through the channel (not through the window), until the game's HUD exists
    for i in $(seq 1 40); do
        [ "$(lua 'return (ISEquippedItem and ISEquippedItem.instance) and "hud" or "no"' | tr -d '\n')" = hud ] && break
        chan 'mouse 0 down' >/dev/null; sleep 0.4; chan 'mouse 0 up' >/dev/null; sleep 3
    done
    chan release >/dev/null; echo "in game $(date +%T)"
    lua 'pcall(function() getCore():setOptionPauseOnFocusloss(false) end) UIManager.getSpeedControls():SetCurrentGameSpeed(1) return 1' >/dev/null
    no_debug_ui
    for i in 1 2 3; do
        v=$(lua 'if not (Viewpoint and Viewpoint.View and Viewpoint.View.next) then return "NO Viewpoint.View" end return Viewpoint.View.next()' | tr -d '\n')
        [ "$v" = third ] && break
        lua 'if Viewpoint and Viewpoint.View and Viewpoint.View.cycle then Viewpoint.View.cycle() end return 1' >/dev/null; sleep 2
    done
    echo "next view: $v (third = the eye view is on)"
    lua 'local p=getPlayer() p:setGodMod(true) p:setZombiesDontAttack(true) p:setGhostMode(false) p:setInvisible(false) p:setNoClip(false)
Events.OnTick.Add(function() local q=getPlayer() if q then q:setFallTime(0) end end) return "ok"' >/dev/null
    flashlight false
    echo "clothes: $(lua 'local p=getPlayer() local inv=p:getInventory() local n=0
for _, v in ipairs({"Tshirt_DefaultTEXTURE_TINT","Shirt_Lumberjack","Trousers_Denim","Socks_Ankle","Shoes_BlackBoots","Jacket_Padded","Belt2","Gloves_LeatherGloves"}) do
  pcall(function() local it = inv:AddItem("Base." .. v) if it then p:setWornItem(it:getBodyLocation(), it) n = n + 1 end end) end
pcall(function() p:resetModelNextFrame() end) pcall(function() triggerEvent("OnClothingUpdated", p) end) return n')"
    lua 'pcall(function() local w=getPlayerInfoPanel(0) if w then w:setVisible(false) end end) return 1' >/dev/null
    no_debug_ui
    copy_report
    echo "start ready $(date +%T)"
}
# copy_report: what the running copy has: compile errors, mods, True Weathers, window size, focus guard, clock speed
# ("falling back" is counted in Viewpoint's lines only: the game prints the same words about its recipes)
copy_report() {
    echo "console: $(grep -a -c 'did not compile' "$Z/console.txt") x did not compile ($(grep -a 'did not compile' "$Z/console.txt" | grep -a -c DeadCountyNights) DCN), $(grep -a '\[Viewpoint\]' "$Z/console.txt" | grep -a -c 'falling back') x falling back, $(grep -a -c 'Wrong component type or count' "$Z/console.txt") x Wrong component"
    echo "active mods: $(lua 'local l=getActivatedMods() local t={} for i=0,l:size()-1 do t[#t+1]=l:get(i) end return table.concat(t," ")')"
    echo "True Weathers: $(lua 'return tostring(VTW ~= nil)') DCNMoon: $(lua 'return tostring(DCNMoon ~= nil)') debug: $(lua 'return tostring(isDebugEnabled())')"
    echo "window: $(lua 'return tostring(getCore():getScreenWidth()).."x"..tostring(getCore():getScreenHeight())') minutesPerDay $(lua 'return tostring(getGameTime():getMinutesPerDay())')"
    guard_status
}

# ---------------------------------------------------------------------------------------------- shaders, hot reload
# reload_wait <console line count before the change>: wait until Viewpoint (dev=true) has reloaded the changed shaders;
# fails on "did not compile" / "falling back" and when no reload line shows up in 100 s
reload_wait() {
    local n0=$1 i L n last=0
    for i in $(seq 1 100); do
        L=$(tail -n +"$((n0 + 1))" "$Z/console.txt" | grep -a '\[Viewpoint\]' | grep -a -i "shader reload\|did not compile\|falling back")
        case "$L" in *"did not compile"*|*"falling back"*) echo "COMPILE ERROR: $(echo "$L" | tail -3)" >&2; return 1 ;; esac
        n=$(echo -n "$L" | grep -c .)
        if [ "$n" -gt 0 ]; then [ "$n" = "$last" ] && [ "$i" -gt 4 ] && { sleep 1.5; return 0; }; last=$n; fi
        sleep 1
    done
    echo "no shader reload seen (is dev=true in the copy's viewpoint.properties?)" >&2; return 1
}
# shaders_put <shaders dir>: make the installed shaders equal to that folder; waits for the reload when the copy runs
shaders_put() {
    local n0 ch
    [ -f "$1/oc_grade.frag" ] || { echo "shaders_put: no oc_grade.frag in $1" >&2; return 1; }
    if [ "$DCN_DRY" = 1 ]; then _dry "FILE sync $1/ -> $G_SH/ (hot reload)"; return 0; fi
    n0=$(wc -l < "$Z/console.txt" 2>/dev/null || echo 0)
    ch=$(rsync -rc --delete --itemize-changes "$1/" "$G_SH/" | grep -c .)
    [ "$ch" = 0 ] && return 0
    copy_alive || return 0
    reload_wait "$n0"
}
# mask_set <id|off>: put "#define OC_DEBUG <id>" right after the #version line of the INSTALLED oc_grade.frag, or
# take it out. Waits for the reload when the copy runs. The ids are listed in dev/MASKS.md.
mask_set() {
    local k=$1 f=$G_SH/oc_grade.frag n0 r
    case "$k" in off) ;; ''|*[!0-9]*|0) echo "mask_set: id must be a whole number from 1, or off" >&2; return 1 ;; esac
    if [ "$DCN_DRY" = 1 ]; then
        if [ "$k" = off ]; then _dry "FILE $f: remove the line '#define OC_DEBUG <id>' after #version (hot reload)"
        else _dry "FILE $f: put '#define OC_DEBUG $k' after #version (hot reload)"; fi
        return 0
    fi
    [ -f "$f" ] || { echo "mask_set: missing $f" >&2; return 1; }
    n0=$(wc -l < "$Z/console.txt" 2>/dev/null || echo 0)
    r=$(python3 - "$f" "$k" <<'PYC'
import re, sys
f, k = sys.argv[1], sys.argv[2]
s = open(f, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in s else '\n'
lines = s.split(nl)
v = next((i for i, l in enumerate(lines) if l.startswith('#version')), None)
if v is None: sys.exit('mask_set: no #version line in ' + f)
old = list(lines)
if v + 1 < len(lines) and re.fullmatch(r'#define OC_DEBUG \d+', lines[v + 1].strip()): del lines[v + 1]
if k != 'off': lines.insert(v + 1, '#define OC_DEBUG ' + k)
if lines != old:
    open(f, 'w', encoding='utf-8', newline='').write(nl.join(lines)); print('changed')
PYC
    ) || return 1
    [ "$r" = changed ] || return 0
    copy_alive || return 0
    reload_wait "$n0"
}
# define_set <NAME> <value|off|default>: put "#define NAME value" near the top of the INSTALLED oc_grade.frag (right
# after the #version line, below the mask preview's line when there is one), or take it out (default, and off for a
# switch the shader leaves off). For a developer switch of the shader such as OC_NIGHT2. A switch the shader turns on
# by itself (DEFINE_ON_BY_DEFAULT: OC_NIGHT2, the night's model, stage 2 since 2.0) is turned off with the value 0, so
# for it off writes "#define NAME 0". Waits for the reload when the copy runs.
DEFINE_ON_BY_DEFAULT=" OC_NIGHT2 "
define_set() {
    local name=$1 val=$2 f=$G_SH/oc_grade.frag n0 r
    case "$name" in ''|*[!A-Z0-9_]*|OC_DEBUG) echo "define_set: a name in capitals, not OC_DEBUG (that is mask_set)" >&2; return 1 ;; esac
    case "$val" in off|default) ;; ''|*[!0-9.]*) echo "define_set: the value must be a number, off or default" >&2; return 1 ;; esac
    if [ "$val" = off ]; then case "$DEFINE_ON_BY_DEFAULT" in *" $name "*) val=0 ;; esac; fi
    [ "$val" = default ] && val=off
    if [ "$DCN_DRY" = 1 ]; then _dry "FILE $f: '#define $name' -> $val (hot reload)"; return 0; fi
    [ -f "$f" ] || { echo "define_set: missing $f" >&2; return 1; }
    n0=$(wc -l < "$Z/console.txt" 2>/dev/null || echo 0)
    r=$(python3 - "$f" "$name" "$val" <<'PYC'
import re, sys
f, name, val = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(f, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in s else '\n'
lines = s.split(nl)
v = next((i for i, l in enumerate(lines) if l.startswith('#version')), None)
if v is None: sys.exit('define_set: no #version line in ' + f)
old = list(lines)
at = v + 1
if at < len(lines) and re.fullmatch(r'#define OC_DEBUG \d+', lines[at].strip()): at += 1
end = at
while end < len(lines) and re.fullmatch(r'#define [A-Z0-9_]+ [0-9.]+', lines[end].strip()): end += 1
kept = [l for l in lines[at:end] if not l.strip().startswith('#define ' + name + ' ')]
if val != 'off': kept.append('#define ' + name + ' ' + val)
lines[at:end] = kept
if lines != old:
    open(f, 'w', encoding='utf-8', newline='').write(nl.join(lines)); print('changed')
PYC
    ) || return 1
    [ "$r" = changed ] || return 0
    copy_alive || return 0
    reload_wait "$n0"
}

# ---------------------------------------------------------------------------------------------- pack options
# option_set <option> <value|default>: one of the pack's options (pack.properties, options=) in the copy's Viewpoint
# settings: pack.<pack>.<option>=<value> in viewpoint-live.properties (added when missing), and in every file of
# DCN_EXTRA_PACK_FILES that already has that key (VPFix's settings guard puts its values back at every start).
# The value is checked against the option's declaration in the pack.properties of the pack installed in the copy (the
# repository's when none is installed, and in a dry run): a number inside its range, one of its values, or
# true/false for a switch; "default" writes the option's default. A number off the option's step is written as it is,
# with a note (the settings window would not offer it).
# Viewpoint reads viewpoint-live.properties when the game starts and later writes its own values over it (the file's
# header says "Edit by hand only with the game closed"; it does not watch the file the way it watches
# viewpoint-tuning.properties), and there is no Lua call or channel command that sets an option. So a running copy is
# refused: close it, set the options, start it again. No shader reload follows: the new value applies at the start.
# The copy must have been backed up by copy.sh prepare (restore puts the old settings back). Not tested in the game yet.
option_set() {
    local name=${1:-} val=${2:-} pp=$G_PACK/pack.properties live=$Z/viewpoint-live.properties key f r files
    case "$name" in ''|*[!A-Za-z0-9_]*) echo "option_set: an option name, letters and digits only ('$name')" >&2; return 1 ;; esac
    [ -n "$val" ] || { echo "option_set: a value, or default" >&2; return 1; }
    if [ "$DCN_DRY" = 1 ] || [ ! -f "$pp" ]; then pp=$REPO/$PACK_REL/pack.properties; fi
    [ -f "$pp" ] || { echo "option_set: missing $pp" >&2; return 1; }
    key=pack.${PACK_REL##*/}.$name
    if [ "$DCN_DRY" = 1 ]; then
        r=$(_option_py check "$pp" "$name" "$val" "$key") || return 1
        _dry "FILE $live: $key=$r (also in ${DCN_EXTRA_PACK_FILES:-each extra pack file} where the key is); copy closed, applies at its next start"
        return 0
    fi
    if copy_alive; then
        echo "option_set: copy $N runs (PID $(copy_pid)). Viewpoint reads its settings only when the game starts and writes" \
            "its own over the file: close the copy (copy.sh $N stop), set the option, start it again" >&2
        return 1
    fi
    dcn_env DCN_BACKUPS
    [ -f "$DCN_BACKUPS/$N/before.md5" ] || { echo "option_set: no backup of copy $N: run copy.sh $N prepare first" >&2; return 1; }
    [ -f "$live" ] || { echo "option_set: missing $live (run copy.sh $N prepare)" >&2; return 1; }
    files=("$live")
    for f in ${DCN_EXTRA_PACK_FILES:-}; do [ -f "$Z/$f" ] && files+=("$Z/$f"); done
    _option_py write "$pp" "$name" "$val" "$key" "${files[@]}"
}
# _option_py check|write <pack.properties> <option> <value|default> <key> [files...]: check the value against the
# option's declaration and print it as it will be written; write: also set <key> in the files (the first one gets the
# key when it has none, the others only when they have it) and print one line per file
_option_py() {
    python3 - "$@" <<'PYC'
import re, sys
mode, pp, name, val, key = sys.argv[1:6]
files = sys.argv[6:]
def fail(msg):
    sys.exit('option_set: ' + msg)
# pack.properties is a Java properties file: a line (not a comment) ending in a backslash goes on in the next one
props, cur = {}, None
for line in open(pp, encoding='utf-8').read().replace('\r\n', '\n').split('\n'):
    s = line.strip()
    if cur is None and (not s or s[0] in '#!'):
        continue
    more = s.endswith('\\')
    cur = (cur or '') + (s[:-1] if more else s)
    if more:
        continue
    m = re.match(r'([^=:\s]+)\s*[=:]?\s*(.*)$', cur)
    if m:
        props[m.group(1)] = m.group(2).strip()
    cur = None
opts = props.get('options', '').split()
if name not in opts:
    near = [o for o in opts if o.lower() == name.lower()]
    fail('%s is not an option of the pack (%s, options=)%s' % (name, pp, '; did you mean %s?' % near[0] if near else ''))
default = props.get('option.%s.default' % name)
rng, vals = props.get('option.%s.range' % name), props.get('option.%s.values' % name)
if default is None:
    fail('%s has no default in %s' % (name, pp))
if val == 'default':
    val = default
if vals is not None:
    if val not in vals.split():
        fail("%s: '%s' is not one of its values: %s" % (name, val, vals))
    out = val
elif rng is not None:
    r = rng.split()
    lo, hi = float(r[0]), float(r[1])
    try:
        v = float(val)
    except ValueError:
        fail("%s: '%s' is not a number (range %s..%s)" % (name, val, r[0], r[1]))
    if not (lo - 1e-9 <= v <= hi + 1e-9):
        fail('%s: %s is outside its range %s..%s' % (name, val, r[0], r[1]))
    if len(r) > 2 and float(r[2]) > 0:
        k = (v - lo) / float(r[2])
        if abs(k - round(k)) > 1e-6:
            print('note: %s is not on the step %s of %s (the settings window would not offer it)' % (val, r[2], name), file=sys.stderr)
    out = repr(v)
elif default in ('true', 'false'):
    if val not in ('true', 'false'):
        fail("%s is a switch: true or false, not '%s'" % (name, val))
    out = val
else:
    fail('%s: no range and no values in %s' % (name, pp))
if mode == 'check':
    print(out)
    sys.exit(0)
for i, f in enumerate(files):
    s = open(f, encoding='latin-1', newline='').read()
    nl = '\r\n' if '\r\n' in s else '\n'
    lines = s.split(nl)
    old = None
    for j, l in enumerate(lines):
        if '=' in l and l.split('=', 1)[0].strip() == key:
            old = l.split('=', 1)[1].strip()
            lines[j] = key + '=' + out
    if old is None and i > 0:
        continue
    if old is None:
        while lines and lines[-1] == '':
            lines.pop()
        lines += [key + '=' + out, '']
    new = nl.join(lines)
    if new != s:
        open(f, 'w', encoding='latin-1', newline='').write(new)
    print('%s: %s=%s (%s)' % (f.rsplit('/', 1)[-1], key, out,
          'added' if old is None else 'unchanged' if new == s else 'was ' + old))
PYC
}
# mask_ids: the ids of the table "Views of masks" in dev/MASKS.md (each id once)
mask_ids() {
    [ -f "$DEV_DIR/MASKS.md" ] || return 0
    awk '/^## /{t = ($0 == "## Views of masks")} t && /^\| *[0-9]+ *\|/{gsub(/[| ]/, "", $2); if (!s[$2]++) printf "%s ", $2}' FS='|' "$DEV_DIR/MASKS.md"
}

# ---------------------------------------------------------------------------------------------- scenes
# The scene file format is described in dev/README.md ("Scene files").
# scene_load <file>: read a scene into SC_* variables and the SC_STEPS array
scene_load() {
    local f=$1 k rest
    [ -f "$f" ] || { echo "no scene file $f" >&2; return 1; }
    SC_ID=""; SC_DATE=1993-09-20; SC_HOUR=""; SC_MOON=""; SC_POWER=""; SC_WEATHER=clear; SC_WEATHER_TW=""
    SC_WEATHER_NOTW=""; SC_TW=both; SC_SETTLE=7; SC_WSETTLE=18; SC_MASKS=""; SC_SEASON=""; SC_STEPS=(); SC_TODO=()
    while read -r k rest || [ -n "$k" ]; do
        rest=${rest%$'\r'}
        case "$k" in
            ''|'#'*) ;;
            id) SC_ID=$rest ;; date) SC_DATE=$rest ;; hour) SC_HOUR=$rest ;; moon) SC_MOON=$rest ;;
            power) SC_POWER=$rest ;; weather) SC_WEATHER=$rest ;; weather_tw) SC_WEATHER_TW=$rest ;;
            weather_notw) SC_WEATHER_NOTW=$rest ;; tw) SC_TW=$rest ;; settle) SC_SETTLE=$rest ;;
            weather_settle) SC_WSETTLE=$rest ;; masks) SC_MASKS=$rest ;; season) SC_SEASON=$rest ;;
            step) SC_STEPS+=("$rest") ;; todo) SC_TODO+=("$rest") ;;
            title|expect|source|field|tolerance) ;;
            *) echo "$f: unknown key '$k'" >&2; return 1 ;;
        esac
    done < "$f"
    [ -n "$SC_ID" ] && [ -n "$SC_HOUR" ] && [ "${#SC_STEPS[@]}" -gt 0 ] || { echo "$f: needs id, hour and a step" >&2; return 1; }
}
# _weather_block: date, moon, weather at the hour (True Weathers or not), then the hour once more
_weather_block() {
    local w=$CUR_WEATHER
    if has_tw; then [ -n "$CUR_WEATHER_TW" ] && w=$CUR_WEATHER_TW; else [ -n "$CUR_WEATHER_NOTW" ] && w=$CUR_WEATHER_NOTW; fi
    # shellcheck disable=SC2086
    set_date ${CUR_DATE//-/ } || return 1
    [ -n "$CUR_MOON" ] && { moon "$CUR_MOON" || return 1; }
    # shellcheck disable=SC2086
    [ -n "$SC_SEASON" ] && set_season ${SC_SEASON//-/ } >/dev/null
    weather "$w" "$CUR_HOUR" "$SC_WSETTLE" || return 1
    set_hour "$CUR_HOUR"
}
# scene_run <scene file> <out dir> [mask ids]: run one scene in the bound copy. One screenshot per step:
# <out>/<id>_<step>.png, plus <id>_<step>.mask<k>.png per mask id when ids are given. Conditions go to <out>/info.txt.
scene_run() {
    local out=$2 mids=${3:-} st name kv k v variant png x y z yaw pitch settle first=1 redo m a b c d e f g
    scene_load "$1" || return 1
    variant=notw; has_tw && variant=tw
    case "$SC_TW:$variant" in only:notw|none:tw) echo "$SC_ID: skipped (scene is tw=$SC_TW, the copy runs $variant)"; return 0 ;; esac
    [ "$DCN_DRY" = 1 ] && _dry "# scene $SC_ID, variant $variant, out $out"
    [ "$DCN_DRY" = 1 ] || mkdir -p "$out"
    for st in "${SC_TODO[@]}"; do echo "$SC_ID TODO: $st" >&2; done
    CUR_DATE=$SC_DATE; CUR_MOON=$SC_MOON; CUR_HOUR=$SC_HOUR; CUR_WEATHER=$SC_WEATHER; CUR_WEATHER_TW=$SC_WEATHER_TW
    CUR_WEATHER_NOTW=$SC_WEATHER_NOTW
    no_debug_ui; flashlight false
    _weather_block || return 1
    [ -n "$SC_POWER" ] && { power "$SC_POWER"; nap 2; }
    for st in "${SC_STEPS[@]}"; do
        # shellcheck disable=SC2086
        set -- $st; name=$1; shift
        x=""; yaw=0; pitch=0; z=0; settle=$SC_SETTLE; redo=0; DARK_OK=0
        local s_tw=both s_power="" s_flash="" s_wet="" s_lights="" s_gen="" s_sw="" s_body=""
        for kv in "$@"; do
            k=${kv%%=*}; v=${kv#*=}
            case "$k" in
                pos) IFS=, read -r x y z <<< "$v"; z=${z:-0} ;;
                yaw) yaw=$v ;; pitch) pitch=$v ;; settle) settle=$v ;; dark) DARK_OK=$v ;; tw) s_tw=$v ;;
                power) s_power=$v ;; flashlight) s_flash=$v ;; wet) s_wet=$v ;; lights) s_lights=$v ;;
                generator) s_gen=$v ;; switch) s_sw="$s_sw $v" ;;
                body) s_body=$v; case "$v" in ''|*[!0-9.-]*|?*-*) echo "$SC_ID step $name: body=$v is not radians" >&2; return 1 ;; esac ;;
                hour) CUR_HOUR=$v; [ $redo = 0 ] && redo=1 ;;
                moon) CUR_MOON=$v; [ $redo = 2 ] || redo=3 ;; date) CUR_DATE=$v; [ $redo = 2 ] || redo=3 ;;
                weather) CUR_WEATHER=$v; CUR_WEATHER_TW=""; CUR_WEATHER_NOTW=""; redo=2 ;;
                *) echo "$SC_ID step $name: unknown key '$k'" >&2; return 1 ;;
            esac
        done
        case "$s_tw:$variant" in only:notw|none:tw) echo "$SC_ID/$name: skipped (tw=$s_tw)"; continue ;; esac
        case "$x" in ''|TODO*) echo "$SC_ID/$name: skipped, position is TODO" >&2; continue ;; esac
        [ "$DCN_DRY" = 1 ] && _dry "# step $name"
        limit_watch
        # a new weather: the whole block again; a new date or moon: calendar and hour; a new hour alone: just the hour
        case $redo in
            2) _weather_block || return 1 ;;
            # shellcheck disable=SC2086
            3) set_date ${CUR_DATE//-/ }; [ -n "$CUR_MOON" ] && moon "$CUR_MOON"; set_hour "$CUR_HOUR"; nap 2 ;;
            1) set_hour "$CUR_HOUR"; nap 2 ;;
        esac
        tp "$x" "$y" "$z"; nap 1
        [ -n "$s_power" ] && { power "$s_power"; nap 2; }
        [ -n "$s_gen" ] && { IFS=, read -r a b <<< "$s_gen"; generator "$a" "$b" >/dev/null; }
        if [ -n "$s_lights" ]; then
            IFS=':,' read -r a b c d e f g <<< "$s_lights"; lights "$a" "$b" "$c" "$d" "$e" ${f:+"$f"} ${g:+"$g"} >/dev/null
        fi
        for m in $s_sw; do IFS=, read -r a b c <<< "$m"; light_switch "$a" "$b" "$([ "$c" = on ] && echo true || echo false)" >/dev/null; done
        [ -n "$s_wet" ] && has_tw && { IFS=, read -r a b <<< "$s_wet"; wet "$a" "$b"; nap 2; }
        [ -n "$s_flash" ] && flashlight "$([ "$s_flash" = on ] && echo true || echo false)"
        pose "$x" "$y" "$z" "$yaw" "$pitch"
        # body=: the body (and the torch) to its own direction; shoot then aims only the camera
        [ -n "$s_body" ] && { body_turn "$s_body" || return 1; }
        set_hour "$CUR_HOUR"
        png=$out/${SC_ID}_$name.png
        [ $first = 1 ] || [ "$settle" != "$SC_SETTLE" ] || settle=${SETTLE_NEXT:-5}
        shoot "$png" "$yaw" "$pitch" "$settle"; first=0
        [ -n "$s_body" ] && body_check "$s_body"
        [ "$DCN_DRY" = 1 ] || echo "$(date +%T) ${SC_ID}_$name [$x $y $z $yaw $pitch] $(conditions)" >> "$out/info.txt"
        for m in $mids; do
            mask_set "$m" || { mask_set off; return 1; }
            set_hour "$CUR_HOUR"
            DARK_OK=1 shoot "$out/${SC_ID}_$name.mask$m.png" "$yaw" "$pitch" "${SETTLE_MASK:-3}"
        done
        [ -n "$mids" ] && { mask_set off || return 1; }
    done
    flashlight false
}
