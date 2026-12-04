#ifndef VIEWPOINT_PRECIP_LOOK
#define VIEWPOINT_PRECIP_LOOK
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the look of falling rain and snow (replaces Viewpoint's lib/precip_look.glsl). Original code,
// GPL v3. Viewpoint draws every drop/flake as a small quad and asks this file for the sizes (constants and functions
// below, used by precip.vert) and for the pixel colour (precipLook, used by precip.frag).
// Modes: 0 raindrop (streak), 1 snowflake, 2 splash crown (Viewpoint 0.1.7 draws no flat splash ring any more).

uniform vec2 uViewport;

// sizes in metres and minimums in pixels (so that distant drops do not flicker)
const float DROP_WIDTH = 0.0013, MIN_PIXELS = 0.75;
const float FLAKE = 0.03, FLAKE_PIXELS = 1.35;
const float CROWN = 0.05, CROWN_HEIGHT = 0.04;

float precipWidth(float d) { return d * DROP_WIDTH; }

// flakes equally bright, drops vary (some catch more light)
float precipBrightness(bool snow, float random) { return snow ? 1.05 : 0.75 + 0.4 * random; }

// fall speed unchanged (wind and gusts are handled by Viewpoint)
vec3 precipStreak(vec3 fall) { return fall; }

// How much of a raindrop shows (Viewpoint 0.1.7 asks this per drop, from its distance and how strongly lamps light it
// against the sky). This pack's drop opacity was tuned with every drop fully counted, so every drop stays fully seen.
float precipSeen(float dist, float lampsOverSky) { return 1.0; }

// scattering of lamp light in drops: strongly forward (against the light), weaker backwards
float precipScatter(float c) {
    float forward = 1.8 * pow(max(c, 0.0), 8.0);
    float back = 0.55 * smoothstep(-0.5, -0.9, c);
    return forward + back;
}

const vec3 PL_LUMA = vec3(0.2126, 0.7152, 0.0722);

// soft compression of highlights so a flash does not burn out to white
vec3 plSoft(vec3 c) {
    float l = dot(c, PL_LUMA);
    return l > 1.0 ? c * (1.0 + log(l)) / l : c;
}

float plHash(float s) { return fract(sin(s * 91.345 + 3.17) * 43758.5453); }

vec4 plOut(vec3 color, float a) { a = clamp(a, 0.0, 1.0); return vec4(plSoft(color) * a, a); }

// drop: a thin streak along y, soft in cross-section, brighter at the front (the drop's head), faded at the ends
vec4 plDrop(vec2 local, float fade, float seen, vec3 light, vec3 glint, float size, float seed) {
    float across = exp(-local.x * local.x * 5.0);
    float t = local.y * 0.5 + 0.5;                                   // 0 = tail, 1 = head
    float along = smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.85, t) * (0.55 + 0.45 * t);
    float opacity = mix(0.22, 0.42, plHash(seed)) * (0.7 + 0.3 * size);
    vec3 color = light * 0.9 + glint * 1.6;                          // near lamps the drops glow
    return plOut(color, across * along * opacity * fade * seen);
}

// flake: a soft disc with an irregular edge (six lobes at a random rotation), a brighter centre, a glint near lamps;
// some flakes are bigger and more transparent
vec4 plFlake(vec2 local, float fade, vec3 light, vec3 glint, float seed) {
    float r = length(local);
    float ang = atan(local.y, local.x) + plHash(seed) * 6.2832;
    float edge = 0.78 + 0.1 * cos(ang * 6.0) + 0.06 * cos(ang * 3.0 + plHash(seed + 1.0) * 6.2832);
    float body = smoothstep(edge, edge * 0.35, r);
    float core = smoothstep(0.45, 0.0, r);
    float big = step(0.8, plHash(seed + 2.0));                      // every fifth flake: big and blurred
    float a = mix(body * 0.8 + core * 0.2, smoothstep(1.0, 0.0, r) * 0.45, big) * fade;
    vec3 color = light * 1.12 + glint * (1.2 + 1.5 * core);
    return plOut(color, a);
}

// splash crown: only droplets thrown upwards (a water wall looked like a transparent cup up close)
vec4 plCrown(vec2 local, float fade, vec3 light, vec3 glint, float life, float seed) {
    float h = local.y * 0.5 + 0.5;                                   // 0 = ground, 1 = top
    float top = 0.35 + 0.65 * sin(min(life, 1.0) * 3.1416);          // the crown rises and falls
    float wall = 0.0;                                                // no wall: up close it looked like a transparent cup
    float drops = 0.0;
    for (int i = 0; i < 5; i++) {
        float fi = float(i);
        vec2 at = vec2(-0.8 + 0.4 * fi + 0.15 * (plHash(seed + fi) - 0.5), top + 0.12 * plHash(seed + fi + 7.0));
        drops += smoothstep(0.09, 0.0, length(vec2(local.x, h) - at));
    }
    float a = clamp(wall + drops * 0.3, 0.0, 1.0) * (1.0 - life) * fade;
    return plOut(light * 1.1 + glint * 1.3, a);
}

vec4 precipLook(float mode, vec2 local, float fade, float seen, vec3 light, vec3 glint, float size, vec2 across,
                float seed, vec2 pixel) {
    if (mode > 1.5) return plCrown(local, fade, light, glint, size, seed);
    if (mode > 0.5) return plFlake(local, fade, light, glint, seed);
    return plDrop(local, fade, seen, light, glint, size, seed);
}
#endif
