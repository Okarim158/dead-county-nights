#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the light of lamps and lit windows that dense fog scatters at night, at a quarter of the screen's
// resolution. Original code, GPL v3.
// In dense fog at night with mains power oc_grade (step 1b2) lets the fog cover lamps, lit shop fronts and windows like
// everything else, so what is left of them beyond a few metres is the light the fog scatters round them: a soft glow,
// not the lamp. This pass collects that light; oc_glow_h.frag and oc_glow_v.frag blur it (a Gaussian a few degrees
// wide) and oc_grade draws it in step 10d. Gathering it in oc_grade itself (a few dozen points round each pixel) drew
// a small lamp as a ring of dots, one per point that hit it.
// Each texel takes the 4 x 4 pixels under it: the bright ones (Viewpoint's picture at 0.15-0.5 of white and up: lamps,
// lit windows and fronts; a clipped pixel counts three times, as it stands for more light than 8 bits hold), weighted
// by how much of their light the fog scatters towards the eye on the way: tau x e^-tau, tau the fog's optical depth to
// the source (oc_grade's night fog). Nothing for a source within ~1 m, the most at one optical depth (~5 m at night
// in dense fog), a third of that at 3 (~15 m), almost nothing beyond 25 m - far lamps sink into the fog. In the
// flashlight's cone a pixel gives what it would show without the flashlight (ocNoFlash: the game's own light on it and
// Viewpoint's light in the air in front of it, the lamp's halo there, none of which hold the beam), never more than it
// shows: so a lamp in the beam keeps the glow it has outside it (the flashlight does not cast a shadow over it), and
// the beam's spot does not glow like a lamp. Sky and Viewpoint's far world (no near depth) give nothing.
// Output (rgba16f, 1/4 of the screen): rgb = the light to scatter, a = the gate (dense fog x night x mains power; 0 =
// nothing to do, the blur passes and oc_grade skip it).

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform mat4 uPlainViewProjection;
uniform mat4 uInvPlainViewProjection;   // (Viewpoint, every pack pass)
uniform vec2 uSceneFog;          // Viewpoint's fog: y = its far end (as in oc_grade's ocThickFog)
uniform float uNight, uRainStrength, uSnowStrength;
uniform float uTWActive, uTWRain, uTWStorm, uTWSnow;
uniform vec4 uOcPlayer;          // player's feet in the scene (w = 1 when set by this mod's Java part, else 0)
uniform float uOcGridPower;      // 1 while mains power reaches the player's square (this mod's Java part; 0 without it)
uniform float uOcFlashlight;     // 1 while the player has a flashlight on (this mod's Java part; 0 without it)
uniform sampler2D uAlbedo;       // surface colour without light
uniform sampler2D uLight;        // the game's own light on the surface (lamps and the night; not the flashlight)
uniform sampler2D uVolume;       // Viewpoint's light in the air (rgb: lamp halos, the beam) and its transmittance (a)
uniform float uExposure;         // Viewpoint's exposure this frame

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

#include "lib/tone_filmic.glsl"
#include "lib/oc_glow.glsl"

void main() {
    // the gate: oc_grade's dense fog (ocThickFog with a visual range under ~15-30 m) at night with mains power
    float rain = clamp(max(uRainStrength, uTWActive * max(uTWRain, uTWStorm)), 0.0, 1.0);
    float fall = max(rain, max(uSnowStrength, uTWActive * uTWSnow));
    float end = uSceneFog.y;
    float thick = end > 1.0 ? (1.0 - smoothstep(220.0, 320.0, end)) * (1.0 - smoothstep(0.05, 0.3, fall)) : 0.0;
    float range = clamp(0.28 * end, 8.0, 90.0);
    float gate = thick * (1.0 - smoothstep(15.0, 30.0, range)) * smoothstep(0.3, 0.8, uNight) * clamp(uOcGridPower, 0.0, 1.0);
    if (gate < 0.001 || abs(determinant(uPlainViewProjection)) < 1e-12) { fragColor = vec4(0.0); return; }
    // the fog's extinction as oc_grade step 1b2 has it at night
    float sigma = 3.912 / range * mix(1.0, 0.6, smoothstep(0.1, 0.7, uNight));
    mat4 inv = uInvPlainViewProjection;
    vec4 eN = inv * vec4(0.0, 0.0, -1.0, 1.0), eF = inv * vec4(0.0, 0.0, 1.0, 1.0);
    vec3 cam = eN.xyz / eN.w;
    vec3 fwd = normalize(eF.xyz / eF.w - cam);
    vec3 eye = uOcPlayer.w > 0.5 ? uOcPlayer.xyz + vec3(0.0, 1.6, 0.0) : cam;
    float flash = step(0.5, uOcFlashlight);
    vec2 full = vec2(textureSize(uColor, 0));
    ivec2 base = ivec2(floor(vUv * full)) - ivec2(2);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 16; i++) {
        ivec2 p = clamp(base + ivec2(i & 3, i >> 2), ivec2(0), ivec2(full) - 1);
        vec3 s = max(texelFetch(uColor, p, 0).rgb, 0.0);
        if (dot(s, LUMA) <= 0.15) continue;
        vec2 uv = (vec2(p) + 0.5) / full;
        float z = texture(uDepth, uv).r;
        if (z >= 1.0) continue;
        vec4 w = inv * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        vec3 pos = w.xyz / w.w;
        float tau = sigma * max(length(pos - eye) - 1.0, 0.0);
        float beam = flash * smoothstep(0.8, 0.88, dot(normalize(pos - cam), fwd));
        if (beam > 0.0) {
            vec4 air = texture(uVolume, uv);
            if (!(air.a > 0.02 && air.a <= 1.0)) air = vec4(0.0, 0.0, 0.0, 1.0);   // no volume drawn: clear air
            s = mix(s, min(s, ocNoFlash(texture(uAlbedo, uv).rgb, texture(uLight, uv).rgb, 1.0, air.a, air.rgb, uExposure)), beam);
        }
        float lit = smoothstep(0.15, 0.5, dot(s, LUMA));
        float hot = smoothstep(0.85, 1.0, max(s.r, max(s.g, s.b)));
        acc += s * lit * (1.0 + 2.0 * hot) * 2.718 * tau * exp(-tau);
    }
    fragColor = vec4(acc / 16.0, gate);
}
