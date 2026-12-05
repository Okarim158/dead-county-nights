-- Copyright (C) 2026 Okarim
-- SPDX-License-Identifier: GPL-3.0-or-later
--[[
Dead County Nights - the power buttons of True Weathers' Weather control panel switch the game's grid (debug only).

True Weathers' "Power on (city glow)", "Power just failed", "Power long gone" and "Power: follow the game" (Sky tab)
only steer True Weathers' own sky (its city glow and stars). The game's power, the street lamps, the houses and this
pack's glow of Louisville all follow the grid, which is on while the world's age in days is at most the sandbox option
ElecShutModifier. With -debug, in single player, this makes the four buttons move that option as well:
  * Power on: the shut-off ten years from now, so the grid is up (lamps and houses lit, the city glow on).
  * Power just failed: the shut-off within the last day; the game plays its own shut-down and the lights go out.
  * Power long gone: the shut-off at the start of the world (-1, the game's "instant").
  * Power: follow the game: the save's own value back.
The save's own value is kept in the world's ModData from the first press until "follow the game", so it survives a
reload; the game writes the sandbox options with every save, so the changed value stays in the save until then.
The buttons still do what True Weathers makes them do in its own sky. Without -debug, without True Weathers or on a
server this does nothing.
]]

DCNPower = DCNPower or {}
local P = DCNPower

local KEY = "DeadCountyNightsPower"     -- ModData table: saved = the save's own ElecShutModifier while overridden
local OPTION = "ElecShutModifier"
local YEARS_ON = 3650                   -- days of power ahead for "Power on"

local function shutDay()
    return getSandboxOptions():getElecShutModifier()
end

local function setShutDay(day)
    local so = getSandboxOptions()
    so:set(OPTION, day)
    so:toLua()                          -- SandboxVars for Lua code that reads it
end

local function store()
    return ModData.getOrCreate(KEY)
end

--- Sets the grid for one of True Weathers' power codes. Returns a status line, or nil for any other code.
function P.apply(code)
    if isClient() or not isDebugEnabled() then return nil end
    local age = getWorld():getWorldAgeDays()
    local d = store()
    local day
    if code == "powerOn" then
        day = math.floor(age) + YEARS_ON
    elseif code == "powerJustOff" then
        day = math.max(math.ceil(age) - 1, -1)
    elseif code == "powerDark" then
        day = -1
    elseif code == "powerAuto" then
        if d.saved == nil then return string.format("the save's own power setting already (shut-off day %d)", shutDay()) end
        setShutDay(d.saved)
        d.saved = nil
        return string.format("the save's own power setting back (shut-off day %d)", shutDay())
    else
        return nil
    end
    if d.saved == nil then d.saved = shutDay() end
    setShutDay(day)
    return string.format("grid %s (shut-off day %d, world day %.1f; the save's own: %d, 'follow the game' restores it)",
        code == "powerOn" and "on" or "off", shutDay(), age, d.saved)
end

-- ------------------------------------------------------------------ True Weathers panel

local patched = false

local function patch()
    if patched or not isDebugEnabled() or isClient() then return end
    local Sky = VTWControlSky
    if not Sky or not Sky.onClick then return end
    patched = true
    local baseClick = Sky.onClick
    Sky.onClick = function(self, button, ...)
        baseClick(self, button, ...)
        local code = button and button.customData and tostring(button.customData):match("^sky:(power%a+)$")
        if not code then return end
        local ok, msg = pcall(P.apply, code)
        if not ok then msg = "Dead County Nights: could not change the grid (" .. tostring(msg) .. ")" end
        if msg and VTW and VTW.WeatherControl then
            VTW.WeatherControl.lastAction = (button.title or code) .. ": " .. msg
        end
    end
end

Events.OnGameStart.Add(patch)
