// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * Values the Dead County Nights shaders get from the game.
 *
 * Viewpoint animates its plants on the CPU and gives the program that draws tiles and models no clock and no wind, so
 * the pack's sway (lib/oc_wave.glsl, added to that program by {@link OvercastSway}) had nothing to move with. Whenever
 * Viewpoint switches to a shader program that declares the pack's own uniforms (uOcTime, uOcWind), they are set here:
 * seconds since start and the game's wind. Programs without them are left alone.
 *
 * The same programs also get the characters next to the player (uOcMovers, uOcMoverCount), so bushes and grass part
 * around someone standing in them and shake while someone walks through, the way a 2D bush shakes in the game. They
 * are collected when Viewpoint takes its per-frame snapshot of characters, on the game's thread. Each comes with a point
 * trailing behind them (uOcTrails), the plants' memory of who just went past.
 *
 * The grade pass gets the player's feet (uOcPlayer), how lit the player's room is in the game's own lighting
 * (uOcRoomLight: a room lit only by a floor lamp went black away from the lamp, and Viewpoint's image alone can't
 * tell a lit room from a dark one) and, when the Dead County mod is there, where characters hold its lit torch
 * (uOcFires, uOcFireCount: by colour alone firelight can't be told from a flashlight's beam). Without Dead County
 * there are no such torches and the fire list stays empty.
 *
 * With Viewpoint's frame generation on, the grade pass also gets uOcFrameGen (see {@link FrameGenOverlay}): its
 * vignette and grain are then drawn after Viewpoint's copy of the picture without the HUD. It also gets uOcHdr, whether
 * Windows HDR is on for the game's screen ({@link WindowsHdrLogic}), for the Auto setting of the Windows HDR option.
 *
 * Setting a uniform is idempotent: if another mod loads its own copy of these patches, both write the same values
 * into the same uniforms. Each copy keeps its own clock ({@link OvercastWindLogic#START}), started by the same first
 * patched call, and the copy that runs last writes uOcTime every time, so the sway runs on one clock either way.
 */
public class OvercastWind {
    @Patch(className = "viewpoint.platform.GlProgram", methodName = "use")
    public static class Use {
        @Patch.OnExit
        public static void exit(@Patch.This Object program) {
            OvercastWindLogic.apply(program);
        }
    }

    @Patch(className = "viewpoint.models.Characters", methodName = "snapshot")
    public static class Snapshot {
        @Patch.OnExit
        public static void exit(@Patch.Argument(0) Object frame, @Patch.Argument(1) Object cell,
                                @Patch.Argument(2) Object player) {
            OvercastWindLogic.movers(frame, cell, player);
        }
    }
}
