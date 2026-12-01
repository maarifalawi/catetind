/**
 * scripts/brand/make-ai-mark-webp.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Menghasilkan varian WebP ringan untuk MARK AI (Minca) yang di layar hanya
 * tampil 28–48 px:
 *
 *   public/logo-ai.png        1916×1930 · ±2,6 MB → public/brand/minca-mark-192.webp
 *   public/Buka AI Coach.png  1916×1930 · ±2,5 MB → public/brand/minca-fab-192.webp
 *
 * KENAPA SKRIP INI ADA
 *   Mark AI dipakai sebagai avatar bubble chat (size-7 = 28 px), header panel
 *   (size-9 = 36 px), dan tombol melayang (size-12 = 48 px). Sebelumnya
 *   komponen memuat PNG 1916 px apa adanya (±2,6 MB per file, dua file), jadi
 *   di HP menu/nav sudah tampil sementara gambarnya masih diunduh — persis
 *   keluhan "gambarnya delay" (paket 111). Pada 192 px (cukup untuk 48 px ×
 *   layar 3×) hasilnya belasan KB, jadi gambar ikut tampil di frame yang sama.
 *
 *   Yang TIDAK berubah: artwork-nya. Tidak ada crop, tidak ada latar tambahan,
 *   tidak ada ring/bentuk dari CSS — hanya diperkecil + di-encode WebP. PNG
 *   sumber sengaja TIDAK dihapus/ditimpa: itu file yang ditaruh pemilik produk
 *   dan bahan regenerasi (`logoAI.png`, `AVA *.png` juga diperlakukan sama).
 *
 * Pakai:
 *   pnpm brand:mark
 *
 * Catatan: `sharp` bukan dependency langsung project (dia ikut bawaan Next),
 * jadi modulnya dicari dulu di node_modules, lalu di store pnpm (.pnpm) —
 * pola yang sama dengan `scripts/generate-icons.mjs`.
 */
import { createRequire } from 'node:module'
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(import.meta.url)

function loadSharp() {
  try {
    return require('sharp')
  } catch {
    /* jatuh ke store pnpm: node_modules/.pnpm/sharp@x.y.z/node_modules/sharp */
  }
  const store = path.join(root, 'node_modules', '.pnpm')
  const dir = readdirSync(store).find((name) => name.startsWith('sharp@'))
  if (!dir) throw new Error('sharp tidak ditemukan di node_modules — jalankan pnpm install dulu.')
  return require(path.join(store, dir, 'node_modules', 'sharp'))
}

const sharp = loadSharp()

/**
 * `width: 192` = 48 px (FAB, ukuran tampil terbesar) × 4 untuk layar kerapatan
 * tinggi. `alphaQuality` dipisah supaya tepi cakram hasil downscale tetap bersih
 * (di bawahnya muncul halo di atas tombol forest).
 */
const JOBS = [
  { src: 'logo-ai.png', out: 'public/brand/minca-mark-192.webp', width: 192 },
  { src: 'Buka AI Coach.png', out: 'public/brand/minca-fab-192.webp', width: 192 },
]

let before = 0
let after = 0

for (const job of JOBS) {
  const srcPath = path.join(root, 'public', job.src)
  const outPath = path.join(root, job.out)

  mkdirSync(path.dirname(outPath), { recursive: true })

  /* `withoutEnlargement` menjaga skrip ini tidak menaikkan resolusi kalau
     suatu saat sumbernya diganti dengan artwork yang lebih kecil. */
  await sharp(srcPath)
    .resize({ width: job.width, withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 92, effort: 6 })
    .toFile(outPath)

  const srcKb = Math.round(statSync(srcPath).size / 1024)
  const outKb = Math.round(statSync(outPath).size / 1024)
  const { width, height } = await sharp(outPath).metadata()
  before += srcKb
  after += outKb
  console.log(`${job.out}  ${width}×${height}  ${srcKb} KB → ${outKb} KB`)
}

console.log(`\nTOTAL ${before} KB → ${after} KB (hemat ${before - after} KB)`)
