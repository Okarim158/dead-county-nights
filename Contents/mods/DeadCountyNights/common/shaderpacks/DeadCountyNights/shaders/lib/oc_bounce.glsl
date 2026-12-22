// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the flashlight's bounced light stops at walls. Original code, GPL v3; nothing of Viewpoint's is in
// this file. What it is for: lib/oc_walls.glsl. The Java part (WallLightLogic) includes it in Viewpoint's
// lib/flash_bounce.glsl, where Viewpoint's flashlight (lib/spots.glsl) is known already.
#ifdef OC_WALLS
#ifndef OC_BOUNCE
#define OC_BOUNCE 1
#ifndef OC_WALLS_SEER_NEAR
#define OC_WALLS_SEER_NEAR 0.1           // the bounced light is moved this share of the way to the lens, up to SEER_FAR
#endif
#ifndef OC_WALLS_SEER_FAR
#define OC_WALLS_SEER_FAR 0.5
#endif

// Whether the flashlight itself lights the surface, by one look at its shadow map.
bool ocLensSees(vec3 pos, vec3 n) {
  Spot s = spotAt(0);
  if (s.kind != SPOT_TORCH || s.map < 0) return false;
  vec3 d = pos - s.pos;
  float dist = max(length(d), 1.0e-4);
  return dot(d, s.axis) > s.cone * dist && dot(d, n) < 0.0 && spotShadow(s, pos, n, dist, false) > 0.5;
}

// One light of the flashlight's bounce at the surface pos, n: `light` is what it gives without walls, and what is too weak
// to be seen stays as it is. The first one that is not looks whether anything stands between the lens and the surface,
// in the shadow map and, for a surface the flashlight does not light, on the plan (kept in `walled` for the others, x: -1
// not looked yet, y: the ground's height). Where nothing does, the surface is in the room the light is thrown about in and
// gets all of it, without a look at the lights one by one, which on every pixel cost 2.5 ms a frame.
//
// Such a light is the mean of the surfaces in a part of the beam, so with a doorway or a corner in that part it can stand
// in a wall or behind it. All those surfaces were seen from `seer` (the flashlight's lens, for the second bounce the eye),
// so the line is taken from a point on the way to it, a different one from pixel to pixel: the edges of the 24 shadows
// would show as stripes on a wall round a corner.
vec3 ocBounceSight(vec3 light, vec3 place, vec3 face, vec3 lens, vec3 seer, vec3 pos, vec3 n, inout vec2 walled) {
  if (max(light.r, max(light.g, light.b)) < OC_WALLS_LEAST) return light;
  vec3 to = pos + n * OC_WALLS_OFF;
  if (walled.x < 0.0 && ocLensSees(pos, n)) walled.x = 0.0;
  if (walled.x < 0.0) {
    walled.y = ocWallLift(pos);
    walled.x = ocSightBetween(lens, to, walled.y) < 0.999 ? 1.0 : 0.0;
  }
  if (walled.x == 0.0) return light;
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 from = mix(place + face * OC_WALLS_OFF, seer, mix(OC_WALLS_SEER_NEAR, OC_WALLS_SEER_FAR, noise));
  return light * ocSightBetween(from, to, walled.y);
}
#endif
#endif
