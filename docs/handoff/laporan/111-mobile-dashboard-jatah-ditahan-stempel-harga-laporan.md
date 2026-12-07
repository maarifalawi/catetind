# Laporan 111 — Dashboard Mobile, "Jatah Ditahan", dan Stempel Harga

> **Tanggal:** 6 Des 2026
> **Pemicu (kutipan pemilik produk):** *"pas buka website selalu kaya gini kalo di mobile, padahal loadingnya udah selesai, tapi gambarnya dan elemennya belum muncul semua"*, *"dashboard juga seperti ini, ngelag"*, *"hilangin captionnya, jadi pure Dompet & Akun aja"*, *"maksud jatah ditahan tuh kaya gimana? coba jelasin dengan jelas dan alurnya gimana? apakah ada kesalahan disini?"*, *"baru aja gua update, tapi terakhir di perbaruinya itu ngga real time"*.

## 1. Ringkasan

| # | Masalah | Akar |
|---|---|---|
| 1 | Elemen dashboard telat muncul di HP | Gerbang cakupan akun menunggu `/api/session` (satu round-trip) **dan** `recharts` ikut chunk halaman |
| 2 | Dashboard "ngelag", kartu dompet bertumpuk | SEMUA kartu deck lahir `opacity: 0` lalu memudar bersamaan → kartu depan tembus pandang, teks kartu belakang menimpanya |
| 3 | Caption tiap tile di laci "Lainnya" | `hint` dirender per tile |
| 4 | "Jatah ditahan" tidak jelas | Kalimat menyebut "saldo" padahal rumusnya pemasukan; tanpa rincian; input Home ≠ `/budget` |
| 5 | "Terakhir diperbarui" tidak real time | Stempel dibaca dari `asset_transactions.date` (kolom `date` = tanggal saja) → selalu 07:00 WIB |

## 2. Perbaikan

### 2.1 Deck kartu dompet (`components/catetind/wallet-card-stack.tsx`)
- `makeVisual()` sekarang lahir **settled** (`opacity 1`, `rise 0`). Animasi "deal-in" tetap ada, tetapi hanya dipasang eksplisit oleh jalur yang memang berpindah slot (`startPrev`, commit `startNext`, kartu baru setelah Tambah Dompet).
- `opacity` ikut ditulis pada inline style (mencerminkan keadaan visual saat render), jadi tidak ada frame penuh sebelum engine menulis.
- Kartu belakang (`peek`) melewati lapisan hiasan mahal: sabuk parang, dua lingkaran `blur-3xl`, kilau diagonal, garis highlight. `will-change` hanya di kartu depan. Glow ambient `blur-[70px]` turun ke `blur-2xl` di mobile.

### 2.2 Bundel Dashboard (`components/catetind/home-screen.tsx`)
- `CashFlowCard` & `ExpenseDistributionCard` (dua pemakai `recharts`) dimuat `next/dynamic` (`ssr:false`) + kerangka `SkeletonCard` setinggi kartunya. Kartu lain tetap statis supaya HTML pertama sudah berisi data user.

### 2.3 Gerbang akun dari server
- `middleware.ts` menitipkan id user hasil `auth.getUser()` ke request lewat `ACTIVE_ACCOUNT_HEADER` (`lib/account-scope.ts`), cookie hasil refresh tetap diteruskan.
- `app/(app)/layout.tsx` membacanya dengan `headers()` dan mengoper ke `<AccountScope serverUserId>`.
- `components/catetind/account-scope.tsx` memakai `useIsomorphicLayoutEffect`: penyimpanan ditata SEBELUM frame pertama dicat, tanpa menunggu `/api/session`. Jalur lama (tanpa header) tetap ada sebagai cadangan.

### 2.4 Laci "Lainnya" (`components/MobileBottomNav.tsx`)
- Caption per tile dihapus → tile = ikon + nama. Satu-satunya baris yang tersisa: `"Buka di {paket}"` saat menu terkunci (status, bukan caption). Kartu "Pindah Dana" tidak diubah.

### 2.5 "Jatah ditahan" — angka yang bisa dijelaskan (`lib/data/budget.ts`, `daily-hud-summary.tsx`, `budget-screen.tsx`, `daily-hud-card.tsx`)
- Copy lama *"Saldo tidak cukup untuk penuhi target celengan bulan ini"* **salah menyebut sebab** (rumus tidak pernah membaca saldo dompet). Diganti kalimat yang menyebut bahan hitungan sebenarnya.
- Kartu `/budget` kini MERINCI: `Pemasukan periode ini − Cicilan − Celengan periode ini − Pengeluaran = Kurang`, lalu daftar "Celengan yang paling menagih" (maks 3, dari `sinkingFundBreakdown()`), plus dua CTA: "Kelola celengan" (pindah zona di halaman yang sama) dan "Atur pemasukan & cicilan".
- Kartu ringkas Home menambah pintu "Lihat rinciannya" → `/budget`.
- **Konsistensi:** `/budget` sekarang memakai ledger TERFILTER konteks (`recordedTransactionsForContext`) dan celengan konteks aktif (`visibleFunds`); Home kini mengirim `earned` (pemasukan tercatat) seperti `/budget`. Sebelumnya dua layar bisa menampilkan dua angka "Jatah Hari Ini" untuk user yang sama.

### 2.6 Stempel harga (`lib/supabase/wealth-remote.ts`, `domain-mappers.ts`)
- `latestPriceByAsset()` + `priceStampOf()` membaca `created_at` (timestamptz) sebagai `lastUpdate`; `date` hanya cadangan. Tanpa migrasi (kolom sudah ada, default `now()`).
- Efek samping: `isAssetStale()` tidak lagi menandai harga "basi" ~8 jam lebih cepat.

## 3. Bukti validasi

| Perintah | Hasil |
|---|---|
| `pnpm exec tsc --noEmit` | bersih |
| `pnpm test` | **2221/2221 lulus** (163 berkas) |
| `pnpm build` | lolos (Next 16.3.3) |
| `node scripts/qa/mobile-paint.mjs` (baru, `qa:paint`) | **10/10 lulus** — kartu dompet opak 1.745 ms · 4 kartu `opacity=1` (sebelum: tembus pandang) · tetap opak setelah animasi · recharts dinamis tetap ter-render · dashboard TETAP tampil walau `/api/session` diblokir |
| `node scripts/qa/wealth-flow.mjs` | **41/41 lulus** — termasuk cek baru: stempel `Terakhir diperbarui 6 Des 2026, 16:02` = jam update (dulu selalu 07:00) |
| `node scripts/qa/navigation.mjs` | 29/29 lulus |
| `node scripts/qa/perf-tabs.mjs` | 14/14 lulus (Riwayat 913 ms · Budget 850 ms) |
| `qa-shots/mobile-dashboard.png` | kartu depan opak penuh, kartu belakang hanya tepi atas yang mengintip |

## 4. Batas jujur
- Angka 1.745 ms diukur di mesin lokal (Chromium headless, tanpa throttling jaringan) → yang dikunci adalah **perilaku** (tidak ada kartu tembus pandang, dashboard tidak menunggu `/api/session`), bukan janji Lighthouse.
- `pnpm build` menghasilkan HTML `/app` dinamis (karena `headers()`), jadi TTFB-nya bergantung server seperti halaman ber-sesi lain. Yang hilang hanyalah satu round-trip `/api/session` di browser.
- Gerbang cakupan akun tetap menahan render sampai penyimpanan ditata (sengaja: tidak boleh ada satu frame pun angka akun lain). Yang berubah hanya sumber identitasnya: server, bukan fetch tambahan.
