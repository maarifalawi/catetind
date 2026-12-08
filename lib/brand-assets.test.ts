import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/* ── MARK AI (Minca) - RINGAN, BUKAN PNG 1916 px ─────────────────────────────
   Kenapa aset ikut diuji: avatar ini dipakai di setiap layar app (kepala bubble
   chat 28 px, header panel 36 px, FAB 48 px). Sebelum paket 111 komponennya
   memuat `public/logo-ai.png` / `public/Buka AI Coach.png` apa adanya - dua file
   1916 px berukuran ±2,6 MB. Di HP itu berarti nav/menu sudah tampil sementara
   gambarnya masih diunduh (keluhan "gambarnya delay").

   Yang dikunci di sini:
     1. varian WebP 192 px (`pnpm brand:mark`) benar-benar ada dan kecil;
     2. komponen memakai varian itu, bukan PNG besar lagi;
     3. service worker men-cache `/brand/` supaya kunjungan berikutnya instan.

   Tes membaca berkas apa adanya (bukan menjalankan browser) memang disengaja:
   invariannya "jangan kembalikan PNG 2,6 MB ke JSX", dan tanpa penjaga ini satu
   perubahan `src` saja bisa membuat gambar telat lagi tanpa ada tes yang gagal. */

const ROOT = process.cwd()

const read = (relative: string) => readFileSync(path.join(ROOT, relative), 'utf8')
const sizeKb = (relative: string) => statSync(path.join(ROOT, relative)).size / 1024

describe('mark AI - varian WebP 192 px', () => {
  const assets = ['public/brand/minca-mark-192.webp', 'public/brand/minca-fab-192.webp']

  it.each(assets)('%s ada, WebP, dan ringan', (asset) => {
    expect(
      existsSync(path.join(ROOT, asset)),
      `${asset} tidak ada - jalankan \`pnpm brand:mark\``,
    ).toBe(true)
    expect(asset.endsWith('.webp')).toBe(true)
    /* 192 px untuk 48 px × layar 3×; hasil skrip ±6 KB, beri ruang sampai 60 KB
       supaya kualitas encoding masih boleh dinaikkan tanpa mematikan tes. */
    expect(sizeKb(asset), `${asset} terlalu besar`).toBeLessThan(60)
  })

  it('komponen memakai varian WebP, bukan PNG 1916 px', () => {
    const avatar = read('components/catetind/ai-avatar.tsx')
    const widget = read('components/catetind/ai-chat-widget.tsx')

    expect(avatar).toContain('/brand/minca-mark-192.webp')
    expect(widget).toContain('/brand/minca-fab-192.webp')

    expect(avatar).not.toMatch(/src="\/logo-ai\.png"/)
    expect(widget).not.toMatch(/src="\/Buka AI Coach\.png"/)
  })

  it('service worker men-cache aset brand setelah kunjungan pertama', () => {
    const sw = read('public/sw.js')
    expect(sw).toContain("'/brand/'")
  })
})
