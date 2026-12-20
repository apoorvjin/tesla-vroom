// Location watching shared by Drive Sync and the convoy map.
// Browsers sometimes report a one-off "denied" or timeout error even while location works
// (for example right after the page loads, or when GPS hiccups). This only reports a real block,
// keeps retrying otherwise, and clears any message as soon as a location arrives.

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const BLOCKED = IOS
  ? 'Location is blocked. On iPhone: Settings → Privacy & Security → Location Services → turn it on, then Safari Websites → While Using the App. Also check aA → Website Settings → Location → Allow. Then tap again.'
  : 'Location is blocked for this site. Allow it in the browser\'s site settings (the icon next to the address), then tap again.';

export async function permissionState() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } // granted | prompt | denied
  catch { return 'unknown'; }
}

export function watchLocation(onFix, onMsg, opts = {}) {
  if (!navigator.geolocation) { onMsg('This browser cannot read location.', 'none'); return { stop() {} }; }
  let id = null, lastFix = 0, retry = 0, stopped = false, denials = 0;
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
        // Denied. Some browsers (iPhone Safari) say "denied" without asking again unless the
        // user taps, and their permission check isn't reliable, so retry once, then stop and
        // tell the user what to do.
        if (!denials++ && (await permissionState()) !== 'denied') { onMsg('Waiting for location permission…', 'wait'); restart(1500); return; }
        onMsg(BLOCKED, 'denied');
        stop();
        return;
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
  function stop() { stopped = true; clearTimeout(retry); if (id != null) navigator.geolocation.clearWatch(id); id = null; }
  start();
  return { stop };
}
