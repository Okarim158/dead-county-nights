// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** The work behind UndergroundAir (the patch code is pasted into Viewpoint's and the game's classes, so it only calls
 *  public methods here).
 *  Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 *  ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together. */
public final class UndergroundAirLogic {
    /** Height of one storey in Viewpoint's scene (the pack's LEVEL_H). */
    static final float LEVEL_H = 2.4494897f;
    /** Viewpoint's fog start in clear weather, as a share of the fog end. */
    static final float CLEAR_START = 0.88f;

    static Field originY, mist, fogStart, fogEnd, nearReach, activePack;
    static Method reach, active;
    static boolean failed, said;
    static volatile boolean saidShadows;
    /** The last pack checked and whether it is this one (checked again only when Viewpoint switches packs). */
    static Object lastPack;
    static boolean lastOurs;
    /** While Viewpoint builds this frame's atmosphere for a player below ground: the share of fog to take away (0..1)
     *  and the thread doing it (other threads reading the fog meanwhile get the game's value). */
    static volatile float fogAway;
    static volatile Thread building;
    /** How far below ground the last frame's camera was (0..1), 0 when another pack is active; read by True Weathers'
     *  shadow weather (its own thread and timing, so the last frame's value is used). */
    static volatile float belowNow;

    private UndergroundAirLogic() {
    }

    /** At the start of Atmosphere.apply. */
    public static void atmosphereStarts(Object scene) {
        building = null;
        fogAway = 0.0f;
        if (failed || scene == null) {
            belowNow = 0.0f;
            return;
        }
        try {
            if (originY == null) resolve(scene.getClass());
            float u = below(scene);
            if (u <= 0.0f || !ourPack()) {
                belowNow = 0.0f;
                return;
            }
            belowNow = u;
            fogAway = u;
            building = Thread.currentThread();
        } catch (Throwable t) {
            fail(t);
        }
    }

    /** ClimateManager.getFogIntensity as Viewpoint's atmosphere sees it. */
    public static float fog(float fog) {
        Thread b = building;
        return b != null && b == Thread.currentThread() ? fog * (1.0f - fogAway) : fog;
    }

    /** True Weathers' shadow washing (Shadows.weakenFor) or distance fade (Shadows.fadeFor) as it applies this frame:
     *  none below ground. */
    public static float shadowWash(float amount) {
        float u = belowNow;
        if (u <= 0.0f) return amount;
        if (!saidShadows && amount > 0.0f) {
            saidShadows = true;
            System.out.println("[Dead County Nights] below ground: no True Weathers shadow weather in cellars and sewers");
        }
        return amount * (1.0f - u);
    }

    /** At the start of Daylight.prepare, right after Atmosphere.apply: the window ends; mist and fog distance. */
    public static void apply(Object scene) {
        clearBelow(scene);
        HeadlightsLogic.weather(scene);
    }

    static void clearBelow(Object scene) {
        building = null;
        if (failed || scene == null) return;
        try {
            if (originY == null) resolve(scene.getClass());
            float u = below(scene);
            if (u <= 0.0f || !ourPack()) return;
            mist.setFloat(scene, mist.getFloat(scene) * (1.0f - u));
            float clearEnd = Math.max(nearReach.getFloat(scene), ((Number) reach.invoke(null)).floatValue());
            float end = fogEnd.getFloat(scene), start = fogStart.getFloat(scene);
            fogEnd.setFloat(scene, end + (clearEnd - end) * u);
            fogStart.setFloat(scene, start + (CLEAR_START * clearEnd - start) * u);
            if (!said) {
                said = true;
                System.out.println("[Dead County Nights] below ground: no weather fog in cellars and sewers");
            }
        } catch (Throwable t) {
            fail(t);
        }
    }

    /** How far below ground the camera's floor is, 0..1 (the scene's origin height is the player's z times the storey
     *  height; on the cellar stairs it is in between). */
    static float below(Object scene) throws Exception {
        float b = (float) (-originY.getDouble(scene) / LEVEL_H);
        return b <= 0.0f ? 0.0f : Math.min(b, 1.0f);
    }

    static void fail(Throwable t) {
        failed = true;
        building = null;
        belowNow = 0.0f;
        System.out.println("[Dead County Nights] fog below ground left as Viewpoint draws it: " + t);
    }

    static void resolve(Class<?> sceneClass) throws Exception {
        ClassLoader cl = sceneClass.getClassLoader();
        mist = sceneClass.getField("mist");
        fogStart = sceneClass.getField("fogStart");
        fogEnd = sceneClass.getField("fogEnd");
        nearReach = sceneClass.getField("nearReach");
        reach = Class.forName("viewpoint.far.FarWorld", false, cl).getMethod("reach");
        Class<?> packs = Class.forName("viewpoint.platform.ShaderPacks", false, cl);
        active = packs.getMethod("active");
        activePack = Class.forName("viewpoint.platform.ShaderPacks$Active", false, cl).getField("pack");
        originY = sceneClass.getField("originY");
    }

    /** ourPack() for other patches that run on the same frames, with Viewpoint's classes looked up if needed. */
    static boolean ourPackFor(Object scene) throws Exception {
        if (originY == null) resolve(scene.getClass());
        return ourPack();
    }

    /** True when the pack Viewpoint draws with is Dead County Nights (by folder name or by one of its options). */
    static boolean ourPack() throws Exception {
        Object a = active.invoke(null);
        Object pack = a == null ? null : activePack.get(a);
        if (pack == null) return false;
        if (pack != lastPack) {
            lastPack = pack;
            lastOurs = OvercastSwayLogic.namedAsOurs(pack) || OvercastSwayLogic.declaresOurOption(pack);
        }
        return lastOurs;
    }
}
