#ifndef OC_HEADLIGHTS_GLSL
#define OC_HEADLIGHTS_GLSL
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - stronger low beams for cars. Original code, GPL v3; nothing of Viewpoint's is in this file.
//
// Viewpoint's low beam is a narrow hot spot just under the lamp's axis with a faint spill, and its light falls with the
// square of the distance and with the angle at which it meets the road. On the road that leaves a bright patch 1-3 m
// from the bumper, almost nothing past it, and nothing on the verge; on wet asphalt, which is darker, the road is black.
// This adds a second, broad beam on surfaces: it starts at the bumper, keeps its strength over the first metres, reaches
// further, takes in the verge and ends softly. It is worked out as the light wanted on the surface at each distance, not
// as a lamp's candlepower, so that the road is lit evenly without burning out what stands close to the car.
//
// Two programs use it: Viewpoint's surface lighting (this mod's Java part adds a call to spotLight in Viewpoint's
// lib/spots.glsl, HeadlightsLogic) and this pack's light accounting (ocHeadlightsOpen in oc_grade.frag). The light of the
// lamps in the air and on falling rain is Viewpoint's own and does not change, so rain and fog do not turn white.
// Without the Java part uOcHeadlights is 0 and nothing is added.

// Night: Headlights, the pack's slider (0: Viewpoint's own headlights). Read through a function, not in another macro:
// see ocVpExposure in lib/oc_light.glsl.
#ifndef OPTION_OC_HEADLIGHTS
#define OPTION_OC_HEADLIGHTS 1.0
#endif
float ocHeadlightOption() { return float(OPTION_OC_HEADLIGHTS); }

uniform float uOcHeadlights;            // the weather's share: 0.17 on a dry road, 1.4 on a soaked one, 0 in dense fog and by day
                                        // (this mod's Java part, HeadlightsLogic.weather); 0 without the Java part
#ifndef OC_PLAYER_UNIFORM
uniform vec4 uOcPlayer;                 // the player's feet in the scene, w = 1 when known (this mod's Java part)
#endif

// The share of the last spotLight() that is Viewpoint's own (1: nothing added). Viewpoint multiplies the light of a spot
// by the mirror reflection on a wet road (spotHighlight in its light.frag). The added light is worked out for the rough
// road only: in the reflection of an oncoming car it burnt a white band across the road, so it is taken out there. Seen
// from behind the lamps (one's own car) the reflection is faint and part of the look, and it stays.
#define OC_HEAD_PLAIN                   // tells light.frag that ocHeadGlint is there
float ocHeadPlain = 1.0;

// What the reflection takes of the light. axis: the lamp's direction; v: from the point to the eye.
float ocHeadGlint(vec3 axis, vec3 v) { return mix(1.0, ocHeadPlain, smoothstep(-0.6, 0.0, dot(axis, v))); }

const float OC_HEAD_POWER = 0.021;      // the added light at its strongest, some 10 m ahead, as a share of the lamp's colour
const float OC_HEAD_NEAR = 0.5;         // the share of it at the bumper, where Viewpoint's own beam is bright already
const float OC_HEAD_HALF = 30.0;        // metres at which half of it is left
const float OC_HEAD_END_FROM = 26.0;    // it goes out between these distances from the lamp (for a lamp in full order)
const float OC_HEAD_END = 42.0;
const float OC_HEAD_REACH = 50.0;       // Viewpoint's reach of a lamp in full order; a worn lamp's shorter one shortens this
const float OC_HEAD_WIDE = 0.65;        // tangent of the angle to the side where half of it is left
const float OC_HEAD_LIFT = 0.3;         // see ocHeadlightFacing
// Viewpoint lights only its near ground with the spots, and that ground can end 41-45 m from the player (measured in
// Riverside); past it comes its far world, which no spot lights. The added light has to be gone by then, or the lit road
// would stop in a hard line across the frame, whichever car the lamp is on.
const float OC_GROUND_FROM = 24.0, OC_GROUND_END = 41.0;

// The added light of one low beam at a point, before the surface's facing and the shadow, as a share of the lamp's
// colour. axis, up: the lamp's direction and the car's up; l, dist: the unit direction and the distance from the lamp to
// the point pos; wear: 0 a new bulb .. 1 worn out; reach: the lamp's reach in Viewpoint's record.
float ocHeadlightExtra(vec3 axis, vec3 up, float wear, float reach, vec3 l, float dist, vec3 pos) {
    float power = ocHeadlightOption() * uOcHeadlights;
    float along = dot(l, axis);
    if (power <= 0.0 || along <= 0.05) return 0.0;
    float x = dot(l, cross(axis, up)) / along, y = dot(l, up) / along;
    float d = dist / clamp(reach / OC_HEAD_REACH, 0.2, 1.0);
    if (d >= OC_HEAD_END) return 0.0;
    float r = d / OC_HEAD_HALF, side = (x - 0.03) / OC_HEAD_WIDE;
    float far = (1.0 - smoothstep(OC_HEAD_END_FROM, OC_HEAD_END, d)) / (1.0 + r * r)
              * mix(OC_HEAD_NEAR, 1.0, smoothstep(1.0, 11.0, dist));
    // (Viewpoint's shadow map of the lamp ends at a tangent of 1.09 to the side and 0.7 down: nothing is added past it)
    float wide = (1.0 - smoothstep(0.75, 1.07, abs(x))) * smoothstep(-0.7, -0.4, y) / (1.0 + side * side * side * side);
    // a low beam's cut-off, softer than Viewpoint's: full on the road, a little of it up to a person's chest
    float cut = mix(0.04, 1.0, 1.0 - smoothstep(0.015, 0.1, y));
    float ground = uOcPlayer.w > 0.5 ? 1.0 - smoothstep(OC_GROUND_FROM, OC_GROUND_END, length(pos.xz - uOcPlayer.xz)) : 1.0;
    return OC_HEAD_POWER * power * (1.0 - 0.6 * wear) * far * wide * cut * ground;
}

// How much of the added light a surface takes. facing: the cosine Viewpoint uses. A headlight meets the road at a few
// degrees and that cosine leaves 2-5 % of its light; real asphalt gives far more back to the driver, as its grains stand
// up out of the road and face the lamp. So ground under the beam gets OC_HEAD_LIFT on top.
float ocHeadlightFacing(vec3 n, vec3 l, float facing) {
    return max(facing, 0.0) + OC_HEAD_LIFT * smoothstep(0.6, 0.9, n.y) * smoothstep(0.0, 0.006, -l.y);
}
#endif
