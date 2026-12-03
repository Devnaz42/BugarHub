
import { createClient } from "@supabase/supabase-js";

// Mengambil konfigurasi dari file .env.local
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Memastikan konfigurasi tersedia
if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Konfigurasi Supabase tidak ditemukan. Periksa file .env.local"
  );
}

// Membuat koneksi Supabase
export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey
);
