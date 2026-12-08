'use client'

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { useSessionUser } from '@/hooks/use-session-user'
import { activateAccount } from '@/lib/account-scope'
import { isPublicRoute } from '@/lib/public-routes'

/* ── GERBANG CAKUPAN AKUN (paket 109) ────────────────────────────────────────
   Satu tempat yang memastikan penyimpanan browser & ingatan app benar-benar
   milik akun yang sedang masuk SEBELUM satu pun layar app dirender.

   Kenapa harus berupa gerbang, bukan `useEffect` biasa:
     · `SettingsSync` (di dalam `app/layout.tsx`) membaca localStorage lalu
       MENDORONG nilainya ke server. Kalau ia berjalan lebih dulu sementara
       penyimpanan masih berisi data akun sebelumnya, angka akun lama naik ke
       akun baru - pencemaran yang tidak bisa dibatalkan dari layar.
     · Karena itu anak-anak gerbang ini TIDAK dirender selama cakupan belum
       ditetapkan. Kalau `activateAccount()` menyatakan penyimpanan berpindah
       tangan, halaman dimuat ulang lebih dulu (ingatan modul ikut kosong),
       baru app dirender - jadi tidak ada satu frame pun angka akun lain.

   Sesi yang TIDAK terbaca (`loaded && !user`) sengaja TIDAK dianggap "keluar":
   satu request gagal bukan alasan memarkir data user. Middleware yang mengurus
   sesi yang benar-benar berakhir; tombol Keluar memanggil `releaseAccount()`.
   ────────────────────────────────────────────────────────────────────────── */

/**
 * `useLayoutEffect` TIDAK BOLEH dipanggil saat render server (React mencetak
 * peringatan untuk itu). Komponen ini ikut di-SSR, jadi di server ia turun
 * menjadi `useEffect` - yang memang tidak dijalankan saat SSR. Di browser ia
 * tetap layout effect, sehingga penataan penyimpanan selesai SEBELUM frame
 * pertama dicat.
 */
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export function AccountScope({
  children,
  serverUserId = null,
}: {
  children: ReactNode
  /**
   * Id user hasil verifikasi middleware (`ACTIVE_ACCOUNT_HEADER`), dibaca
   * `app/(app)/layout.tsx` dan dioper ke sini.
   *
   * Kalau ADA, gerbang ini tidak perlu menunggu `/api/session`: penyimpanan bisa
   * ditata saat mount dan app langsung dirender. Kalau TIDAK ada (dibuka di luar
   * middleware, preview, atau build tanpa Supabase), jalur lama tetap dipakai -
   * jadi tidak ada satu pun asumsi baru tentang identitas user.
   */
  serverUserId?: string | null
}) {
  const pathname = usePathname()
  const publicRoute = isPublicRoute(pathname)
  const { user, loaded } = useSessionUser()
  const userId = user?.id ?? null
  /** false = app belum boleh dirender (cakupan akun belum pasti) */
  const [ready, setReady] = useState(false)

  /* ── JALUR CEPAT: ID USER SUDAH DIKIRIM SERVER ───────────────────────────────
     `useLayoutEffect` dipilih (bukan `useEffect`) supaya penyimpanan ditata
     SEBELUM frame pertama dicat: user tidak melihat satu frame layar kosong
     hanya karena menunggu effect. Tidak ada hydration mismatch, karena render
     pertama di server DAN di klien sama-sama `ready = false` - yang berbeda
     hanya momen sesudah commit, dan itu memang belum pernah terlihat user.

     Urutannya tetap sama seperti jalur lama: tata penyimpanan (parkir/pulih)
     LEBIH DULU, baru render. Kalau `activateAccount()` menyatakan penyimpanan
     berpindah tangan di dokumen yang sudah dipakai, halaman dimuat ulang dan
     tidak ada satu frame pun angka akun lama. */
  useIsomorphicLayoutEffect(() => {
    if (publicRoute) return
    if (!serverUserId) return
    const outcome = activateAccount(serverUserId)
    if (outcome.needsReload) {
      window.location.reload()
      return
    }
    setReady(true)
  }, [publicRoute, serverUserId])

  /* ── JALUR LAMA: TANPA ID DARI SERVER → tunggu `/api/session` ────────────────
     Tetap dipertahankan apa adanya sebagai cadangan (lihat catatan di atas). */
  useEffect(() => {
    if (publicRoute) {
      setReady(true)
      return
    }
    if (serverUserId) return
    if (!loaded) return
    if (!userId) {
      /* identitas tidak terbaca ≠ keluar: jangan sentuh penyimpanan */
      setReady(true)
      return
    }
    const outcome = activateAccount(userId)
    if (outcome.needsReload) {
      /* jangan render apa pun: muat ulang supaya seluruh modul lahir dari
         penyimpanan akun yang benar */
      window.location.reload()
      return
    }
    setReady(true)
  }, [publicRoute, loaded, userId, serverUserId])

  if (publicRoute) return <>{children}</>
  if (!ready) {
    /* latar netral, bukan layar putih kosong: tanpa id user dari server, gerbang
       ini masih perlu satu putaran `/api/session` (jalur cadangan), dan kedipan
       putih penuh terbaca seperti app rusak */
    return <div className="min-h-dvh w-full bg-cream" aria-busy="true" />
  }
  return <>{children}</>
}
