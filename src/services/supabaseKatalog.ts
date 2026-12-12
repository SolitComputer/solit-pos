import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Koneksi ke Supabase KATALOG (SolitComputers / solit03.com). SERVER-ONLY.
// Lazy init: client dibuat saat dipakai (runtime), bukan saat build —
// biar `next build` nggak gagal walau env katalog belum diisi.
let _client: SupabaseClient | null = null;

export function getKatalogClient(): SupabaseClient {
  if (_client) return _client;
  const url = process.env.KATALOG_SUPABASE_URL;
  const serviceKey = process.env.KATALOG_SUPABASE_SERVICE_KEY;
  if (!url || !serviceKey) {
    throw new Error("[katalog] KATALOG_SUPABASE_URL / KATALOG_SUPABASE_SERVICE_KEY belum diset di .env");
  }
  _client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _client;
}