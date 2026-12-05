// Copyright (C) 2026 Okarim
// SPDX-License-Identifier: GPL-3.0-or-later
package deadcountynights.patches;

import com.sun.jna.Function;
import com.sun.jna.Memory;
import com.sun.jna.Pointer;

/**
 * Whether Windows HDR is on for the screen the game is on, for the Auto setting of the pack's Windows HDR option.
 *
 * With HDR on, Windows shows a game that draws an ordinary (SDR) picture through the piecewise sRGB curve, while an
 * ordinary screen, which the pack is tuned on, shows it with a gamma of about 2.2. The straight part of the sRGB curve
 * near black lifts the darkest tones several times over, so dark nights look grey. On Auto the grade pass encodes its
 * output for the sRGB curve while {@link #value} is 1 (uOcHdr, see the end of oc_grade.frag).
 *
 * Windows tells it in its display configuration (user32: QueryDisplayConfig and DisplayConfigGetDeviceInfo, the
 * advanced colour state of each active display), reached through JNA, which ships with the game. The game's screen is
 * the monitor Windows counts the game window on (MonitorFromWindow); its GDI name (such as \\.\DISPLAY1) picks the
 * display path. Windows 11 24H2 and newer tell the active colour mode (SDR, wide colour, HDR) directly; older versions
 * say whether advanced colour is on and whether it is only wide colour forced on an SDR screen (automatic colour
 * management), which is not HDR.
 *
 * The check runs on its own low-priority thread, at once and then every few seconds, so turning HDR on or off
 * (Win+Alt+B) or moving the window to another screen is followed within seconds and the render thread never waits for
 * Windows. The render thread only looks up the game window's handle (GLFW), once a second. Anything that fails (not
 * Windows, no JNA, an answer not understood) leaves the value at 0: the picture of an ordinary screen. The log gets
 * one line with the first result and one for each change.
 */
public final class WindowsHdrLogic {
    static final String UNIFORM = "uOcHdr";
    static final String LOG = "[Dead County Nights] Windows HDR";
    static final long RECHECK_MS = 3000L, WINDOW_NS = 1_000_000_000L;

    /** 1 while Windows HDR is on for the game's screen; written by the check's thread. */
    static volatile float hdr;
    /** The value last given to the grade pass, for the frame generation overlay of the same frame. */
    static volatile float sent;
    /** The game window (Windows handle, 0 if not known), looked up on the render thread for the check's thread. */
    static volatile long window;
    static long windowAt;
    static boolean started;
    /** While the check's thread runs. */
    static volatile boolean watching;

    private WindowsHdrLogic() {
    }

    /** For the grade pass (uOcHdr), on the render thread; the first call starts the check. */
    public static float value() {
        if (!started) start();
        if (watching) {
            long now = System.nanoTime();
            if (now - windowAt > WINDOW_NS) {
                windowAt = now;
                window = gameWindow();
            }
        }
        float v = hdr;
        sent = v;
        return v;
    }

    static long gameWindow() {
        try {
            return org.lwjgl.glfw.GLFWNativeWin32.glfwGetWin32Window(org.lwjglx.opengl.Display.getWindow());
        } catch (Throwable t) {
            // the primary screen is checked instead
            return 0L;
        }
    }

    static void start() {
        started = true;
        if (!System.getProperty("os.name", "").startsWith("Windows")) {
            System.out.println(LOG + ": not on Windows, the Auto setting stays off");
            return;
        }
        window = gameWindow();
        windowAt = System.nanoTime();
        watching = true;
        Thread t = new Thread(WindowsHdrLogic::watch, "Dead County Nights Windows HDR check");
        t.setDaemon(true);
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    static void watch() {
        int last = -2;
        try {
            Query q = new Query();
            while (true) {
                long w = window;
                int now = q.check(w);
                if (now >= 0) hdr = now;
                // one line for the first result and one for each change; a check Windows did not answer keeps the last
                if (now != last && (now >= 0 || last == -2)) {
                    System.out.println(LOG + " on " + (q.screen == null ? "the game's screen" : q.screen)
                            + (w == 0L ? " (the primary screen: the game window was not found)" : " (the game's screen)")
                            + ": " + (last >= 0 ? "now " : "")
                            + (now == 1 ? "on" : now == 0 ? "off" : "not known yet (Windows did not tell), treated as off"));
                    last = now;
                }
                Thread.sleep(RECHECK_MS);
            }
        } catch (InterruptedException e) {
            hdr = 0.0f;
        } catch (Throwable t) {
            hdr = 0.0f;
            System.out.println(LOG + ": the check is off, the Auto setting stays off (" + t + ")");
        }
        watching = false;
    }

    /** The Windows calls, apart so that nothing of JNA is loaded unless the check runs. */
    static final class Query {
        // wingdi.h: QueryDisplayConfig, DisplayConfigGetDeviceInfo and their structures (sizes in bytes)
        static final int QDC_ONLY_ACTIVE_PATHS = 2, ERROR_INSUFFICIENT_BUFFER = 122;
        static final int PATH_SIZE = 72, MODE_SIZE = 64;
        static final int GET_SOURCE_NAME = 1, GET_ADVANCED_COLOR_INFO = 9, GET_ADVANCED_COLOR_INFO_2 = 15;
        static final int SOURCE_NAME_SIZE = 84, COLOR_INFO_SIZE = 32, COLOR_INFO_2_SIZE = 36;
        static final int COLOR_MODE_HDR = 2;
        // winuser.h: MonitorFromWindow flags, MONITORINFOEXW (szDevice after cbSize, two RECTs and dwFlags)
        static final int MONITOR_DEFAULTTOPRIMARY = 1, MONITOR_DEFAULTTONEAREST = 2, MONITOR_INFO_SIZE = 104;
        static final int MONITOR_DEVICE = 40;

        final Function bufferSizes = Function.getFunction("user32", "GetDisplayConfigBufferSizes");
        final Function query = Function.getFunction("user32", "QueryDisplayConfig");
        final Function deviceInfo = Function.getFunction("user32", "DisplayConfigGetDeviceInfo");
        final Function monitorFromWindow = Function.getFunction("user32", "MonitorFromWindow");
        final Function monitorInfo = Function.getFunction("user32", "GetMonitorInfoW");
        final Memory counts = new Memory(8), monitor = new Memory(MONITOR_INFO_SIZE), request = new Memory(SOURCE_NAME_SIZE);
        String screen;

        /** 1: HDR on the game's screen, 0: not, -1: Windows did not answer this time. */
        int check(long window) {
            monitor.clear();
            monitor.setInt(0, MONITOR_INFO_SIZE);
            Pointer m = monitorFromWindow.invokePointer(new Object[] {window != 0L ? new Pointer(window) : null,
                    window != 0L ? MONITOR_DEFAULTTONEAREST : MONITOR_DEFAULTTOPRIMARY});
            if (m == null || monitorInfo.invokeInt(new Object[] {m, monitor}) == 0) return -1;
            String device = monitor.getWideString(MONITOR_DEVICE);
            screen = device;
            Memory paths = null;
            int n = 0;
            // the configuration can change between the two calls; then the sizes are asked again
            for (int tries = 0; tries < 3 && paths == null; tries++) {
                counts.clear();
                if (bufferSizes.invokeInt(new Object[] {QDC_ONLY_ACTIVE_PATHS, counts, counts.share(4)}) != 0) return -1;
                n = counts.getInt(0);
                int modes = counts.getInt(4);
                if (n <= 0) return -1;
                Memory p = new Memory((long) n * PATH_SIZE);
                Memory md = new Memory((long) Math.max(modes, 1) * MODE_SIZE);
                int r = query.invokeInt(new Object[] {QDC_ONLY_ACTIVE_PATHS, counts, p, counts.share(4), md, null});
                if (r == 0) {
                    paths = p;
                    n = counts.getInt(0);
                } else if (r != ERROR_INSUFFICIENT_BUFFER) {
                    return -1;
                }
            }
            if (paths == null) return -1;
            int result = -1;
            for (int i = 0; i < n; i++) {
                long at = (long) i * PATH_SIZE;
                // DISPLAYCONFIG_PATH_INFO: the source's adapter (LUID) and id at 0, 4, 8; the target's at 20, 24, 28
                header(GET_SOURCE_NAME, SOURCE_NAME_SIZE, paths.getInt(at), paths.getInt(at + 4), paths.getInt(at + 8));
                if (deviceInfo.invokeInt(new Object[] {request}) != 0) continue;
                if (!device.equalsIgnoreCase(request.getWideString(20))) continue;
                int on = colour(paths.getInt(at + 20), paths.getInt(at + 24), paths.getInt(at + 28));
                // a screen shown on several displays at once counts as HDR when any of them is
                if (on > result) result = on;
            }
            return result;
        }

        /** The advanced colour state of a display (target): 1 HDR, 0 not, -1 not told. */
        int colour(int adapterLow, int adapterHigh, int target) {
            header(GET_ADVANCED_COLOR_INFO_2, COLOR_INFO_2_SIZE, adapterLow, adapterHigh, target);
            if (deviceInfo.invokeInt(new Object[] {request}) == 0) return request.getInt(32) == COLOR_MODE_HDR ? 1 : 0;
            header(GET_ADVANCED_COLOR_INFO, COLOR_INFO_SIZE, adapterLow, adapterHigh, target);
            if (deviceInfo.invokeInt(new Object[] {request}) != 0) return -1;
            // bit 1: advanced colour on; bit 2: only wide colour forced on an SDR screen
            int bits = request.getInt(20);
            return (bits & 2) != 0 && (bits & 4) == 0 ? 1 : 0;
        }

        /** DISPLAYCONFIG_DEVICE_INFO_HEADER: type, size, adapter (LUID low and high part), id. */
        void header(int type, int size, int adapterLow, int adapterHigh, int id) {
            request.clear();
            request.setInt(0, type);
            request.setInt(4, size);
            request.setInt(8, adapterLow);
            request.setInt(12, adapterHigh);
            request.setInt(16, id);
        }
    }
}
