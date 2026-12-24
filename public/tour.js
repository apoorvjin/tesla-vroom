// First-visit tour: a few steps that point at each part of the app. Replay it from the "?" button.

const STEPS = [
  { view: 'drive', target: '.ri[data-view=drive]', title: 'Drive Sync', text: 'Tap Start and the engine sound follows your real speed: louder and higher revs as you speed up. Allow location when asked.' },
  { view: 'rev', target: '.ri[data-view=rev]', title: 'Rev Pad', text: 'Parked? Use it like a pedal: touch low for a blip, slide up to floor it.' },
  { view: 'dash', target: '.ri[data-view=dash]', title: 'Dash', text: 'Your home screen for the road: clock, weather, speed and trip, directions, and shortcuts to maps and music. Tap Edit to choose your own.' },
  { view: 'sounds', target: '.ri[data-view=sounds]', title: 'Engine sounds', text: 'Tap a sound to hear it. The one you tap last becomes the engine for Drive Sync and the Rev Pad.' },
  { view: 'rooms', target: '.ri[data-view=rooms]', title: 'Car-to-car rooms', text: 'Create a room and share the QR code. Chat with bubbles, hold to talk and honk.' },
  { view: 'map', target: '.ri[data-view=map]', title: 'Convoy map', text: 'Turn on Share my location to see everyone in your room on a live map, with speed and distance to the leader.' },
  { view: null, target: '#volume', title: 'Volume and stop', text: 'Set the engine volume here. Stop all silences everything at once.' },
];

let i = 0, el = null, show = null;

function place() {
  const s = STEPS[i];
  const t = document.querySelector(s.target);
  const spot = el.querySelector('.spot'), card = el.querySelector('.tcard');
  const r = t ? t.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const pad = 8;
  Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  card.querySelector('h3').textContent = s.title;
  card.querySelector('p').textContent = s.text;
  card.querySelector('.step').textContent = `${i + 1} of ${STEPS.length}`;
  card.querySelector('.back').hidden = i === 0;
  card.querySelector('.next').textContent = i === STEPS.length - 1 ? 'Done' : 'Next';
  // Put the card beside the target, kept on screen.
  const cw = Math.min(420, innerWidth - 32), ch = card.offsetHeight || 220;
  let x = r.right + 24, y = r.top;
  if (x + cw > innerWidth - 16) { x = Math.max(16, Math.min(innerWidth - cw - 16, r.left)); y = r.bottom + 20; }
  if (y + ch > innerHeight - 16) y = Math.max(16, r.top - ch - 20);
  Object.assign(card.style, { left: x + 'px', top: y + 'px', width: cw + 'px' });
}
function go(n) {
  i = n;
  if (i >= STEPS.length) return end();
  if (STEPS[i].view) show(STEPS[i].view);
  requestAnimationFrame(place);
}
function end() {
  el?.remove();
  el = null;
  try { localStorage.setItem('vroom:toured', '1'); } catch {}
}
export function startTour() {
  if (el) return;
  el = document.createElement('div');
  el.className = 'tour';
  el.innerHTML = `<div class="spot"></div><div class="tcard" role="dialog" aria-label="Tour">
    <div class="step muted"></div><h3></h3><p></p>
    <div class="trow"><button class="btn quiet skip">Skip</button><span></span><button class="btn back">Back</button><button class="btn primary next">Next</button></div></div>`;
  document.body.appendChild(el);
  el.querySelector('.skip').onclick = end;
  el.querySelector('.back').onclick = () => go(i - 1);
  el.querySelector('.next').onclick = () => go(i + 1);
  go(0);
}
export function initTour(showView) {
  show = showView;
  document.getElementById('help').addEventListener('click', startTour);
  addEventListener('resize', () => el && place());
  let seen = '1';
  try { seen = localStorage.getItem('vroom:toured'); } catch {}
  if (!seen && !new URLSearchParams(location.search).get('room')) setTimeout(startTour, 600);
}
