import { createClient } from "@supabase/supabase-js";

// Koneksi ke Supabase KATALOG (project SolitComputers / solit03.com).
// SERVER-ONLY — jangan pernah di-import dari komponen client; service key rahasia.
const url = process.env.KATALOG_SUPABASE_URL;
const serviceKey = process.env.KATALOG_SUPABASE_SERVICE_KEY;

if (!url || !serviceKey) {
  console.warn("[katalog] KATALOG_SUPABASE_URL / KATALOG_SUPABASE_SERVICE_KEY belum diset di .env");
}

export const supabaseKatalog = createClient(url ?? "", serviceKey ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});