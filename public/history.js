// Saved room messages (typed messages and bubbles, last 24 hours) in the Supabase database.
// Optional: if the table hasn't been set up (supabase/setup.sql), everything here quietly does nothing.

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const base = (SUPABASE_URL || '').replace(/\/$/, '') + '/rest/v1';
const headers = { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
let available = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

export async function loadHistory(room) {
  if (!available) return [];
  try {
    const r = await fetch(base + '/rpc/vroom_history', { method: 'POST', headers, body: JSON.stringify({ p_room: room }) });
    if (r.status === 404) { available = false; return []; }
    if (!r.ok) return [];
    const rows = await r.json();
    return Array.isArray(rows) ? rows.map((x) => ({ id: x.id, from: x.sender, name: x.name, ts: Number(x.ts), kind: x.kind, text: x.text })) : [];
  } catch { return []; }
}

export function saveMessage(room, m) {
  if (!available || (m.kind !== 'text' && m.kind !== 'bubble')) return;
  fetch(base + '/vroom_messages', {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify({ id: m.id, room, sender: m.from, name: m.name, ts: m.ts, kind: m.kind, text: m.text }),
  }).then((r) => { if (r.status === 404) available = false; }).catch(() => {});
}
