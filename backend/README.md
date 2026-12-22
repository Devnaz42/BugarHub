# BugarHub Backend (Laravel 12 + Supabase PostgreSQL)

Backend REST API untuk BugarHub yang terhubung ke database **PostgreSQL Supabase**.

## Prasyarat Lokal
- PHP >= 8.2 dengan ekstensi `pdo_pgsql` dan `pgsql` aktif di `php.ini`
- Composer >= 2.x

Verifikasi ekstensi PostgreSQL:
```powershell
php -m | Select-String -Pattern "pdo_pgsql|pgsql"
```

## Setup Awal
1. Masuk ke folder `backend`:
   ```powershell
   cd backend
   ```
2. Install dependensi:
   ```powershell
   composer install
   ```
3. Salin `.env.example` menjadi `.env` (jika belum ada), lalu isi kredensial:
   - `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD` dari **Supabase Dashboard → Project Settings → Database → Connect → Session Pooler (port 5432)**
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`
   - `MIDTRANS_SERVER_KEY`
4. Generate `APP_KEY` (jika belum ada):
   ```powershell
   php artisan key:generate
   ```
5. Jalankan server API lokal:
   ```powershell
   php artisan serve
   ```
6. Uji koneksi API & Database Supabase:
   Buka `http://127.0.0.1:8000/api/health` — pastikan `"status": "ok"`, `"connected": true`, dan `"bugarhub_schema_detected": true`.

> Jangan jalankan `php artisan migrate` ke database Supabase production karena seluruh skema tabel BugarHub sudah dikelola melalui `supabase/migrations/`.
