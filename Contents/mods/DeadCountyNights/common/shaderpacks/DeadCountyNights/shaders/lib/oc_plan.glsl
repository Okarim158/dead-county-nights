#ifndef OC_PLAN
#define OC_PLAN
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - Viewpoint's floor plan and the position of scene points (shared by oc_frame and oc_grade).
// Original code, GPL v3. The including file declares before it: uDepth, uCamera, uFloorPlan, uPlanCorner, uSceneOrigin
// and linearDepth().
// Floor plan (Viewpoint's data, our own reading): channel r = known square (bit 30), g = exists (bit 0) / outdoor part
// (bit 7). A square is "in a building" when it exists, is not outdoor and has something above it (ceiling, roof).
// Floor from height: 1 floor = sqrt(6) scene units. Floors and ceilings lie exactly on the boundary between floors, so a
// point is checked 0.3 above and 0.3 below (a floor belongs to the storey above it, a ceiling to the one below).
const int PLAN_N = 128, PLAN_LV = 5;
const float LEVEL_H = 2.449490;
int planLevel(vec3 p, float lift) { return int(floor((p.y + uSceneOrigin.y + lift) / LEVEL_H)); }
uvec2 planCell(ivec2 sq, int lv) {
    ivec3 at = ivec3(sq, lv) - ivec3(uPlanCorner);
    if (any(lessThan(at, ivec3(0))) || any(greaterThanEqual(at, ivec3(PLAN_N, PLAN_N, PLAN_LV)))) return uvec2(0u);
    return texelFetch(uFloorPlan, ivec3(sq & (PLAN_N - 1), (lv + 40) % PLAN_LV), 0).rg;
}
// -1 = unknown (outside the plan), 0 = outdoors, 1 = in a building
float planIndoorLv(ivec2 sq, int lv) {
    uvec2 s = planCell(sq, lv);
    if ((s.r & 1073741824u) == 0u) return -1.0;
    bool in_ = (s.g & 1u) != 0u && (s.g & 128u) == 0u && (planCell(sq, lv + 1).g & 1u) != 0u;
    return in_ ? 1.0 : 0.0;
}
float planIndoor(vec3 p) {
    ivec2 sq = ivec2(floor(-(uSceneOrigin.x + p.x)), floor(-(uSceneOrigin.z + p.z)));
    return max(planIndoorLv(sq, planLevel(p, 0.3)), planIndoorLv(sq, planLevel(p, -0.3)));
}
// the same for a point of the picture seen from the height eyeY: a surface seen from above belongs to the storey above the
// boundary (a floor, a road), one seen from below to the storey below it (a ceiling). planIndoor counts both sides, which
// is right for "is there a room here", but makes a road over a sewer or a tunnel "a room" for what it looks like.
float planIndoorSeen(vec3 p, float eyeY) {
    ivec2 sq = ivec2(floor(-(uSceneOrigin.x + p.x)), floor(-(uSceneOrigin.z + p.z)));
    return planIndoorLv(sq, planLevel(p, eyeY >= p.y ? 0.3 : -0.3));
}
mat4 gInv;                       // inverse of the camera projection, computed once per pixel at the start of main
vec3 scenePos(vec2 uv, float zz) {
    vec4 w = gInv * vec4(uv * 2.0 - 1.0, zz * 2.0 - 1.0, 1.0);
    return w.xyz / w.w;
}
// point moved ~0.35 towards the camera: walls lie on square boundaries and without it a wall pixel jumped between the
// room and the outdoors (vertical brightness seams with a dotted transition)
vec3 scenePosIn(vec2 uv, float zz) {
    vec4 w = gInv * vec4(uv * 2.0 - 1.0, zz * 2.0 - 1.0, 1.0);
    vec4 e = gInv * vec4(uv * 2.0 - 1.0, -1.0, 1.0);
    vec3 p = w.xyz / w.w;
    return p + normalize(e.xyz / e.w - p) * 0.35;
}

// how much of the frame is "outdoors": sky or anything further than 12 m (a 4 x 4 grid over the upper two thirds of the
// screen). Under a roof without walls (gazebo, shelter, porch) you see the outdoors, in a room only through windows.
float viewOpenness() {
    float open = 0.0;
    for (int y = 0; y < 4; y++)
        for (int x = 0; x < 4; x++) {
            vec2 uv = vec2(0.125 + 0.25 * float(x), 0.33 + 0.18 * float(y));
            float zz = texture(uDepth, uv).r;
            if (zz >= 1.0 || linearDepth(zz) > 12.0) open += 1.0;
        }
    return open / 16.0;
}
#endif
