import type { TransactionTypeId } from '@/components/dashboard/transaction-input-engine'

/* ── Kontrak data Onboarding (inventaris #10, PRD Domain 6 Section 5) ──────────
   Onboarding 3 langkah "max 60 detik": (1) situasi hidup + periode dashboard,
   (2) pemasukan (OPSIONAL) + dompet pertama, (3) transaksi pertama + upacara tanaman.
   Yang WAJIB langkah 1 & 3 - tujuannya supaya dashboard punya data nyata sejak hari 1.

   File ini sengaja cuma berisi DATA + KONTRAK (tanpa JSX) - pola yang sama
   dengan lib/wallets.ts & lib/data/budget.ts - supaya copy & kelas warna tidak
   tersebar di banyak komponen. */

/**
 * Modul yang di-gate dari jawaban Step 1 (PRD Domain 2B.5 / 2C.5 / 2D.7).
 * Kode modul ter-deploy utuh; komponennya cuma di-render kalau flag ini nyala.
 */
export type OnboardingModule =
  | 'freelancer_budgeting'
  | 'sandwich_generation'
  | 'joint_wallet'

/** Siklus dashboard: bulan kalender (1 s/d akhir bulan) atau gajian-ke-gajian. */
export type DashboardPeriod = 'calendar' | 'cycle'

export interface LifeSituation {
  id: string
  emoji: string
  label: string
  subtitle: string
  /** modul yang menyala saat kartu ini dipilih (kosong = tidak ada modul) */
  module?: OnboardingModule
  /** nama manusiawi modul - dipakai di chip "Modul yang nyala" */
  moduleLabel?: string
}

/** 4 kartu 2x2 di Step 1 - multi-select (bukan radio). */
export const LIFE_SITUATIONS: LifeSituation[] = [
  {
    id: 'first-jobber',
    emoji: '💼',
    label: 'First-Jobber / Karyawan',
    subtitle: 'Gaji tetap bulanan',
  },
  {
    id: 'freelancer',
    emoji: '🎨',
    label: 'Freelancer / Pekerja Lepas',
    subtitle: 'Income gak tentu',
    module: 'freelancer_budgeting',
    moduleLabel: 'Budget Harian Freelancer',
  },
  {
    id: 'sandwich',
    emoji: '👨‍👩‍👧',
    label: 'Ada Tanggungan Keluarga',
    subtitle: 'Bantu biaya ortu/adik',
    module: 'sandwich_generation',
    moduleLabel: 'Sandwich Generation',
  },
  {
    id: 'couple',
    emoji: '💑',
    label: 'Pasangan Serius / Menikah',
    subtitle: 'Kelola uang bareng',
    module: 'joint_wallet',
    moduleLabel: 'Joint Wallet Pasangan',
  },
]

/** Opsi periode dashboard (Step 1C) - default: bulan kalender. */
export const PERIOD_OPTIONS: {
  id: DashboardPeriod
  emoji: string
  label: string
  helper: string
}[] = [
  {
    id: 'calendar',
    emoji: '📅',
    label: 'Bulan Kalender',
    helper: 'Tanggal 1 s/d akhir bulan',
  },
  {
    id: 'cycle',
    emoji: '💰',
    label: 'Siklus Gajian',
    helper: 'Dari tanggal gajimu sampai gajian berikutnya',
  },
]
/**
 * Auto-suggest 50/30/20 (Step 2C). `bar` = kelas bar progres; warnanya sengaja
 * diambil dari token yang SUDAH ada (hud-sage, hud-amber, forest) - bulatan biru
 * di copy cuma penanda baris, bukan alasan menambah warna baru ke palet.
 */
export const BUDGET_SPLITS: {
  id: string
  emoji: string
  label: string
  percent: number
  note: string
  bar: string
}[] = [
  {
    id: 'needs',
    emoji: '🟢',
    label: 'Kebutuhan',
    percent: 0.5,
    note: 'Makan, transport, kos',
    bar: 'bg-hud-sage',
  },
  {
    id: 'wants',
    emoji: '🟡',
    label: 'Keinginan',
    percent: 0.3,
    note: 'Jajan, hiburan, skincare',
    bar: 'bg-hud-amber',
  },
  {
    id: 'savings',
    emoji: '🔵',
    label: 'Tabungan',
    percent: 0.2,
    note: 'Dana darurat, impian',
    bar: 'bg-forest',
  },
]

/**
 * Quick-Pick dompet (Step 2D) - ghost card 1 ketukan. `tile` memakai keluarga
 * warna yang sudah dipakai app (Evergreen, Leaf, Olive, Thistle, Plum,
 * Cantelope, Daisy - lihat docs/theme/PALETTE.md, lib/wallets.ts &
 * wallet-screen.tsx), jadi tidak ada warna baru.
 */
export const QUICK_WALLET_PICKS: {
  name: string
  type: 'Bank' | 'E-Wallet' | 'Cash'
  tile: string
}[] = [
  {
    name: 'BCA',
    type: 'Bank',
    tile: 'bg-gradient-to-br from-thistle/20 via-thistle/20 to-thistle/25 text-thistle ring-thistle/40',
  },
  {
    name: 'Mandiri',
    type: 'Bank',
    tile: 'bg-gradient-to-br from-thistle/25 via-thistle/35 to-thistle/45 text-forest ring-thistle/40',
  },
  {
    name: 'GoPay',
    type: 'E-Wallet',
    tile: 'bg-gradient-to-br from-olive/25 via-olive/30 to-leaf/25 text-evergreen ring-leaf/40',
  },
  {
    name: 'OVO',
    type: 'E-Wallet',
    tile: 'bg-gradient-to-br from-plum/20 via-plum/20 to-plum/30 text-plum ring-plum/40',
  },
  {
    name: 'Dana',
    type: 'E-Wallet',
    tile: 'bg-gradient-to-br from-thistle/20 via-thistle/25 to-thistle/25 text-evergreen ring-thistle/40',
  },
  {
    name: 'Tunai',
    type: 'Cash',
    tile: 'bg-gradient-to-br from-oat via-oat to-oat text-forest-muted ring-ink/15',
  },
]
/* ── Kunci penyimpanan ──────────────────────────────────────────────────────
   Prefiks `catet-` sama dengan preferensi lain (catet-notif-prefs,
   catet-sidebar-collapsed) supaya gampang diaudit. */
export const ONBOARDING_STORE_KEY = 'catet-onboarding'
export const WELCOME_TOAST_KEY = 'catet-welcome-toast'
/**
 * Penanda SESI (bukan localStorage): onboarding baru saja selesai di tab ini.
 * Gerbang memakainya supaya POST ke server yang telat/gagal tidak membuat user
 * memantul balik ke setup. Sengaja tidak dibaca lintas akun/perangkat - data
 * milik akun tetap `user_settings.onboarding` di server.
 */
export const ONBOARDING_SESSION_KEY = 'catet-onboarding-selesai'
/**
 * Penanda SESI kalau user memilih keluar dari onboarding (konfirmasi browser).
 * Gerbang menghormati pilihan itu untuk sesi ini - Home menampilkan ajakan
 * onboarding lagi, tapi user tidak dipenjara di layar setup. Hilang saat tab
 * ditutup/akun berganti, jadi onboarding tetap diminta lagi di sesi berikutnya.
 */
export const ONBOARDING_SKIP_KEY = 'catet-onboarding-lewati'
/**
 * Penanda sesaat sebelum reload yang DISENGAJA (mis. setelah user memilih
 * "Masukkan ke akun" dari data lama). Tanpa ini, guard `beforeunload` di
 * onboarding akan memblokir reload tersebut dengan dialog konfirmasi.
 */
export const ONBOARDING_RELOAD_KEY = 'catet-onboarding-reload'

/**
 * Halaman onboarding itu sendiri - tujuan SETELAH pembayaran sukses di
 * `/checkout` (PRD 5916–5926: "Setelah webhook Midtrans confirm payment →
 * redirect ke /app/welcome → Onboarding 3 langkah").
 *
 * Sengaja dipisah dari `POST_ONBOARDING_ROUTE` supaya dua arah perjalanan user
 * tidak tertukar: `/app/onboarding` = masuk ke onboarding, `POST_ONBOARDING_ROUTE`
 * = keluar dari onboarding menuju dashboard.
 */
export const ONBOARDING_ROUTE = '/app/onboarding'

/**
 * Tujuan setelah onboarding selesai.
 *
 * PRD Domain 6 menulis `/app` untuk dashboard utama. Sejak landing page pindah
 * ke root `/`, dashboard tinggal di `/app` (lihat `app/app/page.tsx`) - jadi
 * tujuan keluar onboarding kini `/app`, bukan lagi root. Rute tujuan tetap
 * dipusatkan di satu konstanta ini supaya tidak bercabang.
 */
export const POST_ONBOARDING_ROUTE = '/app'

/* ── "MULAI LAGI DARI ONBOARDING" (kartu akun kosong) ────────────────────────
   Gerbang onboarding sengaja memantulkan user yang SUDAH onboarding keluar dari
   `/app/onboarding` (`router.replace('/app')`). Akibatnya tombol "Mulai Lagi
   dari Onboarding" dulu terasa cuma me-refresh halaman.

   Solusinya bukan mematikan gerbang itu, melainkan memberi satu jalan masuk yang
   EKSPLISIT: URL membawa `?ulang=1`, gerbang membuang penanda sesi lama dan
   memaksa status `needed`. Parameter ini sengaja tetap di URL selama flow
   berjalan supaya refresh di tengah onboarding tidak memantul ke Dashboard. */
export const ONBOARDING_RESTART_PARAM = 'ulang'

/** tautan kanon tombol "Mulai Lagi dari Onboarding" */
export function onboardingRestartHref(): string {
  return `${ONBOARDING_ROUTE}?${ONBOARDING_RESTART_PARAM}=1`
}

/**
 * true = pathname sedang berada di dalam alur onboarding (termasuk turunannya).
 *
 * Dipakai lapisan chrome global (banner langganan, banner antrean sinkron) untuk
 * MENYEMBUNYIKAN diri: selama user masih menyelesaikan setup, layar harus bersih
 * - tidak ada ajakan upgrade, status sinkronisasi, atau kontrol app lain yang
 * mengalihkan perhatian sebelum dashboard benar-benar dibuka.
 */
export function isOnboardingRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return pathname === ONBOARDING_ROUTE || pathname.startsWith(`${ONBOARDING_ROUTE}/`)
}

/**
 * true = user MEMINTA onboarding diulang (bukan kunjungan biasa).
 *
 * Menerima `location.search` apa adanya (boleh dengan/tanpa `?`). Nilai yang
 * tidak bisa diparse (mis. `location` tidak tersedia) → false: jangan pernah
 * memaksa onboarding hanya karena parser gagal.
 */
export function isOnboardingRestart(search: string): boolean {
  if (!search) return false
  try {
    return new URLSearchParams(search).get(ONBOARDING_RESTART_PARAM) === '1'
  } catch {
    return false
  }
}

/** Copy guard keluar (5D) - dipakai beforeunload & popstate. */
export const EXIT_WARNING =
  'Yakin mau keluar? Progress onboarding kamu belum selesai.'

export interface OnboardingResult {
  /** id kartu situasi hidup yang dipilih (mis. ['freelancer','couple']) */
  situations: string[]
  /** flag modul hasil gating (mis. ['freelancer_budgeting','joint_wallet']) */
  modules: OnboardingModule[]
  dashboardPeriod: DashboardPeriod
  /** tanggal gajian 1-31; hanya berarti saat dashboardPeriod === 'cycle' */
  paydayDate: number | null
  /** 0 = user memilih melewati (pemasukan opsional) */
  monthlyIncome: number
  wallet: { name: string; balance: number }
  /**
   * Transaksi pertama (langkah 3). `null` = user MEMILIH MELEWATI langkah itu.
   *
   * Dulu field ini wajib, dan flow mengisinya dengan nominal 0 + deskripsi
   * karangan supaya bentuknya valid - cara paling halus untuk menulis data
   * palsu ke akun user. Sekarang melewati langkah berarti benar-benar tidak ada
   * transaksi, dan semua pembaca bisa membedakannya dengan jelas.
   */
  firstTransaction: {
    type: TransactionTypeId
    amount: number
    description: string
  } | null
  reminderEnabled: boolean
  completedAt: string
}

/** Simpan hasil onboarding + tanda "tampilkan toast sambutan di dashboard".
 *
 *  PAKET 57: hasil ini juga jadi SUMBER AWAL konfigurasi uang user
 *  (`lib/user-money-settings.ts` → `monthlyIncome`, `paydayDate`,
 *  `dashboardPeriod`). Sebelum paket ini `monthlyIncome` yang diisi user di
 *  langkah 2 dibuang begitu saja - tidak ada satu pun pembacanya, sehingga kartu
 *  "Jatah Hari Ini" dihitung dari konstanta contoh (temuan AKAR C/D audit
 *  2026-09-09). Nilainya dibaca LAZY (saat store konfigurasi pertama kali
 *  diakses), bukan ditulis paksa dari sini, supaya file ini tetap bebas React &
 *  tetap bisa diimpor halaman server. */
export function saveOnboardingResult(result: OnboardingResult) {
  try {
    localStorage.setItem(ONBOARDING_STORE_KEY, JSON.stringify(result))
    /* sessionStorage (bukan localStorage): toast sambutan cukup sekali per sesi,
       tidak muncul lagi tiap kali app dibuka. */
    sessionStorage.setItem(WELCOME_TOAST_KEY, '1')
    sessionStorage.setItem(ONBOARDING_SESSION_KEY, '1')
    sessionStorage.removeItem(ONBOARDING_SKIP_KEY)
    sessionStorage.removeItem(ONBOARDING_RELOAD_KEY)
  } catch {
    /* storage penuh / private mode - jangan sampai bikin onboarding gagal */
  }
}

/** Dibaca halaman lain (mis. gating modul di Beranda) - null kalau belum ada. */
export function readOnboardingResult(): OnboardingResult | null {
  try {
    const raw = localStorage.getItem(ONBOARDING_STORE_KEY)
    return raw ? (JSON.parse(raw) as OnboardingResult) : null
  } catch {
    return null
  }
}

/* ── DOMPET DARI HASIL ONBOARDING ─────────────────────────────────────────────
   Langkah 2 mengumpulkan NAMA DOMPET + SALDO AWALNYA, tetapi selama ini dompet
   itu baru benar-benar ditulis ke ledger di dalam langkah 3 (`handleFirstTransaction`).
   Akibatnya user yang menekan "Lewati dulu, catat nanti" selesai onboarding
   dengan akun yang BENAR-BENAR kosong: 500k yang ia isi hanya tersimpan sebagai
   teks di `OnboardingResult.wallet`, tidak pernah jadi saldo. Home lalu
   menampilkan keadaan kosong (dan, karena copy-nya copy "Hapus Akun", kalimat
   "datanya sudah dihapus" - klaim palsu untuk akun baru).

   Dua helper di bawah adalah SATU sumber untuk membentuk dompet dari hasil
   onboarding, dipakai jalur "selesai onboarding" (`onboarding-flow.tsx`) dan
   jalur pemulihan akun yang terlanjur kosong
   (`components/catetind/onboarding-wallet-repair.tsx`). Ditaruh di file data
   (bukan di komponen) supaya bisa diuji vitest tanpa DOM. */

/** tipe dompet quick-pick berdasarkan NAMANYA (fallback: Tunai/'Cash') */
export function walletTypeOf(name: string): 'Bank' | 'E-Wallet' | 'Cash' {
  const key = name.trim().toLowerCase()
  const pick = QUICK_WALLET_PICKS.find((item) => item.name.toLowerCase() === key)
  return pick?.type ?? 'Cash'
}

/** bentuk dompet yang harus ada di ledger, dari hasil onboarding */
export interface OnboardingWalletDraft {
  name: string
  type: 'Bank' | 'E-Wallet' | 'Cash'
  opening: number
}

/**
 * Bentuk minimum yang dibutuhkan `onboardingWalletDraft()`: hasil onboarding
 * LOKAL (`OnboardingResult`) maupun dompet dari SERVER (`GET /api/onboarding`
 * → `wallet`). Keduanya memakai nama field yang sama, jadi satu pembaca cukup.
 */
export interface OnboardingWalletSource {
  wallet?: { name?: unknown; balance?: unknown } | null
}

/**
 * `null` = hasil onboarding tidak memuat dompet yang bisa dipakai (belum
 * onboarding, nama kosong, atau data rusak) - pemanggil TIDAK boleh menulis apa pun.
 *
 * `balance` negatif/NaN diperlakukan 0 (sama dengan `addWalletAccount`, yang
 * menjepit `opening` ke ≥ 0). `0` tetap menghasilkan draf: user boleh menambah
 * rekening yang baru dibuka tanpa saldo - yang wajib hanya dompetnya ada.
 */
export function onboardingWalletDraft(
  result: OnboardingWalletSource | null | undefined,
): OnboardingWalletDraft | null {
  const name = typeof result?.wallet?.name === 'string' ? result.wallet.name.trim() : ''
  if (!name) return null
  const balance = Number(result?.wallet?.balance)
  const opening = Number.isFinite(balance) && balance > 0 ? Math.round(balance) : 0
  return { name, type: walletTypeOf(name), opening }
}

/* ── Helper angka ─────────────────────────────────────────────────────────────
   Satu-satunya sumber kebenaran format Rupiah input = string DIGIT mentah
   (tanpa titik), sama seperti Transaction Input Engine. */

/** buang semua non-digit + batasi panjang (maks Rp 999.999.999.999) */
export function onlyDigits(value: string, max = 12) {
  return value.replace(/\D/g, '').slice(0, max)
}

/** '5000000' → '5.000.000' (auto-format Indonesia seketika saat diketik) */
export function digitsToDisplay(digits: string) {
  return digits ? Number(digits).toLocaleString('id-ID') : ''
}

/** '5000000' → 5000000 · '' → null (biar CTA tahu field masih kosong) */
export function digitsToNumber(digits: string): number | null {
  if (!digits) return null
  const value = Number(digits)
  return Number.isFinite(value) ? value : null
}

/** jaga tanggal gajian tetap di rentang 1-31 saat user menghapus/mengetik */
export function clampPayday(value: string) {
  const digits = onlyDigits(value, 2)
  if (!digits) return 1
  return Math.min(31, Math.max(1, Number(digits)))
}
