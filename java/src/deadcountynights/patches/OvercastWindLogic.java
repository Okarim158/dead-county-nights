// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.ConcurrentModificationException;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.Map;

/** The work behind OvercastWind (the patch code is pasted into Viewpoint's class, so it only calls public methods here).
 *  Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 *  ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together. */
public final class OvercastWindLogic {
    static final String TIME = "uOcTime", WIND = "uOcWind", MOVERS = "uOcMovers", TRAILS = "uOcTrails", MOVER_COUNT = "uOcMoverCount";
    /** Lit torches for oc_grade (as many as its uOcFires): scene position of the hand and the light's reach. The torch
     *  is an item of the Dead County mod; without that mod no item has this type and the list stays empty.
     *  LIT_TORCH is the full item type of the lit torch in the Dead County mod (module DeadCounty), compared with
     *  InventoryItem.getFullType(): an item ID, so it has to match that mod's script exactly and is not translated. */
    static final String FIRES = "uOcFires", FIRE_COUNT = "uOcFireCount", LIT_TORCH = "DeadCounty.PochodniaZapalona";
    static final int MAX_FIRES = 4;
    /** The local player's feet in the scene, for oc_grade's night: what the player sees around them is measured from
     *  them, not from the camera (far away in the isometric view). */
    static final String PLAYER = "uOcPlayer";
    /** How lit the player's room is in the game's own lighting: the share of its squares at light level 0.5 or more
     *  (0 in a room without a light of its own that is on, a floor lamp ~0.4, room lights 1; -1 outdoors or unknown), for
     *  oc_grade's night: a room lit only by a floor lamp went black away from the lamp, and the frame alone can't tell
     *  a lit room from a dark one (Viewpoint's eye adapts to both). */
    static final String ROOM_LIGHT = "uOcRoomLight";
    /** Mains power round the player, 0..1 ({@link LocalPowerLogic}): 1 among houses while the power reaches the player's
     *  square, 0 once it is off and in a forest or a field far from houses: for oc_grade's smaller sight radius in the
     *  dark of a moonless night without power (the frame can't tell a town with power from one without, away from its lamps). */
    static final String GRID_POWER = "uOcGridPower";
    /** 1 while the player has a flashlight on (an item with a cone in the hands or on the belt): oc_grade keeps the beam on
     *  far surfaces of a moonless night, which its floor for the dark would otherwise swallow. */
    static final String FLASHLIGHT = "uOcFlashlight";
    /** The number of spot records (the player's flashlight, cars' low beams and rear lamps) Viewpoint wrote into its
     *  SpotRecords block this frame, for oc_grade's headlights. Viewpoint binds that block to the pack's passes by its
     *  name, but sets its own uSpotCount only on its own programs, and records past the count keep old data (positions
     *  relative to where the player was then), so the pass cannot use the block without this number. Read from
     *  WorldRenderer.shadows.spots.count (Viewpoint 0.1.7): the grade pass is used after Spots.draw of the same frame,
     *  on the same thread. */
    static final String SPOT_COUNT = "uOcSpotCount";
    /** SpotRecords holds this many records (Viewpoint's SpotFormat.MAX_SPOTS, the pack's OC_SPOT_RECORDS). */
    static final int MAX_SPOTS = 33;
    /** The glow of Louisville on the night sky, for oc_grade: see CityGlowLogic. */
    static final String CITY = "uOcCity";
    /** Storm, blizzard, approaching front and lightning flash for oc_air and oc_grade ({@link NativeWeatherLogic}). */
    static final String WEATHER = "uOcWeather";
    /** Hand height above the feet and the reach of a torch's light (Dead County's torch light: radius 7). */
    static final float HAND = 1.2f, FIRE_REACH = 7.0f;
    /** As many as lib/oc_wave.glsl's OC_MOVERS; characters further than RANGE squares from the player are left out. */
    static final int MAX_MOVERS = 16;
    static final float RANGE = 30.0f;
    /** The point trailing behind each character follows them with this time constant (seconds): how long a plant
     *  keeps reacting after someone has gone past it. */
    static final float TRAIL_SECONDS = 0.6f;
    /** Height of one storey in Viewpoint's scene (the pack's LEVEL_H). */
    static final float LEVEL_H = 2.4494897f;
    /** Start of the sway clock: when this class is first used (the first patched program use or character
     *  snapshot). Each copy of these patches keeps its own. */
    static final long START = System.nanoTime();

    static Method has, set1, set2, set4;
    static Method windKph, windAngle, windNoise, climate;
    static boolean failed, said;
    /** Wind is read from the game once per frame-ish (many programs are used per frame), not on every switch. */
    static long windAt;
    static float wx, wz, gust;
    /** A gust swells and dies over about this many seconds: the game's wind noise, read every ~30 ms, jumps, and the
     *  bushes' lean (up to 1.8 times in a gust) jerked with it. */
    static final float GUST_SECONDS = 0.8f;

    /** Characters for the shader, written on the game's thread, read on the render thread: for each of n characters
     *  feet x, y, z and speed, then for each the trailing point x, z and two unused values. In world coordinates
     *  (scene coordinates plus the scene origin): the frame being drawn can be an older one than the snapshot that wrote these, and
     *  its own scene origin (a shader uniform) turns them into its scene. */
    static volatile float[] movers = new float[0];
    static volatile float[] fires = new float[0];
    static volatile float[] playerAt = null;
    static volatile float roomLight = -1.0f;
    static volatile float gridPower = 0.0f;
    static volatile float flashlight = 0.0f;
    static Method hasGridPower, activeLights, torchCone;
    static boolean powerFailed, flashFailed;
    static final ArrayList<Object> lightItems = new ArrayList<>();
    static Method currentSquare, squareRoom, roomSquares, lightLevel, playerNum;
    static Method cellInstance, lampposts, gridSquare;
    static Method forwardDir, vectorX, vectorY;
    static Field roomLights, roomLightOn, lampOn, lampX, lampY, lampZ;
    static boolean roomFailed, frameGenFailed, hdrFailed;
    /** WorldRenderer.shadows (static), ShadowPass.spots and Spots.count: looked up once; after any failure the count
     *  stays 0 for the rest of the game (the pack then treats every light as it did without the count). */
    static Field spotShadows, spotSpots, spotCount;
    static Method spotSetInt;
    static boolean spotsFailed;
    static FloatBuffer moverBuffer, trailBuffer, fireBuffer;
    static Method hand1, hand2, fullType, emitting;
    static Method setInt, setVec4s, objectList, posX, posY, posZ, isDead, isInvisible, vehicle;
    static Field scene, originX, originY, originZ;
    static Class<?> character;
    static boolean moversFailed, moversSaid;
    /** Last position and smoothed speed of each character seen: x, y, z, speed, the snapshot it was seen in. */
    static final IdentityHashMap<Object, float[]> seen = new IdentityHashMap<>();
    static long moversAt;
    static int snapshotNo;
    /** How often the slow lookups are redone (100 ms): which of the cell's objects are characters that count (alive,
     *  visible, on foot) and which of them hold a lit torch, and the room light. Positions and speeds are still read on
     *  every snapshot, so movement stays smooth; a character that dies, appears or lights a torch shows up in the
     *  shader values at most this much later. */
    static final long RECHECK_NS = 100_000_000L;
    /** The characters that count, in the cell's order, and whether each holds a lit torch (from the last recheck). */
    static Object[] walkers = new Object[0];
    static boolean[] walkerTorch = new boolean[0];
    static boolean walkersKnown;
    static long walkersAt;
    /** The room light last measured, for which player and room, and when (re-measured when either changes). */
    static Object lightOwner, lightRoom;
    static int lightPlayer;
    static long lightAt;
    static float lightValue = -1.0f;

    private OvercastWindLogic() {
    }

    public static void apply(Object program) {
        if (failed || program == null) return;
        try {
            if (has == null) {
                Class<?> c = program.getClass();
                has = c.getMethod("has", String.class);
                set1 = c.getMethod("set", String.class, float.class);
                set2 = c.getMethod("set", String.class, float.class, float.class);
                set4 = c.getMethod("set", String.class, float.class, float.class, float.class, float.class);
            }
            if (!moversFailed && (Boolean) has.invoke(program, PLAYER)) {
                float[] pa = playerAt;
                if (pa != null) set4.invoke(program, PLAYER, pa[0], pa[1], pa[2], 1.0f);
                else set4.invoke(program, PLAYER, 0.0f, 0.0f, 0.0f, 0.0f);
            }
            if (!roomFailed && (Boolean) has.invoke(program, ROOM_LIGHT)) set1.invoke(program, ROOM_LIGHT, roomLight);
            if (!powerFailed && (Boolean) has.invoke(program, GRID_POWER)) set1.invoke(program, GRID_POWER, gridPower);
            if (!flashFailed && (Boolean) has.invoke(program, FLASHLIGHT)) set1.invoke(program, FLASHLIGHT, flashlight);
            if ((Boolean) has.invoke(program, SPOT_COUNT)) setSpotCount(program);
            if ((Boolean) has.invoke(program, HeadlightsLogic.UNIFORM)) set1.invoke(program, HeadlightsLogic.UNIFORM, HeadlightsLogic.strength);
            if ((Boolean) has.invoke(program, WEATHER))
                set4.invoke(program, WEATHER, NativeWeatherLogic.storm, NativeWeatherLogic.blizzard, NativeWeatherLogic.front, NativeWeatherLogic.flash);
            if ((Boolean) has.invoke(program, CITY)) set4.invoke(program, CITY, CityGlowLogic.dirX, CityGlowLogic.dirZ, CityGlowLogic.width, CityGlowLogic.strength);
            if (!frameGenFailed && (Boolean) has.invoke(program, FrameGenOverlayLogic.UNIFORM)) {
                try {
                    FrameGenOverlayLogic.uniform(program, set2);
                } catch (Throwable t) {
                    frameGenFailed = true;
                    System.out.println("[Dead County Nights] screen effects with frame generation off: " + t);
                }
            }
            if (!hdrFailed && (Boolean) has.invoke(program, WindowsHdrLogic.UNIFORM)) {
                try {
                    set1.invoke(program, WindowsHdrLogic.UNIFORM, WindowsHdrLogic.value());
                } catch (Throwable t) {
                    hdrFailed = true;
                    System.out.println("[Dead County Nights] Windows HDR check off: " + t);
                }
            }
            if (!moversFailed && (Boolean) has.invoke(program, FIRE_COUNT)) {
                try {
                    setFires(program);
                } catch (Throwable t) {
                    moversFailed = true;
                    System.out.println("[Dead County Nights] torch light off: " + t);
                }
            }
            boolean wantsTime = (Boolean) has.invoke(program, TIME), wantsWind = (Boolean) has.invoke(program, WIND);
            if (!wantsTime && !wantsWind) return;
            if (!moversFailed && (Boolean) has.invoke(program, MOVER_COUNT)) {
                try {
                    setMovers(program);
                } catch (Throwable t) {
                    moversFailed = true;
                    System.out.println("[Dead County Nights] bush reaction off: " + t);
                }
            }
            // seconds since start, wrapped every ~2.8 h (float precision for the sway's sines stays fine)
            float t = (float) (((System.nanoTime() - START) / 1.0e9) % 10000.0);
            if (wantsTime) set1.invoke(program, TIME, t);
            if (wantsWind) {
                readWind();
                set4.invoke(program, WIND, wx, wz, gust, 1.0f);
            }
            if (!said) {
                said = true;
                System.out.println("[Dead County Nights] sway: time and wind for the tile and model program");
            }
        } catch (Throwable t) {
            failed = true;
            System.out.println("[Dead County Nights] wind off: " + t);
        }
    }

    static void setMovers(Object program) throws Exception {
        float[] m = movers;
        int n = m.length / 8;
        if (setInt == null) {
            Class<?> c = program.getClass();
            setInt = c.getMethod("setInt", String.class, int.class);
            setVec4s = c.getMethod("setVec4s", String.class, FloatBuffer.class);
        }
        setInt.invoke(program, MOVER_COUNT, n);
        if (n == 0) return;
        if (moverBuffer == null) {
            moverBuffer = ByteBuffer.allocateDirect(MAX_MOVERS * 4 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            trailBuffer = ByteBuffer.allocateDirect(MAX_MOVERS * 4 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        }
        moverBuffer.clear();
        moverBuffer.put(m, 0, n * 4);
        moverBuffer.flip();
        setVec4s.invoke(program, MOVERS, moverBuffer);
        trailBuffer.clear();
        trailBuffer.put(m, n * 4, n * 4);
        trailBuffer.flip();
        setVec4s.invoke(program, TRAILS, trailBuffer);
    }

    /** Sets uOcSpotCount: Viewpoint's record count of this frame, 0 while Viewpoint has no shadow pass yet, and 0 for good
     *  once reading it failed. Never throws: a failure is said once and only turns the headlights off. */
    static void setSpotCount(Object program) {
        int n = 0;
        try {
            if (!spotsFailed) {
                if (spotCount == null) {
                    ClassLoader loader = program.getClass().getClassLoader();
                    Field shadows = Class.forName("viewpoint.render.WorldRenderer", false, loader).getDeclaredField("shadows");
                    Field spots = Class.forName("viewpoint.render.ShadowPass", false, loader).getDeclaredField("spots");
                    Field count = Class.forName("viewpoint.render.Spots", false, loader).getDeclaredField("count");
                    shadows.setAccessible(true);
                    spots.setAccessible(true);
                    count.setAccessible(true);
                    spotShadows = shadows;
                    spotSpots = spots;
                    spotCount = count;
                }
                // read every time, not kept: Viewpoint may build a new shadow pass (a reload, a resize)
                Object pass = spotShadows.get(null);
                Object spots = pass == null ? null : spotSpots.get(pass);
                if (spots != null) n = Math.max(0, Math.min(spotCount.getInt(spots), MAX_SPOTS));
            }
        } catch (Throwable t) {
            spotsFailed = true;
            n = 0;
            System.out.println("[Dead County Nights] headlights for the shaders off: " + t);
        }
        try {
            // its own handle: setMovers and setFires look up setVec4s together with setInt
            if (spotSetInt == null) spotSetInt = program.getClass().getMethod("setInt", String.class, int.class);
            spotSetInt.invoke(program, SPOT_COUNT, n);
        } catch (Throwable t) {
            if (!spotsFailed) System.out.println("[Dead County Nights] headlights for the shaders off: " + t);
            spotsFailed = true;
        }
    }

    static void setFires(Object program) throws Exception {
        float[] f = fires;
        int n = f.length / 4;
        if (setInt == null) {
            Class<?> c = program.getClass();
            setInt = c.getMethod("setInt", String.class, int.class);
            setVec4s = c.getMethod("setVec4s", String.class, FloatBuffer.class);
        }
        setInt.invoke(program, FIRE_COUNT, n);
        if (n == 0) return;
        if (fireBuffer == null) {
            fireBuffer = ByteBuffer.allocateDirect(MAX_FIRES * 4 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        }
        fireBuffer.clear();
        fireBuffer.put(f, 0, n * 4);
        fireBuffer.flip();
        setVec4s.invoke(program, FIRES, fireBuffer);
    }

    static boolean litTorch(Object item) throws Exception {
        return item != null && LIT_TORCH.equals(fullType.invoke(item)) && (Boolean) emitting.invoke(item);
    }

    /**
     * Called after Viewpoint's character snapshot: the nearest characters to the player (players, zombies, animals; not
     * the dead, not those in a vehicle), their feet in Viewpoint's scene and how fast they move, nearest first.
     */
    public static void movers(Object frame, Object cell, Object player) {
        if (moversFailed || frame == null || cell == null || player == null) return;
        try {
            if (objectList == null) {
                character = Class.forName("zombie.characters.IsoGameCharacter");
                Class<?> moving = Class.forName("zombie.iso.IsoMovingObject");
                objectList = cell.getClass().getMethod("getObjectList");
                posX = moving.getMethod("getX");
                posY = moving.getMethod("getY");
                posZ = moving.getMethod("getZ");
                isDead = character.getMethod("isDead");
                isInvisible = character.getMethod("isInvisible");
                vehicle = character.getMethod("getVehicle");
                hand1 = character.getMethod("getPrimaryHandItem");
                hand2 = character.getMethod("getSecondaryHandItem");
                Class<?> item = Class.forName("zombie.inventory.InventoryItem");
                fullType = item.getMethod("getFullType");
                emitting = item.getMethod("isEmittingLight");
                scene = frame.getClass().getField("scene");
                Class<?> sd = scene.getType();
                originX = sd.getField("originX");
                originY = sd.getField("originY");
                originZ = sd.getField("originZ");
            }
            Object sd = scene.get(frame);
            if (sd == null) return;
            double ox = originX.getDouble(sd), oy = originY.getDouble(sd), oz = originZ.getDouble(sd);
            float px = (Float) posX.invoke(player), py = (Float) posY.invoke(player);
            float pz = (Float) posZ.invoke(player);
            playerAt = new float[]{(float) (-px - ox), (float) (pz * LEVEL_H - oy), (float) (-py - oz)};
            if (!roomFailed) roomLight = roomLightOf(player);
            if (!powerFailed) gridPower = gridPowerOf(player, px, py);
            CityGlowLogic.update(px, py);
            if (!flashFailed) flashlight = flashlightOf(player);
            long now = System.nanoTime();
            float dt = moversAt == 0 ? 0.0f : (float) Math.min((now - moversAt) / 1.0e9, 0.5);
            moversAt = now;
            int no = snapshotNo = (snapshotNo + 1) & 0xFFFFF;   // stays exact as a float in seen[...][4]
            float[] best = new float[MAX_MOVERS * 4];
            float[] tail = new float[MAX_MOVERS * 4];
            float[] dist = new float[MAX_MOVERS];
            int n = 0;
            float[] fire = new float[MAX_FIRES * 4];
            int nf = 0;
            if (!walkersKnown || now - walkersAt >= RECHECK_NS) recheckWalkers(cell, now);
            Object[] who = walkers;
            boolean[] torch = walkerTorch;
            for (int w = 0; w < who.length; w++) {
                Object o = who[w];
                float x = (Float) posX.invoke(o), y = (Float) posY.invoke(o), z = (Float) posZ.invoke(o);
                float d2 = (x - px) * (x - px) + (y - py) * (y - py);
                if (d2 > RANGE * RANGE) continue;
                // a lit torch: oc_grade keeps its light orange (the night steps turned firelight white)
                if (nf < MAX_FIRES && torch[w]) {
                    fire[nf * 4] = (float) (-x - ox);
                    fire[nf * 4 + 1] = (float) (z * LEVEL_H + HAND - oy);
                    fire[nf * 4 + 2] = (float) (-y - oz);
                    fire[nf * 4 + 3] = FIRE_REACH;
                    nf++;
                }
                float[] was = seen.get(o);
                float speed = 0.0f;
                if (was == null) {
                    was = new float[]{x, y, z, 0.0f, no, x, y};
                    seen.put(o, was);
                } else if (dt > 0.0f) {
                    float step = (float) Math.sqrt((x - was[0]) * (x - was[0]) + (y - was[1]) * (y - was[1])) / dt;
                    // teleports and the first frames after loading are not walking
                    if (step > 12.0f) {
                        step = 0.0f;
                        was[5] = x;
                        was[6] = y;
                    }
                    speed = was[3] + (step - was[3]) * (1.0f - (float) Math.exp(-dt / 0.15f));
                    float follow = 1.0f - (float) Math.exp(-dt / TRAIL_SECONDS);
                    was[5] += (x - was[5]) * follow;
                    was[6] += (y - was[6]) * follow;
                }
                was[0] = x; was[1] = y; was[2] = z; was[3] = speed; was[4] = no;
                // keep the nearest MAX_MOVERS, sorted
                int at = n;
                if (n == MAX_MOVERS) {
                    if (d2 >= dist[n - 1]) continue;
                    at = n - 1;
                } else {
                    n++;
                }
                while (at > 0 && dist[at - 1] > d2) {
                    dist[at] = dist[at - 1];
                    System.arraycopy(best, (at - 1) * 4, best, at * 4, 4);
                    System.arraycopy(tail, (at - 1) * 4, tail, at * 4, 4);
                    at--;
                }
                dist[at] = d2;
                best[at * 4] = -x;
                best[at * 4 + 1] = z * LEVEL_H;
                best[at * 4 + 2] = -y;
                best[at * 4 + 3] = speed;
                tail[at * 4] = -was[5];
                tail[at * 4 + 1] = -was[6];
            }
            // forget characters that are gone (despawned, out of range)
            for (Iterator<Map.Entry<Object, float[]>> it = seen.entrySet().iterator(); it.hasNext(); ) {
                if (it.next().getValue()[4] != no) it.remove();
            }
            float[] out = new float[n * 8];
            System.arraycopy(best, 0, out, 0, n * 4);
            System.arraycopy(tail, 0, out, n * 4, n * 4);
            movers = out;
            float[] fout = new float[nf * 4];
            System.arraycopy(fire, 0, fout, 0, nf * 4);
            fires = fout;
            if (!moversSaid) {
                moversSaid = true;
                System.out.println("[Dead County Nights] sway: bushes and grass react to characters");
            }
        } catch (ConcurrentModificationException e) {
            // a list changed under us: try again next frame
        } catch (Throwable t) {
            moversFailed = true;
            movers = new float[0];
            fires = new float[0];
            System.out.println("[Dead County Nights] bush reaction off: " + t);
        }
    }

    /**
     * One pass over the cell's objects: the characters that can move bushes (players, zombies, animals; not the dead,
     * the invisible or those in a vehicle) and whether each holds a lit torch. If the list changes under the pass
     * (another thread added a character), the previous result is kept and the pass is tried again next snapshot.
     */
    static void recheckWalkers(Object cell, long now) throws Exception {
        ArrayList<Object> found = new ArrayList<>();
        ArrayList<Boolean> lit = new ArrayList<>();
        try {
            for (Object o : (Iterable<?>) objectList.invoke(cell)) {
                if (!character.isInstance(o)) continue;
                if ((Boolean) isDead.invoke(o) || (Boolean) isInvisible.invoke(o) || vehicle.invoke(o) != null) continue;
                found.add(o);
                lit.add(litTorch(hand1.invoke(o)) || litTorch(hand2.invoke(o)));
            }
        } catch (ConcurrentModificationException e) {
            return;
        }
        boolean[] torch = new boolean[lit.size()];
        for (int i = 0; i < torch.length; i++) torch[i] = lit.get(i);
        walkers = found.toArray();
        walkerTorch = torch;
        walkersKnown = true;
        walkersAt = now;
    }

    /** See FLASHLIGHT. */
    static float flashlightOf(Object player) {
        try {
            if (activeLights == null) {
                activeLights = Class.forName("zombie.characters.IsoGameCharacter").getMethod("getActiveLightItems", ArrayList.class);
                torchCone = Class.forName("zombie.inventory.InventoryItem").getMethod("isTorchCone");
            }
            lightItems.clear();
            activeLights.invoke(player, lightItems);
            boolean on = false;
            for (Object item : lightItems) on |= (Boolean) torchCone.invoke(item);
            lightItems.clear();
            return on ? 1.0f : 0.0f;
        } catch (Throwable t) {
            flashFailed = true;
            System.out.println("[Dead County Nights] flashlight for the shaders off: " + t);
            return 0.0f;
        }
    }

    /** See GRID_POWER. Off the map (no square) the last value stays. */
    static float gridPowerOf(Object player, float px, float py) {
        try {
            if (hasGridPower == null) hasGridPower = Class.forName("zombie.iso.IsoGridSquare").getMethod("hasGridPower");
            if (currentSquare == null) currentSquare = Class.forName("zombie.iso.IsoMovingObject").getMethod("getCurrentSquare");
            Object here = currentSquare.invoke(player);
            if (here == null) return gridPower;
            return LocalPowerLogic.update(px, py, (Boolean) hasGridPower.invoke(here));
        } catch (Throwable t) {
            powerFailed = true;
            System.out.println("[Dead County Nights] mains power for the shaders off: " + t);
            return 0.0f;
        }
    }

    /** Share of the player's room lit to 0.5 or more in the game's lighting (lamps, room lights, windows), -1 outdoors
     *  with no room ahead. Outdoors it is the room the player is walking up to ({@link #roomAhead}), so a lit room looks
     *  the same from the doorway as from inside it. Measured again when the player enters another room, or 100 ms after
     *  the last measurement. Only a room with a light of its own that is on counts (a ceiling light, a lamp or a fire
     *  standing in it): a light the player carries lights the same squares, and so do another player's flashlight in
     *  multiplayer, a car's headlights or a street lamp through the window, and a dark room lit only by those must stay a
     *  dark room. */
    static float roomLightOf(Object player) {
        try {
            if (currentSquare == null) {
                currentSquare = Class.forName("zombie.iso.IsoMovingObject").getMethod("getCurrentSquare");
                Class<?> square = Class.forName("zombie.iso.IsoGridSquare");
                squareRoom = square.getMethod("getRoom");
                lightLevel = square.getMethod("getLightLevel", int.class);
                roomSquares = Class.forName("zombie.iso.areas.IsoRoom").getMethod("getSquares");
                Class<?> isoPlayer = Class.forName("zombie.characters.IsoPlayer");
                playerNum = isoPlayer.getMethod("getPlayerNum");
                Class<?> cell = Class.forName("zombie.iso.IsoCell");
                cellInstance = cell.getMethod("getInstance");
                lampposts = cell.getMethod("getLamppostPositions");
                gridSquare = cell.getMethod("getGridSquare", int.class, int.class, int.class);
                Class<?> lamp = Class.forName("zombie.iso.IsoLightSource");
                lampOn = lamp.getField("active");
                lampX = lamp.getField("x");
                lampY = lamp.getField("y");
                lampZ = lamp.getField("z");
                roomLights = Class.forName("zombie.iso.areas.IsoRoom").getField("roomLights");
                roomLightOn = Class.forName("zombie.iso.IsoRoomLight").getField("active");
                forwardDir = Class.forName("zombie.characters.IsoGameCharacter").getMethod("getForwardDirection");
                Class<?> vector = forwardDir.getReturnType();
                vectorX = vector.getMethod("getX");
                vectorY = vector.getMethod("getY");
            }
            Object here = currentSquare.invoke(player);
            Object room = here == null ? null : squareRoom.invoke(here);
            long now = System.nanoTime();
            if (room == null) {
                if (player == lightOwner && now - lightAt < RECHECK_NS) return lightValue;
                room = roomAhead(player);
                if (room == null) {
                    lightRoom = null;
                    lightOwner = player;
                    lightAt = now;
                    lightValue = -1.0f;
                    return -1.0f;
                }
            }
            int pn = playerNum.getDeclaringClass().isInstance(player) ? (Integer) playerNum.invoke(player) : 0;
            if (room == lightRoom && player == lightOwner && pn == lightPlayer && now - lightAt < RECHECK_NS) {
                return lightValue;
            }
            int all = 0, lit = 0;
            for (Object s : (Iterable<?>) roomSquares.invoke(room)) {
                if (s == null) continue;
                all++;
                if ((Float) lightLevel.invoke(s, pn) >= 0.5f) lit++;
            }
            lightValue = all == 0 ? -1.0f : (float) lit / all;
            if (lit > 0 && !roomHasOwnLight(room, player, carriesLight(player))) lightValue = 0.0f;
            lightOwner = player;
            lightRoom = room;
            lightPlayer = pn;
            lightAt = now;
            return lightValue;
        } catch (ConcurrentModificationException e) {
            return roomLight;
        } catch (Throwable t) {
            roomFailed = true;
            System.out.println("[Dead County Nights] room light off: " + t);
            return -1.0f;
        }
    }

    /** The first room within 5 squares straight ahead of a player standing outdoors, or null. */
    static Object roomAhead(Object player) throws Exception {
        Object dir = forwardDir.invoke(player);
        if (dir == null) return null;
        float fx = (Float) vectorX.invoke(dir), fy = (Float) vectorY.invoke(dir);
        float px = (Float) posX.invoke(player), py = (Float) posY.invoke(player);
        int z = (int) Math.floor((Float) posZ.invoke(player));
        Object cell = cellInstance.invoke(null);
        for (int d = 1; d <= 5; d++) {
            Object sq = gridSquare.invoke(cell, (int) Math.floor(px + fx * d), (int) Math.floor(py + fy * d), z);
            Object room = sq == null ? null : squareRoom.invoke(sq);
            if (room != null) return room;
        }
        return null;
    }

    /** A lit Dead County torch in either hand (as Dead County itself tells it, DC_PochodniaSwiatlo.lua: the item type and
     *  isEmittingLight). Only that torch puts a light source of its own into the cell's lamp list, in the player's square
     *  (and, for a second after a step, in the previous one); an electric flashlight has none, so with a flashlight the
     *  floor lamp or the fireplace next to the player is still the room's own light. */
    static boolean carriesLight(Object player) throws Exception {
        return litTorch(hand1.invoke(player)) || litTorch(hand2.invoke(player));
    }

    /** A ceiling light that is on, or a lamp or fire standing in the room. While the player carries a lit Dead County
     *  torch, a source right next to them is taken for the torch's own and does not count; a player standing by a floor
     *  lamp or a fireplace without one (with a flashlight or nothing) is in a room lit by it. */
    static boolean roomHasOwnLight(Object room, Object player, boolean carried) throws Exception {
        for (Object l : (Iterable<?>) roomLights.get(room)) {
            if (roomLightOn.getBoolean(l)) return true;
        }
        Object cell = cellInstance.invoke(null);
        float px = (Float) posX.invoke(player), py = (Float) posY.invoke(player);
        for (Object s : (Iterable<?>) lampposts.invoke(cell)) {
            if (!lampOn.getBoolean(s)) continue;
            int x = lampX.getInt(s), y = lampY.getInt(s);
            if (carried && Math.abs(x + 0.5f - px) < 1.5f && Math.abs(y + 0.5f - py) < 1.5f) continue;
            Object sq = gridSquare.invoke(cell, x, y, lampZ.getInt(s));
            if (sq != null && squareRoom.invoke(sq) == room) return true;
        }
        return false;
    }

    /** The game's wind in m/s as a vector in Viewpoint's scene (x and z run opposite to the map's x and y). */
    static void readWind() throws Exception {
        long now = System.nanoTime();
        if (now - windAt < 30_000_000L) return;
        // seconds since the last reading (the first one, or one after a pause, takes most of the new value at once)
        float dt = windAt == 0L ? 1.0f : (float) Math.min((now - windAt) / 1.0e9, 1.0);
        windAt = now;
        if (climate == null) {
            Class<?> cm = Class.forName("zombie.iso.weather.ClimateManager");
            climate = cm.getMethod("getInstance");
            windKph = cm.getMethod("getWindspeedKph");
            windAngle = cm.getMethod("getWindAngleRadians");
            windNoise = cm.getMethod("getWindNoiseFinal");
        }
        Object cm = climate.invoke(null);
        if (cm == null) return;
        float speed = (Float) windKph.invoke(cm) / 3.6f;
        float a = (Float) windAngle.invoke(cm);
        wx = -(float) Math.cos(a) * speed;
        wz = -(float) Math.sin(a) * speed;
        float g = (float) Math.min(Math.max(Math.abs((Double) windNoise.invoke(null)), 0.0), 1.0);
        gust += (g - gust) * (1.0f - (float) Math.exp(-dt / GUST_SECONDS));
    }
}
