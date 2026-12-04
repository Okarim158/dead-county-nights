#ifndef OC_WAVE
#define OC_WAVE
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - plants sway in the wind. Original code, GPL v3. The call is injected into Viewpoint's
// lib/mesh_vertex.glsl by this mod's Java part (DeadCountyNights.jar); the pack contains no Viewpoint files.
// The root stays put, higher up the bend grows: a steady lean with the wind, gust waves travelling with the wind through
// grass and bushes, and a fine flutter of the leaves.
// Time and wind come from this mod's Java part (OvercastWind): the program that draws tiles and models gets neither
// a clock nor the wind from Viewpoint. Without the Java part both are zero
// and nothing sways.
#ifndef OPTION_OC_WAVING
#define OPTION_OC_WAVING 1.0
#endif
uniform float uOcTime;                 // seconds (this mod's Java part)
uniform vec4 uOcWind;                  // xy = wind in Viewpoint space (x, z) in m/s, z = gust 0..1 (this mod's Java part)
// Scene coordinates follow the camera: Viewpoint's scene origin is the camera's square every frame, so origin (v.mesh.xyz)
// changes with every step the player takes. Anything that must stay with the plant is worked out in world coordinates
// (origin + uSceneOrigin, Viewpoint sets it in every program that declares it): x, z are the map's x, y negated.
uniform vec3 uSceneOrigin;
// Characters near the player (players, zombies, animals), nearest first: xyz = feet in world coordinates, w = speed in
// squares/s. uOcTrails[i].xy = the point (x, z) trailing behind that character: it follows them with a lag, so it runs
// about 0.6 s behind and reaches them when they stop. Set by this mod's Java part (OvercastWind); without it
// uOcMoverCount = 0.
#define OC_MOVERS 16
uniform vec4 uOcMovers[OC_MOVERS];
uniform vec4 uOcTrails[OC_MOVERS];
uniform int uOcMoverCount;

// A bush or grass leans away from a character standing in it or walking through it, and trembles while they move - as in
// the 2D game, where a bush shakes when someone walks through it (zombies too: the rustle gives away that something is in
// the bushes). Direction and distance are measured from the plant's root, not from the vertex: the whole bush tilts as one
// body. Pushing vertices away from the character opened a crater with a visible middle in 3D bushes (a hollow shell).
// A plant remembers nothing between frames, so its memory is the character's trail: the distance is measured to the
// segment from the character to the trailing point, and the reaction fades along it. A runner passing a bush tilts it over
// 0.3 s instead of 0.1 s, the tilt keeps pointing away from the path instead of whipping round as they go by, and it
// dies out over the next 0.6 s instead of ending the moment they are a metre further.
// Works regardless of the swaying option (it is a gameplay cue, not decoration).
vec3 ocPush(vec2 cell, vec3 origin, vec3 pos, vec3 foot, float h) {
    vec3 root = vec3(cell.x + foot.x, origin.y + foot.y + uSceneOrigin.y, cell.y + foot.z);
    float lift = clamp(h * 2.0, 0.0, 1.0);                    // the root stays put
    vec2 xz = vec2(0.0);
    for (int i = 0; i < OC_MOVERS; i++) {
        if (i >= uOcMoverCount) break;
        vec4 m = uOcMovers[i];
        if (abs(m.y - root.y) > 1.2) continue;                // another floor
        vec2 seg = uOcTrails[i].xy - m.xz;
        float len2 = dot(seg, seg);
        float s = len2 > 1.0e-4 ? clamp(dot(root.xz - m.xz, seg) / len2, 0.0, 1.0) : 0.0;   // 0 at the character, 1 at the end
        vec2 d = root.xz - m.xz - seg * s;
        float r = length(d);
        float go = clamp(m.w / 2.5, 0.0, 1.0);                // 0 standing, 1 running
        // character in the plant or right next to it (further ahead of a runner); gone by the end of the trail
        float inside = (1.0 - smoothstep(0.3, 1.0 + 0.6 * go, r)) * (1.0 - smoothstep(0.0, 1.0, s));
        if (inside <= 0.0) continue;
        vec2 away = r > 1.0e-3 ? d / r : vec2(0.7071, 0.7071);
        // lean away from the character, a few cm; a character right in the middle of a bush does not tilt it any way. Stronger
        // (12-20 cm and a 5 cm tremble) made a hedge of many tiles wobble like jelly. The same at any speed: at a run the
        // same tilt comes and goes in a fraction of a second, more of it reads as a jump.
        float lean = smoothstep(0.05, 0.35, r) * inside * 0.04;
        // tremble ~3.7 Hz (an integer multiple of 2pi/10000 s as in ocSway), the phase changes slowly across the bush
        float shake = sin(uOcTime * (36608.0 * 6.2831853 / 10000.0) + dot(cell + pos.xz, vec2(2.1, 1.7)));
        xz += away * lean + vec2(-away.y, away.x) * shake * 0.012 * go * inside;
    }
    float len = length(xz);
    if (len > 0.1) xz *= 0.1 / len;
    return vec3(xz.x, -0.3 * length(xz), xz.y) * lift;
}

// Viewpoint draws a near tree (without a 3D tree mod) as plant cards: the trunk with its branches, and the leaves (the
// tree's attached sprite) as a second card on the same planes (WorldMesher.plantParts). Viewpoint 0.1.7 leans them a
// little in the wind itself, and its shadow pass (shadow.vert) never sees our sway: a swaying crown moved through its own
// fixed shadow, and the bend, not linear across a card, pulled the leaf card off the branch card - leaves and branches flickered over each other in
// the wind. Trees are the plant cards with neither FLAG_GRASS nor FLAG_FACING (TileMeshes.plantFlags, Cook.plant): they
// stay still. 3D tree mods (TREE in 3D) draw trees as models with their own wind, in both passes.
bool ocTreeCard() {
    if (uPlants == 0) return false;
    int flags = floatBitsToInt(texelFetch(uPlantSlots, (gl_VertexID / PLANT_VERTICES) * PLANT_TEXELS + 1).y);
    return (flags & (FLAG_GRASS | FLAG_FACING)) == 0;
}

// Plant cards (grass, flowers, small plants): Viewpoint 0.1.7 sways them in the wind itself (lib/plant.glsl), so only the
// push of characters is added here; the wind below would sway them a second time. Bushes drawn as tiles and leafy models
// get no wind from Viewpoint and keep ocSway.
vec3 ocPlantPush(vec3 origin, vec3 pos, vec3 foot) {
    if (ocTreeCard() || uOcMoverCount <= 0) return vec3(0.0);
    float h = clamp((pos.y - foot.y) / 1.0, 0.0, 1.5);
    return h > 0.0 ? ocPush(floor(origin.xz + uSceneOrigin.xz + 0.5), origin, pos, foot, h) : vec3(0.0);
}

vec3 ocSway(vec3 origin, vec3 pos, vec3 foot) {
    if (ocTreeCard()) return vec3(0.0);
    float h = clamp((pos.y - foot.y) / 1.0, 0.0, 1.5);
    // the mesh's corner in the world: a whole number of squares, the same every frame wherever the camera is
    vec2 cell = floor(origin.xz + uSceneOrigin.xz + 0.5);
    vec3 push = uOcMoverCount > 0 && h > 0.0 ? ocPush(cell, origin, pos, foot, h) : vec3(0.0);
    if (OPTION_OC_WAVING <= 0.0) return push;
    float bend = h * h;                                       // the root does not move
    if (bend <= 0.0) return push;
    vec2 air = uOcWind.xy;
    float speed = length(air);
    float w = clamp(speed / 8.0, 0.0, 1.0);                   // 0 = calm, 1 = strong wind (~8 m/s)
    vec2 dir = speed > 1.0e-3 ? air / speed : vec2(0.7071, 0.7071);
    float gust = clamp(uOcWind.z, 0.0, 1.0);
    // each plant its own phase, from where it stands in the world. It came from origin, which follows the camera: a walking
    // player gave every plant of a mesh a new random phase each half square, and all of them jumped at once.
    vec2 plantAt = mod(floor((cell + foot.xz) * 2.0 + 0.25), 1024.0);
    float phase = fract(sin(dot(plantAt, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
    // Fixed frequencies, with the wind mixing a slow and a fast component. Earlier the frequency depended on wind strength
    // (sin(t * (0.6 + 0.9 * w))): the game's wind changes all the time, so the phase jumped by t * df - after an hour of play
    // even a small change of wind shifted the swaying by several radians and the animation "restarted".
    // Every frequency is an integer multiple of 2pi/10000 s, because this mod's Java part wraps the time every 10000 s -
    // nothing jumps at the wrap.
    const float B = 6.2831853 / 10000.0;
    float t = uOcTime;
    // a gust wave runs with the wind through the vegetation (about 12 m long): ~0.1 cycle/s in calm, ~0.24 in strong wind.
    // Two waves along the world's axes, weighted by the wind's direction. With one wave along the wind, world coordinates
    // (thousands of squares) times a wind direction that drifts all the time would run through the phase far too fast.
    vec2 at = (cell + pos.xz) * 0.5 * sign(dir);
    vec2 weight = dir * dir;
    float wave = 0.55 + 0.45 * mix(weight.x * sin(t * (955.0 * B) - at.x) + weight.y * sin(t * (955.0 * B) - at.y),
                                   weight.x * sin(t * (2387.0 * B) - at.x) + weight.y * sin(t * (2387.0 * B) - at.y), w);
    vec2 lean = dir * (0.02 + 0.11 * w) * wave * (1.0 + 0.8 * gust);
    // fine flutter (each plant in its own phase)
    vec2 slow = vec2(sin(t * (3660.0 * B) + phase + pos.y * 3.0), cos(t * (3024.0 * B) + phase * 1.7 + pos.y * 2.5));
    vec2 fast = vec2(sin(t * (6844.0 * B) + phase + pos.y * 3.0), cos(t * (5570.0 * B) + phase * 1.7 + pos.y * 2.5));
    vec2 flutter = mix(slow, fast, w) * (0.008 + 0.025 * w);
    vec2 xz = (lean + flutter) * bend * OPTION_OC_WAVING;
    return push + vec3(xz.x, -0.35 * length(lean) * bend * OPTION_OC_WAVING, xz.y);
}
#endif
