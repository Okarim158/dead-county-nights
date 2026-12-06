#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the lamps' glow in dense fog (oc_glow.frag), blurred across (oc_glow_h.frag) and then up and down;
// oc_grade draws it in step 10d. Original code, GPL v3.

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uOcGlowH;

#include "lib/oc_glow.glsl"

void main() {
    fragColor = ocGlowBlur(uOcGlowH, vUv, vec2(0.0, 1.0));
}
