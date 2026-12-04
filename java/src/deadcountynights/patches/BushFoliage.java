// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * Bushes sway like plants.
 *
 * Viewpoint's shaders treat a vertex as foliage when its normal is shorter than 1, and the pack's sway moves standing
 * tiles marked that way. Bush tiles are built as plain solid meshes, so their finished mesh gets foliage normals
 * here: bush light becomes that of leaves, and the wind moves them. Only the mesh handed to Viewpoint changes.
 *
 * Shortening is idempotent (a normal already shorter than 0.9 is left alone), so a second copy of this patch changes
 * nothing.
 */
public class BushFoliage {
    @Patch(className = "viewpoint.world.TileMeshes", methodName = "create")
    public static class Create {
        @Patch.OnExit
        public static void exit(@Patch.Argument(0) Object sprite, @Patch.Return Object mesh) {
            BushFoliageLogic.foliage(sprite, mesh);
        }
    }
}
