'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Drawer } from 'vaul'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { Plus, LayoutGrid, ArrowLeftRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { matchesAnyRoute, matchesRoute } from '@/lib/route-match'
import { FEATURE_LOCK_COPY } from '@/lib/data/upgrade'
import { pageLockText, pageUnlockPlan } from '@/lib/subscription/page-access'
import { TRANSFER_DOOR_COPY } from '@/lib/data/add-wallet'
import { MOBILE_NAV_COPY } from '@/lib/data/mobile-nav'
import {
  MOBILE_MENU_GROUPS,
  MOBILE_PRIMARY_ITEMS,
  NAV_HREFS,
  type NavItem,
} from '@/lib/navigation'
import { useSubscriptionGate } from '@/components/catetind/subscription-gate-provider'
import { useUpgradeGate } from '@/components/catetind/upgrade-gate-provider'
import { TransactionBottomSheet } from '@/components/dashboard/transaction-bottom-sheet'
import { TransferFlow } from '@/components/catetind/transfer-flow'
import { NavLockBadge } from '@/components/catetind/nav-lock-badge'

/* Navigasi (tab bawah + laci "Lainnya") = SATU sumber di `lib/navigation.ts`,
   dibagi dengan sidebar desktop — dulu daftar ini ditulis dua kali dan label
   grupnya sudah melenceng antar platform (audit "Navigation Clunkiness"). */

/**
 * NAVIGASI BAWAH SELALU TAMPIL, UKURAN TETAP, SAMA DI SEMUA HALAMAN.
 *
 * PRD 2A.5 menulis nav bawah "FIXED, STICKY, selalu visible". Sempat menyimpang
 * satu langkah (nav menyingkir saat menggulir ke bawah) atas permintaan pemilik
 * produk, lalu dibalikkan: "navigasi utama di-fix aja, jangan di-hide, selalu
 * stay". Sejak itu nav ini FIXED dan selalu terlihat.
 *
 * REVISI TERBARU (keluhan "/wallet: nav bawah hilang kalau di-scroll"): perilaku
 * MENYUSUT saat menggulir (paket 75: h-16 → h-14, ikon 22px → 18px) DICABUT.
 * Nav sekarang satu tinggi dan satu bentuk di SEMUA halaman — persis yang tampil
 * di Dashboard — jadi gulir sejauh apa pun tidak mengubah apa pun.
 *
 * Perulangan auto-hide-nya TIDAK dibuang: hook murninya (`useNavAutoHide`)
 * sekarang dipakai HEADER Dashboard mobile (lihat `MobileStickyHeader`), karena
 * pemilik produk justru meminta perlakuan itu untuk header.
 */

/**
 * Halaman yang tampil TANPA navigasi app sama sekali (bottom nav + FAB):
 *   1. `/app/onboarding` — flow full-screen 3 langkah: user fokus menyelesaikan
 *      setup dan tidak bisa "kabur" sebelum data wajib terisi (inventaris #10).
 *   2. `/checkout` — halaman PUBLIK pembelian (inventaris #3): tanpa bottom nav
 *      & FAB, supaya tidak ada jalan bercabang di tengah alur membayar.
 *   3. `/login` (+ `/login/verify`) — pintu masuk PUBLIK (inventaris #8/#9):
 *      user belum tentu punya akun, jadi tidak ada gunanya menawari navigasi app
 *      yang isinya data keuangan. Tautan keluar sudah tersedia di halamannya.
 *   4. `/join/[code]` — undangan dompet bersama (inventaris #7): yang membuka
 *      biasanya BELUM punya akun (pasangan/teman), jadi navigasi app di sini
 *      cuma bikin bingung. CTA-nya sendiri sudah sticky di zona ibu jari.
 *   5. `/share/[id]` — kartu pencapaian yang dibuka dari tautan share
 *      (inventaris #16): pengunjungnya bisa siapa saja dan belum tentu punya
 *      akun. Navigasi app di atas kartu orang lain malah mengganggu — halaman
 *      ini harus terasa seperti satu kartu, bukan seperti dashboard.
 *   6. `/privacy` & `/terms` — dokumen legal PUBLIK (inventaris #4/#5): dibaca
 *      orang yang ingin tahu datanya aman sebelum daftar. Bottom nav + FAB di
 *      sini bukan cuma mengganggu bacaan panjang, tapi juga menyiratkan user
 *      sudah punya data di dalam app.
 *   7. `/` — LANDING PAGE publik (inventaris #1–#2): sejak dashboard pindah ke
 *      `/app`, root adalah halaman pemasaran. Pengunjung di sini belum punya
 *      akun, jadi navigasi app di sini salah tempat. Pencocokannya EXACT `/`
 *      (lihat `isFocusRoute` di bawah) supaya tidak menyerap `/app`, `/wallet`.
 *   8. `/registered` — halaman "Terima kasih" setelah registrasi dari landing:
 *      satu layar penutup alur, tanpa navigasi app.
 *   9. `/changelog` — riwayat rilis produk publik: dibaca seperti dokumen,
 *      bukan layar app.
 */
const FOCUS_ROUTES = [
  '/',
  /* /contact — halaman kontak publik: form WhatsApp/email, bukan app. */
  '/contact',
  /* /bantuan — Pusat Bantuan publik: artikel + kontak, tanpa sidebar app.
     Tautan "Emailmu nggak ketemu?" di /login mendarat di sini. */
  '/bantuan',
  '/registered',
  '/app/onboarding',
  '/checkout',
  '/login',
  /* `/join/[code]` = halaman undangan PUBLIK. PENTING: pencocokannya memakai
     BATAS SEGMEN (`lib/route-match.ts`), bukan `startsWith('/join')` mentah —
     dulu `/joint` (Dompet Bersama) ikut cocok dan bottom nav-nya hilang. */
  '/join',
  '/share',
  '/privacy',
  '/terms',
  '/security',
  '/changelog',
]

function NavLink({
  item,
  pathname,
}: {
  item: NavItem
  pathname: string
}) {
  const isActive = matchesRoute(pathname, item.href)
  const Icon = item.icon
  /* Tab bawah bisa ikut terkunci kalau nanti ada halaman berbayar yang naik
     jadi tab utama. Hari ini ketiganya terbuka untuk semua paket, tetapi
     penandanya disiapkan di sini supaya aturannya tidak ditulis ulang. */
  const { lockedPageCapability } = useSubscriptionGate()
  const locked = lockedPageCapability(item.href) !== null
  return (
    <Link
      href={item.href}
      aria-label={locked ? `${item.label} (terkunci)` : item.label}
      aria-current={isActive ? 'page' : undefined}
      className="flex flex-1 items-center justify-center py-3"
    >
      <span className="relative inline-flex">
        <Icon
          className={cn(
            'size-[22px]',
            isActive ? 'text-forest' : 'text-forest-muted hover:text-forest-soft',
          )}
          strokeWidth={1.8}
        />
        {locked && <NavLockBadge variant="dot" />}
      </span>
    </Link>
  )
}

export function MobileBottomNav() {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  /**
   * Alur “Pindah Dana” (paket 55). Sebelum paket ini bottom nav tidak punya
   * pintu pindah dana sama sekali: satu-satunya jalan adalah popover di kartu
   * dompet /wallet — dan aksi yang hanya hidup di menu tersembunyi adalah aksi
   * yang tidak terlihat sebagai fitur (temuan uji pemakaian 28 Sep 2026).
   * Sheet-nya SATU komponen dengan pintu lain (`TransferFlow`), jadi tidak ada
   * alur transfer kedua; `source` sengaja `null` karena dari menu ini user belum
   * memilih dompet asalnya — langkah pertamanya memilih, bukan menebak.
   */
  const [transferOpen, setTransferOpen] = useState(false)
  /* paket belum aktif → FAB ini satu-satunya pintu input dari bottom nav, jadi
     ia yang dikunci. Membaca data, pindah halaman, & menu "Lainnya" tetap jalan. */
  const { inputLocked, lockedPageCapability } = useSubscriptionGate()
  /* ── PAYWALL TERBUKA = NAV TIDAK AKTIF (keluhan pemilik produk) ────────────
     Nav ini `fixed` di atas SEMUA halaman, jadi tanpa penjaga ia tetap terlihat
     di bawah panel upgrade (dan, karena backdrop panel adalah tombol tutup,
     menyentuhnya justru menutup paywall — terbaca sebagai "nav masih aktif").
     Selama popup upgrade terbuka, nav (termasuk FAB) tidak dirender sama sekali:
     satu-satunya hal yang bisa ditekan di layar itu adalah isi panel. */
  const { isOpen: upgradeOpen } = useUpgradeGate()
  /* NAV SATU TINGGI, SATU BENTUK, DI SEMUA HALAMAN (revisi pemilik produk).
     Sebelumnya (paket 75) nav ini MENYUSUT saat digulir ke bawah (h-16 → h-14,
     ikon 22px → 18px). Di halaman panjang seperti `/wallet` efeknya terasa
     seperti nav "hilang" — padahal cuma memadat. Permintaan terbaru: nav bawah
     harus SAMA PERSIS dengan yang ada di Dashboard di SEMUA halaman, jadi
     penyusutan itu dicabut dan ukurannya dipaku. `hooks/use-nav-compact.ts`
     (beserta test fungsi murninya) tetap disimpan sebagai utilitas, tetapi
     TIDAK lagi dipakai di sini. */
  const reduceMotion = useReducedMotion()

  const menuActive = NAV_HREFS.some((href) => matchesRoute(pathname, href))
  /* Kalau ada satu saja menu di laci yang terkunci, tombol “Lainnya” diberi
     titik emas — supaya batasannya terlihat SEBELUM laci dibuka. */
  const menuHasLock = MOBILE_MENU_GROUPS.some((group) =>
    group.items.some((item) => lockedPageCapability(item.href) !== null),
  )
  /* Halaman Joint Wallet punya FAB-nya sendiri (form transaksi + split +
     privasi), jadi FAB bottom-nav disembunyikan di sana supaya tetap hanya ada
     SATU tombol tambah di layar.
       ⚠️ Dipecahkan dengan `matchesRoute`, BUKAN `startsWith('/joint')`/`/join`:
       dulu `/joint` ikut cocok dengan FOCUS_ROUTES `/join` → SELURUH bottom nav
       hilang dan yang tersisa hanya tombol `+` milik halaman Joint. */
  const isJointPage = matchesRoute(pathname, '/joint')

  /* Flow fokus (landing, onboarding & checkout) = tanpa navigasi bawah sama
     sekali: lihat catatan FOCUS_ROUTES di atas. Pencocokan WAJIB per batas
     segmen (`lib/route-match.ts`) — `/` exact supaya tidak menyerap semua
     route, dan `/join` tidak boleh menyerap `/joint`. */
  const isFocusRoute = matchesAnyRoute(pathname, FOCUS_ROUTES)

  /* Nav SELALU tampil (paket 70) dengan UKURAN TETAP (revisi terbaru):
     tidak ada auto-hide dan tidak ada penyusutan — lihat catatan di atas
     komponen. */

  if (isFocusRoute) return null
  /* paywall/popup upgrade menutupi layar → nav tidak ikut menempel di bawahnya */
  if (upgradeOpen) return null

  return (
    <>
      {/* PERFORMA (paket 86): nav ini `fixed` dan selalu terlihat saat halaman
          digulir. `backdrop-blur-xl`-nya dilepas karena blur seluas bar dihitung
          ulang tiap frame di atas konten yang bergerak — salah satu sumber frame
          drop di iOS Safari. Latar `bg-cream/95` sudah cukup pekat, jadi
          tampilannya tidak berubah berarti. (Kelas `lg:hidden` berarti blur ini
          memang selalu terbayar di HP tanpa pernah dipakai di desktop.) */}
      <nav
        aria-label={MOBILE_NAV_COPY.navAria}
        className="fixed inset-x-8 bottom-5 z-[60] mx-auto flex h-16 max-w-sm items-center rounded-full bg-cream/95 px-4 shadow-[0_24px_50px_-16px_rgba(0,0,0,0.18)] ring-1 ring-soil/12 lg:hidden"
        style={{ marginBottom: 'max(0rem, env(safe-area-inset-bottom))' }}
      >
        <NavLink item={MOBILE_PRIMARY_ITEMS[0]} pathname={pathname} />
        <NavLink item={MOBILE_PRIMARY_ITEMS[1]} pathname={pathname} />

        {/* FAB (+) Catat — langsung membuka Transaction Input Engine.
            Di /joint slot ini dikosongkan: halaman Joint punya FAB sendiri. */}
        <div className="flex flex-1 items-center justify-center">
          {isJointPage ? (
            <span aria-hidden className="size-14" />
          ) : inputLocked ? (
            /* Paket belum aktif → FAB dikunci. Sengaja TIDAK memakai
               atribut `disabled`: tombol mati yang bisu membuat user mengira
               appnya rusak. Dengan `aria-disabled` + toast, alasannya langsung
               terbaca ("Pilih paket dulu biar bisa mulai catat 🧩"). */
            <button
              type="button"
              aria-disabled="true"
              aria-label={FEATURE_LOCK_COPY.fabAria}
              onClick={() => toast(FEATURE_LOCK_COPY.inputHint)}
              className="-mt-8 flex size-14 items-center justify-center rounded-full bg-soil/[0.09] text-forest-muted ring-1 ring-soil/12 transition-transform duration-150 active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.4} />
            </button>
          ) : (
            /* FAB "Catat" memakai WARNA BRAND (keluarga forest/sage), bukan lagi
               gradien pelangi — paket 75, permintaan pemilik produk. Aksennya
               dibuat lewat inset shadow (highlight atas + bayangan dalam bawah =
               tombol terasa timbul) plus glow luar; tap-nya memakai pegas framer
               `whileTap` supaya terasa kenyal. Saat `prefers-reduced-motion`,
               pegas dimatikan dan hanya glownya yang berubah. */
            <TransactionBottomSheet
              trigger={
                <motion.button
                  type="button"
                  aria-label={MOBILE_NAV_COPY.addAria}
                  whileTap={reduceMotion ? undefined : { scale: 0.9 }}
                  whileHover={reduceMotion ? undefined : { scale: 1.05 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 17 }}
                  className="group -mt-8 flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-forest-soft to-forest text-mint ring-1 ring-forest/30 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.28),inset_0_-3px_8px_rgba(0,0,0,0.35),0_12px_28px_-10px_rgba(0,0,0,0.75)] transition-shadow duration-200 hover:shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),inset_0_-3px_8px_rgba(0,0,0,0.3),0_16px_34px_-10px_rgba(0,0,0,0.9)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/40 focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
                >
                  <Plus
                    className="size-6 transition-transform duration-200 group-active:scale-90"
                    strokeWidth={2.6}
                  />
                </motion.button>
              }
            />
          )}
        </div>

        <NavLink item={MOBILE_PRIMARY_ITEMS[2]} pathname={pathname} />

        {/* Lainnya — buka vaul bottom sheet menu sekunder */}
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={MOBILE_NAV_COPY.moreAria}
          className="flex flex-1 items-center justify-center py-3"
        >
          <span className="relative inline-flex">
            <LayoutGrid
              className={cn(
                'size-[22px]',
                menuActive ? 'text-forest' : 'text-forest-muted hover:text-forest-soft',
              )}
              strokeWidth={1.8}
            />
            {menuHasLock && <NavLockBadge variant="dot" />}
          </span>
        </button>
      </nav>

      {/* Laci menu sekunder — struktur sama dengan sidebar desktop */}
      <Drawer.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[70] bg-soil/40" />
          <Drawer.Content
            aria-label="Menu lainnya"
            className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[85vh] w-full max-w-md flex-col rounded-t-[2rem] bg-cream shadow-2xl outline-none"
          >
            {/* drag handle khas Vaul */}
            <div className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-oat" />

            <div className="overflow-y-auto px-6 pb-10 pt-4" data-lenis-prevent>
              <Drawer.Title className="text-center text-base font-medium tracking-tight text-forest">
                Lainnya
              </Drawer.Title>
              <Drawer.Description className="sr-only">
                Menu sekunder CatetInd
              </Drawer.Description>

              {/* ── AKSI CEPAT: PINDAH DANA (paket 55) ──────────────────────
                  Bukan Link, karena ia membuka alur (sheet), bukan pindah
                  halaman — dan menutup laci ini lebih dulu supaya dua lapisan
                  sheet tidak bertumpuk di layar kecil. */}
              <section className="mt-6">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-forest-muted">
                  {TRANSFER_DOOR_COPY.menuGroupLabel}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false)
                    setTransferOpen(true)
                  }}
                  className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-soil/[0.03] px-3.5 py-3.5 text-left transition-all duration-150 hover:bg-soil/[0.11] active:scale-[0.99]"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sage text-forest">
                    <ArrowLeftRight className="size-[18px]" strokeWidth={2.2} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-forest">
                      {TRANSFER_DOOR_COPY.menuLabel}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-forest-muted">
                      {TRANSFER_DOOR_COPY.menuHint}
                    </span>
                  </span>
                </button>
              </section>

              {MOBILE_MENU_GROUPS.map((group) => (
                <section key={group.label} className="mt-6">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-forest-muted">
                    {group.label}
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2.5">
                    {group.items.map(({ href, icon: Icon, label }) => {
                      const isActive = matchesRoute(pathname, href)
                      /* Menu terkunci tetap DITAMPILKAN (bukan disembunyikan):
                         batasannya harus terlihat, bukan baru terasa setelah
                         ditekan. Kliknya sudah dicegat `UpgradeGateProvider`. */
                      const locked = lockedPageCapability(href) !== null
                      const lockText = locked ? pageLockText(href) : null
                      const unlockPlan = locked ? pageUnlockPlan(href) : null
                      const unlockName =
                        unlockPlan?.name.replace(/^paket\s+/i, '') ?? 'paket lebih tinggi'
                      return (
                        <Link
                          key={href}
                          href={href}
                          onClick={() => setMenuOpen(false)}
                          /* `title` hanya membawa ALASAN TERKUNCI. Deskripsi
                             tujuan ("Saldo semua dompet", "Jatah harian &
                             celengan", …) tidak lagi dipakai di mana pun —
                             lihat catatan di bawah. */
                          title={lockText ?? undefined}
                          aria-label={lockText ? `${label} (${lockText})` : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          className={cn(
                            'relative flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3.5 text-center transition-all duration-150 active:scale-95',
                            isActive
                              ? 'bg-brand/25 font-medium text-forest'
                              : 'bg-soil/[0.03] font-medium text-forest-muted hover:bg-soil/[0.11]',
                          )}
                        >
                          <span className="relative inline-flex">
                            <Icon className="size-6 text-forest" />
                            {locked && <NavLockBadge variant="dot" />}
                          </span>
                          <span className="text-xs font-medium leading-tight">
                            {label}
                          </span>
                          {/* ── CAPTION TIAP TILE DIHAPUS (permintaan pemilik produk)
                              Dulu setiap tile punya baris keterangan satu-baris
                              ("Saldo semua dompet", "Jatah harian & celengan",
                              "Pengingat jatuh tempo", …). Aturannya sekarang:
                              tile = IKON + NAMA. Nama halaman sudah menjelaskan
                              dirinya, dan delapan baris caption kecil membuat laci
                              ini terbaca seperti daftar dokumentasi, bukan menu.
                              `hint` di `lib/navigation.ts` tetap disimpan (dipakai
                              `title` di tempat lain/kelak), hanya berhenti
                              dirender di sini.

                              SATU baris tetap ada: keterangan paket pembuka saat
                              menunya TERKUNCI ("Buka di Sultan"). Itu status, bukan
                              caption — tanpa baris itu gemboknya jadi misteri. */}
                          {locked && (
                            <span className="text-[10px] font-semibold leading-snug text-daisy-deep">
                              {`Buka di ${unlockName}`}
                            </span>
                          )}
                        </Link>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* alur pindah dana dari menu “Lainnya” — asal BELUM dipilih, jadi sheet
          membuka langkah 1 (pemilih dompet asal) lebih dulu (paket 55) */}
      <TransferFlow open={transferOpen} onOpenChange={setTransferOpen} />
    </>
  )
}
