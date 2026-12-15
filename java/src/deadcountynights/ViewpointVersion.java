// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights;

import java.io.InputStream;
import java.util.Properties;

import me.zed_0xff.zombie_buddy.PatchEngine;

/**
 * Applies this mod's Viewpoint patches only for Viewpoint versions this release was tested with.
 *
 * The patches change Viewpoint's own classes (shader source as it is read, uniforms when a program is used, the
 * character snapshot, tile meshes, the frame's weather below ground, the copy for frame generation) and, while
 * Viewpoint builds a frame's atmosphere below ground, the fog it reads from the game, so they are pinned to known
 * Viewpoint builds, as Viewpoint's authors ask of add-ons. With any other version (or when the version can't be read) no patch is applied and the console says so;
 * the shader pack itself is installed and works either way, with the fallbacks written into its shaders.
 *
 * The version is the one Viewpoint's jar was built as: {@code version=} in {@code /viewpoint/build.properties} inside
 * Viewpoint.jar (what Viewpoint itself reports as its build). If that file can't be read, the {@code modversion} of
 * Viewpoint's mod.info, as the game read it, is used instead.
 */
public final class ViewpointVersion {
    /** Viewpoint versions the patches were tested with, one number per part (major, minor, patch, build). The only
     *  list to change for a new Viewpoint release. */
    static final int[][] TESTED = {{0, 1, 7}, {0, 1, 7, 1}};
    static final String PATCHES = "deadcountynights.patches";
    /** Game classes the patches change that the game has already loaded when they go on (see
     *  {@link #describeLoadedTargets}). */
    static final String[] LOADED_TARGETS = {"zombie.iso.weather.ClimateManager"};
    static final String LOG = Main.LOG;

    private ViewpointVersion() {
    }

    public static void applyPatches() {
        String version = read();
        if (version == null) {
            System.out.println(LOG + "Viewpoint's version could not be read: plant sway and the values the shaders get"
                    + " from the game stay off (the shader pack still works)");
            return;
        }
        if (!tested(version)) {
            System.out.println(LOG + "Viewpoint " + version + " is not a version this release was tested with ("
                    + testedList() + "): plant sway and the values the shaders get from the game stay off"
                    + " (the shader pack still works). Look for a Dead County Nights update.");
            return;
        }
        describeLoadedTargets();
        // the same call ZombieBuddy makes for the package named in mod.info (null: its default class loader)
        PatchEngine.applyPatches(PATCHES, null);
        System.out.println(LOG + "Viewpoint " + version + ": patches on (plant sway, wind, shader values, no weather fog or"
                + " weather light below ground, screen effects with frame generation)");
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
