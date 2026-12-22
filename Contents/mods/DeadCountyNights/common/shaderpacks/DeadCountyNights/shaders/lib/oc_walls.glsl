// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - light that stops at walls. Original code, GPL v3; nothing of Viewpoint's is in this file.
//
// Two of Viewpoint's lights go through walls. The light a flashlight throws back from what it hits (lib/flash_bounce.glsl:
// 24 small lights standing on the lit surfaces) is added to every surface that faces them, whatever stands between: with
// the big yellow flashlight (Base.Torch, five times the others) the room behind a wall came out at 50 of 255 while the
// flashlight pointed away from that wall. And a lamp without a shadow map (s.map < 0: the cars beyond the number set in
// Viewpoint's "Headlight shadows") lights the inside of a house as if the house were not there.
//
// Both are now taken through Viewpoint's own plan of the floors (lib/floor_plan.glsl, the one its lamps in houses use):
// along the straight line from the light to the point every wall stops the light, a closed door lets 15 % through, a
// curtain a third, a window, an open door and squares the plan does not know all of it. On the way to another storey a
// floor stops it, a stairwell does not. A lamp with a shadow map is left to its map.
//
// The Java part (WallLightLogic) includes this file in light.frag, the one program that adds these lights to the surfaces.
// OC_WALLS tells the lines it puts into Viewpoint's lib/spots.glsl (ocWallSight, the lamps) and lib/flash_bounce.glsl
// (lib/oc_bounce.glsl, the bounced light) that it is there.
#ifndef OC_WALLS
#define OC_WALLS 1
#include "lib/floor_plan.glsl"

#ifndef OC_WALLS_STEPS
#define OC_WALLS_STEPS 48                // squares looked at on one storey, at most (past them the light counts as let through)
#endif
#ifndef OC_WALLS_LEAST
#define OC_WALLS_LEAST 4.0e-3            // light weaker than this on the surface is let through: it is not seen even at night
#endif
#ifndef OC_WALLS_OFF
#define OC_WALLS_OFF 0.25                // metres off the surface at both ends, so that no point stands in a wall
#endif

// From one point of a storey to another, in squares of the world.
float ocStoreySight(vec2 from, vec2 to, int level) {
  ivec2 cell = ivec2(floor(from)), end = ivec2(floor(to));
  if (cell == end) return 1.0;
  vec2 way = to - from, span = 1.0 / max(abs(way), vec2(1.0e-6));
  ivec2 walk = ivec2(way.x > 0.0 ? 1 : -1, way.y > 0.0 ? 1 : -1);
  int dirX = walk.x > 0 ? PLAN_EAST : PLAN_WEST, dirY = walk.y > 0 ? PLAN_SOUTH : PLAN_NORTH;
  vec2 next = vec2(walk.x > 0 ? float(cell.x + 1) - from.x : from.x - float(cell.x),
                   walk.y > 0 ? float(cell.y + 1) - from.y : from.y - float(cell.y)) * span;
  uvec2 here = planSquare(cell, level);
  float seen = 1.0;
  for (int k = 0; k < OC_WALLS_STEPS && cell != end && seen > 0.0; k++) {
    bool alongX = cell.y == end.y || (cell.x != end.x && next.x < next.y);
    if (alongX) { cell.x += walk.x; next.x += span.x; } else { cell.y += walk.y; next.y += span.y; }
    uvec2 there = planSquare(cell, level);
    seen *= planStepOf(here, there, alongX ? dirX : dirY);
    here = there;
  }
  return seen;
}

// How much of a light at one point of the scene gets to another past walls and floors. lift: from the scene's height to
// the height over the plan's ground floor.
float ocSightBetween(vec3 from, vec3 to, float lift) {
  vec2 a = -(uSceneOrigin.xz + from.xz), b = -(uSceneOrigin.xz + to.xz);
  float ha = from.y + lift, hb = to.y + lift;
  int level = int(floor(ha / SQRT6 + 0.01)), last = int(floor(hb / SQRT6 + 0.01));
  float seen = 1.0;
  for (int k = 0; k < PLAN_LEVELS && level != last; k++) {
    int over = last > level ? level + 1 : level;                         // the storey whose floor is crossed
    float plane = float(over) * SQRT6;
    vec2 at = mix(a, b, clamp((plane - ha) / (hb - ha), 0.0, 1.0));
    seen *= ocStoreySight(a, at, level);
    // (an end right at the floor's height is on its near side as much as on the far one)
    if ((planSquare(ivec2(floor(at)), over).y & PLAN_EXISTS) != 0u)
      seen *= 1.0 - smoothstep(0.02, 0.2, min(abs(ha - plane), abs(hb - plane)));
    if (seen <= 0.0) return 0.0;
    a = at;
    ha = plane;
    level += last > level ? 1 : -1;
  }
  return seen * ocStoreySight(a, b, level);
}

float ocWallLift(vec3 pos) { return planHeightAt(pos) - pos.y; }

// A lamp without a shadow map at `lamp`, the surface at pos with the normal n.
float ocWallSight(vec3 lamp, vec3 pos, vec3 n) {
  return ocSightBetween(lamp, pos + n * OC_WALLS_OFF, ocWallLift(pos));
}
#endif
