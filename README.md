# Warkop99 — Website Pemesanan

anggota kelompok caknyo mahir:
1. Arsha Athallah Putra Satya 
2. Muhammad Faiz Luthfi
3. Muhammad Rafif Azka

## Kebutuhan

- Node.js 20.19+ (atau 22.12+)
- Python 3.10+
- PostgreSQL

## Menjalankan backend

1. Buat database `warkop99` di PostgreSQL.
2. Salin `backend/.env.example` menjadi `backend/.env`, lalu isi `SECRET_KEY` dan password database.
3. Jalankan:

```
pip install -r backend/requirements.txt
python backend/seed.py
python backend/app.py
```

`seed.py` membuat tabel, menu contoh, dan akun demo untuk pengembangan:
customer `customer` / `customer123` dan pegawai `pegawai` / `pegawai123`.
**Ganti password atau hapus akun demo sebelum website dipakai sungguhan.**

Setiap kali mengambil versi baru dengan `git pull`, jalankan lagi `python backend/seed.py` untuk
memperbarui struktur tabel. Data yang sudah ada tidak dihapus.

## Menjalankan frontend

```
npm install
npm run dev
```

Buka http://localhost:5173. Untuk melihat tampilan tanpa backend, salin `.env.example` menjadi `.env`
dan isi `VITE_USE_MOCK=true` (data hanya tersimpan di browser).

## Laporan harian

Pegawai membuka laporan dari kartu **Pendapatan Selesai** di dashboard (`/pegawai/laporan`). Hari dihitung
dalam WIB berdasarkan waktu pesanan dibuat, dan pendapatan hanya dari pesanan yang selesai dan lunas.

## Pengujian

Siapkan database terpisah yang namanya mengandung `test`. **Isinya dihapus setiap pengujian.**

```
pip install -r backend/requirements-dev.txt
```

PowerShell:

```
$env:TEST_DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/warkop99_test"
python -m pytest backend/tests
```
