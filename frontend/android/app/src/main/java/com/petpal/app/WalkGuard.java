package com.petpal.app;

import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.location.LocationListenerCompat;
import com.capgo.capacitor_background_geolocation.BackgroundGeolocationService;

/**
 * Stops the location when a walk is over and PetPal is closed, so that the phone
 * does not look for its place all day. It only listens to the locations that the
 * walk asks for anyway. The walk itself is worked out from the location log when
 * PetPal is opened again. While PetPal is open, walkTracker.js ends the walk
 * first: its rules are the same, with a shorter wait at home.
 */
final class WalkGuard implements LocationListenerCompat, Runnable {

    private static final float PRECISE_M = 50;
    private static final float LEFT_M = 80;
    private static final float HOME_M = 40;
    private static final long HOME_MS = 5 * 60_000;
    private static final long STILL_MS = 60 * 60_000;
    private static final long CHECK_MS = 60_000;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static WalkGuard current;

    private final Context context;
    private final LocationManager locations;
    private boolean listening;
    private Location home;
    private int farFixes;
    private Long homeSince;
    private Location stillAt;
    private long stillSince = SystemClock.elapsedRealtime();

    private WalkGuard(Context context, Location home) {
        this.context = context;
        this.home = home;
        locations = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
    }

    /** Where the walk started, or null when it starts now. */
    static void start(Context context, Location home) {
        MAIN.post(() -> {
            if (current != null) current.end();
            current = new WalkGuard(context.getApplicationContext(), home);
            current.run();
        });
    }

    static void release() {
        MAIN.post(() -> {
            if (current != null) current.end();
        });
    }

    @Override
    public void run() {
        long now = SystemClock.elapsedRealtime();
        if ((homeSince != null && now - homeSince >= HOME_MS) || now - stillSince >= STILL_MS) {
            context.stopService(new Intent(context, BackgroundGeolocationService.class));
            end();
            return;
        }
        if (!listening) listen();
        MAIN.postDelayed(this, CHECK_MS);
    }

    private void listen() {
        try {
            locations.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 0, 0, this, Looper.getMainLooper());
            listening = true;
        } catch (SecurityException | IllegalArgumentException error) {
            // The person has not answered the permission question yet. The next check tries again.
        }
    }

    private void end() {
        MAIN.removeCallbacks(this);
        if (listening) locations.removeUpdates(this);
        current = null;
    }

    @Override
    public void onLocationChanged(Location here) {
        if (!here.hasAccuracy() || here.getAccuracy() > PRECISE_M) return;
        long now = SystemClock.elapsedRealtime();
        if (home == null) home = here;
        if (stillAt == null || stillAt.distanceTo(here) > HOME_M) {
            stillAt = here;
            stillSince = now;
        }
        float away = home.distanceTo(here);
        // Two in a row, like walkTracker.js: one alone can be a GPS jump.
        boolean left = farFixes >= 2;
        if (!left) farFixes = away - here.getAccuracy() > LEFT_M ? farFixes + 1 : 0;
        else if (away - here.getAccuracy() > HOME_M) homeSince = null;
        else if (away <= HOME_M && homeSince == null) homeSince = now;
    }
}
