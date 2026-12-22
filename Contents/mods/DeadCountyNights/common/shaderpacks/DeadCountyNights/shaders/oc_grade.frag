#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - picture colour (final pass, after Viewpoint's tone mapping).
// Values here are already close to screen values, so the brightness thresholds below are on the screen scale, and a
// multiplier k darkens the picture directly by k.
// Idea: grim, but in colour. Darker midtones and a little contrast; cool, slightly muted shadows,
// warm and saturated lit surfaces (brightness-dependent saturation + "vibrance", so grey things do not
// stay grey); some of the grey-white veil is taken off in the distance; rain and storm cool and darken; night
// is blue only in the dark parts, lamps keep their colour.

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uColor;
uniform vec2 uResolution;
uniform float uTime, uNight, uSunStrength, uRainStrength, uWet;
uniform float uTWActive, uTWStorm, uTWRain, uTWHaze, uTWSnow;
uniform float uTWCloud;          // True Weathers cloud cover (Viewpoint's sky lags behind it)
uniform vec4 uTWProfile;        // True Weathers 2.0 weather rating: saturation, contrast, warmth, strength
uniform float uMist;              // Viewpoint's mist: fog, rain, snow, dawn (0..1)
uniform vec4 uOcWeather;          // storm, blizzard, front, flash (this mod's Java part, see ocFogHaze below)
uniform float uTWFlash;          // True Weathers lightning flash (0..~1.5, fades within a fraction of a second)
uniform float uSnowStrength;
uniform float uAdapted;          // brightness Viewpoint's eye has adapted to (cd/m2)
uniform float uExposure;         // Viewpoint's exposure this frame (with the correction from the frame average; Steady eyes)
uniform float uCameraTrauma;   // Viewpoint's camera shake (hits, blasts): the only signal of a "strong moment"
uniform float uEyeSky;           // Viewpoint's eye under the sky: 1 outdoors, ~0.8 under a canopy, ~0.5 deep inside a building
uniform float uOvercast, uTWApproach;   // cloud cover of Viewpoint's sky; approaching TW front (not used in this pass)
uniform mat4 uPlainViewProjection;  // camera projection (view direction of a sky pixel)
uniform mat4 uViewProjection;       // the same projection with this frame's TAA jitter - the depth was drawn with it
uniform vec3 uSkySun;               // the disc lighting the scene: the sun, and from 6 deg below the horizon the moon
uniform vec3 uSunTrue;              // the sun itself, day and night (all twilight here goes by this one: uSkySun jumps to the moon)
uniform mat3 uStarFrame;            // rotation of Viewpoint's star sky (the Milky Way turns with it)

uniform sampler2D uDepth;
uniform sampler2D uAlbedo;       // surface colour without light (to recognise lamp light)
uniform sampler2D uLight;        // the game's own light on the surface (pack input "light"; lamps and the night, not the flashlight)
uniform sampler2D uFarDepth;     // Viewpoint's far world (trees and houses beyond the range of the normal depth)
uniform vec2 uFarRange;          // its near and far plane; x = 0 when it was not drawn this frame
uniform vec4 uCamera;            // x = near, y = far clip plane of the camera
uniform usampler2DArray uFloorPlan;   // Viewpoint's floor plan: for every square round the player, whether it is indoors
uniform vec3 uPlanCorner;        // corner of the held part of the plan (squares, floor)
uniform vec3 uSceneOrigin;       // position of the scene in the world (squares, height)
// fire near characters (a lit torch): xyz in Viewpoint's scene (hand height), w = light range;
// set by this mod's Java part (OvercastWind), without it uOcFireCount = 0
uniform vec4 uOcFires[4];
uniform int uOcFireCount;
// player's feet in Viewpoint's scene (w = 1 when set): a moonless night measures a small sight radius from the
// character, not from the camera (in isometric view the camera is far away); set by this mod's Java part (OvercastWind),
// without it measured from the camera
uniform vec4 uOcPlayer;
#define OC_PLAYER_UNIFORM             // (lib/oc_headlights.glsl then does not declare it again)
// mains power round the player, 0..1 (this mod's Java part; 0 without it): 1 among houses while the grid is up, 0 once
// it is off and in a forest or a field far from houses, where nothing is lit by the grid (smoothly in between)
uniform float uOcGridPower;
uniform vec4 uOcCity;            // the city's glow on the night sky: xy = direction (scene x, z), z = half width on the horizon, radians, w = strength 0..1 (Java part; 0 without it)
uniform float uOcFlashlight;     // 1 while the player has a flashlight on (this mod's Java part; 0 without it)
// Viewpoint's frame generation (this mod's Java part; 0 without it): x = 1 while it runs (raindrops are drawn by the Java
// part), y = 1 when the Java part draws the vignette and grain after Viewpoint's copy of the picture without the HUD
// (frame generation moves everything in that copy with the world, so screen effects drawn here would slide across the
// screen in the generated frames)
uniform vec2 uOcFrameGen;
// Windows HDR on the game's screen (this mod's Java part, WindowsHdrLogic; 0 without it): 1 while Windows shows this SDR
// picture through the sRGB curve. Read only on the Auto setting of the Windows HDR option (the end of main).
uniform float uOcHdr;
// scene state from Viewpoint, independent of the frame (unlike the eye uAdapted, which adapts to what the camera looks
// at, with a delay): sky light in the light grid, moon brightness (phase) and its direction
uniform vec3 uSkyLevel;
uniform float uMoonLight;
uniform vec3 uSkyMoon;
uniform sampler2D uVolume;       // Viewpoint's light in the air (pack input "volume", half the screen): rgb = that light
                                 // (the shafts in rooms, lamp halos, a flashlight's beam), a = what the air lets through
uniform sampler2D uOcSky;        // ocSkyPass (1/4 of the screen): r = Milky Way glow, g = density of its faint stars,
                                 // b = clear sky x weight, a = weight (see oc_sky.frag)
uniform sampler2D uOcGlowV;      // ocGlowVPass (1/4 of the screen): the lamps' glow in dense fog at night (oc_glow.frag)
uniform sampler2D uOcFrame;      // ocFrame pass (2x1): texel 0 r = night background, g = indoors, b = underground, a = floor at the player;
                                 // texel 1 r = memory of Viewpoint's exposure (Steady eyes), b = lit part of the player's room

// distance to the far world in the pixel or -1 (sky / not drawn). Until the pack is reloaded the texture can be
// unbound and return garbage, hence the range zf > 0.5.
float farDist(vec2 uv) {
    if (uFarRange.x <= 0.0) return -1.0;
    float zf = texture(uFarDepth, uv).r;
    if (zf >= 1.0 || zf < 0.5) return -1.0;
    float n = uFarRange.x, f = uFarRange.y, ndc = zf * 2.0 - 1.0;
    return 2.0 * n * f / (f + n - ndc * (f - n));
}

// sky right next to the edge of a tree, roof or wire (up to ~3 px): no glow or star sparkle is added there,
// otherwise gaps between leaves and silhouette edges shine like white outlines
float skyEdge(vec2 uv) {
    vec2 px = 1.0 / uResolution;
    float e = 0.0;
    for (int ring = 1; ring <= 2; ring++)
        for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.785398 + float(ring) * 0.39;
            vec2 q = uv + vec2(cos(a), sin(a)) * px * 1.6 * float(ring);
            if (texture(uDepth, q).r < 1.0 || farDist(q) > 0.0) e += 1.0;
        }
    return e / 16.0;               // fraction of the neighbourhood taken by geometry: a wire ~0.1, a gap between leaves ~0.8
}
// skyEdge at this pixel, read once (steps 7c and 10b both need it on a night sky pixel)
float gSkyEdge = -1.0;
float skyEdgeHere(vec2 uv) { if (gSkyEdge < 0.0) gSkyEdge = skyEdge(uv); return gSkyEdge; }

// depth from the buffer (0..1) to distance from the camera - the plain inverse of the perspective projection
float linearDepth(float z) {
    float n = uCamera.x, f = uCamera.y, ndc = z * 2.0 - 1.0;
    return 2.0 * n * f / (f + n - ndc * (f - n));
}

// Sky or world in the pixel - soft and free of TAA jitter. This pass (final) gets the picture already smoothed over time
// (Viewpoint's TAA), but the depth and the far world from the current frame, drawn with a camera shifted by a fraction of
// a pixel (jitter, different every frame). A "sky / tree" boundary taken straight from depth would jump every frame
// along the edges of tree crowns and gaps between leaves, and since sky and ground are graded differently here, distant
// trees would flicker. Here: a read at the position moved back by the jitter and a sky mask interpolated from 4
// neighbouring texels (smooth, not 0/1).
vec2 gJitter;                    // this frame's jitter offset in uv (computed once per pixel in main)
float skyTexel(ivec2 t, ivec2 size, out float d) {   // 1 = sky; d = world distance in this texel
    t = clamp(t, ivec2(0), size - 1);
    float zz = texelFetch(uDepth, t, 0).r;
    d = -1.0;
    if (zz < 1.0) { d = linearDepth(zz); return 0.0; }
    if (uFarRange.x <= 0.0) return 1.0;
    float zf = texture(uFarDepth, (vec2(t) + 0.5) / vec2(size)).r;
    if (zf >= 1.0 || zf < 0.5) return 1.0;
    float n = uFarRange.x, f = uFarRange.y;
    d = 2.0 * n * f / (f + n - (zf * 2.0 - 1.0) * (f - n));
    return 0.0;
}
// fraction of sky at a point (bilinear interpolation of the mask); dSum/wSum collect the world distance from those texels
float skyMask(vec2 uv, inout float dSum, inout float wSum) {
    ivec2 size = textureSize(uDepth, 0);
    vec2 p = uv * vec2(size) - 0.5, f = fract(p);
    ivec2 i = ivec2(floor(p));
    float s = 0.0;
    for (int k = 0; k < 4; k++) {
        ivec2 o = ivec2(k & 1, k >> 1);
        float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y), d;
        float sk = skyTexel(i + o, size, d);
        s += w * sk;
        if (sk < 0.5) { dSum += w * d; wSum += w; }
    }
    return s;
}
// skyMask from four texels already read (a, b, c, d = the texels at i + (0,0), (1,0), (0,1), (1,1)), the same sums in the
// same order as skyMask
float skyMask4(vec2 uv, ivec2 size, vec4 sk, vec4 dk, inout float dSum, inout float wSum) {
    vec2 p = uv * vec2(size) - 0.5, f = fract(p);
    float s = 0.0;
    for (int k = 0; k < 4; k++) {
        ivec2 o = ivec2(k & 1, k >> 1);
        float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
        float skv = k == 0 ? sk.x : k == 1 ? sk.y : k == 2 ? sk.z : sk.w;
        float d = k == 0 ? dk.x : k == 1 ? dk.y : k == 2 ? dk.z : dk.w;
        s += w * skv;
        if (skv < 0.5) { dSum += w * d; wSum += w; }
    }
    return s;
}

// Open sky at a point: the depth (this frame, read back by the jitter) holds sky there and m of the frame height to
// the left, to the right, above and below. The colour comes from Viewpoint's TAA, which with a still camera keeps a
// long history and lets the swaying leaves of a crown linger in the gaps between them and along its edge; the depth
// already shows sky there, the colour still the crown's.
bool openSky(vec2 p, float m) {
    vec2 o = vec2(m * uResolution.y / uResolution.x, m);
    vec2 q[5] = vec2[5](p, p + vec2(o.x, 0.0), p - vec2(o.x, 0.0), p + vec2(0.0, o.y), p - vec2(0.0, o.y));
    for (int i = 0; i < 5; i++)
        if (texture(uDepth, q[i] + gJitter).r < 1.0 || farDist(q[i] + gJitter) >= 0.0) return false;
    return true;
}

#include "lib/oc_plan.glsl"
uniform float uFrameSeconds, uPreviousValid;
#include "lib/oc_move.glsl"
#include "lib/oc_look.glsl"

// Weather from the game and Viewpoint; True Weathers, when it runs, adds its own (the larger of the two counts).
// uOcWeather (this mod's Java part, 0 without it): x storm, y blizzard,
// z approaching front, w Viewpoint's lightning flash. uMist is the larger of the game's fog and the mist Viewpoint adds
// for rain (0.1 + 0.55 rain), snow (0.4 snow) and a calm dawn or dusk (up to 0.4): only fog above those is haze here.
float ocFogHaze() {
    float other = max(uRainStrength > 0.0 ? 0.1 + 0.55 * uRainStrength : 0.0, 0.4 * uSnowStrength);
    return smoothstep(0.3, 0.8, uMist) * smoothstep(0.0, 0.1, uMist - other);
}
float ocHaze() { return clamp(max(uTWActive * uTWHaze, ocFogHaze()), 0.0, 1.0); }
float ocStorm() { return clamp(max(uTWActive * uTWStorm, uOcWeather.x), 0.0, 1.0); }

// Thick fog (step 1b2): how far the game's fog reaches, as Viewpoint draws it - uSceneFog.y is the far end of its fog,
// lerp(sight reach, 40 m, fog) for the game's fog: 40 at "dense fog", about 200 at True Weathers' "fog" (game fog 0.85),
// about 450 in a thunderstorm (its light fog and rain) and 1000 or more in clear weather or ordinary rain. Rain and snow
// shorten it too, and True Weathers' haze and Viewpoint's mist both rise in a storm, so neither of those tells real fog:
// falling rain or snow turns this off. 1 = thick fog, 0 = none (also without the uniform).
uniform vec2 uSceneFog;
float ocThickFog(float rain) {
    float fall = max(rain, max(uSnowStrength, uTWActive * uTWSnow));
    float end = uSceneFog.y;
    return end > 1.0 ? (1.0 - smoothstep(220.0, 320.0, end)) * (1.0 - smoothstep(0.05, 0.3, fall)) : 0.0;
}
// Viewpoint's filmic curve (the default; another curve picked in Viewpoint gets a fog of about the same brightness), to
// bring a light computed from the scene's uniforms to the screen scale this pass works on
#ifdef OC_DEBUG
// for mask view 32: whether Viewpoint hands its own Contrast option to this pass (the include below sets a default)
#ifdef OPTION_CONTRAST
#define OC_DBG_VP_CONTRAST 1.0
#else
#define OC_DBG_VP_CONTRAST 0.0
#endif
#endif
#include "lib/tone_filmic.glsl"
// what a pixel would show without the flashlight (ocNoFlash) and the lamps' glow in dense fog (oc_glow.frag)
#include "lib/oc_glow.glsl"
// OC_NIGHT2, the night's model. 2 (the default since 2.0): the night by the light accounting, and one night with mains
// power and without it, at the exposure of a lamp-free frame (both below). 1: the light accounting alone. 0: the night
// as it was before 2.0, kept for comparison ("the released" picture, mask and rules in the comments below are that
// night's). A developer picks another stage with one line right after #version, e.g. "#define OC_NIGHT2 0"
// (dev/define.sh <n> OC_NIGHT2 off|1|2|default, or DEFINES="OC_NIGHT2=0" bash dev/compile.sh).
#ifndef OC_NIGHT2
#define OC_NIGHT2 2
#endif
// (the switch takes a value: defined without one, the stage tests below would not compile. "0 - - 1" is 1 then)
#if (0 - OC_NIGHT2 - 1) > 0
#error OC_NIGHT2 needs a value: 0, 1 or 2
#endif
#if OC_NIGHT2 < 1
#undef OC_NIGHT2
#endif
#if defined(OC_NIGHT2) && defined(OPTION_TONE_CURVE)
#if OPTION_TONE_CURVE != 0
// (the light accounting undoes Viewpoint's filmic curve only: with another curve picked in Viewpoint the night stays as
//  it was before 2.0)
#undef OC_NIGHT2
#endif
#endif
#if defined(OC_DEBUG) || defined(OC_NIGHT2)
// the light on a pixel in the units of the game's light grid (mask views 28-35; the night of OC_NIGHT2)
#include "lib/oc_light.glsl"
#include "lib/oc_headlights.glsl"
#endif
#ifdef OC_NIGHT2
#if OC_NIGHT2 >= 2
// OC_NIGHT2 2: on top of the light accounting, the night does not depend on what else is in the frame or on the grid -
// the sky's light is shown at the exposure of a frame without lamps, and a moonless night is the same night with mains
// power and without it; the lamps add their own light and nothing else.
#define OC_NIGHT2_EYE
// Viewpoint's exposure in a night frame without lamps. Its eye (uAdapted) follows the scene - the moon, the power -
// and not the frame; what follows the frame is a correction of the exposure: 1.189 (2^0.25) in a night frame without
// lamps, outdoors and in a dark building. That is 34 of the 36 readings of the main series (open ground, clear, new
// moon, quarter and full moon, 21:00 to 3:00, three camera pitches) and all 32 other lamp-free readings from 20:30 to
// 6:30 (the evening and morning series, overcast, a dark house, open ground with mains power, the sky above a lit
// street). The two exceptions are both at 21:00 with the camera facing the ground: 1.014 at new moon and 1.074 at full
// moon, so if that is Viewpoint's steady state there, this stage brightens the sky's light in such a frame by 17 % and
// 11 %. With a street lamp in the frame it is 0.84-0.88, which takes a quarter off everything the sky lights. At dusk
// and dawn it moves between 0.97 and 1.28.
#define OC_NIGHT_EXPOSURE 1.189
#endif
#endif
#ifdef OC_DEBUG
#if OC_DEBUG == 35
// mask view 35 asks whether a pack's pass can read Viewpoint's block of the sky's light (its lib/sky_light.glsl): entry 9
// holds the sun's or the moon's light on the ground (rgb) and the sky's level there (a)
layout(std140) uniform SkyLight { vec4 uSkyLight[10]; };
#endif
#endif


#ifndef OPTION_OC_MOOD
#define OPTION_OC_MOOD 0.6
#endif
#ifndef OPTION_OC_COLOUR
#define OPTION_OC_COLOUR 1.15
#endif
#ifndef OPTION_OC_WARMTH
#define OPTION_OC_WARMTH 0.5
#endif
// World: Air and distance effects (a toggle: Viewpoint defines it as 1 or 0). Off, the two distance steps below (1 and
// 1b) are left out with the air pass.
#ifndef OPTION_OC_ATMOSPHERE
#define OPTION_OC_ATMOSPHERE 1
#endif
// World: Distance haze, 0..2 (1: the pack's balance). Here it sets the share of Viewpoint's white veil taken off in
// step 1: all of it at 0, half at 1, none at 2; oc_air.frag adds its own haze by the same slider.
#ifndef OPTION_OC_HAZE
#define OPTION_OC_HAZE 1.0
#endif
// (a function and not a macro: Viewpoint takes a slider named inside a pack's own macro for one that needs a fixed
//  number in the source, and then links the whole pack again at every step of any slider while the options window is
//  open; see ocVpExposure in lib/oc_light.glsl)
float ocDehaze() { return (0.5 * (2.0 - OPTION_OC_HAZE)); }
// World: Fog density, 0.5..1.5 (1: the pack's fog). The thick fog of step 1b2 is the densest layer of a foggy frame, so
// below 1 its density goes with the square of the slider (0.5: a quarter), above 1 with the slider itself; the fog and
// mist of Viewpoint's own passes under it take the slider as it is (ocFogSlider in lib/distance.glsl). Read through a
// function, and the slider stands in no macro of this file (see ocDehaze above).
#ifndef OPTION_OC_FOG
#define OPTION_OC_FOG 1.0
#endif
float ocFogDensity() { return float(OPTION_OC_FOG); }
#ifndef OPTION_OC_NIGHT_REACH
#define OPTION_OC_NIGHT_REACH 0.6
#endif
#ifndef OPTION_OC_STARS
#define OPTION_OC_STARS 1.0
#endif
#ifndef OPTION_OC_NIGHT_EYE
#define OPTION_OC_NIGHT_EYE 0.7
#endif
#ifndef OPTION_OC_NIGHT
#define OPTION_OC_NIGHT 0.3
#endif
// Night: Colours (step 7i1). The id is plural: OPTION_NIGHT_COLOUR is Viewpoint's own "Night colour shift".
#ifndef OPTION_OC_NIGHT_COLOURS
#define OPTION_OC_NIGHT_COLOURS 0.0
#endif
// the share of the surface's own colour that the slider's top (1) gives back: half, as much as Kinder Nights. Seen
// in the game (10.12.2026): above about half the grass turns olive-yellow and autumn trees red, and the night looks
// like a dim day; small values also need a fine step, as a quarter of the full colour already shows at full moon.
#define OC_NIGHT_COLOURS_TOP 0.5
#ifndef OPTION_OC_DARKNESS
#define OPTION_OC_DARKNESS 0.6
#endif
#ifndef OPTION_OC_DARK_SIGHT
#define OPTION_OC_DARK_SIGHT 0.5
#endif
// how dim the scene must be before real darkness starts (step 6): the brightness Viewpoint's eye is adapted to, cd/m2
#define OC_DARK_FLOOR 0.08
#ifndef OPTION_OC_INDOOR_DARK
#define OPTION_OC_INDOOR_DARK 0.4
#endif
#ifndef OPTION_OC_BRIGHTNESS
#define OPTION_OC_BRIGHTNESS 1.0
#endif
#ifndef OPTION_OC_SHADOW_DETAIL
#define OPTION_OC_SHADOW_DETAIL 1.0
#endif
#ifndef OPTION_OC_STEADY_EYE
#define OPTION_OC_STEADY_EYE 1.0
#endif
#ifndef OPTION_OC_VIGNETTE
#define OPTION_OC_VIGNETTE 0.2
#endif
#ifndef OPTION_OC_GRAIN
#define OPTION_OC_GRAIN 0.02
#endif
#ifndef OPTION_OC_LIGHTNING
#define OPTION_OC_LIGHTNING 1.0
#endif
#ifndef OPTION_OC_LENS_DROPS
#define OPTION_OC_LENS_DROPS 0.3
#endif
// Windows HDR, a choice: Viewpoint defines OPTION_OC_HDR as the index of the chosen value and OPTION_OC_HDR_<VALUE> for
// each value (pack.properties: auto on off)
#ifndef OPTION_OC_HDR
#define OPTION_OC_HDR 0
#endif
#ifndef OPTION_OC_HDR_AUTO
#define OPTION_OC_HDR_AUTO 0
#define OPTION_OC_HDR_ON 1
#define OPTION_OC_HDR_OFF 2
#endif

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

#ifdef OC_NIGHT2
// ---- Viewpoint 0.1.7's spot records (its lib/spots.glsl and platform.SpotFormat) --------------------------------------
// Six vec4 a record, 33 records: the player's flashlight (kind 0, always record 0 when it is on), then the cars' low
// beams (kind 1) and rear lamps (kind 2). Viewpoint binds the block to every program by its NAME (GlProgram.bindBlocks,
// binding point 2), the pack's passes included, so the name SpotRecords must stay. Positions and directions are in the
// scene's space, the space scenePos() returns. The numbers are written out rather than included from Viewpoint's
// constants.glsl and lib/spots.glsl: that file loops over Viewpoint's uSpotCount, which a pack's pass never gets.
#define OC_SPOT_TEXELS 6
#define OC_SPOT_RECORDS 33
#define OC_SPOT_TORCH 0
#define OC_SPOT_LOW_BEAM 1
#define OC_SPOT_REAR 2
layout(std140) uniform SpotRecords { vec4 uSpots[OC_SPOT_TEXELS * OC_SPOT_RECORDS]; };
// The number of records written this frame. Viewpoint sets its uSpotCount only on its own programs, and records past
// the count keep old data (positions relative to where the player was then), so without this number the block cannot
// be trusted. This mod's Java part sets it (OvercastWindLogic); 0 without it, and then there are no headlights here.
uniform int uOcSpotCount;

// lowBeam of Viewpoint's lib/spots.glsl: l is the unit direction from the lamp to the point. A hot spot a little right
// of and under the axis, a wide spill, and above the axis the low beam's cut-off down to 3 %.
// (the light this pack adds to it, lib/oc_headlights.glsl, is summed next to it in ocHeadlightsOpen)
float ocLowBeam(vec3 axis, vec3 up, float cone, float wear, vec3 l) {
    float along = dot(l, axis);
    if (along <= 0.05) return 0.0;
    float x = dot(l, cross(axis, up)) / along, y = dot(l, up) / along;
    float spread = cone * (1.0 + 0.5 * wear), blur = 1.0 + wear;
    if (abs(x) > 3.0 * spread || y < -0.7 || y > 0.25) return 0.0;
    vec2 h = vec2((x - 0.035) / (0.07 * blur), (y + 0.026) / (0.025 * blur));
    float hot = exp(-dot(h, h)) * (1.0 - 0.6 * wear);
    float wide = x / spread, low = (y + 0.03) / 0.06;
    float spill = exp(-wide * wide) * (0.2 * exp(-low * low) + 0.05 * smoothstep(-0.7, -0.15, y));
    float edge = 0.01 + 0.02 * clamp(x / 0.1, 0.0, 1.0);
    return (hot + spill) * mix(0.03, 1.0, 1.0 - smoothstep(edge - 0.01, edge + 0.02, y));
}
// The light of the player's flashlight at a scene point, as the luma of colour x beam x falloff (torchBeam and
// spotFalloff of Viewpoint's lib/spots.glsl: the hot spot, the corona and the spill, without the reflector's rings and
// blotches and the hole in the hot spot, without the surface's facing and the shadow map, so an upper bound). 0 with
// the flashlight off (record 0 is then not a flashlight) and without the records.
float ocTorchLight(vec3 pos) {
    if (uOcSpotCount < 1) return 0.0;
    vec4 t0 = uSpots[0], t1 = uSpots[1], t3 = uSpots[3], t4 = uSpots[4];
    if (int(t1.w) != OC_SPOT_TORCH || t0.w <= 0.0) return 0.0;
    vec3 d = pos - t0.xyz;
    float dist = length(d), along = dot(d / max(dist, 1.0e-4), t1.xyz);
    if (dist >= t0.w || along <= t3.w) return 0.0;
    float a = acos(min(along, 1.0)), hot = max(uSpots[5].x, 1.0e-3), soft = max(t4.x, 0.01);
    float gap = (a - 2.2 * hot) / (0.5 * hot), coil = a / hot;
    float beam = exp(-coil * coil) + 0.12 * exp(-gap * gap) + 1.3 * t3.x * (1.0 - smoothstep(1.0 - soft, 1.0, a / acos(t3.w)));
    float x = dist / t0.w, window = clamp(1.0 - x * x * x * x, 0.0, 1.0);
    return dot(max(uSpots[2].rgb, 0.0), LUMA) * beam * window * window / pow(dist * dist + t4.y * t4.y, 0.5 * t4.z);
}
// Light of the cars' low beams and rear lamps at a scene point, as the luma of colour x beam x falloff x nose
// (spotLight of Viewpoint's lib/spots.glsl without the surface's facing and without the shadow map, so it is an upper
// bound: it also "lights" what stands behind an obstacle). open: how open the point is to the sky (Viewpoint's
// spotOpen, 0..1); it matters only for lamps flagged "outside" (no shadow map); 1.0 ignores it. The player's
// flashlight (kind 0) is left out: it has its own rules in this pass.
float ocHeadlightsOpen(vec3 pos, float open) {
    float sum = 0.0;
    int n = min(uOcSpotCount, OC_SPOT_RECORDS);
    for (int i = 0; i < n; i++) {
        int at = i * OC_SPOT_TEXELS;
        vec4 t0 = uSpots[at], t1 = uSpots[at + 1];
        int kind = int(t1.w);
        if (kind != OC_SPOT_LOW_BEAM && kind != OC_SPOT_REAR) continue;
        vec3 d = pos - t0.xyz;
        float dist = length(d), reach = t0.w;
        if (reach <= 0.0 || dist >= reach) continue;
        vec3 l = d / max(dist, 1.0e-4);
        float beam, extra = 0.0;
        if (kind == OC_SPOT_LOW_BEAM) {
            vec4 t3 = uSpots[at + 3];
            // (up to 1.3 of it on the ground: ocHeadlightFacing)
            extra = (1.0 + OC_HEAD_LIFT) * ocHeadlightExtra(t1.xyz, t3.xyz, uSpots[at + 5].y, reach, l, dist, pos);
            beam = ocLowBeam(t1.xyz, t3.xyz, t3.w, uSpots[at + 5].y, l);
        } else {
            beam = smoothstep(-0.3, 0.6, dot(l, t1.xyz));                      // rearBeam
        }
        if (beam + extra <= 0.0) continue;
        float x = dist / reach, window = clamp(1.0 - x * x * x * x, 0.0, 1.0);
        float falloff = window * window / (dist * dist + 0.25);                // spotFalloff, not a torch
        float nose = smoothstep(0.1, 0.6, dot(d, t1.xyz))                      // spotNose (d is not normalised there)
            * (uSpots[at + 5].w > 0.5 ? smoothstep(0.0, 0.1, open) : 1.0);
        sum += dot(max(uSpots[at + 2].rgb, 0.0), LUMA) * (beam * falloff + extra) * nose;
    }
    return sum;
}
float ocHeadlights(vec3 pos) { return ocHeadlightsOpen(pos, 1.0); }
// How far from the character's eyes the headlights' light is taken first in the light accounting (metres: all of it up
// to OC_SPOT_NEAR, none from OC_SPOT_FAR on). Viewpoint lights only its near ground with the spots, and that ground can
// end 41-45 m from the player (measured in Riverside), well inside the low beams' reach of 64 m; past it comes
// Viewpoint's far world, which no spot lights. A far beam taken first kept a third of the road's light as local light
// right up to that end, so the lit road stopped in a hard line across the frame: 2 times the brightness of the road
// behind the line under a full moon and 5 times on a moonless night, where Viewpoint's picture has a step of 1.2. Past
// OC_SPOT_FAR a beam counts like any other light the records do not name: as the sky's within the sky's budget.
#define OC_SPOT_NEAR 24.0
#define OC_SPOT_FAR 40.0
#endif

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// screen noise: an integer hash of the pixel and the frame number (a sine hash at coordinates in the thousands of
// pixels loses precision and draws moving diagonal lines).
float pixelNoise(ivec2 p, int frame, int salt) {
    uint h = uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ uint(frame) * 2798796415u ^ uint(salt) * 2246822519u;
    h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u;
    return float(h) / 4294967295.0;
}

// Windows HDR (the end of main): the exact, piecewise sRGB encoding of the gamma 2.2 brightness of c, so that Windows'
// sRGB decoding gives the screen what a gamma 2.2 screen shows for c
vec3 ocWindowsHdr(vec3 c) {
    vec3 l = pow(clamp(c, 0.0, 1.0), vec3(2.2));
    return mix(12.92 * l, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l));
}

vec3 viewRay(vec2 uv) {
    mat4 inv = gInv;
    vec2 ndc = uv * 2.0 - 1.0;
    vec4 a = inv * vec4(ndc, -1.0, 1.0), b = inv * vec4(ndc, 1.0, 1.0);
    return normalize(b.xyz / b.w - a.xyz / a.w);
}

// >>> OC_STARS (generated: python3 tools/bright_stars.py; do not edit by hand)
// Dead County Nights - the 512 brightest stars (down to V = 3.98). Generated by tools/bright_stars.py.
// Source: Yale Bright Star Catalogue, 5th Revised Ed. (Hoffleit & Warren 1991), public domain.
// Cells: 16 declination bands x 32 right ascension cells; star: RA16|Dec16, (V*100+200)|(B-V*100+50)<<11.
const int OC_STAR_BANDS = 16, OC_STAR_RAS = 32;
const uint OC_STAR[1024] = uint[](
    0x0f959dd7u, 0x00060a47u, 0x0fcab09du, 0x00046a4du, 0x12210494u, 0x000381e0u, 0x166a2866u, 0x0006a20cu,
    0x1bbc4c39u, 0x0004d242u, 0x18bd521au, 0x0004d253u, 0x1cd96259u, 0x00019170u, 0x1c646d1cu, 0x00015214u,
    0x1dac869cu, 0x0000f1d5u, 0x196985c6u, 0x00011a4bu, 0x1f22883au, 0x000101f9u, 0x1a3e8b12u, 0x00054232u,
    0x1e52a35du, 0x000191e9u, 0x1dd4b351u, 0x00061188u, 0x184ed570u, 0x00017a54u, 0x11efe760u, 0x0004b240u,
    0x2e99115fu, 0x000110f6u, 0x286f151du, 0x000271e6u, 0x23d427dcu, 0x00051a49u, 0x27262d3bu, 0x00046a17u,
    0x27203b50u, 0x00042240u, 0x27e84891u, 0x00023a0fu, 0x2b5d5956u, 0x00059182u, 0x21f059e9u, 0x00051a41u,
    0x29c05f1fu, 0x00014248u, 0x2bb2630au, 0x000221a9u, 0x2ee2658du, 0x00066a01u, 0x2c2361f3u, 0x0000fa20u,
    0x275f6201u, 0x00010255u, 0x23746860u, 0x000271f5u, 0x28c56db4u, 0x0006621cu, 0x2719680bu, 0x00056239u,
    0x2c756f9fu, 0x00028a46u, 0x246b724eu, 0x0000e1dcu, 0x2845705cu, 0x00014a14u, 0x2c4c742du, 0x00048a42u,
    0x2c2076dcu, 0x00056a4fu, 0x265f7bb2u, 0x00017201u, 0x21197d71u, 0x00021234u, 0x264284bbu, 0x0000d14du,
    0x2ec5858au, 0x0006896bu, 0x264284bbu, 0x0000c175u, 0x2c7282b1u, 0x0000d9e0u, 0x2a1883ccu, 0x0006022fu,
    0x2b1c887cu, 0x0000d945u, 0x2a239603u, 0x0000d905u, 0x297a9c5fu, 0x0003c8c7u, 0x297a9c60u, 0x0004514du,
    0x23979ce4u, 0x00025207u, 0x25c9a9ceu, 0x000279e5u, 0x256dad69u, 0x00050a49u, 0x2c08b384u, 0x00067a40u,
    0x2fd1b9d9u, 0x00012a16u, 0x29b2baddu, 0x00014232u, 0x23f3bd77u, 0x00054a32u, 0x21e0d6e2u, 0x0003f22cu,
    0x2f4fd9e5u, 0x0000f18au, 0x21d8dd53u, 0x0002121eu, 0x2cdddf14u, 0x00057a35u, 0x2a4cedf5u, 0x0005e9e6u,
    0x3ef001acu, 0x0004ca4cu, 0x3d8e0bc0u, 0x00045a13u, 0x316d0c28u, 0x00015250u, 0x369a149du, 0x00043a3au,
    0x3a351039u, 0x0004aa53u, 0x36bd1845u, 0x0001322cu, 0x31b730b6u, 0x0001420fu, 0x375f3dbdu, 0x00021a49u,
    0x350e4442u, 0x00020880u, 0x380448e1u, 0x000551edu, 0x3cad5707u, 0x0000e17au, 0x34a654c3u, 0x00010223u,
    0x32315d48u, 0x0001b18cu, 0x34bc5c7fu, 0x00010232u, 0x3da75c8eu, 0x0003ca48u, 0x3e845d84u, 0x0001924fu,
    0x31c363eeu, 0x000101c2u, 0x3d0460bdu, 0x0005523fu, 0x32646a1cu, 0x0001522au, 0x39b772fbu, 0x000461d5u,
    0x3b69714cu, 0x00028248u, 0x32807911u, 0x00011a4du, 0x3a5e8761u, 0x000189a1u, 0x37dc817cu, 0x000131ccu,
    0x3af686b4u, 0x0001ba4au, 0x388f84fcu, 0x0000fa4fu, 0x35858212u, 0x00011a54u, 0x33f591c2u, 0x0000e1aeu,
    0x3cbf948au, 0x0000e1c7u, 0x3c9a9ccau, 0x0000f1aeu, 0x3e7f98c8u, 0x0001022bu, 0x35e7a22fu, 0x0004721du,
    0x3aafa21fu, 0x00016a4bu, 0x305eb517u, 0x00069201u, 0x3106b9d5u, 0x000621e5u, 0x3910bafeu, 0x000109efu,
    0x3e9fc4ccu, 0x00010a27u, 0x38c2c12eu, 0x00015236u, 0x3cbddc03u, 0x0004b1ffu, 0x3d36ec21u, 0x00012976u,
    0x3d52f241u, 0x0006919au, 0x3704f34cu, 0x0001d225u, 0x3fa6f72du, 0x0004c24eu, 0x43d504acu, 0x0004f9b7u,
    0x41e004a9u, 0x00021a52u, 0x42640fb6u, 0x00067a1du, 0x46ad1fb1u, 0x0002020cu, 0x4fee2dd9u, 0x0001322cu,
    0x43d92d28u, 0x0005024au, 0x4f9e2ef1u, 0x00063a54u, 0x4f8a3c62u, 0x000131d0u, 0x4d213e65u, 0x00053200u,
    0x4d8d3ae2u, 0x0005224bu, 0x431b3fd9u, 0x00052254u, 0x429146b7u, 0x00013a05u, 0x4b3d4db7u, 0x0006a1d6u,
    0x426a4fddu, 0x00064a0du, 0x471b55f8u, 0x0000c1a9u, 0x4a0052b6u, 0x0006fa31u, 0x464b53f3u, 0x0004d23du,
    0x4dc85c76u, 0x00048255u, 0x423a616cu, 0x0006c1a5u, 0x46726575u, 0x0002b230u, 0x44186d49u, 0x0001ba49u,
    0x4bc98e54u, 0x0001b1dbu, 0x4c469685u, 0x0004b996u, 0x4397937du, 0x000109f8u, 0x44b69378u, 0x0000e21du,
    0x441f9507u, 0x0000ea47u, 0x40479519u, 0x0000f24bu, 0x47f49030u, 0x00053a4cu, 0x440b9ba5u, 0x0000f9afu,
    0x42a79fbdu, 0x0000e1d4u, 0x441e9fdau, 0x0000f201u, 0x4573a63fu, 0x0000f1deu, 0x4630a3cdu, 0x0000e20au,
    0x4071a408u, 0x00010219u, 0x4c6da3e0u, 0x0006622cu, 0x4964aab0u, 0x0000e21du, 0x4f3ab396u, 0x000529adu,
    0x49e3b3e3u, 0x0000f1fcu, 0x4281b77eu, 0x0002da15u, 0x49eeb3f8u, 0x0000ea2du, 0x43c0b45fu, 0x0005da32u,
    0x4b3bbb4fu, 0x0000e16bu, 0x42d9bbf8u, 0x0002d183u, 0x487dbce3u, 0x0000e1b9u, 0x4af5bacdu, 0x0000e1d5u,
    0x46eebdcbu, 0x000329f7u, 0x4b51be32u, 0x00053a09u, 0x4f19c44cu, 0x00017981u, 0x4bb7c322u, 0x000671ffu,
    0x463cceeau, 0x00014255u, 0x4adce996u, 0x000131f5u, 0x4223efdfu, 0x0004ca55u, 0x56c62225u, 0x0003324bu,
    0x548830fdu, 0x0004a246u, 0x553e439cu, 0x0000f9f6u, 0x507243eeu, 0x00045249u, 0x56cb4a6cu, 0x0000e95eu,
    0x5a764c29u, 0x0003b180u, 0x56534ef3u, 0x000151bdu, 0x5e1a4b34u, 0x000151f6u, 0x58454af9u, 0x0006fa23u,
    0x59ec4d4du, 0x00010a49u, 0x5d9b49a0u, 0x0006fa4bu, 0x51c448dcu, 0x0000da54u, 0x5d6f56adu, 0x0002e9e1u,
    0x5ca4536eu, 0x00057216u, 0x56d25274u, 0x00022254u, 0x50cd5d15u, 0x00010238u, 0x52b17b33u, 0x0004822au,
    0x5eb9861du, 0x000459d1u, 0x5fd481cdu, 0x0005b9f4u, 0x5f0b8e08u, 0x000471f4u, 0x5a0d9677u, 0x0005120fu,
    0x5c0ba0b9u, 0x0006e211u, 0x57fca695u, 0x0005e22eu, 0x55a6a6dfu, 0x00010a36u, 0x5a68afe5u, 0x00074928u,
    0x5fd3aabau, 0x000131b0u, 0x5adcaa76u, 0x0000f9e9u, 0x5b9aae6fu, 0x0001f9e9u, 0x5673aa1du, 0x0000f24cu,
    0x502ca90fu, 0x00017253u, 0x57deb10cu, 0x0000c9e2u, 0x5c72b93fu, 0x0000e20fu, 0x5594c3bcu, 0x0005e1d6u,
    0x5bd8c4f9u, 0x0004d1e1u, 0x54bbc108u, 0x0004b1f3u, 0x5a99c9d3u, 0x0000e192u, 0x5581cb22u, 0x0001d1ccu,
    0x599dc81eu, 0x00013a05u, 0x58a5cbe7u, 0x00054a14u, 0x55dff4eau, 0x0001d93cu, 0x666b07c0u, 0x0004c194u,
    0x69551280u, 0x0003d226u, 0x610e2378u, 0x0006a239u, 0x6cc92a51u, 0x000689efu, 0x602f364eu, 0x00062207u,
    0x68f337a2u, 0x00013a13u, 0x6ba83174u, 0x0004fa4bu, 0x66a73b27u, 0x000239cau, 0x62793a5bu, 0x000421e4u,
    0x6aeb3daeu, 0x0001e22bu, 0x60123d3du, 0x00030a30u, 0x6bd93f5cu, 0x00029a3bu, 0x624e3e75u, 0x0004aa45u,
    0x66764409u, 0x0000d98eu, 0x649d4685u, 0x0004e253u, 0x68394807u, 0x00019036u, 0x6e6e6c8du, 0x0004ba31u,
    0x680e6f4eu, 0x00063245u, 0x68f8737du, 0x000579ffu, 0x6afb78c6u, 0x0005122cu, 0x670d82cfu, 0x000139cbu,
    0x6882854fu, 0x000169efu, 0x692f9e61u, 0x000209dbu, 0x6af7a651u, 0x0004ba4fu, 0x63d5aba2u, 0x000159ceu,
    0x629aabe0u, 0x00017254u, 0x69a2b72eu, 0x0001c1bbu, 0x6a19bc04u, 0x0002622au, 0x620cc272u, 0x00024a4au,
    0x6219cc67u, 0x0002a9e9u, 0x61fbca43u, 0x00054227u, 0x6114cb80u, 0x0004ba41u, 0x669ece85u, 0x00024251u,
    0x6afad912u, 0x000409fcu, 0x6e28d88bu, 0x0004822du, 0x684de721u, 0x00029238u, 0x6020e4beu, 0x0004b23eu,
    0x6910e85du, 0x000279e7u, 0x697ff462u, 0x0001ba0fu, 0x61e3f703u, 0x00056236u, 0x6369f96bu, 0x00050255u,
    0x73730374u, 0x0005622cu, 0x71840c32u, 0x00053221u, 0x745c0ef0u, 0x0004e230u, 0x714d13d1u, 0x0005223du,
    0x7bc318c6u, 0x000601f8u, 0x73581f5du, 0x00050a4du, 0x721d27b0u, 0x0004722au, 0x728c25dbu, 0x0004523du,
    0x745537ebu, 0x000178d4u, 0x78c436bbu, 0x0001f9dfu, 0x7b3b3120u, 0x0000ea51u, 0x7e4a3bc5u, 0x0000f972u,
    0x7d3c3c94u, 0x0000e995u, 0x723f3dd3u, 0x00010996u, 0x7f933b06u, 0x0000e1a7u, 0x77983ba2u, 0x0000d1ddu,
    0x7c9739afu, 0x00010a18u, 0x76443877u, 0x00013a30u, 0x7c4d3c39u, 0x0000d245u, 0x771342a4u, 0x0005b256u,
    0x726a5200u, 0x0004c251u, 0x7a7159e5u, 0x0001824eu, 0x73af64e7u, 0x0006118eu, 0x7e5f6716u, 0x0005b24fu,
    0x7df08768u, 0x0002b235u, 0x7df08768u, 0x00037238u, 0x7f0d838au, 0x0001a24du, 0x70208f25u, 0x0000d92au,
    0x7f2790d6u, 0x0001ea19u, 0x77f39cfdu, 0x0002c24cu, 0x72a7a306u, 0x000139cdu, 0x7abead38u, 0x000681dau,
    0x7953adedu, 0x0004920cu, 0x7b1fa8d2u, 0x00017229u, 0x70f8b146u, 0x0001a1c8u, 0x7219bfd4u, 0x0004aa16u,
    0x7be0c3cau, 0x0004820eu, 0x7446c642u, 0x0005ba49u, 0x790ecbc7u, 0x00014a20u, 0x7ed4d758u, 0x00015a0bu,
    0x727eddcfu, 0x00019241u, 0x7813e59cu, 0x000429ebu, 0x7f8bebb2u, 0x0004a1f0u, 0x7e06ee84u, 0x00016a48u,
    0x7538f405u, 0x0006b23eu, 0x849a1d08u, 0x0001da23u, 0x85d02068u, 0x0006b1c5u, 0x8cd72469u, 0x00045a30u,
    0x8dd724d5u, 0x00014a3eu, 0x88842b3au, 0x0001aa4fu, 0x89e63387u, 0x0002fa07u, 0x87f833c5u, 0x00010a39u,
    0x83783450u, 0x0001023cu, 0x8a883f24u, 0x000758fau, 0x890739cdu, 0x0000e16cu, 0x8e203b95u, 0x0001022au,
    0x8bca4f7eu, 0x000149eau, 0x876e51a7u, 0x0002e0eeu, 0x88745f2eu, 0x0004b1ffu, 0x89215da6u, 0x0003b21au,
    0x8d105845u, 0x00063228u, 0x8e116751u, 0x00031a28u, 0x834a628eu, 0x0001624cu, 0x8d3c7080u, 0x00012249u,
    0x82827e59u, 0x00034a31u, 0x8ef97996u, 0x0002da52u, 0x8f968b0eu, 0x000481e3u, 0x84d489e3u, 0x0006821au,
    0x82b19d8eu, 0x00018a3cu, 0x8923a7dfu, 0x000539d1u, 0x8efca630u, 0x00026244u, 0x8efda630u, 0x00026244u,
    0x865ea909u, 0x00020a3bu, 0x8d55b4ebu, 0x00052a08u, 0x82d2b02au, 0x00019a46u, 0x867ebd10u, 0x000531ddu,
    0x83d9bdd9u, 0x0001b23fu, 0x8d9ac14fu, 0x0001f23du, 0x842bc01du, 0x0001a255u, 0x846ecf33u, 0x00029218u,
    0x8c9cd3b2u, 0x00024115u, 0x8f18d2e4u, 0x000651d8u, 0x891cd480u, 0x0004423bu, 0x816ed3ffu, 0x00045a4eu,
    0x8e0be7dbu, 0x000659b7u, 0x8776e2d0u, 0x00033a50u, 0x88d0ec7bu, 0x0001d229u, 0x8f67f20au, 0x00014a1cu,
    0x84abf863u, 0x00047239u, 0x9598025au, 0x0000d9e3u, 0x9d971461u, 0x0001f9d0u, 0x95d31044u, 0x00049a32u,
    0x96922fc3u, 0x0002221cu, 0x91c32acau, 0x00013223u, 0x9b472fc1u, 0x0004ba29u, 0x96392e2fu, 0x0004aa35u,
    0x98f22ebeu, 0x0004a240u, 0x96b32fbfu, 0x00048a48u, 0x977a310du, 0x0006611du, 0x9e113c07u, 0x0000f9f4u,
    0x975246b4u, 0x00019189u, 0x9257480du, 0x0002ea18u, 0x9f434e3fu, 0x0002a229u, 0x97864de2u, 0x0001ea2eu,
    0x9d414b66u, 0x00040a43u, 0x99d15d47u, 0x0004f252u, 0x91056c28u, 0x0001394fu, 0x9c386e38u, 0x000529cdu,
    0x97d76bf8u, 0x00017a28u, 0x9c376e38u, 0x00037244u, 0x9d3077d7u, 0x0001f1c8u, 0x95f177ddu, 0x00018a16u,
    0x94b97e0eu, 0x0001d99eu, 0x9a2a9463u, 0x000361d4u, 0x9b48981eu, 0x000568c4u, 0x95eea836u, 0x0001c237u,
    0x9b3dae90u, 0x00026a3fu, 0x9646aa09u, 0x00031249u, 0x9e90b00au, 0x000481ddu, 0x9477b7f0u, 0x00061224u,
    0x91dcbb8bu, 0x00020998u, 0x9ef5c437u, 0x00054248u, 0x93b7cba1u, 0x000199f3u, 0x9bb8d51du, 0x00067a23u,
    0x9a5bd317u, 0x0005fa46u, 0x94c1dc02u, 0x0002f233u, 0x96a1dc61u, 0x00016241u, 0x959ff62eu, 0x000171c1u,
    0xa95f017eu, 0x00013996u, 0xabe306feu, 0x0005920fu, 0xa15e169cu, 0x00052990u, 0xaa11141au, 0x00031a1du,
    0xa6c51e38u, 0x00014233u, 0xa24b27fau, 0x00013a3au, 0xadeb27e1u, 0x0001ba47u, 0xad5829a0u, 0x0001f1e5u,
    0xa2482871u, 0x000149e7u, 0xa23528bdu, 0x00014a33u, 0xa2a72826u, 0x00015a4bu, 0xaf2b34ccu, 0x000659d5u,
    0xa8af3a02u, 0x0001296du, 0xa0044415u, 0x0006b1e8u, 0xa3bd47cfu, 0x0005f1f2u, 0xa00242a5u, 0x00069210u,
    0xa7884f3eu, 0x0004ca43u, 0xa7db52b9u, 0x0004b13au, 0xad5a50d1u, 0x0001a98eu, 0xad5a50d1u, 0x0001b1e8u,
    0xa2b25291u, 0x00047a2du, 0xa1cf6827u, 0x000411f2u, 0xa14d6da2u, 0x00028a20u, 0xa4fc6961u, 0x0005624cu,
    0xaf11789eu, 0x0005f224u, 0xa6819d55u, 0x000499d6u, 0xab319afeu, 0x0005a22eu, 0xa5fea62bu, 0x000181a7u,
    0xaf61a2c2u, 0x00048a23u, 0xa964a4f2u, 0x00027238u, 0xa565a799u, 0x00019248u, 0xa4ddaa94u, 0x0001e190u,
    0xacf2b202u, 0x000399e1u, 0xabfbb563u, 0x00018a50u, 0xa353b801u, 0x0001d202u, 0xae59badeu, 0x00053213u,
    0xa76cbd98u, 0x0003ea1eu, 0xa998bf9au, 0x0004823au, 0xa8e7c157u, 0x00017a47u, 0xae7dca7bu, 0x00016a0cu,
    0xaf72c8e7u, 0x00019221u, 0xa7c3d021u, 0x000519fcu, 0xaafde24du, 0x0004aa08u, 0xa40bebeau, 0x0002f240u,
    0xa7f0f601u, 0x0006c9bau, 0xaafbf250u, 0x000441eeu, 0xa2fdf38eu, 0x00047a24u, 0xa183f2f0u, 0x0004ea53u,
    0xb2a80c66u, 0x00068196u, 0xb6c10a17u, 0x0001fa4bu, 0xbc331607u, 0x0005d9aau, 0xb1c21708u, 0x000201f4u,
    0xba3f2174u, 0x0001699cu, 0xb73d20ecu, 0x0006ba1bu, 0xbfcb21b0u, 0x0004a244u, 0xb8e72a49u, 0x000101e9u,
    0xbc8e2809u, 0x0002e241u, 0xbe5335afu, 0x000341f3u, 0xbaa4367eu, 0x00010205u, 0xba6b35c6u, 0x0005623fu,
    0xbfec3febu, 0x0001a986u, 0xb4ec3ff3u, 0x000151ceu, 0xb7ad3e7du, 0x00051a55u, 0xb04c4962u, 0x0001e230u,
    0xb0e963beu, 0x00066a01u, 0xb457635au, 0x0001c246u, 0xbb6c601du, 0x0002f255u, 0xbb056ea3u, 0x000689f9u,
    0xbd086db5u, 0x0001aa21u, 0xbf49770du, 0x000521f5u, 0xb0a97425u, 0x0004d247u, 0xb67f89f6u, 0x000131eau,
    0xb67b9b09u, 0x000229f7u, 0xb971a059u, 0x00049a26u, 0xb75ab24bu, 0x00047229u, 0xb459b802u, 0x00061204u,
    0xb4fabf55u, 0x0005ca4au, 0xb728c691u, 0x000190cbu, 0xb1e5d4adu, 0x0004c24du, 0xb940d949u, 0x0003b1a4u,
    0xb050dd8cu, 0x0004c9beu, 0xba8cdf7fu, 0x0001a252u, 0xbe79e0e0u, 0x0006ba3cu, 0xb61be2a1u, 0x0002ca3cu,
    0xbc32f5adu, 0x00014a32u, 0xcca60693u, 0x0000f236u, 0xc528116cu, 0x0005922du, 0xcf7e1e59u, 0x0006d240u,
    0xcb091efbu, 0x0003e253u, 0xc6e92453u, 0x0003117bu, 0xcc1820dau, 0x0003c1edu, 0xc3f627a2u, 0x000129f5u,
    0xc16b384du, 0x000410d0u, 0xcd343feau, 0x0004b23cu, 0xc4535fdcu, 0x00022a02u, 0xc97e65d7u, 0x00030205u,
    0xc31060a5u, 0x00019230u, 0xcc5d7ee7u, 0x000191bcu, 0xc3f37d85u, 0x0005423bu, 0xcf96899bu, 0x00018179u,
    0xce1d8eecu, 0x0001a1abu, 0xce1c8eecu, 0x0001fa53u, 0xc622931eu, 0x0000f982u, 0xc1ddae2du, 0x00011a4du,
    0xc93abf66u, 0x000651a7u, 0xca62babeu, 0x0004a1dfu, 0xc16ebc59u, 0x00010244u, 0xcbe6cdb5u, 0x00049241u,
    0xc991cff3u, 0x00020243u, 0xc02fd2aau, 0x000179e7u, 0xc279d7c2u, 0x00059243u, 0xc065dcb3u, 0x0001d945u,
    0xc783f03bu, 0x00019a41u, 0xc212fc03u, 0x0004ba46u, 0xd0680734u, 0x000539a7u, 0xd41f01a2u, 0x0002a1abu,
    0xd6590a15u, 0x000119bfu, 0xd5aa0f42u, 0x0001f9d4u, 0xd23908bbu, 0x00035a20u, 0xda8d1456u, 0x00011a1au,
    0xd65a5ab7u, 0x00043218u, 0xd9af659bu, 0x00029a37u, 0xd3f66911u, 0x00027a44u, 0xd7d275ffu, 0x0004e97bu,
    0xd02f75a9u, 0x000181b5u, 0xd11c82beu, 0x0001d213u, 0xdb8e961du, 0x00016a35u, 0xd3dca46fu, 0x00053211u,
    0xd77caeefu, 0x000469dau, 0xdd75b6e5u, 0x00013205u, 0xd11ab867u, 0x0001d228u, 0xd0e2bed9u, 0x0005423fu,
    0xd7f2dd63u, 0x0004721fu, 0xd902e34eu, 0x000241bcu, 0xd2c6ec99u, 0x00067a17u, 0xd314efdau, 0x0003723fu,
    0xde26f380u, 0x0004da28u, 0xe6ff15f2u, 0x00018a56u, 0xe29a7aebu, 0x0006a248u, 0xe34085f4u, 0x00012a4bu,
    0xe9769e59u, 0x00062998u, 0xe629a3afu, 0x0001b9f9u, 0xe770c3beu, 0x00031a2du, 0xe03acce6u, 0x0004b1fbu,
    0xe3efd33bu, 0x00045a47u, 0xe45ae518u, 0x0000e20bu, 0xee68fc54u, 0x0004ca09u, 0xfef31afdu, 0x00037192u
);
const uint OC_STAR_CELL[257] = uint[](
    0x00000000u, 0x00000000u, 0x00000000u, 0x00000000u, 0x00000000u, 0x00000000u, 0x00000000u, 0x00000000u,
    0x00000000u, 0x00000000u, 0x00010001u, 0x00020001u, 0x00020002u, 0x00020002u, 0x00020002u, 0x00020002u,
    0x00030002u, 0x00030003u, 0x00030003u, 0x00040004u, 0x00040004u, 0x00060005u, 0x00070006u, 0x00080008u,
    0x000a0008u, 0x000c000cu, 0x000d000cu, 0x000e000du, 0x000e000eu, 0x000f000eu, 0x0010000fu, 0x00100010u,
    0x00100010u, 0x00120010u, 0x00130012u, 0x00140014u, 0x00150015u, 0x00160016u, 0x001d0019u, 0x00250021u,
    0x002c0027u, 0x002e002du, 0x00310031u, 0x00340033u, 0x00370037u, 0x00380037u, 0x003b003bu, 0x003c003cu,
    0x003d003cu, 0x0041003fu, 0x00420042u, 0x00430042u, 0x00450044u, 0x00480046u, 0x004e004cu, 0x0051004fu,
    0x00570052u, 0x00590057u, 0x005d005bu, 0x005e005du, 0x00620060u, 0x00620062u, 0x00630063u, 0x00670064u,
    0x00690067u, 0x006a006au, 0x006b006bu, 0x006e006eu, 0x00730072u, 0x00780075u, 0x007b0079u, 0x007c007cu,
    0x007c007cu, 0x0083007du, 0x008a0086u, 0x0090008bu, 0x00980096u, 0x00990099u, 0x00990099u, 0x009b009bu,
    0x009b009bu, 0x009b009bu, 0x009c009bu, 0x009d009cu, 0x009f009du, 0x00aa00a7u, 0x00ab00abu, 0x00ab00abu,
    0x00ae00acu, 0x00b000afu, 0x00b300b0u, 0x00ba00b9u, 0x00be00bbu, 0x00c200c2u, 0x00c200c2u, 0x00c300c2u,
    0x00c400c3u, 0x00c500c4u, 0x00c600c5u, 0x00ca00c7u, 0x00d200d0u, 0x00d300d3u, 0x00d300d3u, 0x00d600d5u,
    0x00d900d7u, 0x00d900d9u, 0x00db00dau, 0x00de00ddu, 0x00e000dfu, 0x00e400e4u, 0x00e800e6u, 0x00eb00e9u,
    0x00ed00ecu, 0x00f000efu, 0x00f400f2u, 0x00f700f4u, 0x010000ffu, 0x01010100u, 0x01040102u, 0x01040104u,
    0x01070104u, 0x01090108u, 0x010b010au, 0x010f010eu, 0x01120110u, 0x01140113u, 0x01160115u, 0x01190118u,
    0x01190119u, 0x01190119u, 0x011d011au, 0x0121011eu, 0x01240124u, 0x01260125u, 0x012b0129u, 0x012c012bu,
    0x012e012eu, 0x01300130u, 0x01340131u, 0x01370135u, 0x013b0139u, 0x0140013cu, 0x01420140u, 0x01440143u,
    0x01460145u, 0x01480146u, 0x01480148u, 0x014f014eu, 0x01510150u, 0x01550155u, 0x01560156u, 0x015c015au,
    0x015d015du, 0x015e015du, 0x015f015fu, 0x01640162u, 0x01660165u, 0x01690167u, 0x016b016bu, 0x016c016bu,
    0x016e016cu, 0x0170016eu, 0x01730171u, 0x01780177u, 0x017c0179u, 0x0181017du, 0x01810181u, 0x01840184u,
    0x01850185u, 0x01850185u, 0x018b0187u, 0x018e018cu, 0x01930192u, 0x01960195u, 0x01970196u, 0x019c0198u,
    0x019c019cu, 0x01a0019eu, 0x01a301a0u, 0x01a801a5u, 0x01ab01abu, 0x01ac01acu, 0x01af01acu, 0x01b301b1u,
    0x01b301b3u, 0x01b401b4u, 0x01b601b5u, 0x01b701b6u, 0x01ba01b9u, 0x01bb01bau, 0x01c001beu, 0x01c101c0u,
    0x01c201c1u, 0x01c301c2u, 0x01c801c5u, 0x01c801c8u, 0x01ca01cau, 0x01ca01cau, 0x01cd01cbu, 0x01cd01cdu,
    0x01cf01cfu, 0x01d301d2u, 0x01d301d3u, 0x01d401d4u, 0x01d701d7u, 0x01db01d9u, 0x01dc01dcu, 0x01dd01dcu,
    0x01e001deu, 0x01e401e3u, 0x01e401e4u, 0x01e401e4u, 0x01e401e4u, 0x01e401e4u, 0x01e601e5u, 0x01e901e7u,
    0x01ea01e9u, 0x01eb01eau, 0x01ec01ebu, 0x01ee01edu, 0x01f001f0u, 0x01f001f0u, 0x01f201f1u, 0x01f501f4u,
    0x01f501f5u, 0x01f601f5u, 0x01f601f6u, 0x01f601f6u, 0x01f601f6u, 0x01f601f6u, 0x01f601f6u, 0x01f601f6u,
    0x01f801f7u, 0x01f801f8u, 0x01fa01f9u, 0x01fa01fau, 0x01fb01fau, 0x01fd01fcu, 0x01fe01fdu, 0x01fe01feu,
    0x01ff01ffu, 0x01ff01ffu, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u,
    0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u, 0x02000200u,
    0x02000200u
);
// <<< OC_STARS

int ocStarCellStart(int ci) {
    uint w = OC_STAR_CELL[ci >> 1];
    return int((ci & 1) == 0 ? (w & 0xffffu) : (w >> 16u));
}

vec3 starColour(float bv) {
    return bv < 0.6 ? mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.97, 0.92), clamp((bv + 0.3) / 0.9, 0.0, 1.0))
                    : mix(vec3(1.0, 0.97, 0.92), vec3(1.0, 0.78, 0.58), clamp((bv - 0.6) / 1.0, 0.0, 1.0));
}

// the brightest stars from the catalogue (Yale BSC), drawn after Viewpoint's temporal smoothing, so they do not fade when
// the camera moves. e = direction in the equatorial frame, pix = pixel angle. We search only the pixel's cell and its
// neighbours (near the poles the whole band).
vec3 brightStars(vec3 e, float pix) {
    float dec = asin(clamp(e.z, -1.0, 1.0));
    float ra = atan(e.y, e.x);
    if (ra < 0.0) ra += 6.2831853;
    int band = clamp(int((degrees(dec) + 90.0) / 180.0 * float(OC_STAR_BANDS)), 0, OC_STAR_BANDS - 1);
    int rc = int(ra / 6.2831853 * float(OC_STAR_RAS)) % OC_STAR_RAS;
    float sigma = max(0.75 * pix, 1e-5);
    vec3 sum = vec3(0.0);
    for (int db = -1; db <= 1; db++) {
        int b = band + db;
        if (b < 0 || b >= OC_STAR_BANDS) continue;
        bool polar = b == 0 || b == OC_STAR_BANDS - 1;
        int n = polar ? OC_STAR_RAS : 3;
        for (int k = 0; k < n; k++) {
            int r = polar ? k : (rc + k - 1 + OC_STAR_RAS) % OC_STAR_RAS;
            int ci = b * OC_STAR_RAS + r;
            int s0 = ocStarCellStart(ci), s1 = ocStarCellStart(ci + 1);
            for (int i = s0; i < s1; i++) {
                uint w0 = OC_STAR[2 * i], w1 = OC_STAR[2 * i + 1];
                float sra = float(w0 & 0xffffu) / 65536.0 * 6.2831853;
                float sdec = radians(float(w0 >> 16u) / 65535.0 * 180.0 - 90.0);
                vec3 dir = vec3(cos(sdec) * cos(sra), cos(sdec) * sin(sra), sin(sdec));
                float d = length(dir - e) / sigma;
                if (d > 6.0) continue;
                float vmag = (float(w1 & 2047u) - 200.0) / 100.0;
                float bv = (float(w1 >> 11u) - 50.0) / 100.0;
                float bright = min(0.896 * pow(10.0, -0.4 * vmag), 3.0);     // Vega (V = 0) ~0.9
                float halo = vmag < 1.5 ? 0.05 * exp(-0.5 * d * d / 9.0) : 0.0;  // the brightest with a faint halo
                sum += starColour(bv) * bright * (exp(-0.5 * d * d) + halo);
            }
        }
    }
    return sum;
}


// a random number 0..1 from a cell of a 3D grid (the band's faint stars)
float cellNoise(ivec3 c, int salt) {
    uvec3 v = uvec3(c + 1048576) * uvec3(1597334677u, 3812015801u, 2798796415u);
    uint h = v.x ^ v.y ^ v.z ^ uint(salt) * 2246822519u;
    h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u;
    return float(h) / 4294967295.0;
}

// the Milky Way is not seen as a smooth cloud: to the naked eye it is a glow with grains of countless faint stars.
// pix = angle of one pixel; cells ~2.5 px, in some of them a faint star a little wider than a pixel (a narrower star
// twinkles when the camera moves, hitting the middle of a pixel one moment and falling between pixels the next).
// dens (oc_sky) = how many: more in the bright star clouds, none in the dark lanes. Brightness like real stars: many
// faint ones, few bright (grains of one brightness read as an even noise over the band).
float starDust(vec3 e, float dens, float pix) {
    float scale = 1.0 / (2.5 * max(pix, 1e-4));
    vec3 o = e * scale;
    ivec3 id = ivec3(floor(o));
    if (cellNoise(id, 0) > 0.4 * dens) return 0.0;
    vec3 at = vec3(id) + 0.25 + 0.5 * vec3(cellNoise(id, 1), cellNoise(id, 2), cellNoise(id, 3));
    float d = length(o - at) / 0.26;                                  // ~0.65 px: sharp points, not fluff
    return (0.05 + 0.95 * pow(cellNoise(id, 4), 6.0)) * exp(-0.5 * d * d);   // mostly at the edge of seeing: a texture
}

// how bright the band reaches the screen (step 10): the star grain and the smooth glow, on the screen scale
#ifndef MW_GRAIN_SCREEN
#define MW_GRAIN_SCREEN 0.3
#endif
#ifndef MW_GLOW_SCREEN
#define MW_GLOW_SCREEN 0.2
#endif
// how the glow over the horizon reaches the screen (step 10b): the trace of airglow and the city at full strength (warm,
// sodium lamps on haze), both at the horizon
#define OC_AIRGLOW vec3(0.0105, 0.0115, 0.013)
#define OC_CITY_GLOW vec3(0.2312, 0.1527, 0.0866)
// the sky's floor at dusk and dawn (step 10c): where it ends (true sun's height), its brightness on the screen, its colours
#define OC_TWILIGHT_END -0.30
#define OC_TWILIGHT_SCREEN 0.17
#define OC_TWILIGHT_BLUE vec3(0.72, 1.0, 1.5)
#define OC_TWILIGHT_WARM vec3(1.35, 1.0, 0.7)
// the share of Viewpoint's own sky that a moonlit night sky keeps on the screen (after the game's contrast at the end)
#define OC_MOON_SKY 0.4
// the flashlight's glow in dense fog (step 10d): its brightness on the screen along the beam, its colour
#define OC_FLASH_GLOW 0.03
#define OC_FLASH_GLOW_TINT vec3(1.0, 0.98, 0.94)
// OC_FLASH_RANGE (1, 2 or 3): how far the player's flashlight reaches. It comes from the option Night: Flashlight reach
// (ocFlashReach, a choice: short 1, medium 2, long 3; medium without the option); a developer's own
// "#define OC_FLASH_RANGE n" right after #version wins over the option. It is always defined, so the "#else" branches
// of "#ifdef OC_FLASH_RANGE" below are the pass as it was before the option and are no longer compiled: there
// the beam's floor on a moonless night ended 13-18 m from the eyes (step 7g), while past that
// Viewpoint's beam (its reach is 50 m) stays in the picture wherever a rule lets its light through: most in rain, where
// its glow in the air lights trees 50-70 m ahead four times as bright as with the flashlight off.
// Now the flashlight has one reach: between OC_FLASH_NEAR and OC_FLASH_FAR metres from the eyes its own
// share of a pixel's light is taken out of Viewpoint's picture (flashKeep at the lamp mask), with mains power and
// without, and the beam's floor of step 7g ends over the same distance. On a dry night:
//   1  13-18 m, as before the option
//   2  20-30 m, and the beam's floor obeys 0.6 of the night's far limit (step 7a), which is spent by 35 m
//   3  30-45 m, 0.4 of the far limit
// In rain, snow and mist every value keeps 13-18 m and the whole far limit (flashNearV, flashFarV, flashLimitV at the
// lamp mask): there Viewpoint's picture of what the beam lights gets brighter with the distance, as the glow in the
// air adds up along the view, and a longer reach would show a road brighter 20 m ahead than 10 m ahead.
#ifndef OPTION_OC_FLASH_REACH
#define OPTION_OC_FLASH_REACH 1
#endif
#ifndef OPTION_OC_FLASH_REACH_SHORT
#define OPTION_OC_FLASH_REACH_SHORT 0
#define OPTION_OC_FLASH_REACH_MEDIUM 1
#define OPTION_OC_FLASH_REACH_LONG 2
#endif
#ifndef OC_FLASH_RANGE
#if OPTION_OC_FLASH_REACH == OPTION_OC_FLASH_REACH_SHORT
#define OC_FLASH_RANGE 1
#elif OPTION_OC_FLASH_REACH == OPTION_OC_FLASH_REACH_LONG
#define OC_FLASH_RANGE 3
#else
#define OC_FLASH_RANGE 2
#endif
#endif
#ifdef OC_FLASH_RANGE
#if OC_FLASH_RANGE == 1
#define OC_FLASH_DRY vec3(13.0, 18.0, 1.0)
#elif OC_FLASH_RANGE == 2
#define OC_FLASH_DRY vec3(20.0, 30.0, 0.6)
#elif OC_FLASH_RANGE == 3
#define OC_FLASH_DRY vec3(30.0, 45.0, 0.4)
#else
#error OC_FLASH_RANGE needs a value: 1, 2 or 3
#endif
#define OC_FLASH_NEAR flashNearV
#define OC_FLASH_FAR flashFarV
// the light of the air in rain and mist without the flashlight, times the sky's light (as airN of OC_NIGHT2)
#ifndef OC_FLASH_AIR
#define OC_FLASH_AIR 1.2
#endif
#else
#define OC_FLASH_NEAR 13.0
#define OC_FLASH_FAR 18.0
#endif
// moonlight in a dark room (step 7g): how strongly the room round a moon shaft or a moonlit patch is lifted towards
// Viewpoint's own picture of it (never above 0.9 of that picture): a soft rim round the patch and a trace of its light
// on the nearest wall and furniture. 3 = the faint glow as released, 0 = none; it follows the moon's phase (nothing at
// new moon), reaches up to ~20 % of the screen height from the patch and leaves far corners and windowless rooms black
#ifndef OC_MOON_ROOM
#define OC_MOON_ROOM 7.0
#endif
// moonlight through windows and doors in a dark room (step 7g): the share of the brightness of Viewpoint's moon shafts
// ("Light beams in rooms") and moonlit patches, as the night steps left it, that reaches the screen. 1 = all of it, as
// before: under a low full moon a shaft then stood in a black room at 85-98 % of white, and a kitchen with four
// windows came out as bright as with its own light on. The brighter the shaft in Viewpoint's picture, the more
// of the cut it gets (the faint shafts of a high or half moon keep most of their light). Only bright light in an unlit
// room at night with the moon up; lamp light, fire, outdoors and the day are not touched. With a flashlight on, the
// cut goes by the flashlight's share of the pixel's light (ocTorchLight): none of it in the flashlight's spot, all of
// it on a shaft the flashlight does not reach, so switching the flashlight on no longer brings the shafts back.
// (the curve of step 7g is at its lowest from 0.25 down: any shaft then ends at ~0.13 of white, and a lower value
//  changes nothing more)
// (the night before 2.0 keeps its released cut and its 0.35)
#ifndef OC_MOON_BEAM
#ifdef OC_NIGHT2
#define OC_MOON_BEAM 0.31
#else
#define OC_MOON_BEAM 0.35
#endif
#endif
// the sun's shafts in a room by day (step 0c): the share of Viewpoint's "Light beams in rooms" that is kept. At
// Viewpoint's 1.0 a shaft of a low sun is a white wall across the room: by a window it reaches the screen's white and
// hides the wallpaper, the cabinets and the door behind it. 1 = Viewpoint's picture untouched, 0 = no shafts. The light
// is taken out of the air only (Viewpoint's own record of it, pack input "volume"), so the sun's patch on the floor and
// the walls, the room next to the shaft, lamp light, the outdoors and the night stay as they are. OC_SUN_BEAM_TOP: the
// most light a kept shaft adds on the tone curve's input scale (white is 2.0), so a shaft does not burn out again
// right at the window. Only with Viewpoint's filmic tone curve (OC_NIGHT2).
#ifndef OC_SUN_BEAM
#define OC_SUN_BEAM 0.5
#endif
#ifndef OC_SUN_BEAM_TOP
#define OC_SUN_BEAM_TOP 0.7
#endif
// the moon's shafts in a room, the air's part (step 0c at night): the share of the light Viewpoint's "Light beams in
// rooms" puts into the room's air under the moon that is kept. The cut of step 7g (OC_MOON_BEAM) goes by the
// picture's brightness and leaves out a pixel lit by a lamp, so in a room that lamp light reaches (a television
// switched on, a lamp next door) the shaft stood at Viewpoint's full strength, by a window close to the screen's
// white. This one takes the light out of the air itself, as step 0c does for the sun,
// whatever lights the surfaces behind it. Only cool light: the lamps' halos and the flashlight's beam are in the
// same buffer and stay. 1 = Viewpoint's shaft untouched (the night before 2.0 keeps it so).
#ifndef OC_MOON_AIR
#ifdef OC_NIGHT2
#define OC_MOON_AIR 0.15
#else
#define OC_MOON_AIR 1.0
#endif
#endif
// (the same share in a room with its own light on, by the lit share of the player's room, uOcRoomLight. 1: the
//  shaft stays Viewpoint's there, as step 7g leaves it too, and under a full moon a white haze then stands over
//  half of a lit kitchen, close to the screen's white. 0.5 takes that haze down to about the level of a room a
//  lamp next door lights. Never below OC_MOON_AIR)
#ifndef OC_MOON_AIR_LIT
#define OC_MOON_AIR_LIT 0.5
#endif
// (1: the cut ends where Viewpoint's fog begins to hide the pixel: the air's light over a room seen through fog
//  from outdoors is the fog's own. 0: no such limit)
#ifndef OC_MOON_AIR_FOG
#define OC_MOON_AIR_FOG 1.0
#endif
// light from outside in a dark room at night (the light accounting of OC_NIGHT2): how much local light a pixel in a
// building needs before all of it counts as local, as a multiple of the open-air threshold (a quarter of the open
// sky's light). At 1 a street lamp's light through a window kept 0.85 of Viewpoint's picture as far into the room
// as the game spreads it, ~5 m, like a room with its own light on; higher, the pool is dimmer. A room with its
// own lamp on is far above the threshold either way. Above ground only: a cellar is as it was.
#ifndef OC_ROOM_FAINT
#define OC_ROOM_FAINT 2.4
#endif
// ...and below that threshold the local share falls with the square of the light (1) or with the light itself (0):
// the game's light of a street lamp falls only by a quarter over the first 3 m of the room, so a share that follows
// the light dims the whole pool evenly; squared, the far part of the pool loses more than the part at the window
// (measured in a living room 6 m deep: the pool's end 4.3 m -> 3.7 m from the window wall, a quarter dimmer at it).
#ifndef OC_ROOM_FAINT_SQ
#define OC_ROOM_FAINT_SQ 1.0
#endif
// where the night ends for the rules of step 7g that are measured from the character (the sight circle round the feet
// and the brighter near ground of the night's floor, and the far dark of a moonless night beyond the sight radius):
// they are full while Viewpoint's night (uNight, by the game's clock, the same in any weather) is above
// OC_NIGHT_END_HI and gone at OC_NIGHT_END_LO. uNight is 1 from late evening until about 4:00, ~0.77 at 5:00, ~0.37 at
// 6:00, when Viewpoint's eye is still a night's, ~0.30 at 6:15, ~0.23 at 6:30, when the eye opens and its picture
// brightens, ~0.19 at 6:45 and ~0.11 at 7:00 (mid-September; in July 0.53 at 5:30, 0.33 at 6:00, 0.25 at 6:15, and
// the eye opens a quarter of an hour earlier against uNight).
// OC_NIGHT_END_FLOOR: what the night's floor turns into while those rules go, as a share of Viewpoint's picture, the
// same at every distance from the character (falling to 0.55 of it far away, like the moonlit floor). Without it the
// floors lost their near part before the picture had brightened: for a quarter to half an hour of the game the
// ground round the character was darker than both the night before and the dawn after (mid-September, new moon,
// the ground at the feet 20 of 255 at 6:00, 6 at 6:15, 9 at 6:30, 15 at 6:45; under a full moon all the near ground
// 24, 18, 8, 10, 16), and the same on the way into the night. An even floor has no rim, so no circle comes back
#ifndef OC_NIGHT_END_LO
#define OC_NIGHT_END_LO 0.2
#endif
#ifndef OC_NIGHT_END_HI
#define OC_NIGHT_END_HI 0.35
#endif
#ifndef OC_NIGHT_END_FLOOR
#define OC_NIGHT_END_FLOOR 0.65
#endif
// the glow of lamps and lit windows in dense fog at night (step 10d): its strength on the screen
#define OC_LAMP_GLOW 0.6
// one colour for the whole band: to the dark-adapted eye the Milky Way is a faint, slightly warm grey (the golden core and
// blue arms of photographs are long exposures; with blue-white arms a lit cloud under the band reads as a blue stain)
const vec3 MW_TINT = vec3(1.0, 0.93, 0.82);

// a night without the moon (see step 7g): from the moon in the sky (moonGeo: phase brightness x height above the horizon
// x clouds) when Viewpoint gives its direction, otherwise from the game's moon and the sky light, and as the last resort
// from Viewpoint's eye (which changes with the camera pitch and lags at dusk)
float ocMoonless(float moonGeo, float skyL) {
    if (moonGeo >= 0.0) return 1.0 - smoothstep(0.06, 0.25, moonGeo);
    if (skyL > 0.0) {
        float moonUp = clamp(uMoonLight, 0.0, 1.0) * smoothstep(-0.03, 0.12, uSkyMoon.y) * (1.0 - 0.8 * clamp(uOvercast, 0.0, 1.0));
        return (1.0 - smoothstep(0.012, 0.035, moonUp)) * (1.0 - smoothstep(0.14, 0.19, skyL));
    }
    return uAdapted > 0.0 ? (1.0 - smoothstep(-4.3, -3.5, log(uAdapted) / log(10.0))) : 0.0;
}

// the surface's own colour at night, per unit of brightness (steps 7i and 7i1): the albedo a little muted and cooled, as
// colours look by night (as it is, grass would come out olive). v: Viewpoint's picture of the pixel; dK: the pixel's
// colour now, kept where there is no albedo (the far world); lampC: the colour that lamp and fire light keep.
vec3 ocNightSurface(vec3 v, vec3 dK, vec3 lampC, float lampLit, float fireLit) {
    vec3 alV = texture(uAlbedo, vUv).rgb;
    float La = dot(alV, LUMA);
    vec3 dV = mix(alV / max(La, 1e-4), vec3(1.0), 0.25) * vec3(0.9, 0.97, 1.12);
    dV = La > 0.02 ? dV / dot(dV, LUMA) : dK;
    vec3 ilV = v / max(alV, vec3(0.04));
    float warmV = max(max(smoothstep(1.2, 1.7, ilV.r / max(ilV.b, 1e-4)), lampLit), fireLit);
    return mix(dV, lampC, warmV);
}

// Developer mask view (dev/MASKS.md; the views are listed at the end of main). The pass guesses from Viewpoint's finished
// picture what lights a pixel and keeps the answers in masks that later steps change and read; with OC_DEBUG = <view id>
// defined right after #version (by the dev tools: nothing in the pack defines it and there is no option for it) the pass
// returns the masks of that view instead of the picture. OC_DBG_R/G/B(id, value) keeps a value for one channel of view
// id at the place where the mask has it, OC_DBG_RGB all three. Without OC_DEBUG these lines are empty and the pass is
// the same, token for token.
#ifdef OC_DEBUG
vec3 gDbg = vec3(0.0);           // the chosen view; stays 0 where the step that sets a value did not visit the pixel
#define OC_DBG_R(id, v) { if (OC_DEBUG == (id)) gDbg.r = (v); }
#define OC_DBG_G(id, v) { if (OC_DEBUG == (id)) gDbg.g = (v); }
#define OC_DBG_B(id, v) { if (OC_DEBUG == (id)) gDbg.b = (v); }
#define OC_DBG_RGB(id, v) { if (OC_DEBUG == (id)) gDbg = (v); }
#else
#define OC_DBG_R(id, v)
#define OC_DBG_G(id, v)
#define OC_DBG_B(id, v)
#define OC_DBG_RGB(id, v)
#endif


// Light down the cellar stairs (main(), after the indoor mask): the share of the lighting of the storey above that
// reaches a surface at the top of the flight.
#define OC_WELL_LIGHT 1.0

// OC_OWN_ROOM: the sun's shafts (0c) and the clear air of a room in thick fog (1b2) are for the rooms of the building
// the player stands in only (ownRoom in main). 0: as before, for every room the floor plan holds.
#ifndef OC_OWN_ROOM
#define OC_OWN_ROOM 1.0
#endif
// The length (m) of the straight line between two points of the scene that runs over the open outdoors, by Viewpoint's
// floor plan: twelve points along the line, each asked for the square under it (the first storey that exists there,
// going down from the point's own: the air over a street has no square of its own, and a stairwell or a hall two
// storeys high is still the building). A square the plan does not hold is not counted.
float ocWayOutdoors(vec3 from, vec3 p) {
    vec3 d = p - from;
    float n = 0.0;
    for (int i = 0; i < 12; i++) {
        vec3 q = from + d * ((float(i) + 0.5) / 12.0);
        ivec2 sq = ivec2(floor(-(uSceneOrigin.x + q.x)), floor(-(uSceneOrigin.z + q.z)));
        int lv = planLevel(q, 0.0);
        for (int k = 0; k < 4; k++) {
            uvec2 s = planCell(sq, lv - k);
            if ((s.r & 1073741824u) == 0u) break;
            if ((s.g & 1u) != 0u) { if ((s.g & 128u) != 0u) n += 1.0; break; }
        }
    }
    return length(d) * n / 12.0;
}

void main() {
    gInv = uInvPlainViewProjection;
    vec4 src = texture(uColor, vUv);
    vec3 srcVP = max(src.rgb, 0.0);       // Viewpoint's picture as it is (src changes below; step 11 compares with this)
    vec3 c = max(src.rgb, 0.0);

    float rain = clamp(max(uRainStrength, uTWActive * max(uTWRain, uTWStorm)), 0.0, 1.0);
    float storm = ocStorm();
    float day = clamp(uSunStrength, 0.0, 1.0) * (1.0 - uNight);
    // the day as the sun gives it, for telling a room seen through a window by day (seenIn below). Viewpoint cuts its sun
    // strength by its overcast, the larger of the game's fog, the rain or snow and 0.8 of the clouds (sun strength = the
    // sun's height 0-12 deg x (1 - 0.85 overcast)), so in True Weathers' dense fog (game fog 1.0) a noon counts 0.15, the
    // strength of a dusk. A room behind a pane and the space under a roof then counted as a room seen at dusk, kept as
    // lit by its lamp and out of the fog, and the panes and roofs of a house stood out darker and sharp from its fogged
    // walls. In dense fog (a visual range under 15-30 m, as for denseFog below) the sun's height counts instead;
    // elsewhere, True Weathers' lighter fog included, and with the sun below the horizon it is the day as before.
    float dayS = max(day, ocThickFog(rain) * (1.0 - smoothstep(15.0, 30.0, clamp(0.28 * uSceneFog.y, 8.0, 90.0)))
                        * (dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(0.0, 0.2079, normalize(uSunTrue).y) : 0.0));
    // sky light (moonless night ~0.12, with the moon ~0.22, day ~1) - 0 when Viewpoint does not provide it
    float skyL = dot(max(uSkyLevel, vec3(0.0)), LUMA);
    // the moon actually in the sky: lit share of its disc (from Viewpoint's sun and moon directions, the ones its sky draws
    // the disc with) x its height above the horizon x clouds; -1 when Viewpoint does not provide the directions. Waxing and
    // waning moons count alike. Not uMoonLight or the sky light: both carry the game's own moon phase, which often runs a
    // step off the sky's (a last quarter the game takes for a waning gibbous lit the night like a full moon), and the sky
    // light does not know whether the moon is up at all.
    float moonGeo = -1.0;
    if (dot(uSkyMoon, uSkyMoon) > 0.25 && dot(uSunTrue, uSunTrue) > 0.25)
        moonGeo = (0.5 - 0.5 * dot(normalize(uSkyMoon), normalize(uSunTrue))) * smoothstep(-0.03, 0.12, uSkyMoon.y)
                * (1.0 - 0.8 * clamp(uOvercast, 0.0, 1.0));
    // "strong moment" (eye noise and grain only then): Viewpoint's camera shake
    float stress = clamp(uCameraTrauma * 2.0, 0.0, 1.0);

    // 1. taking off the white veil in the distance: a bright, grey component is subtracted in proportion to distance
    // this frame's jitter: the screen centre in the projection without and with jitter (no correction when Viewpoint does
    // not provide the projection)
    {
        vec4 q = uViewProjection * (gInv * vec4(0.0, 0.0, 0.5, 1.0));
        gJitter = abs(q.w) > 1e-6 ? 0.5 * q.xy / q.w : vec2(0.0);
        if (any(greaterThan(abs(gJitter) * vec2(textureSize(uDepth, 0)), vec2(2.0)))) gJitter = vec2(0.0);
    }
    float z = texture(uDepth, vUv + gJitter).r;
    // skyK: fraction of sky (0 = world, 1 = sky) from the mean of 5 points ~0.6 texel round the pixel; fractional at
    // the edges of tree crowns, so sky and world blend instead of switching. dist: world distance in the neighbourhood (a
    // tree edge has the tree's distance, not the sky's)
    float skyK, dist;
    {
        vec2 u0 = vUv + gJitter, dt = 0.6 / vec2(textureSize(uDepth, 0));
        float dS = 0.0, wS = 0.0;
        // The five taps (0.6 texel apart) share their texels: the centre's 2 x 2 block, and each side tap either that
        // block or the block one texel further, whose new column or row is read here once (8-12 texels, not 20).
        ivec2 size = textureSize(uDepth, 0);
        vec2 uR = u0 + vec2(dt.x, 0.0), uL = u0 - vec2(dt.x, 0.0), uU = u0 + vec2(0.0, dt.y), uD = u0 - vec2(0.0, dt.y);
        ivec2 iC = ivec2(floor(u0 * vec2(size) - 0.5));
        int sR = int(floor(uR.x * float(size.x) - 0.5)) - iC.x, sL = int(floor(uL.x * float(size.x) - 0.5)) - iC.x;
        int sU = int(floor(uU.y * float(size.y) - 0.5)) - iC.y, sD = int(floor(uD.y * float(size.y) - 0.5)) - iC.y;
        vec4 kC, dC;
        kC.x = skyTexel(iC, size, dC.x);                  kC.y = skyTexel(iC + ivec2(1, 0), size, dC.y);
        kC.z = skyTexel(iC + ivec2(0, 1), size, dC.z);    kC.w = skyTexel(iC + ivec2(1, 1), size, dC.w);
        vec4 kR = kC, dR = dC, kL = kC, dL = dC, kU = kC, dU = dC, kD = kC, dD = dC;
        if (sR == 1) { kR.xz = kC.yw; dR.xz = dC.yw; kR.y = skyTexel(iC + ivec2(2, 0), size, dR.y); kR.w = skyTexel(iC + ivec2(2, 1), size, dR.w); }
        if (sL == -1) { kL.yw = kC.xz; dL.yw = dC.xz; kL.x = skyTexel(iC + ivec2(-1, 0), size, dL.x); kL.z = skyTexel(iC + ivec2(-1, 1), size, dL.z); }
        if (sU == 1) { kU.xy = kC.zw; dU.xy = dC.zw; kU.z = skyTexel(iC + ivec2(0, 2), size, dU.z); kU.w = skyTexel(iC + ivec2(1, 2), size, dU.w); }
        if (sD == -1) { kD.zw = kC.xy; dD.zw = dC.xy; kD.x = skyTexel(iC + ivec2(0, -1), size, dD.x); kD.y = skyTexel(iC + ivec2(1, -1), size, dD.y); }
        skyK = (2.0 * skyMask4(u0, size, kC, dC, dS, wS) + skyMask4(uR, size, kR, dR, dS, wS) + skyMask4(uL, size, kL, dL, dS, wS)
              + skyMask4(uU, size, kU, dU, dS, wS) + skyMask4(uD, size, kD, dD, dS, wS)) / 6.0;
        dist = wS > 1e-4 ? dS / wS : 1e5;
    }
    // distance from the character's eyes (feet from this mod's Java part + 1.6 m), not from the camera: a camera behind the
    // back drops and moves closer when pitched, so night steps measured from the camera would brighten the same places
    // when looking up. In first person it is almost the same. Without the Java part and for the far world (no near
    // depth) - from the camera.
    float distEye = (uOcPlayer.w > 0.5 && z < 1.0) ? length(scenePos(vUv, z) - uOcPlayer.xyz - vec3(0.0, 1.6, 0.0)) : dist;
    bool isSky = skyK > 0.5;                                     // small steps without a soft transition
    OC_DBG_R(5, skyK)
    // 0. the sky of a low sun without bands. Viewpoint's picture reaches this pass in 8 bits, and the glow round a low sun
    //    fades over hundreds of pixels, so each channel steps by one level every 3-20 px. The steps below steepen that
    //    sky (mood, colour, warmth, the game's contrast) and the pink cut in 7d reads the ratio of blue to green, which
    //    jumps with every blue step, so the one-level steps would show as bands and thin dark streaks round the setting
    //    sun. Here, before any step, a sky pixel takes the mean of itself and 8 points of sky round it (a spiral up to
    //    16 px, turned by the pixel's noise), each counted only within a few levels of the pixel: a one-level step is
    //    smoothed into the gradient it came from, a cloud's edge, the sun's disc, a roof or a star is not. Fully with the
    //    true sun from 7 deg below the horizon to 17 deg above it, none below 12 deg below or above 27 deg: the noon sky
    //    and the night sky with its stars are not touched.
    if (skyK > 0.99 && dot(uSunTrue, uSunTrue) > 0.25) {
        float debW = smoothstep(-0.2, -0.12, uSunTrue.y) * (1.0 - smoothstep(0.3, 0.45, uSunTrue.y));
        if (debW > 0.001) {
            vec3 c0 = c, acc = c;
            float wsum = 1.0, rot = 6.2831853 * pixelNoise(ivec2(gl_FragCoord.xy), 0, 31);
            for (int i = 0; i < 8; i++) {
                float a = rot + 2.3999632 * float(i);
                vec2 q = vUv + vec2(cos(a), sin(a)) * (16.0 * sqrt((float(i) + 0.5) / 8.0)) / uResolution;
                vec3 s = max(texture(uColor, q).rgb, 0.0);
                float d = max(max(abs(s.r - c0.r), abs(s.g - c0.g)), abs(s.b - c0.b)) * 255.0;
                float w = (texture(uDepth, q + gJitter).r >= 1.0 && farDist(q + gJitter) < 0.0 ? 1.0 : 0.0) * (1.0 - smoothstep(2.5, 6.0, d));
                acc += s * w; wsum += w;
            }
            c = mix(c0, acc / wsum, debW);
            src.rgb = c;
        }
    }
    // lamp light in the pixel: picture colour divided by surface colour = colour of the lighting; lamps shine warm,
    // Viewpoint's night is blue. Places lit by a lamp do not darken at night (Viewpoint's eye judges a lit room
    // as dark as a room without power, so eye adaptation alone cannot tell them apart).
    // eye in a building: under a roof (uEyeSky) and without a view of the outdoors - a gazebo or shelter with a view out is outdoors
    // Where the player stands: squares under near geometry at the centre of the frame (the character and what is right
    // next to it) according to the floor plan; without a plan - an estimate from the sky above the eye and the view of
    // the outdoors.
    // Large halls (school, warehouse, library) are indoors too; a gazebo without walls is outdoors. A floor below zero = underground.
    // indoors / underground / floor at the player and the night background are computed once per frame by the ocFrame pass
    // (oc_frame.frag), not by every pixel, and the values there are smoothed over time, so the whole picture does not jump
    // when the character steps into shade or under a canopy
    vec4 frameV = texelFetch(uOcFrame, ivec2(0), 0);
    float inside = frameV.g, under = frameV.b;
    int lvHere = int(floor(frameV.a + 0.5));
    // this pixel: in a building or outdoors - when the player is inside, the outdoors behind windows and doors stays
    // outdoors. House fronts are outdoors from any side (the point is moved towards the camera, onto the outdoor square).
    // At night the pixel decides, not where the player stands: the same room is the same room from either side of the
    // door, and it does not change at once when the player crosses the threshold. By day a room seen through a door or a
    // window from outside is graded as outdoors (the steps for interiors by day lift dark corners for someone standing
    // in the room).
    // Below ground the same at any time of day: a cellar seen down the stairs from the surface is a cellar (the steps
    // for rooms above ground would lift its black into a lit grey).
    float pixIn = inside;
    float underP = under;
    float belowP = 0.0;                  // this pixel lies in a room below ground (0 when the plan does not hold it)
    // (the night as step 9 sees it: a clear night's uNight is only ~0.64, and half-light has none of it yet)
    float seenIn = max(smoothstep(0.1, 0.7, uNight), 1.0 - smoothstep(0.08, 0.25, dayS));
    // A point the floor plan does not hold is outdoors at night (not below ground): Viewpoint's far world (no near depth),
    // anything beyond the plan's reach and the open air above the outdoors - a tree crown over a house's roof line has no
    // square at its height. Otherwise, from a lit room, trees, roofs and the far world seen through a window or a door
    // would count as part of the room, and its floor (0.6 of Viewpoint's picture, step 7g) would show them grey.
    // By day and below ground such a point is left as it is; the sky keeps it (its steps do not look at pixIn). Only in a
    // building with power (mains power at the player, this mod's Java part, or a room lit by a generator) or with the
    // flashlight on: in a dark house without power, with the flashlight off, the outdoors behind its windows stays part of
    // the room. With the flashlight on, tree crowns above the roof line seen through a dark house's window count as
    // outdoors, so the flashlight's rule for the lit pane (below the lamp mask) reaches them.
    float powerK = max(clamp(uOcGridPower, 0.0, 1.0), smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b));
    float unknownOut = seenIn * (1.0 - under) * max(powerK, step(0.5, uOcFlashlight));
    float unknownPix = (z >= 1.0 || dist >= 80.0) ? 1.0 : 0.0;   // the plan does not hold this point (see the moon glow in 7g)
    // The pixel's surface: the point and its normal from the depth (on each axis the neighbour closer in depth, so an
    // edge does not tilt it), the normal turned towards the eye. The soft indoor mask below and the lamp mask's ring
    // (step 4) take only samples that lie on it.
    vec3 pSurf = vec3(0.0), nSurf = vec3(0.0);
    if (z < 1.0) {
        vec2 u0 = vUv + gJitter, dt = 1.0 / vec2(textureSize(uDepth, 0));
        float zl = texture(uDepth, u0 - vec2(dt.x, 0.0)).r, zr = texture(uDepth, u0 + vec2(dt.x, 0.0)).r;
        float zd = texture(uDepth, u0 - vec2(0.0, dt.y)).r, zt = texture(uDepth, u0 + vec2(0.0, dt.y)).r;
        pSurf = scenePos(vUv, z);
        vec3 tx = abs(zr - z) < abs(z - zl) ? scenePos(vUv + vec2(dt.x, 0.0), zr) - pSurf : pSurf - scenePos(vUv - vec2(dt.x, 0.0), zl);
        vec3 ty = abs(zt - z) < abs(z - zd) ? scenePos(vUv + vec2(0.0, dt.y), zt) - pSurf : pSurf - scenePos(vUv - vec2(0.0, dt.y), zd);
        nSurf = cross(tx, ty);
        nSurf = dot(nSurf, nSurf) > 1e-12 ? normalize(nSurf) : vec3(0.0);
        if (dot(nSurf, scenePos(vUv, 0.0) - pSurf) < 0.0) nSurf = -nSurf;
    }
    // soft mask: centre and 4 neighbours ~10 px away - no sharp seam at a room's edge (tiles by a bathroom, a cupboard corner)
    // A neighbour off the pixel's surface (more than ~0.2-0.4 m in front of it or behind it) is another surface, not this
    // one's edge: the room seen through a window pane gave the wall round the window its mask 10 px out, a copy of the
    // window frame on the wall beside it (the roof line, a fence the same way).
    if (z < 1.0 && dist < 80.0) {
        vec2 o = 10.0 / uResolution;
        float sIn = 0.0, sBelow = 0.0, sN = 0.0, unkC = 0.0;
        vec4 eyeM = gInv * vec4(0.0, 0.0, -1.0, 1.0);
        for (int i = 0; i < 5; i++) {
            vec2 uv = vUv + (i == 1 ? vec2(o.x, 0.0) : i == 2 ? vec2(-o.x, 0.0) : i == 3 ? vec2(0.0, o.y) : i == 4 ? vec2(0.0, -o.y) : vec2(0.0));
            float zz = texture(uDepth, uv).r;
            if (zz >= 1.0) continue;
            vec3 pS = scenePosIn(uv, zz);
            float pp = planIndoorSeen(pS, eyeM.y / eyeM.w);
            // (only the centre decides that: an unknown neighbour of a wall by a window would make a seam on the wall)
            if (pp < 0.0) { if (i == 0) unkC = 1.0; continue; }
            float wgt = i == 0 ? 2.0 : dot(nSurf, nSurf) > 0.5 ? 1.0 - smoothstep(0.2, 0.4, abs(dot(scenePos(uv, zz) - pSurf, nSurf))) : 1.0;
            sIn += pp * wgt; sN += wgt;
            // (a room of the plan, not just a low point: terrain sculpting lowers river banks and valleys below level 0)
            if (pp > 0.5 && planLevel(pS, 0.3) < 0) sBelow += wgt;
        }
        if (sN > 0.0) {
            float below = sBelow / sN;
            belowP = below;
            underP = max(under, below);
            pixIn = max(max(inside, seenIn) * max(sIn / sN, under), below);
        }
        pixIn = mix(pixIn, 0.0, unkC * unknownOut);
        unknownPix = unkC;
    }
    // (beyond 80 m the plan is not asked either: it holds 64 squares round the player)
    if (z >= 1.0 || dist >= 80.0) pixIn = mix(pixIn, 0.0, unknownOut * (1.0 - skyK));
    // The rooms of the building the player stands in (ownRoom): 1 where the line of sight to the pixel stays indoors,
    // 0 where 4 m or more of it run over the open outdoors (ocWayOutdoors): a room of another house, seen through the
    // player's door or window and through its own. By day the player's place (inside) makes "a room" of every room
    // the plan holds, and two steps are right only for the air of the player's own rooms: the sun's shafts (0c) took
    // half of the air's light off the far room, and the thick fog (1b2) left it its clear air. In dense fog by day
    // the inside of a house across the street stood sharp and in full colour in the white fog, seen from a room,
    // where from outdoors the fog hides it.
    // The line runs from the camera, from its point nearest to the player's eyes on (a camera behind the back may
    // stand outside the wall), to 0.4 m in front of the surface (walls lie on the squares' boundaries, and a wall of
    // the player's room seen along its length would run "outdoors"). The camera's line and not the eyes': from the
    // eyes a room of the same house round a corner of the yard would lie across the yard. Within 6 m of the eyes
    // nothing is asked (1b2 keeps the look in at a door clear anyway); without this mod's Java part (no eyes) every
    // room is the player's, as before.
    float ownRoom = 1.0;
    if (OC_OWN_ROOM > 0.5 && inside > 0.001 && pixIn > 0.001 && z < 1.0 && unknownPix < 0.5 && distEye > 6.0 && uOcPlayer.w > 0.5) {
        vec4 camO = gInv * vec4(0.0, 0.0, -1.0, 1.0);
        vec3 fromO = camO.xyz / camO.w, toO = pSurf + nSurf * 0.4 - fromO;
        fromO += toO * clamp(dot(uOcPlayer.xyz + vec3(0.0, 1.6, 0.0) - fromO, toO) / max(dot(toO, toO), 1e-6), 0.0, 1.0);
        ownRoom = 1.0 - smoothstep(2.0, 4.0, ocWayOutdoors(fromO, pSurf + nSurf * 0.4));
    }
    OC_DBG_R(3, pixIn) OC_DBG_G(3, underP) OC_DBG_B(3, unknownPix)
#ifdef OC_NIGHT2
    // 0c. the sun's shafts in a room (OC_SUN_BEAM). Viewpoint adds the light of the room's dusty air on top of the lit
    // surface and hands that light to a pack as it is (input "volume", read here the way Viewpoint reads it: the four
    // nearest texels of the half-size buffer, weighted by how close their depth is to the pixel's). So the shaft is
    // taken out exactly: the picture back through the tone curve, minus the share of the air's light that is not kept,
    // forward through the curve again, channel by channel. Where the picture is burnt out the light behind the shaft is
    // not in it any more; there the pixel gets at least the surface in the game's own light (0.75 of it: Viewpoint's
    // picture shows 0.77-0.94) plus the kept shaft, which is what brings the wallpaper back right at the window.
    // With the sun up, on a pixel inside a building, above ground. By the sun's own height and not by "day", which is
    // above 0 under a full moon too: from 6 degrees below the horizon the shafts are the moon's, and those are step 7g's
    // (OC_MOON_BEAM). The pane of a window draws no depth, so it is the outdoors and keeps its light.
    // Not on a point the floor plan does not hold (unknownPix): by day such a point takes the player's place, so from
    // a room the far world past the plan would count as that room and lose its air's light, which in rain or fog is
    // the haze over it: houses beyond the plan stood sharp and dark behind the milky near distance.
    // Nor on a room of another house (ownRoom): its air's light seen from here is mostly the haze of the street between.
    float airDL = 0.0;                // 0c: how much darker (-) the picture is here without the moon's light in the air
    float sunUpB = dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(-0.1, 0.0, uSunTrue.y) : 0.0;
    float sunBeamK = sunUpB * pixIn * (1.0 - underP) * (1.0 - unknownPix) * ownRoom;
    // (the moon's turn from where the sun's ends, with the moon up: OC_MOON_AIR)
    float fogB = uSceneFog.y > 1.0 ? smoothstep(min(uSceneFog.x, 0.3 * uSceneFog.y), uSceneFog.y, dist) : 0.0;
    float moonAirK = (1.0 - sunUpB) * smoothstep(0.06, 0.25, moonGeo) * pixIn * (1.0 - underP) * (1.0 - unknownPix)
                   * ownRoom * (1.0 - OC_MOON_AIR_FOG * fogB);
    if (((OC_SUN_BEAM < 0.999 && sunBeamK > 0.001) || (OC_MOON_AIR < 0.999 && moonAirK > 0.001)) && z < 1.0) {
        vec2 hsB = vec2(textureSize(uVolume, 0));
        vec2 baseB = (floor(vUv * hsB - 0.5) + 0.5) / hsB;
        float d0B = linearDepth(z), wB = 0.0;
        vec4 airB = vec4(0.0);
        for (int i = 0; i < 4; i++) {
            vec2 qB = baseB + vec2(float(i & 1), float(i >> 1)) / hsB;
            float w = 1.0 / (1.0 + abs(linearDepth(texture(uDepth, qB).r) - d0B) * 8.0 / max(d0B, 0.5));
            airB += texture(uVolume, qB) * w; wB += w;
        }
        airB /= max(wB, 1e-4);
        float exB = max(ocVpExposure(), 1e-6);
        vec3 beamB = exB * max(airB.rgb, 0.0);
        float beamL = dot(beamB, LUMA);
        if (airB.a > 0.02 && airB.a <= 1.0 && beamL > 0.004) {
            float keepK = OC_SUN_BEAM / (1.0 + (1.0 - OC_SUN_BEAM) * OC_SUN_BEAM * beamL / OC_SUN_BEAM_TOP);
            keepK = mix(1.0, keepK, sunBeamK);
            // (the moon's: by the colour of the air's light, red over blue. The moon's shaft is cool, a lamp's halo and
            //  the flashlight's beam are not: 0.69-0.73 in a moon shaft, from 0.85 to 1.05 the cut fades out)
            float rbB = beamB.r / max(beamB.b, 1e-5);
            float moonAirW = moonAirK * (1.0 - smoothstep(0.85, 1.05, rbB));
            float litB = smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b);
            keepK *= mix(1.0, mix(OC_MOON_AIR, max(OC_MOON_AIR, OC_MOON_AIR_LIT), litB), moonAirW);
            vec3 lightB = max(texture(uLight, vUv).rgb, 0.0);
            vec3 picB = max(src.rgb, 0.0);
            vec3 linB = vec3(ocUntone(picB.r), ocUntone(picB.g), ocUntone(picB.b));
            vec3 surfB = 0.75 * exB * airB.a * max(texture(uAlbedo, vUv).rgb, 0.0) * lightB;
            vec3 newB = max(linB - (1.0 - keepK) * beamB, min(surfB + keepK * beamB, linB));
            vec3 fB = clamp(vec3(ocTone(newB.r), ocTone(newB.g), ocTone(newB.b)) / max(picB, vec3(1e-4)), 0.0, 1.0);
            fB = mix(fB, vec3(1.0), step(picB, vec3(1e-4)));
            // (near the screen's white the curve is flat and its inverse steep: one step of the 8-bit picture is a
            //  large step of light, a different one in every channel, and a sun patch under the shaft came out in
            //  rainbow bands. There the cut goes by brightness alone and the pixel keeps the picture's own colour)
            float lumB = dot(picB, LUMA), linL = ocUntone(lumB);
            float newL = max(linL - (1.0 - keepK) * beamL, min(dot(surfB, LUMA) + keepK * beamL, linL));
            float fL = lumB > 1e-4 ? clamp(ocTone(newL) / lumB, 0.0, 1.0) : 1.0;
            // (under the moon's cut brightness alone is not enough: where a thick shaft whitens the picture, at dusk,
            //  the picture holds no colour, and that part of the shaft came out a warm grey while the rest of it kept
            //  the air's blue: one shaft in two colours, with a seam along the foot of the wall. There the colour is
            //  the air's own light's, by the share of what stays that is the air's light)
            vec3 airCB = beamB * (newL / max(beamL, 1e-6));
            vec3 fM = clamp(vec3(ocTone(airCB.r), ocTone(airCB.g), ocTone(airCB.b)) / max(picB, vec3(1e-4)), 0.0, 1.0);
            float outB = moonAirW * clamp(keepK * beamL / max(newL, 1e-6), 0.0, 1.0);
            fB = mix(fB, mix(vec3(fL), fM, outB), smoothstep(0.75, 0.95, max(picB.r, max(picB.g, picB.b))));
            // (the picture the masks below read keeps its colour and takes only the new brightness: with the air's
            //  whitish light gone from it a warm wall beside the shaft would pass for lamp light and come out brighter)
            c *= fB; src.rgb *= clamp(dot(picB * fB, LUMA) / max(dot(picB, LUMA), 1e-4), 0.0, 1.0);
            airDL = (dot(picB * fB, LUMA) - dot(picB, LUMA)) * (1.0 - sunUpB);
        }
    }
#endif
    // Light down the cellar stairs. Below ground "there is no day" (the steps below), and neither the game's light nor
    // Viewpoint's reaches a cellar: the game's light is 0 on the whole flight, and Viewpoint's bounce shows only from
    // above (the flight at 12-20 of 255 seen from the ground floor at noon, 0-1 of 255 everywhere seen from the cellar).
    // So the stairwell was a black hole with a hard edge in a bright room, and from below the stairs stood in the same
    // black as the far corner. The frame pass keeps the place of the stairwell and the lighting of the storey above it
    // (oc_frame, texel 2). A cellar's pixel near it is graded as a room (underD instead of underP in the steps for rooms)
    // and gets a share of that lighting on its own surface colour, fading with the distance from the stairwell on the
    // map (all of it within 1 m, none from 7 m) and with the depth (0.45 of it on the cellar's floor). The lighting is
    // the one in the picture, so a lamp upstairs at night comes down too, and a dark storey sends nothing. The far
    // cellar is left as it was (underD = underP and wellR = 0 there).
    float underD = underP, wellR = 0.0;
    {
        vec4 wellV = texelFetch(uOcFrame, ivec2(2, 0), 0);
        if (wellV.a > 0.001 && belowP > 0.0 && z < 1.0 && dist < 80.0) {
            vec3 pW = scenePos(vUv, z);
            vec2 dW = -(uSceneOrigin.xz + pW.xz) - wellV.xy;
            dW -= 256.0 * floor(dW / 256.0 + 0.5);
            float nearW = 1.0 - smoothstep(1.0, 7.0, length(dW));
            float deepW = mix(1.0, 0.45, smoothstep(0.0, 1.0, -(pW.y + uSceneOrigin.y) / LEVEL_H));
            float wellK = clamp(wellV.a, 0.0, 1.0) * belowP * nearW * deepW;
            wellR = smoothstep(0.0, 0.6, wellK);
            underD = underP * (1.0 - wellR);
            vec3 wellC = texture(uAlbedo, vUv).rgb * (OC_WELL_LIGHT * clamp(wellV.b, 0.0, 2.0) * wellK * nearW);
            c = max(c, wellC);
            src.rgb = max(src.rgb, wellC);
        }
    }

    // dusk (sun just below the horizon): Viewpoint's sky lights surfaces in rainbow colours - pink from the horizon,
    // green and blue from above, so a white shirt gets stripes. Half of the colour of the lighting itself is removed
    // (the surface colour stays: light = picture / surface colour)
    // Only on pale surfaces, where the stripes show, and without changing brightness: on a strongly coloured one (a red
    // shirt, red leaves) the dark channels of the surface colour make the bluish dusk light look far stronger than it is,
    // and taking its colour off multiplied the red, so red things glowed after sunset.
    float twi = (1.0 - smoothstep(-0.03, 0.08, uSunTrue.y)) * (1.0 - smoothstep(0.5, 0.9, uNight));
    if (twi > 0.0 && skyK < 0.999) {
        vec3 al = max(texture(uAlbedo, vUv).rgb, vec3(0.04));
        float alMx = max(al.r, max(al.g, al.b));
        float alSat = (alMx - min(al.r, min(al.g, al.b))) / alMx;
        vec3 ill = c / al;
        float li = dot(ill, LUMA);
        float L0 = dot(c, LUMA);
        c *= mix(vec3(1.0), vec3(li) / max(ill, vec3(1e-4)), 0.5 * twi * (1.0 - skyK) * (1.0 - smoothstep(0.25, 0.6, alSat)));
        c *= L0 / max(dot(c, LUMA), 1e-6);
    }
    // Lamp and flashlight light - per pixel, from what really lights it: picture brightness divided
    // by surface colour (Viewpoint's eye judges a lit room as dark as a room without power, so eye
    // adaptation alone cannot tell them apart). Mean of a 3 x 3 neighbourhood (no grain at the threshold) and a wide, soft
    // threshold: transitions follow the light, not the frame (a judgement of the whole frame would switch the colours of
    // the whole picture when a flashlight moves).
    // In a building the light colour does not decide (a navy carpet looked like blue moonlight).
    float lampLit = 0.0;
#ifdef OC_NIGHT2
    // the local share of the pixel's light by the light accounting: lamps, headlights, fire (see the lamp mask). lampLit
    // is this share too, and with the flashlight on the released mask of its beam on top
    float localLit = 0.0;
    // the lamps' and the headlights' part of it alone (the moon's cut in 7g leaves these out, not all local light: a
    // moon shaft is "the rest" of the accounting too, and with the night full the cut switched itself off)
    float lampOnly = 0.0;
    // the share of the cars' headlights known from their records (0 by day and where no low beam reaches)
    float headLit = 0.0;
#endif
#ifdef OC_NIGHT2_EYE
    // how far Viewpoint's exposure is below a lamp-free night frame's (1 by day and at dusk, by the game's clock, and
    // whenever the exposure is at that level or above it: there the picture is left alone)
    float skyGain = uExposure > 0.0
                  ? mix(1.0, clamp(OC_NIGHT_EXPOSURE / uExposure, 1.0, 2.4), (1.0 - day) * smoothstep(0.2, 0.5, uNight)) : 1.0;
#define OC_SKY_EXPOSURE (uExposure * skyGain)
    // what that does to this pixel of Viewpoint's picture (see below the lamp mask); for the steps that read Viewpoint's
    // picture next to the pixel and put it beside src
    float eyeKN = 1.0;
    // the share of the pixel's light that is not the sky's, whoever gave it (the player's flashlight and what its beam
    // lights in the rain's air included: the lamp mask leaves those to the released rules, but they are not the sky's
    // light either, and brought back to a lamp-free frame's exposure the flashlight lit far trees in rain brighter
    // than in the released picture)
    float nonSkyN = 0.0;
#define OC_SRC_NEAR(x) ((x) * eyeKN)
#else
#define OC_SKY_EXPOSURE uExposure
#define OC_SRC_NEAR(x) x
#endif
    float outFromIn = 0.0;            // the outdoors seen from a building at night (see the lamp mask)
    float lightRatio = 0.0;           // light in the pixel against the night background (for the flashlight beam in 7g)
    float lightRb = 0.0;              // red over blue of the pixel's light and of the light round it (the lamp mask's)
    float moonPatch = 0.0;            // moonlight through a window on the floor of a dark room (see the lamp mask)
    // fire (torch, campfire): light clearly warm and strong at night - see 7g
    float fireLit = 0.0;
    // how much of the pixel our thick fog has replaced beyond its visual range (step 1b2); the steps that grey and damp the
    // far world by distance count such a pixel as far, so fog over the land 20 m away and fog over the sky get one grey
    float fogCover = 0.0;
    // how much of a room seen from outdoors, or of a point the floor plan does not hold, our thick fog has replaced (step
    // 1b2): there the lamp colour of step 4 works only on what the fog leaves
    float fogRoom = 0.0;
    // r/b of the light on a ring round the pixel (lighting with the 0.25 and the 0.04 albedo floor) - see below;
    // no ring (sky round the pixel): no limit
    float ringRb = 1e3, ringRbW = 1e3;
    // light on that ring against the night background (for the edge of the flashlight beam in 7g; 0 without a ring)
    float ringRatio = 0.0;
    // night background: from the sky light (of the scene), not from points of the frame - a background from the frame changes
    // with the camera pitch, and the warmth of a street lamp's pool would fade when looking up; without uSkyLevel the
    // ocFrame pass's lower quartile of 16 points of the frame
    float ambient = skyL > 0.0 ? max(0.11 + 0.75 * skyL, 0.02) : max(frameV.r, 0.02);   // ~ background from the frame when looking straight ahead
#ifdef OC_FLASH_RANGE
    // OC_FLASH_RANGE: the reach on a dry night by the switch's value, the released one in rain, snow and mist
    float wetV = smoothstep(0.05, 0.3, max(uMist, uTWActive * uTWHaze));
    float flashNearV = mix(OC_FLASH_DRY.x, 13.0, wetV), flashFarV = mix(OC_FLASH_DRY.y, 18.0, wetV);
    float flashLimitV = mix(OC_FLASH_DRY.z, 1.0, wetV);
    // Beyond its reach the flashlight adds nothing. What the pixel would show without the flashlight
    // (ocNoFlash: the surface colour in the game's own light, which has no flashlight in it, and the air's light in
    // rain and mist) over what Viewpoint's picture shows is the share that is not the flashlight's; past the reach, in
    // the beam's cone outdoors at night, the picture keeps only that share. The lamp mask and every step below then see
    // the far pixel nearly as with the flashlight off, and rain does not carry the beam to the horizon. The game's
    // light says too much on a wet road under a lamp, so a street lamp's pool far ahead keeps the beam's glow (and in
    // the released path still crosses the lamp mask's threshold when the flashlight goes on); in rain without mains
    // power it says too much from ~20 m on, and over half of the glow stays. Not in thick fog, which takes the
    // beam's light itself (1b2), and not where Viewpoint's picture is warm or bright (lampColK): a lamp's bulb, its
    // halo in the rain and a lit window shine by themselves, more than the game's light on them says, and the
    // flashlight would put them out. The beam's glow in the air is bluish and dim: on view 22 in rain the red of the
    // picture 20 m and further is 0.5-0.95 of its blue, 1.2 at most, and its brightness 0.25 at most, while a sodium
    // lamp's bulb has over 3 and over 0.5.
    float flashKeep = 1.0;
    if (uOcFlashlight > 0.5 && z < 1.0 && skyK < 0.999 && day < 0.1) {
        vec2 ndcK = vUv * 2.0 - 1.0;
        vec4 kA = gInv * vec4(ndcK, -1.0, 1.0), kB = gInv * vec4(ndcK, 1.0, 1.0);
        vec4 kN = gInv * vec4(0.0, 0.0, -1.0, 1.0), kF = gInv * vec4(0.0, 0.0, 1.0, 1.0);
        float aheadK = smoothstep(0.8, 0.88, dot(normalize(kB.xyz / kB.w - kA.xyz / kA.w), normalize(kF.xyz / kF.w - kN.xyz / kN.w)));
        float fogK0 = uSceneFog.y > 1.0 ? smoothstep(min(uSceneFog.x, 0.3 * uSceneFog.y), uSceneFog.y, dist) : 0.0;
        float airK = max(fogK0, clamp(max(uMist, uTWActive * uTWHaze), 0.0, 1.0) * (1.0 - exp(-dist / 30.0)));
        vec3 alK = texture(uAlbedo, vUv).rgb;
        float withoutK = dot(ocNoFlash(alK, texture(uLight, vUv).rgb, 1.35, 1.0, vec3(OC_FLASH_AIR * skyL * airK), uExposure), LUMA);
        float pictureK = dot(max(src.rgb, 0.0), LUMA);
        float lampColK = max(smoothstep(1.2, 1.6, max(src.r, 0.0) / max(src.b, 1e-4)), smoothstep(0.25, 0.4, pictureK));
        flashKeep = mix(1.0, clamp(withoutK / max(pictureK, 1e-4), 0.0, 1.0),
                        aheadK * smoothstep(OC_FLASH_NEAR, OC_FLASH_FAR, distEye) * (1.0 - lampColK) * (1.0 - pixIn)
                        * (1.0 - ocThickFog(rain)));
        c *= flashKeep;
        src.rgb *= flashKeep;
    }
#endif
#ifdef OC_NIGHT2
    // Fog at night that is not dense fog (True Weathers' "fog": Viewpoint's fog then ends ~350 m away, beyond what step
    // 1b2 takes for thick fog, so the picture is Viewpoint's own light fog under the night's steps): the share of the
    // way to a far surface that this fog takes is fogAirN times Viewpoint's measure of the distance (its mist, as for
    // the air's light in the lamp mask below). With mains power the towns' glow lights that fog, and Viewpoint's
    // picture of everything 30-100 m away is mostly the pale veil. Two rules kept that veil at night: the lamp mask
    // counted it as lamp light wherever the game has lamp light on the surface (the houses, roofs, lit windows and
    // streets of a lit town), and the night's floor (7g) kept its share of it everywhere else. So the far town stood
    // pale blue-grey and blurred, brighter than the ground at the player's feet, and one saw further in fog than on a
    // clear night. Both rules now count only what the fog lets through. Outdoors seen from outdoors, without rain or
    // snow (their mist has its own rules), not in dense fog (step 1b2 has its own), with the World: Fog density slider.
    // (OC_NIGHT2 only: the night as before 2.0 is left as it was)
    float fogAirN = ocHaze() * (1.0 - smoothstep(0.05, 0.3, max(rain, max(uSnowStrength, uTWActive * uTWSnow))))
                  * (1.0 - ocThickFog(rain) * (1.0 - smoothstep(15.0, 30.0, clamp(0.28 * uSceneFog.y, 8.0, 90.0))))
                  * (1.0 - inside) * (1.0 - pixIn) * (1.0 - underP) * ocFogDensity();
#endif
    if (skyK < 0.999) {
        vec2 pxl = 1.0 / uResolution;
        vec3 sc3 = vec3(0.0), al3 = vec3(0.0);
#ifdef OC_NIGHT2
        // the light accounting below, on the same nine points: picture, surface colour, the sky's part and the lamps' part
        // of the game's light as brightness, summed over the points that have a surface (accW of them). The parts are
        // split point by point: the sky's part has a limit, and the mean light of a tree's edge and the sky behind it or
        // of a door frame and the room behind it would cross it and count the sky's light as a lamp's.
        vec4 accP = vec4(0.0);
        float accW = 0.0;
#endif
        for (int yy = -1; yy <= 1; yy++)
            for (int xx = -1; xx <= 1; xx++) {
                vec2 q = vUv + vec2(float(xx), float(yy)) * pxl * 2.0;
#ifdef OC_NIGHT2
                vec3 scQ = texture(uColor, q).rgb, alQ = texture(uAlbedo, q).rgb;
                sc3 += scQ; al3 += alQ;
                if (day < 0.1) {
                    vec4 lgQ = texture(uLight, q);
                    // (the sky and Viewpoint's far world have neither a surface colour nor the game's light)
                    float okQ = step(1e-4, alQ.r + alQ.g + alQ.b + lgQ.a);
                    vec3 skyQ = ocSkyPart(max(lgQ.rgb, 0.0), lgQ.a);
                    // (the windows of far houses: the game gives a room without lamps that is far from the player
                    //  0.65-0.7 of the open sky's light with a sky share of 0 (a near one gets none), so all of it was
                    //  the lamps' part and the panes kept Viewpoint's brightness on a night without power. On a pixel
                    //  the floor plan has outdoors the game's light up to the open sky's level is the sky's; from 1.5
                    //  times that level on it is split as before - a lit window shows 2-6 times that level. Nothing
                    //  changes where the sky's share is 1.)
                    skyQ = mix(skyQ, min(max(lgQ.rgb, 0.0), max(uSkyLevel, vec3(0.0))),
                               (1.0 - pixIn) * (1.0 - smoothstep(1.0, 1.5, dot(max(lgQ.rgb, 0.0), LUMA) / max(skyL, 1e-4))));
                    accP += okQ * vec4(dot(max(scQ, 0.0), LUMA), dot(alQ, LUMA), dot(skyQ, LUMA), dot(max(lgQ.rgb, 0.0) - skyQ, LUMA));
                    accW += okQ;
                }
#else
                sc3 += texture(uColor, q).rgb; al3 += texture(uAlbedo, q).rgb;
#endif
            }
        // By day the air in front of a far surface shows its own light (Viewpoint's mist in fog, rain and falling snow,
        // and its fog): the picture there is as much air as surface, and the air is white whatever the surface is.
        // Picture / albedo then read as strong light on every dark surface, and at a blizzard's noon (Viewpoint's sun
        // strength ~0.15, so the lamp steps are at work) the veiled distance passed the mask as lamp-lit from ~20 m on.
        // The albedo of far foliage differs from pixel to pixel (leaves smaller than a pixel, and not smoothed over
        // frames as the picture is), and the nine points above, 2 px apart, are separate sets for two neighbouring
        // pixels, so the mask came out as a checkerboard that changed every frame: every other pixel of distant trees
        // and houses was graded as lamp light, dimmed and in lamp colour, over Viewpoint's even veil.
        // The colour that explains the picture is the surface's mixed with white by the air's share (the measure of the
        // air the night's accounting uses below, fogN and mistN). Only with the sun up (by its height, as in dayS) and
        // outdoors: the night and the rooms keep the mask as it was.
        {
            float sunUp = dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(0.0, 0.2079, normalize(uSunTrue).y) : 0.0;
            float airD = max(uSceneFog.y > 1.0 ? smoothstep(min(uSceneFog.x, 0.3 * uSceneFog.y), uSceneFog.y, dist) : 0.0,
                             clamp(max(uMist, uTWActive * uTWHaze), 0.0, 1.0) * (1.0 - exp(-dist / 30.0)));
            al3 = mix(al3, vec3(9.0), sunUp * airD * (1.0 - pixIn));
        }
        // lighting = picture / albedo, with an albedo floor of 0.25 per channel and sample (like the night background below): with
        // a floor only on the sum of nine samples, dark albedo channels would blow up the lighting (a red barn would read as a
        // lamp, a flashlight beam on grass as blue)
        vec3 illum = sc3 / max(al3, vec3(9.0 * 0.25));
        float strength = dot(illum, LUMA);
#ifdef OC_FLASH_RANGE
        strength *= flashKeep;      // (OC_FLASH_RANGE: the lamp mask reads the picture without the far beam)
#endif
        // outdoors and through a window: lamp light is light clearly stronger than the rest of the night in the frame
        // (flashlight, street lamp); Viewpoint's night with an adapted eye "lights" the whole yard evenly - that is not a lamp.
        // Night background = ambient above (from the sky light; a flashlight beam does not raise it)
        // (stronger than the background but not blue: the moon on an open field next to a dark forest is also "stronger than the
        // background", only it is cold)
        float rb = illum.r / max(illum.b, 1e-4);
        // the light round the pixel must agree: a lamp, a window or a flashlight lights an area across different
        // surfaces, while a red surface is red on its own. Where the albedo does not explain the picture (missing or a
        // texel off on a character, Viewpoint's far world without albedo, the albedo floor on dark blue channels)
        // picture / albedo comes out as warm, strong light (a red shirt in the distance would shine orange-red through the
        // night steps). Light on a ring of ~0.6 m round the pixel (8 samples, sky skipped); warmth and strength count only
        // as far as the ring confirms them.
        // Only the light of the pixel's own surface and what lies behind it counts: a sample on something standing out in
        // front of that surface (a character, a post, an eave, a fence) is not the light there. With the 0.04 albedo
        // floor one such sample can outweigh the other seven (a green jacket's dark blue channel turns its picture into
        // strong blue light), so the ground round it lost the lamp's warmth and pool floor at the ring's eight offsets:
        // dark, sharp copies of the object beside it on a moonless night with power, a grey rim round it at any phase.
        // A sample more than ~0.2-0.4 m out of the pixel's surface (pSurf, nSurf) towards the eye is left out.
        float ringS = 1e3;
        // The ring (up to 32 reads) feeds only: the warmth test of lampLit outdoors (min with strength and rb, so it
        // cannot pass when strength or rb alone fails), moonPatch (min with rb), the flashlight's steps, the night's
        // lamp pools and warm sources (uNight above 0.3) and whiteFar, which acts only through 7a's farDark (0 while
        // Viewpoint's eye is adapted above 10^0.5). Anywhere else its values do not reach the picture.
        outFromIn = inside * (1.0 - pixIn) * (1.0 - day);
        bool ringNeed = uOcFlashlight > 0.5 || uNight > 0.3
            || (uAdapted > 0.0 && log(uAdapted) / log(10.0) < 0.5)
            || (pixIn < 1.0 && strength > 0.35 && strength / ambient > 1.5 && rb > mix(0.55, 0.9, outFromIn))
            || (pixIn * (1.0 - day) * smoothstep(0.06, 0.25, moonGeo) > 0.0 && rb > 0.75);
        if (ringNeed) {
            float mpp = z < 1.0 ? length(scenePos(vUv + vec2(pxl.x, 0.0), z) - scenePos(vUv, z)) : 0.0;
            float rPx = mpp > 1e-6 ? clamp(0.6 / mpp, 6.0, 48.0) : 8.0;
            vec3 ilR = vec3(0.0), ilRW = vec3(0.0); float nR = 0.0;
            for (int i = 0; i < 8; i++) {
                float a = 0.785398 * float(i);
                vec2 q = vUv + vec2(cos(a), sin(a)) * rPx * pxl;
                float zq = texture(uDepth, q + gJitter).r;
                if (zq >= 1.0 && farDist(q + gJitter) < 0.0) continue;
                float wq = (zq < 1.0 && dot(nSurf, nSurf) > 0.5) ? 1.0 - smoothstep(0.2, 0.4, dot(scenePos(q, zq) - pSurf, nSurf)) : 1.0;
                vec3 cq = max(texture(uColor, q).rgb, 0.0), aq = texture(uAlbedo, q).rgb;
                ilR += wq * cq / max(aq, vec3(0.25)); ilRW += wq * cq / max(aq, vec3(0.04));
                nR += wq;
            }
            if (nR >= 2.0) {
                ringS = dot(ilR, LUMA) / nR;
                ringRb = ilR.r / max(ilR.b, 1e-4);
                ringRbW = ilRW.r / max(ilRW.b, 1e-4);
                ringRatio = ringS / ambient;
            }
            // (a light source itself - a lit window, a lamp's bulb - is bright in the picture and smaller than the ring:
            //  no ring check for it; a red shirt at dusk is dark in the picture)
            float own = smoothstep(0.15, 0.35, dot(sc3 / 9.0, LUMA));
            ringS = mix(ringS, 1e3, own); ringRb = mix(ringRb, 1e3, own); ringRbW = mix(ringRbW, 1e3, own);
        }
        // (warm colour alone is not enough: with the albedo floor a red barn and red leaves at night would pass for lamp
        //  light - lamp light must also be clearly stronger than the night background)
        lightRatio = strength / ambient;
        // (the night outdoors seen from a building, through a window or a door: Viewpoint's eye is then adapted to the dark
        //  room, so its picture of the outdoors is several times brighter than with the eye outdoors, while the background
        //  above is the sky's light, the same either way. The plain night ground behind the glass would come out "clearly
        //  stronger than the background" and skip every night step as lamp light. There strength cannot tell a lamp, so
        //  the colour has to: lamps and lit windows are clearly warm, the night's own light is not.)
        outFromIn = inside * (1.0 - pixIn) * (1.0 - day);
        float warm = smoothstep(1.5, 3.0, min(strength, ringS) / ambient)
                   * smoothstep(mix(0.55, 0.9, outFromIn), mix(0.75, 1.2, outFromIn), min(rb, ringRb));
        // in a building the threshold is higher: weak light leaking through walls (Viewpoint) must not brighten neighbouring
        // rooms like a lamp - only what a lamp really lights gets relief
#ifdef OC_NIGHT2
        // OC_NIGHT2, the light accounting: at night lamp light is not guessed from the picture's brightness and colour.
        // The light the pixel shows (Viewpoint's picture back through its tone curve and exposure, divided by the
        // surface colour) is split into the sky's - its part of the game's light on that square, which Viewpoint hands
        // over, with a budget for the moon's direct light, for bounced light and for the air's own light in fog - the
        // lamps' and the rest: headlights, fire, a flashlight (lib/oc_light.glsl). The local share of the light, lamps
        // and the rest, is what every step below reads as lampLit: it changes smoothly with the light, so a lamp's pool
        // has no rim where a threshold was crossed, a car's headlights and a lit room need no rule of their own, and
        // Viewpoint's eye does not enter into it (the exposure is divided out), indoors or out.
        // What stays as released (litOld, the mask below): the day, Viewpoint's far world (no surface colour and no
        // game light there) and the player's own flashlight, whose beam, spill and fog have their own approved rules
        // (flashFar, beamK and the rest read the released mask and lightRatio): in the flashlight's cone the rest of
        // the light counts by the released mask only.
        {
            float litOld = mix(smoothstep(0.35, 0.797, strength) * warm, smoothstep(0.25, 0.65, strength), pixIn);
            // the player's own flashlight: ahead of the camera (the beam follows the view; 7g's beam floor takes the
            // same cone from 0.8), not the whole frame, so switching it on does not put out a car's headlights or a
            // torch elsewhere in the picture
            float flashW = 0.0;
            if (uOcFlashlight > 0.5 && z < 1.0 && day < 0.1) {
                vec4 eN2 = gInv * vec4(0.0, 0.0, -1.0, 1.0), eF2 = gInv * vec4(0.0, 0.0, 1.0, 1.0);
                vec3 eyeN = eN2.xyz / eN2.w;
                flashW = smoothstep(0.65, 0.8, dot(normalize(scenePos(vUv, z) - eyeN), normalize(eF2.xyz / eF2.w - eyeN)));
            }
            float accN = litOld, lampN = litOld;
            // (by day, from day 0.1 on, the released mask alone counts below: nothing to work out)
            if (z < 1.0 && skyL > 0.0 && uExposure > 0.0 && accW > 0.5 && day < 0.1) {
                // the picture, the surface colour and the game's light as means of the nine points above (+-2 px): the
                // picture is smoothed over frames and the other two are not, so on one pixel a white fence against dark
                // grass would show light its surface colour does not explain, a bright rim along every edge
                // (without the moon's light taken out of the air in step 0c: the accounting reads the picture as it
                //  came, and a shaft over a lamp-lit wall would be light the lamp does not explain, cut by 7g to
                //  below the wall beside it)
                float picN = max(accP.x / accW + airDL, 0.0), albN = accP.y / accW;
#ifdef OC_FLASH_RANGE
                picN *= flashKeep;  // (OC_FLASH_RANGE: the accounting too)
#endif
                // the air's own light in fog and mist is the sky's: Viewpoint's fog by its own measure of the distance
                // (its fogAt: nothing up to 0.3 of the fog's far end, all of it at the far end; rain alone reaches
                // 450 m and more, so it puts no fog on a road 25 m away), its mist by how strong it is; on a dark
                // surface the air's light is many times what the surface itself shows
                float startN = min(uSceneFog.x, 0.3 * uSceneFog.y);
                float fogN = uSceneFog.y > 1.0 ? smoothstep(startN, uSceneFog.y, dist) : 0.0;
                float mistN = clamp(max(uMist, uTWActive * uTWHaze), 0.0, 1.0) * (1.0 - exp(-dist / 30.0));
                float airN = 1.2 * skyL * max(fogN, mistN) / max(albN, 0.04);
                // (the moon through a window on the floor of a dark room is that room's light, as in the released mask:
                //  no budget for it indoors; moonPatch below keeps its colour)
                // the cars' headlights at the pixel's surface (pSurf, scenePos of this pixel) from Viewpoint's spot
                // records: taken out of the light before the sky's budget, up to this much (lib/oc_light.glsl).
                // (from OC_SPOT_FAR on none of it is kept, see spotKeep below, so the records are not walked there)
                float spotN = uOcSpotCount > 0 && distEye < OC_SPOT_FAR ? ocHeadlights(pSurf) : 0.0;
                // (in fog the lamps' light on a far surface reaches the eye only as far as the fog lets it through,
                //  fogAirN above the lamp mask: what the pixel shows over that is the fog's own light, not a lamp's)
                vec4 splitN = ocLightParts(picN, albN, accP.z / accW, accP.w / accW * max(1.0 - fogAirN * max(fogN, mistN), 0.0),
                                           ocSkyExtra(skyL, moonGeo * (1.0 - pixIn), day * (1.0 - underP)) + airN, spotN,
                                           1.0 - smoothstep(OC_SPOT_NEAR, OC_SPOT_FAR, distEye));
                // the rest of the light counts where a surface is seen directly and the picture shows light at all: not
                // through a pane (its reflections are in the picture, not in the surface behind it: the yard seen from
                // a lit room, a dark room seen from the street), not in the faint reflections of the night sky on
                // water, wet asphalt and car paint (a few steps of the 8-bit picture, whatever the surface colour says),
                // and not in the cone of the player's own flashlight
                float restW = (1.0 - flashW) * (1.0 - abs(inside - pixIn)) * smoothstep(0.01, 0.03, picN);
                // (against at least a quarter of the open sky's light: in a dark room the faintest lamp light through a
                //  doorway is all the light there is, and would count as a fully lit room)
                // (in a room above ground OC_ROOM_FAINT times that: the game spreads a street lamp's light over the
                //  squares of the room behind the window almost evenly, and all of it kept a lit room's share)
                float faintN = (0.25 * skyL + 0.01) * mix(1.0, OC_ROOM_FAINT, pixIn * (1.0 - underP));
                accN = (splitN.z + splitN.w * restW) / max(splitN.x, faintN);
                // (the lamps' part, with the headlights' as the accounting takes it out of the light: lib/oc_light.glsl)
                float spotP = clamp(splitN.x - 0.8 * (accP.z + accP.w) / accW, 0.0, max(spotN, 0.0))
                            * (1.0 - smoothstep(OC_SPOT_NEAR, OC_SPOT_FAR, distEye));
                lampN = (splitN.z + spotP * restW) / max(splitN.x, faintN);
                headLit = spotP * restW / max(splitN.x, faintN) * (1.0 - skyK);
                accN *= mix(1.0, min(splitN.x / faintN, 1.0), OC_ROOM_FAINT_SQ * pixIn * (1.0 - underP));
#ifdef OC_NIGHT2_EYE
                nonSkyN = (splitN.z + splitN.w) / max(splitN.x, 0.25 * skyL + 0.01);
#endif
            }
            float dayW = smoothstep(0.0, 0.1, day);
            localLit = mix(accN, 0.0, dayW) * (1.0 - skyK);
            lampOnly = mix(lampN, 0.0, dayW) * (1.0 - skyK);
#ifdef OC_FLASH_RANGE
            // (OC_FLASH_RANGE: the released mask counts in the cone only within the flashlight's reach; past it the
            //  accounting alone says what is lamp light, as with the flashlight off)
            lampLit = mix(max(accN, flashW * (1.0 - smoothstep(OC_FLASH_NEAR, OC_FLASH_FAR, distEye)) * litOld), litOld, dayW) * (1.0 - skyK);
#else
            lampLit = mix(max(accN, flashW * litOld), litOld, dayW) * (1.0 - skyK);
#endif
        }
#else
        lampLit = mix(smoothstep(0.35, 0.797, strength) * warm, smoothstep(0.25, 0.65, strength), pixIn) * (1.0 - skyK);
#endif
        OC_DBG_R(1, lampLit) OC_DBG_R(2, strength) OC_DBG_G(2, warm) OC_DBG_B(2, lightRatio / 4.0)
        // (in a building the mask is colour-blind, so a patch of moonlight through a window on the floor of a dark room counts
        //  as lamp light too, and step 4 would move its light to the warm white of lamps. Moonlight is cool light with the
        //  moon up in a room the game does not count as lit; it keeps the lamp mask's other reliefs and only keeps its own
        //  colour.)
        lightRb = min(rb, ringRb);
        moonPatch = pixIn * (1.0 - day) * smoothstep(0.06, 0.25, moonGeo) * (1.0 - smoothstep(0.75, 0.95, min(rb, ringRb)))
                  * (1.0 - smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b));
        // a torch lights half the frame and raises the night background itself, so "warm" catches it only weakly and the
        // night steps would turn the fire into white light. By colour alone fire cannot be told reliably from a flashlight
        // beam (both warm, with a similar r/g), so fire is light within the range of a lit torch (positions from this mod's
        // Java part), warmer than the night and clearly strong
        float nearFire = 0.0;
        if (uOcFireCount > 0 && z < 1.0) {
            vec3 pF = scenePos(vUv, z);
            for (int i = 0; i < 4; i++) {
                if (i >= uOcFireCount) break;
                vec4 f = uOcFires[i];
                nearFire = max(nearFire, 1.0 - smoothstep(0.6 * f.w, f.w, length(pF - f.xyz)));
            }
        }
        // (the moonless blue background is in the lighting under a torch too, so its r/b and strength stay low; hence the
        //  low thresholds)
        fireLit = nearFire * smoothstep(0.8, 1.05, rb) * smoothstep(0.1, 0.25, strength) * smoothstep(0.3, 0.8, uNight)
                * (1.0 - skyK);
    }
    OC_DBG_B(11, ringRatio / 4.0) OC_DBG_B(12, outFromIn) OC_DBG_R(13, fireLit) OC_DBG_G(13, moonPatch)
    // the outdoors seen from a building with the flashlight on: Viewpoint lights the window pane itself with the beam, and
    // glass draws no depth, so behind the lit pane the far trees and the horizon carry the beam's warm light and would
    // pass for lamp light (the higher the beam on the glass, the more of the far world behind it). Beyond the beam's
    // reach (Viewpoint's beam ends at ~13-15 m, see step 7g) light ahead of the camera in the outdoors seen from a
    // building is not a lamp; nearer, the beam lights the ground outside the window for real. In a house without power
    // as well.
    // Street lamps and lit windows out there keep their light: the beam on the pane is the flashlight's near-white
    // (picture r/b ~1.2 on the lit pane), a sodium lamp and its pool are clearly warmer (2.2-3.0), as the lamp pools in
    // step 7g tell them (lighting with the 0.04 albedo floor, confirmed on the ring), so the cone beyond 13-18 m keeps
    // its lamps, through an open door too.
    float paneBeam = 0.0, beamNear = 0.0;
    if (uOcFlashlight > 0.5 && outFromIn > 0.001) {
        vec4 eN = gInv * vec4(0.0, 0.0, -1.0, 1.0), eF = gInv * vec4(0.0, 0.0, 1.0, 1.0);
        float ahead = smoothstep(0.8, 0.88, dot(viewRay(vUv), normalize(eF.xyz / eF.w - eN.xyz / eN.w)));
        vec3 ilP = max(src.rgb, 0.0) / max(texture(uAlbedo, vUv).rgb, vec3(0.04));
        float lampColP = smoothstep(1.3, 2.0, min(ilP.r / max(ilP.b, 1e-4), ringRbW));
        paneBeam = outFromIn * ahead * smoothstep(13.0, 18.0, distEye) * (1.0 - lampColP);
        beamNear = ahead * (1.0 - smoothstep(13.0, 18.0, distEye));
        lampLit *= 1.0 - paneBeam;
    }
    OC_DBG_R(10, paneBeam) OC_DBG_R(11, beamNear)
    // the player's flashlight on the outdoors obeys the night's far limit (step 7a): Viewpoint's beam reaches far (its
    // flashlights.reach is 50 m), and the lamp mask takes what the beam lights for lamp light, which step 7a would leave
    // undarkened and step 7g would keep at 0.85 of Viewpoint's picture at any distance, as if the night's limit did not
    // apply to the flashlight. Light ahead of the camera (the beam follows the view), outdoors, in the flashlight's
    // near-white - not the warm light of street lamps and lit windows, told by the colour of the lighting as for the pane
    // above - gets 7a's darkening with the distance like the rest of the night, and 7g's floors for bright points, the
    // beam and lamp pools the same limit (farLim). Up to ~6 m (the spot at the feet) it is below 3 %. With mains power
    // only where no lamp lights the surface (flashOwn): a shop front lit white by its own lamps has the flashlight's
    // colour too and would lose light, while the beam must reach as far as without power. The game's own light on the
    // surface (pack input "light", which has no flashlight in it) is the sky's light (uSkyLevel, the same value) where no
    // lamp reaches, and more under a lamp; lit signs and glass have none of it (0) and are left out too, as are the
    // bright points of Viewpoint's picture (lamps, signs, lit windows: the beam's light 15 m and further is below ~0.12).
    // Without this the beam in a lit town kept 7a's lamp exemption at any distance and 7g took its spot and the ground it
    // lit far ahead for a lamp's pool.
    // In fog, rain and snow the beam reaches as far as on a clear night: in Viewpoint's mist the beam's light in the air
    // along its whole 50 m reach, the ground it lights far ahead and the glowing disc it puts on the sky where it ends
    // would get through 7a and 7g's floors, and the flashlight would shine to the horizon. So in the mist the beam-lit
    // outdoors gets 7a's far limit once more (flashWet) and the sky in the cone the night's full far limit (flashSky, the
    // disc), see the end of step 7a.
    // With mains power the beam's streak on the sky goes as well, while lamps and shop fronts keep their own light (lamp
    // light on the sky - warm haze, the bright glare round a lamp - is spared). The lit ground and walls with power stay
    // under the limit only by the beam's own share (flashOwn), so fronts in the beam do not go darker with the flashlight
    // on than off. In dense fog at night step 1b2 fogs them itself, power or not, so lit fronts do not cut through that
    // fog, with or without the beam (with power the beam adds its out-and-back fog only to its own share of the light,
    // flashOutAll).
    float flashFar = 0.0;
    float flashAhead = 0.0;          // the flashlight's cone ahead of the camera (step 7j spares only that)
    float flashWet = 0.0, flashSky = 0.0;    // flashFar in the mist; the sky in the cone in the mist
    float flashCone = 0.0, flashOut = 0.0;   // the beam's core (sky too); its light outdoors in dense fog (step 1b2)
    float flashOutAll = 0.0;                 // with mains power: the beam's own share of it (dense fog at night, step 1b2)
    float flashOwn = 0.0;                    // the cone where no lamp lights the surface (flashFar with power, 7g)
    float flashVeil = 0.0;                   // the beam's glow in dense fog (step 1b2, drawn in step 10d)
    float lampGlowK = 0.0;                   // the lamps' glow in dense fog at night (step 1b2, drawn in step 10d)
    float denseFog = ocThickFog(rain) * (1.0 - underP) * (1.0 - smoothstep(15.0, 30.0, clamp(0.28 * uSceneFog.y, 8.0, 90.0)));
    if (uOcFlashlight > 0.5) {
        vec2 ndcF = vUv * 2.0 - 1.0;
        vec4 fA = gInv * vec4(ndcF, -1.0, 1.0), fB = gInv * vec4(ndcF, 1.0, 1.0);
        vec4 fN = gInv * vec4(0.0, 0.0, -1.0, 1.0), fF = gInv * vec4(0.0, 0.0, 1.0, 1.0);
        float dotF = dot(normalize(fB.xyz / fB.w - fA.xyz / fA.w), normalize(fF.xyz / fF.w - fN.xyz / fN.w));
        float aheadF = smoothstep(0.8, 0.88, dotF);
        float gridF = clamp(uOcGridPower, 0.0, 1.0);
        float mistF = smoothstep(0.05, 0.3, uMist) * (1.0 - denseFog);
        flashCone = smoothstep(0.93, 0.99, dotF);
        float lampSkyF = max(smoothstep(0.9, 1.3, max(src.r, 0.0) / max(src.b, 1e-4)),
                             smoothstep(0.12, 0.25, dot(max(src.rgb, 0.0), LUMA)));
        flashSky = aheadF * skyK * mistF * (1.0 - gridF * lampSkyF);
        if (skyK < 0.999) {
            vec3 alF = texture(uAlbedo, vUv).rgb;
            vec3 ilF = max(src.rgb, 0.0) / max(alF, vec3(0.04));
            float lampColF = smoothstep(1.3, 2.0, min(ilF.r / max(ilF.b, 1e-4), ringRbW));
            flashAhead = aheadF;
            flashOut = aheadF * (1.0 - lampColF) * (1.0 - gridF);
            // with mains power only the beam's own share of the light: the part the game's own light (pack input
            // "light", which has no flashlight in it) does not explain. With all of it a lamp-lit front in the beam would
            // go darker than without the flashlight, a lamp in it a dark hole.
            float noFlashL = dot(ocNoFlash(alF, texture(uLight, vUv).rgb, 1.35, 1.0, vec3(0.0), uExposure), LUMA);
            flashOutAll = aheadF * (1.0 - lampColF) * (1.0 - clamp(noFlashL / max(dot(max(src.rgb, 0.0), LUMA), 1e-4), 0.0, 1.0));
            float uLF = dot(max(texture(uLight, vUv).rgb, 0.0), LUMA);
            float nightOnlyF = skyL > 0.0 ? smoothstep(0.6 * skyL, 0.9 * skyL, uLF) * (1.0 - smoothstep(0.01, 0.03, uLF - skyL)) : 0.0;
            flashOwn = aheadF * (1.0 - lampColF) * nightOnlyF * (1.0 - smoothstep(0.12, 0.25, dot(max(src.rgb, 0.0), LUMA)));
            flashFar = mix(aheadF * (1.0 - lampColF), flashOwn, gridF) * (1.0 - pixIn);
            flashWet = flashFar * mistF;
        }
    }
    OC_DBG_R(7, flashFar) OC_DBG_G(7, flashOwn) OC_DBG_B(7, flashWet) OC_DBG_R(8, flashOut) OC_DBG_G(8, flashOutAll)
    OC_DBG_R(9, flashAhead) OC_DBG_G(9, flashCone) OC_DBG_B(9, flashSky) OC_DBG_B(14, denseFog)
    // the white light of a house's own lamps on a moonless night without mains power round the player (a generator):
    // Viewpoint lights the front round such a lamp in nearly the flashlight's white. The bright-point rules of steps 7a and
    // 7g kept that front at Viewpoint's own brightness and colour at any distance, a pale grey house standing out of the
    // dark, while with the flashlight on the far limit above (flashFar) took it for beam light and left only the warm front
    // by the lamp: the far house changed the moment the flashlight was switched, even with the beam pointing away (that rule
    // follows the camera). That light gets the same far limit with or without the flashlight. Warm lamp light (lit windows,
    // the warm middle of a lamp's pool) and the night's own cool light are left alone; a lit town keeps its white shop
    // fronts as with flashFar, and a moonlit night has its own floor (7g).
    float whiteFar = 0.0;
    if (skyK < 0.999) {
        vec3 ilG = max(src.rgb, 0.0) / max(texture(uAlbedo, vUv).rgb, vec3(0.04));
        float rbG = min(ilG.r / max(ilG.b, 1e-4), ringRbW);
        whiteFar = smoothstep(0.7, 0.9, rbG) * (1.0 - smoothstep(1.3, 2.0, rbG)) * (1.0 - clamp(uOcGridPower, 0.0, 1.0))
                 * (1.0 - pixIn) * ocMoonless(moonGeo, skyL);
    }
    OC_DBG_G(17, whiteFar)
    // a room the game counts as lit at night (this mod's Java part: uOcRoomLight, the player's room or the room just ahead):
    // the whole room is lamp light. Viewpoint 0.1.7 lights such a room evenly and its eye stays open as if the room were
    // dark, so the mask above catches only the ceiling round the bulb and every night step would darken the rest. The
    // room's look comes from step 7g3. Like the room floor in 7g, this counts for everything
    // indoors in the frame: a dark room next door stays as dark as Viewpoint draws it; the outdoors behind the windows is
    // not indoors (pixIn).
    // Seen from outdoors only the player's own storey and those below it count (a point 0.3 below the surface, so a
    // ceiling belongs to the room under it): the room ahead is on the player's storey, while a roof seen from below lies
    // in the plan of the storey above and would count as part of the lit room (it would brighten whenever the player
    // turned towards the house).
    float litLv = (z < 1.0 && planLevel(scenePos(vUv, z), -0.3) > lvHere) ? inside : 1.0;
#ifdef OC_NIGHT2
    // (OC_NIGHT2: a lit room is lamp light by the accounting above, pixel by pixel; no rule for the whole room)
    float roomLitN = 0.0;
#else
    float roomLitN = smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b) * smoothstep(0.3, 0.8, uNight)
                   * pixIn * (1.0 - underP) * (1.0 - skyK) * litLv;
#endif
    lampLit = max(lampLit, roomLitN);
    OC_DBG_G(1, lampLit) OC_DBG_R(4, roomLitN) OC_DBG_G(4, litLv)
#ifdef OC_NIGHT2_EYE
    // OC_NIGHT2 2. the sky's light as in a frame without lamps. With a lamp in the frame Viewpoint lowers its exposure,
    // and everything the sky lights - the ground between the lamps, the trees, the sky itself - goes a quarter darker
    // before any step of ours; how dark the night is then depends on how many lamps the camera sees. The sky's share of
    // each pixel's light is brought back to the exposure of a lamp-free frame (through Viewpoint's tone curve); the
    // local share stays as Viewpoint shows it. Every step below works from this picture, the floors of 7g included.
    // Not the sky itself: the sky steps compare this pixel with Viewpoint's picture round it (stars, the Milky Way, the
    // cloud mask), and a moonless sky is black either way.
    if (skyGain > 1.001 && skyK < 0.999 && max(lampLit, nonSkyN) < 0.999) {
        float Lvp = dot(max(srcVP, vec3(0.0)), LUMA);
        if (Lvp > 1e-5) {
            eyeKN = mix(ocTone(ocUntone(Lvp) * mix(skyGain, 1.0, max(lampLit, nonSkyN))) / Lvp, 1.0, skyK);
            c *= eyeKN;
            src.rgb *= eyeKN;
        }
    }
#endif
#if OPTION_OC_ATMOSPHERE
    // (steps 1 and 1b only with Air and distance effects on; the veil's share by the Distance haze slider, ocDehaze)
    if (skyK < 0.999 && ocDehaze() > 0.0) {
        float far = smoothstep(30.0, 250.0, dist);
        // (not in thick fog: there the veil is the weather, and taking it off thinned True Weathers' fog to a light haze;
        //  storms keep it, as their haze is not fog)
        float veil = ocDehaze() * 0.12 * far * (1.0 - 0.5 * rain) * (1.0 - skyK) * (1.0 - ocThickFog(rain));
        c = max(c - veil, 0.0) / (1.0 - veil);
    }

    // 1b. the distance blends with the sky right above it (colour from the nearest sky pixel above). Viewpoint's fog can be
    //     brighter than a rainy sky near the horizon and distant trees look like pale cut-outs; here, after the fog,
    //     we pull them towards the sky. Weakly in fair weather, more in rain and fog.
    if (skyK < 0.999) {
        float d = dist;
        float wetAir = max(rain, ocHaze());
        float start = mix(60.0, 12.0, wetAir);
        if (d > start) {
            vec3 skyC = vec3(0.0); float found = 0.0;
            // Only open sky counts (0.008 of the frame round the point, see openSky): a gap in a near crown, or sky right at
            // its edge, gave the colour of the swaying leaves kept by the TAA, and each column of distant trees below took
            // it - semi-transparent streaks hanging from the crowns in rain, storms and fog, there while the camera stood
            // still and gone as soon as it moved. The probe climbs the same 0.24 of the frame in fine steps: in coarse steps
            // a strip of open sky between a branch and the leaves above it is hit by every other band of rows, and the
            // distant trees under it come out combed.
            for (int i = 1; i <= 60; i++) {
                vec2 uv = vUv + vec2(0.0, 0.004 * float(i));
                if (uv.y > 1.0) break;
                if (openSky(uv, 0.008)) {
                    // the colour is read a little higher, clear of the edge of a crown or a roof, but only where that is
                    // sky too: through a window the sky over distant trees is a thin strip under the frame, and a probe
                    // landing in that strip for one row and over it for the next would stripe distant trees seen through
                    // glass
                    vec2 u1 = uv + vec2(0.0, 0.01), u2 = uv + vec2(0.012 * (hash(vUv * 91.0) - 0.5), 0.02);
                    u1 = openSky(u1, 0.008) ? u1 : uv;
                    u2 = openSky(u2, 0.008) ? u2 : uv;
                    skyC = 0.5 * (texture(uColor, u1).rgb + texture(uColor, u2).rgb);
                    found = 1.0;
                    break;
                }
            }
            if (found > 0.0) {
                // (not below ground: no sky down there, and in fog the far end of a sewer took the colour of a pale sky)
                float k = smoothstep(start, start + mix(320.0, 100.0, wetAir), d) * mix(0.3, 0.8, wetAir) * (1.0 - skyK)
                        * (1.0 - under)
                        // half in fast motion: crowns rushing past switch whole columns between found and not found
                        * (1.0 - 0.5 * ocMoveK());
                c = mix(c, min(skyC, vec3(dot(c, LUMA) * 3.0 + 0.05)), clamp(k, 0.0, 0.8));
                // at dusk and at night the far ground does not shine brighter than the sky above it
                // (by day under thick clouds too, or the far city sinks in a milky veil brighter than the sky)
                float capK = smoothstep(0.5 * start, start + 80.0, d) * max(1.0 - day, 0.6 * smoothstep(0.5, 0.8, uOvercast)) * (1.0 - skyK);
                float Lsky = dot(skyC, LUMA), Lc0 = dot(c, LUMA);
                if (Lc0 > Lsky * 0.9 && Lc0 > 1e-4) c *= mix(1.0, Lsky * 0.9 / Lc0, capK);
            }
        }
    }
#endif

    // 1b2. thick fog: Viewpoint (with True Weathers' veil) draws True Weathers' "fog" (game fog 0.85) as a light haze with
    //      the far world in sight and its "dense fog" (1.0) as an ordinary fog. In thick fog the air closes in from the
    //      player's eyes: a medium of even density whose visual range (Koschmieder: contrast down to 2 %) follows the far
    //      end of Viewpoint's fog, about 11 m at "dense fog" (40 m) and 55 m at True Weathers' "fog" (200 m). Its light is
    //      the same in every direction and every frame: Viewpoint's all-round light of the mist (0.7 of the sky light,
    //      grey at night, lib/mist.glsl mistRound), brought to the screen by this frame's exposure and Viewpoint's curve,
    //      mostly grey with a trace of the sky light's hue - never the colour of the sky on screen (it would tint the whole
    //      fog and flicker as sky samples come and go with the view). Outdoors only, not below
    //      ground, not in rain, snow or storms (ocThickFog); thinner at night and on what a lamp or a flashlight lights, so
    //      a light stays readable close by.
    {
        float thick = ocThickFog(rain) * (1.0 - underP);
        float skyLum = dot(max(uSkyLevel, vec3(0.0)), LUMA);
        if (thick > 0.001 && skyLum > 0.0 && uExposure > 0.0) {
            float nightK = smoothstep(0.1, 0.7, uNight);
            vec3 allRound = 0.7 * mix(max(uSkyLevel, vec3(0.0)), vec3(skyLum), 0.85 * nightK);
            float fogL;
            vec3 fogC = toneFilmic(OC_SKY_EXPOSURE * allRound, fogL);
            fogC = mix(vec3(fogL), fogC, 0.2) * vec3(0.97, 1.0, 1.04);
            // (uSkyLevel keeps the eye's night floor, which the sky on screen does not show: before dawn the fog would be
            //  a grey-blue wall under a black sky. The fog's light fades on Viewpoint's night measure so that a night
            //  or pre-dawn fog stays about as dark as the sky behind it; dusk, still lit, keeps it.
            //  In dense fog (denseFog) at night (nightK) it fades less: there no sky shows behind the fog, and faded like
            //  this and then darkened by the night's own steps (6, 7a) its light fell to nothing - dense fog at night
            //  was plain black from ~10 m on, at new moon and at full moon alike, with no fog to be seen. With the moon
            //  in the sky the fog keeps its light, and the night's steps leave a dark grey veil, about a third of
            //  Viewpoint's at midnight; on a moonless night it keeps half of what the fading takes, and comes out no
            //  brighter than Viewpoint's own moonless fog, which is nearly black: the sky light there is mostly the
            //  eye's floor, and with all of it the fog before dawn stood 2-3 times brighter than Viewpoint's, the wall
            //  again. By day (Viewpoint's night measure stays at ~0.1 at noon in dense fog) nothing changes.)
            fogC *= 1.0 - 0.85 * (1.0 - denseFog * nightK * mix(0.5, 1.0, 1.0 - ocMoonless(moonGeo, skyL)))
                        * smoothstep(0.05, 0.45, uNight);
            float range = clamp(0.28 * uSceneFog.y, 8.0, 90.0);
            float sigma = 3.912 / range * mix(1.0, 0.6, nightK);      // -ln(0.02) / visual range
            float dT = z < 1.0 ? distEye : dist;
            // (a room keeps its clear air for the player in the building and for a look in at its door; a room of a house
            //  further away is seen through the fog outside it, so its windows do not read as sharp squares on grey houses)
            // Only a room the floor plan holds: a point it does not hold (the open air over the roof line, the far world)
            // keeps the player's own "indoors" in a house without power while the flashlight is off (see unknownOut), and
            // a tree crown seen through the door or a window would keep clear air and stand sharp in the dense fog.
            // For the player in a building that is the building's own rooms (ownRoom): a room of another house seen
            // from a room is seen through the fog of the street between, as it is from outdoors.
            float roomClear = pixIn * max(inside * ownRoom, 1.0 - smoothstep(3.0, 8.0, dT)) * (1.0 - unknownPix);
            // (lamp light stays readable only within the fog's visual range, so a lamp-lit wall far behind the fog does not
            //  shine through it)
            // (and not for a room seen through a window from outdoors, beyond the look in at its door, so lit panes sink
            //  into the fog with the wall round them)
            // (nor for the flashlight's light outdoors beyond ~6 m (flashFar): the lamp mask takes what the beam lights for
            //  lamp light, and the beam-lit ground ahead would keep clear air, so one would see further into the fog with
            //  the flashlight than without it)
            // In dense fog (denseFog) the beam's light goes out and back through the fog: what it lights outdoors fades
            // twice as fast with the distance as the rest, loses the lamp relief from ~4-8 m and is fogged in Viewpoint's
            // picture from ~3-6 m (beamOut), so with the flashlight one sees no further than without it, at night and at
            // dawn alike. The night's far limit (7a and flashWet below) cannot do it there: it follows the eye, which at
            // dawn is already adapted to the day. Not with mains power by day (flashOut, see flashFar: a front lit by its
            // own lamps would lose its light in the beam); at night with power only the beam's own share of a pixel's
            // light (flashOutAll, below). What the beam gives in dense fog is the glow of the air round it (flashVeil,
            // drawn in step 10d).
            // In dense fog at night with mains power (lampFog) lamps, lit windows and shop fronts sink into the fog like
            // everything else: the lamp relief lets go from ~2-5 m, the lamp mask with it, and Viewpoint's picture is
            // fogged from ~3-6 m (a bright point from ~1-3 m), so 7a and 7g's floors (bright points, pools, the colour of
            // lamp light) find nothing there to bring back; otherwise lit fronts a dozen metres away would cut sharp
            // through the dense fog as if there were none. A lamp within a few metres stays distinct; further away what
            // is left of it is the light the fog scatters round it (lampGlowK, step 10d). The flashlight's own light goes
            // out and back through the fog with power as well (flashOutAll, nightGrid), so the flashlight does not reach
            // far; lamps, lit windows and fronts in the beam keep the light they have without it, and their glow
            // (oc_glow.frag), so the flashlight does not look as if it cast a shadow over a lamp. Not by day (nightGrid 0)
            // nor without power.
            float nightGrid = smoothstep(0.3, 0.8, uNight) * clamp(uOcGridPower, 0.0, 1.0);
            float lampFog = denseFog * nightGrid;
            float beamOut = denseFog * max(flashOut, flashOutAll * nightGrid) * (1.0 - inside);
            float lampNear = lampLit * (1.0 - smoothstep(3.912 / sigma, 7.824 / sigma, dT)) * (1.0 - pixIn * (1.0 - roomClear))
                           * (1.0 - max(flashFar, beamOut) * smoothstep(4.0, 8.0, dT)) * (1.0 - lampFog * smoothstep(2.0, 5.0, dT));
            // (World: Fog density: the fog laid over the picture here gets the slider, below 1 its square: alone, taken
            //  as it is, it moved the wall of a dense fog by a few metres and nobody saw the difference. The distances
            //  at which lamp light lets go and Viewpoint's picture is fogged as the reference of the later steps stay
            //  those of the pack's own fog, and that reference is never fogged more than the picture (farFog, below, is
            //  a share of fogK), so a thinner fog shows more of what stands in it and the later steps bring back
            //  nothing else. Viewpoint's own fog under it (lib/distance.glsl) is still opaque at its far end at 0.5,
            //  so the edge of what Viewpoint draws stays hidden. At 1 the product is sigma.)
            float fogS = ocFogDensity();
            float sigmaSeen = sigma * (fogS < 1.0 ? fogS * fogS : fogS);
            float amt = (1.0 - exp(-max(dT - 1.0, 0.0) * sigmaSeen * (1.0 + beamOut))) * (1.0 - roomClear) * (1.0 - 0.6 * lampNear);
            float fogK = thick * (amt * (1.0 - skyK) + skyK);
            c = mix(c, fogC, fogK);
            flashVeil = denseFog * flashCone * (1.0 - inside) * (1.0 - exp(-2.0 * sigma * max(dT - 0.5, 0.0)));
            // the light the fog scatters round lamps and lit windows (oc_glow.frag): a soft glow a few degrees wide, the
            // most from a lamp ~5 m away, a third of that at ~15 m, next to nothing beyond ~25 m; outdoors
            lampGlowK = lampFog * (1.0 - inside);
            // Viewpoint's picture, which the later steps take as the reference (the night's floors, bright points, the
            // colour of lamp light), is fogged the same way beyond the fog's visual range (fully from twice that), so they
            // do not bring back what the fog hides (the trees and houses of Viewpoint's much lighter fog beyond the render
            // edge). Within the visual range it stays Viewpoint's, for the flashlight's beam and the near ground.
            float farFog = fogK * smoothstep(3.912 / sigma, 7.824 / sigma, dT);
            float brightS = smoothstep(0.1, 0.45, dot(max(src.rgb, 0.0), LUMA));
            src.rgb = mix(src.rgb, fogC, max(farFog, fogK * max(beamOut * smoothstep(3.0, 6.0, dT),
                                                             lampFog * max(smoothstep(3.0, 6.0, dT), brightS * smoothstep(1.0, 3.0, dT)))));
            fogCover = farFog;
            // (the beam-lit ground the fog covers is fog, not lamp light: the lamp mask reads the beam's light in
            //  Viewpoint's picture as a lamp's, and the steps below would grade the fog there as lamp-lit, leaving a tree
            //  ahead a shade darker than the fog round it, a faint silhouette seen only with the flashlight on)
            lampLit *= 1.0 - max(beamOut * farFog, lampFog * fogK * smoothstep(2.0, 5.0, dT));
            // (by day, in Viewpoint's sun, there is no lamp light for the fog to cover: seen from a dark room the daylit
            //  outdoors behind the panes passed the lamp mask, and step 6 then kept the fogged trees and fences as lamp light
            //  while it darkened the sky between them, so they stood out dark through the fog)
            lampLit *= 1.0 - dayS * farFog;
            // (nor at night past the fog's visual range (farFog), whatever powers the lamp: the rule above takes lamp light
            //  out of dense fog only with mains power (lampFog), so with the mains off a house lit from a generator kept
            //  its lamp mask where the fog had long replaced the picture. Step 7g then held the fog over its walls as
            //  lamp-lit ground, and 27-33 m away the house stood six times as bright as the fog round it, a pale block
            //  where the night before 2.0 shows nothing. The lamp's light now lets go between one visual range and two
            //  (15-30 m in dense fog at night), as the lit window does below; nearer than that it stays as it was.
            //  OC_NIGHT2 only)
#ifdef OC_NIGHT2
            lampLit *= 1.0 - farFog * nightK;
#endif
            fogRoom = fogK * pixIn * (1.0 - roomClear);
            // (at night a room seen from outdoors past the fog's visual range (farFog) is fog, and the steps below grade
            //  it as the fog outdoors. Graded as a room, a far house stood out of dense fog at night: the lit room's
            //  floor (step 7g) kept 0.85 of the local light's share of a picture that is all fog there, so a lit
            //  window 34-36 m away came out four to five times as bright as the fog round it, where Viewpoint's own
            //  picture has it within a tenth of the fog; rooms without light came out darker than the fog, the
            //  house's outline. The window now fades between one visual range and two (15-30 m in dense fog at
            //  night); nearer than that, in the room the player stands in and by day nothing changes. OC_NIGHT2 only:
            //  the night as before 2.0 is left as it was)
#ifdef OC_NIGHT2
            pixIn *= 1.0 - farFog * nightK;
#endif
            // (the same by day for a room of another house seen from a room, ownRoom: graded as a room, the fog over
            //  it came out a shade lighter than the fog beside it, the far room's outline)
            pixIn *= 1.0 - farFog * inside * (1.0 - ownRoom);
            OC_DBG_R(15, fogK) OC_DBG_G(15, roomClear) OC_DBG_B(15, lampNear) OC_DBG_R(16, beamOut)
        }
    }
    OC_DBG_B(1, lampLit) OC_DBG_B(8, flashVeil) OC_DBG_R(14, fogCover) OC_DBG_G(14, fogRoom) OC_DBG_G(16, lampGlowK)
    // 1b3. in thick fog the sky is fog as well: from here on it is graded as the far world it hides, so the far world and
    //      the sky meet in one colour at the edge of what Viewpoint draws. Graded as sky (darkened less at night and at
    //      dawn, the twilight's floor and glow, the shadow detail of step 9 only near the horizon) the fog over the sky
    //      would come out several times brighter than the same fog over the land, and trees, roofs and the render edge
    //      would stand out as silhouettes, most of all towards the sun.
    {
        float fogSky = ocThickFog(rain) * (1.0 - underP);
        skyK *= 1.0 - fogSky;
        isSky = skyK > 0.5;
    }
    OC_DBG_G(5, skyK) OC_DBG_R(6, isSky ? 1.0 : 0.0)

    // 1c. a low sun behind rain or a thick cloud deck: Viewpoint's sun scattering lights the air towards the sun as if
    //     the sky were clear - a big white glow through the trees and over the distance - and
    //     at sunset the sun's side of the world under the clouds turns orange-red. A grey sky lets little of a low sun
    //     through, so towards it the glow is damped and the warm cast mostly taken out. A high sun through clouds and a
    //     clear sunset keep their light. The world only: the sky and its clouds stay as Viewpoint draws them.
    {
        float cover = max(clamp(uOvercast, 0.0, 1.0), uTWActive * uTWCloud);
        float greyS = max(smoothstep(0.1, 0.5, rain), smoothstep(0.65, 0.95, cover));
        float lowSun = (1.0 - smoothstep(0.08, 0.3, uSunTrue.y)) * smoothstep(-0.2, -0.04, uSunTrue.y);
        float kG = greyS * lowSun * (1.0 - underP) * (1.0 - smoothstep(0.5, 0.9, uNight));
        if (kG > 0.001 && abs(determinant(uPlainViewProjection)) > 1e-12) {
            vec3 ray = viewRay(vUv);
            vec3 sunD = normalize(uSunTrue + vec3(0.0, 1e-5, 0.0));
            float toSun = max(dot(ray, sunD), 0.0);
            float side = smoothstep(-0.3, 0.7, dot(normalize(ray.xz + vec2(1e-5)), normalize(sunD.xz + vec2(1e-5))));
            // the scattered light grows with the air in front: little on near things, all of it on the far world
            float air = (1.0 - skyK) * max(smoothstep(5.0, 80.0, dist), fogCover) * (1.0 - pixIn);
            float L = dot(c, LUMA);
            // (only the bright part, above ~0.3, is pulled down, with a soft knee; lamps and fires keep their light)
            float glow = kG * pow(toSun, 3.0) * air * (1.0 - lampLit) * (1.0 - fireLit);
            float Lk = L > 0.3 ? 0.3 + (L - 0.3) / (1.0 + 3.0 * (L - 0.3)) : L;
            c *= mix(1.0, Lk / max(L, 1e-4), glow);
            float warmC = smoothstep(1.05, 1.4, c.r / max(c.b, 1e-4));
            c = mix(c, vec3(dot(c, LUMA)), 0.9 * kG * side * warmC * max(air, 0.5 * (1.0 - pixIn) * (1.0 - skyK)));
        }
    }

    // rain and storm work weaker in a building (it rains outside, it is dry inside): about 30% remains, plus 6c below
    float rainC = rain * (1.0 - 0.7 * pixIn), stormC = storm * (1.0 - 0.7 * pixIn);

    // 1d. the outdoors seen from a dark building at night (through a window or a door, the sky above it too): on a bright
    //     moonlit night Viewpoint's eye adapts to the dark room and its picture of the outdoors is several times brighter
    //     than with the eye outdoors, while on a darker night the eye is fully open either way (new moon, a quarter: the
    //     same picture inside and out). Every night step below works from Viewpoint's picture, so the yard behind the glass
    //     would come out as day and the sky behind it grey. The picture of the outdoors is brought back to the outdoor eye
    //     first, by the night's brightness Viewpoint adapts to (uAdapted, the same inside and out: ~1e-2.9 at a quarter,
    //     ~1e-1.9 at full moon), in a room without the light on (a lit room keeps the eye from opening).
    //     Only at night by the game's clock (uNight): at dawn and dusk the sun is below the horizon (day ~0) while the game
    //     still or already has its day (uNight 0.05-0.15 against ~1 at midnight), and Viewpoint's eye is as open as at full
    //     moon or more, so the step cannot tell that hour from a moonlit night by the eye (it would make a window at dawn
    //     dark).
    //     (A later measurement did not show the difference this step is built on: in a dark house without power - the
    //      camera deep in the room, towards the window and in the hall - Viewpoint's exposure was 1.189 as outdoors at
    //      new moon, a quarter and full moon, and its eye a little lower than outdoors, not higher. The step is kept as
    //      it is until the picture of the outdoors through such a room's window is measured itself.)
    if (uAdapted > 0.0) {
        float outSeen = z < 1.0 ? 1.0 - pixIn : 1.0;    // the far world and the sky are outdoors
        float eyeIn = inside * (1.0 - day) * smoothstep(0.2, 0.5, uNight) * outSeen
                    * (1.0 - smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b));
        float kEye = mix(1.0, 0.21, eyeIn * smoothstep(-2.9, -2.4, log(uAdapted) / log(10.0)));
        c *= kEye;
        src.rgb *= kEye;
    }

    // 2. mood: darker midtones, contrast round 18% grey; under full cloud darker by day as well
    // (what a flashlight lights does not darken from storm and rain)
    float mood = OPTION_OC_MOOD * (1.0 + 0.4 * stormC * (1.0 - lampLit));
    // overcast by the weather (True Weathers): Viewpoint's sky lags behind it - at "cloudy" it can still shine with sun
    // between the cumulus, with sharp shadows and saturated colour (a cloudy afternoon looked like a fair day).
    // Then greyer, without the sun's warmth and flatter (diffuse light), the more so the fewer clouds on Viewpoint's sky.
    float greyDay = smoothstep(0.6, 0.9, uTWActive * uTWCloud) * day;
    float sunGap = greyDay * (1.0 - smoothstep(0.5, 0.85, uOvercast));
    float cloudsDim = max(smoothstep(0.4, 1.0, uOvercast) * day, 1.6 * greyDay);
    // rainy daytime: Viewpoint's sun strength falls to ~0.3 in a downpour at noon (its uNight ~0.16), and the darker
    // midtones, the rain dimming and the deeper shadows would multiply into dusk. By day (from uNight, not from the sun)
    // under rain the light is flat: the gloom stays in
    // the colour (grey, cool, less saturated) and in the sky, the shadows are deepened less and the rain dims less.
    float dayL = 1.0 - smoothstep(0.3, 0.7, uNight);
    float flatDay = dayL * rainC * (1.0 - lampLit);
    // the sky's deep shadows in the half-light (the shaded bases of Viewpoint's low clouds, the cloud deck at dusk and
    // dawn): the mood darkens them less - with the game's screen contrast (step 9) they would sink into flat black
    // patches. Only their
    // brightness is lifted: the colour (hue and saturation) stays the mood's, so the warm dusk keeps its colour. Not at
    // night: the night sky stays black.
    float moodSky = isSky ? mood * mix(mix(0.3, 1.0, smoothstep(0.03, 0.2, dot(c, LUMA))), 1.0, smoothstep(0.35, 0.8, uNight))
                          : mood;
    vec3 cPre2 = c;
    float dim2 = mix(1.0, 0.85, rainC * (1.0 - lampLit) * (1.0 - 0.8 * dayL)) * (1.0 - 0.15 * OPTION_OC_MOOD * cloudsDim);
    c *= mix(1.0, 0.78, mood * (1.0 - 0.6 * flatDay)) * dim2;
    vec3 lc = log2(max(c, 1e-5) / 0.4);
    c = 0.4 * exp2(lc * (1.0 + 0.25 * mood * mix(vec3(1.0), vec3(1.0 - 1.0 * flatDay), lessThan(lc, vec3(0.0)))));
    if (moodSky < mood - 1e-4) {
        vec3 cl = cPre2 * mix(1.0, 0.78, moodSky * (1.0 - 0.6 * flatDay)) * dim2;
        vec3 lcl = log2(max(cl, 1e-5) / 0.4);
        cl = 0.4 * exp2(lcl * (1.0 + 0.25 * moodSky * mix(vec3(1.0), vec3(1.0 - 1.0 * flatDay), lessThan(lcl, vec3(0.0)))));
        c *= dot(cl, LUMA) / max(dot(c, LUMA), 1e-6);
    }
    // flatter = weaker highlights (sun between the cumulus), shadows and distance not lifted (lifting gave a milky distance)
    { float Lg = dot(c, LUMA); if (Lg > 0.3) c *= mix(1.0, (0.3 + (Lg - 0.3) * 0.7) / Lg, OPTION_OC_MOOD * sunGap / 0.6); }

    // 3. brightness-dependent saturation + vibrance (weakly saturated colours get more)
    float L = dot(c, LUMA);
    float tone = smoothstep(0.02, 0.35, L);                    // 0 = shadow, 1 = light
    // (rain takes colour away, about as much as Viewpoint's own picture has, so a rainy day does not look sunny;
    //  ordinary rain gets almost the full step)
    float sat = mix(0.8, OPTION_OC_COLOUR * 1.1, tone) * mix(1.0, 0.55, min(1.6 * rainC, 1.0));
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float chroma = (mx - mn) / max(mx, 1e-4);
    sat *= 1.0 + 0.9 * (OPTION_OC_COLOUR - 1.0) * (1.0 - chroma);
    sat *= mix(1.0, 0.82, greyDay * (1.0 - rainC));            // under clouds colours turn greyer (rain has its own)
    // far away in rain and fog the air between takes the colour out (otherwise the vibrance above makes the tops of distant
    // roofs, half hidden in Viewpoint's grey fog, glow orange)
    sat *= 1.0 - 0.7 * max(smoothstep(40.0, 200.0, dist), fogCover) * (1.0 - skyK) * clamp(max(rain, ocHaze()), 0.0, 1.0);
    // the weakest channel does not drop below 30% of its value: on strongly warm walls blue would fall to zero
    // and orange come out flat, "clipped"; ordinary colours unchanged
    if (L > mn + 1e-4) sat = min(sat, (L - 0.3 * mn) / (L - mn));
    c = max(vec3(L) + (c - vec3(L)) * sat, 0.0);

    // 4. warm light, cool shadow (weaker in rain, none at night)
    float w = OPTION_OC_WARMTH * (1.0 - 0.6 * rainC) * (1.0 - 0.8 * lampLit);
    vec3 cool = vec3(0.88, 0.98, 1.12), warm = vec3(1.12, 1.0, 0.85);
    // in sunlight shadow and light by the lighting (picture / surface colour), not by brightness: a bright thing in shade
    // (a cream sheet, a white wall) has the brightness of "light" and would get the sun's warmth instead of the sky's
    // coolness. The lighting is ~0.95 in sun and ~0.55 in shade. Under clouds, at night and in a building by brightness
    float lit = tone;
    float sunK = day * (1.0 - greyDay) * (1.0 - smoothstep(0.6, 0.95, uOvercast)) * (1.0 - pixIn);
    if (sunK > 0.0 && !isSky) {
        float illL = dot(max(src.rgb, 0.0) / max(texture(uAlbedo, vUv).rgb, vec3(0.04)), LUMA);
        lit = mix(tone, smoothstep(0.55, 0.9, illL), sunK);
    }
    c *= mix(vec3(1.0), cool, w * (1.0 - lit));
    c *= mix(vec3(1.0), warm, w * lit * day * (1.0 - 0.8 * greyDay));   // under clouds no sun warmth
    c *= mix(vec3(1.0), vec3(0.95, 0.99, 1.06), rainC * 0.8);   // rain: steely coolness
    // places lit by a lamp at night: Viewpoint tints them blue (night sky in the windows + cool lamps), and the eye
    // gets used to the colour of the light - the colour of the lighting itself (picture / surface colour) moves towards the
    // warm white of lamps, object colours stay; the outdoors behind a window stays night
    {
        // (fire stays orange - that is its colour, not a tint the eye gets used to)
        float kS = 0.85 * lampLit * (1.0 - day) * (1.0 - fireLit) * (1.0 - moonPatch);   // outdoors too (a flashlight beam on a birch)
        // (on a room seen through a window from outdoors and on a point the floor plan does not hold, only on what the
        //  thick fog leaves of it: the step divides the picture by the surface colour and puts the lighting's own
        //  brightness back on it, which would give fogged panes their colours back)
        kS *= 1.0 - fogRoom;
        if (kS > 0.001 && !isSky) {
            vec3 alR = max(texture(uAlbedo, vUv).rgb, vec3(0.04));
            vec3 illR = c / alR;
            float liR = dot(illR, LUMA);
            vec3 fR = clamp(liR * vec3(1.04, 1.0, 0.9) / max(illR, vec3(1e-4)), vec3(0.5), vec3(2.0));
            c *= mix(vec3(1.0), fR, kS);
        }
    }
    // the picture graded as by day (mood, colour, the lamps' warm white) before any night step: what a lit room at night
    // ends up as (7g3)
    vec3 cLit = c;

    // 4b. heavy sky: blue muted and a little darker (grim even in sunshine); only the blue sky itself, Viewpoint's
    //     clouds and glows unchanged
    if (skyK > 0.001) {
        vec3 c0 = c;
        float Ls = dot(c, LUMA);
        float blueSky = smoothstep(0.02, 0.15, c.b - max(c.r, c.g * 0.9));
        c = mix(c, vec3(Ls) * vec3(0.95, 1.0, 1.08), min(mix(0.6, 1.0, greyDay) * OPTION_OC_MOOD, 1.0) * blueSky * (1.0 - uNight));
        c *= 1.0 - 0.04 * OPTION_OC_MOOD * blueSky;
        c = mix(c0, c, skyK);
    }

    // 4c. a rainy day's sky is grey. In a downpour and a storm Viewpoint keeps its sky of a fair day round the rain
    //     clouds (blue between them, sunlit tops, the sun shining through), and the steps above (saturation, contrast
    //     round 18% grey) would turn the warm light on the clouds beige and the sun's glow into a big white disc. Rain
    //     hangs a veil over the sky: its colour goes, the bright
    //     part (the sun, sunlit tops) is pulled down with a soft knee, and the whole sky moves towards one grey, the light
    //     of the mist on the screen (as the thick fog's, step 1b2), the more the heavier the rain. By day only, with the
    //     sun up (at dawn the eye is open to the dark and the mist's light would lift the black sky; dusk and night keep
    //     their sky), not below ground; the clouds keep their shapes.
    {
        float wetSky = smoothstep(0.15, 0.7, max(rain, 0.8 * storm)) * skyK * (1.0 - smoothstep(0.35, 0.65, uNight))
                     * (dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(0.02, 0.3, normalize(uSunTrue).y) : 1.0) * (1.0 - underP);
        if (wetSky > 0.001) {
            float Ls = dot(c, LUMA);
            float Lk = Ls > 0.45 ? 0.45 + (Ls - 0.45) / (1.0 + 4.0 * (Ls - 0.45)) : Ls;
            // (0.8 of the mist's light keeps the veil a little below Viewpoint's sky: a downpour is grey and dim, not
            //  white)
            float skyLum = dot(max(uSkyLevel, vec3(0.0)), LUMA), veilL = Lk;
            if (skyLum > 0.0 && uExposure > 0.0) { toneFilmic(OC_SKY_EXPOSURE * 0.7 * vec3(skyLum), veilL); veilL *= 0.8; }
            float Lt = mix(Lk, veilL, 0.5);
            vec3 keep = Ls > 1e-5 ? c * (Lt / Ls) : vec3(Lt);
            c = mix(c, mix(vec3(Lt) * vec3(0.97, 0.99, 1.03), keep, 0.15), wetSky);
        }
    }

    // 5. night: only the dark parts blue, bright lamps unchanged
    float dark = 1.0 - smoothstep(0.05, 0.35, dot(c, LUMA));
    float blue = OPTION_OC_NIGHT * uNight * dark * (1.0 - lampLit);   // no night blue in lamp light
    vec3 nightTint = vec3(0.817, 0.923, 1.18) * dot(c, LUMA) / dot(vec3(0.817, 0.923, 1.18), LUMA);
    c = mix(c, nightTint, blue * 0.5);

    // 6. real darkness: Viewpoint adapts its "eye" to the dark and brightens the night. When the eye is adapted
    //    to a brightness below the threshold (cd/m2), we give back part of that darkness: the darker it really is (new moon,
    //    a house without power), the stronger; a full moon gives more light, so it darkens
    //    less. Never darker than ~40% of Viewpoint's picture, so the road and silhouettes stay visible. Bright lamps stay bright.
    if (OPTION_OC_DARKNESS > 0.0 && uAdapted > 0.0) {
        float lg = log(uAdapted) / log(10.0);
        float amount = smoothstep(log(OC_DARK_FLOOR) / log(10.0), -3.5, lg);   // with the moon (eye ~1e-2.5) also a clear darkness
        // by day in a building the eye also adapts to the gloom, but an interior with windows at noon must not sink into black
        // - darkness by day in a building much weaker
        amount *= 1.0 - 0.7 * day * pixIn * (1.0 - underD);                 // underground there is no day
        // full overcast hides stars and moon: the night under clouds is darker (down to -25%)
        float clouds = clamp(uOvercast, 0.0, 1.0) * amount;
        // a little gentler outdoors, full darkness in a building
        float k = (1.0 - OPTION_OC_DARKNESS * amount * mix(0.85, 1.0, pixIn)) * (1.0 - 0.25 * clouds);
        float lamp = smoothstep(0.55, 0.95, dot(c, LUMA));     // lamp = really bright (a white shirt is not a lamp)
        lamp = max(lamp, lampLit);
        // in fog and rain a flashlight lights up the air itself (Viewpoint's scattering) - such a "wall of light"
        // does not get full relief from the darkness, or the yellow fog would hide more than the darkness does
        // (only real fog: in hail and downpours the flashlight gets the full relief). The fog is outdoors: in a building, seen
        // from inside it, there is no fog in front of the light, and with it a flashlight or a lit room next door came out grey
        // and dim in dense fog (as a grey filter over the rooms)
        float fogLamp = ocHaze() * (1.0 - day) * (1.0 - pixIn * inside);
        lamp *= 1.0 - 0.3 * fogLamp;
        // the sky is darkened less (the glow before dawn must show); at dusk the sky stays brighter than the ground; the
        // sky behind a window does not shine like dusk from a dark room
        float sky = skyK * mix(mix(0.9, 0.4, smoothstep(0.3, 0.9, uNight)), 0.0, inside);
        // a lit room at night: part of the darkness remains (deeper blacks, not brighter than at noon)
        c *= mix(mix(k, mix(1.0, 0.8, lampLit), lamp), 1.0, sky);
        // dark things sink into black faster than bright ones (a white fence, the road stay readable): a curve with a fixed
        // point at 0.5 (with a lower one a white shirt glows like a mannequin), stronger the darker it really is
        if (skyK < 0.999) {
            float Lc = dot(c, LUMA);
            // stronger in a building: near windows and doors (light from outside) something is visible, deep in the room almost
            // black - a flashlight is needed
            float Lt = 0.5 * pow(max(Lc, 0.0) / 0.5, 1.0 + (0.3 + 0.3 * pixIn) * OPTION_OC_DARKNESS * amount * (1.0 - 0.65 * lamp));
            // bright but not lamps (a white shirt, skin): a gentle compression above the knee, so the character is not
            // the brightest object of the night
            float knee = 0.0807;
            float Lk2 = Lt > knee ? knee + (Lt - knee) * mix(1.0, 0.3, OPTION_OC_DARKNESS * amount * (1.0 - lamp)) : Lt;
            c *= mix(Lc > 1e-5 ? min(Lk2 / Lc, 1.0) : 1.0, 1.0, skyK);
        }
    }

    // 6a. flashlight light in fog without yellow: scattered in fog it is whitish (water droplets), and the warm lamp colour
    //     stays on lit surfaces only in clear air. Not in a building seen from inside it: no fog there (as in step 6)
    if (lampLit > 0.0 && !isSky) {
        float fogW = ocHaze() * (1.0 - day) * (1.0 - pixIn * inside);
        float Lf = dot(c, LUMA);
        c = mix(c, vec3(Lf) * vec3(0.97, 0.99, 1.02), 0.55 * fogW * lampLit);
    }

    // 6b. night without colour: by moon and starlight the rods see, so colours fade in the brighter parts too
    //     (a white shirt does not glow blue); lamps and the flashlight keep their colour
    if (uAdapted > 0.0 && skyK < 0.999) {
        float scotC = 1.0 - smoothstep(-2.0, 0.5, log(uAdapted) / log(10.0));
        float lampC = max(smoothstep(0.55, 0.95, dot(c, LUMA)), lampLit);
        float Lg = dot(c, LUMA);
        // (0.75: on the player's screen dark tones come out more saturated than in a screenshot; weaker in a building,
        //  where a room with lamps would go grey)
        c = mix(c, vec3(Lg) * vec3(0.97, 0.99, 1.0), mix(0.75, 0.4, pixIn) * scotC * (1.0 - lampC) * (1.0 - skyK));
    }

    // 6c. the weather is felt in a building too, but lightly: in rain and storm a little darker, cooler and less colourful
    //     (grey light from the windows), with snow outside a touch cooler; lamps unchanged
    if (pixIn > 0.01 && !isSky) {
        float wetOut = clamp(max(rain, 0.7 * storm), 0.0, 1.0);
        float snowOut = clamp(max(uSnowStrength, uTWActive * uTWSnow), 0.0, 1.0);
        float keep = 1.0 - 0.6 * lampLit;
        float Lw = dot(c, LUMA);
        c = mix(c, vec3(Lw), 0.12 * wetOut * pixIn * keep);
        c *= mix(vec3(1.0), vec3(0.93, 0.95, 0.98), wetOut * pixIn * keep);
        c *= mix(vec3(1.0), vec3(0.98, 0.99, 1.02), snowOut * pixIn * keep);
    }

    // 7. dark corners: the darkest parts (unlit rooms, deep shade) even darker, at any time of day
    {
        float L2 = dot(c, LUMA);
        float dim = 1.0 - smoothstep(0.0, 0.08, L2);
        // by day in a building weakly (at noon a room corner should be gloomy, not black); underground there is no day.
        // By day outdoors barely: shade lifts the whole sky, and the side of a fence facing the sun would turn into a black
        // silhouette
        c *= 1.0 - OPTION_OC_INDOOR_DARK * 0.45 * dim * (1.0 - day * pixIn * (0.5 + 0.35 * (1.0 - underD)))
            * (1.0 - 0.75 * day * (1.0 - pixIn) * (1.0 - underP));
    }

    // 7a0. by day in a building: the player's screen cuts everything below ~7% brightness, so dark corners at noon would
    //      be black holes without colour - the darkest tones gently raised
    {
        float liftK = day * pixIn * (1.0 - underD);
        if (liftK > 0.0 && !isSky) {
            float Ld = dot(c, LUMA);
            // the curve L*(1 + a*e^(-L/s)) always rises (smallest slope ~0.5 at 0.12), so tones 0.15-0.3 do not merge into
            // one milky grey. We multiply the colour (adding grey gives a lilac veil), from ~0.3 upwards unchanged.
            float Lt = Ld * (1.0 + 3.5 * liftK * exp(-max(Ld, 0.0) / 0.06));
            float gL = Ld > 1e-4 ? Lt / Ld : 1.0;
            // the more it is raised, the less of its own colour: the colour of almost black pixels is the cool sky light
            // from windows and dither, which amplified turns navy and purple
            vec3 cl = c * gL;
            float Ll = dot(cl, LUMA);
            c = vec3(Ll) + (cl - vec3(Ll)) * mix(1.0, 0.35, smoothstep(1.3, 3.0, gL));
            // bounce light in a hall: the darkest things get a touch of warm-neutral light, so dark bodies in a dark hall
            // do not sink into black
            c += 0.035 * vec3(1.0, 0.97, 0.92) * liftK * (1.0 - smoothstep(0.0, 0.08, Ld));
        }
    }

    // 7a. the night does not reach far: darker and darker with distance (except lamps and lit windows), the distance sinks into gloom
    //     (the flashlight's light outdoors is not a lamp here, nor a generator's white lamp light: see flashFar and
    //     whiteFar at the lamp mask)
    float farDark = 0.0;                 // this darkening without the lamps' exemption (the flashlight's floors in 7g)
    if (skyK < 0.999 && OPTION_OC_NIGHT_REACH > 0.0 && uAdapted > 0.0) {
        float scotR = 1.0 - smoothstep(-2.0, 0.5, log(uAdapted) / log(10.0));
        // from 4 m to 35 m: slow at first, most of the fall between ~10 and ~25 m
        float tR = clamp((distEye - 4.0) / 31.0, 0.0, 1.0);
        float f = 1.0 - pow(max(1.0 - pow(tR, 1.837), 0.0), 2.096);
        float lampR = max(smoothstep(0.3, 0.75, dot(c, LUMA)), lampLit) * (1.0 - max(flashFar, whiteFar));
        farDark = 1.2 * OPTION_OC_NIGHT_REACH * scotR * f * (1.0 - skyK);
        c *= 1.0 - farDark * (1.0 - lampR);
    }
    OC_DBG_B(17, farDark / 1.2)
    // 7a1. the towns' glow in the rain at half-light. With mains power True Weathers lights the falling rain and snow with
    //      the towns' glow, and Viewpoint draws that lit air over everything behind it: at 20:00 in a downpour the trees
    //      30 m away are three times as bright in its picture with power as without (35 against 12 of 255), brighter
    //      than the ground at the player's feet. Viewpoint's eye is still a day's at that hour (uNight 0.1, 7a's scotR
    //      0.07, the same with and without power), so 7a does not reach them yet, and the rain's own steps (1c, 3, 4)
    //      take the glow's orange out of the world, as they are meant to, while the sky keeps it: the far trees stood
    //      pale grey, like ghosts, against the dark sky and the orange cloud deck. The far world gets a part of 7a's
    //      darkening for that lit air: only with mains power, in rain and snow, with the sun down (by its height: its
    //      strength is 0.15 at a downpour's noon as well), growing with the air in front (nothing at the feet, all of
    //      it from ~35 m), with 7a's exemption for lamps and lit windows, and fading out as the eye goes dark and 7a
    //      takes over, so the night itself is unchanged. By the distance alone, not by the sky above the pixel as 1b's
    //      limit: the lit cloud deck has a hard edge, and the columns of one tree would take different limits from it.
    if (skyK < 0.999 && uAdapted > 0.0) {
        float fallA = max(rain, clamp(max(uSnowStrength, uTWActive * uTWSnow), 0.0, 1.0));
        float sunDownA = dot(uSunTrue, uSunTrue) > 0.25 ? (1.0 - smoothstep(-0.03, 0.08, uSunTrue.y)) : 0.0;
        float glowAir = 0.4 * clamp(uOcGridPower, 0.0, 1.0) * smoothstep(0.2, 0.6, fallA) * sunDownA
                      * smoothstep(-2.0, 0.5, log(uAdapted) / log(10.0)) * smoothstep(6.0, 36.0, dist)
                      * (1.0 - skyK) * (1.0 - pixIn) * (1.0 - underP);
        float lampA = max(smoothstep(0.3, 0.75, dot(c, LUMA)), lampLit) * (1.0 - max(flashFar, whiteFar));
        c *= 1.0 - glowAir * (1.0 - lampA);
    }
    // the flashlight in fog, rain and snow (flashWet, flashSky: see flashFar at the lamp mask). In Viewpoint's mist its
    // picture with the flashlight on is several times as bright beyond 20 m as with it off - the beam's glow in the air
    // along its 50 m, the ground lit through it - and 7a's darkening, the same on and off, would leave the far ground with
    // the flashlight on far brighter than with it off. The beam-lit outdoors gets 7a's darkening once more, in dense mist twice (the
    // light goes out and back through the wet air, and the denser the mist, the more of the far picture is the beam's glow
    // in the air, not lit ground); the sky in the cone gets the night's full far limit (farMax, what 7a gives the far
    // ground), which takes the beam's bluish streak off the sky. Within ~6 m farDark is below 3 %, so the spot at the feet
    // keeps its light; 7g's floors get the same factor. Not in dense fog, where the fog itself takes
    // the beam's light (step 1b2). A clear night, without mist, stays as it is.
    float flashWetK = 1.0;
    if (flashWet + flashSky > 0.001 && OPTION_OC_NIGHT_REACH > 0.0 && uAdapted > 0.0) {
        float farMax = 1.2 * OPTION_OC_NIGHT_REACH * (1.0 - smoothstep(-2.0, 0.5, log(uAdapted) / log(10.0)));
        float kF = max(1.0 - max(farDark * flashWet, farMax * flashSky), 0.0);
        flashWetK = kF * mix(1.0, kF, smoothstep(0.4, 1.0, uMist));
        c *= flashWetK;
    }
    OC_DBG_G(11, flashWetK)

    // 7a2. underground (sewers, cellars) there is no daylight: the distance sinks into gloom instead of Viewpoint's bright fog
    //      in the colour of the sky, the whole a little darker; lamps stay
    if (under > 0.0) {
        float fU = smoothstep(6.0, 30.0, distEye);
        // what is two floors up is the surface world seen from below (Viewpoint draws it above the sewers:
        // asphalt, planks, grass) - in a tunnel it must be a dark ceiling
        // (the tunnel lamps do not exempt it, or a lit sewer would leave a bright street above it)
        // the floor above counts only when it is not a room (the ceiling of a morgue above a cellar stays)
        // only downward-facing surfaces (normal from position derivatives): the top edge of a wall lies exactly on the
        // boundary between floors and gave a dotted line
        // normal from the neighbours' depth - for each axis the side with the smaller step (screen derivatives at slab edges
        // gave flickering dots); the world two floors up is ceiling entirely, blades of grass included
        vec3 pU = scenePos(vUv, z);
        vec2 pxU = 1.0 / uResolution;
        float zl = texture(uDepth, vUv - vec2(pxU.x, 0.0)).r, zr = texture(uDepth, vUv + vec2(pxU.x, 0.0)).r;
        float zd = texture(uDepth, vUv - vec2(0.0, pxU.y)).r, zt = texture(uDepth, vUv + vec2(0.0, pxU.y)).r;
        vec3 ax = abs(zr - z) < abs(z - zl) ? scenePos(vUv + vec2(pxU.x, 0.0), zr) - pU : pU - scenePos(vUv - vec2(pxU.x, 0.0), zl);
        vec3 ay = abs(zt - z) < abs(z - zd) ? scenePos(vUv + vec2(0.0, pxU.y), zt) - pU : pU - scenePos(vUv - vec2(0.0, pxU.y), zd);
        vec3 nU = normalize(cross(ax, ay));
        vec4 eU = gInv * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
        if (dot(nU, eU.xyz / eU.w - pU) < 0.0) nU = -nU;
        float hU = (pU.y + uSceneOrigin.y + 0.3) / LEVEL_H;
        // edge of a ceiling slab: the pixel hits the slab one moment and the bright wall behind it the next (TAA camera
        // jitter) and blinks; it is enough that a neighbour 2 px away is ceiling
        float hMax = hU;
        for (int i = 0; i < 4; i++) {
            vec2 q = vUv + (i == 0 ? vec2(2.0 * pxU.x, 0.0) : i == 1 ? vec2(-2.0 * pxU.x, 0.0) : i == 2 ? vec2(0.0, 2.0 * pxU.y) : vec2(0.0, -2.0 * pxU.y));
            float zq = texture(uDepth, q).r;
            if (zq < 1.0) hMax = max(hMax, (scenePos(q, zq).y + uSceneOrigin.y + 0.3) / LEVEL_H);
        }
        bool overhead = z < 1.0 && (hMax >= float(lvHere) + 1.9
                     || (nU.y < -0.6 && hU >= float(lvHere) + 0.9 && planIndoor(pU) < 0.5));
        if (overhead) fU = 1.0;
        // far away only really bright points count (lamps), not grey fog and not the relief of a lit sewer
        float Lu = dot(c, LUMA);
        // ceiling: less colour and compressed bright specks (grass seen from below)
        if (overhead) c = mix(c, vec3(Lu), 0.6 * under) / (1.0 + 3.0 * Lu * under);
        float lampU = overhead ? 0.0 : max(max(smoothstep(0.55, 0.95, Lu) * (1.0 - fU), smoothstep(0.85, 1.0, Lu) * fU),
                                           lampLit * (1.0 - fU));
        c *= 1.0 - under * (overhead ? 0.85 : (0.25 + 0.7 * fU) * (1.0 - wellR)) * (1.0 - lampU);   // ceiling: a trace of texture remains
    }
    // a cellar seen from the surface gets the same "a little darker", so the picture does not change once the player is down
    if (underD > under) {
        float Lb = dot(c, LUMA);
        c *= 1.0 - (underD - under) * 0.25 * (1.0 - max(smoothstep(0.55, 0.95, Lb), lampLit));
    }

    // 7b. eyes in the dark (when Viewpoint's eye is adapted to the gloom): at night we do not see black, just fewer
    //     details. The darkest parts: no colour (rods do not see it), less contrast and a touch of softness
    //     (many rods per nerve), black raised to "eigengrau" and a shifting, coloured eye noise; the centre of
    //     vision weaker than the periphery (the centre has cones, not rods). Shapes and movement can be sensed, detail goes.
    if (OPTION_OC_NIGHT_EYE > 0.0 && uAdapted > 0.0) {
        float scot = 1.0 - smoothstep(-2.0, 0.5, log(uAdapted) / log(10.0));
        float Ld = dot(c, LUMA);
        float m = OPTION_OC_NIGHT_EYE * scot * (1.0 - smoothstep(0.03, 0.22, Ld)) * (isSky ? 0.25 : 1.0)   // stars stay sharp
                * (1.0 - lampLit);                                           // in a lit room the eye sees with cones
        if (m > 0.001) {
            vec2 px = 1.0 / uResolution;
            vec3 soft = 0.25 * (texture(uColor, vUv + vec2(px.x, px.y) * 1.5).rgb + texture(uColor, vUv + vec2(-px.x, px.y) * 1.5).rgb
                              + texture(uColor, vUv + vec2(px.x, -px.y) * 1.5).rgb + texture(uColor, vUv - px * 1.5).rgb);
            float Ls = dot(soft, LUMA) * Ld / max(dot(src.rgb, LUMA), 1e-4);   // neighbours' brightness on the corrected scale
            float Lm = Ld;                                                    // no softness: a blur makes blotches on the ceiling
            vec3 grey = vec3(Lm) * vec3(0.92, 0.98, 1.1);                     // no colour, slightly cool
            c = mix(c, grey, 0.75 * m);
            c += vec3(0.006, 0.006, 0.007) * m * (isSky ? 1.0 : 0.6);          // eigengrau: black is never black
            vec2 q2 = vUv - 0.5; q2.x *= uResolution.x / max(uResolution.y, 1.0);
            float centre = 1.0 - smoothstep(0.05, 0.4, length(q2));
            c *= 1.0 - 0.18 * m * centre;                                     // centre of vision weaker
            ivec2 cell = ivec2(gl_FragCoord.xy / 1.5);
            int tt = int(floor(uTime * 24.0));
            vec3 n = vec3(pixelNoise(cell, tt, 1), pixelNoise(cell, tt, 2), pixelNoise(cell, tt, 3)) - 0.5;
            float nl = pixelNoise(cell, tt, 4) - 0.5;
            // eye noise only in strong moments
            c += (vec3(nl) * 0.7 + n * 0.5) * 0.03 * m * (1.0 + 0.6 * centre) * stress;
        }
    }

    // 7b3. dusk: right after sunset the sky above the horizon still glows (afterglow), more on the sun side -
    //      Viewpoint's sky there is a navy darker than the ground lit by the dusk
    if (isSky && abs(determinant(uPlainViewProjection)) > 1e-12) {
        // (down to ~-10 deg of sun; soon after sunset Viewpoint's sky is black, darker than the ground)
        // (by the true sun: uSkySun is the moon from -6 deg, and the glow would follow the moon)
        float civil = (1.0 - smoothstep(0.0, 0.06, uSunTrue.y)) * smoothstep(-0.2, -0.04, uSunTrue.y);
        if (civil > 0.0) {
            vec3 rayT = viewRay(vUv);
            float side = 0.5 + 0.5 * dot(normalize(rayT.xz + vec2(1e-5)), normalize(uSunTrue.xz + vec2(1e-5)));
            float band = exp(-abs(rayT.y) * 4.0);                       // (fades below the horizon too - view from high up)
            // (warm on both sides, or the side away from the sun is a white-blue band over the horizon)
            c += mix(vec3(0.14, 0.12, 0.11), vec3(0.22, 0.15, 0.10), side) * band * civil
               * (1.0 - 0.7 * clamp(uOvercast, 0.0, 1.0)) * (1.0 - rain);
        }
    }

    vec3 mwAdd = vec3(0.0), mwScr = vec3(0.0);   // the Milky Way as added here and as it should reach the screen (step 10)
    float skyT = 1.0, skyStarsK = 0.0;           // how clear the sky is in front of the stars (oc_sky); night sky strength
    // 7c. night sky: the Milky Way and dense stars (after the apocalypse there are no city lights); hides behind clouds,
    //     in rain, fog and at dusk
    if (isSky && OPTION_OC_STARS > 0.0 && uAdapted > 0.0 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        float scotS = skyL > 0.0 ? 1.0 - smoothstep(0.2, 0.45, skyL) : 1.0 - smoothstep(-2.5, 0.0, log(uAdapted) / log(10.0));
        // Viewpoint's cloud cover in autumn stays ~0.4 even in fair weather (cumulus with gaps), so the whole sky
        // fades out only at full overcast; in rain and under full True Weathers cloud there are no stars at all
        // (Viewpoint's sky lags behind TW weather)
        float clear = (1.0 - smoothstep(0.5, 0.9, uOvercast)) * (1.0 - smoothstep(0.1, 0.35, rain)) * (1.0 - ocHaze())
                    * (1.0 - smoothstep(0.6, 0.9, uTWActive * uTWCloud));
        // single clouds of Viewpoint's sky: at night a cloud is darker than the clear sky beside it at the same height
        // (oc_sky compares them at a quarter resolution). The stars and the band fade with how much the cloud covers,
        // smoothed over ~20 px: one mask for the band's glow, its grain and the stars, so no sharp wedge with stars left
        // on it. A cloud much brighter than the clear sky (lit from below) hides them too.
        vec2 to = 1.5 / vec2(textureSize(uOcSky, 0));
        vec4 sk = texture(uOcSky, vUv);
        vec2 m = sk.ba + texture(uOcSky, vUv + to).ba + texture(uOcSky, vUv - to).ba
               + texture(uOcSky, vUv + vec2(to.x, -to.y)).ba + texture(uOcSky, vUv + vec2(-to.x, to.y)).ba;
        float ratio = m.y > 0.02 ? m.x / m.y : 1.0;
        // (a small cloud of Viewpoint's night sky is 0.4-0.5 of the clear sky beside it here and takes about a
        //  quarter of the sky's brightness in Viewpoint's picture: with the band gone from 0.35-0.85 it lost four
        //  fifths of the Milky Way we add round it and stood out as a black blotch, 0.08-0.22 of the sky beside it
        //  where Viewpoint has 0.72-0.75; from 0.2-0.7 it still came out at 0.41-0.47. Now it keeps about 0.7 of
        //  the band; a cloud at a tenth of the sky hides everything)
        skyT = smoothstep(0.1, 0.6, ratio) * (1.0 - smoothstep(1.5, 2.5, ratio));
        // (none below ground)
        float k = OPTION_OC_STARS * scotS * clear * skyT * (1.0 - under);
        skyStarsK = OPTION_OC_STARS * scotS * clear * (1.0 - under);
        OC_DBG_B(5, skyT) OC_DBG_G(6, skyStarsK)
        if (k > 0.001) {
            vec2 px = 1.0 / uResolution;
            vec3 n1 = texture(uColor, vUv + vec2(px.x * 2.0, 0.0)).rgb, n2 = texture(uColor, vUv - vec2(px.x * 2.0, 0.0)).rgb;
            vec3 n3 = texture(uColor, vUv + vec2(0.0, px.y * 2.0)).rgb, n4 = texture(uColor, vUv - vec2(0.0, px.y * 2.0)).rgb;
            vec3 around = 0.25 * (n1 + n2 + n3 + n4);
            vec3 brightest = max(max(n1, n2), max(n3, n4));
            k *= 1.0 - smoothstep(0.08, 0.25, dot(around, LUMA));      // not on clouds and afterglow
            OC_DBG_B(6, k)
            vec3 ray = viewRay(vUv);
            vec3 e = transpose(uStarFrame) * ray;                     // as in Viewpoint: the star sky
            float horizon = smoothstep(-0.02, 0.2, ray.y);
            // air near the horizon dims the band like starlight (0.25 magnitude per air mass, Kasten-Young air mass):
            // at 15 deg about half of the zenith, at 5 deg a fifth - the bright core low in the south stays, it does not
            // stand on the horizon as a column cut off at the bottom; right at the horizon none
            float altD = degrees(asin(clamp(ray.y, 0.0, 1.0)));
            float airMass = 1.0 / (max(ray.y, 0.0) + 0.50572 * pow(altD + 6.07995, -1.6364));
            float extinction = pow(10.0, -0.1 * (airMass - 1.0)) * smoothstep(0.0, 0.05, ray.y);
            if (dot(e, e) > 0.25) {
                float grain = starDust(normalize(e), sk.g, length(fwidth(ray))) * (0.35 + 0.65 * sk.g);
                mwAdd = MW_TINT * grain * 0.25 * k * extinction;
                c += mwAdd;
                mwScr = MW_TINT * (grain * MW_GRAIN_SCREEN + sk.r * MW_GLOW_SCREEN) * k * extinction;
            }
            // the brightest catalogue stars after TAA (steady when the camera moves); fainter ones are drawn by Viewpoint - those
            // a little clearer: a point brighter than its surroundings gets more sparkle
            if (dot(e, e) > 0.25) c += brightStars(normalize(e), length(fwidth(ray))) * k * smoothstep(-0.01, 0.12, ray.y);
            // only a point brighter than every neighbour (a star); the sky right next to a dark tree is brighter
            // only on the tree's side, so with the neighbours' mean trees on the horizon would get a white outline
            c += max(src.rgb - brightest, 0.0) * 2.5 * k * horizon * (1.0 - smoothstep(0.1, 0.4, skyEdgeHere(vUv)));
        }
    }

    // 7c2. Viewpoint draws stars through clouds in rain and under full True Weathers cloud too (its sky
    //      lags behind TW weather): a point brighter than each of its 4 neighbours (2 px) is dimmed to their level - stars
    //      disappear, vertical rain streaks (the neighbour above and below also bright) stay
    if (isSky) {
        float overcastK = max(max(smoothstep(0.1, 0.4, rain), smoothstep(0.6, 0.9, uTWActive * uTWCloud)),
                              smoothstep(0.6, 0.95, uOvercast)) * smoothstep(0.3, 0.7, uNight);
        // ...and on a single cloud of Viewpoint's sky as much as the cloud covers (the same mask as the band in 7c):
        // stars that stayed on a cloud in front of the Milky Way gave its edge away
        overcastK = max(overcastK, (1.0 - skyT) * min(skyStarsK, 1.0));
        if (overcastK > 0.001) {
            vec2 px2 = 2.0 / uResolution;
            float Lb = max(max(dot(texture(uColor, vUv + vec2(px2.x, 0.0)).rgb, LUMA), dot(texture(uColor, vUv - vec2(px2.x, 0.0)).rgb, LUMA)),
                           max(dot(texture(uColor, vUv + vec2(0.0, px2.y)).rgb, LUMA), dot(texture(uColor, vUv - vec2(0.0, px2.y)).rgb, LUMA)));
            float Ls = dot(max(src.rgb, 0.0), LUMA);
            if (Ls > Lb * 1.05) c *= mix(1.0, Lb * 1.05 / Ls, overcastK);
        }
    }

    // 7e. lightning: for a fraction of a second the world in cold, white light from the sky - outdoors all the way to the
    //     horizon (trees and roofs black against a lit sky, clouds brighten from inside), in a building only what is seen
    //     through a window and a touch of light reflected inside. The light depends on surface colour (albedo buffer), so a
    //     white wall flashes more than dark grass; Viewpoint's far world (no albedo) stays a silhouette.
    {
        // Viewpoint's lightning (the flash its clouds light up with) and True Weathers' when it runs: the larger, so one
        // strike seen by both flashes once
        float flash = clamp(max(uTWActive * uTWFlash, uOcWeather.w), 0.0, 1.5) * OPTION_OC_LIGHTNING;
        if (flash > 0.001) {
            vec3 fc = vec3(0.78, 0.84, 1.0);
            if (isSky) {
                // the sky flashes the most - by night; the day sky is already bright, and the night's flash would burn it
                // to white: with the sun over ~11 degrees up a quarter of it, the full flash once the sun is down (by the
                // sun's height: in a storm uNight stays low well into the evening). A soft shoulder above 0.8, channel by
                // channel, then lifts the brightest parts towards white without clipping them (the night's sky still
                // turns nearly white); never darker than before the flash.
                float sunUpF = dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(0.0, 0.2, uSunTrue.y) : 0.0;
                // The whole sky flashes alike: lightning comes only with a thunderstorm, under an overcast sky, and a
                // weight by each pixel's saturation would take Viewpoint's orange storm clouds at night for clear sky.
                vec3 skyF = c + fc * flash * 1.05 * mix(1.0, 0.25, sunUpF);
                skyF = mix(skyF, 0.8 + 0.2 * (1.0 - exp((0.8 - skyF) / 0.2)), step(0.8, skyF));
                c = max(c, skyF);
            } else {
                vec3 alF = texture(uAlbedo, vUv).rgb;
                alF = mix(alF, vec3(dot(alF, LUMA)), 0.35);                 // colours pale in the flash
                float open = mix(1.0, 0.12, pixIn);                         // inside only the reflection through windows
                float reach = 1.0 - 0.5 * smoothstep(60.0, 300.0, dist);    // weaker far away (rain in between)
                // volume: light from the sky from one side (a different direction with each flash) - without it everything
                // brightened evenly, like a flat illustration. Normal from the neighbours' depth (the side with the smaller step).
                float shadeF = 0.6;
                if (z < 1.0) {
                    vec2 pxF = 1.0 / uResolution;
                    vec3 pF = scenePos(vUv, z);
                    float zl = texture(uDepth, vUv - vec2(pxF.x, 0.0)).r, zr = texture(uDepth, vUv + vec2(pxF.x, 0.0)).r;
                    float zd = texture(uDepth, vUv - vec2(0.0, pxF.y)).r, zt = texture(uDepth, vUv + vec2(0.0, pxF.y)).r;
                    vec3 ax = abs(zr - z) < abs(z - zl) ? scenePos(vUv + vec2(pxF.x, 0.0), zr) - pF : pF - scenePos(vUv - vec2(pxF.x, 0.0), zl);
                    vec3 ay = abs(zt - z) < abs(z - zd) ? scenePos(vUv + vec2(0.0, pxF.y), zt) - pF : pF - scenePos(vUv - vec2(0.0, pxF.y), zd);
                    vec3 nF = normalize(cross(ax, ay));
                    vec4 eF = gInv * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
                    if (dot(nF, eF.xyz / eF.w - pF) < 0.0) nF = -nF;
                    float az = fract(sin(floor(uTime * 0.5) * 12.9898) * 43758.5453) * 6.2831853;
                    vec3 L = normalize(vec3(cos(az), 1.3, sin(az)));
                    shadeF = 0.08 + 0.92 * max(dot(nF, L), 0.0);                    // hard: the side away from the flash is dark
                }
                vec3 addF = alF * fc * 0.45 * flash * open * reach * shadeF;
                c += addF;
                cLit += addF;                                               // (a lit room too, 7g3)
            }
        }
    }

    // 7d. colour in the gloom and no purple (at the end, after the night and cool tints that added blue):
    //     dark parts must not be strongly saturated (Viewpoint's dusk tinted the road ultramarine), and pure
    //     purple/magenta (red and blue above green) goes to grey - skin and fences do not turn pink
    {
        float Lk = dot(c, LUMA);
        float lampK = max(smoothstep(0.55, 0.95, Lk), lampLit);
        float mxk = max(c.r, max(c.g, c.b)), mnk = min(c.r, min(c.g, c.b));
        float satk = (mxk - mnk) / max(mxk, 1e-4);
        // by day dark colours stay colours (the red wall of a barn in shade must not be black-grey)
        float satMax = mix(mix(0.3, 0.6, day), 1.0, max(smoothstep(0.06, 0.3, Lk), lampK));
        // outside full day, blue in the midtones too (Viewpoint's dusk tints shirts and roads blue)
        float blueK = smoothstep(0.02, 0.12, c.b - max(c.r, c.g)) * (1.0 - day) * (1.0 - lampK);
        satMax = mix(satMax, min(satMax, 0.3), blueK);
        // in flashlight light at night colours do not turn sour (yellow grass, lime bushes)
        // (the player's screen boosts the saturation of dark tones; in a room with lamps the limit is higher, or wood goes grey)
        satMax = mix(satMax, min(satMax, mix(0.45, 0.68, pixIn)), lampK * (1.0 - day));
        if (satk > satMax) c = vec3(Lk) + (c - vec3(Lk)) * (satMax / satk);
        c.g += max(min(c.r, c.b) - c.g, 0.0);
        // snow (bright, weakly saturated surfaces in snowfall) without lilac blue: blue at most
        // 1.3 x red
        if (!isSky) {
            float snowK = clamp(max(uSnowStrength, uTWActive * uTWSnow), 0.0, 1.0) * smoothstep(0.12, 0.35, dot(c, LUMA));
            c.b = mix(c.b, min(c.b, max(c.r, c.g) * 1.3), snowK);
        }
        // sky with a low sun: gaps between clouds go lilac pink (red above green, blue almost as green). The pink goes to
        // salmon orange: blue down to 0.8 of green, red at most 1.25 x the rest, so the warmth stays; orange and gold
        // (blue clearly below green) unchanged. (Raising green gives a dirty olive; red cut down to green turns a
        // sunset olive yellow.)
        if (isSky) {
            // (only where red dominates - ordinary blue sky, blue above green, unchanged)
            float pink = smoothstep(0.82, 0.97, c.b / max(c.g, 1e-4)) * smoothstep(1.0, 1.12, c.r / max(max(c.g, c.b), 1e-4));
            c.b = mix(c.b, min(c.b, c.g * 0.8), 0.85 * pink);
            c.r = mix(c.r, min(c.r, max(c.g, c.b) * 1.25), 0.85 * pink);
        }
    }

    // 7f. drops on the lens in the rain (outdoors), each different: different sizes, some hang and only tremble, some
    //     run down after a moment - slowly or fast, leaving a thin wet trail. A drop is a small lens: the image in it is
    //     inverted and shifted (with this pixel's colour correction), an uneven edge darker at the bottom, a small glint.
    //     When drops overlap they merge into one (in every pixel only the nearest drop is drawn, so
    //     overlapping circles form one bigger patch of water, not two lenses on top of each other).
    //     Not with frame generation on: in the generated frames they would slide with the world. The Java part then draws
    //     the same drops over the copy without the HUD (FrameGenOverlayLogic); keep the two in step.
    //     Under a roof outdoors (a porch, a gazebo: not a room, so not "inside") the lens stays dry: Viewpoint's eye
    //     openness is 1 under open sky, 0.8 under a roof, 0.5 in a room (0 or less: not known yet, the lens counts as
    //     open). Water only: True Weathers' storm strength also runs in snow (a blizzard is a storm). Its part counts only
    //     by the share of rain in True Weathers' precipitation, so a thunderstorm keeps its drops, wet snow gets fewer and
    //     dry snow none.
    float lensOpen = uEyeSky > 0.0 ? smoothstep(0.82, 0.95, uEyeSky) : 1.0;
    float wetShare = uTWRain / max(uTWRain + uTWSnow, 1e-3);
    float lensRain = clamp(max(uRainStrength, uTWActive * max(uTWRain, uTWStorm * wetShare)), 0.0, 1.0);
    if (OPTION_OC_LENS_DROPS > 0.0 && lensRain > 0.05 && inside < 0.5 && lensOpen > 0.5 && uOcFrameGen.x < 0.5) {
        const float CELL = 110.0;
        vec2 fp = gl_FragCoord.xy;
        vec2 cid = floor(fp / CELL);
        float scale = uResolution.y / 1440.0;
        vec3 ratio = c / max(src.rgb, vec3(1e-3));                         // colour correction at this spot
        float bestD = 1.0, bestFade = 0.0, bestR = 1.0;
        vec2 bestDv = vec2(0.0);
        float trailA = 0.0, trailDx = 0.0;
        for (int oy = 0; oy <= 4; oy++)                                   // drops from higher cells could have run down to here
            for (int ox = -1; ox <= 1; ox++) {
                ivec2 id = ivec2(cid) + ivec2(ox, oy);
                float life = mix(5.0, 12.0, pixelNoise(id, 0, 20));
                float tt = uTime / life + pixelNoise(id, 0, 21);
                int gen = int(floor(tt));
                float age = fract(tt);
                if (pixelNoise(id, gen, 22) > lensRain * (1.0 - inside) * 0.7 * OPTION_OC_LENS_DROPS * lensOpen) continue;
                vec2 start = (vec2(id) + 0.15 + 0.7 * vec2(pixelNoise(id, gen, 23), pixelNoise(id, gen, 24))) * CELL;
                float r = mix(4.0, 16.0, pow(pixelNoise(id, gen, 26), 1.5)) * scale;
                // behaviour: how long it hangs (0-80% of its life), then runs down at a speed from 0 to ~4 cells, heavier ones faster
                float stick = 0.8 * pixelNoise(id, gen, 28);
                float speed = pixelNoise(id, gen, 25);
                speed = speed * speed * 4.0 * CELL * (0.6 + 0.6 * r / (16.0 * scale));
                float run = max(age - stick, 0.0) / max(1.0 - stick, 0.05);
                float fall = speed * run * run;
                float wob = sin(age * 23.0 + pixelNoise(id, gen, 29) * 6.28) * min(fall, 6.0) * 0.4;   // runs down in a zigzag
                vec2 ctr = start + vec2(wob, -fall);
                float fade = smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.8, 1.0, age));
                // wet trail behind a running drop: a thin strip from the start point to the drop (the strongest wins)
                if (fall > r) {
                    float w = 0.35 * r;
                    float along = clamp((fp.y - ctr.y) / max(start.y - ctr.y, 1e-3), 0.0, 1.0);
                    float dx = fp.x - mix(ctr.x, start.x, along);
                    if (fp.y > ctr.y && fp.y < start.y && abs(dx) < w) {
                        float a = 0.35 * fade * (1.0 - along) * (1.0 - abs(dx) / w);
                        if (a > trailA) { trailA = a; trailDx = dx; }
                    }
                }
                vec2 dv = (fp - ctr) / r;
                dv.y *= 0.85;
                float ang = atan(dv.y, dv.x), seed = pixelNoise(id, gen, 27) * 6.2831853;
                float d2 = dot(dv, dv) * (1.0 + 0.16 * sin(ang * 3.0 + seed) + 0.08 * sin(ang * 5.0 - seed));
                if (d2 < bestD) { bestD = d2; bestDv = dv; bestR = r; bestFade = fade; }
            }
        if (trailA > 0.0) {
            vec3 trail = OC_SRC_NEAR(texture(uColor, vUv + vec2(trailDx * 1.5, 0.0) / uResolution).rgb) * ratio;
            c = mix(c, trail * 0.96, trailA);
        }
        if (bestD < 1.0) {
            vec3 seen = OC_SRC_NEAR(texture(uColor, vUv - bestDv * bestR * 5.0 / uResolution).rgb) * ratio;
            seen *= mix(1.0, 0.72, smoothstep(0.5, 1.0, bestD) * (1.0 - smoothstep(-0.6, 0.2, bestDv.y)));   // darker bottom
            seen += vec3(0.08) * (1.0 - smoothstep(0.0, 0.18, length(bestDv - vec2(-0.3, 0.45))));            // glint
            c = mix(c, seen, 0.75 * bestFade);
        }
    }

    // 7g. floor of the night (and of shade by day) outdoors - at the end, after all the night steps.
    //      The night steps multiply together, and at new moon little of Viewpoint's picture would remain: the world and the
    //      light of windows would vanish into black, against the premise of step 6 that it is never darker than ~40%. So
    //      this is a hard floor outdoors at night. Bright points (windows, lamps, street lamps) stay almost undarkened and
    //      in Viewpoint's colour, smoothly with brightness, without a threshold that would flicker.
    if (!isSky) {
        float nightK = (1.0 - day) * (1.0 - pixIn) * (1.0 - underP);
        float Lsrc = dot(max(src.rgb, 0.0), LUMA), Lnow = dot(c, LUMA);
#ifdef OC_NIGHT2
        // (OC_NIGHT2: the local share of the pixel's light; what the sky lights still counts by its own brightness in
        //  Viewpoint's picture, as below, so a night without lamps keeps its floors)
        float bright = max(lampLit, smoothstep(0.1, 0.45, Lsrc * (1.0 - lampLit)) * (1.0 - outFromIn));
#else
        float bright = smoothstep(0.1, 0.45, Lsrc);                       // light in Viewpoint's picture
        // (seen from a dark room the whole outdoors is bright in Viewpoint's picture, its eye being adapted to the room:
        //  there only lamp light counts as a bright point, see outFromIn at the lamp mask)
        bright *= mix(1.0, lampLit, outFromIn);
#endif
        // without the moon (Viewpoint's eye ~1e-4.4; with the moon ~1e-3.3) the night has its own floor (see the design of
        // the night below). "Without the moon" from the moon in the sky (phase brightness x height above the horizon x
        // clouds) with a dark sky, not from Viewpoint's eye, which changes with the camera pitch and lags at dusk
        // (from the moon in the sky when it is known: a quarter moon that is up is a moonlit night, a crescent gives a little,
        //  a moon below the horizon none, whatever the phase)
        float moonless = ocMoonless(moonGeo, skyL);
        // radius of the sight round the character in total darkness (option; moonless and no mains power, not rain under a
        // moon and not a town with power, away from its lamps; in OC_NIGHT2 2 a town with power too, below)
#ifdef OC_NIGHT2_EYE
        // (OC_NIGHT2 2: one moonless night with mains power and without it - the same sight round the character and the
        //  same far dark; what the lamps light is theirs by its share of the light, lampLit)
        float sightW = moonless;
#else
        float sightW = moonless * (1.0 - clamp(uOcGridPower, 0.0, 1.0));
#endif
        float darkSight = mix(1.0, float(OPTION_OC_DARK_SIGHT) * LOOK_SIGHT_K, sightW);
        // in rain the moon is not visible, but Viewpoint's eye stays as with the moon, so rain counts as a moonless night
        // (fully only for the near ground: the full floor everywhere gives a grey soup without black, and half of it
        // everywhere a black near ground; from ~10 m to ~30 m the weight falls to half)
        // snow the same: falling snow under clouds, the moon is not visible
        float fall = max(rain, clamp(max(uSnowStrength, uTWActive * uTWSnow), 0.0, 1.0));
        float moonlessSky = moonless;     // the moon in the sky alone, before rain and snow count as moonless
        moonless = max(moonless, smoothstep(0.2, 0.6, fall) * mix(1.0, 0.5, smoothstep(10.0, 30.0, distEye)));
        // floor for the near ground; the distance (from ~8 m) may go lower, to half the floor at ~40 m, otherwise the floor
        // would cancel "the night does not reach far" (7a) and the distance would come out brighter than the near ground.
        // Bright points (windows, lamps) unchanged.
        // Design of the night: without the moon (wilderness, a town without power) almost total darkness - only a small
        // radius round the character is visible and barely outlines further away, so you can walk and see a wall, but
        // fighting and looting are almost impossible; with the moon it is light, but dim. Distances are measured from the
        // character, horizontally (a wall right next to it visible over its full height); without the player's position
        // (without this mod's Java part) from the camera.
        // With the moon 0.95 near the character (up to ~3 m) and 0.6 further, times the moon in the sky (moonK below).
        // Without the moon and with mains power 0.4 near the character, 0.12 beyond ~8 m (faint outlines); without power
        // the circle round the feet (below). (OC_NIGHT2 2: a moonless night with mains power gets the circle round the
        // feet and the option's sight radius as well, like one without power)
        // In rain and snow (they count as a moonless night) 0.8 near the character under the moon: Viewpoint's eye stays as
        // with the moon. Not when the sky itself is moonless (moonlessSky): there rain and snow keep the moonless night's
        // own floor (floorDry below), so such a night is not brighter than a clear one (step 6: the night under clouds is
        // darker).
        bool hasP = uOcPlayer.w > 0.5 && z < 1.0;
        float distP = hasP ? length((scenePos(vUv, z) - uOcPlayer.xyz).xz) : dist;
        // (3-8 m: in first person a smaller radius covers barely the ground under the feet)
        // (Cat's Eyes: Viewpoint handles this trait itself and brightens its picture at night; our floors follow its picture,
        //  so there is no separate boost, which would make the night with the trait brighter than in Viewpoint)
        // (the rules measured from the character end with the night: "night" in this step is only the sun's strength,
        //  still 0 at dawn and dusk, and "moonless" holds all day at new moon. So from first light until the sun was up,
        //  and again after sunset, the ground round the character kept the night's near floor (0.7 of Viewpoint's picture
        //  round the feet at new moon, 0.95 within ~3 m under the moon) and at new moon everything beyond the sight radius
        //  stayed 30-50 % darker, while the picture was already as bright as a dull day: a lit circle with a rim that
        //  moved with the player, plain to see from a moving car, like a spotlight from above. nightEnd is 1 in the
        //  night itself, where nothing changes; at dawn the far dark goes and the night's floor, near part and all,
        //  turns into the even floor OC_NIGHT_END_FLOOR (floorEnd below), which the brightening picture then passes)
        float nightEnd = smoothstep(OC_NIGHT_END_LO, OC_NIGHT_END_HI, uNight);
        float nearR = 1.0 - (hasP ? smoothstep(3.0, 8.0, distP) : smoothstep(2.5, 7.0, distP));
        // how much the moon in the sky lights the ground beyond the near ground: Viewpoint's eye brings every moonlit night
        // to about the same brightness, so a floor that only followed its picture would make a first quarter as bright as a
        // full moon. By the moon in the sky (lit share x height x clouds): full 1, gibbous ~0.8, quarter ~0.43, a crescent
        // ~0.3 (it meets the moonless floor); near the character (up to ~3 m) unchanged.
        float moonK = moonGeo >= 0.0 ? 0.3 + 0.7 * pow(clamp((moonGeo - 0.2) / 0.8, 0.0, 1.0), 1.8) : 1.0;
        float floorMoon = mix(0.6 * moonK, 0.95, nearR) * mix(1.0, 0.55, smoothstep(8.0, 40.0, distEye));
        float nearD = 1.0 - (hasP ? smoothstep(3.0 * darkSight, 8.0 * darkSight, distP) : smoothstep(2.5 * darkSight, 7.0 * darkSight, distP));
        // the sight radius itself (moonless, no power, with the player's position): the game's contrast is applied at the
        // end of this pass (Viewpoint 0.1.7), so the screen gets this floor as it is, and a flat low floor would leave no
        // feet and no ground. A small circle fades from the feet: its middle (LOOK_CIRCLE of Viewpoint's own picture)
        // reaches LOOK_CIRCLE_IN from the feet, its edge is the night's floor at 8 m x darkSight. The middle and the fade
        // are set per look (lib/oc_look.glsl): Default and Silent County take 0.7 up to 1 m and fade evenly in the steps the
        // eye sees (log brightness, LOOK_SOFT), so the ground a step or two ahead is seen while walking and the screen's
        // black does not cut the fade off in a rim. Kinder Nights and Blackout keep the even fade in brightness from 0.5 m.
        float nearS = hasP ? 1.0 - smoothstep(LOOK_CIRCLE_IN, 8.0 * darkSight, distP) : nearD;
        float edgeS = 0.12 * LOOK_FLOOR_K;
        float circleS = mix(mix(edgeS, LOOK_CIRCLE_K, nearS), edgeS * pow(max(LOOK_CIRCLE_K / edgeS, 1.0), nearS), LOOK_SOFT);
        float floorDry = mix(mix(edgeS, 0.4, nearD), circleS, sightW);
        float floorDark = mix(floorDry, mix(0.12 * LOOK_FLOOR_K, 0.8, nearD), smoothstep(0.2, 0.6, fall) * (1.0 - moonlessSky));
        // the player's flashlight on far surfaces of a moonless night: the bright-point rule above sees picture brightness, so
        // a beam still clearly above the night's background would fall to the floor for the dark, below screen black, and the
        // beam would seem to end at ~8 m. Only ahead of the camera (the beam follows the view) and only while a flashlight
        // is on: without one the picture does not change.
        // Only within the beam's reach: Viewpoint's beam ends at ~13-15 m. The light ratio alone would also pass far trees
        // and houses that Viewpoint's adapted eye shows on a moonless night, and the horizon ahead would come up grey.
        // The beam's floor follows the beam's share of the pixel's light. Viewpoint draws a real flashlight's pattern - a
        // bright hotspot, a darker ring, an outer ring and a soft edge. Of light lightRatio times the night background,
        // 1 - 1/lightRatio is the flashlight's: that part keeps the beam's floor, the rest the night's. The darker ring keeps
        // the share of its own light (at 1.5x the night ~0.36 against the night's 0.12, no wedge), and past the spot the
        // floor falls as Viewpoint's light falls, without a band or a cut.
        // The edge of the spot: a faint spill (beamS) from the light on the ~0.6 m ring round the pixel (lamp mask above):
        // just outside the spot up to ~0.3 of the beam's floor (~0.37 of Viewpoint against the night's 0.12), nothing half a
        // metre further, so the spot does not end in a hard line; the dark round the beam has no light on its ring.
        // Not on the outdoors seen from a building (outFromIn): glass draws no depth, so behind a lit window pane the pixels
        // are the trees outside, and the pane's light would pass them as beam-lit ground. The pane and its frame are
        // indoors and keep their light.
        float beamK = 0.0, beamS = 0.0;
        if (uOcFlashlight > 0.5 && z < 1.0 && moonless > 0.001) {
            vec4 eN = gInv * vec4(0.0, 0.0, -1.0, 1.0), eF = gInv * vec4(0.0, 0.0, 1.0, 1.0);
            vec3 eyeB = eN.xyz / eN.w;
            float ahead = dot(normalize(scenePos(vUv, z) - eyeB), normalize(eF.xyz / eF.w - eyeB));
            float beamW = moonless * smoothstep(0.8, 0.88, ahead) * (1.0 - smoothstep(OC_FLASH_NEAR, OC_FLASH_FAR, distEye)) * (1.0 - outFromIn);
            beamK = beamW * (1.0 - 1.0 / max(lightRatio, 1.0));
            beamS = 0.35 * beamW * smoothstep(1.3, 2.3, ringRatio);
        }
        // (the flashlight's light and a generator's white lamp light under the night's far limit, see flashFar and whiteFar
        //  at the lamp mask; farDark reaches 1.2 with the night sight distance at its full 1.0, and above 0.83 the floor's
        //  target went below zero)
#ifdef OC_FLASH_RANGE
        // (OC_FLASH_RANGE 2 and 3 on a dry night: the beam's floor obeys part of the far limit, or it would end at
        //  ~25 m whatever the reach)
        float farLim = max(1.0 - farDark * max(flashLimitV * flashFar, whiteFar), 0.0);
#else
        float farLim = max(1.0 - farDark * max(flashFar, whiteFar), 0.0);
#endif
        float floorEnd = OC_NIGHT_END_FLOOR * mix(1.0, 0.55, smoothstep(8.0, 40.0, distEye));
        float floorNight = mix(floorEnd, mix(floorMoon, floorDark, moonless), nightEnd);
#ifdef OC_NIGHT2
        // (in fog that is not dense the floor keeps only what the fog lets through, fogAirN above the lamp mask: beyond
        //  ~8 m Viewpoint's picture is more and more the fog's own veil, and a share of that veil is not the ground)
        floorNight *= max(1.0 - fogAirN * clamp(max(uMist, uTWActive * uTWHaze), 0.0, 1.0) * (1.0 - exp(-max(distEye - 8.0, 0.0) / 30.0)) * nightEnd, 0.0);
#endif
        float floorK = mix(floorNight, 0.85 * farLim, max(max(bright, beamK), beamS)) * nightK;
        floorK *= flashWetK;
        // pools of lamp light on a moonless night with mains power: street lamps and lit windows light the ground and walls
        // round them, but only the lamp itself is a bright point - its pool sits at ~0.05-0.15 in Viewpoint's picture, below
        // the bright-point rule, and the lamp mask misses it too (in picture / albedo units the pool ~ the rest of the night),
        // so the pool would fall to the night's floor of 0.12 like the dark between the lamps.
        // Lamp light is told by the colour of the lighting (Viewpoint's picture / albedo, confirmed on the ring round the
        // pixel, as for the warmth below), which fades with the distance from the lamp. So the floor follows the light: 0.7
        // of Viewpoint in the pool, less by the post and a lamp's reach away, the dark between lamps unchanged. Only with
        // power at the player and the moon not up (a moonlit night has its own floor), outdoors at night, and not in the far
        // distance (40-100 m: the far world without albedo has no lighting colour to trust).
        // The colour alone depends on where the pool is seen from: Viewpoint's picture of the same ground under a lamp is
        // less warm from further away, and the lamp-lit ground ahead would lie dark until the player walked up to it. Its
        // strength against the night background does not change with the distance, so light clearly stronger than the
        // night counts too.
        vec3 ilW = max(src.rgb, 0.0) / max(texture(uAlbedo, vUv).rgb, vec3(0.04));
        // Seen from a building (outFromIn) only the warm light counts, and the flashlight's own beam within its reach:
        // Viewpoint draws the window pane lit by the room's lamps, so everything behind the glass is "stronger than the
        // night" and the street and the trees behind a lit room's window would come out grey. Nor where the flashlight
        // lights the pane (paneBeam). (Grid power only, as the pools; poolK needs it below.)
        // In rain and snow Viewpoint's mist lights the air, more the further away, so the far fields, trees and houses
        // would come out "clearly stronger than the night" too, pass for lamp pools and stand as grey cut-outs where a
        // clear night's distance is black. The mist's light is cool, lamp light is not (a lit front, a street lamp and its
        // pool from r/b 0.38 up; the pools' warm colour counts on its own above), so while rain or snow falls light counts
        // by its strength only when it is not that cool. The same holds without rain when the air itself is misty: fog,
        // and the light mist True Weathers lays over a calm night after rain (Viewpoint's mist, its haze), which with this
        // mod's ground mist lifts the forest and the fields beyond a lit road into a blue-grey band of "lamp pools".
        // In that mist and in rain a lamp's pool on a wet road reads partly cool as well (the wet surface mirrors the sky), so
        // where the game's own light at the surface is a lamp's (pack input "light": the moonless night's own is ~0.1-0.2,
        // under a lamp 0.35 and more) the pool keeps its strength test whatever its colour.
        float rbW = min(ilW.r / max(ilW.b, 1e-4), ringRbW);
        float mistAir = max(smoothstep(0.02, 0.1, fall), smoothstep(0.02, 0.06, max(uMist, uTWActive * uTWHaze)));
        float lampG = smoothstep(0.2, 0.35, dot(max(texture(uLight, vUv).rgb, 0.0), LUMA));
        // (fog and haze without rain or snow: Viewpoint's mist at night is greyed, not cool, so its light passed the
        //  colour test above, and the dark forest beyond a street lamp kept 0.7 of the mist's glow as a lamp's pool.
        //  There only light the game itself puts on the surface, a lamp's, counts; dense fog keeps its own handling, 1b2)
        float fogAirK = smoothstep(0.02, 0.06, max(uMist, uTWActive * uTWHaze)) * (1.0 - smoothstep(0.02, 0.1, fall))
                      * (1.0 - denseFog);
        // (rain and snow the same: Viewpoint's mist on the trees 30-40 m away at night is neutral, not cool, so the colour
        //  test let it through - poolK 0.63 there against 0.013 on a clear night, the night's floor 0.45 of Viewpoint
        //  instead of 0.10, the trees light grey (12.5 of 255 against 1.2-1.6) with no lamp near: the game's light
        //  there ~0.14, lampG 0. A street lamp's pool on the wet road has the game's lamp light and keeps its test)
        float notMist = mix(1.0, mix(max(smoothstep(0.3, 0.5, rbW), lampG), lampG,
                                     max(fogAirK, smoothstep(0.02, 0.1, fall))), mistAir);
        float poolK = max(smoothstep(1.3, 2.0, rbW), smoothstep(1.4, 1.9, lightRatio) * (1.0 - outFromIn * (1.0 - beamNear)) * notMist)
            * smoothstep(0.015, 0.04, Lsrc) * (1.0 - paneBeam)
            * smoothstep(0.3, 0.8, uNight) * clamp(uOcGridPower, 0.0, 1.0) * moonlessSky * (1.0 - smoothstep(40.0, 100.0, distEye));
        // (the flashlight's light where no lamp lights the surface is no lamp's pool: with power its spot and what it
        //  lights far ahead would pass the strength test and keep 0.7 of Viewpoint's picture, which they do not get
        //  without power; see flashOwn)
        poolK *= 1.0 - flashOwn;
#ifdef OC_NIGHT2
        poolK = 0.0;      // (OC_NIGHT2: a lamp's pool is local light like any other, see bright above)
#endif
        floorK = max(floorK, 0.7 * farLim * poolK * nightK);
        // by day outdoors the darkest shadows (screen values < ~0.12) stay at ~92% of Viewpoint: the mood (step 2) would
        // pull them below screen black and the side of a fence facing the sun would be a black silhouette. The vignette
        // (step 8) takes another ~15% in the corners. Mid shade (~0.2) and brighter - unchanged.
        float dayK = smoothstep(0.15, 0.6, day) * (1.0 - pixIn) * (1.0 - underP);
        floorK = max(floorK, 0.92 * dayK * (1.0 - smoothstep(0.12, 0.35, Lsrc)));
        // a room with the light on at night (from this mod's Java part: the share of the room's squares with game brightness >= 0.5 -
        // a dark room ~0.07 from a lit doorway, a floor lamp alone ~0.4, a ceiling light 1): a floor of 0.6 of Viewpoint's
        // picture in a building, so with only a floor lamp the room away from it is not black. A room without light
        // unchanged.
        float roomLit = smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b) * (1.0 - day) * pixIn * (1.0 - underD)
                      * litLv;
#ifndef OC_NIGHT2
        floorK = max(floorK, 0.6 * roomLit);   // (together with a weaker step 9 in a lit room)
#endif
        // a dark room at night (no light on in it, with power or without): steps 6 and 7 would take almost all of Viewpoint's
        // picture and leave the screen black. Like outdoors without the moon: a small radius round the
        // character keeps the outlines of the character and the nearest furniture, further away almost black; what light from
        // outside lights (a porch lamp through a window, the moon on a sill) keeps more, deep in the room it is still dark.
        float nightIn = smoothstep(0.3, 0.8, uNight) * pixIn * (1.0 - underD);
        // (light from outside counts near the character only, or a neighbouring room lit through its window would come out
        //  evenly lit to the far wall)
        float winIn = 0.35 * smoothstep(0.08, 0.35, Lsrc) * (1.0 - 0.7 * smoothstep(3.0, 9.0, distP));
        // (in a room a smaller radius than outdoors, or the whole room gets the near floor, a grey veil over its black)
        float nearIn = 1.0 - smoothstep(1.5, 4.5, distP);
        // moonlight through windows and doors: Viewpoint's moonlit patches on the floor and walls (light clearly above the
        // frame's night background) keep a share of its picture anywhere in the room, by the moon in the sky (none at new
        // moon or with the moon down, ~0.24 at a quarter, 0.55 full): the eye adapts to the room, so without this a room by
        // a window would look the same at every phase. The rest of the room stays dark.
        float moonIn = 0.55 * smoothstep(0.08, 1.0, max(moonGeo, 0.0)) * smoothstep(1.4, 2.6, lightRatio) * (1.0 - lampLit);
        // the air round Viewpoint's moon shafts: the shafts themselves keep their share above, but the faint light round
        // them (the room near the window, lit by the shafts and the moonlit floor) falls below every threshold and the
        // shafts would hang in a black room. A faint glow by how much cool, bright light (moonlight, r/b below ~0.9; a
        // flashlight's warm white does not count) lies within ~4-16 % of the screen height round the pixel, nearer
        // counting more. It lifts what the night steps left, up to 4x and never above Viewpoint's own picture: by the
        // window and next to a shaft a little light, mid-room a trace, a far wall nothing (a floor as a share of
        // Viewpoint's picture would do nothing there: the room already keeps ~0.45 of it, and on screen that is black).
        // Not at new moon or with the moon down (moonGeo), not in a lit room, only within ~10 m of the player and only where the
        // floor plan holds the point (the far world behind a window is unknown to it and stays night). From sunset on,
        // not only deep in the night: the low moon of the evening is when the shafts come in through the windows.
        float glowIn = 0.0;
        // (not with the flashlight on: its spot on a grey-blue wall would pass for cool light and light up the room round
        //  the spot)
        // (and only with the player in the building: seen from outdoors, a house's roof that the plan holds as a room
        //  would take the moonlit sky beside it for a source. "In the building" comes from the floor plan at the player's
        //  feet (oc_frame, texel 1 g: five points 0.4 apart, on the floor of the feet and the one just above, smoothed over
        //  ~0.5 s like the frame's "indoors"), not from the frame's "indoors", which follows the camera and drops in a
        //  doorway when the player turns to the street)
        float moonW = smoothstep(0.08, 1.0, max(moonGeo, 0.0)) * (1.0 - lampLit) * (1.0 - unknownPix)
                    * (1.0 - smoothstep(7.0, 11.0, distP)) * (1.0 - day) * pixIn * (1.0 - underP)
                    * (1.0 - step(0.5, uOcFlashlight)) * texelFetch(uOcFrame, ivec2(1, 0), 0).g;
        if (moonW > 0.001 && Lsrc < 0.25) {   // (from 0.25 up the last factor of glowIn is 0: the ring's 18 readings are not needed)
            float acc = 0.0, wsum = 0.0;
            float asp = uResolution.y / max(uResolution.x, 1.0);
            // (the 18 points are turned and moved in and out a little from pixel to pixel, in a fixed 4 x 4 pattern:
            //  with the same 18 offsets everywhere the lift drew the shaft's outline again at each offset, as steps
            //  on the wall, once it was strong enough to see)
            ivec2 pG = ivec2(gl_FragCoord.xy) & 3;
            int bG = (((pG.x ^ pG.y) & 1) << 3) | ((pG.y & 1) << 2) | ((pG.x ^ pG.y) & 2) | ((pG.y & 2) >> 1);
            float turnG = 1.0472 * (float(bG) + 0.5) / 16.0, reachG = 0.75 + 0.5 * (float((bG * 7 + 5) & 15) + 0.5) / 16.0;
            for (int i = 0; i < 18; i++) {
                int ring = i / 6;
                float rG = (ring == 0 ? 0.04 : ring == 1 ? 0.09 : 0.16) * reachG;
                float aG = 1.0472 * float(i % 6) + 0.5236 * float(ring) + turnG;
                vec3 q = max(texture(uColor, vUv + vec2(cos(aG) * asp, sin(aG)) * rG).rgb, 0.0);
                float cool = 1.0 - smoothstep(0.75, 0.95, q.r / max(q.b, 1e-4));
                float wG = ring == 0 ? 1.0 : ring == 1 ? 0.7 : 0.45;
                acc += wG * smoothstep(0.03, 0.25, dot(q, LUMA)) * cool;
                wsum += wG;
            }
            // (not the shafts and moonlit patches themselves, Viewpoint's picture above ~0.25: they keep their brightness;
            //  their faint edges, 0.06-0.25, get part of the lift)
            glowIn = moonW * min(2.5 * acc / wsum, 1.0) * (1.0 - smoothstep(0.06, 0.25, Lsrc));
        }
        float floorIn = max(max(mix(0.03, 0.45, nearIn), winIn), moonIn);
#ifdef OC_NIGHT2
        // (OC_NIGHT2: in a room what lamps and a flashlight light keeps 0.85 of Viewpoint's picture by its share of the
        //  pixel's light, as outdoors; the room next door fades with the light that reaches it. The lit part from sunset
        //  on, as the released floor of a lit room: the game's night is at a third at 21:00 and full only later)
        floorK = max(floorK, max(mix(floorIn, 0.85, localLit) * nightIn, 0.85 * localLit * (1.0 - day) * pixIn * (1.0 - underP)));
#else
        floorK = max(floorK, floorIn * nightIn);
#endif
        if (Lnow < floorK * Lsrc) c = Lnow > 1e-6 ? c * (floorK * Lsrc / Lnow) : src.rgb * floorK;
        if (glowIn > 0.001) {
            float Lg = dot(c, LUMA);
            float Lt = max(min(Lg * (1.0 + OC_MOON_ROOM * glowIn), 0.9 * Lsrc), Lg);
            c *= Lg > 1e-6 ? Lt / Lg : 1.0;
        }
        // (the shafts and patches themselves, see OC_MOON_BEAM: by their brightness in Viewpoint's picture, nothing below
        //  ~0.08 and all of it from ~0.5, so the bright shaft of a low moon is taken down and the faint one of a high
        //  or half moon mostly kept. By brightness and not by colour: on striped wallpaper a colour test let every
        //  other stripe through. Lamp light, the game's own, is left out by its share of the pixel's light, a fire's
        //  by its mask. The flashlight's by its share too: the light Viewpoint's record of the flashlight can give the
        //  surface (ocTorchLight, an upper bound) over the light in the picture. In the hand torch's spot and in a
        //  room filled by the big flashlight that is all of it and nothing is cut; on a shaft outside the spot it is
        //  none, and the shaft stays as dim as with the flashlight off. Without the records, and in the night before
        //  2.0, nothing is cut with the flashlight on, as before)
        float beamIn = pixIn * (1.0 - day) * smoothstep(0.06, 0.25, moonGeo)
                     * (1.0 - smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b))
                     * (1.0 - fireLit) * (1.0 - unknownPix) * (1.0 - underP);
        float flashShare = step(0.5, uOcFlashlight);
#ifdef OC_NIGHT2
        // (the lamps' share of the light, not all local light: the moon's own shaft and patch are local light for
        //  the accounting, and with the night full the cut left them out. No cut from half the light a lamp's on)
        float beamAll = beamIn;
        beamIn *= 1.0 - smoothstep(0.1, 0.5, lampOnly);
        if (flashShare > 0.5 && beamIn > 0.001 && z < 1.0 && uOcSpotCount > 0) {
            float torchL = ocVpExposure() * max(dot(texture(uAlbedo, vUv).rgb, LUMA), 0.04) * ocTorchLight(scenePos(vUv, z));
            flashShare = clamp(torchL / max(ocUntone(Lsrc), 1e-4), 0.0, 1.0);
        }
#endif
        beamIn *= 1.0 - flashShare;
#ifdef OC_NIGHT2
        // (the cut is a knee, not a switch by brightness: nothing below 0.08 of white, above it the light is pressed
        //  so that at 0.5 it keeps OC_MOON_BEAM, and what reaches the screen never falls while Viewpoint's picture
        //  rises. With the cut switched on between 0.08 and 0.5 the half-bright edge of a shaft kept more light
        //  than its bright core, a pale outline round the shaft once the cut was strong)
        float eB = max(Lsrc - 0.08, 0.0), esB = eB * eB / (eB + 0.05);
        float mB = clamp((1.0 - OC_MOON_BEAM) * 0.5 / 0.3753, 0.0, 1.0);
        float cutB = mix(1.0, (Lsrc - mB * esB) / max(Lsrc, 1e-4), beamIn);
        // (with the flashlight on: its light also reaches what its record's beam does not, the walls and the
        //  ceiling beside the beam, and the accounting cannot tell that from the moon's. Light that is not cool
        //  keeps the cut it had with all local light left out, so a room lit by the flashlight stays as it was;
        //  cool light, the moon's shaft and patch, gets the cut above, the same as with the flashlight off)
        if (uOcFlashlight > 0.5) {
            float cutWas = mix(1.0, OC_MOON_BEAM, beamAll * (1.0 - localLit) * (1.0 - flashShare) * smoothstep(0.08, 0.5, Lsrc));
            cutB = mix(cutB, cutWas, smoothstep(0.75, 0.95, lightRb));
        }
        c *= cutB;
#else
        // (the night before 2.0: the cut as it was released, switched on by brightness between 0.08 and 0.5)
        c *= mix(1.0, OC_MOON_BEAM, beamIn * smoothstep(0.08, 0.5, Lsrc));
#endif
        // a brighter moon lights the night more, but less than Viewpoint's picture alone gives: from the first quarter
        // (unchanged) a gentle curve down to 80% at full moon (gibbous ~87%), outdoors, lamps and lit windows unchanged
        if (moonGeo > 0.5)
            c *= 1.0 - 0.2 * pow(min(2.0 * moonGeo - 1.0, 1.0), 1.3) * nightK * (1.0 - moonless) * (1.0 - bright) * (1.0 - lampLit);
        // a moonless night is darker than a moonlit one, but Viewpoint's eye opens further without the moon: its picture of
        // the same ground is brighter at new moon than under a first quarter, and every night step above, the floors
        // included, follows that picture. The moonless floor beyond the circle round the feet also keeps its full share
        // out to the horizon, while the moonlit one falls to half with distance (floorMoon), so the moonless distance would
        // come out brighter than a moonlit one. Beyond the circle (the circle and its fade stay as they are) a clear
        // moonless night without mains power gives that extra brightness back, the more the further away. Bright points,
        // lamp light, fire and the flashlight's beam keep theirs. Not in rain, snow or fog, which have their own floors.
        // With mains power the beam's own light past its floor (beyond ~13-18 m) gets it as well, by the beam's share of
        // the pixel's light, so the beam reaches as far as without power; the dark round it is left as it is.
        float farML = max(sightW, moonless * flashFar * (1.0 - 1.0 / max(lightRatio, 1.0))) * nightK * (1.0 - max(max(bright, lampLit), max(max(beamK, beamS), fireLit)))
                    * (1.0 - smoothstep(0.02, 0.1, fall)) * (1.0 - max(ocHaze(), ocThickFog(rain)))
                    * (hasP ? smoothstep(8.0 * darkSight, 16.0 * darkSight, distP) : smoothstep(7.0 * darkSight, 14.0 * darkSight, distP))
                    * nightEnd;
        c *= 1.0 - farML * mix(0.3, 0.5, smoothstep(8.0, 40.0, distEye));
        // pools of lamp light (warm in Viewpoint's picture: sodium street lamps, bulbs) keep their colour - in lamp light the eye
        // sees with cones, so the "night without colour" steps (6b) do not quench it. The lamp mask (lampLit) does not catch a street
        // lamp's pool on the ground (in picture/albedo units the pool ~ the rest of the night), and the night steps grey it.
        // warmth from the colour of the lighting (Viewpoint's picture / albedo), not from pixel brightness: dark asphalt in the pool has
        // the same light colour as the bright pavement next to it, and a brightness threshold would make a warm/cold seam at the kerb
        // (ilW: the lighting colour, computed for the lamp-pool floor above).
        // only in Viewpoint's night (uNight): at sunset the sun also gives a warm light colour, and our dusk stays there
        // without the very bright (a glowing lamp post, a bulb): those have the "bright points" rule above (0.6 * bright) - full
        // warmth would make the post flat orange along its whole length
        // (the light on the ring round the pixel must be warm too - a red surface alone is not a lamp's pool, see the lamp mask)
        float warmSrc = smoothstep(1.2, 1.7, min(ilW.r / max(ilW.b, 1e-4), ringRbW)) * smoothstep(0.02, 0.06, Lsrc) * smoothstep(0.3, 0.8, uNight)
            * (1.0 - smoothstep(0.3, 0.55, Lsrc));
#ifdef OC_NIGHT2
        warmSrc = 0.0;    // (OC_NIGHT2: local light keeps Viewpoint's colour by its share, below)
#endif
        // (developer mask view: this step's masks, all at their final values here)
        OC_DBG_B(4, roomLit) OC_DBG_G(10, beamK) OC_DBG_B(10, beamS) OC_DBG_R(12, bright) OC_DBG_G(12, poolK) OC_DBG_B(13, warmSrc)
        OC_DBG_R(17, floorK) OC_DBG_R(18, nightK) OC_DBG_G(18, moonless) OC_DBG_B(18, farML)
#ifdef OC_NIGHT2
        OC_DBG_G(12, localLit)    // (OC_NIGHT2: poolK is 0, its channel shows the local share of the light instead)
#endif
        OC_DBG_R(19, nightIn) OC_DBG_G(19, moonIn) OC_DBG_B(19, glowIn)
        // fire (fireLit at the lamp mask): colour from Viewpoint at our brightness, like sodium street lamps. On grass the
        // colour of torch lighting (picture / albedo without a floor) comes out below the street-lamp threshold 1.2-1.7, and
        // the night steps (6b, 4, 7d) would turn fire into white light
        // the flashlight's own colour on a moonless night: the lamp mask (lampLit) needs strong light in absolute terms, so on a
        // moonless night it catches only the beam's bright core, and the rest of the spot goes through the night steps (5 night
        // blue, 6b and 7b "the darkest parts lose colour") - the floor above gives its brightness back, but the colour would
        // stay blue-grey (with the moon the spot is brighter, escapes those steps and stays warm white). Where the beam
        // lights, Viewpoint's colour of the beam at our brightness, in proportion to the beam's light; saturation at most as
        // 7d allows for lamp light outdoors. Not in the spill (beamS): there Viewpoint's colour is the night's blue.
        // Outside the beam, with the moon and without a flashlight nothing changes (beamK = 0).
        float beamC = beamK * nightK;
        if (beamC > 0.001) {
            float Lb = dot(c, LUMA);
            // (a dim beam is cold already in Viewpoint's picture: its night vision shifts light that is only ~2x the night
            //  towards blue, so the lighting colour, picture / surface colour, is replaced by the warm white of a bright beam;
            //  the surface keeps its own colour)
            vec3 ilB = max(src.rgb, 0.0) / max(texture(uAlbedo, vUv).rgb, vec3(0.04));
            vec3 wb = clamp((vec3(1.0, 0.86, 0.68) / dot(vec3(1.0, 0.86, 0.68), LUMA)) / max(ilB / max(dot(ilB, LUMA), 1e-5), vec3(1e-3)), 0.5, 2.0);
            vec3 cb = max(src.rgb, 0.0) * wb;
            cb *= Lb / max(dot(cb, LUMA), 1e-5);
            float mxb = max(cb.r, max(cb.g, cb.b)), mnb = min(cb.r, min(cb.g, cb.b));
            float satb = (mxb - mnb) / max(mxb, 1e-5);
            if (satb > 0.45) cb = vec3(Lb) + (cb - vec3(Lb)) * (0.45 / satb);
            c = mix(c, cb, 0.9 * beamC);
        }
        // (and the lamp pools the floor above finds by their strength: seen from further away their light is less warm in
        //  Viewpoint's picture, below the colour threshold, and the brighter ground would come out grey)
#ifdef OC_NIGHT2
        // (OC_NIGHT2: by the local share of the light, indoors as well: a lit room is Viewpoint's picture of it, not the
        //  picture graded as by day. From sunset on, as the released pools, and not by the game's night, which is at a
        //  third at 21:00: a lit dining room kept the released warm, saturated picture until late evening and turned
        //  into Viewpoint's by 23:00 (floor saturation 0.72 against 0.47, Viewpoint 0.39-0.42). While the sun is up
        //  local light does not count at all (localLit is 0), so a low sun's red is not taken for a lamp's. The
        //  flashlight's beam keeps its own colour above: localLit leaves it out. The colour is back in full once local light is most of the pixel's light, as in the released pools: under
        //  a street lamp a quarter of the light is still the sky's, and by the share alone the pool came out a little
        //  greyer than both the released picture and Viewpoint's - saturation 0.50 against 0.57 and 0.59. The bright
        //  points' term has no gate by the game's night either, for the same reason: its nightK holds the same
        //  (1 - day) and (1 - underP) as the local light's term)
        c = mix(c, max(src.rgb, 0.0) * (dot(c, LUMA) / max(Lsrc, 1e-5)),
                max(max(0.6 * bright, 0.9 * fireLit) * nightK,
                    0.95 * smoothstep(0.1, 0.6, localLit) * (1.0 - day) * (1.0 - underP)));
#else
        c = mix(c, max(src.rgb, 0.0) * (dot(c, LUMA) / max(Lsrc, 1e-5)), max(max(0.6 * bright, 0.95 * max(warmSrc, poolK)), 0.9 * fireLit) * nightK);
#endif
        // the torch is fire: its light is orange, not the pale yellow Viewpoint gives the game's neutral item light (a salmon
        // grey on the road after the night steps). The colour of the lighting is pulled towards the orange of a flame
        // (surface colours stay: the light colour multiplies them), brightness unchanged.
        {
            vec3 fireCol = vec3(1.0, 0.62, 0.3) / dot(vec3(1.0, 0.62, 0.3), LUMA);
            float kF = 0.9 * fireLit * nightK;
            if (kF > 0.001) {
                float Lf0 = dot(c, LUMA);
                vec3 cf = c * fireCol;
                cf *= Lf0 / max(dot(cf, LUMA), 1e-5);
                c = mix(c, cf, kF);
            }
        }
    }

    // 7g1. far away in rain and fog at most a trace of colour, after every step that warms, saturates or gives back Viewpoint's
    //      colour (7g does that for bright points), so distant roofs and walls in a downpour do not glow orange against the
    //      grey fog
    {
        float farWet = max(smoothstep(40.0, 160.0, dist), fogCover) * (1.0 - skyK) * clamp(max(rain, ocHaze()), 0.0, 1.0);
        OC_DBG_B(16, farWet)
        c = mix(c, vec3(dot(c, LUMA)), 0.8 * farWet);
    }

    // 7g2. Steady eyes (on by default): Viewpoint's eye corrects exposure within seconds for what is in the frame, so the
    //      same places brighten and darken as the camera looks up, down or at a window. We subtract
    //      the difference from the ~6 s exposure memory (ocFrame, texel 1): a quick glance up or down does not change
    //      the picture, while a longer look or entering a building still resets the eye, only slower. At most +-1 EV (as much
    //      as Viewpoint's window gives in a building). In this pass a change of exposure acts roughly like its power 0.7.
    //      Cost: after a long look at the sky the ground brightens slower than in Viewpoint, and under a street lamp
    //      looking up gains less.
    float steadyK = 1.0;
    if (OPTION_OC_STEADY_EYE > 0.0 && uExposure > 0.0) {
        vec4 eyeV = texelFetch(uOcFrame, ivec2(1, 0), 0);
        if (eyeV.a > 0.5) {
            float dE = clamp(eyeV.r - log(uExposure) / log(10.0), -0.3, 0.3) * OPTION_OC_STEADY_EYE;
            steadyK = pow(10.0, 0.7 * dE);
#ifdef OC_NIGHT2_EYE
            // (the sky's light is already at the exposure of a lamp-free frame: below that exposure Viewpoint's
            //  correction no longer shows in it, so there is nothing to steady; above it, in a building, as before)
            float lgRefS = log(OC_NIGHT_EXPOSURE) / log(10.0);
            float dES = clamp(max(eyeV.r, lgRefS) - max(log(uExposure) / log(10.0), lgRefS), -0.3, 0.3) * OPTION_OC_STEADY_EYE;
            float steadyS = mix(steadyK, pow(10.0, 0.7 * dES), (1.0 - day) * smoothstep(0.2, 0.5, uNight));
            c *= mix(steadyS, steadyK, max(lampLit, nonSkyN));
#else
            c *= steadyK;
#endif
        }
    }

    // 7g3. a room with its lights on at night: lamp light, seen with the cones - as bright as the lamps make it, in their warm
    //      evening white, not a darkened picture. Viewpoint 0.1.7 lights such a room evenly and its eye stays open as if the
    //      room were dark (see roomLitN at the lamp mask), so every night step would darken it, as if the screen had been
    //      dimmed. The room is the picture graded as by day (mood, colour, the lamps' warm white; cLit, after step 4) at
    //      LOOK_ROOM_LIT of its brightness (lib/oc_look.glsl), with the same Steady eyes correction as the rest; the night
    //      steps in between do not touch it. In a room the game counts as lit (this mod's Java part: uOcRoomLight), at
    //      night; the outdoors behind its windows stays night. Without the Java part (uOcRoomLight 0) no change.
    {
        if (roomLitN > 0.001) {
            vec3 cr = cLit * steadyK * LOOK_ROOM_LIT * vec3(1.06, 1.0, 0.88);
            c = mix(c, cr, roomLitN);
        }
    }

    // 7h. player brightness (slider in the options): like a monitor's gamma - shadows the most, highlights hardly at all, white
    //     stays white. For screens on which dark scenes come out darker than intended.
    if (OPTION_OC_BRIGHTNESS != 1.0) c = pow(max(c, 0.0), vec3(1.0 / OPTION_OC_BRIGHTNESS));

#if OPTION_OC_LOOK != OPTION_OC_LOOK_DEFAULT
    // 7i. the chosen look (option ocLook, values in lib/oc_look.glsl; Default skips this step). The day shifts fade out
    //     as night falls, the night lift fades in.
    //     (gone at night: a clear night's uNight is only ~0.64, so 1 - uNight alone would leave a third of Silent County's
    //      day fog and greying over the night; unchanged up to uNight 0.35, dusk included)
    {
        float dayK = (1.0 - clamp(uNight, 0.0, 1.0)) * (1.0 - smoothstep(0.35, 0.65, uNight));
        // a light fog in the distance (Silent County): an even medium from ~6 m away from the eyes (visual range
        // LOOK_FOGR), so the character, the street and the nearest houses stay clear and the far world fades into grey;
        // low over the horizon the sky takes the same fog, so the far world and the sky meet in one grey. Its light is
        // Viewpoint's all-round light of the mist brought to the screen (as in the thick fog, step 1b2), so rain gives
        // a darker fog; outdoors only, none below ground. Only in full daylight (fogDay: gone by uNight ~0.45 and with
        // the sun low): at dawn and dusk Viewpoint's eye opens to the dark, the mist's light on the screen comes out
        // bright, and the fog would stand brighter than the sky.
        float fogDay = dayK * (1.0 - smoothstep(0.15, 0.45, uNight))
                     * (dot(uSunTrue, uSunTrue) > 0.25 ? smoothstep(0.02, 0.3, normalize(uSunTrue).y) : 1.0);
        if (LOOK_FOG > 0.0 && fogDay > 0.001) {
            float skyLum = dot(max(uSkyLevel, vec3(0.0)), LUMA);
            float fogL = 0.42 * clamp(skyL, 0.0, 1.5);
            if (skyLum > 0.0 && uExposure > 0.0) toneFilmic(OC_SKY_EXPOSURE * 0.7 * vec3(skyLum), fogL);
            vec3 fogC = fogL * LOOK_FOGL * vec3(0.98, 1.0, 1.02);
            float dF = z < 1.0 ? distEye : dist;
            float aW = (1.0 - exp(-max(dF - 6.0, 0.0) * 3.912 / LOOK_FOGR)) * (1.0 - pixIn);
            float aS = 0.0;
            if (skyK > 0.0) {
                vec4 ra = gInv * vec4(vUv * 2.0 - 1.0, -1.0, 1.0), rb = gInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
                aS = exp(-max(normalize(rb.xyz / rb.w - ra.xyz / ra.w).y, 0.0) * 6.0);
            }
            c = mix(c, fogC, LOOK_FOG * mix(aW, aS, skyK) * (1.0 - underP) * fogDay);
        }
        // a greyer day sky (Silent County): its colour taken out and its bright part (sunlit clouds, the glow round the
        // sun) pulled towards a pale overcast; a dark sky is never lifted (a lift turned the half-light sky grey)
        if (LOOK_SKY > 0.0 && skyK > 0.0) {
            float Ls = dot(c, LUMA);
            c = mix(c, vec3(Ls > 0.55 ? mix(Ls, 0.55, 0.3) : Ls) * vec3(0.98, 1.0, 1.02), LOOK_SKY * skyK * fogDay);
        }
        float Ll = dot(c, LUMA);
        c = mix(c, mix(vec3(Ll) * LOOK_DRAB, c, LOOK_SAT), dayK);
        c *= mix(1.0, LOOK_SUN, day * smoothstep(0.15, 0.7, Ll));
        // (not on lamp light: a lit street and a lit room keep their brightness, only the dark between the lamps sinks.
        //  Blackout's gamma took a lamp's pool at 0.1 down to 0.056, below the screen's black, and a town with power on
        //  went darker than its unlit outskirts looked in Default. lampLit holds the lit room as well.)
        if (LOOK_NIGHT != 0.0) c = mix(pow(max(c, 0.0), vec3(1.0 / (1.0 + LOOK_NIGHT * LOOK_NW))), c, clamp(lampLit, 0.0, 1.0));
        // night gain by the distance from the eyes (Kinder Nights). A gamma lifts the darkest parts the most, so the far
        // world, in the dark, would come up several times and the night would look like night vision; a gain keeps the
        // night's own falloff with the distance. Weighted by luminance, gone towards white (a lamp keeps
        // its light); less of it under a bright moon. Fully from Viewpoint's uNight ~0.6 (a night is 0.87-1), none by day.
        if (LOOK_NEAR != 1.0 || LOOK_FAR != 1.0) {
            float gK = mix(LOOK_NEAR, LOOK_FAR, smoothstep(3.0, 10.0, distEye)) - 1.0;
            gK = 1.0 + gK * smoothstep(0.3, 0.6, clamp(uNight, 0.0, 1.0)) * mix(1.0, LOOK_FULL, smoothstep(0.5, 1.0, moonGeo));
            c *= gK / (1.0 + (gK - 1.0) * clamp(dot(max(c, 0.0), LUMA), 0.0, 1.0));
        }
        // part of the way to Viewpoint's own night picture (Kinder Nights): the brightness moves LOOK_VP of the way from
        // the pack's night to Viewpoint's, so the far world comes up a good deal, the near circle (brighter than
        // Viewpoint's with LOOK_NEAR and LOOK_CIRCLE) comes down a little, and the night keeps its falloff with the
        // distance and its black where Viewpoint is dark too. The colour moves LOOK_VPCOL of the way to the colour of
        // the surface itself (the albedo): grass, walls and clothes get their own colour back, not Viewpoint's blue-green
        // night cast (with Viewpoint's colour the whole frame went teal); lamp and fire light keep Viewpoint's colour,
        // the far world without albedo stays as it is. Not below ground (Viewpoint's bright fog) and not in thick fog
        // (Viewpoint's lighter fog would show the trees the thick fog hides); the sky gets its share on the screen scale at
        // the end of the pass.
        if (LOOK_VP > 0.0) {
            float kV = smoothstep(0.3, 0.6, clamp(uNight, 0.0, 1.0)) * (1.0 - skyK) * (1.0 - underP) * (1.0 - ocThickFog(rain));
            if (kV > 0.001) {
                vec3 v = max(src.rgb, 0.0), ck = max(c, 0.0);
                float Lk = dot(ck, LUMA), Lv = dot(v, LUMA);
                float Lt = mix(Lk, Lv, LOOK_VP * kV);
                vec3 dK = Lk > 1e-6 ? ck / Lk : vec3(1.0);
                // (the surface colour a little muted and cooled: ocNightSurface)
                vec3 dV = ocNightSurface(v, dK, Lv > 1e-6 ? v / Lv : dK, lampLit, fireLit);
                c = Lt * mix(dK, dV, LOOK_VPCOL * kV);
            }
        }
    }
#endif

    // 7i1. night colours (option Night: Colours, 0 by default: the step does nothing). The night steps above leave what
    //      the moon and the stars light nearly grey (6b, 7b, 7d). This gives surfaces their own colour back, the slider's
    //      share of the way, up to OC_NIGHT_COLOURS_TOP at 1: the colour of the surface itself, a little muted and
    //      cooled (ocNightSurface, as Kinder Nights does in 7i, so with that look the two add up to 0.5 + 0.25 x the
    //      slider). Only the colour moves, the brightness stays. Lamp and fire light and the flashlight's beam keep the
    //      colour they have (the lamp mask), and so do the sky, the far world without albedo, below ground and thick
    //      fog.
    if (OPTION_OC_NIGHT_COLOURS > 0.0) {
        float kN = OC_NIGHT_COLOURS_TOP * OPTION_OC_NIGHT_COLOURS * smoothstep(0.3, 0.6, clamp(uNight, 0.0, 1.0))
                 * (1.0 - skyK) * (1.0 - underP) * (1.0 - ocThickFog(rain));
        if (kN > 0.001) {
            vec3 ckN = max(c, 0.0);
            float LkN = dot(ckN, LUMA);
            vec3 dKN = LkN > 1e-6 ? ckN / LkN : vec3(1.0);
            c = LkN * mix(dKN, ocNightSurface(max(src.rgb, 0.0), dKN, dKN, lampLit, fireLit), clamp(kN, 0.0, 1.0));
        }
    }

    // 7j. lamps in rain and snow at night: Viewpoint lights the falling rain and snow round a lamp (a halo in the air, a
    //     wetter, brighter front), and its glow grows with the weather. The night steps above darken everything round the
    //     lamps and spare the lamps and their glow, so here a lit front would glare, most in heavy rain. Lamp light outdoors
    //     is dimmed with the strength of the rain or snow, smoothly, with no step between the weathers: ~15 % in light
    //     rain, ~25 % in rain, ~32 % in heavy rain, 35 % in a downpour or a blizzard. Dry nights and fog, rooms and lit
    //     windows, the flashlight's reach and lightning are not dimmed.
    //     The flashlight is spared only in its cone ahead of the camera within 13-18 m (flashAhead), so lamp-lit fronts
    //     near the player keep their dimming when the flashlight goes on. Not by the colour of the light as well
    //     (lampColF): the beam's own hotspot on yellow leaves reads warm.
    {
        float fallL = clamp(max(max(uRainStrength, uTWActive * uTWRain), max(uSnowStrength, uTWActive * uTWSnow)), 0.0, 1.0);
        float flashL = clamp(max(uTWActive * uTWFlash, uOcWeather.w), 0.0, 1.5);
        float wetL = 0.35 * sqrt(fallL) * smoothstep(0.02, 0.1, fallL) * smoothstep(0.3, 0.8, uNight) * (1.0 - pixIn)
                   * (1.0 - underP) * (1.0 - smoothstep(0.05, 0.3, flashL));
        if (wetL > 0.001) {
            float Lw = dot(c, LUMA);
            float lampW = max(lampLit, smoothstep(0.15, 0.5, Lw))
#ifdef OC_NIGHT2
                        * (1.0 - headLit * clamp(ocHeadlightOption() * uOcHeadlights, 0.0, 1.0))   // (not a car's low beams: in rain they are needed most)
#endif
                        * (1.0 - flashAhead * (1.0 - smoothstep(OC_FLASH_NEAR, OC_FLASH_FAR, distEye)));
            c *= 1.0 - wetL * lampW;
        }
    }

    // 8. vignette and grain (with frame generation on, drawn by this mod's Java part over the copy without the HUD)
    if (uOcFrameGen.y < 0.5) {
        vec2 q = vUv - 0.5;
        q.x *= uResolution.x / max(uResolution.y, 1.0);
        c *= 1.0 - OPTION_OC_VIGNETTE * smoothstep(0.35, 1.0, length(q));

        if (OPTION_OC_GRAIN > 0.0 && stress > 0.001) {                           // grain (values are already screen values)
            float n = pixelNoise(ivec2(gl_FragCoord.xy), int(floor(uTime * 60.0)), 7) - 0.5;
            c += n * OPTION_OC_GRAIN * 2.0 * stress * (1.0 - 0.6 * dot(c, LUMA));
        }
    }
    // 9. the game's contrast at the end: Viewpoint's picture still goes through PZ's screen shader (media/shaders/screen.frag,
    //    screenWorld: contrast(desaturate(c, 0.1), 1.2) = (c - 0.4) * 1.2 + 0.4). What comes out here (and what a
    //    screenshot (F9) saves) has ~1/15 less in the shadows on screen: everything below ~0.067 is black, 0.1 -> 0.04, so
    //    most of a dark scene reaches the screen as black.
    //    We undo this contrast in the shadows (exactly below 0.3, 0.3-0.5 smoothly back to unchanged), so a shadow reaches
    //    the screen as we compute it here; highlights keep the game's familiar contrast.
    //    Fully at night, 15% by day (outdoors and in a building): Viewpoint and our steps were tuned on
    //    the picture after PZ's contrast, so a full undo by day would give a grey veil without black.
    if (OPTION_OC_SHADOW_DETAIL > 0.0) {
        // (night by Viewpoint's uNight: the sun strength that `day` is computed from can be barely 0.4 at a fair noon).
        // Interiors by day without the addition: step 7a0 already brightens them, and together a room at noon would come out
        // flat, without dark corners.
        // Half-light: at dusk and dawn Viewpoint's uNight is still low (0.14-0.35) while the picture is already dark - with
        // uNight alone the step would work at ~20% and the game's contrast would turn the half-light into black. `day` (sun
        // strength) is ~0 in the half-light, and ~0.4 by day even in rain.
        // Below ground there is no half-light: the sun strength falls in fog, rain and at dusk, and an unlit cellar at noon
        // would get the full undo and show its walls.
        float darkScene = max(smoothstep(0.1, 0.7, uNight), (1.0 - smoothstep(0.08, 0.25, day)) * (1.0 - underP));
        vec3 undo = c / 1.2 + (0.4 - 0.4 / 1.2);
        // the sky without undo: at night it would lift the black sky to a dark grey, and half the screen would turn grey
        // after a look up;
        // a lit room at night (this mod's Java part: uOcRoomLight) a little weaker: 80% of the undo gives a deeper black, and
        // the room floor in 7g (0.6) keeps the room's mid tones
        float roomLitU = smoothstep(0.0, 1.0, texelFetch(uOcFrame, ivec2(1, 0), 0).b) * (1.0 - day) * pixIn * (1.0 - underP);
        // ...but the band of sky above the horizon (up to ~20 deg) like the world in the half-light
        // (in rain without this band: the undone contrast would pull out Viewpoint's points on a cloudy sky; narrow below the
        //  horizon - from high up that is the far ground, not sky)
        float ryL = viewRay(vUv).y;
        // (not at night: the horizon's own glow is added on the screen scale in step 10b, and with the undo the low sky of
        //  Viewpoint alone would stand as a pale line round the horizon)
        float skyLow = skyK > 0.0 ? exp(-abs(ryL) * (ryL < 0.0 ? 20.0 : 5.0)) * (1.0 - smoothstep(0.1, 0.4, rain)) * (1.0 - smoothstep(0.35, 0.6, uNight)) : 0.0;
        float skyEx = 0.85 * skyK * (1.0 - skyLow);
        float kUndo = OPTION_OC_SHADOW_DETAIL * mix(0.15, 1.0, darkScene) * (1.0 - 0.2 * roomLitU);
        vec3 cUndo = mix(undo, c, smoothstep(0.3, 0.5, c));
        c = mix(c, cUndo, kUndo * (1.0 - skyEx));
        // ...and outside the night (uNight below ~0.35; by day at the day's 15%) the exempted sky gets the undo back,
        // but for its brightness only: the cloud deck at dusk and dawn sits at 0.03-0.08 and the game's contrast would make
        // black patches of it. Undone per channel like the world it would also lose the colour the contrast gives it on
        // screen, so here the colour it reaches the screen with stays and only its brightness moves to the undone one. The black
        // night sky keeps the exemption.
        float kSkyU = kUndo * skyEx * (1.0 - smoothstep(0.35, 0.8, uNight));
        // ...and the dark mass of a rain cloud by day, with a clear sky round it: the eye stays adapted to the sun, so the
        // mass reaches this step far below the half-light's deck, and the game's contrast would turn it black. There the
        // sky's darkest parts get most of the undo, by day as well.
        kSkyU = max(kSkyU, 0.75 * OPTION_OC_SHADOW_DETAIL * skyK * (1.0 - smoothstep(0.35, 0.8, uNight)) * (1.0 - smoothstep(0.07, 0.2, dot(c, LUMA))));
        if (kSkyU > 0.001) {
            vec3 scr = max(1.2 * c - 0.08, 0.0);                       // what reaches the screen now
            float Lscr = dot(scr, LUMA);
            float Lwant = mix(Lscr, max(dot(max(1.2 * cUndo - 0.08, 0.0), LUMA), Lscr), kSkyU);
            if (Lwant > Lscr + 0.5 / 255.0) {
                // colour on the screen; where it is nearly black there (one channel left or none) the colour from here
                vec3 dirScr = scr / max(Lscr, 1e-5), dirHere = max(c, 0.0) / max(dot(max(c, 0.0), LUMA), 1e-5);
                vec3 s2 = mix(dirHere, dirScr, smoothstep(0.004, 0.03, Lscr)) * Lwant;
                float mx2 = max(s2.r, max(s2.g, s2.b)), mn2 = min(s2.r, min(s2.g, s2.b)), st2 = (mx2 - mn2) / max(mx2, 1e-5);
                if (st2 > 0.85) s2 = vec3(Lwant) + (s2 - vec3(Lwant)) * (0.85 / st2);
                // a channel that stays black on the screen keeps its value here (the Milky Way in step 10 reads it)
                c = mix(min(c, vec3(0.08 / 1.2)), (s2 + 0.08) / 1.2, step(1e-6, s2));
            }
        }
    }
    // 10. the Milky Way past the screen's black: PZ's screen shader (step 9) turns everything below ~0.067 into black, and the
    //     night sky sits at ~0.02 - the band (a few 1/255 above the sky) would never reach the screen, only the bright stars.
    //     Raising the whole sky would turn the black night grey, so only where the band is the value is lifted to just above
    //     the screen's black plus the band's own brightness on the screen scale: the sky between stays black, the band shows
    //     as a faint glow with grains of stars. Only on a dark sky (with the moon or at dusk the sky itself is above black and
    //     the band stays as added in 7c); gone with the stars behind clouds, in rain and fog (k in 7c).
    if (isSky && mwScr.g > 0.0) {
        vec3 want = mwScr;
        if (uOcFrameGen.y < 0.5) {
            vec2 qv = vUv - 0.5; qv.x *= uResolution.x / max(uResolution.y, 1.0);
            want *= 1.0 - OPTION_OC_VIGNETTE * smoothstep(0.35, 1.0, length(qv));
        }
        want *= 1.0 - smoothstep(0.04, 0.1, dot(max(c - mwAdd, 0.0), LUMA));
        // the moonlit sky, drizzle and a clouded sky wash the band out to the eye, even where the stars still show (k in
        // 7c fades it only at full overcast and in real rain). Viewpoint's own cloud cover lags behind the weather by hours,
        // so it counts only from 0.55; True Weathers' cloud cover follows the weather.
        // (uMoonLight: ~0.01 for a moon three quarters full and high, 0 at new moon; moonUpB then ~0.005)
        float moonUpB = clamp(uMoonLight, 0.0, 1.0) * smoothstep(-0.03, 0.12, uSkyMoon.y) * (1.0 - 0.8 * clamp(uOvercast, 0.0, 1.0));
        want *= (1.0 - smoothstep(0.0005, 0.003, moonUpB)) * (1.0 - smoothstep(0.02, 0.08, rain))
              * (1.0 - smoothstep(0.55, 0.8, uOvercast)) * (1.0 - smoothstep(0.3, 0.6, uTWActive * uTWCloud));
        vec3 lifted = (max(1.2 * c - 0.08, 0.0) + want + 0.08) / 1.2;     // what reaches the screen as now + want
        c = max(c, mix(c, lifted, smoothstep(0.0, 1.5 / 255.0, dot(want, LUMA))));
    }
    // 10b. glow over the horizon, on the screen scale like the band above, so it reaches the screen as this much over black or
    //      a moonlit sky alike. A dead night has only a trace of airglow, which just tells the nearest roofs and trees from the
    //      sky. A real glow is a city's (this mod's Java part; none without it): only towards the city, seen from afar, gone
    //      inside it and once the power grid is off.
    if (isSky && OPTION_OC_STARS > 0.0 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        vec3 rayC = viewRay(vUv);
        // (below the horizon, seen from high up, every glow ends fast; not below ground: an empty pixel there is not sky)
        float belowC = rayC.y < 0.0 ? 4.0 : 1.0;
        // strength from the sky light, not from the eye (the eye opened when looking into the black sky and the glow grew)
        float scotG = skyL > 0.0 ? 1.0 - smoothstep(0.2, 0.45, skyL) : 1.0 - smoothstep(-2.5, 0.0, log(max(uAdapted, 1e-9)) / log(10.0));
        vec3 wantC = OC_AIRGLOW * scotG * (1.0 - clamp(rain, 0.0, 1.0)) * (1.0 - 0.6 * smoothstep(0.3, 0.9, uOvercast)) * exp(-abs(rayC.y) * 14.0 * belowC);
        // the lights come on as the sky gets dark; rain and thick air swallow most of it
        float litC = (1.0 - smoothstep(-0.1, 0.03, uSunTrue.y)) * uOcCity.w * (1.0 - 0.75 * smoothstep(0.1, 0.6, rain))
                   * (1.0 - 0.8 * ocHaze());
        if (litC > 0.001) {
            // 0.8: a little narrower than the Java part's half width, the full width reads too large on the horizon
            float aC = acos(clamp(dot(normalize(rayC.xz + vec2(1e-5)), uOcCity.xy), -1.0, 1.0)) / (0.8 * uOcCity.z);
            // lower and flatter from further away
            wantC += OC_CITY_GLOW * sqrt(litC) * exp(-aC * aC) * exp(-abs(rayC.y) * mix(16.0, 7.5, uOcCity.w) * belowC);
        }
        // (no glow to add - by day, or the airglow and the city gone - leaves the pixel as it is: skip the 32 reads)
        if (any(greaterThan(wantC, vec3(0.0)))) wantC *= (1.0 - under) * (1.0 - 0.7 * smoothstep(0.3, 0.8, skyEdgeHere(vUv)));
        if (uOcFrameGen.y < 0.5) {
            vec2 qv = vUv - 0.5; qv.x *= uResolution.x / max(uResolution.y, 1.0);
            wantC *= 1.0 - OPTION_OC_VIGNETTE * smoothstep(0.35, 1.0, length(qv));
        }
        vec3 liftedC = (max(1.2 * c - 0.08, 0.0) + wantC + 0.08) / 1.2;
        c = max(c, mix(c, liftedC, smoothstep(0.0, 1.5 / 255.0, dot(wantC, LUMA))));
    }
    // 10c. the sky of dusk and dawn is never black: a floor on the screen scale from sunset to ~80 min after it (most of
    //      it gone after 60), and the same before sunrise (by the true sun). Viewpoint's sky goes below the screen's black
    //      half an hour after sunset,
    //      darker than the ground the same twilight still lights. Not added but a floor, so a sky already bright stays as it
    //      is and the horizon gets no band; stars and the Milky Way come through as the floor goes, and at night it is 0.
    if (isSky && uSunTrue.y > OC_TWILIGHT_END && uSunTrue.y < 0.06 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        vec3 rayW = viewRay(vUv);
        float tw = clamp((uSunTrue.y - OC_TWILIGHT_END) / 0.24, 0.0, 1.0);
        tw = tw * tw / (tw + 0.1) * (1.0 - smoothstep(0.02, 0.06, uSunTrue.y));
        // a little brighter low down, and ending fast below the horizon (seen from high up that is far ground)
        float upW = max(rayW.y, 0.0);
        float lowW = exp(-upW * 3.0);
        float downW = rayW.y < 0.0 ? exp(rayW.y * 30.0) : 1.0;
        float sideW = 0.5 + 0.5 * dot(normalize(rayW.xz + vec2(1e-5)), normalize(uSunTrue.xz + vec2(1e-5)));
        // blue over most of the sky, warm low on the sun's side
        vec3 tintW = mix(OC_TWILIGHT_BLUE, OC_TWILIGHT_WARM, sideW * sideW * exp(-upW * 6.0));
        vec3 wantW = tintW * OC_TWILIGHT_SCREEN * tw * (0.7 + 0.5 * lowW) * downW * (1.0 - under)
                   * (1.0 - 0.5 * clamp(uOvercast, 0.0, 1.0)) * (1.0 - 0.5 * clamp(rain, 0.0, 1.0));
        if (uOcFrameGen.y < 0.5) {
            vec2 qv = vUv - 0.5; qv.x *= uResolution.x / max(uResolution.y, 1.0);
            wantW *= 1.0 - OPTION_OC_VIGNETTE * smoothstep(0.35, 1.0, length(qv));
        }
        vec3 scrW = max(1.2 * c - 0.08, 0.0);
        vec3 s2W = scrW * scrW, w2W = wantW * wantW;
        c = (sqrt(sqrt(s2W * s2W + w2W * w2W)) + 0.08) / 1.2;
    }
    // 10d. the flashlight's glow in dense fog (flashVeil, step 1b2): the beam lights the fog right in front of the player,
    //      a soft milky glow in the cone, brightest along the beam and full from ~1-2 m, that lowers the contrast of what
    //      lies behind it instead of showing it. On the screen scale like the steps
    //      above, so it is the same few levels over the black of a moonless night and over the grey of a foggy dawn, where
    //      it hardly shows.
    if (flashVeil > 0.001) {
        vec3 wantV = OC_FLASH_GLOW * OC_FLASH_GLOW_TINT * flashVeil;
        c = (max(1.2 * c - 0.08, 0.0) + wantV + 0.08) / 1.2;
    }
    //      The lamps' glow in dense fog at night (lampGlowK, step 1b2) the same way: the light the fog scatters round
    //      lamps, lit windows and shop fronts that it covers beyond a few metres (oc_glow.frag, blurred at a quarter of
    //      the screen in oc_glow_h/v.frag), so a far lit window is a blurred glow in the fog and not a sharp shape. In
    //      the flashlight's cone as much as the lamps there give without the beam (see oc_glow.frag), on top of it.
    if (lampGlowK > 0.001) c = (max(1.2 * c - 0.08, 0.0) + OC_LAMP_GLOW * lampGlowK * max(texture(uOcGlowV, vUv).rgb, 0.0) + 0.08) / 1.2;
    // static dither (not grain): Viewpoint's darkened 8-bit picture gave banding in the sky. Triangular, +-1/255: the game's
    // contrast below (x1.2) and our steps that steepen the sky widen the steps, and +-0.5/255 leaves rings round
    // the sun in rain
    c += (pixelNoise(ivec2(gl_FragCoord.xy), 0, 11) + pixelNoise(ivec2(gl_FragCoord.xy), 0, 12) - 1.0) / 255.0;
    // the game's contrast, applied here: Viewpoint 0.1.7 hands its picture over to PZ's screen shader with that contrast
    // undone in advance (dst / 1.2 + 0.067), so the screen shows this pass's output as it is. Every step above was tuned
    // for, and models, a screen with PZ's contrast after this pass (step 9 undoes it in the shadows, steps 10-10c lift the
    // sky over the screen's black); without this line both undos would add up, black would reach the screen as a flat
    // grey (17/255) over the whole night and the sky round a glow would stand on the same grey.
    c = (c - 0.4) * 1.2 + 0.4;
    // 11. the sun's glow and its glint on wet ground no brighter than in Viewpoint's own picture. Viewpoint's picture
    //     reaches the screen as it is (see above), so src is what Viewpoint alone shows. Round the disc and in its mirror
    //     direction the game's contrast, the warm light and Steady eyes above turned Viewpoint's pale glow into a wide
    //     yellow ring with a clipped red channel that burnt out the clouds at noon, the tree crowns under a low sun and a
    //     wet road towards the sun. Only where ours came out brighter, only on bright pixels, by day; the rest of the frame
    //     is untouched. (The sun rays of oc_air are already in src: they are toned down there.)
    if (dot(uSunTrue, uSunTrue) > 0.25) {
        vec3 sunD = normalize(uSunTrue), rayS = viewRay(vUv);
        float toSun = dot(rayS, sunD);
        float toGlint = rayS.y < 0.0 ? dot(vec3(rayS.x, -rayS.y, rayS.z), sunD) : -1.0;
        float nearK = max(smoothstep(0.82, 0.97, toSun), (1.0 - skyK) * smoothstep(0.93, 0.995, toGlint));
        float sunUp = smoothstep(-0.03, 0.05, sunD.y) * (1.0 - smoothstep(0.35, 0.6, uNight));
        vec3 sV = srcVP;
        float Ls = dot(sV, LUMA), Lc = dot(c, LUMA);
        float gK = nearK * sunUp * smoothstep(0.45, 0.7, Ls) * smoothstep(0.0, 0.04, Lc - Ls);
        c = mix(c, sV, gK);
    }
    // 12. a strong flashlight does not burn the picture out. Viewpoint's picture reaches this pass in 8 bits,
    //     already through its tone curve: the big yellow flashlight (Base.Torch, the game's strongest: light 2.0, reach
    //     25) pointed at a wall 1-3 m away clips 70-90 % of its spot to flat white there (view 22), the ceiling and the
    //     floor with it, and outdoors it clips the ground under the player's feet and a few metres ahead (a tenth of
    //     the frame at 250 or more on a dry road, looking down). The steps above cannot bring back what the clipped
    //     picture lost: the wall left this pass as one flat plate without wallpaper, doors or tiles, the road as a
    //     glaring white patch. The surface colour still has the pattern. Where Viewpoint's picture is burnt out the
    //     pixel becomes: a top level in the flashlight's warm white (OC_FLASH_BURN_TINT_G, _B), a little darker
    //     (OC_FLASH_BURN_DARK) and in the surface's own hue (OC_FLASH_BURN_HUE) for a dark or coloured surface (a brown
    //     floor stays brown, a ceiling does not outshine a white door), times the surface's pattern: its colour against
    //     the mean of the same surface round it (twelve points at 2 % and 5 % of the screen's height; a point of
    //     another surface, a third darker or brighter or more, counts less or not at all, so an edge gets no halo).
    //     The top level depends on how far the surface is from the flashlight: the closer, the brighter, within
    //     limits. The distance is measured from the player's hand (the feet from this mod's Java part, uOcPlayer, plus
    //     OC_FLASH_BURN_HAND metres; the same point the night's other steps measure from, 1.6 m up for the eyes), not
    //     from the camera, which hangs behind and above the player: OC_FLASH_BURN_TOP_NEAR up to OC_FLASH_BURN_D_NEAR
    //     metres, OC_FLASH_BURN_TOP_FAR from OC_FLASH_BURN_D_FAR on, even steps for every doubling of the distance in
    //     between (OC_FLASH_BURN_D_CURVE bends that). Without the player's position the far level everywhere.
    //     Above OC_FLASH_BURN_KNEE the result is bent over softly towards 0.985 instead of being cut there, so the
    //     pale stripes of a near wall keep their difference from one another and the spot is never one white plate.
    //     The plate is no brighter than the pixel was before this step (a weaker flashlight's clipped core is dimmer
    //     than the top, and lifted to it the core stood out of its spot as a bright shape with hard corners), except
    //     where the pixel was already nearly that bright: there it may rise by up to OC_FLASH_BURN_LIFT of itself
    //     (the strong flashlight's plate of 0.86-0.89 has to reach the near level).
    //     Only with the flashlight on, only where Viewpoint's picture is above OC_FLASH_BURN_LO (full from
    //     OC_FLASH_BURN_HI), and not where the game's own light alone already makes the pixel bright (a lamp-lit wall,
    //     a street lamp's pool, daylight). In a building or below ground (pixIn, underP) everywhere. Outdoors
    //     (OC_NIGHT2 only: the released pass has no record of the cars' lamps) only near the player, up to
    //     OC_FLASH_BURN_OUT_D0 metres and none from OC_FLASH_BURN_OUT_D1 on, so the beam's far part and its reach are
    //     not touched; not where a car's low beams or rear lamps light the point (ocHeadlights: a car's own burnt
    //     patch is the car's, also with the flashlight on); not on what the thick fog has replaced (fogCover); and on
    //     wet ground only in part (OC_FLASH_BURN_OUT_WET), since a clipped pixel there is as likely the beam's glint
    //     on the water as the ground itself. Outdoors the level is OC_FLASH_BURN_OUT_TOP and falls with the distance
    //     only by the share OC_FLASH_BURN_OUT_DIST of the indoor fall: the burnt patch runs from the feet to 4-5 m and
    //     its far end must not come out darker than the unburnt ground past it. Snow has a white, even surface
    //     colour, so it comes out as an even warm white at the top level, neither grey nor patchy.
    //     The rim: pixels round the burnt patch that are not clipped (Viewpoint's picture between
    //     OC_FLASH_BURN_RIM_LO and OC_FLASH_BURN_LO and above) but brighter than the surface would be at the top level
    //     are brought down to it, keeping their own colour; without it the recovered patch sat inside a brighter
    //     ring (indoors a bright band across the ceiling and a yellow glow on the floor at the beam's edge; on a
    //     road, for the first seconds after the flashlight is switched on, a white band a few metres ahead).
    //     Outdoors by OC_FLASH_BURN_RIM, indoors by OC_FLASH_BURN_RIM_IN. A pixel Viewpoint drew below
    //     OC_FLASH_BURN_RIM_LO is never changed. On the screen scale, after the game's contrast above.
    //     The values below were set in the game (Base.Torch, new moon, a dry road and a room with striped wallpaper,
    //     the flashlight switched on after the eye had got used to the dark): a wall 1 / 2 / 3 m away comes out at
    //     about 0.87 / 0.87 / 0.84 of white with its darker stripes at 0.86 / 0.80 / 0.79, the road at about 0.84.
    //     In first person the light fills far more of the picture, and with it the zone where only the red channel of a
    //     warm surface is clipped: too dim for this step by its brightness, it came out a glaring orange (a tiled floor
    //     253/138/78, in third person 211/160/116). There the step goes by the brightest channel (OC_FLASH_BURN_FP).
    //     Every number is a developer's switch: "#define NAME value" right after #version wins.
#ifndef OC_FLASH_BURN_TOP_NEAR
#define OC_FLASH_BURN_TOP_NEAR 1.13      // the top level at D_NEAR and closer (a striped wall: about 0.87 of white)
#endif
#ifndef OC_FLASH_BURN_TOP_FAR
#define OC_FLASH_BURN_TOP_FAR 1.0        // the top level from D_FAR on (the same wall: about 0.83)
#endif
#ifndef OC_FLASH_BURN_D_NEAR
#define OC_FLASH_BURN_D_NEAR 1.0         // metres from the hand
#endif
#ifndef OC_FLASH_BURN_D_FAR
#define OC_FLASH_BURN_D_FAR 4.0
#endif
#ifndef OC_FLASH_BURN_D_CURVE
#define OC_FLASH_BURN_D_CURVE 0.5        // > 1: the level stays near TOP_NEAR longer; < 1: it falls sooner
#endif
#ifndef OC_FLASH_BURN_HAND
#define OC_FLASH_BURN_HAND 1.2           // the flashlight's height over the player's feet, metres
#endif
#ifndef OC_FLASH_BURN_KNEE
#define OC_FLASH_BURN_KNEE 0.9           // above this the result bends softly towards 0.985
#endif
#ifndef OC_FLASH_BURN_LIFT
#define OC_FLASH_BURN_LIFT 0.3           // how far over the pixel's own brightness the plate may rise (share of it)
#endif
#ifndef OC_FLASH_BURN_LIFT_LO
#define OC_FLASH_BURN_LIFT_LO 0.6        // no lift for a pixel dimmer than this on the screen, all of it from LIFT_HI
#endif
#ifndef OC_FLASH_BURN_LIFT_HI
#define OC_FLASH_BURN_LIFT_HI 0.8
#endif
#ifndef OC_FLASH_BURN_LO
#define OC_FLASH_BURN_LO 0.80            // Viewpoint's picture: the step starts here, full from HI
#endif
#ifndef OC_FLASH_BURN_HI
#define OC_FLASH_BURN_HI 0.97
#endif
#ifndef OC_FLASH_BURN_TINT_G
#define OC_FLASH_BURN_TINT_G 0.93        // the flashlight's warm white: green and blue against red
#endif
#ifndef OC_FLASH_BURN_TINT_B
#define OC_FLASH_BURN_TINT_B 0.80
#endif
#ifndef OC_FLASH_BURN_HUE
#define OC_FLASH_BURN_HUE 0.6            // how much of the surface's own hue (0 none, 1 all of it)
#endif
#ifndef OC_FLASH_BURN_DARK
#define OC_FLASH_BURN_DARK 0.12          // how much darker a dark surface comes out (0: every surface at the top)
#endif
#ifndef OC_FLASH_BURN_EDGE
#define OC_FLASH_BURN_EDGE 1.0           // the pattern keeps the pixel's own hue (0: its colour against the mean's, per channel)
#endif
#ifndef OC_FLASH_BURN_AA
#define OC_FLASH_BURN_AA 0.5             // the surface colour as the mean of four points this many pixels apart (0: one)
#endif
#ifndef OC_FLASH_BURN_OUT
#define OC_FLASH_BURN_OUT 1.0            // the step's strength outdoors (0: outdoors untouched)
#endif
#ifndef OC_FLASH_BURN_OUT_TOP
#define OC_FLASH_BURN_OUT_TOP 1.05       // the top level outdoors (dry asphalt: 0.84 of white)
#endif
#ifndef OC_FLASH_BURN_OUT_DIST
#define OC_FLASH_BURN_OUT_DIST 0.3       // the share of the indoor fall with distance that the outdoor level takes
#endif
#ifndef OC_FLASH_BURN_OUT_D0
#define OC_FLASH_BURN_OUT_D0 6.0         // outdoors: all of the step up to here (metres from the hand), none from D1
#endif
#ifndef OC_FLASH_BURN_OUT_D1
#define OC_FLASH_BURN_OUT_D1 10.0
#endif
#ifndef OC_FLASH_BURN_OUT_WET
#define OC_FLASH_BURN_OUT_WET 0.5        // the share of the step taken away on wet ground
#endif
#ifndef OC_FLASH_BURN_RIM
#define OC_FLASH_BURN_RIM 1.0            // outdoors: the unclipped rim brought down to the recovered level (0: left)
#endif
#ifndef OC_FLASH_BURN_RIM_IN
#define OC_FLASH_BURN_RIM_IN 1.0         // the same indoors
#endif
#ifndef OC_FLASH_BURN_RIM_LO
#define OC_FLASH_BURN_RIM_LO 0.5         // Viewpoint's picture: below this no pixel is changed
#endif
#ifndef OC_FLASH_BURN_SPOT_LO
#define OC_FLASH_BURN_SPOT_LO 0.002      // the cars' lamps at the point (ocHeadlights): the step fades from LO to HI
#endif
#ifndef OC_FLASH_BURN_SPOT_HI
#define OC_FLASH_BURN_SPOT_HI 0.02
#endif
#ifndef OC_FLASH_BURN_FP
#define OC_FLASH_BURN_FP 0.8             // first person: a pixel with one clipped channel counts as burnt out by this share
#endif
    if (uOcFlashlight > 0.5 && z < 1.0 && skyK < 0.5) {
        float LvpB = dot(srcVP, LUMA);
        float inB = max(pixIn, underP), outB = 0.0;
        bool hasPB = uOcPlayer.w > 0.5;
        // (first person: the camera stands over the player's feet)
        if (hasPB) LvpB = mix(LvpB, max(srcVP.r, max(srcVP.g, srcVP.b)),
                              OC_FLASH_BURN_FP * (1.0 - smoothstep(0.4, 0.7, length(scenePos(vec2(0.5), 0.0).xz - uOcPlayer.xz))));
        vec3 posB = scenePos(vUv, z);
        float distB = hasPB ? length(posB - uOcPlayer.xyz - vec3(0.0, OC_FLASH_BURN_HAND, 0.0)) : OC_FLASH_BURN_D_FAR;
        float seenB = smoothstep(min(OC_FLASH_BURN_RIM_LO, OC_FLASH_BURN_LO), OC_FLASH_BURN_LO, LvpB);
#ifdef OC_NIGHT2
        if (hasPB && inB < 0.999 && seenB > 0.0) {
            outB = OC_FLASH_BURN_OUT * (1.0 - smoothstep(OC_FLASH_BURN_OUT_D0, OC_FLASH_BURN_OUT_D1, distB)) * (1.0 - fogCover)
                 * (1.0 - OC_FLASH_BURN_OUT_WET * smoothstep(0.1, 0.6, clamp(max(uWet, rain), 0.0, 1.0)));
            if (outB > 0.001 && uOcSpotCount > 0)
                outB *= 1.0 - smoothstep(OC_FLASH_BURN_SPOT_LO, OC_FLASH_BURN_SPOT_HI, ocHeadlights(posB));
        }
#endif
        float gateB = max(inB, clamp(outB, 0.0, 1.0));
        float rimW = mix(OC_FLASH_BURN_RIM, OC_FLASH_BURN_RIM_IN, inB);
        float burnK = smoothstep(OC_FLASH_BURN_LO, OC_FLASH_BURN_HI, LvpB) * gateB;
        float rimK = seenB * rimW * gateB;
        if (max(burnK, rimK) > 0.001) {
            vec2 aaB = OC_FLASH_BURN_AA / uResolution;
            vec3 alB = max(0.25 * (texture(uAlbedo, vUv + aaB).rgb + texture(uAlbedo, vUv - aaB).rgb
                                   + texture(uAlbedo, vUv + vec2(aaB.x, -aaB.y)).rgb + texture(uAlbedo, vUv + vec2(-aaB.x, aaB.y)).rgb),
                           vec3(0.02));
            float ownB = 1.0 - smoothstep(0.35, 0.7, dot(ocNoFlash(alB, texture(uLight, vUv).rgb, 1.35, 1.0, vec3(0.0), uExposure), LUMA));
            burnK *= ownB;
            rimK *= ownB;
            float lumB = dot(alB, LUMA), sumW = 1.0;
            vec3 sumB = alB;
            vec2 stepB = vec2(uResolution.y / max(uResolution.x, 1.0), 1.0);
            for (int i = 0; i < 12; i++) {
                float angB = 0.5236 * float(i);
                vec3 tB = max(texture(uAlbedo, vUv + ((i & 1) == 0 ? 0.022 : 0.05) * stepB * vec2(cos(angB), sin(angB))).rgb, vec3(0.02));
                float ratB = dot(tB, LUMA) / lumB;
                float sameB = 1.0 - smoothstep(1.3, 1.7, max(ratB, 1.0 / ratB));
                sumB += tB * sameB;
                sumW += sameB;
            }
            vec3 meanB = sumB / sumW;
            float topB = max(meanB.r, max(meanB.g, meanB.b));
            // the top level by the distance from the hand: even steps per doubling between D_NEAR and D_FAR
            float nearB = max(OC_FLASH_BURN_D_NEAR, 0.05);
            float farT = clamp(log(max(distB, nearB) / nearB) / max(log(max(OC_FLASH_BURN_D_FAR, nearB * 1.01) / nearB), 1e-3), 0.0, 1.0);
            float fallB = pow(farT, OC_FLASH_BURN_D_CURVE);
            float levelB = mix(OC_FLASH_BURN_OUT_TOP * mix(1.0, OC_FLASH_BURN_TOP_FAR / OC_FLASH_BURN_TOP_NEAR, OC_FLASH_BURN_OUT_DIST * fallB),
                               mix(OC_FLASH_BURN_TOP_NEAR, OC_FLASH_BURN_TOP_FAR, fallB), inB);
            vec3 baseB = levelB * vec3(1.0, OC_FLASH_BURN_TINT_G, OC_FLASH_BURN_TINT_B) * pow(dot(meanB, LUMA), OC_FLASH_BURN_DARK)
                       * pow(meanB / topB, vec3(OC_FLASH_BURN_HUE));
            // (the pattern: the pixel against the mean per channel, or, by OC_FLASH_BURN_EDGE, with the pixel's own hue
            //  and the brightness ratio alone, so asphalt next to a yellow road line does not come out blue)
            vec3 patB = clamp(mix(alB / meanB, pow(alB / meanB, vec3(OC_FLASH_BURN_HUE))
                                               * pow(lumB / max(dot(meanB, LUMA), 1e-4), 1.0 - OC_FLASH_BURN_HUE), OC_FLASH_BURN_EDGE),
                              0.55, 1.4);
            float kneeB = min(OC_FLASH_BURN_KNEE, 0.98), roomB = 0.985 - kneeB;
            float LcB = dot(max(c, 0.0), LUMA);
            // the rim: an unclipped pixel no brighter than the surface at the top level (before the limit below)
            vec3 rimB = baseB * patB;
            rimB = mix(rimB, kneeB + roomB * (1.0 - exp(-max(rimB - kneeB, 0.0) / roomB)), step(kneeB, rimB));
            c *= mix(1.0, min(dot(rimB, LUMA) / max(LcB, 1e-4), 1.0), rimK);
            // (never a brighter plate than the pixel had, but for the lift of a pixel that was nearly as bright)
            float capB = LcB * (1.0 + OC_FLASH_BURN_LIFT * smoothstep(OC_FLASH_BURN_LIFT_LO, OC_FLASH_BURN_LIFT_HI, LcB));
            vec3 recB = baseB * min(capB / max(dot(baseB, LUMA), 1e-4), 1.0) * patB;
            recB = mix(recB, kneeB + roomB * (1.0 - exp(-max(recB - kneeB, 0.0) / roomB)), step(kneeB, recB));
            c = mix(c, min(recB, vec3(0.985)), burnK);
        }
    }
#if OPTION_OC_LOOK != OPTION_OC_LOOK_DEFAULT
    // Kinder Nights (LOOK_VP, see step 7i): the night sky part of the way to Viewpoint's as well, here on the screen scale
    // (before the game's contrast its sky would sink below the screen's black again): a moonlit sky comes out dark blue
    // instead of black, a moonless one stays black, and the stars and the Milky Way are kept (never darker than ours).
    // Not in fog and haze: there Viewpoint's night sky is the pink-orange glow of its mist that the pack takes away.
    if (LOOK_VP > 0.0 && skyK > 0.0)
        c = max(c, mix(c, max(src.rgb, 0.0), LOOK_VP * skyK * smoothstep(0.45, 0.75, clamp(uNight, 0.0, 1.0)) * (1.0 - underP)
                                             * (1.0 - max(ocThickFog(rain), ocHaze()))));
#endif
    // A moonlit night sky is not black (every look). Viewpoint's clear sky under a full moon is a dark blue of about
    // 0.01-0.1, most of it below the screen's black of the game's contrast above (0.067), and step 9 leaves the night sky
    // out of its undo: the whole sky came out pure black, darker than a moonless sky, which has the Milky Way of step 10
    // (off under the moon), and the far trees had nothing to stand against. OC_MOON_SKY of Viewpoint's sky comes back
    // here, on the screen scale, by the moon in the sky: a dark navy with Viewpoint's clouds and a few stars, never
    // brighter than Viewpoint's. Not on a moonless night (black with its stars and the band, as before), not in rain or
    // under True Weathers' full cloud (no moon to be seen), not in fog and haze (as for Kinder Nights above).
    if (skyK > 0.0) {
        float moonSky = OC_MOON_SKY * (1.0 - ocMoonless(moonGeo, skyL)) * skyK * smoothstep(0.45, 0.75, clamp(uNight, 0.0, 1.0))
                      * (1.0 - underP) * (1.0 - smoothstep(0.1, 0.35, rain)) * (1.0 - smoothstep(0.6, 0.9, uTWActive * uTWCloud))
                      * (1.0 - max(ocThickFog(rain), ocHaze()));
        if (moonSky > 0.0) c = max(c, mix(max(c, 0.0), max(src.rgb, 0.0), moonSky));
    }
    // Windows HDR (option ocHdr; Auto: while this mod's Java part finds HDR on the game's screen). With HDR on, Windows
    // shows this SDR picture through the sRGB curve, whose straight part near black lifts the darkest tones several times
    // over what an ordinary screen (gamma 2.2, which every step above is tuned on) shows: the night turns grey. Encoded
    // here so that the screen shows the gamma 2.2 brightness, as the very last step, after everything that models the
    // screen. The darkest tones then fall below the first 8-bit step: a static dither just under one step wide (+-0.49/255)
    // keeps their average brightness (the curve squeezes the dither above to almost nothing near black), and pure black
    // stays black.
#if OPTION_OC_HDR != OPTION_OC_HDR_OFF
#if OPTION_OC_HDR == OPTION_OC_HDR_AUTO
    if (uOcHdr > 0.5)
#endif
        c = ocWindowsHdr(c) + (pixelNoise(ivec2(gl_FragCoord.xy), 0, 13) - 0.5) * 0.98 / 255.0;
#endif
    fragColor = vec4(max(c, 0.0), src.a);
#ifdef OC_DEBUG
    // Developer mask view (see the macros above main and dev/MASKS.md): with OC_DEBUG = id the pass returns that view
    // instead of the picture - the values below as R, G, B in 0..1 (a value written with a divisor is shown divided by
    // it), 0 where the step that sets a value did not visit the pixel. Written after the Windows HDR step, so the same
    // numbers leave the pass whatever ocHdr is; no vignette, grain, dither, lens drops or lightning. An id is never
    // reused or renumbered: a new view takes the next free one.
    //   id  R                            G                           B
    //    1  lampLit after the lamp mask  lampLit after the lit room  lampLit after the thick fog (1b2)
    //    2  strength                     warm                        lightRatio / 4
    //    3  pixIn                        underP                      unknownPix
    //    4  roomLitN                     litLv                       roomLit (7g)
    //    5  skyK before the fog (1b3)    skyK after it               skyT (7c)
    //    6  isSky after 1b3              skyStarsK (7c)              k of 7c (stars and band on the pixel)
    //    7  flashFar                     flashOwn                    flashWet
    //    8  flashOut                     flashOutAll                 flashVeil
    //    9  flashAhead                   flashCone                   flashSky
    //   10  paneBeam                     beamK (7g)                  beamS (7g)
    //   11  beamNear                     flashWetK                   ringRatio / 4
    //   12  bright (7g)                  poolK (7g)                  outFromIn
    //   13  fireLit                      moonPatch                   warmSrc (7g)
    //   14  fogCover                     fogRoom                     denseFog
    //   15  fogK (1b2)                   roomClear (1b2)             lampNear (1b2)
    //   16  beamOut (1b2)                lampGlowK                   farWet (7g1)
    //   17  floorK (7g, final)           whiteFar                    farDark / 1.2
    //   18  nightK (7g)                  moonless (7g, with rain)    farML (7g)
    //   19  nightIn (7g)                 moonIn (7g)                 glowIn (7g)
    //   20  distEye / 100                dist / 100                  1 where the near depth holds the pixel
    //   21  src.rgb as the last steps see it (after steps 0, 1b2 and 1d; with OC_NIGHT2 2 also after the sky's share
    //       is brought to a lamp-free frame's exposure, eyeKN below the lamp mask)
    //   22  srcVP, Viewpoint's picture as it came
    //   23  the game's own light on the surface (pack input "light")
    //   24  the surface colour (albedo)
    //   25  the frame's state as 16 bars: time, place and light (rows from the top, see below)
    //   26  the frame's state as 16 bars: weather, eye and inputs
    //   27  calibration: ramps and steps, to read off a screenshot what the screen does to this pass's output
    //   28  sky share (alpha of "light")  sky part of the light x 4   lamp part of the light
    //   29  light in the picture / 2     the game's light / 2        the light left over / 2
    //   30  the sky's share of the light the lamps' share            the share left over
    //   31  Viewpoint's picture (luma)   the same from "light" alone  their difference x 4
    //   32  the frame's state as 16 bars: the sky's light, the exposure and what Viewpoint hands to this pass
    //   33  share of local light         the lamps' share            the share of flashlights and headlights
    //   34  light / open sky's / 4       light over the sky's own part, the same scale   share given to the sky's extra
    //   35  16 bars: Viewpoint's block of the sky's light (the moon's direct light), if a pack's pass is given it
    //   36  the cars' headlights (log)  records with reach > 0 / 16    uOcSpotCount / 16; strips of the records at
    //       the bottom (OC_NIGHT2 only; without it the view is flat magenta)
    // Views 28-31 (lib/oc_light.glsl) are 0 on the sky. "The light in the picture" is Viewpoint's picture as it came,
    // back through the tone curve and the exposure and divided by the surface colour: all the light the pixel shows, in
    // the units of the game's light grid. "Left over" is that minus the game's own light: the flashlight, headlights,
    // the sun and the moon, bounce and the air. Views 33 and 34 show ocLightSplit: the light split into the sky's (with a
    // budget for the moon and for bounced light), the lamps' and the rest, the local light being the last two. They are
    // a rough first look, not the share the night uses (localLit, view 12 green with OC_NIGHT2): one point instead of
    // the mean of nine, no budget for the air's light in fog and mist, the moon's budget indoors as well, no headlight
    // records, the rest counted everywhere (in the flashlight's cone, through panes, in faint reflections), the plain
    // total as the divisor instead of at least a quarter of the open sky's light, and no fade by day. So view 33 can
    // show a local share of 0.1-0.2 where localLit is 0.
#if OC_DEBUG < 1 || OC_DEBUG > 36
#error OC_DEBUG: unknown view id, see dev/MASKS.md
#endif
#if OC_DEBUG == 36
#ifdef OC_NIGHT2
    {
        // R = the headlights' light at the pixel (log: 0.01 at 0, 1 at 0.5, 100 at 1), G = records with reach > 0 / 16
        // over the whole block, old ones included, B = uOcSpotCount / 16
        float eD = z < 1.0 ? ocHeadlights(scenePos(vUv, z)) : 0.0;
        int liveD = 0;
        for (int i = 0; i < OC_SPOT_RECORDS; i++) if (uSpots[i * OC_SPOT_TEXELS].w > 0.0) liveD++;
        gDbg = vec3(eD > 0.0 ? clamp((log(eD) / log(10.0) + 2.0) / 4.0, 0.0, 1.0) : 0.0,
                    float(liveD) / 16.0, float(uOcSpotCount) / 16.0);
        int cD = clamp(int(vUv.x * float(OC_SPOT_RECORDS)), 0, OC_SPOT_RECORDS - 1);
        vec4 a0 = uSpots[cD * OC_SPOT_TEXELS], a1 = uSpots[cD * OC_SPOT_TEXELS + 1], a2 = uSpots[cD * OC_SPOT_TEXELS + 2];
        if (vUv.y < 0.05) {
            // strip 1, a cell a record: R = reach / 64, G = kind / 2 (flashlight 0, low beam 0.5, rear 1),
            // B = luma of its colour (log: 0.1 at 0, 1000 at 1)
            float lD = dot(max(a2.rgb, 0.0), LUMA);
            gDbg = vec3(a0.w / 64.0, a1.w / 2.0, lD > 0.0 ? clamp((log(lD) / log(10.0) + 1.0) / 4.0, 0.0, 1.0) : 0.0);
        } else if (vUv.y < 0.06) {
            gDbg = vec3(cD < uOcSpotCount ? 1.0 : 0.0);                        // white over the cells the count covers
        } else if (vUv.y < 0.11) {
            // strip 2: R = the record's distance from the scene's origin (the player) / 64, G = its height / 8 + 0.5,
            // B = its axis' y + 0.5 (a low beam points slightly down: just under 0.5)
            gDbg = vec3(length(a0.xz) / 64.0, a0.y / 8.0 + 0.5, a1.y + 0.5);
        }
    }
#else
    gDbg = vec3(1.0, 0.0, 1.0);     // (the spot records are declared only with OC_NIGHT2)
#endif
#endif
#if OC_DEBUG >= 28 && OC_DEBUG <= 31
    if (skyK < 0.5) {
        vec4 lgD = texture(uLight, vUv);
        vec3 gridD = max(lgD.rgb, 0.0), skyPartD = ocSkyPart(gridD, lgD.a);
        float alD = max(dot(texture(uAlbedo, vUv).rgb, LUMA), 0.04), expD = max(ocVpExposure(), 1e-6);
        float skyD = dot(skyPartD, LUMA), lampD = dot(gridD - skyPartD, LUMA);
        float picD = ocUntone(dot(srcVP, LUMA)) / (expD * alD), restD = max(picD - skyD - lampD, 0.0);
        OC_DBG_RGB(28, vec3(lgD.a, 4.0 * skyD, lampD))
        OC_DBG_RGB(29, 0.5 * vec3(picD, skyD + lampD, restD))
        OC_DBG_RGB(30, vec3(skyD, lampD, restD) / max(picD, 1e-5))
        float gridPicD = ocTone(expD * alD * (skyD + lampD));
        OC_DBG_RGB(31, vec3(dot(srcVP, LUMA), gridPicD, 4.0 * abs(dot(srcVP, LUMA) - gridPicD)))
    }
#endif
#if OC_DEBUG == 33 || OC_DEBUG == 34
    if (skyK < 0.5) {
        vec4 lgD = texture(uLight, vUv);
        float extraD = ocSkyExtra(skyL, moonGeo, day);
        vec4 splitD = ocLightSplit(dot(srcVP, LUMA), dot(texture(uAlbedo, vUv).rgb, LUMA), lgD, extraD);
        float totalD = max(splitD.x, 1e-5);
        float skyOwnD = min(dot(ocSkyPart(max(lgD.rgb, 0.0), lgD.a), LUMA), splitD.x);
        OC_DBG_RGB(33, vec3(splitD.z + splitD.w, splitD.z, splitD.w) / totalD)
        OC_DBG_RGB(34, vec3(0.25 * splitD.x / max(skyL, 1e-5), 0.25 * (splitD.x - skyOwnD) / max(skyL, 1e-5), (splitD.y - skyOwnD) / totalD))
    }
#endif
    OC_DBG_R(20, distEye / 100.0) OC_DBG_G(20, dist / 100.0) OC_DBG_B(20, z < 1.0 ? 1.0 : 0.0)
    OC_DBG_RGB(21, max(src.rgb, 0.0))
    OC_DBG_RGB(22, srcVP)
    OC_DBG_RGB(23, max(texture(uLight, vUv).rgb, 0.0))
    OC_DBG_RGB(24, texture(uAlbedo, vUv).rgb)
#if OC_DEBUG == 25 || OC_DEBUG == 26 || OC_DEBUG == 32 || OC_DEBUG == 35
    {
        // Values that are the same for every pixel, as bars: 16 rows from the top of the screen, each white from the left
        // edge up to x = value (0..1), with a ruler in blue along its lower edge (a step every 0.1). Row 0 is always
        // 0.25, to tell the first row and the scale. Logarithms as (log10 + 6) / 10: one ruler step per decade, 1e-6
        // at the left edge, 1 at 0.6.
        vec4 eyeD = texelFetch(uOcFrame, ivec2(1, 0), 0);
#if OC_DEBUG == 25
        float bar[16] = float[16](
            0.25, uNight, day, dayS,
            seenIn, smoothstep(0.1, 0.7, uNight),                     // (the second: nightK of step 1b2)
            inside, under,
            powerK, smoothstep(0.0, 1.0, eyeD.b),                     // (the second: the lit share of the player's room)
            unknownOut, ocMoonless(moonGeo, skyL),                    // (the second: moonless of 7g before rain and snow)
            max(moonGeo, 0.0), skyL,
            ambient, uAdapted > 0.0 ? (log(uAdapted) / log(10.0) + 6.0) / 10.0 : 0.0);
#elif OC_DEBUG == 32
        // rows: 0.25; the sky's light in the grid x 4; the game's moon brightness; the moon in the sky; the exposure
        // (log); the eye (log); what a white surface under the open sky shows by that light and exposure; the night
        // background the steps use (ambient); the same two for a grey surface (18 %) x 4; Viewpoint's Contrast / 2 as this
        // pass has it; 1 when Viewpoint handed that option over; its Exposure option / 2 (0: not handed over); its tone
        // curve as (id + 1) / 4 (0: not handed over); its Night colour option (0: not handed over); blue share of the
        // sky's light
        float bar[16] = float[16](
            0.25, 4.0 * skyL,
            uMoonLight, max(moonGeo, 0.0),
            uExposure > 0.0 ? (log(uExposure) / log(10.0) + 6.0) / 10.0 : 0.0,
            uAdapted > 0.0 ? (log(uAdapted) / log(10.0) + 6.0) / 10.0 : 0.0,
            ocTone(ocVpExposure() * skyL), ambient,
            4.0 * ocTone(ocVpExposure() * skyL * 0.18), 4.0 * 0.18 * ambient,
            0.5 * float(OPTION_CONTRAST), OC_DBG_VP_CONTRAST,
#ifdef OPTION_EXPOSURE
            0.5 * float(OPTION_EXPOSURE),
#else
            0.0,
#endif
#ifdef OPTION_TONE_CURVE
            0.25 * (float(OPTION_TONE_CURVE) + 1.0),
#else
            0.0,
#endif
#ifdef OPTION_NIGHT_COLOUR
            float(OPTION_NIGHT_COLOUR),
#else
            0.0,
#endif
            uSkyLevel.b / max(uSkyLevel.r + uSkyLevel.g + uSkyLevel.b, 1e-6));
#elif OC_DEBUG == 35
        // rows: 0.25; the body's light on the ground against the sky's level there (ratio / 4); that ratio (log, 1e-3
        // at the left edge, 1 in the middle, 1e3 at the right); the body's direct light in the grid's units (the sky's
        // light x the ratio); the same x 4; the body's light (wide log: 1e-10 at the left edge, a ruler step per 1.4
        // decades); the sky's level on the ground (wide log); the first entry of the block (wide log); the height of
        // the disc lighting the scene (0.5 = the horizon); the sun's strength; the red, green and blue share of the
        // body's light; the rest 0
        float bodyD = dot(max(uSkyLight[9].rgb, 0.0), LUMA), groundD = uSkyLight[9].a;
        float ratioD = bodyD / max(groundD, 1e-9);
        float sumD = max(uSkyLight[9].r + uSkyLight[9].g + uSkyLight[9].b, 1e-12);
        float bar[16] = float[16](
            0.25, 0.25 * ratioD,
            ratioD > 0.0 ? (log(ratioD) / log(10.0) + 3.0) / 6.0 : 0.0, skyL * ratioD,
            4.0 * skyL * ratioD, bodyD > 0.0 ? (log(bodyD) / log(10.0) + 10.0) / 14.0 : 0.0,
            groundD > 0.0 ? (log(groundD) / log(10.0) + 10.0) / 14.0 : 0.0,
            dot(max(uSkyLight[0].rgb, 0.0), LUMA) > 0.0 ? (log(dot(max(uSkyLight[0].rgb, 0.0), LUMA)) / log(10.0) + 10.0) / 14.0 : 0.0,
            0.5 + 0.5 * uSkySun.y, uSunStrength,
            uSkyLight[9].r / sumD, uSkyLight[9].g / sumD,
            uSkyLight[9].b / sumD, 0.0,
            0.0, 0.0);
#else
        float bar[16] = float[16](
            0.25, rain, storm, ocHaze(),
            ocThickFog(rain), uSceneFog.y > 1.0 ? log(uSceneFog.y) / log(10.0) / 4.0 : 0.0,   // (the second: 10 m = 0.25)
            uMist, uOvercast,
            uOcGridPower, uOcFlashlight,
            0.5 * steadyK, uExposure > 0.0 ? (log(uExposure) / log(10.0) + 6.0) / 10.0 : 0.0,
            uEyeSky, stress,
            uOcPlayer.w, eyeD.g);                                     // (the second: the player in a building, by the floor plan)
#endif
        float yD = (1.0 - vUv.y) * 16.0, fD = fract(yD);
        float vD = bar[clamp(int(yD), 0, 15)];
        gDbg = fD < 0.06 ? vec3(0.0)
             : fD > 0.8 ? vec3(0.0, 0.0, mod(floor(vUv.x * 10.0), 2.0) < 0.5 ? 0.3 : 0.6)
             : vec3(vUv.x < vD ? 1.0 : 0.0);
    }
#endif
#if OC_DEBUG == 27
    {
        // five rows from the top: a grey ramp 0..1 from left to right, the same ramp in R, in G and in B alone, then
        // eleven grey steps 0, 0.1 ... 1
        int rowD = clamp(int((1.0 - vUv.y) * 5.0), 0, 4);
        gDbg = rowD == 0 ? vec3(vUv.x) : rowD == 1 ? vec3(vUv.x, 0.0, 0.0) : rowD == 2 ? vec3(0.0, vUv.x, 0.0)
             : rowD == 3 ? vec3(0.0, 0.0, vUv.x) : vec3(min(floor(vUv.x * 11.0), 10.0) / 10.0);
    }
#endif
    fragColor = vec4(clamp(gDbg, 0.0, 1.0), src.a);
#endif
}
