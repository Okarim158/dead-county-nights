// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;

/**
 * A softer beam for the wide flashlight (Base.Torch) in first person.
 *
 * Viewpoint gives that flashlight five times the light of the others and a cone of 70 degrees to each side, evenly lit up
 * to about 45. In third person the camera stands behind the character and sees that cone from outside: a lit circle with
 * the dark round it. In first person the lens is next to the eye and the cone is wider than the screen, so the whole
 * picture is lit and most of it burnt out (the mean brightness in a room 181 of 255 against 109 in third person).
 * Here the light round the beam's centre is weaker and falls off from the centre outwards, so the corners stay dark and
 * the edge is soft. The centre of the beam, its strength and its reach stay Viewpoint's.
 *
 * It is one record of numbers, from which Viewpoint works out the light on surfaces and in the air, the shadow map, the
 * light thrown back and what this pack's grade pass knows of the flashlight, so all of them stay in step. Third person,
 * the free camera and every narrower flashlight are left alone, and so is any other pack.
 *
 * Every field and method of Viewpoint looked up here is also listed in ViewpointHooks.REFLECTED: change both together.
 */
public final class FirstPersonTorchLogic {
    /** A cone this wide to each side or wider (radians) is changed; Viewpoint's next widest has 30 degrees. */
    static final float WIDE = (float) Math.toRadians(50.0);
    /** The softer beam: its edge and its hot centre (radians), the light round the centre, the share of the cone it
     *  fades over. The ring Viewpoint draws at 2.2 times the hot centre has to stay well inside the edge, or the edge
     *  cuts it off in a hard circle. */
    static final float EDGE = (float) Math.toRadians(62.0), HOT = (float) Math.toRadians(17.0), SPILL = 0.25f, SOFT = 0.95f;

    static Field scene, spots, flashOn, flashBeam, handFromPlayer;
    static Method edge;
    static Method[] parts;
    static Constructor<?> make;
    static boolean failed, said;
    /** The last beam changed and what became of it: the numbers are the same from frame to frame. */
    static Object from, to;

    private FirstPersonTorchLogic() {
    }

    public static void beam(Object frame) {
        if (failed || frame == null) return;
        try {
            if (make == null) resolve(frame);
            Object draws = spots.get(scene.get(frame));
            if (!flashOn.getBoolean(draws) || handFromPlayer.getBoolean(null)) return;
            Object beam = flashBeam.get(draws);
            if (beam == null || (Float) edge.invoke(beam) < WIDE || !UndergroundAirLogic.ourPackFor(scene.get(frame))) return;
            if (!beam.equals(from)) {
                to = softer(beam);
                from = beam;
            }
            flashBeam.set(draws, to);
            if (!said) {
                said = true;
                System.out.println("[Dead County Nights] softer beam for the big flashlight in first person");
            }
        } catch (Throwable t) {
            failed = true;
            System.out.println("[Dead County Nights] first-person flashlight left as Viewpoint draws it: " + t);
        }
    }

    static void resolve(Object frame) throws Exception {
        scene = frame.getClass().getField("scene");
        spots = scene.getType().getField("spots");
        flashOn = spots.getType().getField("flashOn");
        flashBeam = spots.getType().getField("flashBeam");
        Class<?> c = flashBeam.getType();
        handFromPlayer = Class.forName("viewpoint.render.WorldRenderer", false, c.getClassLoader()).getField("handFromPlayer");
        edge = c.getMethod("edge");
        String[] names = {"intensity", "reach", "hot", "edge", "spill", "soft", "rings", "hole", "seed", "near", "falloff"};
        Class<?>[] types = new Class<?>[names.length];
        parts = new Method[names.length];
        for (int i = 0; i < names.length; i++) {
            parts[i] = c.getMethod(names[i]);
            types[i] = float.class;
        }
        make = c.getConstructor(types);
    }

    /** The beam with the four numbers above, never wider, brighter round the centre or harder than it was. */
    static Object softer(Object beam) throws Exception {
        Object[] v = new Object[parts.length];
        for (int i = 0; i < v.length; i++) v[i] = parts[i].invoke(beam);
        v[2] = Math.min((Float) v[2], HOT);
        v[3] = Math.min((Float) v[3], EDGE);
        v[4] = Math.min((Float) v[4], SPILL);
        v[5] = Math.max((Float) v[5], SOFT);
        return make.newInstance(v);
    }
}
