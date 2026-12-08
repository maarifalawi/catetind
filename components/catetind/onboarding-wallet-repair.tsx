'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import {
  isOnboardingRoute,
  onboardingWalletDraft,
  readOnboardingResult,
  type OnboardingWalletDraft,
  type OnboardingWalletSource,
} from '@/lib/onboarding'
import {
  ensureWalletAccount,
  flushMoneyQueues,
  isAccountEmpty,
  useMoneyStore,
} from '@/lib/money/store'

/* ── PEMULIH DOMPET ONBOARDING ───────────────────────────────────────────────
   Bug yang ditutup: langkah 2 onboarding mengumpulkan NAMA DOMPET + SALDO AWAL,
   tetapi dompet itu dulu baru ditulis ke ledger di dalam langkah 3. User yang
   memilih "Lewati dulu, catat nanti" selesai onboarding tanpa satu dompet pun -
   500k yang ia isi tidak pernah jadi saldo, dan Home menampilkan keadaan kosong.

   Jalur utamanya sudah diperbaiki (`onboarding-flow.tsx` → `finishOnboarding()`
   selalu menulis dompet). Komponen ini menutup akun yang SUDAH terlanjur kosong,
   dengan DUA sumber:
     1. `catet-onboarding` di perangkat ini (jalur cepat, tanpa jaringan);
     2. `GET /api/onboarding` → `wallet` (server), dipakai saat cache perangkat
        hilang: ganti HP, browser lain, atau data situs dibersihkan.
   Dompet yang dibuat dari jalur mana pun langsung dikirim ke server
   (`flushMoneyQueues`), jadi perangkat lain melihat angka yang sama.

   PAGAR (semuanya penting, supaya tidak ada data yang "lahir" tanpa izin):
     · menunggu `snapshot.hydrated` - sebelum itu "kosong" belum tentu kosong;
     · hanya saat `isAccountEmpty()` - akun yang sudah punya dompet/catatan tidak
       pernah disentuh;
     · `snapshot.purged` → BERHENTI. Akun yang baru dihapus user tidak boleh diisi
       ulang oleh hasil onboarding lama (janji "Hapus Akun");
     · `removedWalletIds` tidak kosong → BERHENTI. User pernah menghapus dompet
       sendiri; membuatnya lagi = menghidupkan data yang ia buang;
     · TIDAK jalan di `/app/onboarding` - user sedang mengisi datanya sendiri;
     · sekali per pemuatan halaman, dan `ensureWalletAccount()` sendiri idempoten
       (saldo dompet yang sudah ada tidak pernah ditimpa).

   Tidak merender apa pun: ini perbaikan data, bukan bagian tampilan. */

/** balasan `GET /api/onboarding` - hanya field yang dipakai di sini */
interface ServerOnboardingStatus {
  ok?: boolean
  wallet?: { name?: unknown; balance?: unknown } | null
}

export function OnboardingWalletRepair() {
  const snapshot = useMoneyStore()
  const pathname = usePathname()
  /** sudah mencoba menulis dompet di halaman ini */
  const attempted = useRef(false)
  /** sudah menanyakan server di halaman ini (jangan menembak tiap navigasi) */
  const serverChecked = useRef(false)

  useEffect(() => {
    if (attempted.current) return
    if (!snapshot.hydrated) return
    if (snapshot.purged) return
    if (snapshot.removedWalletIds.length > 0) return
    if (isOnboardingRoute(pathname)) return
    if (!isAccountEmpty(snapshot)) return

    /** `true` = dompet berhasil dipastikan ada */
    const repair = (draft: OnboardingWalletDraft | null): boolean => {
      if (!draft) return false
      attempted.current = true
      const wallet = ensureWalletAccount({
        name: draft.name,
        type: draft.type,
        opening: draft.opening,
        context: 'pribadi',
      })
      if (!wallet) return false
      /* dompet ini belum tentu ada di server: dorong antreannya sekarang */
      void flushMoneyQueues()
      return true
    }

    /* 1 · hasil onboarding di perangkat ini */
    if (repair(onboardingWalletDraft(readOnboardingResult()))) return

    /* 2 · cadangan server - untuk perangkat yang cache-nya tidak punya hasil
       onboarding. `serverChecked` menjaga satu request per pemuatan halaman. */
    if (serverChecked.current) return
    serverChecked.current = true
    let cancelled = false
    void (async () => {
      const remote = await readServerOnboardingWallet()
      if (cancelled) return
      repair(onboardingWalletDraft(remote))
    })()
    return () => {
      cancelled = true
    }
  }, [snapshot, pathname])

  return null
}

/**
 * Dompet dari `GET /api/onboarding` dalam bentuk yang diterima
 * `onboardingWalletDraft()`. `null` = tanpa sesi / backend tidak menjawab /
 * payload-nya tidak memuat dompet.
 */
async function readServerOnboardingWallet(): Promise<OnboardingWalletSource | null> {
  try {
    const res = await fetch('/api/onboarding', { cache: 'no-store' })
    if (!res.ok) return null
    const body = (await res.json().catch(() => null)) as ServerOnboardingStatus | null
    if (!body?.wallet) return null
    return { wallet: body.wallet }
  } catch {
    return null
  }
}

