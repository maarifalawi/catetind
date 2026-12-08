import { describe, expect, it } from 'vitest'
import {
  WEEKLY_RECAP_COPY,
  WEEKLY_RECAP_DAYS,
  WEEK_PERIOD,
  formatIDR,
  recapNetLabel,
  weekActivePct,
  weeklyPuzzleStage,
  weeklyRecapFrom,
  weekPeriodLabel,
} from './weekly-recap'
import { HOME_DISTRIBUTION_PALETTE, type HomeMoneyRow } from './data/home-money'

/* ── RENTANG PEKAN REKAP = TURUNAN DARI "HARI INI" (audit Temporal Desync) ──
   Dulu labelnya literal `'22–28 Sep 2024'`, jadi rekap yang dibuka 2 Oktober
   tetap menyebut pekan September (dan tahun 2024). `weekPeriodLabel()` sekarang
   menghitung pekan Senin–Minggu dari tanggal perangkat lewat
   `periodWindow('weekly')` - sumber tanggal yang sama dengan tab Mingguan
   /budget. Test ini mengunci bahwa batas pekannya BERGERAK. */
describe('weekPeriodLabel · batas pekan dinamis (audit Temporal Desync)', () => {
  it('Kamis 2 Okt 2026 → pekan 28 Sep – 4 Okt (bukan 22–28 Sep)', () => {
    /* 2026-10-02 jatuh Kamis; pekan Senin–Minggu-nya mulai 28 Sep */
    expect(weekPeriodLabel('2026-10-02')).toBe('28 Sep – 4 Okt')
  })

  it('Minggu 27 Sep 2026 → pekan yang sama (21–27 Sep) dengan jangkar seed', () => {
    expect(weekPeriodLabel('2026-09-27')).toBe('21–27 Sep')
    expect(WEEK_PERIOD).toBe('21–27 Sep')
  })

  it('dua tanggal di pekan yang sama menghasilkan label yang identik', () => {
    expect(weekPeriodLabel('2026-10-01')).toBe(weekPeriodLabel('2026-10-04'))
  })
})

/* ── ANGKA REKAP = TURUNAN LEDGER, BUKAN `WEEK_DATA` ────────────────────────
   Dulu `WEEK_DATA`/`WEEK_SEGMENTS`/`WEEK_PLANT` adalah konstanta (9 transaksi ·
   8,5 jt masuk · 1,24 jt keluar · 5 kategori contoh) yang tampil apa pun isi
   ledger user. Test ini mengunci bahwa `weeklyRecapFrom()` benar-benar membaca
   baris yang dikirim: nominal, jumlah, kategori, hari aktif, dan tahap papan
   puzzle semuanya bergerak bersama catatan user - dan baris di luar pekan /
   pindah dana tidak dihitung sebagai pengeluaran. */

/** pekan 2 Okt 2026 = 28 Sep – 4 Okt */
const TODAY = '2026-10-02'

function row(over: Partial<HomeMoneyRow> & Pick<HomeMoneyRow, 'date' | 'amount' | 'type'>): HomeMoneyRow {
  return {
    id: `r-${over.date}-${over.amount}-${over.type}`,
    name: 'Baris',
    category: 'Makanan',
    time: '08:00',
    ...over,
  }
}

describe('weeklyRecapFrom · seluruh angka dari ledger NYATA', () => {
  it('pekan kosong → semua nol, tanpa kategori, dan ditandai `empty`', () => {
    const recap = weeklyRecapFrom([], TODAY)
    expect(recap.empty).toBe(true)
    expect(recap.transactions).toBe(0)
    expect(recap.income).toBe(0)
    expect(recap.expense).toBe(0)
    expect(recap.net).toBe(0)
    expect(recap.segments).toEqual([])
    expect(recap.top).toBeNull()
    expect(recap.activeDays).toBe(0)
    expect(recap.periodLabel).toBe('28 Sep – 4 Okt')
  })

  it('menghitung pemasukan/pengeluaran/jumlah + saving rate dari baris pekan', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-10-01', amount: 5_000_000, type: 'income', category: 'Pemasukan' }),
        row({ date: '2026-10-01', amount: 500_000, type: 'expense', category: 'Makanan' }),
        row({ date: '2026-10-02', amount: 100_000, type: 'expense', category: 'Transport' }),
      ],
      TODAY,
    )
    expect(recap.transactions).toBe(3)
    expect(recap.income).toBe(5_000_000)
    expect(recap.expense).toBe(600_000)
    expect(recap.net).toBe(4_400_000)
    expect(recap.spentPct).toBe(12)
    expect(recap.keptPct).toBe(88)
    expect(recap.savingPct).toBe(88)
    expect(recap.empty).toBe(false)
  })

  it('baris DI LUAR pekan tidak ikut (batas pekan dinamis dihormati)', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-09-21', amount: 999_000, type: 'expense' }), // pekan sebelumnya
        row({ date: '2026-10-05', amount: 888_000, type: 'expense' }), // pekan berikutnya
        row({ date: '2026-10-02', amount: 40_000, type: 'expense' }),
      ],
      TODAY,
    )
    expect(recap.expense).toBe(40_000)
    expect(recap.transactions).toBe(1)
  })

  it('pindah dana & setoran tabungan NETRAL (sama dengan kartu Home)', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-10-02', amount: 300_000, type: 'income' }),
        row({ date: '2026-10-02', amount: 250_000, type: 'transfer' }),
        row({ date: '2026-10-02', amount: 100_000, type: 'saving' }),
      ],
      TODAY,
    )
    expect(recap.income).toBe(300_000)
    expect(recap.expense).toBe(0) // transfer & saving tidak dihitung keluar
    expect(recap.segments).toEqual([])
  })

  it('kategori: urut menurun, berwarna palet kanon, >4 digabung "Lainnya"', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-10-02', amount: 500_000, type: 'expense', category: 'A' }),
        row({ date: '2026-10-02', amount: 400_000, type: 'expense', category: 'B' }),
        row({ date: '2026-10-02', amount: 300_000, type: 'expense', category: 'C' }),
        row({ date: '2026-10-02', amount: 200_000, type: 'expense', category: 'D' }),
        row({ date: '2026-10-02', amount: 100_000, type: 'expense', category: 'E' }),
      ],
      TODAY,
    )
    expect(recap.segments.map((s) => s.label)).toEqual(['A', 'B', 'C', 'D', 'Lainnya'])
    expect(recap.segments[4].amount).toBe(100_000)
    expect(recap.top?.label).toBe('A')
    expect(recap.segments[0].color).toBe(HOME_DISTRIBUTION_PALETTE[0])
    expect(recap.segments[1].color).toBe(HOME_DISTRIBUTION_PALETTE[1])
    /* Σ kategori = total pengeluaran (definisi expense-only yang sama) */
    expect(recap.segments.reduce((sum, s) => sum + s.amount, 0)).toBe(recap.expense)
  })

  it('hari aktif & tahap papan puzzle dari konsistensi pekan (bukan angka contoh)', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-09-28', amount: 10_000, type: 'expense' }),
        row({ date: '2026-09-28', amount: 20_000, type: 'expense' }), // tanggal sama
        row({ date: '2026-10-01', amount: 30_000, type: 'expense' }),
        row({ date: '2026-10-03', amount: 40_000, type: 'expense' }),
        row({ date: '2026-10-04', amount: 50_000, type: 'expense' }),
      ],
      TODAY,
    )
    expect(recap.activeDays).toBe(4) // 28 Sep, 1, 3, 4 Okt (duplikat dihitung sekali)
    expect(recap.puzzleStage).toBe(3) // 4 hari → tahap 3
    expect(recap.puzzleProgress).toBe(57) // 4/7 hari → 57% → 7 keping, bukan 9
  })

  it('rata-rata/hari = pengeluaran ÷ 7', () => {
    const recap = weeklyRecapFrom(
      [row({ date: '2026-10-02', amount: 700_000, type: 'expense' })],
      TODAY,
    )
    expect(recap.avgPerDay).toBe(700_000 / WEEKLY_RECAP_DAYS)
  })
})

describe('weeklyPuzzleStage · pemetaan hari aktif → tahap', () => {
  it('0–1 hari tahap 1 · 2–3 tahap 2 · 4–5 tahap 3 · 6–7 tahap 4', () => {
    expect(weeklyPuzzleStage(0)).toBe(1)
    expect(weeklyPuzzleStage(1)).toBe(1)
    expect(weeklyPuzzleStage(3)).toBe(2)
    expect(weeklyPuzzleStage(5)).toBe(3)
    expect(weeklyPuzzleStage(6)).toBe(4)
    expect(weeklyPuzzleStage(7)).toBe(4)
  })

  it('porsi hari aktif = dasar jumlah KEPINGAN papan rekap', () => {
    /* 2 hari dulu digambar 6 keping (tahap 2 × 3) padahal baru 29% pekan.
       Sekarang papannya ikut porsi hari: 29% → 3 keping dari 12. */
    expect(weekActivePct(2)).toBe(29)
    expect(weekActivePct(7)).toBe(100)
    expect(weekActivePct(9)).toBe(100) // dijepit: pekan tidak lebih dari 7 hari
  })
})

/* ── COPY BANNER HOME: SATU JUMLAH + SATU NOMINAL, DARI REKAP NYATA ──────────
   Dulu banner menulis kalimat tetap "Minggu ini: 1 transaksi tercatat, net
   -Rp 200.000" untuk SIAPA PUN. Sekarang barisnya disusun dari `WeeklyRecap`:
   jumlah & net masuk apa adanya, tanpa kata "tercatat"/"net" dan tanpa emoji.
   Test ini mengunci format nominal (tanda) dan susunan kalimatnya. */

describe('recapNetLabel · nominal net dengan tanda', () => {
  it('negatif diberi minus, positif diberi plus', () => {
    expect(recapNetLabel(-200_000, formatIDR)).toBe(`-${formatIDR(200_000)}`)
    expect(recapNetLabel(50_000, formatIDR)).toBe(`+${formatIDR(50_000)}`)
  })

  it('nol tidak diberi tanda sama sekali', () => {
    expect(recapNetLabel(0, formatIDR)).toBe(formatIDR(0))
  })

  it('memakai formatter pemanggil (banner memakai formatter privasi)', () => {
    expect(recapNetLabel(-1_500, (value) => `[${value}]`)).toBe('-[1500]')
  })
})

describe('WEEKLY_RECAP_COPY.bannerSummary · kalimat dari rekap pekan NYATA', () => {
  it('jumlah & net mengikuti isi ledger, bukan angka contoh', () => {
    const recap = weeklyRecapFrom(
      [
        row({ date: '2026-10-02', amount: 200_000, type: 'expense' }),
        row({ date: '2026-10-03', amount: 50_000, type: 'expense' }),
      ],
      TODAY,
    )
    const sub = WEEKLY_RECAP_COPY.bannerSummary(
      recap.transactions,
      recapNetLabel(recap.net, formatIDR),
    )
    expect(sub).toBe(`2 transaksi · -${formatIDR(250_000)}`)
    /* tidak ada kata pengulang, tidak ada seruan, tidak ada emoji */
    expect(sub).not.toContain('tercatat')
    expect(sub).not.toContain('net ')
    expect(sub).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })

  it('judul banner pendek, tanpa emoji & tanpa em dash', () => {
    expect(WEEKLY_RECAP_COPY.bannerTitle).toBe('Recap minggu ini siap')
    expect(WEEKLY_RECAP_COPY.bannerTitle).not.toContain('\u2014')
    expect(WEEKLY_RECAP_COPY.bannerTitle).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
    expect(WEEKLY_RECAP_COPY.bannerSummary(1, formatIDR(0))).toBe('1 transaksi · Rp 0')
  })
})
