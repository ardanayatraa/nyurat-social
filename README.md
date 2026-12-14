# Unggah otomatis Instagram @nyuratyuk

Repo ini mengunggah carousel dan reel sesuai jadwal (jam WITA) tanpa perlu dibuka. **Isinya terkunci:** jadwal, caption, gambar, dan video disimpan terenkripsi di `vault/` (AES-256, kunci dari password). Repo dan GitHub Pages yang publik tidak menampilkan apa pun sebelum diunggah.

- **Lihat jadwal:** https://ardanayatraa.github.io/nyurat-social/jadwal.html, lalu masukkan password. Isinya daftar unggahan per bulan, status (akan datang / sudah tayang / terlewat), gambar kecil, dan caption.
- **Actions → Publish** jalan dua kali per jam. Kalau ada post yang sudah waktunya, berkasnya dibuka ke alamat acak di GitHub Pages supaya Instagram bisa mengambilnya, lalu diunggah dan dicatat di `state/posted.json`. Post yang terlambat lebih dari 6 jam dilewati, tidak diunggah telat.
- **Actions → Pages** memasang halaman publik (tanpa media) setiap kali `main` berubah.
- Secret yang dipakai: `VAULT_PASSWORD` (password yang sama dengan halaman jadwal), `IG_ACCESS`, `IG_USER_ID`.

Isi vault dibuat dari `marketing/` dengan `python _shared/schedule.py && VAULT_PASSWORD=… python _shared/build_autopost.py`. Berkas polosnya ada di `marketing/_autopost_plain/`, di luar repo ini. Jangan taruh berkas polos di sini.

## Status (15 Des 2026)

Sudah aktif: secret `IG_ACCESS` (system-user token dari konfigurasi "Instagram API (unified login)", tidak kedaluwarsa), `IG_USER_ID`, variabel `GRAPH_HOST` = `https://graph.facebook.com`, `PUBLISH_ENABLED` = `true`. Workflow *Refresh Instagram token* dimatikan karena token ini tidak perlu diperpanjang. Cek token kapan saja: Actions → Check token.

## Yang harus dilakukan pemilik akun (sekali saja)

1. **Akun Instagram profesional.** Di Instagram: Pengaturan → Jenis akun → ubah ke Kreator atau Bisnis (gratis).
2. **Aplikasi Meta.** Di developers.facebook.com: buat aplikasi tipe Business, lalu tambahkan produk **Instagram → API setup with Instagram login**.
   - Tambahkan akun @nyuratyuk.
   - Buat token dengan izin `instagram_business_basic` dan `instagram_business_content_publish`.
   - Tukar token itu menjadi token jangka panjang (60 hari).
3. **Secret repo.** Di repo ini: Settings → Secrets and variables → Actions → New repository secret.
   - `IG_ACCESS_TOKEN`: token jangka panjang dari langkah 2.
   - `IG_USER_ID`: buka `https://graph.instagram.com/v23.0/me?fields=user_id,username&access_token=TOKEN` di browser sendiri, lalu salin `user_id`.
   - Opsional, `GH_ADMIN_TOKEN`: fine-grained token GitHub khusus repo ini dengan izin "Secrets: Read and write". Tanpa ini, token Instagram harus diperpanjang manual sebelum 60 hari.
4. **Pages.** Settings → Pages → Source: GitHub Actions.
5. **Uji.** Actions → Publish → Run workflow, biarkan *dry run* tercentang. Hasilnya menampilkan post yang akan diunggah.
6. **Nyalakan.** Settings → Secrets and variables → Actions → Variables → `PUBLISH_ENABLED` = `true`. Sebelum variabel ini ada, jadwal hanya latihan dan tidak mengunggah apa pun.

Login Facebook (token dari halaman Facebook yang terhubung) juga bisa dipakai. Isi variabel `GRAPH_HOST` = `https://graph.facebook.com`; perpanjangan token otomatis hanya untuk login Instagram.

## Kalau ada yang gagal

Buka Actions → Publish → run yang merah. Pesannya menyebut post dan alasannya. Untuk mengulang satu post: Run workflow, hapus centang *dry run*, lalu isi `at` dengan nilai `at` post itu dari `schedule.json`.
