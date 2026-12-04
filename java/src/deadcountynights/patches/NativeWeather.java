// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * The pack's own weather signals ({@link NativeWeatherLogic}), read once per frame in Daylight.prepare: it is called right
 * after Atmosphere.apply, when Viewpoint and True Weathers have written all of the frame's weather. Viewpoint's sky
 * profiles (coverAlong, typeAlong, rainAlong) are only read here, never changed.
 */
public class NativeWeather {
    @Patch(className = "viewpoint.light.Daylight", methodName = "prepare")
    public static class Prepare {
        @Patch.OnEnter
        public static void enter(@Patch.Argument(0) Object scene) {
            NativeWeatherLogic.apply(scene);
        }
    }

    /** Viewpoint's lightning got a strike from the game: its patch on ThunderStorm.enqueueThunderEvent is on (the only
     *  caller of Lightning.struck), so the flash stays Viewpoint's own. Only read, nothing changed. */
    @Patch(className = "viewpoint.environment.Lightning", methodName = "struck")
    public static class Struck {
        @Patch.OnEnter
        public static void enter() {
            NativeWeatherLogic.viewpointStruck();
        }
    }
}
