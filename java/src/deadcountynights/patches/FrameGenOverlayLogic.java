// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL12;
import org.lwjgl.opengl.GL13;
import org.lwjgl.opengl.GL20;
import org.lwjgl.opengl.GL30;
import org.lwjgl.opengl.GL33;

/**
 * The work behind FrameGenOverlay (the patch code is pasted into Viewpoint's class, so it only calls public methods
 * here).
 *
 * Handshake with the shaders: oc_grade declares {@code uniform vec2 uOcFrameGen}. When that program is used
 * ({@link OvercastWindLogic#apply}), {@link #uniform} gives x = 1 while frame generation runs (the shader leaves out its
 * raindrops on the view) and y = 1 when the vignette and grain are drawn here instead of in the shader. Only a pack that
 * declares the uniform (this pack's own grade pass) leaves them out, so an older copy of the pack keeps drawing them
 * itself and nothing is drawn twice.
 *
 * After FrameGenPass.copyHudless the screen (framebuffer 0) holds the picture without the HUD, already through the
 * game's own screen shader. A small full-screen pass reads that copy (frame generation's hudless texture) and writes
 * it back to the screen with the raindrops, vignette and grain, before the game draws its UI. The vignette is the
 * shader's formula; on the screen it is applied to the game's output, so in mid and light tones the game's contrast
 * ((c - 0.4) * 1.2 + 0.4) is taken into account, and the darkest tones (where the pack undoes that contrast) are simply
 * multiplied, as in the shader. The option values (raindrops, vignette, grain) are read from the active pack's own option
 * defines, so the effects follow the pack's settings and presets; while Viewpoint's settings window makes an option live
 * (a uniform instead of a number), its value is read from ShaderPacks.live() every frame, so the sliders work at once.
 *
 * With the pack's Windows HDR option at work (On, or Auto while {@link WindowsHdrLogic} finds HDR), the copy holds the
 * grade pass's output encoded for Windows' sRGB decoding (the end of oc_grade.frag). The effects are then worked out on
 * the picture before that encoding and the result is encoded again, so they look on an HDR screen as they do on an
 * ordinary one and the encoding stays the last step.
 *
 * The raindrops are step 7f of oc_grade.frag, the same drops at the same moments: rain, the clock and the picture size
 * are read back from the grade program's uniforms, "indoors" from its ocFrame target and the depth for the third person
 * test from Viewpoint's targets. What a drop shows through it comes from the hudless copy, which is finished colour, so
 * the shader's "colour correction at this spot" is not needed. Without those resources (another Viewpoint version) only
 * the raindrops stay out, with a line in the log.
 *
 * Any failure (a Viewpoint version with other fields, a GL error while building the pass) turns this off for the
 * session: the uniform then says y = 0 and the shader draws vignette and grain itself, as without frame generation.
 *
 * Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 * ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together.
 */
public final class FrameGenOverlayLogic {
    static final String UNIFORM = "uOcFrameGen";

    static final String VS = "#version 330\n"
            + "void main() {\n"
            + "    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n"
            + "    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);\n"
            + "}\n";
    /** Raindrops, vignette and grain on the finished screen picture. uFx: x = vignette strength, y = grain strength x
     *  stress (camera shake), z = frame number for the grain, w = 1 when the picture is encoded for Windows HDR. uSize:
     *  screen size in pixels. uDrops: x = raindrop option x the lens's openness to the sky (0 = none this frame), y = rain,
     *  z = the grade pass's uTime. uGrade: the grade pass's picture size. uCamera: near and far plane. Keep drops() in
     *  step with step 7f of oc_grade.frag. */
    static final String FS = """
            #version 330
            uniform sampler2D uHudless;
            uniform sampler2D uOcFrame;
            uniform sampler2D uDepth;
            uniform vec2 uSize;
            uniform vec4 uFx;
            uniform vec3 uDrops;
            uniform vec2 uGrade;
            uniform vec2 uCamera;
            out vec4 fragColor;
            const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
            float noise(ivec2 p, int f) {
                uint h = uint(p.x) * 1973u + uint(p.y) * 9277u + uint(f) * 26699u + 7u * 7919u;
                h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u;
                return float(h & 0xffffu) / 65535.0;
            }
            float pixelNoise(ivec2 p, int frame, int salt) {
                uint h = uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ uint(frame) * 2798796415u ^ uint(salt) * 2246822519u;
                h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u;
                return float(h) / 4294967295.0;
            }
            // a factor m and an added amount on the picture before the game's contrast, as they come out on the screen:
            // m * (s + 0.08) - 0.08 and 1.2 x the amount in mid and light tones; in the darkest tones (contrast undone by
            // the pack) just m * s and the amount itself
            vec3 dim(vec3 s, float m) {
                return max(s * m - 0.08 * (1.0 - m) * smoothstep(0.02, 0.25, dot(s, LUMA)), 0.0);
            }
            vec3 lift(vec3 s, float a) {
                return s + a * (1.0 + 0.2 * smoothstep(0.02, 0.25, dot(s, LUMA)));
            }
            // Windows HDR (uFx.w = 1): back from the grade pass's encoding sRGB(c^2.2) to the picture c, and there again
            vec3 decode(vec3 v) {
                vec3 l = mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v));
                return pow(l, vec3(1.0 / 2.2));
            }
            vec3 encode(vec3 c) {
                vec3 l = pow(clamp(c, 0.0, 1.0), vec3(2.2));
                return mix(12.92 * l, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l));
            }
            vec3 copy(vec2 uv) {
                vec3 v = texture(uHudless, uv).rgb;
                return uFx.w > 0.5 ? decode(v) : v;
            }
            float linearDepth(float z) {
                float n = uCamera.x, f = uCamera.y, ndc = z * 2.0 - 1.0;
                return 2.0 * n * f / (f + n - ndc * (f - n));
            }
            vec3 drops(vec3 c, vec2 uv) {
                float inside = texelFetch(uOcFrame, ivec2(0), 0).g;
                float rain = uDrops.y, uTime = uDrops.z;
                if (inside >= 0.5) return c;
                const float CELL = 110.0;
                vec2 fp = uv * uGrade;
                vec2 cid = floor(fp / CELL);
                float scale = uGrade.y / 1440.0;
                float bestD = 1.0, bestFade = 0.0, bestR = 1.0;
                vec2 bestDv = vec2(0.0);
                float trailA = 0.0, trailDx = 0.0;
                for (int oy = 0; oy <= 4; oy++)
                    for (int ox = -1; ox <= 1; ox++) {
                        ivec2 id = ivec2(cid) + ivec2(ox, oy);
                        float life = mix(5.0, 12.0, pixelNoise(id, 0, 20));
                        float tt = uTime / life + pixelNoise(id, 0, 21);
                        int gen = int(floor(tt));
                        float age = fract(tt);
                        if (pixelNoise(id, gen, 22) > rain * (1.0 - inside) * 0.7 * uDrops.x) continue;
                        vec2 start = (vec2(id) + 0.15 + 0.7 * vec2(pixelNoise(id, gen, 23), pixelNoise(id, gen, 24))) * CELL;
                        float r = mix(4.0, 16.0, pow(pixelNoise(id, gen, 26), 1.5)) * scale;
                        float stick = 0.8 * pixelNoise(id, gen, 28);
                        float speed = pixelNoise(id, gen, 25);
                        speed = speed * speed * 4.0 * CELL * (0.6 + 0.6 * r / (16.0 * scale));
                        float run = max(age - stick, 0.0) / max(1.0 - stick, 0.05);
                        float fall = speed * run * run;
                        float wob = sin(age * 23.0 + pixelNoise(id, gen, 29) * 6.28) * min(fall, 6.0) * 0.4;
                        vec2 ctr = start + vec2(wob, -fall);
                        float fade = smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.8, 1.0, age));
                        if (fall > r) {
                            float w = 0.35 * r;
                            float along = clamp((fp.y - ctr.y) / max(start.y - ctr.y, 1e-3), 0.0, 1.0);
                            float dx = fp.x - mix(ctr.x, start.x, along);
                            if (fp.y > ctr.y && fp.y < start.y && abs(dx) < w) {
                                float a = 0.35 * fade * (1.0 - along) * (1.0 - abs(dx) / w);
                                if (a > trailA) { trailA = a; trailDx = dx; }
                            }
                        }
                        vec2 dv = (fp - ctr) / r;
                        dv.y *= 0.85;
                        float ang = atan(dv.y, dv.x), seed = pixelNoise(id, gen, 27) * 6.2831853;
                        float d2 = dot(dv, dv) * (1.0 + 0.16 * sin(ang * 3.0 + seed) + 0.08 * sin(ang * 5.0 - seed));
                        if (d2 < bestD) { bestD = d2; bestDv = dv; bestR = r; bestFade = fade; }
                    }
                if (trailA > 0.0) {
                    vec3 trail = copy(uv + vec2(trailDx * 1.5, 0.0) / uGrade);
                    c = mix(c, dim(trail, 0.96), trailA);
                }
                if (bestD < 1.0) {
                    vec3 seen = copy(uv - bestDv * bestR * 5.0 / uGrade);
                    seen = dim(seen, mix(1.0, 0.72, smoothstep(0.5, 1.0, bestD) * smoothstep(0.2, -0.6, bestDv.y)));
                    seen = lift(seen, 0.08 * smoothstep(0.18, 0.0, length(bestDv - vec2(-0.3, 0.45))));
                    c = mix(c, seen, 0.75 * bestFade);
                }
                return c;
            }
            void main() {
                vec4 s = texelFetch(uHudless, ivec2(gl_FragCoord.xy), 0);
                vec3 c = uFx.w > 0.5 ? decode(s.rgb) : s.rgb;
                if (uDrops.x > 0.0) c = drops(c, gl_FragCoord.xy / uSize);
                vec2 q = gl_FragCoord.xy / uSize - 0.5;
                q.x *= uSize.x / max(uSize.y, 1.0);
                c = dim(c, 1.0 - uFx.x * smoothstep(0.35, 1.0, length(q)));
                if (uFx.y > 0.0) {
                    float n = noise(ivec2(gl_FragCoord.xy), int(uFx.z)) - 0.5;
                    c += n * uFx.y * 2.0 * (1.0 - 0.6 * dot(c, LUMA));
                }
                // static triangular dither, +-1/255 (as at the end of oc_grade): the vignette scales a finished 8-bit
                // picture, and without it every dark level stepped down in its own ring round the middle of the screen.
                // Pure black stays black.
                if (uFx.x > 0.0 && max(s.r, max(s.g, s.b)) > 0.5 / 255.0)
                    c += (pixelNoise(ivec2(gl_FragCoord.xy), 0, 11) + pixelNoise(ivec2(gl_FragCoord.xy), 0, 12) - 1.0) / 255.0;
                c = max(c, 0.0);
                fragColor = vec4(uFx.w > 0.5 ? encode(c) : c, s.a);
            }
            """;
    static final Pattern VIGNETTE = Pattern.compile("#define OPTION_OC_VIGNETTE (\\S+)");
    static final Pattern GRAIN = Pattern.compile("#define OPTION_OC_GRAIN (\\S+)");
    static final Pattern LENS_DROPS = Pattern.compile("#define OPTION_OC_LENS_DROPS (\\S+)");
    /** With Viewpoint's settings window open, a number option is defined as a live uniform, (uPackOptions[i / 4].xyzw[i % 4])
     *  (PackOption.defineLive), and its value is ShaderPacks.live()[i] (ShaderPack.live counts the number options in the
     *  same order). The number alone matched none of it, and the overlay fell back to fixed values. */
    static final Pattern LIVE = Pattern.compile("\\(?uPackOptions\\[(\\d+)\\]\\.([xyzw])\\)?");
    /** The Windows HDR choice: the chosen index and the indices of On and Off. A pack without it encodes nothing. */
    static final Pattern HDR = Pattern.compile("#define OPTION_OC_HDR (\\d+)");
    static final Pattern HDR_ON = Pattern.compile("#define OPTION_OC_HDR_ON (\\d+)");
    static final Pattern HDR_OFF = Pattern.compile("#define OPTION_OC_HDR_OFF (\\d+)");
    static final int HDR_AUTO = 0, HDR_ALWAYS = 1, HDR_NEVER = 2;
    /** Below this rain the grade pass draws no drops either (step 7f). */
    static final float DROPS_RAIN = 0.05f;

    static boolean resolved, ok, failed;
    static Field made, generation, frame, scene, trauma, defines;
    static Method toggleGet, hudless, active, live;
    static Object toggle;
    static Field screenWidth, screenHeight;
    /** The vignette and grain of this frame are waiting for the hudless copy (set when oc_grade was told y = 1). */
    static boolean pending;
    static int program, locHudless, locSize, locFx, locOcFrame, locDepth, locDrops, locGrade, locCamera, vao, frameNo, sampler;
    static Object definesOf;
    /** The pack's defaults (pack.properties), used until its defines are read. */
    static float vignette = 0.2f, grain = 0.02f, lensDrops = 0.3f;
    /** Where each option sits in ShaderPacks.live() while the settings window has it live; -1 = a fixed define. */
    static int vignetteAt = -1, grainAt = -1, lensDropsAt = -1;
    static int hdrMode = HDR_NEVER;
    static long drawn;
    /** The colour write mask before the pass (GL_COLOR_WRITEMASK: four booleans), put back afterwards. */
    static final ByteBuffer MASK = ByteBuffer.allocateDirect(16).order(ByteOrder.nativeOrder());

    /** What the raindrops need from Viewpoint, resolved once; dropsFailed leaves only the raindrops out. */
    static boolean dropsResolved, dropsOk, dropsFailed;
    static Field stages, stagesMade, madeTexture, madeCurrent, targets, targetsDepth;
    static Method programId, programLocation;
    /** The grade program of this frame and its uniform locations (found again when a shader reload makes a new one). */
    static Object gradeProgram;
    static int gradeId, locRain, locTWActive, locTWRain, locTWStorm, locTWSnow, locTime, locResolution, locGradeCamera, locEyeSky;
    static final float[] gradeRes = new float[2], gradeCamera = new float[4];
    /** This frame's raindrops: the option (x the lens's openness to the sky) if there are any, else 0, rain and clock;
     *  the two textures they read. */
    static float dropsNow, dropsRain, dropsTime;
    static int ocFrameTexture, depthTexture;

    private FrameGenOverlayLogic() {
    }

    /** Value of uOcFrameGen for oc_grade: x = frame generation runs, y = vignette and grain are drawn after the
     *  hudless copy. Called when the grade program is used, once a frame. */
    public static void uniform(Object program, Method set2) throws Exception {
        boolean on = !failed && running();
        boolean late = on && ok;
        pending = late;
        gradeProgram = program;
        set2.invoke(program, UNIFORM, on ? 1.0f : 0.0f, late ? 1.0f : 0.0f);
    }

    static boolean running() {
        if (!resolve()) return false;
        try {
            if (!(Boolean) toggleGet.invoke(toggle)) return false;
            Object pass = made.get(null);
            return pass != null && generation.get(pass) != null;
        } catch (Throwable t) {
            fail(t);
            return false;
        }
    }

    private static boolean resolve() {
        if (resolved) return ok;
        resolved = true;
        try {
            ClassLoader cl = FrameGenOverlayLogic.class.getClassLoader();
            Class<?> pass = Class.forName("viewpoint.render.FrameGenPass", false, cl);
            made = open(pass.getDeclaredField("made"));
            generation = open(pass.getDeclaredField("generation"));
            Class<?> gen = Class.forName("viewpoint.upscale.FrameGeneration", false, cl);
            screenWidth = gen.getField("screenWidth");
            screenHeight = gen.getField("screenHeight");
            hudless = gen.getMethod("hudless");
            toggle = Class.forName("viewpoint.platform.Graphics", false, cl).getField("FRAME_GENERATION").get(null);
            toggleGet = toggle.getClass().getMethod("get");
            toggleGet.setAccessible(true);
            frame = open(Class.forName("viewpoint.render.WorldRenderer", false, cl).getDeclaredField("frame"));
            scene = Class.forName("viewpoint.render.FrameContext", false, cl).getField("scene");
            trauma = Class.forName("viewpoint.render.SceneData", false, cl).getField("cameraTrauma");
            Class<?> packs = Class.forName("viewpoint.platform.ShaderPacks", false, cl);
            active = packs.getMethod("active");
            try {
                live = packs.getMethod("live");
            } catch (NoSuchMethodException e) {
                live = null;   // live options then read as the pack's defaults
            }
            Class<?> act = Class.forName("viewpoint.platform.ShaderPacks$Active", false, cl);
            defines = open(act.getDeclaredField("defines"));
            ok = true;
        } catch (Throwable t) {
            System.out.println("[Dead County Nights] screen effects with frame generation: left in the picture ("
                    + "Viewpoint not as expected: " + t + ")");
        }
        return ok;
    }

    private static Field open(Field f) {
        f.setAccessible(true);
        return f;
    }

    /** After FrameGenPass.copyHudless: the vignette and grain left out of this frame's picture, drawn on the screen. */
    public static void afterHudless() {
        if (!pending || failed) return;
        pending = false;
        try {
            Object pass = made.get(null);
            Object gen = pass == null ? null : generation.get(pass);
            if (gen == null) return;
            readOptions();
            float stress = Math.min(Math.max(trauma.getFloat(scene.get(frame.get(null))) * 2.0f, 0.0f), 1.0f);
            float grainNow = grain * stress;
            dropsThisFrame();
            if (vignette <= 0.0f && grainNow <= 0.0f && dropsNow <= 0.0f) return;
            // On Auto, what the grade pass was given this frame
            boolean hdr = hdrMode == HDR_ALWAYS || (hdrMode == HDR_AUTO && WindowsHdrLogic.sent > 0.5f);
            draw((Integer) hudless.invoke(gen), screenWidth.getInt(gen), screenHeight.getInt(gen), grainNow, hdr);
            drawn++;
        } catch (Throwable t) {
            fail(t);
        }
    }

    /** Reads what step 7f of the grade pass worked from this frame, into dropsNow and the fields next to it. */
    static void dropsThisFrame() {
        dropsNow = 0.0f;
        if (dropsFailed || lensDrops <= 0.0f || gradeProgram == null) return;
        try {
            if (!resolveDrops()) return;
            int id = (Integer) programId.invoke(gradeProgram);
            if (id != gradeId) {
                gradeId = id;
                locRain = location("uRainStrength");
                locTWActive = location("uTWActive");
                locTWRain = location("uTWRain");
                locTWStorm = location("uTWStorm");
                locTWSnow = location("uTWSnow");
                locTime = location("uTime");
                locResolution = location("uResolution");
                locGradeCamera = location("uCamera");
                locEyeSky = location("uEyeSky");
            }
            if (locTime < 0 || locResolution < 0 || locGradeCamera < 0) throw new IllegalStateException("grade pass without uTime, uResolution or uCamera");
            // as the shader: max(uRainStrength, uTWActive * max(uTWRain, uTWStorm x the share of rain in True Weathers'
            // precipitation)), water only (its storm also runs in a blizzard), and True Weathers may not be there
            float rain = locRain < 0 ? 0.0f : GL20.glGetUniformf(id, locRain);
            if (locTWActive >= 0 && (locTWRain >= 0 || locTWStorm >= 0)) {
                float twRain = locTWRain < 0 ? 0.0f : GL20.glGetUniformf(id, locTWRain);
                float twSnow = locTWSnow < 0 ? 0.0f : GL20.glGetUniformf(id, locTWSnow);
                float wetShare = twRain / Math.max(twRain + twSnow, 1.0e-3f);
                float tw = Math.max(twRain, (locTWStorm < 0 ? 0.0f : GL20.glGetUniformf(id, locTWStorm)) * wetShare);
                rain = Math.max(rain, GL20.glGetUniformf(id, locTWActive) * tw);
            }
            rain = Math.min(Math.max(rain, 0.0f), 1.0f);
            if (rain <= DROPS_RAIN) return;
            // as the shader: under a roof outdoors (a porch, a gazebo) the lens stays dry. Viewpoint's eye openness is 1
            // under open sky, 0.8 under a roof, 0.5 in a room; 0 or less (not known yet, or no such uniform): the lens counts as open
            float eye = locEyeSky < 0 ? 0.0f : GL20.glGetUniformf(id, locEyeSky);
            float t = Math.min(Math.max((eye - 0.82f) / 0.13f, 0.0f), 1.0f);
            float open = eye > 0.0f ? t * t * (3.0f - 2.0f * t) : 1.0f;
            if (open <= 0.5f) return;
            Object made = ((java.util.Map<?, ?>) stagesMade.get(stages.get(null))).get("ocFrame");
            if (made == null) throw new IllegalStateException("no ocFrame target");
            GL20.glGetUniformfv(id, locResolution, gradeRes);
            GL20.glGetUniformfv(id, locGradeCamera, gradeCamera);
            dropsTime = GL20.glGetUniformf(id, locTime);
            dropsRain = rain;
            ocFrameTexture = ((int[]) madeTexture.get(made))[madeCurrent.getInt(made)];
            depthTexture = targetsDepth.getInt(targets.get(null));
            dropsNow = lensDrops * open;
        } catch (Throwable t) {
            dropsFailed = true;
            System.out.println("[Dead County Nights] raindrops on the view with frame generation: left out (" + t + ")");
        }
    }

    private static int location(String name) throws Exception {
        return (Integer) programLocation.invoke(gradeProgram, name);
    }

    private static boolean resolveDrops() throws Exception {
        if (dropsResolved) return dropsOk;
        dropsResolved = true;
        ClassLoader cl = FrameGenOverlayLogic.class.getClassLoader();
        Class<?> world = Class.forName("viewpoint.render.WorldRenderer", false, cl);
        stages = open(world.getDeclaredField("stages"));
        targets = open(world.getDeclaredField("targets"));
        stagesMade = open(Class.forName("viewpoint.render.PackStages", false, cl).getDeclaredField("made"));
        Class<?> made = Class.forName("viewpoint.render.PackStages$Made", false, cl);
        madeTexture = open(made.getDeclaredField("texture"));
        madeCurrent = open(made.getDeclaredField("current"));
        targetsDepth = Class.forName("viewpoint.render.Targets", false, cl).getField("depth");
        Class<?> glProgram = Class.forName("viewpoint.platform.GlProgram", false, cl);
        programId = glProgram.getMethod("id");
        programLocation = glProgram.getMethod("location", String.class);
        dropsOk = true;
        return true;
    }

    static void readOptions() throws Exception {
        Object a = active.invoke(null);
        if (a == null) return;
        if (a != definesOf) {
            definesOf = a;
            String d = String.valueOf(defines.get(a));
            vignette = number(VIGNETTE, d, 0.2f);
            grain = number(GRAIN, d, 0.02f);
            lensDrops = number(LENS_DROPS, d, 0.3f);
            vignetteAt = liveIndex(VIGNETTE, d);
            grainAt = liveIndex(GRAIN, d);
            lensDropsAt = liveIndex(LENS_DROPS, d);
            float chosen = number(HDR, d, -1.0f);
            hdrMode = chosen < 0.0f || chosen == number(HDR_OFF, d, -1.0f) ? HDR_NEVER
                    : chosen == number(HDR_ON, d, -1.0f) ? HDR_ALWAYS : HDR_AUTO;
        }
        // live options: the same Active while the sliders move, so their values are read every frame
        if (vignetteAt >= 0 || grainAt >= 0 || lensDropsAt >= 0) {
            float[] v = live == null ? null : (float[]) live.invoke(null);
            if (v == null) return;
            if (vignetteAt >= 0 && vignetteAt < v.length) vignette = v[vignetteAt];
            if (grainAt >= 0 && grainAt < v.length) grain = v[grainAt];
            if (lensDropsAt >= 0 && lensDropsAt < v.length) lensDrops = v[lensDropsAt];
        }
    }

    static float number(Pattern p, String text, float fallback) {
        Matcher m = p.matcher(text);
        if (!m.find()) return fallback;
        try {
            return Float.parseFloat(m.group(1));
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    /** The option's index in ShaderPacks.live() when it is defined as a live uniform, else -1. */
    static int liveIndex(Pattern p, String text) {
        Matcher m = p.matcher(text);
        if (!m.find()) return -1;
        Matcher l = LIVE.matcher(m.group(1));
        if (!l.matches()) return -1;
        return Integer.parseInt(l.group(1)) * 4 + "xyzw".indexOf(l.group(2).charAt(0));
    }

    static void draw(int texture, int w, int h, float grainNow, boolean hdr) {
        if (program == 0) build();
        // what the game's UI expects afterwards
        int prog = GL11.glGetInteger(GL20.GL_CURRENT_PROGRAM);
        int vaoWas = GL11.glGetInteger(GL30.GL_VERTEX_ARRAY_BINDING);
        int unitWas = GL11.glGetInteger(GL13.GL_ACTIVE_TEXTURE);
        GL13.glActiveTexture(GL13.GL_TEXTURE0);
        int texWas = GL11.glGetInteger(GL11.GL_TEXTURE_BINDING_2D);
        int samplerWas = GL11.glGetInteger(GL33.GL_SAMPLER_BINDING);
        int drawWas = GL11.glGetInteger(GL30.GL_DRAW_FRAMEBUFFER_BINDING);
        int[] vp = new int[4];
        GL11.glGetIntegerv(GL11.GL_VIEWPORT, vp);
        boolean blend = GL11.glIsEnabled(GL11.GL_BLEND), depth = GL11.glIsEnabled(GL11.GL_DEPTH_TEST);
        boolean scissor = GL11.glIsEnabled(GL11.GL_SCISSOR_TEST), cull = GL11.glIsEnabled(GL11.GL_CULL_FACE);
        boolean stencil = GL11.glIsEnabled(GL11.GL_STENCIL_TEST), srgb = GL11.glIsEnabled(GL30.GL_FRAMEBUFFER_SRGB);
        MASK.clear();
        GL11.glGetBooleanv(GL11.GL_COLOR_WRITEMASK, MASK);
        boolean withDrops = dropsNow > 0.0f;
        int tex1Was = 0, sampler1Was = 0, tex2Was = 0, sampler2Was = 0;
        try {
            GL30.glBindFramebuffer(GL30.GL_DRAW_FRAMEBUFFER, 0);
            GL11.glViewport(0, 0, w, h);
            GL11.glDisable(GL11.GL_BLEND);
            GL11.glDisable(GL11.GL_DEPTH_TEST);
            GL11.glDisable(GL11.GL_SCISSOR_TEST);
            GL11.glDisable(GL11.GL_CULL_FACE);
            GL11.glDisable(GL11.GL_STENCIL_TEST);
            GL11.glDisable(GL30.GL_FRAMEBUFFER_SRGB);
            GL11.glColorMask(true, true, true, true);
            GL20.glUseProgram(program);
            GL11.glBindTexture(GL11.GL_TEXTURE_2D, texture);
            GL33.glBindSampler(0, sampler);
            GL20.glUniform1i(locHudless, 0);
            GL20.glUniform2f(locSize, w, h);
            GL20.glUniform4f(locFx, vignette, grainNow, (float) (frameNo++ & 0xffff), hdr ? 1.0f : 0.0f);
            GL20.glUniform3f(locDrops, dropsNow, dropsRain, dropsTime);
            if (withDrops) {
                GL13.glActiveTexture(GL13.GL_TEXTURE1);
                tex1Was = GL11.glGetInteger(GL11.GL_TEXTURE_BINDING_2D);
                sampler1Was = GL11.glGetInteger(GL33.GL_SAMPLER_BINDING);
                GL11.glBindTexture(GL11.GL_TEXTURE_2D, ocFrameTexture);
                GL33.glBindSampler(1, 0);
                GL13.glActiveTexture(GL13.GL_TEXTURE2);
                tex2Was = GL11.glGetInteger(GL11.GL_TEXTURE_BINDING_2D);
                sampler2Was = GL11.glGetInteger(GL33.GL_SAMPLER_BINDING);
                GL11.glBindTexture(GL11.GL_TEXTURE_2D, depthTexture);
                GL33.glBindSampler(2, 0);
                GL13.glActiveTexture(GL13.GL_TEXTURE0);
                GL20.glUniform1i(locOcFrame, 1);
                GL20.glUniform1i(locDepth, 2);
                GL20.glUniform2f(locGrade, gradeRes[0], gradeRes[1]);
                GL20.glUniform2f(locCamera, gradeCamera[0], gradeCamera[1]);
            }
            GL30.glBindVertexArray(vao);
            GL11.glDrawArrays(GL11.GL_TRIANGLES, 0, 3);
        } finally {
            if (withDrops) {
                GL13.glActiveTexture(GL13.GL_TEXTURE2);
                GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex2Was);
                GL33.glBindSampler(2, sampler2Was);
                GL13.glActiveTexture(GL13.GL_TEXTURE1);
                GL11.glBindTexture(GL11.GL_TEXTURE_2D, tex1Was);
                GL33.glBindSampler(1, sampler1Was);
                GL13.glActiveTexture(GL13.GL_TEXTURE0);
            }
            GL30.glBindVertexArray(vaoWas);
            GL20.glUseProgram(prog);
            GL33.glBindSampler(0, samplerWas);
            GL11.glBindTexture(GL11.GL_TEXTURE_2D, texWas);
            GL13.glActiveTexture(unitWas);
            GL30.glBindFramebuffer(GL30.GL_DRAW_FRAMEBUFFER, drawWas);
            GL11.glViewport(vp[0], vp[1], vp[2], vp[3]);
            set(GL11.GL_BLEND, blend);
            set(GL11.GL_DEPTH_TEST, depth);
            set(GL11.GL_SCISSOR_TEST, scissor);
            set(GL11.GL_CULL_FACE, cull);
            set(GL11.GL_STENCIL_TEST, stencil);
            set(GL30.GL_FRAMEBUFFER_SRGB, srgb);
            GL11.glColorMask(MASK.get(0) != 0, MASK.get(1) != 0, MASK.get(2) != 0, MASK.get(3) != 0);
        }
    }

    static void set(int cap, boolean on) {
        if (on) GL11.glEnable(cap);
        else GL11.glDisable(cap);
    }

    static void build() {
        int vs = shader(GL20.GL_VERTEX_SHADER, VS), fs = shader(GL20.GL_FRAGMENT_SHADER, FS);
        int p = GL20.glCreateProgram();
        GL20.glAttachShader(p, vs);
        GL20.glAttachShader(p, fs);
        GL20.glLinkProgram(p);
        GL20.glDeleteShader(vs);
        GL20.glDeleteShader(fs);
        if (GL20.glGetProgrami(p, GL20.GL_LINK_STATUS) == GL11.GL_FALSE) {
            String log = GL20.glGetProgramInfoLog(p);
            GL20.glDeleteProgram(p);
            throw new IllegalStateException("screen effects pass did not link: " + log);
        }
        locHudless = GL20.glGetUniformLocation(p, "uHudless");
        locSize = GL20.glGetUniformLocation(p, "uSize");
        locFx = GL20.glGetUniformLocation(p, "uFx");
        locOcFrame = GL20.glGetUniformLocation(p, "uOcFrame");
        locDepth = GL20.glGetUniformLocation(p, "uDepth");
        locDrops = GL20.glGetUniformLocation(p, "uDrops");
        locGrade = GL20.glGetUniformLocation(p, "uGrade");
        locCamera = GL20.glGetUniformLocation(p, "uCamera");
        vao = GL30.glGenVertexArrays();
        // what a drop shows through it falls between pixels of the copy
        sampler = GL33.glGenSamplers();
        GL33.glSamplerParameteri(sampler, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_LINEAR);
        GL33.glSamplerParameteri(sampler, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_LINEAR);
        GL33.glSamplerParameteri(sampler, GL11.GL_TEXTURE_WRAP_S, GL12.GL_CLAMP_TO_EDGE);
        GL33.glSamplerParameteri(sampler, GL11.GL_TEXTURE_WRAP_T, GL12.GL_CLAMP_TO_EDGE);
        program = p;
        System.out.println("[Dead County Nights] screen effects with frame generation: raindrops, vignette and grain drawn"
                + " over the picture without the HUD");
    }

    static int shader(int type, String source) {
        int s = GL20.glCreateShader(type);
        GL20.glShaderSource(s, source);
        GL20.glCompileShader(s);
        if (GL20.glGetShaderi(s, GL20.GL_COMPILE_STATUS) == GL11.GL_FALSE) {
            String log = GL20.glGetShaderInfoLog(s);
            GL20.glDeleteShader(s);
            throw new IllegalStateException("screen effects pass did not compile: " + log);
        }
        return s;
    }

    /** For tests: how many times the effects were drawn after the hudless copy, and whether this is off. */
    public static String status() {
        return "drawn=" + drawn + " failed=" + failed + " ok=" + ok + " dropsFailed=" + dropsFailed;
    }

    private static void fail(Throwable t) {
        if (failed) return;
        failed = true;
        pending = false;
        System.out.println("[Dead County Nights] screen effects with frame generation: back in the picture for this"
                + " session (" + t + ")");
    }
}
