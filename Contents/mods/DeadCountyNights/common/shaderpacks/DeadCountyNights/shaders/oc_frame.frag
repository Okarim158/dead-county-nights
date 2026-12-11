#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - values for the whole frame, computed once per frame (a 1x1 final pass with history, like the
// sharpness in Viewpoint's vivid pack) rather than in every pixel: indoors / underground / the floor at the player from the
// floor plan, and the night background for the lamp mask.
// Smoothed over time (~0.5 s): the whole picture does not jump when the character steps through a door, into shade, under
// a canopy or a shelter, and oc_grade is spared loops of a dozen samples with sorting in every pixel (matters on integrated graphics).
// Output (rgba16f, 3x1): texel 0: r = night background (light strength), g = indoors 0..1, b = underground 0..1,
// a = floor at the player; texel 1: r = slow memory of Viewpoint's exposure (log10, ~6 s) for "Steady eyes" in oc_grade,
// g = the player stands in a building (floor plan at the feet, 0..1, ~0.5 s; the moon glow of oc_grade's step 7g),
// b = lit part of the player's room (0..1, ~0.5 s: entering or leaving a lit room is a fade, not a step);
// texel 2: the stairwell that lets light down into a cellar (oc_grade's "light down the cellar stairs"): r, g = its place
// on the map (world x and y, modulo 256), b = the lighting of the storey above it as the picture shows it (picture /
// surface colour), a = how sure it is (0: none known, 1: seen; kept while out of sight and the player is near).

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uAlbedo;
uniform sampler2D uOcFramePrevious;
uniform vec4 uCamera;
uniform usampler2DArray uFloorPlan;
uniform vec3 uPlanCorner;
uniform vec3 uSceneOrigin;
uniform mat4 uPlainViewProjection;
uniform float uEyeSky, uSunStrength, uNight;
uniform float uFrameSeconds, uPreviousValid;
uniform float uExposure;         // Viewpoint's exposure this frame (with the correction from the frame average)
uniform vec4 uOcPlayer;          // player's feet in the scene (w = 1 when set by this mod's Java part, else 0)
uniform float uOcRoomLight;      // lit part of the player's room in the game's light (this mod's Java part; -1 outdoors, 0 without it)

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float linearDepth(float z) {
    float n = uCamera.x, f = uCamera.y, ndc = z * 2.0 - 1.0;
    return 2.0 * n * f / (f + n - ndc * (f - n));
}

#include "lib/oc_plan.glsl"
#include "lib/oc_move.glsl"

// The player's feet in a building by the floor plan (this mod's Java part), 0..1, or -1 when it is not known (no Java
// part, or the plan does not hold the squares). Five points 0.4 apart round the feet, on the floor of the feet and the one
// 0.1 above them (on the top steps of a staircase the floor at the player switches to the upper one, whose square over the
// stairwell may hold no room); a point indoors on either counts.
float ocFeetIndoors() {
    if (uOcPlayer.w <= 0.5) return -1.0;
    float pzF = (uOcPlayer.y + uSceneOrigin.y) / LEVEL_H;
    int lv0 = int(floor(pzF)), lv1 = int(floor(pzF + 0.1));
    float sIn = 0.0, sN = 0.0;
    for (int i = 0; i < 5; i++) {
        vec3 q = uOcPlayer.xyz + (i == 1 ? vec3(0.4, 0.0, 0.0) : i == 2 ? vec3(-0.4, 0.0, 0.0)
                                : i == 3 ? vec3(0.0, 0.0, 0.4) : i == 4 ? vec3(0.0, 0.0, -0.4) : vec3(0.0));
        ivec2 sq = ivec2(floor(-(uSceneOrigin.x + q.x)), floor(-(uSceneOrigin.z + q.z)));
        float pq = max(planIndoorLv(sq, lv0), planIndoorLv(sq, lv1));
        if (pq < 0.0) continue;
        sIn += pq; sN += 1.0;
    }
    return sN > 0.0 ? sIn / sN : -1.0;
}

// One step of the smoothing over time: the new value outright on a reset (k = 1) or when the memory holds no number. mix()
// would keep a NaN that once got into the history for good (NaN x 0 is NaN), until the pack is reloaded.
float ocKeep(float was, float now, float k) {
    return (k >= 1.0 || isnan(was) || isinf(was)) ? now : mix(was, now, k);
}

void main() {
    // texel 2: where light comes down into a cellar. Neither the game's light nor Viewpoint's floor plan says where a
    // cellar's stairwell is (the squares over the stairs "exist" like any other, and the game's light is 0 on the whole
    // flight), so it is read off the frame once: from above ground it is the middle of the points of the frame that lie in
    // a room below ground (the flight seen down the stairwell), from below ground the middle of the points that lie above
    // ground (the storey above seen up the stairwell), brighter ones counting more. The place is kept while it is out of
    // sight (walking down, the stairwell is behind the camera) for as long as the player stays within ~12 m of it.
    if (gl_FragCoord.x > 2.0) {
        gInv = uInvPlainViewProjection;
        vec4 was2 = texelFetch(uOcFramePrevious, ivec2(2, 0), 0);
        if (uPreviousValid <= 0.5 || any(isnan(was2)) || any(isinf(was2))) was2 = vec4(0.0);
        vec4 eW = gInv * vec4(0.0, 0.0, -1.0, 1.0);
        vec3 eye = eW.xyz / eW.w;
        // (below ground as "underground" of texel 0: the feet with this mod's Java part, else the camera's height)
        bool camBelow = uOcPlayer.w > 0.5 ? (uOcPlayer.y + uSceneOrigin.y) / LEVEL_H <= -0.5 : eye.y + uSceneOrigin.y < -1.0;
        vec2 eyeW = -(uSceneOrigin.xz + eye.xz);          // the camera on the map
        vec2 sumB = vec2(0.0), sumA = vec2(0.0);
        float nB = 0.0, nA = 0.0, wA = 0.0, illA = 0.0;
        for (int y = 0; y < 12; y++)
            for (int x = 0; x < 20; x++) {
                vec2 uv = vec2(0.025 + 0.05 * float(x), 0.042 + 0.0833 * float(y));
                float zz = texture(uDepth, uv).r;
                if (zz >= 1.0 || linearDepth(zz) > 25.0) continue;
                vec3 p = scenePosIn(uv, zz);
                float pp = planIndoorSeen(p, eye.y);
                if (pp < 0.0) continue;
                vec2 rel = eye.xz - p.xz;                  // on the map, from the camera
                if (pp > 0.5 && planLevel(p, 0.3) < 0) { sumB += rel; nB += 1.0; }
                else if (planLevel(p, -0.3) >= 0) {
                    // (a ceiling lies on the boundary and belongs to the storey below it: 0.3 lower still above ground)
                    float ill = dot(texture(uColor, uv).rgb / max(texture(uAlbedo, uv).rgb, vec3(0.27)), LUMA);
                    ill = clamp(ill, 0.0, 2.0);
                    sumA += rel * ill; wA += ill; nA += 1.0; illA += ill;
                }
            }
        bool found = false;
        vec2 wNow = vec2(0.0);
        float lNow = 0.0;
        if (!camBelow && nB >= 3.0) {
            // the storey above: the points above ground within 4 m of the stairwell (the room it opens into), else all
            vec2 relW = sumB / nB;
            float sN = 0.0, sI = 0.0;
            for (int y = 0; y < 12; y++)
                for (int x = 0; x < 20; x++) {
                    vec2 uv = vec2(0.025 + 0.05 * float(x), 0.042 + 0.0833 * float(y));
                    float zz = texture(uDepth, uv).r;
                    if (zz >= 1.0 || linearDepth(zz) > 25.0) continue;
                    vec3 p = scenePosIn(uv, zz);
                    if (planIndoorSeen(p, eye.y) < 0.0 || planLevel(p, -0.3) < 0 || planLevel(p, 0.3) > 0) continue;
                    if (length(eye.xz - p.xz - relW) > 4.0) continue;
                    sI += clamp(dot(texture(uColor, uv).rgb / max(texture(uAlbedo, uv).rgb, vec3(0.27)), LUMA), 0.0, 2.0);
                    sN += 1.0;
                }
            found = true;
            wNow = mod(eyeW + relW, 256.0);
            lNow = sN >= 3.0 ? sI / sN : (nA > 0.0 ? 0.5 * illA / nA : 0.0);
        } else if (camBelow && nA >= 3.0 && wA > 1e-4) {
            found = true;
            wNow = mod(eyeW + sumA / wA, 256.0);
            lNow = illA / nA;
        }
        float dt = max(uFrameSeconds, 0.0);
        vec4 outV = was2;
        if (found) {
            vec2 dW = wNow - was2.xy;
            dW -= 256.0 * floor(dW / 256.0 + 0.5);
            bool same = was2.a > 0.01 && length(dW) < 3.0;
            if (same || was2.a <= 0.01) {
                outV.xy = same ? mod(was2.xy + dW * (1.0 - exp(-dt / 0.4)), 256.0) : wNow;
                outV.z = same ? mix(was2.z, lNow, 1.0 - exp(-dt / 0.5)) : lNow;
                outV.a = min((same ? was2.a : 0.0) + dt / 0.4, 1.0);
            } else {
                // another place: the one kept fades out first (~0.3 s), so a speck of light in one frame (Viewpoint
                // leaves bright slivers at the seams of a cellar's ceiling) cannot move it
                outV.a = max(was2.a - dt / 0.3, 0.0);
            }
        } else {
            // out of sight: kept as it is while the player is near (the lighting is read again as soon as the stairwell
            // is back in the frame), gone within ~1 s once the player is 10-14 m away
            vec2 dP = eyeW - was2.xy;
            dP -= 256.0 * floor(dP / 256.0 + 0.5);
            outV.a = max(was2.a - dt * smoothstep(10.0, 14.0, length(dP)), 0.0);
        }
        fragColor = outV;
        return;
    }
    // texel 1: Viewpoint's eye corrects exposure within ~1 s towards the frame average (more inside a building than
    // outdoors), so the same wall brightens when you look at the floor and darkens when you look at a window or the sky.
    // This keeps a ~6 s memory of that exposure; oc_grade evens out the difference.
    if (gl_FragCoord.x > 1.0) {
        float lgE = log(max(uExposure, 1e-6)) / log(10.0);
        vec4 was1 = texelFetch(uOcFramePrevious, ivec2(1, 0), 0);
        bool ok1 = uPreviousValid > 0.5 && was1.a > 0.5 && uExposure > 0.0;
        // A gap past the +-0.3 that Steady eyes evens out (oc_grade step 7g2) is not a glance but a teleport, a skip of
        // time or a loaded game: Viewpoint's eye has moved on, and a memory left at the old exposure held the picture up
        // to 1.6x too bright (or too dark) for a quarter of a minute. Down to that margin the memory catches up within
        // ~0.5 s, then keeps its ~6 s, so a glance up or down is evened out as before.
        float tau1 = mix(6.0, 0.5, smoothstep(0.3, 0.45, abs(lgE - was1.r)));
        // In fast motion (driving, lib/oc_move.glsl) Viewpoint's eye changes all the time with shade and sky in the frame,
        // and a 6 s memory evening it out made the brightness drift on its own; there the memory follows within ~1 s.
        tau1 = mix(tau1, min(tau1, 1.0), ocMoveK());
        float k1 = ok1 ? 1.0 - exp(-max(uFrameSeconds, 0.0) / tau1) : 1.0;
        float kRoom = uPreviousValid > 0.5 ? 1.0 - exp(-max(uFrameSeconds, 0.0) / 0.5) : 1.0;
        // the player in a building, from the floor plan at the feet (this mod's Java part), not from points of the frame:
        // the frame's "indoors" (texel 0) follows the camera and drops in a doorway when the player turns to the street.
        // (ocFeetIndoors). Smoothed like "indoors", so crossing a threshold is a fade, not a step. Without the Java part the
        // frame's "indoors".
        float inBld = texelFetch(uOcFramePrevious, ivec2(0), 0).g;
        float feet = ocFeetIndoors();
        if (feet >= 0.0) inBld = feet;
        // (the last hundredth is taken in one step: in rgba16f a step of the smoothing near 1 at a high frame rate is below
        //  the format's precision, and the value stopped at ~0.97 instead of 1)
        float inS = clamp(ocKeep(was1.g, inBld, kRoom), 0.0, 1.0);
        if (abs(inBld - inS) < 0.01) inS = inBld;
        // the lit part of the player's room, already through the "room is lit" threshold (0.15..0.3 of the game's light),
        // moved towards it at a steady pace: the full change takes ROOM_FADE_S seconds and the grade eases it in and out.
        // Smoothing the raw light and thresholding it afterwards packed the whole change into ~0.1 s, so
        // stepping into a lit or dark room flashed.
        const float ROOM_FADE_S = 1.0;
        float roomT = smoothstep(0.15, 0.3, max(uOcRoomLight, 0.0));
        float roomW = clamp(was1.b, 0.0, 1.0), roomStep = max(uFrameSeconds, 0.0) / ROOM_FADE_S;
        float roomS = (uPreviousValid > 0.5 && !isnan(was1.b) && !isinf(was1.b))
                    ? roomW + clamp(roomT - roomW, -roomStep, roomStep) : roomT;
        fragColor = vec4(ocKeep(was1.r, lgE, k1), inS, roomS, uExposure > 0.0 ? 1.0 : 0.0);
        return;
    }
    gInv = uInvPlainViewProjection;
    float day = clamp(uSunStrength, 0.0, 1.0) * (1.0 - uNight);
    float inside, under = 0.0;
    int lvHere = 0;               // lowest floor at the player (the floor they stand on)
    {
        float nIn = 0.0, nKnown = 0.0, nUnder = 0.0;
        lvHere = 99;
        for (int y = 0; y < 3; y++)
            for (int x = 0; x < 4; x++) {
                vec2 uv = vec2(0.35 + 0.1 * float(x), 0.22 + 0.16 * float(y));
                float zz = texture(uDepth, uv).r;
                if (zz >= 1.0 || linearDepth(zz) > 10.0) continue;
                vec3 p = scenePosIn(uv, zz);
                float pi = planIndoor(p);
                if (pi < 0.0) continue;
                nKnown += 1.0; nIn += pi;
                // underground: the point is below zero on both sides of the boundary (a cellar ceiling lies at zero and does not count)
                if (planLevel(p, 0.3) < 0) nUnder += 1.0;
                lvHere = min(lvHere, planLevel(p, 0.3));
            }
        float old = (uEyeSky > 0.0 ? (1.0 - smoothstep(0.55, 0.95, uEyeSky)) : 0.0) * (1.0 - smoothstep(0.15, 0.4, viewOpenness()));
        // an eye under open sky (uEyeSky = 1) is always outdoors: next to a house wall the samples hit the building's squares
        float eyeRoof = uEyeSky > 0.0 ? (1.0 - smoothstep(0.85, 0.98, uEyeSky)) : 1.0;
        inside = nKnown >= 3.0 ? smoothstep(0.3, 0.7, nIn / nKnown) * eyeRoof : old;
        under = nKnown >= 3.0 ? smoothstep(0.2, 0.5, nUnder / nKnown) : 0.0;
        if (nKnown < 3.0) lvHere = 0;
        // with this mod's Java part the character's floor is certain (feet at the game's floor height, without
        // terrain sculpting). Viewpoint's terrain sculpting lowers a river bank or a valley below level 0, and the points
        // near the player would come out "underground" (the underground step 7a2 in oc_grade.frag would darken the picture).
        if (uOcPlayer.w > 0.5) {
            float pzF = (uOcPlayer.y + uSceneOrigin.y) / LEVEL_H;
            lvHere = int(floor(pzF + 0.1));
            if (pzF > -0.5) under = 0.0;
        } else {
            // without this mod's Java part (fallback): the camera height decides, as in oc_air (ground mist). Floor-plan
            // points at the player are lowered by the terrain sculpting too, so on a river bank or in a valley the plan
            // alone would report "underground". Underground only while the camera itself is below height -1 (scene
            // units); otherwise under = 0 and the floor at the player is at least 0.
            vec4 eW = gInv * vec4(0.0, 0.0, -1.0, 1.0);
            if (eW.y / eW.w + uSceneOrigin.y >= -1.0) {
                under = 0.0;
                lvHere = max(lvHere, 0);
            }
        }
        // Stepping out of a building, the camera still looks at it, so the samples land on its squares, and the only
        // thing that said "outdoors" was the eye under the sky: Viewpoint's uEyeSky climbs back from ~0.5 to past 0.85
        // over ~2 s, and "indoors" stayed up for ~3 s after the door. Step 1d of oc_grade then kept the moonlit yard at
        // up to a fifth of its brightness, a slow fade from dark the wrong way round (Viewpoint's own eye gives a brighter
        // yard for a moment). With the feet outdoors by the plan the frame is outdoors (smoothed as below, ~0.5 s), as
        // entering is: there "indoors" starts once the eye is under the roof. Without the Java part as before.
        float feet = ocFeetIndoors();
        if (feet >= 0.0) inside *= smoothstep(0.0, 0.2, feet);   // (one point of five indoors: the doorway is still the house)
        inside = max(inside, under);
    }

    // night background for the lamp mask: the lower quartile of light strength from 16 points of the frame.
    // At night the background counts only points on surfaces (near geometry), without the sky and the far world: the night
    // sky "lights" almost nothing, so with it the lamp mask would switch with the camera pitch and street-lamp light would
    // flicker. By day all points count; it switches once at dusk and once at dawn.
    // (one array and one sort: a second array makes the pass much slower)
    bool skipSky = day < 0.5;
    float amb[16];
    int nUse = 0;
    for (int i = 0; i < 16; i++) {
        vec2 q = vec2(0.125 + 0.25 * float(i % 4), 0.125 + 0.25 * float(i / 4));
        vec3 ac = texture(uColor, q).rgb, aa = texture(uAlbedo, q).rgb;
        bool use = !skipSky || texture(uDepth, q).r < 1.0;
        amb[i] = use ? dot(ac / max(aa, vec3(0.27)), LUMA) : 1e3;
        if (use) nUse++;
    }
    for (int i = 0; i < 16; i++)
        for (int j = 0; j < 15 - i; j++)
            if (amb[j] > amb[j + 1]) { float tmp = amb[j]; amb[j] = amb[j + 1]; amb[j + 1] = tmp; }
    // reading the lower quartile with a loop over constant indices: amb[qs] with a variable index pushed the array out of
    // registers into memory and the whole sort runs several times slower
    int qs = nUse >= 8 ? 3 : nUse / 4;
    float a0 = 0.0, a1 = 0.0;
    for (int k = 0; k < 16; k++) { if (k == qs) a0 = amb[k]; if (k == qs + 1) a1 = amb[k]; }
    float ambient = nUse >= 2 ? max(0.5 * (a0 + a1), 0.02) : 0.02;

    // smoothing over time: the background on a log scale (it changes by orders of magnitude), indoors and underground
    // directly; the floor without smoothing. First frame, camera cut or jump - no history.
    vec4 was = texelFetch(uOcFramePrevious, ivec2(0), 0);
    bool ok = uPreviousValid > 0.5 && was.r > 0.0;
    float k = ok ? 1.0 - exp(-max(uFrameSeconds, 0.0) / 0.25) : 1.0;
    float ambS = exp(ocKeep(log(max(was.r, 1e-4)), log(ambient), k));
    // indoors and underground slower than the background: the character walks through a door in about half a second
    float kIn = ok ? 1.0 - exp(-max(uFrameSeconds, 0.0) / 0.5) : 1.0;
    fragColor = vec4(ambS, ocKeep(was.g, inside, kIn), ocKeep(was.b, under, kIn), float(lvHere));
}
