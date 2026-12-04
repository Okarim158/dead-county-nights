// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights;

import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

/**
 * Copies the shader pack shipped in this mod into the folder Viewpoint reads packs from.
 *
 * Viewpoint lists Viewpoint packs only from {@code <game cache dir>/viewpoint-shaderpacks/<pack>/}, never from mod
 * folders, so the pack in {@code <mod>/common/shaderpacks/DeadCountyNights/} has to be copied there. Rules:
 * <ul>
 *   <li>Only one folder is ever written: {@code viewpoint-shaderpacks/DeadCountyNights}. Every path is checked to stay
 *       inside it (real paths, links are not followed); nothing outside it is created, changed or deleted, apart from
 *       creating {@code viewpoint-shaderpacks} itself when Viewpoint has not made it yet.</li>
 *   <li>A copy made by this mod is recognised by the first line of its {@code pack.properties} ({@link #MARKER}).
 *       When the folder exists and that line is different, the folder was made or edited by hand: it is left exactly
 *       as it is and the console says so.</li>
 *   <li>Our copy is brought in line with the bundled pack: files whose content differs are rewritten, files the
 *       bundled pack no longer has are deleted, unchanged files are not touched.</li>
 *   <li>Each file is written to a temporary file next to it and then moved over the old one, so a crash never leaves
 *       a half-written shader. {@code pack.properties} is written last, so an interrupted first install has no
 *       {@code pack.properties} and is not listed as a broken pack.</li>
 *   <li>No network, no other files, no threads: plain file copies on the loading thread.</li>
 * </ul>
 */
public final class PackInstaller {
    static final String MOD_ID = "DeadCountyNights";
    static final String PACK = "DeadCountyNights";
    static final String PACKS_FOLDER = "viewpoint-shaderpacks";
    static final String PROPERTIES = "pack.properties";
    /** First line of pack.properties in every copy this mod makes (the bundled pack starts with it). */
    static final String MARKER =
            "# Dead County Nights \u2014 shader pack for Project Viewpoint (installed by the Dead County Nights mod)";
    static final String TMP_SUFFIX = ".dcn-tmp";
    /** Only after a first install: a pack folder made while the game already runs is listed on the next start. */
    static final String RESTART = "Restart the game once if the pack is not listed yet.";
    static final String LOG = Main.LOG;

    private PackInstaller() {
    }

    public static void install() throws IOException {
        Path source = bundledPack();
        if (source == null) {
            System.out.println(LOG + "shader pack not installed: the mod's common/shaderpacks/" + PACK + " folder was not found");
            return;
        }
        if (!Files.isRegularFile(source.resolve(PROPERTIES), LinkOption.NOFOLLOW_LINKS)) {
            System.out.println(LOG + "shader pack not installed: the bundled pack has no " + PROPERTIES);
            return;
        }
        if (!MARKER.equals(firstLine(source.resolve(PROPERTIES)))) {
            System.out.println(LOG + "warning: the bundled " + PROPERTIES + " does not start with the install marker;"
                    + " the copy will be taken for a hand-made one and not updated later");
        }
        Path cache = cacheDir();
        if (cache == null) {
            System.out.println(LOG + "shader pack not installed: the game's cache folder is not known");
            return;
        }
        Path packs = cache.resolve(PACKS_FOLDER);
        Files.createDirectories(packs);
        Path packsReal = packs.toRealPath();
        Path target = packsReal.resolve(PACK);

        boolean ours;
        boolean fresh;
        if (!Files.exists(target, LinkOption.NOFOLLOW_LINKS)) {
            fresh = true;
            ours = false;
        } else {
            if (Files.isSymbolicLink(target) || !Files.isDirectory(target, LinkOption.NOFOLLOW_LINKS)
                    || !target.toRealPath().equals(target)) {
                System.out.println(LOG + "left " + target + " as it is: it is not a plain folder (a link or a file)");
                return;
            }
            Path props = target.resolve(PROPERTIES);
            if (Files.exists(props, LinkOption.NOFOLLOW_LINKS)) {
                if (!Files.isRegularFile(props, LinkOption.NOFOLLOW_LINKS) || !MARKER.equals(firstLine(props))) {
                    System.out.println(LOG + "left " + target + " as it is: its " + PROPERTIES + " does not start with"
                            + " the line this mod writes, so it was made or changed by hand. Delete that folder to get"
                            + " the mod's version back.");
                    return;
                }
                ours = true;
                fresh = false;
            } else {
                // a folder without pack.properties: an interrupted first install (or an empty folder); install over it
                // but delete nothing that was there, the next start will tidy it as our copy
                ours = false;
                fresh = true;
            }
        }

        Sync sync = new Sync(source, target);
        sync.run(ours);
        if (fresh) {
            System.out.println(LOG + "shader pack installed to " + target + " (" + sync.written + " files). Choose it in"
                    + " Viewpoint's settings (Delete), Graphics, Modern: Dead County Nights. " + RESTART);
        } else if (sync.written + sync.removed > 0) {
            // the folder was there already, so Viewpoint lists the pack and reads the new files on this start
            System.out.println(LOG + "shader pack updated in " + target + " (written " + sync.written + ", removed "
                    + sync.removed + ", unchanged " + sync.unchanged + ")");
        } else {
            System.out.println(LOG + "shader pack is up to date (" + sync.unchanged + " files in " + target + ")");
        }
    }

    /** One run of copying {@code from} onto {@code to}; all paths are checked against {@code to}. */
    static final class Sync {
        final Path from, to;
        int written, removed, unchanged;

        Sync(Path from, Path to) {
            this.from = from;
            this.to = to;
        }

        void run(boolean prune) throws IOException {
            List<String> files = new ArrayList<>();
            Set<String> dirs = new HashSet<>();
            try (Stream<Path> walk = Files.walk(from)) {
                for (Path p : (Iterable<Path>) walk::iterator) {
                    if (p.equals(from)) continue;
                    String rel = relative(from, p);
                    if (rel == null) continue;
                    if (Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS)) dirs.add(rel);
                    else if (Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS) && !rel.endsWith(TMP_SUFFIX)) files.add(rel);
                }
            }
            Files.createDirectories(inside(to));
            for (String d : sorted(dirs)) makeDir(d);
            for (String f : files) if (!f.equals(PROPERTIES)) put(f);
            if (prune) prune(new HashSet<>(files), dirs);
            put(PROPERTIES);
        }

        void makeDir(String rel) throws IOException {
            Path d = inside(to.resolve(rel));
            if (Files.isDirectory(d, LinkOption.NOFOLLOW_LINKS)) return;
            if (Files.exists(d, LinkOption.NOFOLLOW_LINKS)) delete(d);
            Files.createDirectory(d);
        }

        void put(String rel) throws IOException {
            Path src = from.resolve(rel);
            Path dst = inside(to.resolve(rel));
            if (Files.isRegularFile(dst, LinkOption.NOFOLLOW_LINKS)) {
                if (Files.size(dst) == Files.size(src) && Files.mismatch(src, dst) == -1L) {
                    unchanged++;
                    return;
                }
            } else if (Files.exists(dst, LinkOption.NOFOLLOW_LINKS)) {
                delete(dst);
            }
            Path tmp = inside(dst.resolveSibling(dst.getFileName() + TMP_SUFFIX));
            Files.copy(src, tmp, StandardCopyOption.REPLACE_EXISTING);
            try {
                Files.move(tmp, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, dst, StandardCopyOption.REPLACE_EXISTING);
            }
            written++;
        }

        /** Deletes what the bundled pack does not have, deepest first; links are removed, never followed. */
        void prune(Set<String> files, Set<String> dirs) throws IOException {
            List<Path> all = new ArrayList<>();
            try (Stream<Path> walk = Files.walk(to)) {
                walk.forEach(all::add);
            }
            all.sort(Comparator.comparingInt(Path::getNameCount).reversed());
            for (Path p : all) {
                if (p.equals(to)) continue;
                String rel = relative(to, p);
                if (rel == null) continue;
                boolean dir = Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS);
                if (dir ? dirs.contains(rel) : files.contains(rel)) continue;
                if (rel.equals(PROPERTIES)) continue;
                if (dir) {
                    try (DirectoryStream<Path> in = Files.newDirectoryStream(p)) {
                        if (in.iterator().hasNext()) continue;   // still holds something kept
                    }
                }
                Files.delete(inside(p));
                removed++;
            }
        }

        /** Removes a file, link or folder that sits where the bundled pack has something of another kind. */
        void delete(Path p) throws IOException {
            inside(p);
            if (Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS)) {
                List<Path> all = new ArrayList<>();
                try (Stream<Path> walk = Files.walk(p)) {
                    walk.forEach(all::add);
                }
                all.sort(Comparator.comparingInt(Path::getNameCount).reversed());
                for (Path q : all) Files.delete(inside(q));
            } else {
                Files.delete(p);
            }
            removed++;
        }

        /** {@code p} unchanged when it lies in our pack folder (its folder resolved for real), otherwise an error. */
        Path inside(Path p) throws IOException {
            Path n = p.toAbsolutePath().normalize();
            if (!n.startsWith(to)) throw new IOException("refusing to touch a path outside the pack folder: " + n);
            if (!n.equals(to)) {
                Path parent = n.getParent();
                if (Files.exists(parent, LinkOption.NOFOLLOW_LINKS) && !parent.toRealPath().startsWith(to)) {
                    throw new IOException("refusing to touch a path outside the pack folder: " + n);
                }
            }
            return n;
        }
    }

    /** {@code p} relative to {@code root} with '/' separators, or null when it would leave the root. */
    static String relative(Path root, Path p) {
        Path r = root.relativize(p).normalize();
        if (r.toString().isEmpty() || r.startsWith("..") || r.isAbsolute()) return null;
        StringBuilder s = new StringBuilder();
        for (Path part : r) {
            if (s.length() > 0) s.append('/');
            s.append(part);
        }
        return s.toString();
    }

    static List<String> sorted(Set<String> dirs) {
        List<String> out = new ArrayList<>(dirs);
        out.sort(Comparator.comparingInt((String d) -> d.split("/").length).thenComparing(d -> d));
        return out;
    }

    /** First line of a text file, without a byte order mark or line ending; null when it can't be read. */
    static String firstLine(Path file) {
        try (InputStream in = Files.newInputStream(file)) {
            byte[] buf = new byte[512];
            int n = 0, b;
            while (n < buf.length && (b = in.read()) != -1 && b != '\n') buf[n++] = (byte) b;
            String s = new String(buf, 0, n, StandardCharsets.UTF_8);
            if (s.startsWith("\uFEFF")) s = s.substring(1);
            if (s.endsWith("\r")) s = s.substring(0, s.length() - 1);
            return s;
        } catch (IOException e) {
            return null;
        }
    }

    /** {@code <common dir of this mod>/shaderpacks/DeadCountyNights}: from the game's mod list, else from this jar's place. */
    static Path bundledPack() {
        for (Path common : new Path[]{commonDirFromModList(), commonDirFromJar()}) {
            Path pack = common == null ? null : common.resolve("shaderpacks").resolve(PACK);
            if (pack != null && Files.isDirectory(pack)) return pack;
        }
        return null;
    }

    /** The mod's common folder as the game's mod list has it, or null (older or newer game). */
    static Path commonDirFromModList() {
        try {
            Method details = Class.forName("zombie.gameStates.ChooseGameInfo").getMethod("getModDetails", String.class);
            Object mod = details.invoke(null, MOD_ID);
            Object dir = mod == null ? null : mod.getClass().getMethod("getCommonDir").invoke(mod);
            return dir == null ? null : Paths.get(dir.toString());
        } catch (Throwable t) {
            return null;
        }
    }

    /** The mod's common folder worked out from this jar's place, {@code <mod>/42/media/java/client/<jar>}, or null. */
    static Path commonDirFromJar() {
        try {
            Path jar = Paths.get(PackInstaller.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            Path mod = jar.getParent();   // client/
            for (int up = 0; up < 4 && mod != null; up++) mod = mod.getParent();   // java/, media/, 42/, <mod>
            return mod == null ? null : mod.resolve("common");
        } catch (Throwable t) {
            return null;
        }
    }

    /** The game's cache folder (the "Zomboid" user folder, or the one given with -cachedir). */
    static Path cacheDir() {
        try {
            Class<?> fs = Class.forName("zombie.ZomboidFileSystem");
            Object instance = fs.getField("instance").get(null);
            Method get = fs.getMethod("getCacheDir");
            Object dir = get.invoke(instance);
            return dir == null ? null : Paths.get(dir.toString()).toAbsolutePath();
        } catch (Throwable t) {
            return null;
        }
    }
}
