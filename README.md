# RutinKu — Pelacak Habit Harian & Analisa Mingguan (PWA)

Aplikasi Progressive Web App (PWA) mobile-first bergaya kartu (*HabitNow-style*) untuk membangun kebiasaan harian yang konsisten, dilengkapi analisa mingguan, 4 tema warna, mode gelap, dukungan offline penuh, dan sinkronisasi **Supabase offline-first**.

## Fitur Utama

- **Tab Hari Ini**:
  - Strip **7 kapsul tanggal** interaktif (dengan navigasi mingguan & tombol lompat ke Hari Ini).
  - **Kartu habit ikon warna** dengan tag waktu/kategori, target hitungan, dan streak aktif.
  - **Ceklis lingkaran** animatif (serta cincin progres untuk habit bertarget hitungan).
  - **Pengubahan cepat 1-klik** (ketuk kartu atau tombol edit untuk ubah status Selesai/Lewati/Belum, hitungan, jadwal, warna, dan ikon secara instan).
  - **Tombol Urungkan 5 detik** (toast mengambang dengan bilah hitung mundur 5 detik).
- **Tab Habit**:
  - **7 pil tanggal squircle interaktif** per habit untuk menandai/membatalkan kebiasaan 7 hari terakhir dalam 1 ketukan.
  - Indikator **streak aktif** dan **persentase konsistensi** secara langsung, plus filter kategori.
- **Tab Analisa Mingguan**:
  - **3 kartu KPI** (Tingkat Penyelesaian, Total Selesai, Streak Terbaik) dengan perbandingan minggu lalu.
  - **Grafik 7 hari ber-floating tooltip** yang merespons ketukan/hover.
  - **Wawasan otomatis** dalam Bahasa Indonesia berdasarkan data progres nyata.
  - **Rincian terlipat** (*collapsible accordion*) per habit.
- **Tampilan & PWA**:
  - **Bottom Navigation Bar** mobile-first + tombol aksi mengambang (`+`).
  - **4 Tema Warna** (*Zamrud*, *Samudra*, *Senja*, *Beri*) + **Mode Gelap** (*Terang*, *Gelap*, *Sistem*).
  - Lengkap dengan `manifest.webmanifest`, ikon PWA (192, 512, maskable, apple-touch-icon), dan `sw.js` untuk penggunaan offline.
- **Integrasi Supabase Offline-First**:
  - Semua perubahan langsung tersimpan di perangkat lokal dengan antrean sinkronisasi (*outbox*) dan resolusi konflik *Last-Write-Wins* saat kembali online.

## Menyiapkan Sinkronisasi Supabase

1. Buat proyek baru di [Supabase](https://supabase.com/).
2. Buka **SQL Editor** dan jalankan seluruh isi berkas [`supabase/schema.sql`](./supabase/schema.sql).
3. Di aplikasi **RutinKu**, buka tab **Setelan → Sinkronisasi Supabase**, lalu masukkan **Supabase Project URL** dan **Anon Key** milikmu.
4. Daftar atau masuk menggunakan email & kata sandi untuk mulai menyinkronkan data habit lintas perangkat secara otomatis.

## Menjalankan Secara Lokal

Cukup jalankan server statis apa pun dari direktori proyek:

```bash
python3 -m http.server 8080
```

Lalu buka `http://localhost:8080`.
