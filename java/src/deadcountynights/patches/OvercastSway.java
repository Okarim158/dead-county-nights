// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * Grass, plants and bushes swaying in the wind.
 *
 * Viewpoint's plant vertices come from lib/mesh_vertex.glsl, an engine file the pack can't change without shipping a
 * copy of it. Instead, when Viewpoint reads that file for this pack, a few of its lines are matched as anchors and
 * extended: the pack's lib/oc_wave.glsl is included after lib/corpse_card.glsl, bush positions get ocSway(...) added
 * (wind and characters) and plant cards ocPlantPush(...) (characters only: Viewpoint 0.1.7 sways them in the wind).
 * Viewpoint's lib/plant.glsl, read for this pack, gets one line changed the same way: a fixed sway pace for plant cards
 * and trees (see OvercastSwayLogic.PLANT_TO).
 * The same hook hands lib/spots.glsl to HeadlightsLogic (stronger low beams for cars).
 * Nothing of Viewpoint's is copied. If an anchor is missing (a Viewpoint update changed the file) or the active pack
 * has no lib/oc_wave.glsl, the source is left as it is and the console says so once.
 *
 * The change carries a marker and is made only once: a source that already includes lib/oc_wave.glsl (changed by
 * another copy of this patch loaded by another mod) is left as it is.
 */
public class OvercastSway {
    @Patch(className = "viewpoint.platform.Shaders", methodName = "read")
    public static class Read {
        @Patch.OnExit
        public static void exit(@Patch.Argument(0) String name, @Patch.AllArguments Object[] args,
                                @Patch.Return(readOnly = false) String source) {
            source = OvercastSwayLogic.inject(name, args, source);
        }
    }
}
