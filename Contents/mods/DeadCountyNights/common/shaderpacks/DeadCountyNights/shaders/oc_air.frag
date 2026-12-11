#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - composite pass (before Viewpoint's tone mapping).
// 1. Ground: darkened dips and contacts (cracks, kerbs, the foot of walls, grass at ground level) from the depth buffer,
//    and a clearer texture on near surfaces (local contrast) - terrain less "plastic", dirtier.
// 2b. Wet ground after rain.
// 3. Air in the distance: a light haze in the colour of the sky instead of a grey-white one.
// 6. Ground mist; 7. sun rays.
// Viewpoint's sky and clouds are left as Viewpoint draws them: this pass changes no sky pixel except by the sun rays
// and the ground mist, which lie in the air in front of it.

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uFarDepth;          // Viewpoint's far world
uniform vec2 uFarRange;               // its clip planes; x = 0 when it was not drawn
uniform vec4 uCamera;                 // x = near, y = far clip plane of the camera
uniform mat4 uPlainViewProjection;    // camera projection (for the sun's position on screen)
uniform vec3 uSkySun;                 // direction to the light source (the sun, the moon at night)
uniform vec3 uSkyLevel;
uniform vec3 uSkySunColor;            // colour of sunlight
uniform vec3 uSkyMoon;                // direction to the moon (for the moonless night of the ground mist, step 6)
uniform vec3 uSunTrue;                // the sun itself, day and night (uSkySun jumps to the moon at night)
uniform float uTime;
uniform float uSunStrength, uNight, uRainStrength, uSnowStrength, uOvercast;
uniform float uTWActive, uTWHaze, uTWStorm, uTWRain, uTWSnow;
uniform float uTWCloud;          // True Weathers cloud cover (Viewpoint's sky lags behind it)
uniform vec3 uTWWind;                 // True Weathers wind: xy = direction and strength in Viewpoint space
uniform vec3 uSceneOrigin;            // position of the scene in the world (height)
uniform float uEyeSky;                // eye under the sky: 1 outdoors, ~0.5 in a building
uniform float uWet;                   // wet after rain (Viewpoint)
uniform float uTWWetness;             // wet after rain (True Weathers, dries over time)
uniform vec2 uWindOffset;             // distance the wind has already travelled (Viewpoint; grows smoothly, without jumps)
uniform float uMist;                  // Viewpoint's mist: fog, rain, snow, dawn (0..1)
uniform vec4 uOcWeather;              // storm, blizzard, front, flash (this mod's Java part, see ocFogHaze below)
uniform vec4 uOcPlayer;               // player's feet in the scene (w = 1 when set by this mod's Java part, without it w = 0)

// World: Distance haze, 0..2 (1: the pack's balance): the strength of the haze of step 3 is 0.35 at 1 and rises to its
// full 1.0 at 2; oc_grade.frag takes off Viewpoint's white veil by the same slider
#ifndef OPTION_OC_HAZE
#define OPTION_OC_HAZE 1.0
#endif
// (ocAir and ocDetail are functions and not macros: Viewpoint takes a slider named inside a pack's own macro for one
//  that needs a fixed number in the source, and then links the whole pack again at every step of any slider while
//  the options window is open; see ocVpExposure in lib/oc_light.glsl)
float ocAir() { return (OPTION_OC_HAZE <= 1.0 ? 0.35 * OPTION_OC_HAZE : 0.35 + 0.65 * (OPTION_OC_HAZE - 1.0)); }
// World: Grime and texture: the grime of steps 1a and 1c and the local contrast of step 1b (0.5 at the default 0.6)
#ifndef OPTION_OC_GRIT
#define OPTION_OC_GRIT 0.6
#endif
float ocDetail() { return (OPTION_OC_GRIT / 1.2); }
#ifndef OPTION_OC_LOW_MIST
#define OPTION_OC_LOW_MIST 0.0
#endif
#ifndef OPTION_OC_WET_LOOK
#define OPTION_OC_WET_LOOK 1.0
#endif
#ifndef OPTION_OC_SUN_RAYS
#define OPTION_OC_SUN_RAYS 0.5
#endif
// the sun's rays (step 7) seen from inside a building: the share of their outdoor strength that is kept. From a room
// the only sky on the screen is the pane of a window, so the fan starts at the window and lies over the room's walls,
// floor and furniture; at full strength, with a low sun in the pane, it covered a third of the frame and hid what was
// behind it. 1 = as outdoors (as released up to 2.0's candidate), 0 = no rays indoors. Outdoors nothing changes.
#ifndef OC_SUN_RAYS_INDOORS
#define OC_SUN_RAYS_INDOORS 0.25
#endif

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// depth from the buffer (0..1) to distance from the camera - the plain inverse of the perspective projection
float linearDepth(float z) {
    float n = uCamera.x, f = uCamera.y, ndc = z * 2.0 - 1.0;
    return 2.0 * n * f / (f + n - ndc * (f - n));
}

float depthAt(vec2 uv) { return linearDepth(texture(uDepth, uv).r); }
// the same inside a branch that not every pixel takes (no mipmaps: the same texel either way)
float depthAtL(vec2 uv) { return linearDepth(textureLod(uDepth, uv, 0.0).r); }

uniform usampler2DArray uFloorPlan;   // Viewpoint's floor plan (see lib/oc_plan.glsl)
uniform vec3 uPlanCorner;
#include "lib/oc_plan.glsl"
uniform float uFrameSeconds, uPreviousValid;
#include "lib/oc_move.glsl"

// Weather from the game and Viewpoint; True Weathers, when it runs, adds its own (the larger of the two counts).
// uOcWeather (this mod's Java part, 0 without it): x storm, y blizzard,
// z approaching front, w Viewpoint's lightning flash. uMist is the larger of the game's fog and the mist Viewpoint adds
// for rain (0.1 + 0.55 rain), snow (0.4 snow) and a calm dawn or dusk (up to 0.4): only fog above those is haze here.
float ocFogHaze() {
    float other = max(uRainStrength > 0.0 ? 0.1 + 0.55 * uRainStrength : 0.0, 0.4 * uSnowStrength);
    return smoothstep(0.3, 0.8, uMist) * smoothstep(0.0, 0.1, uMist - other);
}
float ocHaze() { return clamp(max(uTWActive * uTWHaze, ocFogHaze()), 0.0, 1.0); }

// distance to the far world or -1 (sky / not drawn; zf < 0.5 = texture not bound before the pack was loaded)
float farDist(vec2 uv) {
    if (uFarRange.x <= 0.0) return -1.0;
    float zf = texture(uFarDepth, uv).r;
    if (zf >= 1.0 || zf < 0.5) return -1.0;
    float n = uFarRange.x, f = uFarRange.y, ndc = zf * 2.0 - 1.0;
    return 2.0 * n * f / (f + n - ndc * (f - n));
}


// value noise and its octave sum (our own, simple)
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = r * p * 2.03 + 17.0; a *= 0.5; }
    return s;
}

// view direction for a pixel from the inverse camera projection
vec3 viewRay(vec2 uv) {
    mat4 inv = uInvPlainViewProjection;
    vec2 ndc = uv * 2.0 - 1.0;
    vec4 a = inv * vec4(ndc, -1.0, 1.0), b = inv * vec4(ndc, 1.0, 1.0);
    return normalize(b.xyz / b.w - a.xyz / a.w);
}

// Ground mist: a layer near the ground, density falls exponentially with height (scale ~1.1 m - knee-high, tree trunks
// clear above). The mean density along the eye -> point segment is computed directly (exponential integral), so the
// distance near the ground thickens while a view upwards stays clear.
float mistDepth(vec3 eye, vec3 p, float ground) {
    const float H = 1.1;
    float he = eye.y - ground, hp = p.y - ground;
    float a = exp(-max(he, -1.0) / H), b = exp(-max(hp, -1.0) / H);
    float dh = hp - he;
    float mean = abs(dh) > 1e-3 ? H * (a - b) / dh : a;
    return mean * length(p - eye);
}

void main() {
    vec2 px = 1.0 / vec2(textureSize(uColor, 0));
    vec4 src = texture(uColor, vUv);
    vec3 c = src.rgb;
    float z = texture(uDepth, vUv).r;
    // fast motion (lib/oc_move.glsl): the steps that flicker once Viewpoint's TAA drops its history are toned down
    float moveK = ocMoveK();
    float rain = max(uRainStrength, uTWActive * max(uTWRain, uTWStorm));
    float haze = ocHaze();
    // below ground (cellar, sewer): the character's floor (this mod's Java part), without it the camera height, as for
    // the ground mist (6.). There is no weather down there, so neither the distance haze (3.) nor the mist lights the
    // dark with the colour of the sky.
    float sceneY = uOcPlayer.w > 0.5 ? uOcPlayer.y : 0.0;
    if (uOcPlayer.w < 0.5 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        vec4 e0 = uInvPlainViewProjection * vec4(0.0, 0.0, -1.0, 1.0);
        sceneY = e0.y / e0.w;
    }
    bool underground = sceneY + uSceneOrigin.y < -1.0;
    // this pixel is in a room or a cellar (floor plan; 0 outdoors and out of its range): weather stays outside whichever
    // side of the door the player is on, so a room or a cellar seen from outdoors gets no mist and no wet floor.
    float pixRoom = 0.0;
    if (z < 1.0 && linearDepth(z) < 100.0 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        gInv = uInvPlainViewProjection;
        vec4 eyeA = gInv * vec4(0.0, 0.0, -1.0, 1.0);
        pixRoom = max(planIndoorSeen(scenePosIn(vUv, z), eyeA.y / eyeA.w), 0.0);
    }

    if (z < 1.0) {
        float d = linearDepth(z);

        // 1a. dips: pairs of neighbours on opposite sides (in metres, so it shrinks in pixels with distance).
        //     On a plane the inverse depth changes linearly, so the (harmonic) mean of a pair = the middle; a point lies
        //     in a crack or at a contact when it is further than that mean. Only pairs up to ~30 cm nearer count, so
        //     a character or a pole in front of the background leaves no outline or copy.
        if (OPTION_OC_GRIT > 0.0 && d < 80.0) {
            float r = clamp(0.35 / d, 0.0015, 0.03);                    // ~35 cm in the world
            float occ = 0.0;
            for (int i = 0; i < 4; i++) {
                float a = float(i) * 0.785398 + 0.3;
                vec2 o = vec2(cos(a), sin(a)) * r * vec2(px.x / px.y, 1.0);
                float d1 = depthAt(vUv + o), d2 = depthAt(vUv - o);
                float plane = 2.0 / (1.0 / d1 + 1.0 / d2);
                float valid = 1.0 - smoothstep(0.25, 0.5, max(d - d1, d - d2));   // crack and kerb: up to ~30 cm
                float both = smoothstep(0.0, 0.08, min(d - d1, d - d2));   // both nearer: a crack, not a leg in front of the road
                // thin object (leg, post): twice as far out the depth returns to the background - not the edge of a crack or a kerb,
                // so two legs ~35 cm apart do not darken the pavement between them
                // (read only for a pair that darkens at all: on flat ground one neighbour is always further, both = 0)
                float base = clamp((d - plane) / 0.25, 0.0, 1.0) * valid * both;
                if (base > 0.0) {
                    float d1b = depthAtL(vUv + 2.0 * o), d2b = depthAtL(vUv - 2.0 * o);
                    float thin = max(smoothstep(0.5, 0.8, (d1b - d1) / max(d - d1, 1e-3)),
                                     smoothstep(0.5, 0.8, (d2b - d2) / max(d - d2, 1e-3)));
                    occ += base * (1.0 - thin);
                }
            }
            occ /= 4.0;
            float fade = 1.0 - smoothstep(40.0, 80.0, d);
            c *= 1.0 - OPTION_OC_GRIT * 0.55 * occ * fade * (1.0 - 0.5 * moveK);
        }

        // 1c. night: the only light is the sky, so under eaves, trees and next to walls it is much darker than on an
        //     open road; occlusion within ~1 m, only at night - also in pairs (a plane does not count),
        //     with occluders up to ~2.5 m nearer
        if (OPTION_OC_GRIT > 0.0 && uNight > 0.05 && d < 60.0) {
            float r = clamp(1.0 / d, 0.004, 0.02);
            // fixed pattern (a random rotation shows as grain); there is no silhouette copy, because only pairs with both
            // neighbours nearer count
            float rot = 0.4;
            float occ = 0.0;
            for (int i = 0; i < 4; i++) {
                float a = float(i) * 0.785398 + rot;
                vec2 o = vec2(cos(a), sin(a)) * r * (0.5 + 0.5 * fract(float(i) * 0.618034 + rot)) * vec2(px.x / px.y, 1.0);
                float d1 = depthAt(vUv + o), d2 = depthAt(vUv - o);
                float plane = 2.0 / (1.0 / d1 + 1.0 / d2);
                float valid = 1.0 - smoothstep(1.5, 2.5, max(d - d1, d - d2));
                float both = smoothstep(0.0, 0.15, min(d - d1, d - d2));
                // thin object (character, pole): two or three times further out the depth returns to the background - not an eave or
                // a wall, so a character's arms, body and legs do not darken the pavement round it
                float base = smoothstep(0.2, 0.8, d - plane) * valid * both;
                if (base > 0.0) {
                    float d1b = max(depthAtL(vUv + 2.0 * o), depthAtL(vUv + 3.0 * o));
                    float d2b = max(depthAtL(vUv - 2.0 * o), depthAtL(vUv - 3.0 * o));
                    float thin = max(smoothstep(0.5, 0.8, (d1b - d1) / max(d - d1, 1e-3)),
                                     smoothstep(0.5, 0.8, (d2b - d2) / max(d - d2, 1e-3)));
                    occ += base * (1.0 - thin);
                }
            }
            occ /= 4.0;
            // faded out near the camera (4-8 m), where the player's character stands: up close its limbs still form "nearer"
            // pairs despite the thin-object test
            c *= 1.0 - 0.45 * OPTION_OC_GRIT * uNight * occ * (1.0 - smoothstep(30.0, 60.0, d)) * smoothstep(4.0, 8.0, d);
        }

        // 1b. texture: local brightness contrast of near surfaces (up to ~20 m); the average only from neighbours on the same
        //     surface (similar depth), otherwise a light/dark glow forms round characters and poles
        if (ocDetail() > 0.0 && d < 20.0) {
            float L = dot(c, LUMA), blur = 0.0, wsum = 0.0;
            for (int i = 0; i < 8; i++) {
                float a = float(i) * 0.785398;
                vec2 uv = vUv + vec2(cos(a), sin(a)) * px * 2.5;
                float w = 1.0 - smoothstep(0.02, 0.06, abs(depthAt(uv) - d) / d);
                blur += dot(texture(uColor, uv).rgb, LUMA) * w;
                wsum += w;
            }
            blur = wsum > 0.5 ? blur / wsum : L;
            // no sharpening at night: it boosts leaf edges mixed with the sky by TAA (cyan sparks in tree crowns)
            // only up close (up to ~20 m): further away sharpening before TAA amplifies the jitter of tree crowns and distant
            // trees flicker when walking
            // (none in fast motion: edges sharpened before the TAA crawl once it drops its history)
            float gain = 1.0 + ocDetail() * 1.2 * (1.0 - smoothstep(8.0, 20.0, d)) * (1.0 - uNight) * (1.0 - moveK);
            float Ln = max(blur + (L - blur) * gain, 0.0);
            c *= Ln / max(L, 1e-5);
        }

        // 2b. wet after rain: ground and roofs (upward-facing surfaces) darken as if soaked, sand
        //     and asphalt more than grass; at grazing angles they reflect the sky (sheen), and puddles stand in dips in
        //     the terrain with a stronger reflection. Dries with the weather (TW / Viewpoint wetness).
        float wetK = OPTION_OC_WET_LOOK * smoothstep(0.02, 0.45, max(uWet, uTWActive * uTWWetness))
                   * (uEyeSky > 0.0 ? smoothstep(0.55, 0.9, uEyeSky) : 1.0) * (1.0 - pixRoom);
        if (wetK > 0.01 && d < 120.0 && abs(determinant(uPlainViewProjection)) > 1e-12) {
            mat4 invW = uInvPlainViewProjection;
            vec4 w0 = invW * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
            vec3 pW = w0.xyz / w0.w;
            float zl = texture(uDepth, vUv - vec2(px.x, 0.0)).r, zr = texture(uDepth, vUv + vec2(px.x, 0.0)).r;
            float zd = texture(uDepth, vUv - vec2(0.0, px.y)).r, zt = texture(uDepth, vUv + vec2(0.0, px.y)).r;
            vec2 ox = abs(zr - z) < abs(z - zl) ? vec2(px.x, 0.0) : -vec2(px.x, 0.0);
            vec2 oy = abs(zt - z) < abs(z - zd) ? vec2(0.0, px.y) : -vec2(0.0, px.y);
            float zx = abs(zr - z) < abs(z - zl) ? zr : zl, zy = abs(zt - z) < abs(z - zd) ? zt : zd;
            vec4 wx = invW * vec4((vUv + ox) * 2.0 - 1.0, zx * 2.0 - 1.0, 1.0), wy = invW * vec4((vUv + oy) * 2.0 - 1.0, zy * 2.0 - 1.0, 1.0);
            vec3 n = normalize(cross(wx.xyz / wx.w - pW, wy.xyz / wy.w - pW));
            vec4 e4 = invW * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
            vec3 toEye = normalize(e4.xyz / e4.w - pW);
            if (dot(n, toEye) < 0.0) n = -n;
            float up = smoothstep(0.6, 0.9, n.y);
            if (up > 0.0) {
                float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
                float green = smoothstep(0.1, 0.35, c.g - max(c.r, c.b) * 0.9) * (mx > 1e-4 ? 1.0 : 0.0);
                float soak = wetK * up * mix(1.0, 0.4, green);              // grass darkens less than earth
                c *= 1.0 - 0.3 * soak;
                c = mix(vec3(dot(c, LUMA)), c, 1.0 + 0.15 * soak);          // wet colours more saturated
                vec2 world = pW.xz + uSceneOrigin.xz;
                float puddle = smoothstep(0.55, 0.7, fbm(world * 0.15)) * (1.0 - green) * up;
                float fres = pow(1.0 - max(dot(n, toEye), 0.0), 5.0);
                vec3 skyR = dot(uSkyLevel, vec3(1.0)) > 0.0 ? uSkyLevel : vec3(0.55, 0.62, 0.72) * max(uSunStrength, 0.15);
                // in rain it mirrors the dark cloud deck, not the sky's light on the ground (at full strength puddles look
                // like pale mist)
                skyR *= mix(1.0, 0.4, rain);
                c += skyR * wetK * (0.25 * fres * up * (1.0 - green) + 0.35 * puddle * (0.3 + 0.7 * fres));
            }
        }

        // 3. air in the distance (from ~40 m), in the colour of the sky, denser in rain and fog, never a full wall
        if (ocAir() > 0.0 && !underground) {
            float start = mix(40.0, 15.0, max(rain, haze));
            float density = ocAir() * (0.0035 + 0.006 * rain + 0.008 * haze);
            float amount = 1.0 - exp(-max(d - start, 0.0) * density);
            amount = min(amount, 0.55 + 0.25 * max(rain, haze));
            vec3 sky = uSkyLevel;
            if (dot(sky, vec3(1.0)) <= 0.0) sky = vec3(0.55, 0.62, 0.72) * max(uSunStrength, 0.15);
            float skyLum = dot(sky, LUMA);
            vec3 tint = mix(vec3(skyLum), sky, 1.25) * mix(0.85, 0.6, rain);
            tint = mix(tint, vec3(0.05, 0.07, 0.12) * max(skyLum, 0.02) * 4.0, uNight);
            c = mix(c, tint, amount);
        }
    }

    // 7. sun rays: beams from the sun through gaps in tree crowns, between houses and through holes in the clouds -
    //    from every pixel we look towards the sun on screen and collect bright sky along the way (what geometry
    //    covers does not shine). Only with the sun above the horizon, in its part of the frame, weaker under clouds.
    if (OPTION_OC_SUN_RAYS > 0.0 && uSkySun.y > 0.0 && uNight < 0.5) {
        vec4 sclip = uPlainViewProjection * vec4(uSkySun, 0.0);
        if (sclip.w > 1e-4) {
            vec2 sunUv = sclip.xy / sclip.w * 0.5 + 0.5;
            vec2 toSun = sunUv - vUv;
            float far = length(toSun * vec2(px.y / px.x, 1.0));
            float near = 1.0 - smoothstep(0.25, 0.9, far);
            // (also by TW weather: Viewpoint's sky can still show the sun while it snows with 0.9 cloud cover)
            float snowing = clamp(max(uSnowStrength, uTWActive * uTWSnow), 0.0, 1.0);
            float clearSky = (1.0 - 0.8 * clamp(uOvercast, 0.0, 1.0)) * (1.0 - max(max(rain, haze), snowing))
                           * (1.0 - smoothstep(0.5, 0.8, uTWActive * uTWCloud));
            // round the disc Viewpoint's own glow is already at its brightest: rays there only widened the white patch (tree
            // crowns under a low sun burnt out); they belong further out, as shafts through the gaps
            float disc = smoothstep(0.85, 0.97, dot(viewRay(vUv), normalize(uSkySun)));
            // (in fast motion weaker: trees rushing past switch the steps below on and off every frame, and the fan strobes)
            // (with the eye in a building only a share of them, see OC_SUN_RAYS_INDOORS; uEyeSky as in step 6)
            float eyeIn = uEyeSky > 0.0 ? 1.0 - smoothstep(0.55, 0.9, uEyeSky) : 0.0;
            float k = OPTION_OC_SUN_RAYS * near * clearSky * smoothstep(0.0, 0.12, uSkySun.y) * (1.0 - 0.8 * disc)
                    * (1.0 - 0.7 * moveK) * mix(1.0, OC_SUN_RAYS_INDOORS, eyeIn);
            if (k > 0.001) {
                const int N = 20;
                vec2 stepUv = toSun * 0.85 / float(N);
                float acc = 0.0, wgt = 1.0, wsum = 0.0;
                for (int i = 1; i <= N; i++) {
                    vec2 q = vUv + stepUv * float(i);
                    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
                    // (the colour is read only where the sample is open sky: elsewhere it adds 0)
                    if (texture(uDepth, q).r >= 1.0 && farDist(q) < 0.0)
                        acc += dot(textureLod(uColor, q, 0.0).rgb, LUMA) * wgt;
                    wsum += wgt;
                    wgt *= 0.93;
                }
                acc /= max(wsum, 1e-4);
                // on the sky itself only lightly (so no glow forms round the disc), fuller on the ground and trees
                float onSky = z >= 1.0 && farDist(vUv) < 0.0 ? 0.25 : 1.0;
                // a ray shines in the air between the eye and the surface: in front of a near post or near leaves there is
                // little air
                if (z < 1.0) onSky *= 0.12 + 0.88 * smoothstep(3.0, 30.0, linearDepth(z));
                // acc is the mean brightness of the uncovered sky along the way (in the picture's scale before tone mapping), sun colour
                vec3 sunTintR = uSkySunColor / max(max(uSkySunColor.r, max(uSkySunColor.g, uSkySunColor.b)), 1e-4);
                c += sunTintR * acc * 0.8 * k * onSky;
            }
        }
    }

    // 6. ground mist at dawn, in the evening and after rain, in light wind: patches drift with the wind, the character
    //    and what is right next to it stay clear (from ~2 m), the distance near the ground sinks in milk, the sky above
    //    stays clear. Only with the eyes outdoors and above ground (not in a building or in sewers).
    if (OPTION_OC_LOW_MIST > 0.0 && abs(determinant(uPlainViewProjection)) > 1e-12) {
        // wind: True Weathers' when it runs; otherwise none (wind is Viewpoint's own business, the pack does not read it)
        vec2 air = uTWActive > 0.5 ? uTWWind.xy : vec2(0.0);
        float calm = 1.0 - smoothstep(3.0, 10.0, length(air));            // wide threshold: gusts do not switch the mist on and off
        // dawn (sun just above the horizon), after sunset and at night - no mist in the golden hour (a grey haze killed the gold)
        float lowSun = 1.0 - smoothstep(0.02, 0.12, uSkySun.y);
        float wet = clamp(uWet * (1.0 - 0.7 * rain), 0.0, 1.0);          // after rain, not during a downpour
        float outside = uEyeSky > 0.0 ? smoothstep(0.55, 0.9, uEyeSky) : 1.0;
        // after rain the mist also appears by day, but weaker in full sun (it burns off)
        float k = OPTION_OC_LOW_MIST * calm * max(0.7 * lowSun, wet * (0.35 + 0.65 * lowSun)) * outside * (1.0 - 0.5 * haze);
        if (k > 0.001) {
            mat4 inv = uInvPlainViewProjection;
            vec4 e4 = inv * vec4(0.0, 0.0, -1.0, 1.0);
            vec3 eye = e4.xyz / e4.w;
            // ground level: the character's feet (this mod's Java part). Without it - the lowest of three points at the bottom of
            // the frame; when looking up they can hit the character (hips, head), which puts the ground too high and brightens
            // the night with mist
            float ground = eye.y - 2.0;
            if (uOcPlayer.w > 0.5) ground = uOcPlayer.y;
            else {
                float gmin = 1e9;
                for (int i = 0; i < 3; i++) {
                    vec2 q = vec2(0.4 + 0.1 * float(i), 0.06);
                    float zq = texture(uDepth, q).r;
                    if (zq >= 1.0) continue;
                    vec4 w = inv * vec4(q * 2.0 - 1.0, zq * 2.0 - 1.0, 1.0);
                    gmin = min(gmin, w.y / w.w);
                }
                if (gmin < 1e8 && gmin > eye.y - 6.0) ground = gmin;
            }
            // underground (see the start of main): Viewpoint's terrain sculpting lowers river banks and valleys below zero, and
            // mist belongs there, so it is the character's floor or the camera height that counts, not the ground
            if (!underground) {
                vec3 p;
                float dist;
                if (z < 1.0) {
                    vec4 w = inv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
                    p = w.xyz / w.w;
                    dist = length(p - eye);
                } else {
                    float fd = farDist(vUv);
                    dist = fd > 0.0 ? fd : 2500.0;
                    p = eye + viewRay(vUv) * dist;
                }
                // gaps between leaves and blades: take the depth of the surrounding leaves (3 px), otherwise a gap gets the mist of
                // the far background and a leaf that of the near one (white noise in crowns). Only in a real gap (nearer on both
                // sides, horizontally or vertically): at an ordinary edge the sky right next to the character would get its distance
                // and no mist (a dark outline round the character)
                float near4[4];
                for (int i = 0; i < 4; i++) {
                    vec2 q = vUv + (i == 0 ? vec2(3.0 * px.x, 0.0) : i == 1 ? vec2(-3.0 * px.x, 0.0) : i == 2 ? vec2(0.0, 3.0 * px.y) : vec2(0.0, -3.0 * px.y));
                    float zq = texture(uDepth, q).r;
                    near4[i] = zq < 1.0 ? linearDepth(zq) : 1e9;
                }
                float gap = min(max(near4[0], near4[1]), max(near4[2], near4[3]));
                if (gap < dist) { p = eye + normalize(p - eye) * gap; dist = gap; }
                vec2 world = p.xz + uSceneOrigin.xz;
                // patches move with the distance the wind has travelled, which does not jump with gusts as "wind x time" does
                vec2 drift = uWindOffset * 0.35;
                float blot = mix(0.35, 1.45, fbm((world - drift) * 0.025));
                // far away the patches merge into an even layer: the sky above the horizon takes noise from a point 2.5 km away, which
                // changes with direction but hardly with height (vertical streaks)
                blot = mix(blot, 0.9, smoothstep(150.0, 600.0, dist));
                // the path through the mist is measured from the character's eyes (feet from this mod's Java part + 1.6 m), not from
                // the camera: a camera behind the back drops low when looking up, right into the mist layer, and at night the whole
                // frame would brighten from the mist. Without the Java part - from the camera.
                vec3 eyeM = uOcPlayer.w > 0.5 ? uOcPlayer.xyz + vec3(0.0, 1.6, 0.0) : eye;
                float tau = 0.0597 * k * blot * mistDepth(eyeM, p, ground);
                float amount = (1.0 - exp(-tau)) * smoothstep(2.0, 7.0, length(p - eyeM));
                amount = min(amount, 0.7) * (1.0 - pixRoom);
                vec3 sky = dot(uSkyLevel, vec3(1.0)) > 0.0 ? uSkyLevel : vec3(0.55, 0.62, 0.72) * max(uSunStrength, 0.15);
                float glow = pow(max(dot(normalize(p - eye), normalize(uSkySun)), 0.0), 6.0) * (1.0 - uNight);
                // towards the sun the mist only brightens slightly (full scattering makes a yellow wall)
                vec3 sunT = uSkySunColor / max(max(uSkySunColor.r, max(uSkySunColor.g, uSkySunColor.b)), 1e-4);
                vec3 mistC = sky * (1.05 + 0.25 * glow) * mix(vec3(1.0), sunT, 0.35 * glow);
                // On a moonless night the mist is no brighter than the light round it. Its colour is the light of the open
                // sky on a white surface, many times brighter than a forest floor in the dark, so between the trees far
                // away it lit the darkness as a pale band (and oc_grade's lamp-pool floor, with mains power and the
                // flashlight's light reaching it, kept that band at 0.7 of the picture). Viewpoint's own mist likewise
                // never outshines what lies behind it without the moon (lib/mist.glsl, mistRound). So its brightness is
                // capped by the mean brightness of the scene within ~3% of the screen round the pixel: in the dark the
                // mist only veils, by a lamp, a lit window or in the flashlight's beam it stays as it was. Dawn, the
                // evening and a moonlit night (the moon from Viewpoint's directions, as in oc_grade) are unchanged.
                float moonGeoA = -1.0;
                if (dot(uSkyMoon, uSkyMoon) > 0.25 && dot(uSunTrue, uSunTrue) > 0.25)
                    moonGeoA = (0.5 - 0.5 * dot(normalize(uSkyMoon), normalize(uSunTrue))) * smoothstep(-0.03, 0.12, uSkyMoon.y)
                             * (1.0 - 0.8 * clamp(uOvercast, 0.0, 1.0));
                float darkK = smoothstep(0.3, 0.6, uNight) * (moonGeoA >= 0.0 ? 1.0 - smoothstep(0.06, 0.25, moonGeoA) : 1.0);
                if (darkK > 0.001) {
                    vec3 ringC = c;
                    for (int i = 0; i < 8; i++) {
                        float a = 0.785398 * float(i) + 0.4;
                        ringC += texture(uColor, vUv + vec2(cos(a) * px.x / px.y, sin(a)) * 0.03).rgb;
                    }
                    mistC *= mix(1.0, min(1.0, dot(ringC / 9.0, LUMA) / max(dot(mistC, LUMA), 1e-6)), darkK);
                }
                c = mix(c, mistC, amount);
            }
        }
    }

    fragColor = vec4(max(c, 0.0), src.a);
}
