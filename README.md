# AutoAnim 2D Studio (Hybrid Online-Offline)

Studio animasi 2D otomatis yang berjalan langsung di browser Android (Chrome / Brave) dengan arsitektur **Hybrid Online-Offline**:
1. **Fase Online:** Generator lokal atau endpoint LLM kompatibel OpenAI menyusun *storyboard* dan keyframe vektor. Audio yang dibuat bawaan saat ini hanyalah nada sintetis placeholder, bukan voice-over/TTS.
2. **Fase Offline:** Setelah internet dimatikan (Mode Pesawat / Wi-Fi Off), aplikasi tetap berjalan via **PWA Service Worker (satu service worker untuk menghindari konflik registrasi)** dan merender video **MP4 (H.264 + AAC)** secara lokal menggunakan **WebCodecs API** tanpa server.

## Cara Upload & Deploy Otomatis ke GitHub Pages

1. Buat repositori baru di GitHub (misalnya `auto-anim-2d-studio`).
2. Ekstrak seluruh isi file ZIP ini dan upload ke repositori GitHub Anda (pastikan folder `.github/workflows/deploy.yml` ikut ter-upload).
3. Buka tab **Settings > Pages** pada repositori GitHub Anda.
4. Pada bagian **Build and deployment > Source**, pilih **GitHub Actions**.
5. Workflow GitHub Actions pada `.github/workflows/deploy.yml` akan mem-build aplikasi dan memberikan URL publik (misalnya `https://username.github.io/auto-anim-2d-studio/`).
6. Buka URL tersebut di **Google Chrome Android**, pilih menu titik tiga > **Tambahkan ke Layar Utama (Install App)**.

## Alur Penggunaan di Android

1. **Saat Online:** Masukkan ide cerita (atau tambahkan API Key LLM opsional), pilih rasio `9:16` atau `16:9`, lalu klik **Generate & Simpan Offline**.
2. **Matikan Internet:** Setelah muncul status `READY` di IndexedDB, matikan Wi-Fi / Data Seluler di HP Android Anda.
3. **Saat Offline:** Klik **Mulai Render Video MP4 Offline**, tunggu proses encoding selesai, lalu simpan hasil video `.mp4` ke galeri HP Anda.

## Batasan penting versi ini

- Generator bawaan bersifat prosedural, bukan model AI generatif.
- Audio bawaan adalah nada sintetis placeholder; belum ada layanan TTS/voice-over.
- Ekspor MP4 membutuhkan dukungan WebCodecs H.264, AAC, OffscreenCanvas, dan OfflineAudioContext dari browser/perangkat.
- Render dibatasi maksimum 5 menit untuk mengurangi risiko kehabisan memori pada perangkat mobile.
- API key yang dimasukkan di browser dipakai langsung dari perangkat dan dapat terlihat oleh pengguna/perangkat yang mengakses aplikasi. Jangan gunakan key produksi bernilai tinggi pada aplikasi publik tanpa backend proxy yang aman.

## Perubahan teknis pada revisi ini

- Menghapus registrasi `coi-serviceworker.js` terpisah karena bertabrakan dengan service worker PWA pada scope yang sama. Aplikasi ini tidak memakai SharedArrayBuffer sehingga helper COI terpisah tidak diperlukan untuk alur WebCodecs yang digunakan.
- Memperbaiki path entry Vite agar deployment pada GitHub Pages subpath tidak mengarah ke `/src/main.tsx`.


## Deployment jika GitHub Pages tetap menggunakan mode Branch

Source React/TypeScript tidak boleh dipublikasikan langsung dari branch `main` sebagai website.
GitHub Pages harus menerima hasil kompilasi Vite (`dist`), bukan file `src/*.tsx`.

Revisi ini menggunakan GitHub Actions hanya untuk membangun aplikasi, lalu menyalin isi `dist`
ke branch `gh-pages`. Untuk mempertahankan mode **Deploy from a branch**:

1. Upload/commit seluruh source proyek ini ke branch `main` repository.
2. Buka **Settings > Pages**.
3. Pada **Build and deployment > Source**, pilih **Deploy from a branch**.
4. Pilih branch **gh-pages**, folder **/(root)**, lalu Save.
5. Buka tab **Actions** dan jalankan workflow **Build and publish AutoAnim 2D Studio**
   dengan **Run workflow**, atau buat commit baru ke `main`.
6. Tunggu job hijau. Workflow akan membuat/memperbarui branch `gh-pages` berisi website hasil build.
7. Buka `https://eldriktama.github.io/auto-anim-2d-studio/`.

Jangan memilih `main / (root)` sebagai sumber Pages. Branch `main` berisi source code, bukan hasil build.
Jangan upload folder `src` sebagai website. Setelah deployment pertama, setiap push ke `main` akan membangun
ulang aplikasi dan memperbarui `gh-pages`.

Vite base path dikunci ke `/auto-anim-2d-studio/` agar aset JS/CSS dimuat dari subpath repository yang benar.
