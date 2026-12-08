import { describe, expect, it } from 'vitest'
import {
  DELETE_ACCOUNT_COPY,
  EMPTY_ACCOUNT_COPY,
  EXPORT_DATA_COPY,
  FRESH_ACCOUNT_COPY,
  RETENTION_POLICY,
} from './account'

/* ── PENJAGA TEKS AKUN (produksi, bukan demo) ─────────────────────────────────
   App ini berjalan penuh dengan database sungguhan. Dua jenis kalimat lama tidak
   boleh kembali ke layar:
     · klaim "masih pakai angka contoh" - tidak benar lagi: semua kartu membaca
       dompet/catatan user sendiri;
     · klaim "demo ini belum punya server" - tidak benar: dompet, catatan, dan
       akun login tersimpan (dan dihapus) di database.

   Selain itu kartu keadaan kosong dijaga tetap ultra-ringkas: satu judul, satu
   kalimat, satu tombol, tanpa em dash dan tanpa ikon hiasan (ikonnya dihapus dari
   komponennya, bukan dari file copy ini). */

const FORBIDDEN_CLAIMS = [
  'angka contoh',
  'masih contoh',
  'data contoh',
  'belum punya server',
  'belum punya backend',
  'tanpa server',
  'demo ini',
]

/** kumpulkan seluruh string user-facing dari satu objek copy */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value)
    return out
  }
  if (Array.isArray(value)) {
    for (const item of value) stringsOf(item, out)
    return out
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      /* `icon` = kunci nama ikon, `href` = rute, bukan kalimat */
      if (key === 'icon' || key === 'href') continue
      stringsOf(item, out)
    }
  }
  return out
}

const ALL_COPY = {
  deleteAccount: DELETE_ACCOUNT_COPY,
  retention: RETENTION_POLICY,
  exportData: EXPORT_DATA_COPY,
  emptyAccount: EMPTY_ACCOUNT_COPY,
  freshAccount: FRESH_ACCOUNT_COPY,
}

describe('teks akun: produksi, bukan demo', () => {
  it('tidak ada klaim "angka contoh" atau "belum punya server" di copy mana pun', () => {
    const hits: string[] = []
    for (const [group, copy] of Object.entries(ALL_COPY)) {
      for (const text of stringsOf(copy)) {
        const lower = text.toLowerCase()
        for (const claim of FORBIDDEN_CLAIMS) {
          if (lower.includes(claim)) hits.push(`${group}: "${claim}" → ${text}`)
        }
      }
    }
    expect(hits).toEqual([])
  })

  it('panel ekspor tidak lagi menawarkan jalur email yang tidak bisa mengirim', () => {
    const keys = Object.keys(EXPORT_DATA_COPY)
    expect(keys.filter((key) => key.toLowerCase().startsWith('email'))).toEqual([])
  })

  it('kebijakan retensi menyebut database, bukan cuma perangkat', () => {
    const bodies = RETENTION_POLICY.points.map((point) => point.body).join(' ')
    expect(bodies.toLowerCase()).toContain('database')
    expect(bodies.toLowerCase()).toContain('perangkat')
  })
})

describe('kartu keadaan kosong: ultra-ringkas', () => {
  for (const [name, copy] of [
    ['EMPTY_ACCOUNT_COPY', EMPTY_ACCOUNT_COPY],
    ['FRESH_ACCOUNT_COPY', FRESH_ACCOUNT_COPY],
  ] as const) {
    it(`${name}: judul pendek, satu kalimat, satu tombol`, () => {
      expect(copy.title.length).toBeLessThanOrEqual(30)
      expect(copy.title).not.toContain('\u2014')

      const sentences = copy.body
        .split(/[.!?]/)
        .map((part) => part.trim())
        .filter(Boolean)
      expect(sentences).toHaveLength(1)
      expect(copy.body.length).toBeLessThanOrEqual(70)
      expect(copy.body).not.toContain('\u2014')

      expect(copy.cta.trim().length).toBeGreaterThan(0)
      expect(copy.cta).not.toContain('\u2014')
      /* tidak ada paragraf ketiga / hint tambahan */
      expect('hint' in copy).toBe(false)
    })
  }
})