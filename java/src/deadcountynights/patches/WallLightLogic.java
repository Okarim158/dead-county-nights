// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Method;

/**
 * Light that stops at walls: the light a flashlight throws back from what it hits, and car lamps without a shadow map.
 *
 * The work is the pack's lib/oc_walls.glsl and lib/oc_bounce.glsl. The first needs Viewpoint's plan of the floors, which Viewpoint sets in the program
 * that lights the surfaces, so the file is included in that program's light.frag only. Including it defines OC_WALLS, and
 * the lines put into lib/flash_bounce.glsl (here) and lib/spots.glsl (in {@link HeadlightsLogic}) stand under that name:
 * a program without the plan, or a light.frag that is not the known one, compiles as it did before. Nothing of
 * Viewpoint's is copied. Called from {@link OvercastSwayLogic#inject}, which already sits on Viewpoint's read of a file.
 */
public final class WallLightLogic {
    static final String WALLS = "lib/oc_walls.glsl";
    static final String WALLS_INCLUDE = "#include \"" + WALLS + "\"";
    static final String BOUNCE = "lib/oc_bounce.glsl";
    public static final String INCLUDE_FROM = "#include \"lib/spots.glsl\"";
    /** (Viewpoint takes an #include only when nothing else stands on its line.) */
    static final String INCLUDE_TO = "// Dead County Nights: light stops at walls (" + WALLS + ")\n" + WALLS_INCLUDE + "\n" + INCLUDE_FROM;

    public static final String BOUNCE_FILE = "flash_bounce.glsl";
    public static final String BOUNCE_FROM =
            "    sum += flashLightOn(place.xyz, uFlashLights[FLASH_ALL + i].xyz, uFlashLights[2 * FLASH_ALL + i], pos, n);";
    static final String BOUNCE_TO = "#ifdef OC_WALLS\n"
            + "    vec3 ocFace = uFlashLights[FLASH_ALL + i].xyz;\n"
            + "    sum += ocBounceSight(flashLightOn(place.xyz, ocFace, uFlashLights[2 * FLASH_ALL + i], pos, n), place.xyz, ocFace,\n"
            + "        uSpots[0].xyz, i < FLASH_LIGHTS ? uSpots[0].xyz : uEye, pos, n, ocWalled);\n"
            + "#else\n" + BOUNCE_FROM + "\n#endif";
    public static final String FIELD_FROM = "#include \"lib/bounce_field.glsl\"";
    static final String FIELD_TO = FIELD_FROM + "\n#include \"" + BOUNCE + "\"";
    /** A line before the loop over the lights: what they share. */
    public static final String SHARED_FROM = "  if (uFlashLights[FLASH_ALL].w < 0.5) return vec3(0.0);";
    static final String SHARED_TO = SHARED_FROM + "\n#ifdef OC_WALLS\n  vec2 ocWalled = vec2(-1.0, 0.0);\n#endif";

    static boolean warned, said;

    private WallLightLogic() {
    }

    static boolean isBounce(String name) {
        return name.equals(BOUNCE_FILE) || name.endsWith("/" + BOUNCE_FILE);
    }

    static String injectBounce(String name, Object[] args, String source) throws Exception {
        Object pack = OvercastSwayLogic.activePackIfOurs(args);
        if (pack == null || source.contains(BOUNCE)) return source;
        if (!OvercastSwayLogic.occursOnce(source, BOUNCE_FROM) || !OvercastSwayLogic.occursOnce(source, SHARED_FROM)
                || !OvercastSwayLogic.occursOnce(source, FIELD_FROM) || !has(pack, BOUNCE, "ocBounceSight("))
            return left(name, source);
        return source.replace(FIELD_FROM, FIELD_TO).replace(SHARED_FROM, SHARED_TO).replace(BOUNCE_FROM, BOUNCE_TO);
    }

    /** light.frag, after {@link HeadlightsLogic#injectGlint}. */
    static String injectLight(String name, Object[] args, String source) throws Exception {
        Object pack = OvercastSwayLogic.activePackIfOurs(args);
        if (pack == null || source.contains(WALLS_INCLUDE)) return source;
        if (!OvercastSwayLogic.occursOnce(source, INCLUDE_FROM) || !has(pack, WALLS, "ocWallSight(")) return left(name, source);
        if (!said) {
            said = true;
            System.out.println("[Dead County Nights] flashlight and headlight light stops at walls: added to " + name);
        }
        return source.replace(INCLUDE_FROM, INCLUDE_TO);
    }

    static String left(String name, String source) {
        if (!warned) {
            warned = true;
            System.out.println("[Dead County Nights] light through walls left as Viewpoint draws it: its " + name
                    + " is not the one this version knows, or the pack has no " + WALLS);
        }
        return source;
    }

    /** Whether the pack ships this file with this function in it. */
    static boolean has(Object pack, String file, String function) {
        try {
            Method shader = pack.getClass().getDeclaredMethod("shader", String.class);
            shader.setAccessible(true);
            Object s = shader.invoke(pack, file);
            return s != null && String.valueOf(s).contains(function);
        } catch (Throwable t) {
            return false;   // can't check: an include that is not there would break the program
        }
    }
}
