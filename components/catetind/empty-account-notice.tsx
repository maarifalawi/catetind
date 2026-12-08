'use client'

import Link from 'next/link'
import { EMPTY_ACCOUNT_COPY, FRESH_ACCOUNT_COPY } from '@/lib/data/account'
import { isAccountEmpty, useMoneyStore } from '@/lib/money/store'
import { onboardingRestartHref } from '@/lib/onboarding'

/* ── KEADAAN KOSONG DI HOME ──────────────────────────────────────────────────
   Dua keadaan, dua kalimat, satu tombol masing-masing:
     · akun baru / belum punya dompet → `FRESH_ACCOUNT_COPY` ("Belum ada dompet");
     · akun yang dihapus user (`snapshot.purged`) → `EMPTY_ACCOUNT_COPY`.

   Sebelumnya kartu ini selalu berbunyi "Akun ini kosong, datanya sudah dihapus",
   termasuk untuk user yang baru selesai onboarding. Itu klaim palsu dan bikin
   user mengira datanya hilang.

   Aturan visual: nol ikon hiasan, nol paragraf ketiga. Judul + satu kalimat +
   tombol, sesuai keputusan produk "zero fluff".

   Tautan setup ulang wajib `onboardingRestartHref()` (`?ulang=1`). Tanpa penanda
   itu `OnboardingGate` melihat status "sudah onboarding" lalu
   `router.replace('/app')` - di mata user tombolnya cuma me-refresh.

   PAGAR HIDRASI: selama cache perangkat & server belum selesai dibaca
   (`snapshot.hydrated === false`), kartu ini TIDAK dirender - kalau tidak,
   setiap refresh menampilkan "kosong" sekejap padahal datanya masih dibaca.
   ────────────────────────────────────────────────────────────────────────── */

export function EmptyAccountNotice() {
  const snapshot = useMoneyStore()
  if (!snapshot.hydrated) return null
  if (!isAccountEmpty(snapshot)) return null

  const copy = snapshot.purged ? EMPTY_ACCOUNT_COPY : FRESH_ACCOUNT_COPY
  const href = snapshot.purged ? onboardingRestartHref() : FRESH_ACCOUNT_COPY.href

  return (
    <section
      role="status"
      aria-live="polite"
      className="mt-5 rounded-[1.75rem] bg-cream p-5 ring-1 ring-soil/12 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[16px] font-medium text-forest">{copy.title}</p>
          <p className="mt-1 text-[14px] leading-relaxed text-forest-muted">{copy.body}</p>
        </div>

        <Link
          href={href}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-forest px-5 py-3 text-sm font-medium text-mint transition-colors hover:bg-forest-soft"
        >
          {copy.cta}
        </Link>
      </div>
    </section>
  )
}
