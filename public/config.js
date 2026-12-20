// Supabase project used by car-to-car rooms (Realtime broadcast + presence, and the optional
// saved-messages table from supabase/setup.sql).
// Both values are public by design: the publishable key only allows what the project permits.
// Find them in Supabase: Project Settings → API Keys.
export const SUPABASE_URL = 'https://kjunqllwyufrsxjlzdis.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_KmajrB2Kbu3PWkSx_6TW1w_YserGmh4';

// Servers that help two cars find a direct route for live voice.
// STUN is free and works on most Wi-Fi and many mobile networks. Some mobile networks need a
// TURN relay; to add one, append an entry like:
//   { urls: 'turn:YOUR_TURN_HOST:443?transport=tcp', username: 'USER', credential: 'PASSWORD' }
// (Note: anything here is visible to visitors, so use a TURN service with its own usage limits.)
export const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];
