# Unggah otomatis Instagram @nyuratyuk

Repo ini hanya berisi **mesin pengunggah**. Jadwal, caption, gambar, dan video disimpan dan dikelola di **Studio Nyurat Yuk → tab Sosmed**, yang hanya bisa dibuka setelah login admin. Repo ini tidak menyimpan dan tidak menampilkan konten apa pun.

- **Actions → Publish** jalan dua kali per jam. Setiap kali jalan, ia bertanya ke Studio posting mana yang sudah waktunya. Studio menjawab dengan tautan media bertanda tangan (berlaku 2 jam). Postingan diunggah ke Instagram, lalu hasilnya dilaporkan balik dan tampil di Studio.
- Postingan yang terlambat lebih dari 6 jam ditandai *Dilewati* di Studio dan tidak diunggah telat. Klik **Coba lagi** atau ubah jamnya di Studio untuk menjadwalkan ulang.
- Log Actions hanya mencatat jumlah dan jam posting, tanpa judul atau caption.

## Secret dan variabel

- `STUDIO_TOKEN`: diambil dari Studio → Sosmed → **Token poster** → Salin.
- `IG_ACCESS`: system-user token dari konfigurasi "Instagram API (unified login)". Token ini tidak kedaluwarsa.
- `IG_USER_ID`: ID akun Instagram profesional.
- Variabel `GRAPH_HOST` = `https://graph.facebook.com`.
- Variabel `PUBLISH_ENABLED` = `true`. Selama variabel ini belum ada, jadwal hanya latihan dan tidak mengunggah apa pun.
- Opsional, variabel `STUDIO_URL`. Bawaannya `https://studio.nyuratyuk.com`.

Cek token Instagram kapan saja lewat Actions → Check token.

## Menambah atau mengubah konten

Ada dua cara:

1. **Sedikit perubahan** (caption, jam, tahan, coba lagi): langsung di Studio → Sosmed.
2. **Konten baru dari folder marketing:**
   1. Jalankan `python _shared/schedule.py && python _shared/build_autopost.py`.
   2. Di Studio → Sosmed, klik **Impor folder** dan pilih `marketing/_autopost_plain`.
   3. Hanya file yang berubah yang diunggah. Perubahan yang dibuat di Studio dan riwayat posting tetap dipertahankan.

## Kalau ada yang gagal

Studio → Sosmed → filter **Perlu dicek** menampilkan posting yang gagal beserta alasannya. Setelah masalahnya beres, klik **Coba lagi**: posting itu akan diunggah pada pengecekan berikutnya, maksimal 30 menit kemudian. Untuk mengunggah saat itu juga, buka Actions → Publish → Run workflow, hapus centang *dry run*, lalu isi `only` dengan nama folder posting itu.
