-- Copyright (C) 2026 Okarim
-- SPDX-License-Identifier: GPL-3.0-or-later
--[[
Dead County Nights - moon phase buttons for testing nights (debug mode only).

When the game runs with -debug and True Weathers is loaded, this adds a "Moon phase" row to the Sky tab of True
Weathers' Weather control panel. A button moves the calendar to the nearest date with that phase and keeps the time
of day. Without -debug, without True Weathers or on a server it does nothing.

Two clocks decide what the moon looks like, and both read only the date:
  * Viewpoint's real sky (its default, "Day/night cycle follows iso time" off): the moon's age from the real date,
    year included, and the hour (Kentucky time, UTC-5), with the mean synodic month and the new moon of
    2000-01-06 18:14 UTC as reference.
  * The game's own moon (ClimateMoon: eight steps from year, month and day; it sets how bright the game's moonlit
    nights are, and Viewpoint uses it when "iso time" is on). The game passes it the month counted from 0.
The search prefers a date where both agree, so the phase is right whichever clock the sky follows.

Single player only: on a server every client's clock follows the server's, so a date set here would not hold.
The date change is the same as GameTime:setYear/setMonth/setDay from the debug console; the world age does not change.
]]

DCNMoon = DCNMoon or {}
local M = DCNMoon

local SYNODIC = 29.530588853
local NEW_MOON_REF = 5.2597        -- days after 2000-01-01 12:00 UTC
local UTC_OFFSET = -5              -- Kentucky (Viewpoint's real sky)
local SEARCH_DAYS = 16             -- more than half a synodic month either way

M.PHASES = {
    { name = "New moon",        tip = "No moon: the darkest nights." },
    { name = "Waxing crescent", tip = "A thin moon in the evening sky." },
    { name = "First quarter",   tip = "Half moon, up in the first half of the night." },
    { name = "Waxing gibbous",  tip = "A bright moon most of the night." },
    { name = "Full moon",       tip = "The brightest nights; the moon is up all night." },
    { name = "Waning gibbous",  tip = "A bright moon from late evening." },
    { name = "Last quarter",    tip = "Half moon, up in the second half of the night." },
    { name = "Waning crescent", tip = "A thin moon before dawn." },
}

-- ------------------------------------------------------------------ calendar (proleptic Gregorian)

--- Days since 1970-01-01 for year y, month m (1..12), day d (1..31).
function M.epochDay(y, m, d)
    if m <= 2 then y = y - 1 end
    local era = math.floor(y / 400)
    local yoe = y - era * 400
    local mp = (m + 9) % 12
    local doy = math.floor((153 * mp + 2) / 5) + d - 1
    local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
    return era * 146097 + doe - 719468
end

--- Year, month (1..12), day (1..31) of a day count since 1970-01-01.
function M.civil(z)
    z = z + 719468
    local era = math.floor(z / 146097)
    local doe = z - era * 146097
    local yoe = math.floor((doe - math.floor(doe / 1460) + math.floor(doe / 36524) - math.floor(doe / 146096)) / 365)
    local doy = doe - (365 * yoe + math.floor(yoe / 4) - math.floor(yoe / 100))
    local mp = math.floor((5 * doy + 2) / 153)
    local d = doy - math.floor((153 * mp + 2) / 5) + 1
    local m = mp < 10 and mp + 3 or mp - 9
    local y = yoe + era * 400
    if m <= 2 then y = y + 1 end
    return y, m, d
end

local J2000 = M.epochDay(2000, 1, 1)

-- ------------------------------------------------------------------ the two moons

--- Real moon age in days (0 = new, half a synodic month = full) on a day count at a local hour.
function M.realAge(eday, hour)
    local days = eday - J2000 + (hour - UTC_OFFSET - 12) / 24
    -- Kahlua's % keeps the sign of the dividend, so dates before 2000 came out negative
    local age = (days - NEW_MOON_REF) % SYNODIC
    if age < 0 then age = age + SYNODIC end
    return age
end

--- Lit fraction of the real moon's disc (0..1).
function M.realLit(age)
    return (1 - math.cos(2 * math.pi * age / SYNODIC)) / 2
end

local DAY_YEAR = { [0] = -1, -1, 30, 58, 89, 119, 150, 180, 211, 241, 272, 303, 333 }

local function isLeap(y)
    return y % 4 == 0 and (y % 400 == 0 or y % 100 ~= 0)
end

--- The game's moon phase index 0..7 (0 new, 4 full) as ClimateMoon computes it from
--- (year, month as GameTime counts it from 0, day of month from 1).
function M.gamePhase(y, month0, day1)
    local m = month0
    if m < 0 or m > 12 then m = 0 end
    local diy = day1 + DAY_YEAR[m]
    if m > 2 and isLeap(y) then diy = diy + 1 end
    local c = math.floor(y / 100) + 1
    local g = y % 19 + 1
    local e = (11 * g + 20 + math.floor((8 * c + 5) / 25) - 5 - (math.floor(3 * c / 4) - 12)) % 30
    if e <= 0 then e = e + 30 end
    if (e == 25 and g > 11) or e == 24 then e = e + 1 end
    local p = math.floor(((diy + e) * 6 + 11) % 177 / 22) % 8
    if p > 7 then p = 7 elseif p < 0 then p = 0 end
    return p
end

local function ageError(age, target)
    local d = math.abs(age - target) % SYNODIC
    return math.min(d, SYNODIC - d)
end

--- Nearest date to (y, m, d) with phase index k (0..7) at the given hour.
--- Returns year, month (1..12), day (1..31), the shift in days, and whether the game's moon agrees.
function M.find(y, m, d, hour, k)
    local today = M.epochDay(y, m, d)
    local target = k * SYNODIC / 8
    local best, bestScore, bestMatch
    for s = -SEARCH_DAYS, SEARCH_DAYS do
        local err = ageError(M.realAge(today + s, hour), target)
        if err <= 1.0 then
            local cy, cm, cd = M.civil(today + s)
            local match = M.gamePhase(cy, cm - 1, cd) == k
            -- the game's moon agreeing first, then the real moon closest to the phase, then the smallest jump
            local score = (match and 0 or 100) + err + math.abs(s) * 0.001
            if not bestScore or score < bestScore then best, bestScore, bestMatch = s, score, match end
        end
    end
    if not best then return nil end
    local cy, cm, cd = M.civil(today + best)
    return cy, cm, cd, best, bestMatch
end

-- ------------------------------------------------------------------ game side

local function ymd(y, m, d) return string.format("%04d-%02d-%02d", y, m, d) end

local function hhmm(hour)
    local mins = math.floor(hour * 60 + 0.5)
    return string.format("%02d:%02d", math.floor(mins / 60) % 24, mins % 60)
end

--- One line about tonight's moon in both clocks.
function M.describe()
    local gt = getGameTime()
    local y, m, d, h = gt:getYear(), gt:getMonth() + 1, gt:getDay() + 1, gt:getTimeOfDay()
    local age = M.realAge(M.epochDay(y, m, d), h)
    local gp = M.gamePhase(y, m - 1, d)
    return string.format("%s %s - real sky: moon %.1f days old, %d%% lit; game's moon: %s",
        ymd(y, m, d), hhmm(h), age, math.floor(M.realLit(age) * 100 + 0.5), M.PHASES[gp + 1].name)
end

--- Moves the calendar to the nearest date with phase k (0..7), keeping the time of day. Returns a status line.
function M.set(k)
    if isClient() then return "Moon phase: single player only" end
    if not isDebugEnabled() then return "Moon phase: debug mode only" end
    if type(k) ~= "number" or k < 0 or k > 7 or k % 1 ~= 0 then return "Moon phase: unknown phase" end
    local gt = getGameTime()
    local y, m, d, h = gt:getYear(), gt:getMonth() + 1, gt:getDay() + 1, gt:getTimeOfDay()
    local ny, nm, nd, shift, match = M.find(y, m, d, h, k)
    if not ny then return "Moon phase: no date found" end
    gt:setYear(ny)
    gt:setMonth(nm - 1)
    gt:setDay(nd - 1)
    local sign = shift > 0 and "+" or ""
    return string.format("%s: %s -> %s (%s%d days), time kept%s", M.PHASES[k + 1].name, ymd(y, m, d),
        ymd(ny, nm, nd), sign, shift, match and "" or " (the game's own moon differs by one step)")
end

-- ------------------------------------------------------------------ True Weathers panel

local PAD = 10

local function onMoonButton(panel, button)
    local msg = M.set(button.dcnPhase)
    if VTW and VTW.WeatherControl then VTW.WeatherControl.lastAction = msg end
end

local function addRow(panel)
    local font = getTextManager():getFontHeight(UIFont.Small)
    local btnH = font + 6
    local rowH = btnH + 6
    local w = panel.width - PAD * 2 - 20
    local y = (panel.actionY or PAD) - 2
    ISDebugUtils.addHorzBar(panel, y); y = y + PAD
    ISDebugUtils.addLabel(panel, "dcnMoonHead", PAD, y, "Moon phase (Dead County Nights, debug)", UIFont.Medium, true)
    y = y + getTextManager():getFontHeight(UIFont.Medium) + 4
    local cols = 4
    local gw = (w - PAD * (cols - 1)) / cols
    for i, p in ipairs(M.PHASES) do
        local c = (i - 1) % cols
        local r = math.floor((i - 1) / cols)
        local _, b = ISDebugUtils.addButton(panel, "dcnMoon", PAD + c * (gw + PAD), y + r * rowH, gw, btnH, p.name,
            onMoonButton)
        b.dcnPhase = i - 1
        b.tooltip = p.tip .. " Moves the date to the nearest day with this phase and keeps the time of day;"
            .. " set the night hour first."
    end
    y = y + math.ceil(#M.PHASES / cols) * rowH
    panel.dcnMoonY = y
    y = y + font + PAD
    panel.actionY = y + 2
    panel:setScrollHeight(y + font + PAD * 2)
end

local patched = false

local function patch()
    if patched or not isDebugEnabled() or isClient() then return end
    local Sky = VTWControlSky
    if not Sky or not Sky.createChildren or not Sky.prerender or not ISDebugUtils then return end
    patched = true
    local baseCreate = Sky.createChildren
    Sky.createChildren = function(self, ...)
        baseCreate(self, ...)
        addRow(self)
    end
    local basePrerender = Sky.prerender
    Sky.prerender = function(self, ...)
        basePrerender(self, ...)
        if self.dcnMoonY then
            self:drawText(M.describe(), PAD, self.dcnMoonY, 0.7, 0.8, 1, 1, UIFont.Small)
        end
    end
end

Events.OnGameStart.Add(patch)
