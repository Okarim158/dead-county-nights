// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the blur of the lamps' glow in dense fog (oc_glow_h.frag, oc_glow_v.frag). Original code, GPL v3.
// A Gaussian along one direction at the target's own resolution (a quarter of the screen), sigma OC_GLOW_SIGMA of the
// screen height, to three sigma; two neighbouring texels per read (the texture's linear smoothing, each read placed
// between them by their weights). The gate in alpha (oc_glow.frag) is passed on; 0 = nothing to blur.

#define OC_GLOW_SIGMA 0.035

// What a pixel would show without the flashlight, from the parts of Viewpoint's picture that have no flashlight in
// them: the surface colour in the game's own light (pack input "light": lamps and the night; the beam is Viewpoint's
// own, added on top of it) times k (Viewpoint lets lamp light reach up to 1.35 times the game's), seen through the
// air (through: the alpha of Viewpoint's volume) with the light in that air added (air: its rgb - mostly the halos
// round lamps; the beam's own share there is small), then the filmic curve at Viewpoint's exposure. Only where
// lib/tone_filmic.glsl is included first.
#ifdef DEFAULT_TONE_FILMIC
vec3 ocNoFlash(vec3 albedo, vec3 engine, float k, float through, vec3 air, float exposure) {
    float l;
    return toneFilmic(exposure * (max(albedo, vec3(0.0)) * max(engine, vec3(0.0)) * k * through + max(air, vec3(0.0))), l);
}
#endif

vec4 ocGlowBlur(sampler2D t, vec2 uv, vec2 dir) {
    float gate = texelFetch(t, ivec2(0), 0).a;
    if (gate < 0.001) return vec4(0.0);
    vec2 sz = vec2(textureSize(t, 0));
    float sg = max(OC_GLOW_SIGMA * sz.y, 1.0);
    vec2 st = dir / sz;
    vec3 acc = texture(t, uv).rgb;
    float ws = 1.0;
    for (int i = 1; i <= 32; i++) {
        float x0 = 2.0 * float(i) - 1.0, x1 = x0 + 1.0;
        if (x0 > 3.0 * sg) break;
        float w0 = exp(-x0 * x0 / (2.0 * sg * sg)), w1 = exp(-x1 * x1 / (2.0 * sg * sg));
        float w = w0 + w1, o = (x0 * w0 + x1 * w1) / w;
        acc += (texture(t, uv + st * o).rgb + texture(t, uv - st * o).rgb) * w;
        ws += 2.0 * w;
    }
    return vec4(acc / ws, gate);
}
