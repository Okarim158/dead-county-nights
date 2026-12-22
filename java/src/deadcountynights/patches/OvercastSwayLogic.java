// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import java.lang.reflect.Method;

/** The work behind OvercastSway (the patch code is pasted into Viewpoint's class, so it only calls public methods here).
 *  Every field and method of Viewpoint or the game looked up here by reflection is also listed in
 *  ViewpointHooks.REFLECTED, which looks for them before the patches go on: change both together. */
public final class OvercastSwayLogic {
    /** Public, like the anchors below, for ViewpointHooks: it looks for them in Viewpoint's jar before the patches go on
     *  (constants, so reading them does not load this class). */
    public static final String FILE = "mesh_vertex.glsl";
    static final String WAVE = "lib/oc_wave.glsl";
    static final String WAVE_INCLUDE = "#include \"" + WAVE + "\"";
    static final String MARK = "// Dead County Nights: plant sway (" + WAVE + ")";
    /** The pack this is for: its folder name, or (packs renamed by hand, older builds) one of its own options. */
    static final String PACK_ID = "DeadCountyNights", PACK_OPTION = "ocMood";
    public static final String INCLUDE_FROM = "#include \"lib/corpse_card.glsl\"";
    static final String INCLUDE_TO = INCLUDE_FROM + "\n" + MARK + "\n" + WAVE_INCLUDE;
    public static final String SWAY_FROM = "    v.pos = plant.pos; v.flags = plant.flags;";
    /** Plant cards: Viewpoint sways them in the wind itself (lib/plant.glsl), so they only get the push of characters. */
    static final String SWAY_TO = "    v.pos = plant.pos + ocPlantPush(v.mesh.xyz, plant.pos, plant.foot); v.flags = plant.flags;";
    /** Standing tile meshes marked as foliage (short normals, see BushFoliage): bushes sway like plants. */
    public static final String TILE_FROM = "  v.local = vec3(-v.pos.x, v.pos.y - v.mesh.w, -v.pos.z);";
    static final String TILE_TO = "  if (onPlane && dot(v.normal, v.normal) < 0.6) v.pos += ocSway(v.mesh.xyz, v.pos, foot);\n" + TILE_FROM;
    /** Model-pack models whose normals are shorter than 1 (leafy models): they sway like the tiles above. */
    public static final String MODEL_FROM = "    foot = model.foot; standing = true;";
    static final String MODEL_TO = MODEL_FROM + "\n    if (dot(v.normal, v.normal) < 0.6) v.pos += ocSway(v.mesh.xyz, v.pos, foot);";

    /**
     * Viewpoint 0.1.7 sways plant cards (trees too, lib/plant.glsl, read by both the scene and the shadow pass) at a pace
     * that follows the wind's strength, multiplied by the time since the game started. Every change of the wind then
     * shifts the phase by time x change: after an hour of play a stormy wind (True Weathers pumps it every few seconds)
     * made trees race for a few seconds and then stand still. Here the pace is fixed (that of strength 0.75); the
     * strength still sets how far they lean.
     */
    public static final String PLANT_FILE = "plant.glsl";
    public static final String PLANT_FROM = "  float t = uPlantSway.z * (grass ? 1.7 : 0.9) * (0.8 + 0.4 * strength) + phase;";
    static final String PLANT_TO = "  float t = uPlantSway.z * (grass ? 1.7 : 0.9) * 1.1 + phase;   // Dead County Nights: fixed pace";

    static boolean warned, said, already, plantWarned, plantSaid;

    private OvercastSwayLogic() {
    }

    public static String inject(String name, Object[] args, String source) {
        try {
            if (source != null && name != null && (name.equals(PLANT_FILE) || name.endsWith("/" + PLANT_FILE)))
                return plantPace(name, args, source);
            if (source != null && name != null && HeadlightsLogic.isSpots(name))
                return HeadlightsLogic.inject(name, args, source);
            if (source != null && name != null && HeadlightsLogic.isGlint(name))
                return WallLightLogic.injectLight(name, args, HeadlightsLogic.injectGlint(name, args, source));
            if (source != null && name != null && WallLightLogic.isBounce(name))
                return WallLightLogic.injectBounce(name, args, source);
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

    /** lib/plant.glsl read for this pack: the fixed pace (PLANT_TO), once; left as it is when the line is not there. */
    static String plantPace(String name, Object[] args, String source) throws Exception {
        if (activePackIfOurs(args) == null || source.contains(PLANT_TO)) return source;
        if (!occursOnce(source, PLANT_FROM)) {
            if (!plantWarned) {
                plantWarned = true;
                System.out.println("[Dead County Nights] tree sway pace left to Viewpoint: its " + name
                        + " is not the one this version knows");
            }
            return source;
        }
        if (!plantSaid) {
            plantSaid = true;
            System.out.println("[Dead County Nights] steady tree sway pace set in " + name);
        }
        return source.replace(PLANT_FROM, PLANT_TO);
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
