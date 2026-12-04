#ifndef OC_LOOK
#define OC_LOOK
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - the Look option (ocLook): a few fixed shifts on top of the player's own sliders, chosen as a
// whole. It changes only how the picture looks, never what it costs, so every look works on every quality preset. The
// sliders keep their values; Default changes nothing (oc_grade skips the look step entirely) except the circle round
// the feet in total darkness, which every look sets (LOOK_CIRCLE, LOOK_SOFT).
// Viewpoint defines OPTION_OC_LOOK as the index of the chosen value and OPTION_OC_LOOK_<VALUE> for each value of the
// choice; without them (an older Viewpoint, or the file read on its own) the look is Default.
#ifndef OPTION_OC_LOOK
#define OPTION_OC_LOOK 0
#endif
#ifndef OPTION_OC_LOOK_DEFAULT
#define OPTION_OC_LOOK_DEFAULT 0
#define OPTION_OC_LOOK_SILENT 1
#define OPTION_OC_LOOK_KINDER 2
#define OPTION_OC_LOOK_BLACKOUT 3
#endif

// LOOK_SAT    colour kept by day (1: unchanged)          LOOK_DRAB  the grey that colour fades to (brownish: drab)
// LOOK_FOG    share of a light fog far away by day (outdoors, above ground, from ~6 m away; also low over the horizon)
// LOOK_FOGR   visual range of that fog (m): how fast it thickens with the distance
// LOOK_FOGL   brightness of the fog, times the light of Viewpoint's mist on the screen
// LOOK_SKY    share of grey in the day sky (0: the sky as Viewpoint and the pack draw it)
// LOOK_SUN    brightness kept in daylit highlights (a duller sun)
// The night shifts work only at night (LOOK_NW, from Viewpoint's uNight: none by day, also not on a rainy day):
// LOOK_NIGHT  night lift: like a gamma (+ brighter, - darker)
// LOOK_NEAR   night gain near the player (up to ~3 m from the eyes; 1: unchanged), falling to LOOK_FAR from ~10 m on
//             (the far world and the sky); the gain fades out in highlights, so lamps and white stay as they are
// LOOK_FULL   share of that gain left under a full moon, whose night is bright already (1: all of it)
// LOOK_SIGHT  sight radius in total darkness, times the ocDarkSight slider
// LOOK_FLOOR  what stays visible beyond that radius, times the pack's own floor
// LOOK_CIRCLE how bright the middle of that circle is, times Viewpoint's own picture (1: as Viewpoint draws it)
// LOOK_SOFT   how the circle fades out towards its edge: 0 evenly in brightness (most of the fall in the outer half,
//             which reads as a rim), 1 evenly in steps the eye sees (a soft glow that thins out, no rim)
// LOOK_CIRCLE_IN  how far from the feet (m) the middle of the circle reaches before it starts to fade (0.5 if not set)
// LOOK_VP     share of the way from the pack's night to Viewpoint's own night picture, in brightness (0: none)
// LOOK_VPCOL  share of the way to the surfaces' own colours at night (0: the pack's night colour)
// LOOK_ROOM_LIT  a room with its lights on at night: its brightness, times the picture graded as by day under the same
//             lamps (1: as bright as that; lower is dimmer). One number for every look; Kinder Nights and Blackout move it
//             further with their own night shifts (LOOK_VP, LOOK_NIGHT) as they move the rest of the night.
// The including file declares uNight before it.
#if OPTION_OC_LOOK == OPTION_OC_LOOK_SILENT
// Silent County: grey and drab by day under a grey sky, a light fog always hanging in the distance (houses a street
// away go misty, the far world fades into the grey of the sky) while the character, the street and the nearest houses
// stay clear; a duller sun. Colour stays, muted (no "eternally grey", no blue filter). The night as in Default (every
// shift fades out as night falls): the pack's night already sinks the distance into darkness, and a fog lit enough to
// be seen at night is the grey veil over the black that the pack takes away. No grain, no VHS.
#define LOOK_SAT 0.45
#define LOOK_DRAB vec3(1.04, 1.0, 0.9)
#define LOOK_FOG 0.85
#define LOOK_FOGR 140.0
#define LOOK_FOGL 1.0
#define LOOK_SKY 0.85
#define LOOK_SUN 0.85
#define LOOK_NIGHT 0.0
#define LOOK_SIGHT 1.0
#define LOOK_FLOOR 1.0
#define LOOK_CIRCLE 0.697
#define LOOK_CIRCLE_IN 1.0
#define LOOK_SOFT 1.0
#elif OPTION_OC_LOOK == OPTION_OC_LOOK_KINDER
// Kinder Nights: a gentler Default, for screens or players for whom Default is too dark. The day as in Default; at
// night about half way between Default and Viewpoint's own night: the street, the houses and the trees further away
// can be made out, still darker than in Viewpoint, with the surfaces' own colours muted (not Viewpoint's blue-green
// cast, no night-vision look); a moonlit sky dark blue instead of black; a slightly wider circle round the feet in
// total darkness. (Its middle at 0.9 of Viewpoint's picture, below the moonlit night's own floor next to the player,
// 0.95: at 1.35 a new moon came out brighter round the feet than a quarter or a gibbous moon - measured on 2 December
// 2026, the feet 17.4 on screen at new moon against 13.7-14.0 with the moon up, the ground 2-10 m ahead 19.0 against
// 16.6-16.9. Viewpoint's own picture at the feet is ~6 % brighter at new moon, its eye wide open, hence below 0.95.)
#define LOOK_SAT 1.0
#define LOOK_DRAB vec3(1.0)
#define LOOK_FOG 0.0
#define LOOK_SUN 1.0
#define LOOK_NIGHT 0.0
#define LOOK_NEAR 1.7
#define LOOK_FAR 1.2
#define LOOK_SIGHT 1.25
#define LOOK_FLOOR 1.0
#define LOOK_CIRCLE 0.9
#define LOOK_FULL 0.5
#define LOOK_VP 0.5
#define LOOK_VPCOL 0.5
#elif OPTION_OC_LOOK == OPTION_OC_LOOK_BLACKOUT
// Blackout: a hard night. Darker nights, the smallest sight radius in total darkness and almost nothing beyond it;
// the day a little paler.
#define LOOK_SAT 0.85
#define LOOK_DRAB vec3(1.0)
#define LOOK_FOG 0.0
#define LOOK_SUN 1.0
#define LOOK_NIGHT -0.2
#define LOOK_SIGHT 0.55
#define LOOK_FLOOR 0.4
#define LOOK_CIRCLE 1.0
#else
// (Default: the middle of the circle at 0.7 of Viewpoint's picture with a soft fade - at 1 with the even fade the ground
//  round the feet was as bright as Viewpoint draws it and ended in a rim, as if the dark did not reach there; the middle
//  reaches 1 m from the feet, so the ground a step ahead is seen while walking)
#define LOOK_SAT 1.0
#define LOOK_DRAB vec3(1.0)
#define LOOK_FOG 0.0
#define LOOK_SUN 1.0
#define LOOK_NIGHT 0.0
#define LOOK_SIGHT 1.0
#define LOOK_FLOOR 1.0
#define LOOK_CIRCLE 0.697
#define LOOK_CIRCLE_IN 1.0
#define LOOK_SOFT 1.0
#endif
// (the newer shifts, set by Kinder Nights only; every other look leaves them at 1)
#ifndef LOOK_NEAR
#define LOOK_NEAR 1.0
#define LOOK_FAR 1.0
#define LOOK_FULL 1.0
#endif
// (the circle's fade: Default and Silent County fade it softly from 1 m, Kinder Nights and Blackout keep the even fade
//  from 0.5 m)
#ifndef LOOK_CIRCLE_IN
#define LOOK_CIRCLE_IN 0.5
#endif
#ifndef LOOK_SOFT
#define LOOK_SOFT 0.0
#endif
#ifndef LOOK_VP
#define LOOK_VP 0.0
#define LOOK_VPCOL 0.0
#endif
#ifndef LOOK_FOGR
#define LOOK_FOGR 300.0
#define LOOK_FOGL 1.0
#define LOOK_SKY 0.0
#endif
// (a lit room at night, oc_grade step 7g3: 0.85 keeps it a little below the day grade, an evening rather than a noon;
//  before 1 December 2026 such a room came out at ~0.2-0.35 of Viewpoint's picture in its mid tones and looked dimmed)
#ifndef LOOK_ROOM_LIT
#define LOOK_ROOM_LIT 0.85
#endif
#define LOOK_NW smoothstep(0.3, 0.9, clamp(uNight, 0.0, 1.0))
#if OPTION_OC_LOOK != OPTION_OC_LOOK_DEFAULT
#define LOOK_SIGHT_K mix(1.0, LOOK_SIGHT, LOOK_NW)
#define LOOK_FLOOR_K mix(1.0, LOOK_FLOOR, LOOK_NW)
#else
#define LOOK_SIGHT_K 1.0
#define LOOK_FLOOR_K 1.0
#endif
// (every look sets its circle, Default too)
#define LOOK_CIRCLE_K mix(1.0, LOOK_CIRCLE, LOOK_NW)
#endif
