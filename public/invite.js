// Invite sheet: a big QR code for the room link, so passengers (or the driver's phone)
// can join by scanning instead of typing. A phone in the room also works as the car's
// microphone if the car's browser doesn't allow one.

const $ = (id) => document.getElementById(id);
let qrP = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  if (!qrP) qrP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/vendor/qrcode.js';
    s.onload = res; s.onerror = () => { qrP = null; rej(); };
    document.head.appendChild(s);
  });
  return qrP;
}
// Draw the QR code as an SVG of dark squares on white (scanners need the light quiet zone).
function qrSvg(text) {
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), pad = 3, size = n + pad * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for the room link"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}

export async function openInvite(code, link) {
  $('inviteCode').textContent = code;
  $('inviteLink').textContent = link;
  $('invite').hidden = false;
  try { await loadQr(); $('qr').innerHTML = qrSvg(link); }
  catch { $('qr').textContent = 'QR code unavailable offline. Share the code instead.'; }
  $('copyInvite').onclick = async () => {
    try { await navigator.clipboard.writeText(link); $('copyInvite').textContent = 'Copied'; }
    catch { $('copyInvite').textContent = 'Copy failed: use the code'; }
    setTimeout(() => ($('copyInvite').textContent = 'Copy link'), 2000);
  };
}
export function initInvite() {
  const close = () => ($('invite').hidden = true);
  $('closeInvite').addEventListener('click', close);
  $('invite').addEventListener('click', (e) => { if (e.target.id === 'invite') close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
