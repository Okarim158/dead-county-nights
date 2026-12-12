#ifndef OC_DISTANCE_GLSL
#define OC_DISTANCE_GLSL
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - what the air does to things far away: near world (post pass), far world, glass, falling rain.
//
// Viewpoint's own passes include lib/distance.glsl and look it up in the active pack first, so a pack that wants its own
// air over distance has to ship a file of that name. Those passes call three functions from it and nothing else:
//   float distanceShare(vec3 pos, float d, float fogDepth, vec2 fogRange, vec2 haze)  - how much of a point is hidden
//   vec3  distanceFog(vec3 color, vec3 pos, vec3 view, float d, float fogDepth, vec2 fogRange, vec2 haze, vec3 horizon)
//   vec3  skyFog(vec3 sky, vec3 view, vec2 fogRange, vec3 horizon)                     - the open sky behind fog
// and they expect lib/fog.glsl, lib/fog_amount.glsl and lib/mist.glsl to come with it. The post pass splits the results
// into light and transmittance by calling them with colour 0 and 1, so both must stay affine in color and sky.
//
// The model is this pack's own. Clean air, the weather's mist and the game's fog are three parts of one medium along the
// view ray, not three curtains drawn one over another:
//   T = exp(-(tauAir + tauMist + tauFog)),   seen = color * T + S * (1 - T),
//   S = (tauAir * airLight + tauMist * mistLight + tauFog * fogEnd) / (tauAir + tauMist + tauFog),
// the source of a mixture being the optical-depth-weighted mean of its parts' sources.
// - Clean air: Koschmieder's law (contrast down to 2 % at the visual range V: extinction 3.912 / V) with V = 25 km at
//   549 nm, a hazy summer; spread over the channels by an Angstrom exponent of 1 at the dominant wavelengths of the
//   Rec.709 primaries (612, 549, 465 nm). Its light is the horizon sky in the ray's direction, which a very long path of
//   clean air tends to.
// - Mist: a layer four storeys deep whose top fades over two storeys (a logistic profile in height, integrated exactly
//   along the ray through its softplus antiderivative). Full mist (uMist = 1) leaves 50 units of visual range at the
//   ground. Its light is Viewpoint's mistLight() (sun phase and sky), dimmed under rain. Viewpoint's calm dawn mist
//   counts at most as much as its evening one (ocMistAmount).
// - Rain (this pack's look): the rain's part of the mist gains optical depth with distance instead of starting at the
//   eye, so a downpour does not lay a grey filter over the whole frame, and far things still sink into it.
// - The game's fog: its amount from fogAt() (Viewpoint's fog curve over the weather's fog range) taken as an optical
//   depth, -ln(1 - amount); its light is the sky in the ray's direction seen through the mist layer. Towards the open
//   sky the fog is a flattened dome round the eye: as wide as the fog's far end, twenty storeys high.
// Distances along the ray are scene units; the clean air counts them as metres.
#include "lib/fog.glsl"
#include "lib/fog_amount.glsl"
#include "lib/mist.glsl"
#include "lib/weather.glsl"

const vec3 OC_REC709 = vec3(0.2126, 0.7152, 0.0722);
const float OC_KOSCHMIEDER = 3.912;                 // -ln(0.02): optical depth at which contrast falls to 2 %
const float OC_AIR_RANGE_KM = 25.0;                 // visual range of clean summer air at 549 nm
const vec3 OC_AIR_SPREAD = vec3(549.0 / 612.0, 1.0, 549.0 / 465.0); // (lambda / 549 nm)^-1 for R, G, B
const float OC_MIST_RANGE = 50.0;                   // visual range in full mist at the ground, units
const float OC_MIST_TOP = 4.0 * SQRT6;              // height at which the mist is half as dense as at the ground
const float OC_MIST_SOFT = 2.0 * SQRT6;             // how gradually its top fades
const float OC_FOG_DOME = 20.0 * SQRT6;             // height of the game fog's dome over the eye, for the open sky
const float OC_FOG_MOST = 0.999999;                 // fog amount treated as opaque (optical depth 13.8)
const float OC_RAIN_NEAR = 25.0;                    // units: at this distance half of the rain's mist counts
const float OC_RAIN_LIGHT = 0.55;                   // brightness of the mist's light under full rain
const float OC_CALM_MIST = 0.15;                    // the most of Viewpoint's calm dawn and dusk mist this model counts
const float OC_CLEAR_REACH = 3072.0;                // far end of Viewpoint's fog in clear air (0.1.7), units
const float OC_FOGGY_END = 40.0;                    // far end of Viewpoint's fog in the densest fog, units

// World: Fog density (this pack's slider, 0.5..1.5, 1: the fog as it is). Viewpoint hands a pack's options to its own
// passes as well, so the slider reaches this file; without it the value is 1. Read through a function: named in
// another macro's body or in a line with a fixed value before it, Viewpoint would take the slider for one that needs a
// number in the source and build every shader again at each step of it.
#ifndef OPTION_OC_FOG
#define OPTION_OC_FOG 1.0
#endif
float ocFogDensity() { return float(OPTION_OC_FOG); }
// What the slider does to the optical depth of the game's fog and of the mist: times the slider in fog, times 1 (to the
// bit) at the slider's 1, in clear weather (the fog's far end near the clear reach: the weather's fog under 0.15) and
// in falling rain or snow, whose haze is not the slider's business. The fog's far end, where Viewpoint stops drawing
// characters, cars and the far world, is not moved: at 0.5 the fog there is still opaque (optical depth 6.9).
float ocFogSlider(vec2 fogRange) {
    float fog = clamp((OC_CLEAR_REACH - fogRange.y) / (OC_CLEAR_REACH - OC_FOGGY_END), 0.0, 1.0);
    float w = smoothstep(0.15, 0.3, fog) * (1.0 - smoothstep(0.05, 0.3, max(uRain, uSnow)));
    return 1.0 + (ocFogDensity() - 1.0) * w;
}

// how much of the frame's mist comes from rain: 0 without rain, or when the weather's own fog is denser than the rain's
float ocRainMist() {
    float rainPart = 0.1 + 0.55 * uRain;
    return smoothstep(0.0, 0.2, uRain) * (1.0 - smoothstep(rainPart, rainPart + 0.2, uMist));
}

// optical depth of clean air over this many units, per channel
vec3 ocAirTau(float units) {
    return (OC_KOSCHMIEDER / OC_AIR_RANGE_KM * 0.001 * units) * OC_AIR_SPREAD;
}

// ln(1 + e^x) without overflow
float ocSoftplus(float x) {
    return max(x, 0.0) + log(1.0 + exp(-abs(x)));
}

// mist density at world height h, 1 at the ground
float ocMistDensity(float h) {
    return (1.0 + exp(-OC_MIST_TOP / OC_MIST_SOFT)) / (1.0 + exp((h - OC_MIST_TOP) / OC_MIST_SOFT));
}

// the density integrated over height up to h; it tends to ocMistColumn(infinity) = scale * OC_MIST_TOP above the layer
float ocMistColumn(float h) {
    float scale = 1.0 + exp(-OC_MIST_TOP / OC_MIST_SOFT);
    return scale * (h - OC_MIST_SOFT * ocSoftplus((h - OC_MIST_TOP) / OC_MIST_SOFT));
}

// The mist this model draws. Viewpoint's uMist is the largest of the game's fog, the mist it adds for rain (0.1 + 0.55
// rain) and snow (0.4 snow), and a calm mist round dawn (up to 0.4, from a quarter of an hour to an hour after the game's
// dawn, gone three hours after it) and dusk (up to 0.15). Lit from behind by the low sun, the calm dawn mist at full
// strength would fill the whole frame with a pale yellow glow and wash out the trees towards the sun, so here it counts
// at most as much as the evening's. The game's fog is read from the fog's far end, which Viewpoint draws from the clear
// reach down to OC_FOGGY_END as the fog grows, and kept whole, as are rain's and snow's mist.
float ocMistAmount(vec2 fogRange) {
    float fog = clamp((OC_CLEAR_REACH - fogRange.y) / (OC_CLEAR_REACH - OC_FOGGY_END), 0.0, 1.0);
    float other = max(uRain > 0.0 ? 0.1 + 0.55 * uRain : 0.0, 0.4 * uSnow);
    return min(uMist, max(OC_CALM_MIST, max(fog, other)));
}

// mist extinction per unit at the ground
float ocMistSigma(vec2 fogRange) {
    return ocMistAmount(fogRange) * (OC_KOSCHMIEDER / OC_MIST_RANGE) * ocFogSlider(fogRange);
}

// mist optical depth from the eye to a point this many units away whose height differs by rise; outside rooms only, and
// in rain the near units count less: the weight is 1 - rain at the eye and comes back to 1 far away
float ocMistTau(vec3 target, float units, float rise, vec2 fogRange) {
    float h0 = mistHeight(uEye.y);
    float mean = abs(rise) < 0.01 * OC_MIST_SOFT
        ? ocMistDensity(h0 + 0.5 * rise)
        : (ocMistColumn(h0 + rise) - ocMistColumn(h0)) / rise;
    float rainWeight = 1.0 - ocRainMist() * OC_RAIN_NEAR / (units + OC_RAIN_NEAR);
    return mistOpen(uEye, target) * rainWeight * ocMistSigma(fogRange) * units * mean;
}

// the horizon in the ray's direction (for a ray straight up or down, any horizontal direction)
vec3 ocHorizonOf(vec3 ray) {
    vec3 level = vec3(ray.x, 0.0, ray.z);
    float lengthSq = dot(level, level);
    return lengthSq > 1.0e-8 ? level * inversesqrt(lengthSq) : vec3(0.0, 0.0, 1.0);
}

// the light at the far end of the game's fog: the sky in the ray's direction seen through all of the mist above the eye
// (a level or falling ray never leaves the mist)
vec3 ocFogEnd(vec3 ray, vec3 tint, vec2 fogRange) {
    vec3 sky = fogColor(tint, ray);
    float scale = 1.0 + exp(-OC_MIST_TOP / OC_MIST_SOFT);
    float tau = ocMistSigma(fogRange) * (scale * OC_MIST_TOP - ocMistColumn(mistHeight(uEye.y)));
    float through = ray.y > 0.0 ? exp(-tau / ray.y) : (tau > 0.0 ? 0.0 : 1.0);
    return sky * through + mistLight(ray, uSkySun, sky) * (1.0 - through);
}

// the game's fog amount as an optical depth
float ocFogTau(float amount) {
    return -log(1.0 - min(amount, OC_FOG_MOST));
}

// (1 - e^-x) / x, steady near 0
vec3 ocGain(vec3 x) {
    return mix(1.0 - 0.5 * x, (1.0 - exp(-x)) / max(x, vec3(1.0e-6)), step(vec3(1.0e-4), x));
}

// How much of a point is hidden, 0..1: one minus the brightness-weighted transmittance of the medium distanceFog draws
float distanceShare(vec3 pos, float d, float fogDepth, vec2 fogRange, vec2 haze) {
    float tauRest = ocMistTau(pos, d, pos.y - uEye.y, fogRange) + ocFogSlider(fogRange) * ocFogTau(fogAt(fogDepth, fogRange));
    return 1.0 - dot(exp(-(ocAirTau(d) + vec3(tauRest))), OC_REC709);
}

// The colour of a surface seen through the medium between it and the eye
vec3 distanceFog(vec3 color, vec3 pos, vec3 view, float d, float fogDepth, vec2 fogRange, vec2 haze, vec3 horizon) {
    vec3 airLight = fogColor(horizon, ocHorizonOf(view));
    vec3 mistGlow = mix(1.0, OC_RAIN_LIGHT, ocRainMist()) * mistLight(view, uSkySun, airLight);

    vec3 tauAir = ocAirTau(d);
    float tauMist = ocMistTau(pos, d, view.y * d, fogRange);
    float tauFog = ocFogSlider(fogRange) * ocFogTau(fogAt(fogDepth, fogRange));
    vec3 tau = tauAir + vec3(tauMist + tauFog);

    vec3 source = tauAir * airLight + tauMist * mistGlow + tauFog * ocFogEnd(view, horizon, fogRange); // sum of tau * S
    return color * exp(-tau) + source * ocGain(tau);
}

// The open sky behind the game's fog. The fog fills a flattened dome round the eye, as wide as the fog's far end and
// OC_FOG_DOME high; a ray to the sky crosses it along r = 1 / sqrt((across / wide)^2 + (up / high)^2), so the horizon
// is as fogged as the world at the fog's far end and the zenith gets the least; a falling ray counts as level.
vec3 skyFog(vec3 sky, vec3 view, vec2 fogRange, vec3 horizon) {
    float wide = max(fogRange.y, 1.0);
    float across = length(view.xz) / wide;
    float up = max(view.y, 0.0) / OC_FOG_DOME;
    float inFog = inversesqrt(max(across * across + up * up, 1.0e-12));
    return mix(sky, ocFogEnd(view, horizon, fogRange), fogAt(inFog, fogRange));
}

// Clean black. The post pass dithers its result by +-0.5/255 and calls ign() for it after including this file. A pure black
// pixel (a cellar without light) then goes slightly negative, temporal smoothing divides by 0.001 + the pixel's brightness,
// the weight explodes and the pixel comes out white for a frame or two, in the lattice of the dither. So from here on ign()
// is held high enough that the dither cannot take a pixel below zero; every other pixel keeps the same value. It reads the
// post pass's own variable color. Viewpoint 0.1.7's air pass (air.frag, the only other includer that calls ign() after this
// file) has no such variable: it is told apart by its air fog library, included before this file, and keeps plain ign().
// The noise itself is interleaved gradient noise (Jimenez, 2014).
#ifndef VIEWPOINT_AIR_FOG
#define OC_IGN_NOISE(p) fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))))
#define ign(p) max(OC_IGN_NOISE(p), 0.5 - 255.0 * min(color.r, min(color.g, color.b)))
#endif
#endif
