import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// These two values are public by design. Row level security limits them to reading.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && anonKey);

export function createPublicClient(): SupabaseClient {
  if (!url || !anonKey) throw new Error("Supabase is not configured");
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
