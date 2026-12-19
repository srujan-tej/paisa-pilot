import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// Prefer the new publishable key; fall back to the legacy anon key. Both are safe for browsers *with RLS*.
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const isSupabaseConfigured = Boolean(url && key && /^https?:\/\//.test(url));

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
  if (!client) {
    if (/service_role|sb_secret_/i.test(key!)) {
      // Refuse to run with a secret key in the browser.
      throw new Error('A secret/service-role key was provided to the frontend. Use the publishable (anon) key instead.');
    }
    client = createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'paisa-pilot-auth' },
    });
  }
  return client;
}
