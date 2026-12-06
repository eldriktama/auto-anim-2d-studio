# Perbaikan layar putih — GitHub Pages Branch deployment

## Akar masalah
Repository adalah aplikasi React + TypeScript + Vite. Browser tidak menjalankan file TSX mentah
dari `src/main.tsx` sebagai website produksi. GitHub Pages mode "Deploy from a branch" hanya
menyajikan file statis; ia tidak otomatis menjalankan `npm install` atau `vite build`.

Jadi, bila Pages diarahkan ke `main / (root)`, yang dipublikasikan adalah source mentah dan
aplikasi dapat berhenti pada layar putih. Yang harus dipublikasikan adalah isi `dist/` hasil
`npm run build`.

## Perubahan dalam paket ini
- `vite.config.ts`: base URL eksplisit `/auto-anim-2d-studio/`.
- `index.html`: entry point Vite menggunakan `/src/main.tsx`, yang akan diproses saat build.
- `.github/workflows/deploy.yml`: build source pada push ke `main`/`master`, lalu publish isi `dist`
  ke branch `gh-pages`.
- README: langkah konfigurasi Pages branch diperjelas.

## Pengaturan GitHub yang wajib
Settings > Pages > Build and deployment:
- Source: Deploy from a branch
- Branch: gh-pages
- Folder: /(root)

Branch `main` tetap menjadi tempat source code. Branch `gh-pages` menjadi tempat hasil build.
