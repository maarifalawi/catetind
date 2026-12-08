import { describe, expect, it } from 'vitest'
import { latestPriceByAsset, priceStampOf } from './wealth-remote'
import { formatPriceStamp } from '@/lib/data/wealth'

/* ── "TERAKHIR DIPERBARUI" HARUS BERJAM, BUKAN 07:00 SELAMANYA ────────────────
   Keluhan pemilik produk: "baru aja gua update, tapi terakhir di perbaruinya itu
   ngga real time". Akarnya bukan tampilan: `asset_transactions.date` bertipe
   `date` (hanya TANGGAL), dan nilai itu yang dulu dikirim sebagai `lastUpdate`.
   Tengah malam UTC pada zona `Asia/Jakarta` = 07:00 - jadi stempelnya selalu
   07:00, berapa pun jam user menekan "Update Harga".

   Sekarang stempelnya memakai `created_at` (timestamptz). Tes ini mengunci
   perilaku itu tanpa jaringan. */

const row = (over: Partial<Parameters<typeof priceStampOf>[0]>) => ({
  investment_id: 'inv-1',
  kind: 'price' as const,
  units: 1,
  price: 1_000,
  amount: 1_000,
  date: '2026-12-06',
  client_tx_id: 'tx-1',
  ...over,
})

describe('priceStampOf', () => {
  it('memakai `created_at` (jam ikut) saat ada', () => {
    expect(priceStampOf(row({ created_at: '2026-12-06T08:34:00Z' }))).toBe('2026-12-06T08:34:00Z')
  })

  it('jatuh ke `date` untuk baris lama tanpa `created_at`', () => {
    expect(priceStampOf(row({ created_at: null }))).toBe('2026-12-06')
    expect(priceStampOf(row({}))).toBe('2026-12-06')
  })

  it('`created_at` kosong/spasi tidak menghasilkan stempel kosong', () => {
    expect(priceStampOf(row({ created_at: '   ' }))).toBe('2026-12-06')
  })

  it('jam update benar-benar terbaca di zona Asia/Jakarta (bukan 07:00)', () => {
    /* 08:34 UTC = 15:34 WIB - jam yang user lihat di HP-nya */
    expect(formatPriceStamp(priceStampOf(row({ created_at: '2026-12-06T08:34:00Z' })))).toBe(
      '6 Des 2026, 15:34',
    )
  })
})

describe('latestPriceByAsset', () => {
  it('baris pertama per aset menang (server sudah mengurutkan terbaru dulu)', () => {
    const map = latestPriceByAsset([
      row({ investment_id: 'inv-1', price: 9_500, created_at: '2026-12-06T08:34:00Z' }),
      row({ investment_id: 'inv-1', price: 9_000, created_at: '2026-12-06T07:00:00Z' }),
      row({ investment_id: 'inv-2', price: 1_200_000, created_at: null }),
    ])
    expect(map.get('inv-1')).toEqual({ price: 9_500, at: '2026-12-06T08:34:00Z' })
    /* aset tanpa `created_at` memakai `date` barisnya */
    expect(map.get('inv-2')).toEqual({ price: 1_200_000, at: '2026-12-06' })
  })

  it('baris tanpa `investment_id` dilewati, harga tidak sah jadi 0', () => {
    const map = latestPriceByAsset([
      row({ investment_id: '', price: 500 }),
      row({ investment_id: 'inv-3', price: 'bukan-angka' as unknown as number }),
    ])
    expect(map.has('')).toBe(false)
    expect(map.get('inv-3')?.price).toBe(0)
  })
})
