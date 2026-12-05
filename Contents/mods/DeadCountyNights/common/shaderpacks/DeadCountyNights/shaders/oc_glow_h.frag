#version 330
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the lamps' glow in dense fog (oc_glow.frag), blurred across. Original code, GPL v3.

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uOcGlow;

#include "lib/oc_glow.glsl"

void main() {
    fragColor = ocGlowBlur(uOcGlow, vUv, vec2(1.0, 0.0));
}
