// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * The big yellow flashlight in first person: see {@link FirstPersonTorchLogic}. Viewpoint chooses the flashlight's beam for
 * the frame in Flashlight.snapshot; it is looked at right after that.
 */
public class FirstPersonTorch {
    @Patch(className = "viewpoint.light.Flashlight", methodName = "snapshot")
    public static class Snapshot {
        @Patch.OnExit
        public static void exit(@Patch.Argument(0) Object frame) {
            FirstPersonTorchLogic.beam(frame);
        }
    }
}
