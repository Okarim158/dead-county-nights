// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

/** The work behind BushFoliage (the patch code is pasted into Viewpoint's class, so it only calls public methods here).
 *  Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 *  ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together. */
public final class BushFoliageLogic {
    /** Tile name prefixes of bushes and hedges whose meshes get foliage normals. */
    static final String[] BUSHES = {"vegetation_ornamental_01", "f_bushes_"};

    static boolean warned;

    private BushFoliageLogic() {
    }

    /** Shortens the normals of a bush mesh to 0.75 (|n|^2 < 0.6 marks foliage in Viewpoint's shaders). */
    public static void foliage(Object sprite, Object mesh) {
        try {
            if (sprite == null || mesh == null) return;
            String name = String.valueOf(sprite.getClass().getMethod("getName").invoke(sprite));
            boolean leafy = false;
            for (String b : BUSHES) if (name.startsWith(b)) leafy = true;
            if (!leafy) return;
            float[] data = (float[]) mesh.getClass().getField("data").get(mesh);
            int verts = mesh.getClass().getField("vertCount").getInt(mesh);
            // 8 floats per vertex, the normal in floats 5..7
            for (int i = 0; i < verts && i * 8 + 7 < data.length; i++) {
                int n = i * 8 + 5;
                float len = (float) Math.sqrt(data[n] * data[n] + data[n + 1] * data[n + 1] + data[n + 2] * data[n + 2]);
                if (len > 0.9f) for (int k = 0; k < 3; k++) data[n + k] *= 0.75f / len;
            }
        } catch (Throwable t) {
            if (!warned) {
                warned = true;
                System.out.println("[Dead County Nights] bush foliage off: " + t);
            }
        }
    }
}
