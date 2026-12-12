// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the light on a pixel, in the units of the game's light grid. Original code, GPL v3.
//
// Viewpoint lights a surface with (its light.frag and lib/shade.glsl)
//     albedo x (sky part + lamp part + bounce) x occlusion + albedo x sun or moon + albedo x spots + highlights
// Sky part and lamp part are the two parts of the game's own light on the surface, which a pack reads as its input
// "light": rgb is that light, alpha the share of the sky that reaches the square (0 deep indoors, 1 under the open sky).
// The spots are the flashlights and the cars' headlights; they, the sun and the moon are not in that input. The lit
// picture then goes through the air, Viewpoint's exposure and its tone curve. The functions here undo that far enough
// to say how much light a pixel shows and how much of it is the sky's.
// Needs lib/tone_filmic.glsl included first and the uniforms uSkyLevel and uExposure.

// how far the sky's light falls between the open sky and a square it does not reach at all: Viewpoint's SKY_STEP (16,
// one step of the game's light grid) x 15 steps, on the grid's scale of 0..1
const float OC_SKY_FALL = 16.0 * 15.0 / 255.0;

// Viewpoint's exposure with the player's Exposure option of Viewpoint, when the pack is given that option.
// (A function and not a macro: Viewpoint takes a numeric option named inside a pack's own #define for one that needs
//  a constant, and then links the whole pack again at every step of any slider while the options window is open.)
float ocVpExposure() {
#ifdef OPTION_EXPOSURE
    return uExposure * float(OPTION_EXPOSURE);
#else
    return uExposure;
#endif
}

// the sky's part of the game's light on a surface (Viewpoint's skyPartOf); what is left of that light is the lamps'
vec3 ocSkyPart(vec3 light, float skyShare) {
    return min(light, max(uSkyLevel - (1.0 - skyShare) * OC_SKY_FALL, vec3(0.0)));
}

// Viewpoint's filmic curve on one value: toneFilmic without its two colour steps
float ocTone(float x) {
    float t = toneCurve(vec3(x)).r;
    return mix(t, x * (TONE_MID_OUT / TONE_MID_IN), DARK_KEEP * (1.0 - smoothstep(0.0, DARK_END, x)));
}

// The inverse of ocTone: the light that the curve brings to y. The curve rises all the way and never gives less than
// half of what it is given (it ends at TONE_WHITE = 2 giving 1), so the answer lies between 0 and 2 y; 16 halvings place
// it within 1/30000 of y.
float ocUntone(float y) {
    float lo = 0.0, hi = min(2.0 * max(y, 0.0), TONE_WHITE);
    for (int i = 0; i < 16; i++) {
        float m = 0.5 * (lo + hi);
        if (ocTone(m) < y) lo = m; else hi = m;
    }
    return 0.5 * (lo + hi);
}

// The light a pixel shows, split by where it comes from. All values are brightness (luma) in the grid's units.
//   picture   Viewpoint's picture of the pixel as it came into the pass
//   albedo    the surface colour
//   light     the pack input "light"
//   skyExtra  how much light the sky may add beyond its part of the game's light: the moon's direct light and the
//             sky's light bounced off the ground and the walls. A pack is given neither, so they get a budget.
// Returns x: all the light in the picture, y: the sky's (its part of the game's light and the extra within the budget),
// z: the lamps' (the game's lamp light as far as the picture shows it), w: the rest - flashlights, headlights, what
// bounces off the surfaces they light, reflections.
// A surface turned away from the sky, in a corner or wet shows less than the game's light on its square: the sky's and
// the lamps' parts are then dimmed alike. Viewpoint's own lamps may lift a lamp-lit square to 1.35 times the game's
// light and 0.02 (its light.frag); what is left after the sky's budget counts as the lamps' up to that much, only where
// the game has lamp light at all (elsewhere it could not be told from bounced light).
// Every part changes smoothly with the light: there is no threshold for a lamp, a pool of light or a beam to cross.
// ocLightParts takes the two parts of the game's light as brightness (several points can be summed part by part: the
// sky's part has a limit that a mean of the light itself would cross at a depth edge); ocLightSplit takes one point.
//   spotCap   the most the cars' headlights can give the pixel, from Viewpoint's spot records (ocHeadlights in
//             oc_grade.frag; 0 where no beam reaches and without the records)
// The headlights' light known from the records is taken first, before the sky's: a far beam is faint (in Viewpoint's
// picture only 1.5-1.8 times the ground next to it), so it fits in the sky's budget and would count as the sky's light,
// which the night then dims. The ground next to a beam shows 0.77-0.94 of the game's light in Viewpoint's picture, so
// only what is over 0.8 of the game's light can be the beam's. spotCap is an upper bound without the surface's facing
// and without the shadow map: it only limits this to the beam and its reach, the picture says how much.
//   spotKeep  the share of that light taken first (0..1). What is not taken is split like any other light: it counts as
//             the sky's within the sky's budget and as the rest above it.
vec4 ocLightParts(float picture, float albedo, float skyG, float lampG, float skyExtra, float spotCap, float spotKeep) {
    float total = ocUntone(picture) / (max(ocVpExposure(), 1e-6) * max(albedo, 0.04));
    float spot = clamp(total - 0.8 * (skyG + lampG), 0.0, max(spotCap, 0.0)) * clamp(spotKeep, 0.0, 1.0);
    float rest = total - spot;
    float fit = min(rest / max(skyG + lampG, 1e-6), 1.0);
    float sky = skyG * fit;
    float lamps = min(rest - sky, max(1.35 * lampG, lampG * fit));
    float left = max(rest - sky - lamps, 0.0);
    float extra = min(left, max(skyExtra, 0.0));
    left -= extra;
    float lift = min(left, (0.35 * skyG + 0.02) * smoothstep(0.0, 0.02, lampG));
    return vec4(total, sky + extra, lamps + lift, left - lift + spot);
}
vec4 ocLightSplit(float picture, float albedo, vec4 light, float skyExtra) {
    const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
    vec3 grid = max(light.rgb, 0.0), skyPart = ocSkyPart(grid, light.a);
    return ocLightParts(picture, albedo, dot(skyPart, luma), dot(grid - skyPart, luma), skyExtra, 0.0, 1.0);
}

// The budget of the sky's extra light for ocLightSplit, in the grid's units. A pack is not given the direct light of the
// moon or the sun on a surface, nor the light bounced off the ground and the walls, so light up to what they could give
// is counted as the sky's: bounced light up to OC_SKY_BOUNCE times the sky's light under the open sky, the moon's up to
// OC_SKY_MOON times it at full moon high in the sky (moonGeo: lit share x height x clouds, below 0 when unknown; in
// Viewpoint 0.1.7 the moon's light on a surface facing it is 0.97 of the sky's at full moon, 0.51 at a quarter with
// moonGeo 0.54, read from its SkyLight block in mask view 35), and
// with the sun up everything that is not a lamp's (the sun gives several times the sky's light, a low sun too: day is
// the sun's strength, which only starts at 0 on the horizon).
#define OC_SKY_BOUNCE 0.35
#define OC_SKY_MOON 1.2
#define OC_SKY_SUN 40.0
float ocSkyExtra(float skyLight, float moonGeo, float day) {
    return (OC_SKY_BOUNCE + OC_SKY_MOON * max(moonGeo, 0.0) + OC_SKY_SUN * smoothstep(0.0, 0.02, day)) * skyLight;
}
