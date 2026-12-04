// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * The pack's screen effects stay on the screen with Viewpoint's frame generation on.
 *
 * Viewpoint's frame generation (FSR 3) builds the frames in between from a copy of the picture without the HUD and
 * moves that copy along the world's motion. The pack draws its raindrops, vignette and grain in its last pass, inside
 * Viewpoint's picture, so in every generated frame they slid with the world while the camera turned, and the vignette's
 * dark corners swung across the screen. With frame generation on, the grade pass leaves them out (uOcFrameGen) and they
 * are drawn here, right after Viewpoint copies the picture without the HUD and under the game's UI, so frame generation
 * treats them like the HUD and leaves them in place. Without frame generation nothing changes. Details in
 * FrameGenOverlayLogic.
 */
public class FrameGenOverlay {
    @Patch(className = "viewpoint.render.FrameGenPass", methodName = "copyHudless")
    public static class AfterHudless {
        @Patch.OnExit
        public static void exit() {
            FrameGenOverlayLogic.afterHudless();
        }
    }
}
