// Location watching shared by Drive Sync and the convoy map.
// iPhone Safari sometimes reports "denied" even when the site is allowed (for example a request
// that wasn't started by a tap, or after switching apps). So a denial is only treated as final
// when the browser's permission check says "denied". Otherwise we pause and offer Try again:
// a tap lets Safari answer properly.

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const BLOCKED = IOS
  ? 'Your iPhone is blocking location for Safari. Open Settings → Privacy & Security → Location Services: turn it on, then tap Safari Websites and pick While Using the App (not Never). Also check Settings → Screen Time → Content & Privacy Restrictions → Location Services. Then come back and tap Try again.'
  : 'Location is blocked for this site. Allow it in the browser\'s site settings (the icon next to the address), then tap Try again.';
const PAUSED = 'Location paused. Tap Try again.';

export async function permissionState() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } // granted | prompt | denied
  catch { return 'unknown'; }
}

// onMsg(text, state, detail): state is ok | wait | retry | denied | none.
export function watchLocation(onFix, onMsg, opts = {}) {
  if (!navigator.geolocation) { onMsg('This browser cannot read location.', 'none', ''); return { stop() {}, retry() {} }; }
  const o = { enableHighAccuracy: true, maximumAge: 0, timeout: opts.timeout || 20000 };
  let id = null, lastFix = 0, stopped = false, timer = 0, tapped = false;
  const good = (p) => { lastFix = Date.now(); onMsg('', 'ok', ''); onFix(p); };
  const bad = async (e) => {
    if (stopped) return;
    const detail = `Code ${e.code}${e.message ? ': ' + e.message : ''}`;
    // Errors right after a good fix are noise: keep the watch running.
    if (Date.now() - lastFix < 60000) return;
    if (e.code === 1) {
      clear();
      // Denied even though the request came from a tap: the phone's own settings block it.
      const blocked = tapped || (await permissionState()) === 'denied';
      onMsg(blocked ? BLOCKED : PAUSED, blocked ? 'denied' : 'retry', detail);
      return;
    }
    onMsg('Looking for GPS signal…', 'wait', detail);
    if (e.code === 3) { clear(); timer = setTimeout(start, 1000); }
  };
  function start() { if (!stopped && id == null) id = navigator.geolocation.watchPosition(good, bad, o); }
  function clear() { clearTimeout(timer); if (id != null) navigator.geolocation.clearWatch(id); id = null; }
  start();
  return {
    stop() { stopped = true; clear(); },
    // Call from a tap: ask once directly (Safari answers a tap), then keep watching.
    retry() {
      stopped = false;
      tapped = true;
      clear();
      onMsg('Finding your location…', 'wait', '');
      navigator.geolocation.getCurrentPosition((p) => { good(p); start(); }, bad, o);
    },
  };
}
