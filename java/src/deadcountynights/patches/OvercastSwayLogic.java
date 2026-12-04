// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Method;

/** The work behind OvercastSway (the patch code is pasted into Viewpoint's class, so it only calls public methods here). */
public final class OvercastSwayLogic {
    static final String FILE = "mesh_vertex.glsl";
    static final String WAVE = "lib/oc_wave.glsl";
    static final String WAVE_INCLUDE = "#include \"" + WAVE + "\"";
    static final String MARK = "// Dead County Nights: plant sway (" + WAVE + ")";
    /** The pack this is for: its folder name, or (packs renamed by hand, older builds) one of its own options. */
    static final String PACK_ID = "DeadCountyNights", PACK_OPTION = "ocMood";
    static final String INCLUDE_FROM = "#include \"lib/corpse_card.glsl\"";
    static final String INCLUDE_TO = INCLUDE_FROM + "\n" + MARK + "\n" + WAVE_INCLUDE;
    static final String SWAY_FROM = "    v.pos = plant.pos; v.flags = plant.flags;";
    /** Plant cards: Viewpoint sways them in the wind itself (lib/plant.glsl), so they only get the push of characters. */
    static final String SWAY_TO = "    v.pos = plant.pos + ocPlantPush(v.mesh.xyz, plant.pos, plant.foot); v.flags = plant.flags;";
    /** Standing tile meshes marked as foliage (short normals, see BushFoliage): bushes sway like plants. */
    static final String TILE_FROM = "  v.local = vec3(-v.pos.x, v.pos.y - v.mesh.w, -v.pos.z);";
    static final String TILE_TO = "  if (onPlane && dot(v.normal, v.normal) < 0.6) v.pos += ocSway(v.mesh.xyz, v.pos, foot);\n" + TILE_FROM;
    /** Model-pack models whose normals are shorter than 1 (leafy models): they sway like the tiles above. */
    static final String MODEL_FROM = "    foot = model.foot; standing = true;";
    static final String MODEL_TO = MODEL_FROM + "\n    if (dot(v.normal, v.normal) < 0.6) v.pos += ocSway(v.mesh.xyz, v.pos, foot);";

    static boolean warned, said, already;

    private OvercastSwayLogic() {
    }

    public static String inject(String name, Object[] args, String source) {
        try {
            if (source == null || name == null || !name.endsWith(FILE)) return source;
            Object pack = activePackIfOurs(args);
            if (pack == null) return source;
            // changed already: by another copy of this patch (same include, any marker), or a pack shipping its own file
            if (source.contains(MARK) || source.contains(WAVE_INCLUDE) || source.contains("ocSway(")
                    || source.contains("ocPlantPush(")) {
                if (!already) {
                    already = true;
                    System.out.println("[Dead County Nights] plant sway already present in " + name + ", left as it is");
                }
                return source;
            }
            if (!occursOnce(source, INCLUDE_FROM) || !occursOnce(source, SWAY_FROM) || !hasWave(pack)) {
                if (!warned) {
                    warned = true;
                    System.out.println("[Dead County Nights] plant sway off: Viewpoint's " + FILE
                            + " is not the one this version knows, or the pack has no " + WAVE + " of this version");
                }
                return source;
            }
            String out = source.replace(INCLUDE_FROM, INCLUDE_TO).replace(SWAY_FROM, SWAY_TO);
            // bushes (standing tiles, models) only where those anchors are there too; plants sway either way
            if (occursOnce(out, TILE_FROM)) out = out.replace(TILE_FROM, TILE_TO);
            if (occursOnce(out, MODEL_FROM)) out = out.replace(MODEL_FROM, MODEL_TO);
            if (!said) {
                said = true;
                System.out.println("[Dead County Nights] plant sway added to " + name);
            }
            return out;
        } catch (Throwable t) {
            return source;
        }
    }

    /**
     * The pack Viewpoint is reading for, when that pack is Dead County Nights; null for any other pack or read.
     *
     * Only the pack-aware overload of Shaders.read passes the active pack as its second argument (Viewpoint 0.1.7: the
     * ShaderPack itself, the one ShaderPacks.Active holds). The pack counts as ours when its folder is named
     * DeadCountyNights (any case) or, for a copy renamed by hand, when it declares one of this pack's own options.
     */
    static Object activePackIfOurs(Object[] readArgs) throws Exception {
        Object pack = readArgs != null && readArgs.length > 1 ? readArgs[1] : null;
        if (pack == null || !pack.getClass().getName().equals("viewpoint.platform.ShaderPack")) return null;
        return namedAsOurs(pack) || declaresOurOption(pack) ? pack : null;
    }

    static boolean namedAsOurs(Object pack) throws Exception {
        Object folder = pack.getClass().getField("id").get(pack);
        return PACK_ID.equalsIgnoreCase(String.valueOf(folder));
    }

    static boolean declaresOurOption(Object pack) throws Exception {
        Method lookup = pack.getClass().getMethod("option", String.class);
        return lookup.invoke(pack, PACK_OPTION) != null;
    }

    static boolean hasWave(Object pack) {
        try {
            Method shader = pack.getClass().getDeclaredMethod("shader", String.class);
            shader.setAccessible(true);
            Object s = shader.invoke(pack, WAVE);
            // an older copy of the pack (Overcast) has the file but not the plant-card function the anchors now call
            return s != null && String.valueOf(s).contains("ocPlantPush(");
        } catch (Throwable t) {
            return true;   // can't check: the anchors decide
        }
    }

    /** True when {@code needle} is found in {@code text} exactly one time (an anchor that is safe to replace). */
    static boolean occursOnce(String text, String needle) {
        int first = text.indexOf(needle);
        return first != -1 && first == text.lastIndexOf(needle);
    }
}
