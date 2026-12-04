// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import me.zed_0xff.zombie_buddy.Patch;

/**
 * No weather fog below ground.
 *
 * Viewpoint builds each frame's air and light from the game's weather (Atmosphere.apply): fog intensity feeds its mist,
 * its fog distance and the way it lights the scene. Below ground that lit the dark: with fog outside, the walls of an
 * unlit cellar at noon came out grey and readable (about twice the light of a clear day, which the picture's contrast
 * turned into "black" against "clearly visible"), without it they were black. While the player is below ground level
 * and this pack is active, Viewpoint's atmosphere for the frame is built as if there were no fog, and the frame's
 * mist and fog distance are those of clear weather, in proportion to how far below ground the camera's floor is (half
 * way down the cellar stairs, half of it is left). The game's weather itself is not changed: only the value
 * Viewpoint reads while building its atmosphere, on that thread, for that call.
 *
 * Atmosphere.apply starts the window, Daylight.prepare (called right after it, when Viewpoint's and other mods'
 * additions to the frame's weather are done) ends it and clears the mist and fog distance.
 *
 * True Weathers (when installed) softens Viewpoint's sun shadows in its weather: under cloud, snow, rain and haze the
 * shadowed side is washed towards "sunlit" and far shadows fade out. Below ground that let the sun into an unlit
 * cellar: in falling snow its walls came out grey and readable (in the game window about 26 against 13 for Viewpoint's
 * picture, and against black with this pack in clear weather). While the player is below ground and this pack is
 * active, that washing and fading are taken away in the same proportion as the fog above; True Weathers' soft shadow
 * edges and everything above ground stay as they are. Without True Weathers this patch never applies.
 */
public class UndergroundAir {
    @Patch(className = "viewpoint.environment.Atmosphere", methodName = "apply")
    public static class Apply {
        @Patch.OnEnter
        public static void enter(@Patch.Argument(0) Object scene) {
            UndergroundAirLogic.atmosphereStarts(scene);
        }
    }

    @Patch(className = "zombie.iso.weather.ClimateManager", methodName = "getFogIntensity")
    public static class Fog {
        @Patch.OnExit
        public static void exit(@Patch.Return(readOnly = false) float fog) {
            fog = UndergroundAirLogic.fog(fog);
        }
    }

    @Patch(className = "vptw.Shadows", methodName = "weakenFor")
    public static class WeatherShadows {
        @Patch.OnExit
        public static void exit(@Patch.Return(readOnly = false) float weaken) {
            weaken = UndergroundAirLogic.shadowWash(weaken);
        }
    }

    @Patch(className = "vptw.Shadows", methodName = "fadeFor")
    public static class WeatherShadowFade {
        @Patch.OnExit
        public static void exit(@Patch.Return(readOnly = false) float fade) {
            fade = UndergroundAirLogic.shadowWash(fade);
        }
    }

    @Patch(className = "viewpoint.light.Daylight", methodName = "prepare")
    public static class Prepare {
        @Patch.OnEnter
        public static void enter(@Patch.Argument(0) Object scene) {
            UndergroundAirLogic.apply(scene);
        }
    }
}
