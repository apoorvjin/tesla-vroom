// Supabase project used by car-to-car rooms (Realtime broadcast + presence; no database tables).
// Both values are public by design: the "anon" key only allows what the project permits,
// and rooms only use Realtime channels. Find them in Supabase: Project Settings → API.
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
