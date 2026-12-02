package tech.devline.omnicast.tools;

import java.lang.reflect.InvocationTargetException;

// Run through an authorized ADB shell. Android checks the caller's REMOVE_TASKS permission.
public final class RecentApps {
    public static void main(String[] args) {
        try {
            Class<?> manager;
            Class<?> service;
            try {
                manager = Class.forName("android.app.ActivityTaskManager");
                service = Class.forName("android.app.IActivityTaskManager");
            } catch (ClassNotFoundException legacyAndroid) {
                manager = Class.forName("android.app.ActivityManager");
                service = Class.forName("android.app.IActivityManager");
            }
            Object binder = manager.getMethod("getService").invoke(null);
            service.getMethod("removeAllVisibleRecentTasks").invoke(binder);
            System.out.println("OMNICAST_RECENTS_CLEARED");
            System.exit(0);
        } catch (ReflectiveOperationException | LinkageError error) {
            Throwable cause = error instanceof InvocationTargetException ? error.getCause() : error;
            System.err.println(cause instanceof SecurityException
                    ? "Android denied permission to clear recent apps on this phone."
                    : "This Android version does not expose Clear all through ADB.");
            System.exit(1);
        }
    }
}
