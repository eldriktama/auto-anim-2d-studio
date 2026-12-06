# Revisi AutoAnim 2D Studio — Gemini + Audio Workflow

## Masalah versi sebelumnya

- AI Director masih memakai endpoint OpenAI-compatible dan model `gpt-4o-mini`.
- UI API Key meminta OpenAI/LLM key, sehingga key Gemini tidak dapat dipakai langsung.
- Storyboard hanya tiga scene sederhana dengan total sekitar 10,5 detik dan tidak ada pemilih durasi.
- Audio yang dibuat adalah nada placeholder yang menyerupai suara, bukan voice-over.
- Tidak ada editor naskah penuh, tombol salin, ekspor TXT/SRT, atau alur upload VO.
- Renderer hanya menggabungkan aset audio per scene; tidak ada track VO/music/SFX yang bisa diatur.

## Perubahan pada revisi ini

- Mengganti pemanggilan OpenAI Chat Completions dengan Gemini Interactions REST API, memakai header `x-goog-api-key` dan model default `gemini-3.8-flash`.
- Menambahkan penanganan pesan error untuk model tidak tersedia, key/akses ditolak, kuota 429, respons kosong, dan JSON tidak valid.
- Menambahkan pilihan durasi 15/30/60/90/120 detik dan custom 5–300 detik. Durasi scene dinormalisasi agar total sesuai target.
- Meningkatkan instruksi AI Director untuk menghasilkan hook, alur retensi, payoff, gerak visual/keyframe, cue SFX, dan CTA follow + komentar yang spesifik topik.
- Menghapus generator suara prosodi palsu. Naskah scene menjadi sumber script lengkap yang dapat diedit, disalin, dan diekspor TXT/SRT.
- Menambahkan upload track Voice-over, Background Music, dan Sound Effect, beserta pengaturan start offset dan volume.
- Menambahkan SFX sintetis sederhana berdasarkan cue scene sebagai track bawaan. SFX ini dapat diganti atau ditambah dengan upload file sendiri.
- Menambahkan playback audio track pada preview dan pencampuran semua track melalui OfflineAudioContext sebelum encoding AAC.
- Memperbarui IndexedDB agar file audio proyek tetap tersimpan ketika metadata proyek diperbarui.

## Hal yang belum dapat dinyatakan terverifikasi di lingkungan ini

Build penuh dan uji perangkat Android belum dijalankan karena dependensi npm tidak tersedia di lingkungan pemeriksaan ini. Uji akhir tetap harus dilakukan melalui `npm install`, `npm run build`, lalu tes langsung di Chrome Android HTTPS dengan Gemini API key dan file audio nyata. Jangan menganggap kompatibilitas WebCodecs perangkat sudah terjamin sebelum tes tersebut berhasil.
