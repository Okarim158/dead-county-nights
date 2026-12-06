// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.util.ArrayList;

/**
 * Mains power round the player, for oc_grade's night (uOcGridPower through OvercastWindLogic): 1 among houses and lit
 * street lamps while the grid is up, 0 away from them. While the grid works the game gives power to every square that is
 * not in a derelict building or in a room the player built (IsoGridSquare.hasGridPower), forests and fields included, so
 * a moonless forest far from any town got the night of a lit town: no small circle round the feet and a brighter floor.
 * Out there no lamp and no window is lit by the grid, so the night there is the night without power.
 *
 * How near the lit places are, measured every half second: the distance from the player to the nearest building on the
 * map (the rectangle of a BuildingDef in the world's meta grid, which holds the whole map, loaded or not), and to the
 * nearest street lamp or other lamp on the grid that is on (a light source of a light switch in the loaded cell: roads out
 * of a town keep their lamps for a while past the last house). Up to FULL squares from a building or LAMP_FULL from a
 * lamp it is a town, from NONE and LAMP_NONE on it is the wilderness, smoothly in between, and the value follows with a
 * time constant, so walking or driving out of a town is never a step. The grid itself still counts at once, as before:
 * once it is off (or in a derelict building) the value is 0 straight away.
 */
public final class LocalPowerLogic {
    /** Squares from the nearest building: up to FULL a town (1), from NONE on the wilderness (0). */
    static final float FULL = 40f, NONE = 90f;
    /** Squares from the nearest lamp that is on: street lamps stand ~30 squares apart along a lit road, so the road
     *  itself stays within LAMP_FULL of one, while the woods beside it go dark within LAMP_NONE. */
    static final float LAMP_FULL = 16f, LAMP_NONE = 30f;
    /** How often the nearest building is looked up again. */
    static final long RECHECK_NS = 500_000_000L;
    /** Seconds the value takes to follow (one time constant). */
    static final float SECONDS = 1.0f;
    /** A move longer than this between two lookups is a teleport (or the world just loaded): the value jumps there. */
    static final float JUMP = 50f;
    /** Squares per meta grid cell, and how far a large building may reach out of the cell that lists it. */
    static final int CELL = 256, MARGIN = 64;

    /** Nearness 0..1 as it follows (negative until the first lookup), what it follows, where that was measured. */
    static float near = -1f, target, atX, atY;
    static long checkedAt, lastNanos;
    static boolean failed;

    private LocalPowerLogic() {
    }

    /** Game thread, once per frame's snapshot of the characters: px, py = the player's square coordinates, grid = the
     *  player's square has power in the game (IsoGridSquare.hasGridPower). Returns the value for uOcGridPower. */
    public static float update(float px, float py, boolean grid) {
        if (failed) return grid ? 1f : 0f;
        try {
            long now = System.nanoTime();
            boolean jumped = Math.abs(px - atX) > JUMP || Math.abs(py - atY) > JUMP;
            if (near < 0f || jumped || now - checkedAt >= RECHECK_NS) {
                checkedAt = now;
                target = Math.max(fade(nearestBuilding(px, py), FULL, NONE), fade(nearestLamp(px, py), LAMP_FULL, LAMP_NONE));
                atX = px;
                atY = py;
                if (near < 0f || jumped) near = target;
            }
            float dt = lastNanos == 0L ? 0f : Math.min((now - lastNanos) / 1.0e9f, 1f);
            lastNanos = now;
            near += (target - near) * (1f - (float) Math.exp(-dt / SECONDS));
            return grid ? near : 0f;
        } catch (RuntimeException e) {
            // a list changed under the lookup: the last value stays (a town until the first lookup works)
            return grid ? (near < 0f ? 1f : near) : 0f;
        } catch (Throwable t) {
            failed = true;
            System.out.println("[Dead County Nights] power round the player off (the square's own power is used): " + t);
            return grid ? 1f : 0f;
        }
    }

    /** Distance in squares from (px, py) to the nearest building's rectangle (0 inside one), at most NONE + MARGIN. */
    static float nearestBuilding(float px, float py) {
        zombie.iso.IsoMetaGrid grid = zombie.iso.IsoWorld.instance.getMetaGrid();
        float best = NONE + MARGIN;
        int reach = (int) NONE + MARGIN;
        int cx0 = Math.floorDiv((int) Math.floor(px) - reach, CELL), cx1 = Math.floorDiv((int) Math.floor(px) + reach, CELL);
        int cy0 = Math.floorDiv((int) Math.floor(py) - reach, CELL), cy1 = Math.floorDiv((int) Math.floor(py) + reach, CELL);
        for (int cy = cy0; cy <= cy1; cy++) {
            for (int cx = cx0; cx <= cx1; cx++) {
                zombie.iso.IsoMetaCell cell = grid.getCellData(cx, cy);
                if (cell == null) continue;
                ArrayList<zombie.iso.BuildingDef> list = cell.buildings;
                for (int i = 0, n = list.size(); i < n; i++) {
                    zombie.iso.BuildingDef b = list.get(i);
                    if (b == null) continue;
                    float dx = Math.max(Math.max(b.x - px, px - b.x2), 0f), dy = Math.max(Math.max(b.y - py, py - b.y2), 0f);
                    float d = (float) Math.sqrt(dx * dx + dy * dy);
                    if (d < best) best = d;
                }
            }
        }
        return best;
    }

    /** Distance in squares from (px, py) to the nearest lamp on the grid that is on, in the loaded cell (more than
     *  LAMP_NONE when there is none). Only light switches' lights count (hydroPowered): a fire or a torch is no lamp. */
    static float nearestLamp(float px, float py) {
        zombie.iso.IsoCell cell = zombie.iso.IsoCell.getInstance();
        float best = LAMP_NONE + 1f;
        if (cell == null) return best;
        java.util.List<zombie.iso.IsoLightSource> list = cell.getLamppostPositions();
        for (int i = 0, n = list.size(); i < n; i++) {
            zombie.iso.IsoLightSource l = list.get(i);
            if (l == null || !l.active || !l.hydroPowered) continue;
            float dx = l.x + 0.5f - px, dy = l.y + 0.5f - py;
            float d = (float) Math.sqrt(dx * dx + dy * dy);
            if (d < best) best = d;
        }
        return best;
    }

    /** 1 up to full squares, 0 from none on, smoothly in between. */
    static float fade(float d, float full, float none) {
        float t = d <= full ? 0f : (d >= none ? 1f : (d - full) / (none - full));
        return 1f - t * t * (3f - 2f * t);
    }
}
