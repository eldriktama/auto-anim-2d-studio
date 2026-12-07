# Review Teknis AutoAnim 2D Studio

## Perubahan audit terbaru

- OpenRouter menjadi provider utama dan Gemini menjadi fallback; respons yang kosong, gagal HTTP, JSON rusak, atau storyboard yang tidak lolos validasi memicu fallback jika Gemini API key tersedia.
- Koordinat keyframe AI dinormalisasi baik ketika model mengirim koordinat kanvas (piksel) maupun koordinat ternormalisasi (0–1).
- Adegan dengan satu keyframe diberi gerak masuk, aksi, dan settle; adegan dengan dua keyframe mendapat keyframe interpolasi.
- Keyframe dengan posisi/zoom ekstrem dibatasi agar aktor tidak hilang di luar kanvas atau membuat kamera terlalu dekat.
- Jumlah scene dan panjang keluaran AI dibatasi lebih realistis untuk mengurangi respons terpotong pada model gratis.
- Canvas engine dibuat lebih tahan terhadap proyek lama atau data scene yang tidak lengkap: warna latar, zoom kamera, aktor, keyframe, dan naskah memiliki nilai pengaman.
- Properti visual sekarang memilih simbol berdasarkan nama/label topik (misalnya otak, ponsel, uang, buku, jam, rumah), dan karakter utama mendapat siklus gesture lengan agar tidak terlihat diam.
- README diperbarui agar sesuai dengan provider dan batasan implementasi yang benar.

## Referensi GitHub yang ditinjau

- Motion Canvas: pendekatan scene/timeline untuk animasi programatik.
- PixiJS: renderer 2D untuk konten interaktif.
- Lottie Web: renderer animasi vektor berbasis data.

Ketiganya ditinjau sebagai referensi arsitektur, bukan ditambahkan sebagai dependency. Mengganti engine saat ini secara langsung dengan salah satunya akan menjadi migrasi besar dan berisiko memutus preview, penyimpanan proyek, dan ekspor MP4.

## Hal yang belum boleh diklaim

- Build GitHub Actions yang sukses hanya memvalidasi instalasi dependency dan kompilasi/build produksi.
- Belum ada pengujian end-to-end dari perangkat pengguna untuk API OpenRouter, fallback Gemini, preview, unggah audio, dan ekspor MP4.
- Belum ada visual regression test otomatis atau pengujian browser Android riil.
- Engine saat ini masih procedural Canvas 2D, bukan rig 2D profesional atau animasi frame-by-frame. Peningkatan lanjutan membutuhkan aset karakter/pose yang konsisten atau migrasi engine yang direncanakan terpisah.

## Cara verifikasi

1. Jalankan `npm install` dan `npm run build`.
2. Uji OpenRouter dengan key valid.
3. Uji fallback dengan membuat OpenRouter gagal secara sengaja sementara Gemini key valid.
4. Uji respons JSON tidak valid untuk memastikan fallback dipanggil.
5. Uji preview pada beberapa rasio dan durasi.
6. Unggah VO, musik, dan SFX, lalu uji ekspor MP4 dan pastikan audio terdengar.
7. Ulangi pada Chrome Android HTTPS karena dukungan WebCodecs/codec berbeda antar perangkat.
