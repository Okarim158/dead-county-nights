// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

/**
 * The glow of Louisville on the night sky: uOcCity for oc_grade (xy = direction of the city in the scene's x and z, unit
 * length; z = half width of the glow on the horizon in radians; w = strength 0..1).
 *
 * The game has no such light, so it is worked out from where the player stands: the part of the sky the city's built-up
 * area takes from there, weaker with distance, none inside the city and none once the power grid is off (the world's
 * shut-off date, not a square's own no-power flag: a town does not go dark because of where the player stands).
 * The strength follows slowly, so walking into town or the moment the grid dies is never a jump in the sky.
 */
public final class CityGlowLogic {
    /** Louisville's built-up area on the game's map (squares), from the density of the map's cells and the game's own
     *  Louisville maps. */
    static final float WEST = 11900f, EAST = 14400f, NORTH = 1000f, SOUTH = 3800f;
    /** Squares outside that area over which the glow comes up from nothing: standing at its edge there is none yet. */
    static final float ENTER = 900f;
    /** Squares from the area at which the glow is at half strength. */
    static final float HALF = 14000f;
    /** Seconds the strength takes to follow (one time constant). */
    static final float SECONDS = 6f;
    /** How much further than the city's own corners the light in the air spreads, and the narrowest glow in radians: very
     *  far away the city is small, its light in the air is not. */
    static final float SPREAD = 1.25f;
    static final float MIN_WIDTH = 0.35f;

    static volatile float dirX, dirZ, width = 1f, strength;
    static long lastNanos;
    static boolean failed;

    private CityGlowLogic() {
    }

    /** Game thread, once per frame's snapshot of the characters; px, py = the player's square coordinates. */
    public static void update(float px, float py) {
        if (failed) return;
        try {
            float cx = 0.5f * (WEST + EAST) - px, cy = 0.5f * (NORTH + SOUTH) - py;
            float len = (float) Math.hypot(cx, cy);
            float dx = Math.max(Math.max(WEST - px, px - EAST), 0f), dy = Math.max(Math.max(NORTH - py, py - SOUTH), 0f);
            float away = (float) Math.hypot(dx, dy);
            float want = 0f;
            if (zombie.SandboxOptions.instance.doesPowerGridExist()) {
                float t = Math.min(away / ENTER, 1f);
                want = t * t * (3f - 2f * t) / (1f + (away / HALF) * (away / HALF));
            }
            // The scene runs against the map on both axes.
            if (len > 1f) {
                dirX = -cx / len;
                dirZ = -cy / len;
                width = Math.max(SPREAD * halfWidth(px, py, cx / len, cy / len), MIN_WIDTH);
            }
            long now = System.nanoTime();
            float dt = lastNanos == 0L ? 1000f : Math.min((now - lastNanos) / 1.0e9f, 1000f);
            lastNanos = now;
            strength += (want - strength) * (1f - (float) Math.exp(-dt / SECONDS));
        } catch (Throwable t) {
            failed = true;
            strength = 0f;
            System.out.println("[Dead County Nights] the glow of the city off: " + t);
        }
    }

    /** The largest angle between the direction of the area's centre (ux, uy) and any of its corners. */
    static float halfWidth(float px, float py, float ux, float uy) {
        float most = 0f;
        for (int i = 0; i < 4; i++) {
            float x = ((i & 1) == 0 ? WEST : EAST) - px, y = ((i & 2) == 0 ? NORTH : SOUTH) - py;
            float a = (float) Math.abs(Math.atan2(ux * y - uy * x, ux * x + uy * y));
            if (a > most) most = a;
        }
        return most;
    }
}
