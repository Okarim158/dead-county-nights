// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights;

import java.io.InputStream;
import java.lang.classfile.Annotation;
import java.lang.classfile.AnnotationElement;
import java.lang.classfile.AnnotationValue;
import java.lang.classfile.Attributes;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.FieldModel;
import java.lang.classfile.MethodModel;
import java.lang.classfile.constantpool.ClassEntry;
import java.lang.constant.ClassDesc;
import java.lang.constant.MethodTypeDesc;
import java.lang.reflect.AccessFlag;
import java.net.JarURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;

import deadcountynights.patches.HeadlightsLogic;
import deadcountynights.patches.OvercastSwayLogic;
import deadcountynights.patches.WallLightLogic;

/**
 * Looks whether everything the patches hook into is still there, in the form this release was written for.
 *
 * {@link ViewpointVersion} asks this for a Viewpoint version this release was not tested with. Three kinds of places
 * are looked at:
 * <ul>
 *   <li>the target of every patch: each class of this jar's package {@code deadcountynights.patches} that carries
 *       ZombieBuddy's {@code @Patch} names a class and a method, and its advice says what it takes from that method
 *       (arguments by number, the returned value, the object). They are read from the patch classes themselves, so a
 *       new patch is looked at without being listed anywhere;</li>
 *   <li>the fields and methods the {@code *Logic} classes look up by reflection, and the patched methods with the
 *       argument types the {@code *Logic} classes rely on. Nothing in the patch classes names them, so they are
 *       listed by hand in {@link #REFLECTED};</li>
 *   <li>the lines of Viewpoint's shader sources the plant sway extends ({@link #ANCHORS}).</li>
 * </ul>
 *
 * No class is loaded for it. Every class is read as a file ({@code viewpoint/world/TileMeshes.class} as a resource of
 * the class path) and its members are taken from the bytes. Loading one of these classes here, before the patches are
 * on, would be the mistake {@link ViewpointVersion#describeLoadedTargets} describes: ZombieBuddy would then patch it by
 * retransforming it, and classes first loaded during that are passed over by every mod's patches.
 *
 * Only Viewpoint's places decide ({@link Result#changed}). A place in the game or in another mod that is not as
 * expected is named ({@link Result#outside}) and the patches still go on: the same game and the same mods are there on
 * a tested Viewpoint version too, where nothing is looked at, and each part of the {@code *Logic} classes that reads
 * the game switches itself off and says so when its lookup fails.
 */
public final class ViewpointHooks {
    static final String PATCHES_DIR = ViewpointVersion.PATCHES.replace('.', '/') + "/";
    static final String PATCH = "Lme/zed_0xff/zombie_buddy/Patch;";
    static final String PATCH_PART = "Lme/zed_0xff/zombie_buddy/Patch$";
    /** Classes whose places decide whether the patches go on. */
    static final String DECIDING = "viewpoint.";
    /** Mods a patch may aim at that need not be installed (True Weathers): a class of theirs that is not there is fine. */
    static final String[] OPTIONAL_MODS = {"vptw."};
    static final String SHADERS = "viewpoint/shaders/lib/";
    /** Viewpoint's default pack: this pack takes from it every shader it does not bring itself. */
    static final String DEFAULT_PACK = "viewpoint/shaderpacks/default/shaders/";

    /**
     * What the {@code *Logic} classes look up by reflection, and the patched methods as they take their arguments.
     * Change this list together with the lookup: it is the only place that knows about them.
     *
     * {@code pub}: found with getMethod or getField (public, declared in the class or inherited). {@code own}: found
     * with getDeclaredMethod or getDeclaredField (declared in that very class, any access). {@code Static}: used
     * without an object. A method's descriptor that ends with its closing bracket leaves the returned type open, and so
     * does an empty descriptor for a field: for values that are only passed on or compared with null.
     */
    static final Hook[] REFLECTED = {
        // BushFoliageLogic: the sprite's name, the finished mesh
        ownStatic("viewpoint.world.TileMeshes", "create",
                "(Lzombie/iso/sprite/IsoSprite;Lzombie/core/textures/Texture;Lzombie/iso/sprite/IsoSprite;)Lviewpoint/world/TileMesh;"),
        pub("viewpoint.world.TileMesh", "data", "[F"),
        pub("viewpoint.world.TileMesh", "vertCount", "I"),
        pub("zombie.iso.sprite.IsoSprite", "getName", "()Ljava/lang/String;"),

        // OvercastWindLogic.apply, setMovers, setFires: the program's uniform setters
        pub("viewpoint.platform.GlProgram", "has", "(Ljava/lang/String;)Z"),
        pub("viewpoint.platform.GlProgram", "set", "(Ljava/lang/String;F)V"),
        pub("viewpoint.platform.GlProgram", "set", "(Ljava/lang/String;FF)V"),
        pub("viewpoint.platform.GlProgram", "set", "(Ljava/lang/String;FFFF)V"),
        pub("viewpoint.platform.GlProgram", "setInt", "(Ljava/lang/String;I)V"),
        pub("viewpoint.platform.GlProgram", "setVec4s", "(Ljava/lang/String;Ljava/nio/FloatBuffer;)V"),
        // OvercastWindLogic.setSpotCount: Viewpoint's count of spot lights
        ownStatic("viewpoint.render.WorldRenderer", "shadows", "Lviewpoint/render/ShadowPass;"),
        own("viewpoint.render.ShadowPass", "spots", "Lviewpoint/render/Spots;"),
        own("viewpoint.render.Spots", "count", "I"),
        // OvercastWindLogic.movers: the snapshot's frame, the scene's origin, the cell's characters
        pubStatic("viewpoint.models.Characters", "snapshot",
                "(Lviewpoint/core/Frame;Lzombie/iso/IsoCell;Lzombie/characters/IsoGameCharacter;)V"),
        pub("viewpoint.core.Frame", "scene", "Lviewpoint/render/SceneData;"),
        pub("viewpoint.render.SceneData", "originX", "D"),
        pub("viewpoint.render.SceneData", "originY", "D"),
        pub("viewpoint.render.SceneData", "originZ", "D"),
        pub("zombie.iso.IsoCell", "getObjectList", "()"),
        pub("zombie.iso.IsoMovingObject", "getX", "()F"),
        pub("zombie.iso.IsoMovingObject", "getY", "()F"),
        pub("zombie.iso.IsoMovingObject", "getZ", "()F"),
        pub("zombie.characters.IsoGameCharacter", "isDead", "()Z"),
        pub("zombie.characters.IsoGameCharacter", "isInvisible", "()Z"),
        pub("zombie.characters.IsoGameCharacter", "getVehicle", "()"),
        pub("zombie.characters.IsoGameCharacter", "getPrimaryHandItem", "()"),
        pub("zombie.characters.IsoGameCharacter", "getSecondaryHandItem", "()"),
        pub("zombie.inventory.InventoryItem", "getFullType", "()Ljava/lang/String;"),
        pub("zombie.inventory.InventoryItem", "isEmittingLight", "()Z"),
        // OvercastWindLogic.flashlightOf, gridPowerOf
        pub("zombie.characters.IsoGameCharacter", "getActiveLightItems", "(Ljava/util/ArrayList;)"),
        pub("zombie.inventory.InventoryItem", "isTorchCone", "()Z"),
        pub("zombie.iso.IsoGridSquare", "hasGridPower", "()Z"),
        pub("zombie.iso.IsoMovingObject", "getCurrentSquare", "()"),
        // OvercastWindLogic.roomLightOf, roomAhead and the lamps of a room
        pub("zombie.iso.IsoGridSquare", "getRoom", "()"),
        pub("zombie.iso.IsoGridSquare", "getLightLevel", "(I)F"),
        pub("zombie.iso.areas.IsoRoom", "getSquares", "()"),
        pub("zombie.iso.areas.IsoRoom", "roomLights", ""),
        pub("zombie.iso.IsoRoomLight", "active", "Z"),
        pub("zombie.characters.IsoPlayer", "getPlayerNum", "()I"),
        pubStatic("zombie.iso.IsoCell", "getInstance", "()"),
        pub("zombie.iso.IsoCell", "getLamppostPositions", "()"),
        pub("zombie.iso.IsoCell", "getGridSquare", "(III)"),
        pub("zombie.iso.IsoLightSource", "active", "Z"),
        pub("zombie.iso.IsoLightSource", "x", "I"),
        pub("zombie.iso.IsoLightSource", "y", "I"),
        pub("zombie.iso.IsoLightSource", "z", "I"),
        pub("zombie.characters.IsoGameCharacter", "getForwardDirection", "()Lzombie/iso/Vector2;"),
        pub("zombie.iso.Vector2", "getX", "()F"),
        pub("zombie.iso.Vector2", "getY", "()F"),
        // OvercastWindLogic.readWind
        pubStatic("zombie.iso.weather.ClimateManager", "getInstance", "()"),
        pub("zombie.iso.weather.ClimateManager", "getWindspeedKph", "()F"),
        pub("zombie.iso.weather.ClimateManager", "getWindAngleRadians", "()F"),
        pubStatic("zombie.iso.weather.ClimateManager", "getWindNoiseFinal", "()D"),

        // NativeWeatherLogic.apply: the frame's weather in Viewpoint's scene, the game's weather period
        pubStatic("viewpoint.light.Daylight", "prepare", "(Lviewpoint/render/SceneData;)V"),
        pub("viewpoint.render.SceneData", "lightning", "F"),
        pub("viewpoint.render.SceneData", "rainAlong", "[F"),
        pub("zombie.iso.weather.ClimateManager", "getWeatherPeriod", "()"),
        pub("zombie.iso.weather.ClimateManager", "getIsThunderStorming", "()Z"),
        pub("zombie.iso.weather.WeatherPeriod", "isRunning", "()Z"),
        pub("zombie.iso.weather.WeatherPeriod", "isThunderStorm", "()Z"),
        pub("zombie.iso.weather.WeatherPeriod", "isTropicalStorm", "()Z"),
        pub("zombie.iso.weather.WeatherPeriod", "isBlizzard", "()Z"),
        pub("zombie.iso.weather.WeatherPeriod", "getCurrentStrength", "()F"),
        // NativeWeatherLogic.gameFlash: the game's own lightning
        pub("zombie.iso.weather.ClimateManager", "getThunderStorm", "()Lzombie/iso/weather/ThunderStorm;"),
        own("zombie.iso.weather.ThunderStorm", "lightningInfos", "[Lzombie/iso/weather/ThunderStorm$PlayerLightningInfo;"),
        pub("zombie.iso.weather.ThunderStorm$PlayerLightningInfo", "lightningState", ""),
        pub("zombie.iso.weather.ThunderStorm$PlayerLightningInfo", "lightningStrength", "F"),
        pub("zombie.iso.weather.ThunderStorm$PlayerLightningInfo", "lightningMod", "F"),
        pubStatic("zombie.characters.IsoPlayer", "getInstance", "()"),

        // HeadlightsLogic.weather: how wet the ground is and how high the sun stands (and fogEnd, nearReach, FarWorld.reach, below)
        pub("viewpoint.render.SceneData", "sunSine", "F"),
        pub("viewpoint.render.SceneData", "wetGround", "F"),
        // UndergroundAirLogic: the frame's air, Viewpoint's far reach, the active pack
        pubStatic("viewpoint.environment.Atmosphere", "apply", "(Lviewpoint/render/SceneData;)V"),
        pub("viewpoint.render.SceneData", "mist", "F"),
        pub("viewpoint.render.SceneData", "fogStart", "F"),
        pub("viewpoint.render.SceneData", "fogEnd", "F"),
        pub("viewpoint.render.SceneData", "nearReach", "F"),
        pubStatic("viewpoint.far.FarWorld", "reach", "()F"),
        pubStatic("viewpoint.platform.ShaderPacks", "active", "()Lviewpoint/platform/ShaderPacks$Active;"),
        pub("viewpoint.platform.ShaderPacks$Active", "pack", "Lviewpoint/platform/ShaderPack;"),

        // FirstPersonTorchLogic (and Frame.scene, above): the frame's flashlight beam and whether it is drawn from the character's hand
        pub("viewpoint.render.SceneData", "spots", "Lviewpoint/render/SpotDraws;"),
        pub("viewpoint.render.SpotDraws", "flashOn", "Z"),
        pub("viewpoint.render.SpotDraws", "flashBeam", "Lviewpoint/render/TorchBeam;"),
        pubStatic("viewpoint.render.WorldRenderer", "handFromPlayer", "Z"),
        pub("viewpoint.render.TorchBeam", "<init>", "(FFFFFFFFFFF)"),
        pub("viewpoint.render.TorchBeam", "intensity", "()F"),
        pub("viewpoint.render.TorchBeam", "reach", "()F"),
        pub("viewpoint.render.TorchBeam", "hot", "()F"),
        pub("viewpoint.render.TorchBeam", "edge", "()F"),
        pub("viewpoint.render.TorchBeam", "spill", "()F"),
        pub("viewpoint.render.TorchBeam", "soft", "()F"),
        pub("viewpoint.render.TorchBeam", "rings", "()F"),
        pub("viewpoint.render.TorchBeam", "hole", "()F"),
        pub("viewpoint.render.TorchBeam", "seed", "()F"),
        pub("viewpoint.render.TorchBeam", "near", "()F"),
        pub("viewpoint.render.TorchBeam", "falloff", "()F"),

        // OvercastSwayLogic: the read that is given the pack, and how the pack is recognised
        ownStatic("viewpoint.platform.Shaders", "read",
                "(Ljava/lang/String;Lviewpoint/platform/ShaderPack;[Z)Ljava/lang/String;"),
        pub("viewpoint.platform.ShaderPack", "id", "Ljava/lang/String;"),
        pub("viewpoint.platform.ShaderPack", "option", "(Ljava/lang/String;)"),
        own("viewpoint.platform.ShaderPack", "shader", "(Ljava/lang/String;)Ljava/lang/String;"),

        // FrameGenOverlayLogic.resolve: frame generation, its copy of the picture, the pack's options.
        // ShaderPacks.live is not here: without it the options are read as the pack's defaults.
        ownStatic("viewpoint.render.FrameGenPass", "made", "Lviewpoint/render/FrameGenPass;"),
        own("viewpoint.render.FrameGenPass", "generation", "Lviewpoint/upscale/FrameGeneration;"),
        pub("viewpoint.upscale.FrameGeneration", "screenWidth", "I"),
        pub("viewpoint.upscale.FrameGeneration", "screenHeight", "I"),
        pub("viewpoint.upscale.FrameGeneration", "hudless", "()I"),
        pubStatic("viewpoint.platform.Graphics", "FRAME_GENERATION", "Lviewpoint/platform/LiveSettings$Toggle;"),
        pub("viewpoint.platform.LiveSettings$Toggle", "get", "()Z"),
        ownStatic("viewpoint.render.WorldRenderer", "frame", "Lviewpoint/render/FrameContext;"),
        pub("viewpoint.render.FrameContext", "scene", "Lviewpoint/render/SceneData;"),
        pub("viewpoint.render.SceneData", "cameraTrauma", "F"),
        own("viewpoint.platform.ShaderPacks$Active", "defines", "Ljava/lang/String;"),
        // FrameGenOverlayLogic.resolveDrops: the grade program and the two textures the raindrops read
        ownStatic("viewpoint.render.WorldRenderer", "stages", "Lviewpoint/render/PackStages;"),
        ownStatic("viewpoint.render.WorldRenderer", "targets", "Lviewpoint/render/Targets;"),
        own("viewpoint.render.PackStages", "made", "Ljava/util/Map;"),
        own("viewpoint.render.PackStages$Made", "texture", "[I"),
        own("viewpoint.render.PackStages$Made", "current", "I"),
        pub("viewpoint.render.Targets", "depth", "I"),
        pub("viewpoint.platform.GlProgram", "id", "()I"),
        pub("viewpoint.platform.GlProgram", "location", "(Ljava/lang/String;)I"),
    };

    /** The lines of Viewpoint's own shader sources that OvercastSwayLogic, HeadlightsLogic and WallLightLogic extend: each must be there exactly once. */
    static final Anchor[] ANCHORS = {
        new Anchor(SHADERS + OvercastSwayLogic.FILE, OvercastSwayLogic.INCLUDE_FROM),
        new Anchor(SHADERS + OvercastSwayLogic.FILE, OvercastSwayLogic.SWAY_FROM),
        new Anchor(SHADERS + OvercastSwayLogic.FILE, OvercastSwayLogic.TILE_FROM),
        new Anchor(SHADERS + OvercastSwayLogic.FILE, OvercastSwayLogic.MODEL_FROM),
        new Anchor(SHADERS + OvercastSwayLogic.PLANT_FILE, OvercastSwayLogic.PLANT_FROM),
        new Anchor(SHADERS + HeadlightsLogic.FILE, HeadlightsLogic.INCLUDE_FROM),
        new Anchor(SHADERS + HeadlightsLogic.FILE, HeadlightsLogic.LIGHT_FROM),
        new Anchor(SHADERS + WallLightLogic.BOUNCE_FILE, WallLightLogic.SHARED_FROM),
        new Anchor(SHADERS + WallLightLogic.BOUNCE_FILE, WallLightLogic.FIELD_FROM),
        new Anchor(SHADERS + WallLightLogic.BOUNCE_FILE, WallLightLogic.BOUNCE_FROM),
        new Anchor(DEFAULT_PACK + HeadlightsLogic.GLINT_FILE, WallLightLogic.INCLUDE_FROM),
    };

    /** A field (descriptor without brackets) or a method the {@code *Logic} classes look up. */
    record Hook(String owner, String name, String descriptor, boolean declared, boolean onClass) {
        boolean method() {
            return descriptor.startsWith("(");
        }

        /** The place as the console names it: {@code viewpoint.platform.GlProgram.has(String)}. */
        String text() {
            if (!method()) return owner + "." + name;
            String open = descriptor.endsWith(")") ? descriptor + "V" : descriptor;
            StringBuilder s = new StringBuilder(owner).append('.').append(name).append('(');
            List<ClassDesc> params = MethodTypeDesc.ofDescriptor(open).parameterList();
            for (int i = 0; i < params.size(); i++) s.append(i > 0 ? ", " : "").append(params.get(i).displayName());
            return s.append(')').toString();
        }
    }

    record Anchor(String resource, String line) {
    }

    /**
     * What {@link #check} found.
     *
     * @param changed places in Viewpoint that are missing or not in the expected form: the patches stay off
     * @param outside the same for the game and for other mods: named, the patches still go on
     * @param patches patch classes looked at
     * @param places  places looked at in all (patch targets, reflected members, shader lines)
     */
    public record Result(List<String> changed, List<String> outside, int patches, int places) {
    }

    static Hook pub(String owner, String name, String descriptor) {
        return new Hook(owner, name, descriptor, false, false);
    }

    static Hook pubStatic(String owner, String name, String descriptor) {
        return new Hook(owner, name, descriptor, false, true);
    }

    static Hook own(String owner, String name, String descriptor) {
        return new Hook(owner, name, descriptor, true, false);
    }

    static Hook ownStatic(String owner, String name, String descriptor) {
        return new Hook(owner, name, descriptor, true, true);
    }

    /** Classes read so far, by name with dots; null for a class that is not on the class path. */
    private final Map<String, ClassModel> classes = new HashMap<>();
    private final Set<String> changed = new LinkedHashSet<>(), outside = new LinkedHashSet<>();
    private final ClassLoader loader;
    private int patches, places;

    private ViewpointHooks(ClassLoader loader) {
        this.loader = loader;
    }

    /** Looks at every place. Throws when this jar's own patch classes or a class file can't be read. */
    public static Result check() throws Exception {
        ClassLoader own = ViewpointHooks.class.getClassLoader();
        ViewpointHooks h = new ViewpointHooks(own != null ? own : ClassLoader.getSystemClassLoader());
        for (byte[] patch : ownPatchClasses()) h.patchTarget(ClassFile.of().parse(patch));
        if (h.patches == 0) throw new IllegalStateException("no patch class found in " + PATCHES_DIR);
        for (Hook hook : REFLECTED) h.reflected(hook);
        for (Anchor a : ANCHORS) h.anchor(a);
        return new Result(List.copyOf(h.changed), List.copyOf(h.outside), h.patches, h.places);
    }

    /** The bytes of every class directly in this jar's patch package (what ZombieBuddy scans for patches). */
    static List<byte[]> ownPatchClasses() throws Exception {
        URL self = ViewpointHooks.class.getResource(ViewpointHooks.class.getSimpleName() + ".class");
        URLConnection c = self == null ? null : self.openConnection();
        if (!(c instanceof JarURLConnection)) throw new IllegalStateException("this mod's jar not found (" + self + ")");
        // the jar the class loader itself reads from (cached by the JDK): not closed here
        JarFile jar = ((JarURLConnection) c).getJarFile();
        List<byte[]> found = new ArrayList<>();
        for (Enumeration<JarEntry> e = jar.entries(); e.hasMoreElements();) {
            JarEntry entry = e.nextElement();
            String name = entry.getName();
            if (!name.startsWith(PATCHES_DIR) || !name.endsWith(".class")) continue;
            if (name.indexOf('/', PATCHES_DIR.length()) != -1) continue;
            try (InputStream in = jar.getInputStream(entry)) {
                found.add(in.readAllBytes());
            }
        }
        return found;
    }

    /** One class of the patch package: nothing when it is no patch, else its target as its advice takes it. */
    private void patchTarget(ClassModel patch) throws Exception {
        String className = null, methodName = null;
        for (Annotation a : annotations(patch)) {
            if (!a.className().equalsString(PATCH)) continue;
            for (AnnotationElement e : a.elements()) {
                if (!(e.value() instanceof AnnotationValue.OfString s)) continue;
                if (e.name().equalsString("className")) className = s.stringValue();
                if (e.name().equalsString("methodName")) methodName = s.stringValue();
            }
        }
        if (className == null || methodName == null) return;
        patches++;
        places++;
        String by = patch.thisClass().asInternalName().substring(PATCHES_DIR.length()).replace('$', '.');
        ClassModel target = model(className);
        if (target == null) {
            for (String mod : OPTIONAL_MODS) if (className.startsWith(mod)) return;
            report(className, "class " + className + " (patched by " + by + ")");
            return;
        }
        List<MethodModel> named = new ArrayList<>();
        for (MethodModel m : target.methods()) if (m.methodName().equalsString(methodName)) named.add(m);
        if (named.isEmpty()) {
            report(className, className + "." + methodName + " (patched by " + by + ")");
            return;
        }
        for (MethodModel advice : patch.methods()) {
            Needs needs = needs(advice);
            if (needs == null) continue;
            boolean fits = false;
            for (MethodModel m : named) fits |= needs.fits(m);
            if (!fits) report(className, className + "." + methodName + " with " + needs.text + " (as " + by + " takes it)");
        }
    }

    /** What an advice method takes from the method it is put on. */
    private record Needs(Map<Integer, String> arguments, String returned, boolean object, String text) {
        boolean fits(MethodModel m) {
            MethodTypeDesc type = m.methodTypeSymbol();
            if (object && m.flags().has(AccessFlag.STATIC)) return false;
            for (Map.Entry<Integer, String> a : arguments.entrySet()) {
                if (a.getKey() >= type.parameterCount()) return false;
                if (!same(a.getValue(), type.parameterType(a.getKey()).descriptorString())) return false;
            }
            if (returned == null) return true;
            String r = type.returnType().descriptorString();
            return !r.equals("V") && same(returned, r);
        }

        /** An advice parameter declared as Object takes anything; any other type must be the method's own. */
        static boolean same(String wanted, String there) {
            return wanted.equals("Ljava/lang/Object;") || wanted.equals(there);
        }
    }

    /** Null for a method that is no advice (it carries none of ZombieBuddy's annotations). */
    private static Needs needs(MethodModel advice) {
        boolean isAdvice = false;
        for (Annotation a : advice.findAttribute(Attributes.runtimeVisibleAnnotations())
                .map(x -> x.annotations()).orElse(List.of())) {
            isAdvice |= a.className().stringValue().startsWith(PATCH_PART);
        }
        if (!isAdvice) return null;
        List<ClassDesc> types = advice.methodTypeSymbol().parameterList();
        List<List<Annotation>> marks = advice.findAttribute(Attributes.runtimeVisibleParameterAnnotations())
                .map(x -> x.parameterAnnotations()).orElse(List.of());
        Map<Integer, String> arguments = new HashMap<>();
        String returned = null;
        boolean object = false;
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < marks.size() && i < types.size(); i++) {
            for (Annotation a : marks.get(i)) {
                String kind = a.className().stringValue();
                if (kind.equals(PATCH_PART + "Argument;")) {
                    int index = 0;   // the annotation's default
                    for (AnnotationElement e : a.elements()) {
                        if (e.name().equalsString("value") && e.value() instanceof AnnotationValue.OfInt n) index = n.intValue();
                    }
                    arguments.put(index, types.get(i).descriptorString());
                    text.append(text.length() > 0 ? ", " : "").append("argument ").append(index).append(" (")
                            .append(types.get(i).displayName()).append(')');
                } else if (kind.equals(PATCH_PART + "Return;")) {
                    returned = types.get(i).descriptorString();
                    text.append(text.length() > 0 ? ", " : "").append("a returned ").append(types.get(i).displayName());
                } else if (kind.equals(PATCH_PART + "This;")) {
                    object = true;
                    text.append(text.length() > 0 ? ", " : "").append("an object it is called on");
                }
            }
        }
        return new Needs(arguments, returned, object, text.length() == 0 ? "any arguments" : text.toString());
    }

    private static List<Annotation> annotations(ClassModel c) {
        return c.findAttribute(Attributes.runtimeVisibleAnnotations()).map(x -> x.annotations()).orElse(List.of());
    }

    private void reflected(Hook hook) throws Exception {
        places++;
        ClassModel c = model(hook.owner);
        if (c == null) {
            report(hook.owner, "class " + hook.owner);
            return;
        }
        if (!found(hook, c, new LinkedHashSet<>())) report(hook.owner, hook.text());
    }

    /** As reflection finds it: in the class itself, or (a public member asked for with getMethod or getField) in what
     *  it extends and implements. */
    private boolean found(Hook hook, ClassModel c, Set<String> seen) throws Exception {
        if (hook.method()) {
            for (MethodModel m : c.methods()) {
                if (!m.methodName().equalsString(hook.name) || m.flags().has(AccessFlag.STATIC) != hook.onClass) continue;
                if (!hook.declared && !m.flags().has(AccessFlag.PUBLIC)) continue;
                String d = m.methodType().stringValue();
                if (hook.descriptor.endsWith(")") ? d.startsWith(hook.descriptor) : d.equals(hook.descriptor)) return true;
            }
        } else {
            for (FieldModel f : c.fields()) {
                if (!f.fieldName().equalsString(hook.name) || f.flags().has(AccessFlag.STATIC) != hook.onClass) continue;
                if (!hook.declared && !f.flags().has(AccessFlag.PUBLIC)) continue;
                if (hook.descriptor.isEmpty() || f.fieldType().equalsString(hook.descriptor)) return true;
            }
        }
        if (hook.declared) return false;
        List<ClassEntry> above = new ArrayList<>(c.interfaces());
        c.superclass().ifPresent(above::add);
        for (ClassEntry e : above) {
            String name = e.asInternalName().replace('/', '.');
            if (!seen.add(name)) continue;
            ClassModel up = model(name);
            if (up != null && found(hook, up, seen)) return true;
        }
        return false;
    }

    private void anchor(Anchor a) throws Exception {
        places++;
        String text = null;
        try (InputStream in = loader.getResourceAsStream(a.resource)) {
            // line ends as Viewpoint's Shaders.read hands the source on
            if (in != null) text = new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("\r\n", "\n");
        }
        int first = text == null ? -1 : text.indexOf(a.line);
        if (first == -1 || first != text.lastIndexOf(a.line)) {
            changed.add("the line \"" + a.line.strip() + "\" in " + a.resource);
        }
    }

    private void report(String owner, String what) {
        (owner.startsWith(DECIDING) ? changed : outside).add(what);
    }

    private ClassModel model(String name) throws Exception {
        if (classes.containsKey(name)) return classes.get(name);
        ClassModel m = null;
        try (InputStream in = loader.getResourceAsStream(name.replace('.', '/') + ".class")) {
            if (in != null) m = ClassFile.of().parse(in.readAllBytes());
        }
        classes.put(name, m);
        return m;
    }
}
