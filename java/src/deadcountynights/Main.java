// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights;

/**
 * Dead County Nights: entry point called by ZombieBuddy.
 *
 * When it starts: ZombieBuddy loads Java mods while the game loads its mod list (ZomboidFileSystem.loadMods). It adds
 * one jar after another to the class path, in mod order (this mod comes after Viewpoint: mod.info loadModAfter), and
 * for each jar calls {@code <javaPkgName>.Main.main()} first and applies the patches of {@code <javaPkgName>} after it.
 * Everything here therefore runs once per game start, on the loading thread, before any of this mod's patches exist.
 *
 * Will the pack be there in time? Viewpoint reads its shader pack folder once, in Graphics.start(), which it runs from
 * its end-of-frame hook on the first frame drawn after Viewpoint is loaded. ZombieBuddy draws nothing between loading
 * one jar and the next (its loading text is only shown while it asks for approvals, before any jar is loaded), and in
 * a normal start Viewpoint lists the shader packs only after all Java mods and the game's textures have loaded. So a
 * pack copied here is listed on the same start. The exception is enabling this mod while the game already runs (the
 * main menu's mod list): Viewpoint has read the folder by then, and a Viewpoint pack is only read again on the next
 * start (Viewpoint's Rescan button is for Minecraft packs only). Hence "restart the game once" in the console.
 *
 * Two independent parts:
 * <ul>
 *   <li>{@link PackInstaller} copies the bundled pack into Viewpoint's pack folder. It runs always, whatever the
 *       Viewpoint version, because it changes no Viewpoint class.</li>
 *   <li>{@link ViewpointVersion} applies the patches in {@code deadcountynights.patches} (plant sway, wind, the
 *       values the shaders get from the game) for Viewpoint versions this release was tested with, and for any other
 *       version in which {@link ViewpointHooks} finds everything the patches hook into unchanged. They live in a
 *       sub-package on purpose: ZombieBuddy applies by itself only the patches of the exact package named in mod.info,
 *       so nothing is patched unless that check passes.</li>
 * </ul>
 */
public final class Main {
    public static final String LOG = "[Dead County Nights] ";

    private Main() {
    }

    public static void main(String[] args) {
        try {
            PackInstaller.install();
        } catch (Throwable t) {
            System.out.println(LOG + "shader pack not installed: " + t);
        }
        try {
            ViewpointVersion.applyPatches();
        } catch (Throwable t) {
            System.out.println(LOG + "Viewpoint patches off: " + t);
        }
    }
}
