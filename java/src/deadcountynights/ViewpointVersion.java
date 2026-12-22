// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights;

import java.io.InputStream;
import java.util.Properties;

import me.zed_0xff.zombie_buddy.PatchEngine;

/**
 * Applies this mod's Viewpoint patches when Viewpoint is a version this release was tested with, or when everything the
 * patches hook into is unchanged.
 *
 * The patches change Viewpoint's own classes (shader source as it is read, uniforms when a program is used, the
 * character snapshot, tile meshes, the frame's weather below ground, the copy for frame generation) and, while
 * Viewpoint builds a frame's atmosphere below ground, the fog it reads from the game.
 * <ul>
 *   <li>A version listed in {@link #TESTED} was tried in the game: the patches go on.</li>
 *   <li>Any other version (a later hotfix, or one whose number can't be read) is looked over by {@link ViewpointHooks}:
 *       the class and method every patch aims at, the fields and methods the patches' code looks up in Viewpoint, and
 *       the shader lines the plant sway extends. When all of them are there as this release expects, the patches go
 *       on. When Viewpoint changed one of them, none is applied and the console names what changed.</li>
 * </ul>
 * It is all of the patches or none: they are not independent. OvercastWind hands the other patches' values to the
 * shaders and tells the grade pass to leave the screen effects to FrameGenOverlay, the sway that OvercastSway adds needs
 * OvercastWind's uniforms and BushFoliage's normals, and UndergroundAir opens a window in one patched method that it
 * closes in another. A part of them would be a picture nobody has seen.
 *
 * The shader pack itself is installed and works either way, with the fallbacks written into its shaders.
 *
 * The version is the one Viewpoint's jar was built as: {@code version=} in {@code /viewpoint/build.properties} inside
 * Viewpoint.jar (what Viewpoint itself reports as its build). If that file can't be read, the {@code modversion} of
 * Viewpoint's mod.info, as the game read it, is used instead.
 */
public final class ViewpointVersion {
    /** Viewpoint versions the patches were tried with in the game, one number per part (major, minor, patch, build).
     *  A version missing here still gets the patches while nothing they hook into has changed; add it after a test in
     *  the game. */
    static final int[][] TESTED = {{0, 1, 7}, {0, 1, 7, 1}, {0, 1, 7, 2}};
    static final String PATCHES = "deadcountynights.patches";
    /** Game classes the patches change that the game has already loaded when they go on (see
     *  {@link #describeLoadedTargets}). */
    static final String[] LOADED_TARGETS = {"zombie.iso.weather.ClimateManager"};
    static final String LOG = Main.LOG;
    static final String ON = "patches on (plant sway, wind, shader values, no weather fog or weather light below ground,"
            + " screen effects with frame generation)";
    static final String OFF = "plant sway and the values the shaders get from the game stay off (the shader pack still"
            + " works)";
    /** How many changed places one console line names (the rest is a count). */
    static final int NAMED = 12;

    private ViewpointVersion() {
    }

    public static void applyPatches() {
        String version = read();
        String viewpoint;
        if (version != null && tested(version)) {
            viewpoint = "Viewpoint " + version;
        } else {
            String untested = version == null ? "Viewpoint's version could not be read"
                    : "Viewpoint " + version + " is not a tested version (tested: " + testedList() + ")";
            ViewpointHooks.Result hooks;
            try {
                hooks = ViewpointHooks.check();
            } catch (Throwable t) {
                System.out.println(LOG + untested + ", and what the patches hook into could not be looked over (" + t
                        + "): " + OFF + ". Look for a Dead County Nights update.");
                return;
            }
            if (!hooks.outside().isEmpty()) {
                System.out.println(LOG + "not as this release expects, in the game or another mod: "
                        + named(hooks.outside()) + ". The part of the patches that needs it stays off.");
            }
            if (!hooks.changed().isEmpty()) {
                System.out.println(LOG + untested + ", and it changed what the patches hook into: " + OFF
                        + ". Missing or changed: " + named(hooks.changed()) + ". Look for a Dead County Nights update.");
                return;
            }
            viewpoint = untested + ", but everything the patches hook into is unchanged (" + hooks.patches()
                    + " patches, " + hooks.places() + " places looked over)";
        }
        describeLoadedTargets();
        // the same call ZombieBuddy makes for the package named in mod.info (null: its default class loader)
        PatchEngine.applyPatches(PATCHES, null);
        System.out.println(LOG + viewpoint + ": " + ON);
    }

    static String named(java.util.List<String> places) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < places.size() && i < NAMED; i++) s.append(i > 0 ? "; " : "").append(places.get(i));
        if (places.size() > NAMED) s.append("; and ").append(places.size() - NAMED).append(" more");
        return s.toString();
    }

    /**
     * Describes the game classes the patches change that are already loaded when the patches go on, so that the classes
     * named in their fields and methods are loaded here, the normal way, with every mod's patches.
     *
     * ZombieBuddy patches a class that is already loaded by retransforming it, and Byte Buddy then describes that class
     * by reflection while it holds a lock it shares with every transformer installed through ZombieBuddy, so with every
     * Java mod's patches: a class this reflection loads for the first time is passed over by all of them and stays
     * unpatched for the rest of the game. The game has loaded ClimateManager (whose fog UndergroundAir changes) by then,
     * but not yet ThunderStorm, which ClimateManager names in a field and in getThunderStorm(). So patching ClimateManager
     * loaded ThunderStorm without the patch Viewpoint puts on ThunderStorm.enqueueThunderEvent (its lightning, and the
     * pack's flash, which reads Viewpoint's lightning, never saw a strike) and without True Weathers' patches on it.
     * Reflecting here, before the lock is taken, loads those classes while every installed transformer can see them.
     */
    static void describeLoadedTargets() {
        for (String name : LOADED_TARGETS) {
            try {
                Class<?> c = Class.forName(name, false, ClassLoader.getSystemClassLoader());
                for (java.lang.reflect.Field f : c.getDeclaredFields()) f.getGenericType();
                for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
                    m.getGenericReturnType();
                    m.getGenericParameterTypes();
                    m.getGenericExceptionTypes();
                }
                for (java.lang.reflect.Constructor<?> k : c.getDeclaredConstructors()) {
                    k.getGenericParameterTypes();
                    k.getGenericExceptionTypes();
                }
            } catch (Throwable t) {
                System.out.println(LOG + "could not look over " + name + " before patching it: " + t);
            }
        }
    }

    static boolean tested(String version) {
        for (int[] t : TESTED) if (text(t).equals(version)) return true;
        return false;
    }

    static String text(int[] parts) {
        StringBuilder s = new StringBuilder();
        for (int p : parts) {
            if (s.length() > 0) s.append('.');
            s.append(p);
        }
        return s.toString();
    }

    static String testedList() {
        StringBuilder s = new StringBuilder();
        for (int[] t : TESTED) {
            if (s.length() > 0) s.append(", ");
            s.append(text(t));
        }
        return s.toString();
    }

    /** Viewpoint's version, or null when neither source can be read. */
    static String read() {
        try (InputStream in = ClassLoader.getSystemResourceAsStream("viewpoint/build.properties")) {
            if (in != null) {
                Properties p = new Properties();
                p.load(in);
                String v = p.getProperty("version");
                if (v != null && !v.isBlank()) return v.strip();
            }
        } catch (Throwable t) {
            // fall back to mod.info
        }
        try {
            Class<?> info = Class.forName("zombie.gameStates.ChooseGameInfo");
            Object mod = info.getMethod("getModDetails", String.class).invoke(null, "Viewpoint");
            if (mod == null) return null;
            Object v = mod.getClass().getMethod("getModVersion").invoke(mod);
            return v == null || v.toString().isBlank() ? null : v.toString().strip();
        } catch (Throwable t) {
            return null;
        }
    }
}
