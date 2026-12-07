# AutoAnim 2D Studio

Studio animasi 2D berbasis browser dengan generator storyboard AI, editor naskah, preview animasi, timeline audio, dan ekspor MP4 lokal.

## Generator AI

- **OpenRouter** adalah provider utama. Model default: `openrouter/free`.
- **Google Gemini** adalah provider cadangan otomatis. Jika OpenRouter gagal, mengembalikan JSON tidak valid, atau storyboard-nya tidak lolos validasi, aplikasi mencoba Gemini.
- Gemini hanya dipanggil jika API key cadangan sudah diisi. Jika hanya satu provider dikonfigurasi, aplikasi menampilkan error provider tersebut tanpa berpura-pura memakai cadangan.
- API key disimpan pada localStorage browser perangkat ini. Jangan gunakan key bernilai tinggi pada aplikasi publik; key frontend dapat dilihat oleh pengguna perangkat.

## Fitur

- Durasi preset 15, 30, 60, 90, 120 detik dan custom 5–300 detik.
- Alur cerita dengan hook 0–3 detik, curiosity gap, eskalasi, payoff, dan CTA follow/komentar yang kontekstual.
- Storyboard multi-scene dengan karakter konsisten, properti topik-spesifik, keyframe, gerak kamera, latar, dan cue suara.
- Normalisasi koordinat AI untuk format piksel maupun koordinat ternormalisasi, validasi data adegan, dan gerak minimum jika AI hanya mengirim satu atau dua keyframe.
- Naskah lengkap dapat diedit, disalin, diunduh sebagai TXT, dan diekspor sebagai SRT.
- Upload VO, musik, dan SFX; atur posisi mulai dan volume masing-masing trek.
- Preview animasi kanvas dan playback trek audio.
- Proyek dan file audio disimpan di IndexedDB.
- Render MP4 lokal dengan H.264 + AAC menggunakan WebCodecs, OffscreenCanvas, dan OfflineAudioContext.

## Alur kerja

1. Buka konfigurasi API dan masukkan OpenRouter API key. Masukkan Gemini API key sebagai cadangan.
2. Masukkan topik, rasio, dan durasi, lalu buat storyboard.
3. Periksa dan edit naskah. Unduh TXT/SRT bila diperlukan.
4. Buat voice-over di layanan pilihan Anda, lalu unggah file audio VO. Tambahkan musik dan SFX jika diperlukan.
5. Preview animasi dan audio.
6. Render MP4. Pastikan browser mendukung codec yang dibutuhkan dan tab aplikasi tetap terbuka sampai render selesai.

## Teknologi & referensi

- [Motion Canvas](https://github.com/motion-canvas/motion-canvas) — referensi pendekatan animasi berbasis timeline dan scene.
- [PixiJS](https://github.com/pixijs/pixijs) — referensi renderer 2D untuk konten interaktif.
- [Lottie Web](https://github.com/airbnb/lottie-web) — referensi format dan renderer animasi vektor.
- Implementasi saat ini tetap memakai Canvas 2D + WebCodecs agar ringan dan tidak membutuhkan runtime renderer eksternal tambahan. Referensi tersebut bukan dependency yang sudah dipasang.

## Batasan teknis yang perlu diketahui

- Hasil visual saat ini adalah animasi vektor prosedural dari Canvas 2D, bukan animasi frame-by-frame atau rig profesional. Kualitas karakter, properti, dan komposisi tetap bergantung pada struktur storyboard yang dihasilkan AI.
- Properti menggunakan simbol visual topik-spesifik sederhana; ini bukan library ilustrasi komersial atau generator gambar.
- Render membutuhkan browser HTTPS yang mendukung WebCodecs H.264, AudioEncoder AAC, OffscreenCanvas, dan OfflineAudioContext. Chrome Android terbaru atau desktop Chrome/Edge paling disarankan.
- Resolusi ekspor saat ini 720p: portrait 720×1280 atau landscape 1280×720.
- Maksimum durasi render 300 detik untuk mengurangi risiko kehabisan memori pada perangkat mobile.
- API key di frontend tidak dapat dirahasiakan. Untuk penggunaan publik multi-pengguna, pindahkan panggilan API ke backend proxy yang memiliki autentikasi dan pembatasan penggunaan.

## Development

```bash
npm install
npm run dev
npm run build
```

GitHub Pages menggunakan workflow pada `.github/workflows/deploy.yml`.
