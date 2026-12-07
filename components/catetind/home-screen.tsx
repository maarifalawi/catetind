'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { ArrowRight, Search } from 'lucide-react'
import { ScreenShell } from './screen-shell'
import { WalletCardStack } from './wallet-card-stack'
import { DailyHudCard } from './daily-hud-card'
import { DailyNudge } from './daily-nudge'
import { GlobalPrivacyToggle } from './global-privacy-toggle'
import { NotificationBell } from './notification-bell'
import { PlantWidget } from './plant-widget'
import { ContextMenu } from './context-menu'
import { ChoicePills } from './budget-sheet'
import { useMoneyContext } from './money-context-provider'
import { WeeklyRecapBanner } from './weekly-recap-banner'
import { WeeklyRecapModal } from './weekly-recap-modal'
import { HomeBanners } from './home-banner'
import { EmptyAccountNotice } from './empty-account-notice'
import { MonthlyReviewModal } from './monthly-review-modal'
import { MonthlyTargetCard } from './monthly-target-card'
import { MilestoneCelebration } from './milestone-celebration'
import { useMonthlyReview } from '@/hooks/use-monthly-review'
import { useMilestoneCelebration } from '@/hooks/use-milestone-celebration'
import { useOnboardingGateStatus } from './onboarding-gate'
import { MyGoalsCard } from './my-goals-card'
import { RecentTransactionsCard } from './recent-transactions-card'
import { OverviewPanel } from './overview-panel'
import { SkeletonCard } from './screen-skeleton'
import { cashTotal, recordedTransactions, useMoneyStore } from '@/lib/money/store'
import type { DeckSelection } from '@/lib/wallets'
import { HISTORY_SEARCH_PARAM, historySearchHref } from '@/lib/data/history'
import { milestoneStateFromRecords } from '@/lib/data/milestones'
import { useTodayISO } from '@/lib/use-today-iso'
import { HOME_HEADER_COPY, greetingNameOf } from '@/lib/data/home'
import { CONTEXT_MENU_COPY, contextOptionsFor } from '@/lib/data/money-context'
import { useSessionUser } from '@/hooks/use-session-user'

/* ── KARTU GRAFIK DIKELUARKAN DARI CHUNK HALAMAN (performa mobile) ────────────
   `recharts` adalah dependensi terberat di Dashboard dan dipakai dua kartu:
   Arus Uang (AreaChart) dan Distribusi Pengeluaran (PieChart). Sebelum ini
   keduanya diimpor langsung, sehingga browser WAJIB mengunduh + mem-parse
   recharts sebelum dashboard bisa dipakai — bagian yang paling terasa di HP
   ("buka web, loading selesai, tapi elemen belum muncul semua").

   Keduanya sekarang punya chunk sendiri. Yang tampil lebih dulu adalah kerangka
   setinggi kartunya (`SkeletonCard`), lalu grafiknya masuk. `ssr:false` dipakai
   dengan sengaja: recharts tetap butuh mengukur DOM (`ResponsiveContainer`)
   sebelum bisa menggambar apa pun, jadi versi server-nya memang tidak menambah
   apa-apa selain HTML kosong.

   CATATAN: kartu lain (dompet, jatah, transaksi, celengan, puzzle) TIDAK
   dipindahkan ke `dynamic` — isinya data user dan harus ikut HTML pertama
   supaya tidak ada tambahan "konten telat muncul". */
const ChartSkeleton = ({ lines = 3 }: { lines?: number }) => (
  <SkeletonCard className="h-full min-h-[18rem]" lines={lines} />
)
const CashFlowCard = dynamic(() => import('./cash-flow-card').then((m) => m.CashFlowCard), {
  ssr: false,
  loading: () => <ChartSkeleton />,
})
const ExpenseDistributionCard = dynamic(
  () => import('./expense-distribution-card').then((m) => m.ExpenseDistributionCard),
  { ssr: false, loading: () => <ChartSkeleton lines={4} /> },
)

export function HomeScreen() {
  const [overviewOpen, setOverviewOpen] = useState(false)
  /* Kartu mana yang dipencet di deck dompet — panel "Your Balance Overview"
     mengikuti pilihan ini (kartu A → saldo A, kartu B → saldo B). Nilai awal =
     kartu "Semua Dompet"; totalnya dihitung ulang dari store setiap render, jadi
     ikut berubah begitu ada baris ledger baru (catatan, koreksi saldo). */
  const [overviewSelection, setOverviewSelection] = useState<DeckSelection | null>(null)
  /* konteks uang (Pribadi/Keluarga/Bersama) kini GLOBAL (audit UX #6) — satu
     sumber kebenaran yang sama dengan switcher di Sidebar, bukan state lokal. */
  const { context: moneyCtx, setContext, availableContexts } = useMoneyContext()
  /* opsi pemilih konteks (paket 87): hanya konteks yang tersedia. Kosong/gagal
     satu artinya user cuma memakai "Pribadi" → pemilihnya disembunyikan. */
  const contextOptions = useMemo(() => contextOptionsFor(availableContexts), [availableContexts])
  const [recapOpen, setRecapOpen] = useState(false)
  const [now, setNow] = useState<Date | null>(null)
  /* kata kunci kolom cari di header desktop. Controlled (value + onChange)
     SENGAJA: kolom ini dulu uncontrolled tanpa handler sama sekali, jadi huruf
     yang diketik user tidak pernah dipakai apa pun. Sekarang isinya dikirim ke
     halaman Riwayat (lihat handleSearchSubmit). */
  const [searchQuery, setSearchQuery] = useState('')
  const router = useRouter()
  /* ── NAMA SAPAAN DARI SESI (bukan nama contoh) ────────────────────────────
     Dulu judul di bawah menulis literal `Jon` untuk semua user — persis pola
     "identitas orang lain di layar user" yang sudah diperbaiki di sidebar &
     Pengaturan (audit K4). Sekarang nama dibaca dari `/api/session` lewat hook
     yang sama; selama belum terbaca (atau memang tanpa sesi), sapaan tampil
     TANPA nama — bukan menebak "Jon". */
  const { user } = useSessionUser()
  const greetingName = greetingNameOf(user?.name)

  useEffect(() => {
    /* Jam perangkat dibaca SETELAH mount (hidrasi aman) DAN diperbarui tiap
       menit. Dulu nilainya dipasang sekali saja, jadi sapaan menempel di
       "Selamat pagi" sepanjang tab dibiarkan terbuka — keluhan nyata pemilik
       produk: "udah sore, tulisannya masih selamat pagi". Satu interval kecil
       di komponen ini cukup: ia satu-satunya pemakai `now`. */
    const tick = () => setNow(new Date())
    tick()
    const timer = window.setInterval(tick, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const snapshot = useMoneyStore()
  /* Deck dompet & total saldonya dari SATU store uang. Dulu Home menjumlahkan
     daftar dompet versi Home (Rp 4.309.573) sementara Dompet & Kekayaan memakai
     daftar versi halaman Dompet (Rp 1.850.000) — dua angka untuk satu user
     (temuan audit #1 & #2). Sekarang angkanya turunan `opening + Σ baris ledger`.

     PAKET 44 — konteks uang TIDAK LAGI menyentuh angka total:
       · `total`        = `cashTotal(snapshot)` = SELURUH dompet, sama dengan
                          hero `/wallet` & kas likuid Kekayaan;
       · `contextWallets` = daftar dompet KONTEKS AKTIF (chip jumlah dompet) —
                             angka yang SAMA dengan deck & badge /wallet.
     PAKET 64 menghapus baris rumus kecil di header (label dompet pribadi +
     penegas bahwa total berasal dari seluruh dompet): chip di bawah Context
     Switcher cukup memuat dua fakta ringan (jumlah dompet & jumlah transaksi),
     dan angka total sudah punya tempatnya sendiri di kartu dompet + Overview. */
  /* PAKET 70 — `contextWallets` & `transactions` DIHAPUS bersama chip
     "N dompet · N transaksi". `total` tetap: ia dipakai panel Overview sebagai
     angka SELURUH dompet (konteks uang tidak pernah menyentuhnya). */
  const total = useMemo(() => cashTotal(snapshot), [snapshot])

  const hour = now?.getHours() ?? 12
  /* SAPAAN DINAMIS — mengikuti jam di perangkat user, dan bunyinya seperti
     sahabat yang baru masuk ruangan, bukan seperti pengumuman kantor.

     Dulu semuanya "Selamat pagi/siang/sore/malam" — benar, tapi dingin, dan
     tidak membawa satu pun rasa. Sekarang tiap waktu punya kalimatnya sendiri
     dengan emoji yang ikut berubah, jadi sapaan terasa hidup tanpa perlu data
     uang apa pun (tidak ada angka yang bisa salah di sini).

     `!now` = render server sebelum jam perangkat terbaca → "Hai" (netral).
     Jangan pernah menebak waktu di server: server berada di zona waktu lain,
     dan sapaan yang berubah sendiri setelah hidrasi adalah bug yang sudah
     pernah terjadi di app ini. */
  const sapaan = !now
    ? 'Hai'
    : hour < 4
      ? 'Masih melek'
      : hour < 11
        ? 'Pagi'
        : hour < 15
          ? 'Siang'
          : hour < 19
            ? 'Sore'
            : 'Malam'
  /** emoji ikut waktu — pagi matahari, malam bulan; sisanya daun brand */
  const sapaanEmoji = !now ? '🧩' : hour < 4 ? '🌙' : hour < 11 ? '☀️' : hour < 19 ? '🧩' : '🌙'

  /* CATATAN PERFORMA — efek "background zoom-out" (scale + opacity ke seluruh
     dashboard) SENGAJA DIHAPUS. Alasannya: begitu seluruh halaman di-scale atau
     di-opacity, Chromium tidak bisa memakai ulang hasil render kartu-kartu
     ber-`backdrop-blur` di dalamnya (deck dompet), sehingga SELURUH halaman
     di-raster ulang tiap frame selama 500ms — persis yang bikin animasi
     buka/tutup Overview & Rekap terasa patah-patah. Fokus user sekarang dijaga
     oleh lapisan gelap milik panel itu sendiri (bg-ink/50 di overview-panel.tsx
     & weekly-recap-modal.tsx), yang biayanya jauh lebih murah. */

  /* Handler stabil (useCallback): dipakai sebagai props kartu yang sudah
     dibungkus `memo`, supaya klik popup tidak memicu re-render dashboard.
     Bonus: effect di OverviewPanel/WeeklyRecapModal yang bergantung pada
     `onClose` juga tidak ikut jalan ulang tiap render. */
  const handleDeckOpen = useCallback((selection: DeckSelection) => {
    setOverviewSelection(selection)
    setOverviewOpen(true)
  }, [])
  const closeOverview = useCallback(() => setOverviewOpen(false), [])
  const openRecap = useCallback(() => setRecapOpen(true), [])
  const closeRecap = useCallback(() => setRecapOpen(false), [])

  /* Cari transaksi dari Home = PINDAH ke halaman yang punya pencariannya,
     membawa kata kuncinya (`/history?q=...`). Dulu kolom di header cuma hiasan:
     bisa diketik, tapi tidak ada satu pun yang membacanya. Sekarang Enter atau
     tombol kirim benar-benar menyaring daftar di /history — halaman itu membaca
     `?q=` lewat prop server (app/history/page.tsx).
     Kata kunci kosong tidak dikirim: user dibawa ke Riwayat apa adanya, bukan ke
     pencarian kosong dengan URL yang berisi `q=`. */
  const handleSearchSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const query = searchQuery.trim()
      router.push(query ? historySearchHref(query) : '/history')
    },
    [router, searchQuery],
  )
  /* ritual bulanan (task 15): trigger tanggal 1–3 + target tersimpan.
     Logikanya juga di hook; Home cuma memasang kartu & modalnya.

     ── KENAPA MENUNGGU GERBANG ONBOARDING ────────────────────────────────────
     Gerbang onboarding masih memeriksa status saat halaman ini pertama hidup
     (dan sengaja TIDAK menahan render). Kalau ritual bulanan langsung menyala,
     user yang baru selesai bayar melihat popup "Bulan baru, lembaran baru"
     sekejap sebelum dipindahkan ke `/app/onboarding` — kedipan yang terasa
     seperti bug. Jadi overlay OTOMATIS (bulanan & perayaan) baru boleh muncul
     setelah statusnya pasti `done`; pintu manual (kartu Target) tetap hidup
     kapan saja. */
  const onboardingStatus = useOnboardingGateStatus()
  const overlaysAllowed = onboardingStatus === 'done'
  const monthly = useMonthlyReview({ auto: overlaysAllowed })
  /* perayaan milestone (inventaris #k, task 16): streak 7/14/21/30 dari state
     mock `lib/data/milestones.ts`. Logikanya di hook — Home cuma memasang
     overlay & meneruskan pintu "Lihat perayaan" ke Plant Detail. */
  /* ── PERAYAAN MILESTONE DARI CATATAN NYATA ────────────────────────────────
     Dulu hook ini dipanggil tanpa argumen, jadi ia memakai `MILESTONE_STATE`
     (streak 7 hari contoh) dan akun yang baru dibuat langsung disambut
     perayaan "Minggu pertama!". Sekarang angkanya dihitung dari baris ledger
     milik user; tanpa catatan sama sekali, tidak ada yang dirayakan. */
  const todayISO = useTodayISO()
  const milestoneState = useMemo(
    () => milestoneStateFromRecords(recordedTransactions(snapshot), todayISO),
    [snapshot, todayISO],
  )
  const celebration = useMilestoneCelebration(milestoneState, { auto: overlaysAllowed })

  /* "Atur target nabung" di recap mingguan menyambung ke alur target yang SUDAH
     ada di app (modal Target bulanan yang dikelola `useMonthlyReview`). Recap
     ditutup DULU supaya tidak ada dua overlay bertumpuk — aturan yang sama
     dengan `monthly.open && !renewal.open` di bawah. `monthly.openModal` diambil
     sebagai variabel supaya callback ini stabil antar render. */
  const openMonthlyTarget = monthly.openModal
  const handleSetRecapTarget = useCallback(() => {
    setRecapOpen(false)
    openMonthlyTarget()
  }, [openMonthlyTarget])
  /* Perayaan MENUNGGU popup lain tutup dulu: jangan dua overlay bertumpuk di
     layar yang sama (pola yang sama dengan `monthly.open`). */
  const celebrationBlocked = monthly.open || overviewOpen || recapOpen

  return (
    <ScreenShell>
      {/* ── LEBAR KOLOM KONTEN — DIPEGANG `ScreenShell` ─────────────────────────
          Dashboard TIDAK LAGI memasang `max-w-[1400px]` + `mx-auto` sendiri.
          Batas kiri-kanan sekarang satu untuk SEMUA halaman app dan dipegang
          `screen-shell.tsx`, karena dulu hanya Dashboard & Kekayaan yang
          dibatasi 1.400 px sementara halaman lain selebar penuh — jadi di layar
          lebar tepi Dashboard tidak segaris dengan halaman lain (dan isinya
          terlihat lebih kecil dari seharusnya). Pembungkus di sini cukup
          `w-full` supaya seluruh baris dashboard (notifikasi keadaan kosong,
          sapaan + cluster aksi, dan bento grid) tetap berbagi satu tepi. */}
      <div className="w-full">
        {/* PAKET 75: header mobile MILIK DASHBOARD DIHAPUS. Dulu di sini ada
            `MobileStickyHeader` dengan logo + tombol mata + lonceng + hamburger +
            AVATAR. Sekarang semuanya disediakan SATU header mobile GLOBAL yang
            dirender `ScreenShell` (`app-mobile-header`) untuk semua halaman —
            termasuk Dashboard — dan avatar profilnya dicabut (permintaan produk).
            Isi halaman ini mulai dari baris konteks di bawah. */}
        {/* switcher konteks — state GLOBAL (audit UX #6).
            PAKET 87 (permintaan pemilik produk): di MOBILE switcher TIDAK LAGI
            duduk di barisnya sendiri DI ATAS kartu dompet. Ia turun ke DALAM
            panel dompet sebagai pill pilih-satu — lihat `ChoicePills` di sel
            "DOMPET" pada grid di bawah, tepat di bawah tumpukan kartu. Di
            DESKTOP ia tetap di cluster aksi, tepat DI SAMPING kolom search
            (`ContextMenu`, paket 65); blok "Konteks Uang" lama sudah dihapus dari
            Sidebar (audit 46). Sengaja TIDAK sticky: saat di-scroll ia ikut naik. */}
        {/* Metadata ringkas — PAKET 70: chip "N dompet · N transaksi" DIHAPUS
            dari Dashboard (mobile maupun desktop) atas permintaan pemilik produk:
            dua angka itu bukan keputusan yang diambil user di layar ini, dan jumlah
            transaksinya menyesatkan karena daftar di layar ini cuma 7 hari terakhir.
            Definisi HOME_TOTAL_COPY.walletsChip/transactionsChip tetap ada di
            lib/data/home.ts — dipakai halaman Dompet & Akun. */}
        {/* keadaan kosong: hanya muncul setelah akun dihapus / benar-benar kosong
            — lihat komponennya untuk alasan mengapa satu kalimat ini wajib ada */}
        <EmptyAccountNotice />
        {/* Jarak atas header: `mt-4` di MOBILE (isinya kosong di sana — sapaan &
            cluster aksi `hidden` — jadi jarak sebenarnya dipegang grid), `lg:mt-6`
            di DESKTOP supaya ritmenya sama dengan jarak antar-baris grid.
            `items-center` + TIDAK ada elemen kosong di bawah h1: dulu ada div
            meta ber-`lg:mt-3` yang tingginya 0 tapi tetap menambah margin 12px,
            sehingga cluster aksi turun ~6px dari garis tengah sapaan — terlihat
            "miring" di layar lebar. */}
        <div className="mt-4 lg:mt-6 lg:flex lg:items-center lg:justify-between lg:gap-8">
          <div className="min-w-0">
            {/* sapaan khusus desktop — di mobile blok ini dihilangkan supaya user
                langsung sampai ke kartu dompet. Baris tanggal panjang
                ("Senin, 5 Oktober 2026") DIHAPUS (permintaan pemilik produk):
                di layar ini ia tidak menambah keputusan apa pun. */}
            <h1 className="hidden font-display text-3xl font-semibold tracking-tight text-forest lg:block lg:text-4xl">
              {sapaan}
              {greetingName ? `, ${greetingName}` : ''}!
              {/* Emoji dirapatkan ke kata terakhir dengan NON-BREAKING SPACE: tanpa
                  itu, di lebar 1024–1366px baris ini memecah tepat sebelum emoji
                  dan menyisakan emoji sendirian di baris kedua — terlihat seperti
                  layout rusak. Dengan `\u00A0` yang pindah baris adalah kata
                  terakhir saja (", Midtrans ☀️" tetap utuh). */}
              {'\u00A0'}
              {sapaanEmoji}
            </h1>
            {/* Chip "N dompet · N transaksi" dihapus di paket 70, dan kontrol
                KONTEKS UANG pindah ke cluster aksi sejak paket 65 (menu dropdown
                label-penuh `ContextMenu`, di samping kolom search). Jadi tidak ada
                lagi elemen meta di bawah judul — sengaja: elemen kosong di sini
                merusak garis tengah baris header. */}
          </div>
          <div className="hidden items-center gap-3 lg:flex">
            {/* Pencarian transaksi (desktop). Dulu kolom mati: bisa diketik, tapi
                tidak ada value/onChange + tidak ada tujuan. Sekarang form
                sungguhan menuju /history membawa `?q=` — halaman yang memang
                memiliki pencariannya (app/history/page.tsx). Enter dan tombol
                panah dua-duanya mengirim. */}
            {/* kontrol konteks uang (paket 65) — DI SAMPING kolom search, menu
                dropdown label-penuh supaya "Keluarga"/"Bersama" tidak terpotong */}
            <ContextMenu value={moneyCtx} onChange={setContext} className="w-44" />
            <form
              onSubmit={handleSearchSubmit}
              role="search"
              className="flex h-11 w-48 items-center gap-2.5 rounded-full bg-cream px-3.5 ring-1 ring-soil/12 transition-shadow focus-within:ring-2 focus-within:ring-forest/30 xl:w-64"
            >
              <Search className="size-4 shrink-0 text-forest-muted" aria-hidden />
              <input
                type="search"
                name={HISTORY_SEARCH_PARAM}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={HOME_HEADER_COPY.searchPlaceholder}
                aria-label={HOME_HEADER_COPY.searchAria}
                className="w-full min-w-0 bg-transparent text-sm text-forest outline-none placeholder:text-forest-muted"
              />
              <button
                type="submit"
                aria-label={HOME_HEADER_COPY.searchSubmit}
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-forest text-mint transition-colors hover:bg-forest-soft"
              >
                <ArrowRight className="size-3.5" strokeWidth={2.6} aria-hidden />
              </button>
            </form>
            {/* Global Eye — sensor SEMUA nominal di layar (KRL/kafe friendly) */}
            <GlobalPrivacyToggle />
            {/* Lonceng notifikasi → panel keadaan kosong (paket 64). Halaman
                pengaturannya tetap terjangkau lewat CTA di dalam panel. */}
            <NotificationBell />
          </div>
        </div>
        {/* ── SUSUNAN BENTO GRID 12 KOLOM (paket 68) ──────────────────────────
            Desktop memakai bento grid 12 kolom dengan baris terurut atas→bawah
            dan NOL ruang mati. Batas lebar kolom (`max-w-[1800px]` + `mx-auto`)
            DIPEGANG `ScreenShell`, bukan di sini: dengan begitu baris
            sapaan/aksi, kartu notifikasi keadaan kosong, dan grid ini berbagi
            tepi kiri-kanan yang sama dengan SEMUA halaman app lain. Baris:
              ROW 1 · Strip notifikasi/banner + rekap (12/12);
              ROW 2 · Dompet (6/12) + Arus Uang (6/12) — 50/50;
              ROW 3 · Transaksi Terakhir (12/12) — daftarnya multi-kolom;
              ROW 4 · Jatah Hari Ini (6/12) + Distribusi Pengeluaran
                      & kartu target bulan ini (6/12);
              ROW 5 · Tabungan Impian (6/12) + Puzzle-mu (6/12).
            Tiap sel `h-full`/`flex-1` supaya kartunya benar-benar MENGISI sel
            (bukan sekadar duduk di atasnya). Posisi desktop dipatok lewat
            `lg:col-start-*` + `lg:row-start-*`, jadi TIDAK bergantung urutan DOM;
            di MOBILE urutan dijaga `order-*` yang direset `lg:order-none` — satu
            versi markup untuk dua breakpoint.

            PAKET 87 (permintaan pemilik produk): di MOBILE kartu DOMPET wajib jadi
            elemen konten PERTAMA — tidak ada apa pun di atasnya. Karena itu strip
            notifikasi yang DULU hidup di luar & di atas grid sekarang jadi sel
            grid (`order-2` di mobile, baris 1 di desktop), dan pemilih konteks
            turun ke dalam panel dompet. Desktop melihat susunan yang sama. */}
            {/* ── KISI BENTO 12 KOLOM ─────────────────────────────────────────────
                KEPUTUSAN TINGGI (revisi keluhan "banyak space kosong"):
                default CSS grid = `align-items: stretch`, jadi kartu pendek
                DITARIK setinggi pasangannya di baris yang sama, dan sisa
                tingginya jadi ruang kosong DI DALAM kartu putih.
                Solusinya BUKAN `items-start` di grid (itu mematikan perataan
                baris Dompet/Arus Uang yang memang sepasang), melainkan
                `lg:self-start` per sel untuk baris yang isinya tidak sepadan:
                  · ROW 4 — Jatah Hari Ini (pendek) vs Distribusi + kartu target;
                  · ROW 5 — Tabungan Impian (pendek) vs Puzzle kamu (papan penuh).
                Dengan begitu baris 2 & 3 tetap rata seperti desain bento, dan
                hanya dua baris itu yang tiap kartunya berhenti di tinggi isinya.
                Catatan: `h-full` di wrapper sel WAJIB dilepas — `height:100%`
                mengalahkan `self-start`, dan itulah sebabnya percobaan pertama
                (menaruh `items-start` saja) tidak mengubah apa pun. */}
            <div className="flex flex-col">
              <div className="mt-5 grid w-full grid-cols-1 gap-5 lg:mt-6 lg:grid-cols-12 lg:gap-6">
            {/* ── BARIS 1 · STRIP NOTIFIKASI / CTA (+ rekap) ────────────────────
                PAKET 87: strip ini DULU hidup DI LUAR & DI ATAS grid. Sekarang ia
                jadi SEL GRID: di MOBILE `order-2` — tepat SETELAH kartu dompet,
                jadi tidak ada apa pun di atas dompet; di DESKTOP `lg:row-start-1`
                = baris penuh paling atas, sama seperti sebelumnya. Kartu target
                bulan ini TIDAK lagi di sini (lihat sel ROW 4). */}
            <div className="order-2 space-y-2.5 lg:order-none lg:col-span-12 lg:col-start-1 lg:row-start-1">
              <HomeBanners />
              {/* Rekap mingguan saja: bentuknya strip notifikasi/CTA, bukan kartu
                  data — sejak paket 87 ia ikut tinggal di dalam sel strip ini (di
                  mobile turun ke BAWAH dompet).

                  Kartu "Hemat Rp …" (`MonthlyTargetCard`) SEMPAT tinggal di strip
                  atas ini (desktop) DAN di paling bawah dashboard (mobile,
                  `order-9`). Atas permintaan pemilik produk, ia TIDAK boleh jadi
                  elemen paling atas lagi — sekarang ia menempel di BAWAH kartu
                  "Distribusi Pengeluaran" (sel `order-6` / `lg:row-start-4`, kolom
                  kanan). Satu node cukup melayani dua breakpoint, jadi dua
                  instance lama dilebur jadi satu. */}
              <WeeklyRecapBanner onOpen={openRecap} />
            </div>
            {/* ── ROW 2 · DOMPET (6/12, kolom 1) ───────────────────────────────
                SETENGAH lebar: 4/12 terbukti terlalu sempit untuk tumpukan kartu
                3D dompet, jadi ia dipulihkan ke 6/12 (ukuran yang dulu memang
                diminta pemilik produk — "dompet setengah layar"). `h-full` di
                sel + di pembungkus `p-4` supaya tepinya sejajar sel tetangga.
                Di MOBILE ia kartu PERTAMA (order-1). */}
            <div className="order-1 h-full lg:order-none lg:col-span-6 lg:col-start-1 lg:row-start-2">
              <div className="h-full rounded-[2rem] bg-cream p-4 ring-1 ring-soil/12">
                <WalletCardStack onOpen={handleDeckOpen} />
                {/* ── PEMILIH KONTEKS (MOBILE, paket 87) ────────────────────────
                    Turun ke SINI karena di mobile tidak boleh ada elemen di ATAS
                    kartu dompet. Ia tetap di dalam panel dompet yang sama, tepat
                    di bawah tumpukan kartu — jadi terbaca sebagai kontrol MILIK
                    dompet (deck memang disaring konteks: `homeWallets(…, context)`).
                    Hanya konteks yang tersedia yang dirender (pilihan user di
                    Pengaturan ∪ konteks berisi dompet); kalau cuma satu, barisnya
                    TIDAK muncul sama sekali. Tombolnya di-CENTER (`ChoicePills`
                    default kiri) supaya seimbang di dalam panel.
                    Desktop `lg:hidden` — di sana `ContextMenu` di header yang hidup. */}
                {contextOptions.length > 1 && (
                  <div className="mt-3 lg:hidden">
                    <ChoicePills
                      options={contextOptions}
                      value={moneyCtx}
                      onChange={setContext}
                      ariaLabel={CONTEXT_MENU_COPY.menuAria}
                      className="justify-center"
                    />
                  </div>
                )}
              </div>
            </div>
            {/* ── ROW 2 · ARUS UANG (6/12, kolom 7–12) ──────────────────────────
                Sepasang 50/50 dengan Dompet (yang dilebarkan atas permintaan
                pemilik produk). Grafik garis minimalis tetap dapat ~660px di
                layar lebar — lebih dari cukup. `h-full` membuatnya sama tinggi
                dengan Dompet (kartu `flex-1` + grafik `flex-1` ⇒ tanpa ruang
                mati). Di MOBILE (order-3) — SETELAH strip notifikasi. */}
            <div className="order-4 h-full lg:order-none lg:col-span-6 lg:col-start-7 lg:row-start-2">
              <CashFlowCard />
            </div>
            {/* ── ROW 3 · TRANSAKSI TERAKHIR — membentang PENUH 12 kolom ───────
                Isinya dibatasi di dalam kartunya (maks baris + 7 hari terakhir)
                DAN disebar multi-kolom, jadi tidak ada satu baris pun yang
                terasa melar di lebar penuh. Di MOBILE (order-4). */}
            <div className="order-5 lg:order-none lg:col-span-12 lg:col-start-1 lg:row-start-3">
              <RecentTransactionsCard />
            </div>
            {/* ── ROW 4 · JATAH HARI INI (+ Nudge AI) — kiri 6/12 ──────────────
                `h-full` + `flex flex-col`: DailyHudCard (`flex-1`) tumbuh mengisi
                sel, jadi tingginya PERSIS sama dengan Distribusi Pengeluaran di
                sebelahnya (bento 50/50). Di MOBILE (order-5). */}
            <div className="order-3 flex h-full flex-col gap-5 lg:order-none lg:col-span-6 lg:col-start-1 lg:row-start-4 lg:gap-6">
              <DailyHudCard />
              <DailyNudge />
            </div>
            {/* ── ROW 4 · DISTRIBUSI PENGELUARAN — kanan 6/12 ──────────────────
                REVISI (keluhan "space kosong"): kartu target "Hemat Rp …" DULU
                menempel di bawah donat ini, sehingga sel kanan jauh lebih tinggi
                dari Jatah Hari Ini dan sel kiri menyisakan lubang putih besar.
                Kartu target DIPINDAH ke bawah Tabungan Impian (ROW 5 kiri) —
                tempatnya juga lebih masuk akal: target bulanan itu soal nabung,
                bukan soal komposisi pengeluaran. Dengan begitu tinggi donat ≈
                tinggi Jatah, jadi baris ini nyaris tanpa sisa.
                Di MOBILE (order-6). */}
            <div className="order-6 min-h-0 lg:order-none lg:col-span-6 lg:col-start-7 lg:row-start-4">
              <ExpenseDistributionCard />
            </div>
            {/* ── ROW 5 · TABUNGAN IMPIAN + KARTU TARGET — kiri 6/12 ───────────
                Kartu target bulanan (`MonthlyTargetCard`) sekarang menumpang di
                sini, tepat di bawah daftar celengan: dua-duanya bicara soal uang
                yang disisihkan. `monthly.ready` menahan render sampai penanda
                localStorage dibaca supaya kartunya tidak berkedip dari "belum
                ada" ke nominalnya. Di MOBILE (order-7). */}
            <div className="order-7 flex h-full flex-col gap-5 lg:order-none lg:col-span-6 lg:col-start-1 lg:row-start-5 lg:gap-6">
              <MyGoalsCard />
              {monthly.ready && (
                <MonthlyTargetCard
                  savedThisMonth={monthly.savedThisMonth}
                  amount={monthly.saved?.amount ?? 0}
                  fundId={monthly.saved?.fundId ?? null}
                  onOpen={monthly.openModal}
                />
              )}
            </div>
            {/* ── ROW 5 · PUZZLE-MU — kanan 6/12 ───────────────────────────────
                SEPASANG 50/50 dengan Tabungan Impian — tata letak ini FINAL
                (permintaan pemilik produk). Saat tahap 4 "Puzzle lengkap", yang berubah
                adalah BENTUK di dalam kartunya (ilustrasi jadi latar penuh yang
                bercahaya), BUKAN lebar kolomnya: kartu tetap 6/12 supaya barisnya
                tidak menyisakan lubang. Di MOBILE (order-8). */}
            <div className="order-8 h-full lg:order-none lg:col-span-6 lg:col-start-7 lg:row-start-5">
              <PlantWidget
                onReplayCelebration={celebration.replay}
                canReplayCelebration={celebration.hasReplay}
              />
            </div>
          </div>
        </div>
      </div>
      <OverviewPanel
        open={overviewOpen}
        onClose={closeOverview}
        selection={overviewSelection ?? undefined}
        allTotal={total}
      />
      {/* `onSetTarget` = CTA "Atur target nabung" di slide Rencana Minggu Depan.
          Home punya modal targetnya (`useMonthlyReview`), jadi recap cuma minta
          — Home yang menutup recap lalu membuka modalnya. `/history` sekarang
          melakukan hal yang sama lewat hook yang sama (paket 32), jadi prop ini
          terisi di dua tempat dan tidak ada lagi label yang mendarat di
          halaman lain. */}
      <WeeklyRecapModal open={recapOpen} onClose={closeRecap} onSetTarget={handleSetRecapTarget} />
      {/* ritual bulanan (inventaris #i): auto-popup tanggal 1–3 saja. */}
      <MonthlyReviewModal
        open={monthly.open}
        monthKey={monthly.monthKey}
        saved={monthly.saved}
        recap={monthly.recap}
        onClose={monthly.close}
        onSave={monthly.saveTarget}
      />
      {/* perayaan milestone (inventaris #k) — auto-dismiss ~2.5 detik, bisa
          langsung ditutup, dan milestone yang sama tidak muncul dua kali
          (penanda di `milestoneStorageKey()`). Pintu meninjau ulangnya ada di
          Plant Detail: tombol "Lihat perayaan" di dalam kartu puzzle. */}
      <MilestoneCelebration
        open={celebration.open && !celebrationBlocked}
        milestone={celebration.milestone}
        onClose={celebration.dismiss}
      />
    </ScreenShell>
  )
}
