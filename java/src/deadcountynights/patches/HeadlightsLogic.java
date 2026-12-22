// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/**
 * Stronger low beams for cars (option ocHeadlights, "Night: Headlights").
 *
 * The beam itself is the pack's lib/oc_headlights.glsl. Viewpoint lights surfaces with its spots in one function,
 * spotLight of lib/spots.glsl. When Viewpoint reads that file for this pack, two of its lines are matched as anchors and
 * extended: the pack's file is included, and for a low beam the added light is put into spotLight, where Viewpoint's
 * shadow map and its colour of the lamp apply to it. The beam function that Viewpoint uses for the light in the air and on
 * falling rain is left alone. Nothing of Viewpoint's is copied. If an anchor is missing or the pack has no such file, the
 * source stays as it is and the console says so once. Called from {@link OvercastSwayLogic#inject}, which already sits on
 * Viewpoint's read of a shader file.
 *
 * The added light goes with the weather ({@link #UNIFORM}, worked out in {@link #weather} from the frame's own values).
 * Dense fog throws the light back, and stronger lamps should not see further in it: there it falls to 0. Rain soaks the
 * road, and a soaked road gives back far less of the light than a dry one (measured in the picture): there the added light
 * grows, so the road in rain is as easy to read as a dry one, and a dry one is not burnt white.
 * By day it is 0 too: headlights left on would whiten the road in full sun. It comes in with the dusk.
 *
 * Every field and method of Viewpoint looked up here by reflection is also listed in ViewpointHooks.REFLECTED, and the
 * anchors in ViewpointHooks.ANCHORS (all but GLINT_FROM): change both together.
 */
public final class HeadlightsLogic {
    public static final String FILE = "spots.glsl";
    static final String BEAM = "lib/oc_headlights.glsl";
    static final String BEAM_INCLUDE = "#include \"" + BEAM + "\"";
    static final String MARK = "// Dead County Nights: headlights (" + BEAM + ")";
    public static final String INCLUDE_FROM = "#include \"constants.glsl\"";
    static final String INCLUDE_TO = INCLUDE_FROM + "\n" + MARK + "\n" + BEAM_INCLUDE;
    /** In spotLight, after its beam (Viewpoint's) is known and before the test for a surface turned away. The rest of
     *  spotLight multiplies beam, facing and Viewpoint's falloff, so the added light is divided by that falloff. */
    public static final String LIGHT_FROM = "  float facing = foliage ? 0.6 : dot(n, -l);";
    static final String LIGHT_TO = LIGHT_FROM + "\n"
            + "  ocHeadPlain = 1.0;\n"
            + "  if (s.kind == SPOT_LOW_BEAM) {\n"
            + "    float ocExtra = ocHeadlightExtra(s.axis, s.up, s.wear, s.reach, l, dist, pos);\n"
            + "    if (ocExtra > 0.0) {\n"
            + "      float ocOwn = beam * max(facing, 0.0);\n"
            + "      beam = ocOwn + ocExtra * ocHeadlightFacing(n, l, facing) / max(spotFalloff(s, dist), 1.0e-6);\n"
            + "      ocHeadPlain = ocOwn / max(beam, 1.0e-9);\n"
            + "      facing = 1.0;\n"
            + "    }\n"
            + "  }\n"
            // a lamp without a shadow map stops at walls (WallLightLogic, lib/oc_walls.glsl)
            + "#ifdef OC_WALLS\n"
            + "  if (s.map < 0 && facing > 0.0 && beam * spotFalloff(s, dist) * max(s.colour.r, max(s.colour.g, s.colour.b)) > OC_WALLS_LEAST)\n"
            + "    beam *= ocWallSight(s.pos, pos, n);\n"
            + "#endif";

    /** The mirror reflection of a spot on wet ground (spotHighlight in the light.frag of Viewpoint's default pack, this
     *  pack's base): facing the lamps, Viewpoint's own light only (ocHeadGlint). Not in ViewpointHooks.ANCHORS: without
     *  this line only the reflection of an oncoming car's lamps is too bright, no reason to turn the Java part off. */
    public static final String GLINT_FILE = "light.frag";
    public static final String GLINT_FROM = "  return e * (PI_SPECULAR * d * smithHeightCorrelated(nov, nol, a) * f);";
    /** Under #ifdef: a light.frag whose lib/spots.glsl did not get the added light has no ocHeadGlint and stays as it was. */
    static final String GLINT_TO = "#ifdef OC_HEAD_PLAIN\n  e *= ocHeadGlint(s.axis, v);\n#endif\n" + GLINT_FROM;

    static final String UNIFORM = "uOcHeadlights";
    /** The far end of Viewpoint's fog in the densest fog. In clear air it is as far as the far world is drawn (Viewpoint's
     *  setting "Far world up to", 64 units a block), so the amount of fog is worked out from that, not from a fixed number. */
    static final float FOGGY_END = 40.0f;
    /** The added light goes out between these amounts of fog (0 clear .. 1 the densest; heavy rain brings about 0.15). */
    static final float FOG_FROM = 0.35f, FOG_FULL = 0.75f;

    /** The added light on a dry road, and what a soaked one gets on top. */
    static final float DRY = 0.17f, WET_MORE = 1.23f;

    /** The sine of the sun's height between which the added light comes in: from 3 degrees above the horizon to 6 below
     *  it (Viewpoint's night, taken from the game's daylight, stays near 0 for an hour after the picture is dark). */
    static final float DUSK_FROM = 0.05f, DUSK_FULL = -0.1f;

    static volatile float strength = DRY;
    static Field fogEnd, nearReach, wetGround, sunSine;
    static Method farReach;
    static boolean fogFailed, warned, glintWarned, said;

    private HeadlightsLogic() {
    }

    /** True for lib/spots.glsl itself (not for lib/spots_air.glsl or the pack's own files). */
    static boolean isSpots(String name) {
        return name.equals(FILE) || name.endsWith("/" + FILE);
    }

    static String inject(String name, Object[] args, String source) throws Exception {
        Object pack = OvercastSwayLogic.activePackIfOurs(args);
        if (pack == null || source.contains(BEAM_INCLUDE)) return source;
        if (!OvercastSwayLogic.occursOnce(source, INCLUDE_FROM) || !OvercastSwayLogic.occursOnce(source, LIGHT_FROM)
                || !hasBeam(pack)) {
            if (!warned) {
                warned = true;
                System.out.println("[Dead County Nights] headlights left to Viewpoint: its " + name
                        + " is not the one this version knows, or the pack has no " + BEAM);
            }
            return source;
        }
        if (!said) {
            said = true;
            System.out.println("[Dead County Nights] stronger low beams added to " + name);
        }
        return source.replace(INCLUDE_FROM, INCLUDE_TO).replace(LIGHT_FROM, LIGHT_TO);
    }

    static boolean isGlint(String name) {
        return name.equals(GLINT_FILE) || name.endsWith("/" + GLINT_FILE);
    }

    static String injectGlint(String name, Object[] args, String source) throws Exception {
        Object pack = OvercastSwayLogic.activePackIfOurs(args);
        if (pack == null || !hasBeam(pack)) return source;
        if (!OvercastSwayLogic.occursOnce(source, GLINT_FROM)) {
            if (!glintWarned) {
                glintWarned = true;
                System.out.println("[Dead County Nights] the reflection of headlights on a wet road may be too bright: "
                        + "Viewpoint's " + name + " is not the one this version knows");
            }
            return source;
        }
        return source.replace(GLINT_FROM, GLINT_TO);
    }

    static boolean hasBeam(Object pack) {
        try {
            Method shader = pack.getClass().getDeclaredMethod("shader", String.class);
            shader.setAccessible(true);
            Object s = shader.invoke(pack, BEAM);
            return s != null && String.valueOf(s).contains("ocHeadlightExtra(") && String.valueOf(s).contains("ocHeadGlint(");
        } catch (Throwable t) {
            return false;   // can't check: an include that is not there would break every program that reads the file
        }
    }

    /** Once a frame, with the weather the frame is drawn with (after the fog was taken away below ground). */
    static void weather(Object scene) {
        if (fogFailed || scene == null) return;
        try {
            if (sunSine == null) {
                fogEnd = scene.getClass().getField("fogEnd");
                nearReach = scene.getClass().getField("nearReach");
                farReach = Class.forName("viewpoint.far.FarWorld", false, scene.getClass().getClassLoader()).getMethod("reach");
                wetGround = scene.getClass().getField("wetGround");
                sunSine = scene.getClass().getField("sunSine");
            }
            float clearEnd = Math.max(nearReach.getFloat(scene), ((Number) farReach.invoke(null)).floatValue());
            float fog = (clearEnd - fogEnd.getFloat(scene)) / Math.max(clearEnd - FOGGY_END, 1.0f);
            float dense = smoothstep(FOG_FROM, FOG_FULL, fog), dark = smoothstep(DUSK_FROM, DUSK_FULL, sunSine.getFloat(scene));
            float wet = Math.min(Math.max(wetGround.getFloat(scene), 0.0f), 1.0f);
            strength = (DRY + WET_MORE * wet * wet) * (1.0f - dense) * dark;
        } catch (Throwable t) {
            fogFailed = true;
            strength = 0.0f;
            System.out.println("[Dead County Nights] headlights left to Viewpoint: " + t);
        }
    }

    static float smoothstep(float from, float to, float x) {
        float k = Math.min(Math.max((x - from) / (to - from), 0.0f), 1.0f);
        return k * k * (3.0f - 2.0f * k);
    }
}
