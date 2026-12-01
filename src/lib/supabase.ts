import { createClient } from '@supabase/supabase-js';

// The publishable key is safe in the browser: all data is protected by row-level security (see supabase/schema.sql).
const url = (import.meta.env.VITE_SUPABASE_URL as string) || 'https://mylenxamnsbxlvdygqsl.supabase.co';
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || 'sb_publishable_nUZ5aYTIjjTo_Z1f-QgedQ_Yw0B0tsZ';

export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });

export const TEAM_DOMAIN = 'enchant.digital';
