#ifndef OC_MOVE
#define OC_MOVE
// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
// Dead County Nights - how fast the picture moves (driving, a quick turn of the camera), for the steps that flicker or
// drift when Viewpoint's TAA drops its history in fast motion (the player: "too much going on in a moving car").
// Measured as Viewpoint's own motion blur does (shaderpacks/default lib/motion_blur.glsl): a point of the frame taken back
// to the previous frame with Viewpoint's reprojection, and the camera's own move. One value for the whole frame.
// The including file declares uDepth, uPlainViewProjection, uFrameSeconds and uPreviousValid before it.
uniform mat4 uInvPlainViewProjection;  // (Viewpoint, every pack pass)
uniform mat4 uPrevious;                // Viewpoint's reprojection from this frame's scene to the previous frame's clip space

// The camera's centre in the scene for a view-projection matrix: the point where its clip x, y and w are all 0.
vec3 ocCamAt(mat4 m) {
    vec4 rx = vec4(m[0][0], m[1][0], m[2][0], m[3][0]), ry = vec4(m[0][1], m[1][1], m[2][1], m[3][1]);
    vec4 rw = vec4(m[0][3], m[1][3], m[2][3], m[3][3]);
    mat3 a = transpose(mat3(rx.xyz, ry.xyz, rw.xyz));
    return abs(determinant(a)) > 1e-12 ? inverse(a) * -vec3(rx.w, ry.w, rw.w) : vec3(0.0);
}

// 0 at rest, walking and running; 1 from about the speed of a car in town. Two parts, the larger counts:
// - the camera's own speed (its centre now and in the previous frame, both in this frame's scene): 6 -> 12 m/s. Driving
//   straight with the camera looking ahead hardly moves the middle of the frame, so this is what tells a moving car;
// - how fast the middle of the frame turns: a point ahead taken back to the previous frame, 3 -> 12 px per frame at 60 fps.
// 0 when Viewpoint has no valid previous frame (first frame, a cut, a teleport).
float ocMoveK() {
    if (uPreviousValid < 0.5) return 0.0;
    float dt = max(uFrameSeconds, 1.0 / 240.0);
    float speed = length(ocCamAt(uPlainViewProjection) - ocCamAt(uPrevious)) / dt;
    float k = smoothstep(6.0, 12.0, speed);
    vec2 uv = vec2(0.5, 0.35);
    float zz = min(texture(uDepth, uv).r, 0.9999);
    vec4 p = uInvPlainViewProjection * vec4(uv * 2.0 - 1.0, zz * 2.0 - 1.0, 1.0);
    if (abs(p.w) < 1e-6) return k;
    vec4 was = uPrevious * vec4(p.xyz / p.w, 1.0);
    if (was.w <= 0.0) return k;
    float px = length((uv - (was.xy / was.w * 0.5 + 0.5)) * vec2(textureSize(uDepth, 0)));
    return max(k, smoothstep(3.0, 12.0, px / (60.0 * dt)));
}
#endif
