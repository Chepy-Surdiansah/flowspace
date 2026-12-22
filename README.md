# FlowSpace

Aplikasi manajemen aktivitas dengan peran User dan Admin.
Teknologi: HTML, CSS, TypeScript, Vite, Supabase (Auth + Postgres RLS), Vercel Functions, Nodemailer.

## Fitur
- Daftar akun Gmail dengan verifikasi OTP
- Admin: undangan lewat email (terikat ke alamat tujuan, 7 hari, sekali pakai)
- Ganti password dengan password lama + OTP
- CRUD aktivitas milik sendiri; Admin memantau aktivitas semua pengguna (baca saja)
- Tema terang/gelap, animasi, responsif

## Menjalankan lokal
Salin `.env.example` ke `.env`, lalu `npm install` dan `npm run dev`.
Pengiriman undangan (`/api`) hanya jalan di Vercel atau lewat `npx vercel dev`.

## Setup Supabase
1. SQL Editor: jalankan `supabase/admin-rls.sql`, lalu `supabase/admin-features.sql`.
   Skema dasar (tabel `profiles`, `activities`, `user_settings`) harus sudah ada.
2. Buat App Password Gmail (akun Google, Verifikasi 2 Langkah aktif).
3. Authentication > Emails > SMTP Settings: host `smtp.gmail.com`, port `465`, user = alamat Gmail, password = App Password.
4. Templates **Confirm signup** dan **Magic Link**: tampilkan `{{ .Token }}`, contoh `<p>Kode OTP Anda: <b>{{ .Token }}</b></p>`.
5. Sign In / Providers > Email: aktifkan **Confirm email**.
6. URL Configuration: isi Site URL dengan alamat Vercel.

## Deploy ke Vercel
1. Push ke GitHub (`.env` tidak ikut), lalu Import di vercel.com. Preset Vite, output `dist`.
2. Environment Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `APP_URL` (contoh `https://flowspace-anda.vercel.app`).
3. Deploy. Jika `APP_URL` baru diketahui setelah deploy pertama, isi lalu Redeploy.

## Batasan keamanan
- OTP ganti password diperiksa oleh aplikasi; pemegang sesi login yang valid masih bisa memanggil API Supabase langsung.
- Pembatasan `@gmail.com` saat daftar hanya di sisi browser.
- Gmail SMTP punya batas kirim harian; cocok untuk proyek kecil.
