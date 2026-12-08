/* ── Generator ikon Home Screen / APK (putih polos + logo resmi) ─────────────
   PERMINTAAN PEMILIK PRODUK: "pas mau install kok warna latar belakang APK-nya
   ijo? maunya polos putih, terus sama logo CatetInd."

   Sebelumnya skrip ini menyusun LATAR GRADEN FOREST (`#52685c` → `#1f2823`)
   dengan wordmark krem di tengah. Ikon kotak penuh berwarna gelap itulah yang
   muncul di dialog "Instal aplikasi" Chrome dan di splash PWA saat app dibuka -
   jadi terlihat seperti "APK hijau".

   Sekarang: kanvas PUTIH POLOS + wordmark resmi apa adanya (hijau tua, artwork
   `public/faviconn.png`). Wordmark dipotong dari kanvas aslinya lalu diskalakan
   ke ~64% sisi ikon supaya:
     · tetap di dalam SAFE ZONE ikon `maskable` Android (lingkaran 80%),
     · tidak menyentuh tepi saat peluncur memotong sudut (squircle/lingkaran).

   Output (semua kotak penuh, jadi tidak ada ikon "polos transparan"):
     • public/icons/icon-512.png
     • public/icons/icon-192.png   (dipakai manifest + notifikasi + splash)
     • public/icons/apple-icon.png (180×180, iOS)
     • public/apple-icon.png       (cadangan iOS di root)

   Mark AI Coach (`public/logo-ai.png`) TIDAK disentuh di sini (lihat paket 94).

   Pakai: node scripts/generate-icons.mjs   (atau `pnpm icons`)
   Kalau artwork berubah: ganti `public/faviconn.png`, lalu jalankan ulang.

   Catatan: `sharp` bukan dependency langsung project (ikut bawaan Next), jadi
   modulnya dicari dulu di node_modules, lalu di store pnpm (.pnpm). */

import { createRequire } from 'node:module'
import { mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

function loadSharp() {
  try {
    return require('sharp')
  } catch {
    /* jatuh ke store pnpm: node_modules/.pnpm/sharp@x.y.z/node_modules/sharp */
  }
  const store = path.join(root, 'node_modules', '.pnpm')
  const dir = readdirSync(store).find((name) => name.startsWith('sharp@'))
  if (!dir) throw new Error('sharp tidak ditemukan di node_modules - jalankan pnpm install dulu.')
  return require(path.join(store, dir, 'node_modules', 'sharp'))
}

const sharp = loadSharp()

/** artwork resmi: wordmark hijau tua di kanvas PUTIH 1080×1080 */
const SOURCE = path.join(root, 'public', 'faviconn.png')
const OUT_DIR = path.join(root, 'public', 'icons')

/** lebar wordmark terhadap sisi ikon - aman di dalam safe zone maskable */
const LOGO_RATIO = 0.64
/** warna kanvas ikon: putih kanon (`--color-canvas`) */
const CANVAS = '#ffffff'
/** batas terang/gelap saat mencari kotak wordmark (0–255, makin kecil = makin ketat) */
const INK_THRESHOLD = 200

/**
 * Kotak pembatas wordmark di artwork aslinya.
 *
 * `trim()` milik sharp TIDAK bisa dipakai di sini: artwork `faviconn.png`
 * punya latar putih bertekstur tipis sampai ke tepi kanvas, jadi tidak ada satu
 * baris/kolom pun yang seragam dan trim tidak memotong apa pun. Karena itu
 * kotaknya dicari dengan memindai piksel GELAP (tinta wordmark) - hasilnya
 * deterministik dan tidak bergantung pada versi sharp.
 */
async function inkBox() {
  const { data, info } = await sharp(SOURCE)
    .flatten({ background: CANVAS })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })

  let minX = info.width
  let minY = info.height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[y * info.width + x] >= INK_THRESHOLD) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  if (maxX < 0 || maxY < 0) throw new Error('wordmark tidak ditemukan di public/faviconn.png')

  /* margin 2% supaya anti-alias tepi huruf tidak terpotong */
  const pad = Math.round(info.width * 0.02)
  const left = Math.max(0, minX - pad)
  const top = Math.max(0, minY - pad)
  const right = Math.min(info.width, maxX + 1 + pad)
  const bottom = Math.min(info.height, maxY + 1 + pad)

  return { left, top, width: right - left, height: bottom - top }
}

/** wordmark saja (dipotong dari kanvasnya), diskalakan ke LOGO_RATIO × size */
async function wordmark(size) {
  const box = await inkBox()
  const cropped = await sharp(SOURCE)
    .flatten({ background: CANVAS })
    .extract(box)
    .png()
    .toBuffer()

  return sharp(cropped)
    .resize({
      width: Math.round(size * LOGO_RATIO),
      height: Math.round(size * LOGO_RATIO),
      fit: 'inside',
      withoutEnlargement: false,
      background: CANVAS,
    })
    .png()
    .toBuffer()
}

/** ikon kotak penuh: kanvas putih + wordmark di tengah */
async function build(size) {
  const logo = await wordmark(size)
  return sharp({
    create: { width: size, height: size, channels: 4, background: CANVAS },
  })
    .composite([{ input: logo, gravity: 'centre' }])
    .png({ compressionLevel: 9, palette: true })
    .toBuffer()
}

mkdirSync(OUT_DIR, { recursive: true })

const targets = [
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-192.png', size: 192 },
  { file: 'apple-icon.png', size: 180 },
]

for (const { file, size } of targets) {
  await sharp(await build(size)).toFile(path.join(OUT_DIR, file))
  console.log(`✓ public/icons/${file} (${size}×${size}) - putih + wordmark`)
}

/* iOS juga mengecek /apple-icon.png di root sebagai cadangan kalau tag
   apple-touch-icon hilang - jadi file lama (ikon v0 polos) ditimpa di sini. */
await sharp(await build(180)).toFile(path.join(root, 'public', 'apple-icon.png'))
console.log('✓ public/apple-icon.png (180×180) - putih + wordmark')
