import type { Metadata } from 'next'
import dynamic from 'next/dynamic'
import { LandingFooterLp } from '@/components/landing/lp/footer'
import { LandingHeroLp } from '@/components/landing/lp/hero'
import { LandingNavbarLp } from '@/components/landing/lp/navbar'
import { LandingPurchaseToastsLazy } from '@/components/landing/lp/purchase-toasts-lazy'
import { LandingSectionDivider } from '@/components/landing/lp/section-divider'
import {
  LANDING_META,
  LANDING_SECTION_MARKERS,
  LANDING_SITE_ENTITY,
  LANDING_SOFTWARE_APP,
} from '@/lib/data/landing'

/* ── LANDING PUBLIK `/` ──────────────────────────────────────────────────────
   Landing baru (port Framer yang sekarang memakai Design System CatetInd:
   Earth Pastel + Inter). Section: navbar → hero → kalkulator uang gaib →
   mission → pricing → FAQ → footer. Semua copy + angka dibaca dari
   `lib/data/landing.ts`, `lib/data/pain-calculator.ts`
   / `lib/data/pricing.ts`; tidak ada string user-facing di JSX. Rute preview
   lama sekarang 301 ke sini. */

export const revalidate = 3600

/* ── SECTION DI BAWAH LIPATAN = CHUNK TERPISAH ───────────────────────────────
   Hero + navbar tetap di bundle awal (keduanya terlihat di frame pertama).
   Sisanya baru berguna setelah pengunjung menggulir, jadi kodenya dipecah:

     · Kalkulator Uang Gaib  → framer-motion (animate/useInView)
     · Daftar harga          → useState (pilih paket)
     · FAQ lipat             → framer-motion (AnimatePresence)
     · Umpan pembeli         → framer-motion + fetch /api/pricing/recent-purchases

   `next/dynamic` di Server Component tetap **di-SSR** (HTML lengkap untuk
   mesin pencari & tanpa layout shift), tetapi chunk JS-nya tidak lagi ikut ke
   bundel awal - jadi framer-motion (±50 KB gzip) keluar dari jalur kritis dan
   TBT turun. Ini yang membuat skrip awal landing hanya berisi navbar + hero. */
const LandingPainCalculator = dynamic(() =>
  import('@/components/landing/pain-calculator').then((m) => m.LandingPainCalculator),
)
const LandingMissionLp = dynamic(() =>
  import('@/components/landing/lp/mission').then((m) => m.LandingMissionLp),
)
const LandingPricingLp = dynamic(() =>
  import('@/components/landing/lp/pricing').then((m) => m.LandingPricingLp),
)
const LandingFaqLp = dynamic(() =>
  import('@/components/landing/lp/faq').then((m) => m.LandingFaqLp),
)

export const metadata: Metadata = {
  title: LANDING_META.title,
  description: LANDING_META.description,
  alternates: { canonical: LANDING_META.ogUrl },
  openGraph: {
    type: 'website',
    locale: LANDING_META.ogLocale,
    siteName: LANDING_META.ogSiteName,
    title: LANDING_META.ogTitle,
    description: LANDING_META.ogDescription,
    url: LANDING_META.ogUrl,
    images: [
      {
        url: LANDING_META.ogImage,
        width: LANDING_META.ogImageWidth,
        height: LANDING_META.ogImageHeight,
        alt: LANDING_META.ogImageAlt,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: LANDING_META.ogTitle,
    description: LANDING_META.ogDescription,
    images: [LANDING_META.ogImage],
  },
}

/* ── JSON-LD (structured data) ───────────────────────────────────────────────
   DUA blok, hanya untuk halaman `/`:

     1. `LANDING_SITE_ENTITY` - Organization + WebSite. Inilah yang memberi tahu
        Google bahwa situs ini milik merek "CatetInd", termasuk ejaan alternatif
        (Catetind, Catet Ind, Catet Indonesia) dan akun Instagram resminya.
        Tanpa blok ini, pencarian "catetind" hanya menemukan akun sosial -
        bukan situsnya.
     2. `LANDING_SOFTWARE_APP` - SoftwareApplication: produk, fitur, dan harga
        (harga dibaca dari `PLANS`, bukan ditulis tangan).

   Kenapa `<script>` dan bukan komponen React biasa: mesin pencari membaca
   JSON mentah dari `<script type="application/ld+json">`, dan React hanya
   mengizinkannya lewat `dangerouslySetInnerHTML`. Aman karena isinya objek
   konstanta dari repo - bukan input pengguna. `<` tetap di-escape menjadi
   `\u003c` supaya mustahil ada teks yang menutup tag lebih awal.

   TIDAK ADA `aggregateRating`: rating bintang hanya boleh dipasang kalau
   benar-benar ada ulasan pengguna yang tersimpan (lihat catatan di
   `lib/data/landing.ts`). */
function jsonLdScript(value: unknown): string {
  /* `<` di-escape jadi `\u003c` supaya JSON tidak pernah bisa menutup tag
     `<script>` lebih awal. */
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

const SITE_ENTITY_JSON_LD = jsonLdScript(LANDING_SITE_ENTITY)
const SOFTWARE_APP_JSON_LD = jsonLdScript(LANDING_SOFTWARE_APP)

export default function LandingPage() {
  return (
    <main id="top" className="w-full bg-canvas font-sans text-forest">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: SITE_ENTITY_JSON_LD }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: SOFTWARE_APP_JSON_LD }}
      />
      <LandingNavbarLp />
      <LandingHeroLp />
      <LandingSectionDivider marker={LANDING_SECTION_MARKERS.calculator} />
      <LandingPainCalculator />
      <LandingSectionDivider marker={LANDING_SECTION_MARKERS.mission} />
      <LandingMissionLp />
      <LandingSectionDivider marker={LANDING_SECTION_MARKERS.pricing} />
      <LandingPricingLp />
      <LandingSectionDivider marker={LANDING_SECTION_MARKERS.faq} />
      <LandingFaqLp />
      {/* notifikasi pembelian bergiliran (kanan/kiri bawah) - hanya di landing.
          Dimuat SETELAH interaksi pertama / 6 detik idle: dekoratif, jadi tidak
          boleh ikut jalur kritis (lihat purchase-toasts-lazy.tsx). */}
      <LandingPurchaseToastsLazy />
      <LandingFooterLp />
    </main>
  )
}
