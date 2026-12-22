// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/**
 * Weather signals worked out from the game and from Viewpoint, so the pack looks the same without True Weathers (True
 * Weathers, when it runs, still adds its own on top: the shaders take the larger of the two). Set as uOcWeather
 * (x storm, y blizzard, z approaching front, w lightning flash, each 0..1) by {@link OvercastWindLogic} on every
 * program that declares it; without this mod's Java part the uniform stays 0.
 *
 * Read in Daylight.prepare (called from {@link NativeWeather}), on the game's thread,
 * after Viewpoint's Weather.snapshot has put the frame's lightning into the scene and Atmosphere.apply its weather:
 * - storm and blizzard: the stage of the game's weather period (thunderstorm or tropical storm; blizzard), scaled by its
 *   strength, and for a while after each lightning strike;
 * - front: rain in Viewpoint's sky profile upwind of the player (the profile runs along the cloud wind, so its entries
 *   before the middle are the weather that is coming), fading as the rain reaches the player;
 * - flash: Viewpoint's own lightning brightness (SceneData.lightning, the value its clouds light up with; True Weathers
 *   writes its strikes and cloud flashes into it in Atmosphere.apply, before this).
 *
 * Viewpoint learns of the game's strikes only through its patch on ThunderStorm.enqueueThunderEvent. When another Java
 * mod's patch on an already loaded class makes ZombieBuddy load ThunderStorm first (see ViewpointVersion), that patch is
 * not on and the game's strikes reach neither Viewpoint nor the pack. Until Viewpoint has shown that it gets them
 * ({@link #viewpointStruck}, from NativeWeather.Struck), the flash is therefore also taken from the game's own lightning
 * for the player (ThunderStorm's lightning info: its strength, fading as the game's own flash fades), the larger of the
 * two. Once Viewpoint has had a strike, its value alone is used.
 *
 * While {@link #HIDE_CLOUD_LIGHTNING_GLOW} is true, SceneData.lightning is set to 0 for this frame once read: Viewpoint's
 * cloud program (uLightning) lights the clouds with a glow around the brightest strike, 900 m above it, which wanders
 * over the sky from strike to strike. The pack lights the whole sky and world with the flash instead (uOcWeather.w, True
 * Weathers' uTWFlash, which does not read this field). Weather.snapshot writes the field again every frame, so nothing
 * else of Viewpoint's lightning changes. This is the only place where the pack changes how Viewpoint draws its clouds.
 *
 * Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 * ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together.
 */
public final class NativeWeatherLogic {
    /** Seconds the storm and blizzard values take to follow the weather, and to fade after the last lightning. */
    static final float SECONDS = 20f, AFTER_STRIKE = 90f;
    /** Profile entries (512 m each) upwind of the player that count for an approaching front: 1 to 12 km. */
    static final int FRONT_FROM = 2, FRONT_TO = 24;
    /** True: Viewpoint's lightning glow inside the clouds is turned off (see above); false: its clouds light up as
     *  Viewpoint draws them, and the pack's flash still reads the value. */
    static final boolean HIDE_CLOUD_LIGHTNING_GLOW = true;
    /** Rain in a profile entry that already means a full rain cloud in Viewpoint's sky. */
    static final float RAIN_CLOUD = 0.1f;

    static volatile float storm, blizzard, front, flash;

    static Method climate, period, running, thunder, tropical, isBlizzard, strength, storming;
    static Field lightning, rainAlong;
    static boolean failed, said;
    static long lastNanos;
    static float struck;

    /** True once Viewpoint's lightning has had a strike from the game (its ThunderStorm patch is on). */
    static volatile boolean viewpointSeen;
    static Method thunderStorm, player, playerNum;
    static Field infos, infoState, infoStrength, infoMod;
    static boolean gameFailed, gameSaid;

    private NativeWeatherLogic() {
    }

    /** Viewpoint's Lightning.struck (NativeWeather.Struck): the game's strikes reach Viewpoint. */
    public static void viewpointStruck() {
        viewpointSeen = true;
    }

    /** The game's own lightning flash for the local player, 0..1: the strike's strength while the game applies its
     *  lightning, fading as the game's flash fades (ThunderStorm.update: lightningMod runs 0 to 1 over the flash).
     *  The fade goes with the fourth power of what is left of the game's flash, so the sky stays above half the flash
     *  for about a quarter of a second and then fades out, like Viewpoint's own flash, not like a lamp going out. */
    static float gameFlash(Object cm) {
        if (gameFailed || cm == null) return 0f;
        try {
            if (thunderStorm == null) {
                ClassLoader cl = cm.getClass().getClassLoader();
                thunderStorm = cm.getClass().getMethod("getThunderStorm");
                Class<?> ts = Class.forName("zombie.iso.weather.ThunderStorm", false, cl);
                Class<?> info = Class.forName("zombie.iso.weather.ThunderStorm$PlayerLightningInfo", false, cl);
                Class<?> ip = Class.forName("zombie.characters.IsoPlayer", false, cl);
                player = ip.getMethod("getInstance");
                playerNum = ip.getMethod("getPlayerNum");
                infos = ts.getDeclaredField("lightningInfos");
                infoState = info.getField("lightningState");
                infoStrength = info.getField("lightningStrength");
                infoMod = info.getField("lightningMod");
                infos.setAccessible(true);
                infoState.setAccessible(true);
                infoStrength.setAccessible(true);
                infoMod.setAccessible(true);
            }
            Object ts = thunderStorm.invoke(cm);
            Object p = player.invoke(null);
            if (ts == null || p == null) return 0f;
            Object[] all = (Object[]) infos.get(ts);
            int n = (Integer) playerNum.invoke(p);
            if (all == null || n < 0 || n >= all.length || all[n] == null) return 0f;
            Object state = infoState.get(all[n]);
            if (state == null || !"ApplyLightning".equals(((Enum<?>) state).name())) return 0f;
            float s = infoStrength.getFloat(all[n]) * (float) Math.pow(Math.max(1f - infoMod.getFloat(all[n]), 0f), 4);
            if (s > 0f && !gameSaid) {
                gameSaid = true;
                System.out.println("[Dead County Nights] lightning: Viewpoint has had no strike from the game, the flash"
                        + " follows the game's own lightning until it has (another mod loaded ThunderStorm before"
                        + " Viewpoint's patch on it was on)");
            }
            return Math.min(Math.max(s, 0f), 1f);
        } catch (Throwable t) {
            gameFailed = true;
            System.out.println("[Dead County Nights] the game's own lightning not read: " + t);
            return 0f;
        }
    }

    /** Daylight.prepare, game thread. */
    public static void apply(Object scene) {
        if (failed || scene == null) return;
        try {
            if (!UndergroundAirLogic.ourPackFor(scene)) {
                storm = blizzard = front = flash = 0f;
                return;
            }
            if (climate == null) {
                Class<?> cm = Class.forName("zombie.iso.weather.ClimateManager");
                Class<?> wp = Class.forName("zombie.iso.weather.WeatherPeriod");
                climate = cm.getMethod("getInstance");
                period = cm.getMethod("getWeatherPeriod");
                storming = cm.getMethod("getIsThunderStorming");
                running = wp.getMethod("isRunning");
                thunder = wp.getMethod("isThunderStorm");
                tropical = wp.getMethod("isTropicalStorm");
                isBlizzard = wp.getMethod("isBlizzard");
                strength = wp.getMethod("getCurrentStrength");
                lightning = scene.getClass().getField("lightning");
                rainAlong = scene.getClass().getField("rainAlong");
            }
            long now = System.nanoTime();
            float dt = lastNanos == 0L ? 0f : Math.min((now - lastNanos) * 1.0e-9f, 5f);
            lastNanos = now;

            Object cm = climate.invoke(null);
            float f = Math.min(Math.max(lightning.getFloat(scene), 0f), 1f);
            if (!viewpointSeen) f = Math.max(f, gameFlash(cm));
            flash = f;
            if (HIDE_CLOUD_LIGHTNING_GLOW) lightning.setFloat(scene, 0f);
            struck = f > 0.2f ? AFTER_STRIKE : Math.max(0f, struck - dt);

            float stormNow = 0f, blizzardNow = 0f;
            if (cm != null) {
                Object wp = period.invoke(cm);
                if (wp != null && (Boolean) running.invoke(wp)) {
                    float s = 0.5f + 0.5f * Math.min(Math.max((Float) strength.invoke(wp), 0f), 1f);
                    if ((Boolean) thunder.invoke(wp) || (Boolean) tropical.invoke(wp)) stormNow = s;
                    if ((Boolean) isBlizzard.invoke(wp)) blizzardNow = s;
                }
                if ((Boolean) storming.invoke(cm)) stormNow = Math.max(stormNow, 0.6f);
            }
            if (struck > 0f) stormNow = Math.max(stormNow, 0.6f * Math.min(struck / 30f, 1f));

            float frontNow = 0f;
            float[] ra = (float[]) rainAlong.get(scene);
            if (ra != null && ra.length > 2 * FRONT_TO) {
                int mid = ra.length / 2;
                for (int d = FRONT_FROM; d <= FRONT_TO; d++) {
                    float cloud = Math.min(ra[mid - d] / RAIN_CLOUD, 1f);
                    float near = 1f - 0.7f * (d - FRONT_FROM) / (float) (FRONT_TO - FRONT_FROM);
                    frontNow = Math.max(frontNow, cloud * near);
                }
                frontNow *= 1f - Math.min(ra[mid] / RAIN_CLOUD, 1f);
            }

            float k = dt == 0f ? 1f : 1f - (float) Math.exp(-dt / SECONDS);
            storm += (stormNow - storm) * k;
            blizzard += (blizzardNow - blizzard) * k;
            front += (frontNow - front) * k;
            if (!said) {
                said = true;
                System.out.println("[Dead County Nights] weather without True Weathers: storm, blizzard, front, lightning");
            }
        } catch (Throwable t) {
            failed = true;
            storm = blizzard = front = flash = 0f;
            System.out.println("[Dead County Nights] own weather signals off: " + t);
        }
    }
}
