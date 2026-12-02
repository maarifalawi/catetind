import { describe, expect, it } from 'vitest'
import {
  ONBOARDING_RESTART_PARAM,
  ONBOARDING_ROUTE,
  isOnboardingRestart,
  onboardingRestartHref,
  onboardingWalletDraft,
  walletTypeOf,
  type OnboardingResult,
} from './onboarding'

/* ── "MULAI LAGI DARI ONBOARDING" ────────────────────────────────────────────
   Keluhan nyata: tombol di kartu akun kosong cuma terasa me-refresh. Sebabnya
   bukan tautannya rusak — `/app/onboarding` memang tujuan yang benar — melainkan
   gerbang onboarding memantulkan user yang SUDAH selesai kembali ke `/app`
   (`router.replace(POST_ONBOARDING_ROUTE)`).

   Perbaikannya: tautan membawa penanda eksplisit `?ulang=1`, dan gerbang
   membacanya lewat `isOnboardingRestart()`. Dua fungsi murni di bawah yang
   mengunci bentuk tautan & pembacaannya supaya tombol dan gerbang tidak bisa
   berbeda pendapat. */

describe('onboardingRestartHref', () => {
  it('menunjuk halaman onboarding dengan penanda ulang', () => {
    expect(ONBOARDING_RESTART_PARAM).toBe('ulang')
    expect(onboardingRestartHref()).toBe(`${ONBOARDING_ROUTE}?ulang=1`)
  })
})

describe('isOnboardingRestart', () => {
  it('true hanya saat URL memang meminta ulang', () => {
    expect(isOnboardingRestart('?ulang=1')).toBe(true)
    expect(isOnboardingRestart('ulang=1')).toBe(true)
    expect(isOnboardingRestart('?dari=home&ulang=1')).toBe(true)
  })

  it('false untuk kunjungan biasa atau nilai lain', () => {
    expect(isOnboardingRestart('')).toBe(false)
    expect(isOnboardingRestart('?ulang=0')).toBe(false)
    expect(isOnboardingRestart('?ulang')).toBe(false)
    expect(isOnboardingRestart('?next=/app')).toBe(false)
    expect(isOnboardingRestart('%%%')).toBe(false)
  })
})

/* ── DOMPET DARI HASIL ONBOARDING ────────────────────────────────────────────
   Keluhan nyata: user mengisi dompet + Rp 500.000 di langkah 2, menekan "Lewati
   dulu, catat nanti", lalu akunnya kosong. Dompet itu sekarang dibentuk dari
   `OnboardingResult.wallet` (satu sumber untuk jalur selesai-onboarding &
   pemulihan akun), jadi bentuk drafnya dikunci di sini: nama di-trim, tipe
   mengikuti kartu quick-pick (bukan 'Cash' untuk BCA), dan nominal tidak sah
   jatuh ke 0 — bukan NaN yang akan ditolak store. */

function resultWithWallet(wallet: { name: string; balance: number }): OnboardingResult {
  return {
    situations: ['first-jobber'],
    modules: [],
    dashboardPeriod: 'calendar',
    paydayDate: null,
    monthlyIncome: 0,
    wallet,
    firstTransaction: null,
    reminderEnabled: false,
    completedAt: '2026-12-02T00:00:00.000Z',
  }
}

describe('walletTypeOf', () => {
  it('mengikuti kartu quick-pick berdasarkan nama (tanpa peduli kapital/spasi)', () => {
    expect(walletTypeOf('BCA')).toBe('Bank')
    expect(walletTypeOf('  bca ')).toBe('Bank')
    expect(walletTypeOf('GoPay')).toBe('E-Wallet')
    expect(walletTypeOf('tunai')).toBe('Cash')
  })

  it('nama di luar daftar quick-pick → Cash (perilaku lama dipertahankan)', () => {
    expect(walletTypeOf('Dompet Pixel')).toBe('Cash')
    expect(walletTypeOf('')).toBe('Cash')
  })
})

describe('onboardingWalletDraft', () => {
  it('membentuk dompet dari langkah 2: nama di-trim, saldo & tipe ikut', () => {
    expect(onboardingWalletDraft(resultWithWallet({ name: '  BCA  ', balance: 500_000 }))).toEqual({
      name: 'BCA',
      type: 'Bank',
      opening: 500_000,
    })
  })

  it('saldo 0 tetap menghasilkan draf (rekening baru dibuka)', () => {
    expect(onboardingWalletDraft(resultWithWallet({ name: 'Jago', balance: 0 }))).toEqual({
      name: 'Jago',
      type: 'Cash',
      opening: 0,
    })
  })

  it('nominal tidak sah (negatif/pecahan) dijepit ke bilangan bulat ≥ 0', () => {
    expect(onboardingWalletDraft(resultWithWallet({ name: 'OVO', balance: -50_000 }))?.opening).toBe(0)
    expect(onboardingWalletDraft(resultWithWallet({ name: 'OVO', balance: 500_000.6 }))?.opening).toBe(
      500_001,
    )
  })

  it('dompet dari SERVER (GET /api/onboarding → wallet) dibaca dengan pembaca yang sama', () => {
    /* perangkat lain / cache dibersihkan: satu-satunya salinan ada di server */
    expect(onboardingWalletDraft({ wallet: { name: ' BCA ', balance: 500_000 } })).toEqual({
      name: 'BCA',
      type: 'Bank',
      opening: 500_000,
    })
    expect(onboardingWalletDraft({ wallet: { name: '', balance: 500_000 } })).toBeNull()
    expect(onboardingWalletDraft({})).toBeNull()
  })

  it('tanpa hasil onboarding / nama kosong → null (jangan menulis apa pun)', () => {
    expect(onboardingWalletDraft(null)).toBeNull()
    expect(onboardingWalletDraft(undefined)).toBeNull()
    expect(onboardingWalletDraft(resultWithWallet({ name: '   ', balance: 500_000 }))).toBeNull()
  })
})
