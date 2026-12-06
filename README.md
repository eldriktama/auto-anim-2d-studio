# AutoAnim 2D Studio — Gemini Edition

AutoAnim 2D Studio adalah studio animasi 2D berbasis browser dengan alur kerja hybrid online/offline. Proyek ini berdiri sendiri dan tidak bergantung pada proyek atau merek lain.

## Fitur revisi

- **Google Gemini API** untuk AI Director/storyboard. Integrasi menggunakan Gemini Interactions API (`/v1beta/interactions`) dan model default `gemini-3.8-flash` sesuai quickstart resmi Google. Tidak ada lagi endpoint OpenAI atau model GPT di alur generasi.
- **Durasi video**: preset 15, 30, 60, 90, 120 detik dan custom 5–300 detik.
- **Storyboard multi-scene**: hook awal, konteks, konflik/pertanyaan, eskalasi, payoff, dan CTA follow + komentar yang kontekstual terhadap topik.
- **Naskah VO/subtitle lengkap**: tersedia setelah storyboard, dapat diedit, disalin, diunduh sebagai TXT, dan diekspor sebagai SRT.
- **Voice-over manual**: unggah audio sendiri (MP3/WAV dan format audio lain yang didukung browser). Aplikasi ini tidak membuat TTS otomatis.
- **Sound effect**: SFX sederhana dibuat secara lokal dari cue tiap adegan; pengguna juga dapat mengunggah SFX sendiri.
- **Background music**: unggah musik sendiri, atur volume dan posisi mulai.
- **Audio timeline**: trek VO, musik, dan SFX memiliki pengaturan posisi mulai dan volume terpisah.
- **Preview**: preview kanvas dan playback audio untuk trek yang tersimpan.
- **MP4 offline**: render video H.264 dan campuran audio AAC di perangkat menggunakan WebCodecs + OfflineAudioContext. Render hanya aktif setelah koneksi internet dimatikan sesuai desain hybrid.
- **Penyimpanan lokal**: proyek dan file audio disimpan di IndexedDB sehingga tetap tersedia saat offline.

## Cara menjalankan

```bash
npm install
npm run dev
```

## Konfigurasi Gemini

1. Buat atau salin API key dari [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Di aplikasi, buka **API Gemini**, tempel API key, dan gunakan model default `gemini-3.8-flash` atau model lain yang tersedia pada akun/proyek Anda.
3. Tekan **Generate Storyboard + Script dengan Gemini**.
4. API key disimpan di localStorage pada browser/perangkat. Jangan memakai key produksi bernilai tinggi pada aplikasi publik: key di frontend dapat dilihat oleh pengguna perangkat. Untuk penggunaan publik multi-pengguna, pindahkan panggilan Gemini ke backend/proxy dengan autentikasi dan pembatasan penggunaan.

## Alur produksi

1. Masukkan topik, rasio, dan durasi.
2. Generate storyboard dan naskah menggunakan Gemini saat online.
3. Periksa dan edit naskah penuh atau naskah per adegan. Salin naskah, buat rekaman VO di layanan pilihan Anda, lalu unggah file VO ke trek Voice-over.
4. Tambahkan musik latar dan/atau SFX sendiri. SFX dasar dari cue storyboard dibuat otomatis secara lokal.
5. Atur posisi mulai dan volume masing-masing trek. Preview animasi dan audio.
6. Matikan internet, lalu render MP4. File hasil memiliki video H.264 dan audio AAC yang sudah dicampur.

## Batasan teknis

- Gemini hanya digunakan saat online untuk membuat storyboard/naskah; render MP4 dan mixing audio dilakukan lokal.
- Ekspor membutuhkan browser yang mendukung WebCodecs H.264, AudioEncoder AAC, OffscreenCanvas, dan OfflineAudioContext. Chrome/Edge versi terbaru pada HTTPS paling disarankan.
- Ekspor dibatasi maksimum 300 detik untuk mengurangi risiko kehabisan memori pada perangkat mobile. Resolusi output render saat ini 720p (portrait 720×1280 atau landscape 1280×720).
- SFX bawaan merupakan efek sintetis sederhana untuk penanda adegan, bukan library sound design profesional. Pengguna dapat menggantinya/menambah file SFX sendiri.
- API key frontend tidak dapat dirahasiakan dari orang yang memiliki akses ke browser. Untuk aplikasi publik, gunakan backend proxy.

## Deploy GitHub Pages

Gunakan workflow pada `.github/workflows/deploy.yml`. Pilih sumber Pages sesuai instruksi file `DEPLOYMENT-FIX-INDONESIA.md`; hasil build Vite harus dipublikasikan, bukan source `src/` secara langsung.
