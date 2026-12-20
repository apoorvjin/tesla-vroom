// Location watching shared by Drive Sync and the convoy map.
// Browsers sometimes report a one-off "denied" or timeout error even while location works
// (for example right after the page loads, or when GPS hiccups). This only reports a real block,
// keeps retrying otherwise, and clears any message as soon as a location arrives.

export async function permissionState() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } // granted | prompt | denied
  catch { return 'unknown'; }
}

export function watchLocation(onFix, onMsg, opts = {}) {
  if (!navigator.geolocation) { onMsg('This browser cannot read location.', 'none'); return { stop() {} }; }
  let id = null, lastFix = 0, retry = 0, stopped = false;
  const start = () => {
    if (stopped) return;
    id = navigator.geolocation.watchPosition((p) => {
      lastFix = Date.now();
      onMsg('', 'ok');
      onFix(p);
    }, async (e) => {
      if (stopped) return;
      // Errors right after a good fix are noise: keep the watch running.
      if (Date.now() - lastFix < 60000) return;
      if (e.code === 1) {
        const st = await permissionState();
        if (st === 'denied') { onMsg('Location is turned off for this site. Allow it in the browser settings, then try again.', 'denied'); return; }
        // Not really blocked (or the browser won't say): ask again in a moment.
        onMsg('Waiting for location permission…', 'wait');
        restart(3000);
      } else {
        onMsg('Looking for GPS signal…', 'wait');
        if (e.code === 3) restart(1000);
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: opts.timeout || 20000 });
  };
  const restart = (ms) => {
    if (id != null) navigator.geolocation.clearWatch(id);
    id = null;
    clearTimeout(retry);
    retry = setTimeout(start, ms);
  };
  start();
  return { stop() { stopped = true; clearTimeout(retry); if (id != null) navigator.geolocation.clearWatch(id); id = null; } };
}
