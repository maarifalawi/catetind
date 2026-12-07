'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { PiggyBank, Target as TargetIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ScreenShell } from './screen-shell'
import { SkeletonCard } from './screen-skeleton'
import { MetaChip } from './meta-chip'
import { BudgetZoneA } from './budget-zone-a'
import { BudgetZoneB } from './budget-zone-b'
import { DailyHudSummary } from './daily-hud-summary'
import { ConfirmDialog } from './confirm-dialog'
import { ContextMenu } from './context-menu'
import { GlobalPrivacyToggle } from './global-privacy-toggle'
import { useMoneyContext } from './money-context-provider'
import { usePrivacy } from './privacy-provider'
import { cn } from '@/lib/utils'
import { openAICoachWithSeed } from '@/lib/ai-chat-bus'
import { UNDO_WINDOW_MS } from '@/lib/data/history'
import {
  BUDGET_DELETE_COPY,
  BUDGET_DELETE_TOAST,
  BUDGET_PAGE_COPY,
  BUDGET_SAVE_TOAST,
  CURRENT_DAY,
  FUND_CREATE_TOAST,
  FUND_DELETE_COPY,
  FUND_DELETE_TOAST,
  FUND_DETAIL_COPY,
  FUND_SWEEP_TOAST,
  TODAY_ISO,
  SPENDING_REVIEW_COPY,
  applyBudgetSave,
  budgetsForPeriod,
  computeDailyHud,
  earnedInWindow,
  FUND_CONTRIBUTE_INSUFFICIENT_COPY,
  FUND_CONTRIBUTE_WALLET_GONE_COPY,
  maskNominal,
  periodFromTab,
  periodIncome,
  periodWindowForTab,
  removeBudget,
  restoreBudget,
  scopeCaptionFor,
  sinkingObligationOf,
  spentForBudget,
  spentInWindow,
  spentOn,
  suggestedBudgetCategory,
  totalSurplus,
  walletSourceName,
  type BudgetItem,
  type PeriodTab,
  type SinkingFundItem,
} from '@/lib/data/budget'
import {
  addFund,
  contributeToFund,
  deleteFund,
  fundById,
  getFundsSnapshot,
  restoreFund,
  sweepIntoFund,
  useLiveFunds,
} from '@/lib/money/funds-store'
import {
  getMoneySnapshot,
  useMoneyStore,
  walletFundsCheckById,
  walletNameOfId,
} from '@/lib/money/store'
import { recordedTransactionsForContext } from '@/lib/money/context-filter'
import { readBudgets, writeBudgets } from '@/lib/budget-storage'
import { useUserMoneySettings } from '@/lib/user-money-settings'
import { dayOfMonth } from '@/lib/time'
import { useTodayISO } from '@/lib/use-today-iso'

/* ── Budget & Target (/app/budget) ───────────────────────────────────────────
   Satu halaman, dua zona:

   Zona A — Budget Kategori : batas pengeluaran per kategori (Daily HUD,
            pacing, sapu bersih, AI Coach)
   Zona B — Celengan Impian : sinking fund dengan metafora tanaman

   Prinsip utamanya PROGRESSIVE DISCLOSURE — layar utama sengaja cuma memuat
   hal yang sedang relevan. Sisanya muncul lewat kondisi (dry spell, sapu
   bersih, nudge, over budget), mikro-UI (ghost pacing line), atau bottom sheet
   (tambah budget, buat celengan, setor, sapu bersih).

   Layout: mobile satu kolom dengan tab zona (biar tidak jadi scroll panjang),
   desktop dua kolom (kiri Zona A, kanan Zona B) karena ruangnya cukup.
   ────────────────────────────────────────────────────────────────────────── */

type ZoneTab = 'budget' | 'goals'

/** jeda sebelum AI Coach dibuka = sepanjang animasi tutup bottom sheet
 *  (`SHEET_EASE` di budget-sheet.tsx, ±0,3 detik) — lihat handleContinueToCoach */
const COACH_HANDOFF_MS = 320

/* ── SHEET DIMUAT SAAT DIBUTUHKAN (paket 110) ────────────────────────────────
   Lima sheet ini dulu ikut bundel + hidrasi awal halaman Budget, padahal
   semuanya hanya dibuka lewat aksi user. Chunk-nya sekarang dipisah, dan
   komponennya baru di-mount ketika memang terbuka. `warmLazySheets()` memuat
   chunk setelah halaman idle supaya pembukaan pertama tidak menunggu. */
const AddBudgetSheet = dynamic(
  () => import('./add-budget-sheet').then((mod) => mod.AddBudgetSheet),
  { ssr: false },
)
const AddGoalSheet = dynamic(
  () => import('./add-goal-sheet').then((mod) => mod.AddGoalSheet),
  { ssr: false },
)
const ContributeSheet = dynamic(
  () => import('./contribute-sheet').then((mod) => mod.ContributeSheet),
  { ssr: false },
)
const SweepSheet = dynamic(
  () => import('./sweep-sheet').then((mod) => mod.SweepSheet),
  { ssr: false },
)
const SpendingReviewSheet = dynamic(
  () => import('./spending-review-sheet').then((mod) => mod.SpendingReviewSheet),
  { ssr: false },
)

function warmLazySheets(): () => void {
  if (typeof window === 'undefined') return () => {}
  const warm = () => {
    void import('./add-budget-sheet')
    void import('./add-goal-sheet')
    void import('./contribute-sheet')
    void import('./sweep-sheet')
    void import('./spending-review-sheet')
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(warm, { timeout: 2500 })
    return () => window.cancelIdleCallback?.(id)
  }
  const timer = window.setTimeout(warm, 2000)
  return () => window.clearTimeout(timer)
}

/**
 * `true` setelah sebuah sheet PERNAH dibuka. Dipakai untuk menunda mount
 * komponen berat tanpa memotong animasi tutupnya: begitu terbuka sekali,
 * komponennya tetap ter-mount dan `open` yang mengatur tampil/animasinya.
 */
function useLatch(open: boolean): boolean {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) setMounted(true)
  }, [open])
  return mounted
}

export function BudgetScreen({
  initialAddCategory,
  initialPlantGoal = false,
}: {
  initialAddCategory?: string
  /** `?tanam=1` dari Home (tombol `+` di kartu Tabungan Impian, paket 29):
   *  halaman membuka Zona Celengan + sheet "Buat Celengan Baru" sejak render
   *  pertama, jadi satu tap dari Home langsung mendarat di formnya. */
  initialPlantGoal?: boolean
}) {
  /* ── STATE ──────────────────────────────────────────────────────────── */
  /* privasi nominal: state GLOBAL (PrivacyProvider) — tombol mata di header
     halaman ini kini komponen baku <GlobalPrivacyToggle /> (audit UX #7). */
  const { masked, money } = usePrivacy()
  /* catatan: semua `money(...)` di bawah = nominal + sensor dalam satu langkah,
     diambil dari PrivacyProvider (definisi aturan sensor cuma di satu tempat) —
     toast ikut disensor karena ia pajangan yang tinggal di layar (§5.7). */
  /* konteks Pribadi/Keluarga/Bersama: state GLOBAL (MoneyContextProvider).
     Sejak blok "Konteks Uang" dihapus dari Sidebar, pill-nya hanya tampil di
     header mobile halaman ini — nilainya tetap satu sumber dengan halaman lain. */
  const { context, setContext } = useMoneyContext()
  const [activeTab, setActiveTab] = useState<ZoneTab>(initialPlantGoal ? 'goals' : 'budget')
  const [periodTab, setPeriodTab] = useState<PeriodTab>('monthly')
  /* audit #5 — tombol "Pin ke Dashboard" DIHAPUS di paket 60.3: ia hanya
     membalik state halaman ini sementara `DailyHudCard` di Home tidak menerima
     prop apa pun. Tidak ada lagi `hudPinned`/`handlePinHud` di sini. */
  const [showAddBudget, setShowAddBudget] = useState(initialAddCategory !== undefined)
  /* Jalur pintas dari insight /history (`/budget?add=Kopi`): sheet tambah budget
     TERBUKA SEJAK RENDER PERTAMA dengan kategori itu terpilih, jadi user cuma
     perlu isi nominalnya. Kategorinya dipakai SEKALI — begitu sheet ditutup, ia
     dilepas supaya tombol "+ Tambah Budget Baru" kembali membuka form dari Step 1.
     URL-nya sendiri dibiarkan apa adanya: refresh = niat yang sama, dan tidak ada
     navigasi router yang bisa mem-mount ulang komponen ini tepat saat sheet-nya
     baru terbuka. */
  const [prefilledCategory, setPrefilledCategory] = useState<string | undefined>(initialAddCategory)
  const [showAddGoal, setShowAddGoal] = useState(initialPlantGoal)
  const [showSweepModal, setShowSweepModal] = useState(false)
  /** panel "Review Pengeluaran Hari Ini" — dibuka CTA over-budget & tombol Review */
  const [showReview, setShowReview] = useState(false)
  /** celengan yang sedang menerima setoran (null = sheet tertutup) */
  const [contributeTarget, setContributeTarget] = useState<SinkingFundItem | null>(null)
  /* Mount-tertunda untuk sheet berat — lihat `useLatch` di atas. */
  const addBudgetMounted = useLatch(showAddBudget)
  const addGoalMounted = useLatch(showAddGoal)
  const contributeMounted = useLatch(contributeTarget !== null)
  const sweepMounted = useLatch(showSweepModal)
  const reviewMounted = useLatch(showReview)
  /* ── HAPUS = KONFIRMASI + UNDO (paket 60) ────────────────────────────────
     Dua aksi merusak yang baru punya pintu di paket ini: mencabut budget
     kategori (60.1) dan mencabut celengan (60.2). Keduanya tidak langsung
     jalan — `pending*` menahan niatnya sampai user menekan Hapus di dialog,
     dan sesudahnya masih ada jendela Undo (`UNDO_WINDOW_MS`) seperti hapus
     tagihan (pola `bills-screen.tsx`).

     Jejak Undo disimpan di `useRef` (bukan state): yang menentukan "Undo masih
     berlaku?" adalah umurnya, bukan apa yang tampil di layar. */
  const [pendingBudgetDelete, setPendingBudgetDelete] = useState<BudgetItem | null>(null)
  const [pendingFundDelete, setPendingFundDelete] = useState<SinkingFundItem | null>(null)
  const budgetUndoRef = useRef<{ item: BudgetItem; index: number } | null>(null)
  const fundUndoRef = useRef<number | null>(null)
  /** id budget yang sudah "dipensiunkan" — supaya `applyBudgetSave()` tidak
   *  memakai ulang id baris yang baru dicabut (paket 60.1) */
  const retiredBudgetIds = useRef<number[]>([])
  /** semua timer halaman — dibersihkan saat unmount supaya tidak ada set state
   *  pada komponen yang sudah hilang (pola `bills-screen.tsx`) */
  const timers = useRef<number[]>([])
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach((id) => window.clearTimeout(id))
  }, [])
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms))
  }
  /** navigasi proaktif: kartu celengan membuka halaman detail /budget/[id] */
  const router = useRouter()


  /* ── BUDGET KATEGORI — DATA USER, BUKAN SEED (revisi "tanpa seed") ───────
     Limit kategori disimpan di perangkat (`lib/budget-storage.ts`). Keadaan awal
     KOSONG; dibaca SETELAH mount supaya HTML server & render pertama client
     identik (tidak ada hydration mismatch). `spent` di kartu TIDAK disimpan —
     ia dihitung dari baris ledger nyata (lihat `periodBudgets` di bawah). */
  const [budgets, setBudgets] = useState<BudgetItem[]>([])
  const [budgetsHydrated, setBudgetsHydrated] = useState(false)
  useEffect(() => {
    setBudgets(readBudgets())
    setBudgetsHydrated(true)
  }, [])
  useEffect(() => {
    if (!budgetsHydrated) return
    writeBudgets(budgets)
  }, [budgets, budgetsHydrated])
  /* celengan = SATU STORE untuk seluruh app (paket 46), disaring TOMBSTONE
     (paket 60.2). Dulu halaman ini punya `useState(INITIAL_SINKING_FUNDS)`
     sendiri, sehingga celengan yang ditanam di sini tidak pernah muncul di
     kartu "Tabungan Impian" Home dan setoran di /budget/<id> tidak terlihat di
     sini. Sekarang tiga tempat itu membaca state yang sama
     (`lib/money/funds-store.ts`), dan celengan yang DIHAPUS user tidak lagi ikut
     kehitung sebagai kewajiban di Jatah Hari Ini. */
  const funds = useLiveFunds()

  /* ── JANGKAR TANGGAL + KONFIGURASI UANG USER (paket 57) ───────────────────
     `today` = tanggal perangkat, diisi setelah mount (`''` pada render pertama
     → hidrasi aman). Sebelumnya halaman ini memakai jangkar yang dipatok
     (`TODAY_ISO`/`CURRENT_DAY`), jadi "Sisa 4 hari" dan label periode bisa
     bercerita soal tanggal yang bukan hari ini. */
  const today = useTodayISO()
  const todayIso = today || TODAY_ISO
  /* pemasukan bulanan + total cicilan = milik USER (diisi di onboarding atau
     Pengaturan → Profil & Akun), bukan konstanta demo. */
  const settings = useUserMoneySettings()
  /* baris ledger NYATA — satu-satunya sumber uang keluar periode ini */
  const snapshot = useMoneyStore()
  /* true = snapshot uang masih dibaca. Isi halaman diganti kerangka supaya
     user tidak melihat angka nol sesaat lalu berubah (paket 110). */
  const hydrating = !snapshot.hydrated
  /** muat chunk sheet setelah halaman idle, bukan di jalur kritis hidrasi */
  useEffect(() => warmLazySheets(), [])
  /**
   * ── LEDGER HANYA KONTEKS AKTIF (perbaikan 6 Des 2026) ──────────────────────
   * Dulu halaman ini memakai `recordedTransactions(snapshot)` — SELURUH konteks —
   * sementara daftar budget & celengan di layar yang sama disaring konteks. Dua
   * akibat nyata:
   *   · pilihan "Pribadi/Keluarga" tidak mengubah angka Jatah Hari Ini, padahal
   *     angka di bawahnya berubah → user merasa angkanya tidak nyambung;
   *   · `DailyHudCard` di Home memakai ledger TERFILTER konteks
   *     (`recordedTransactionsForContext`), jadi dua layar bisa menampilkan dua
   *     angka "Jatah Hari Ini" untuk user yang sama.
   * Sekarang keduanya membaca daftar baris yang sama (`recordedTransactionsForContext`),
   * jadi satu user = satu angka, di layar mana pun.
   */
  const ledger = useMemo(
    () => recordedTransactionsForContext(snapshot, context),
    [snapshot, context],
  )
  /** hari ke berapa hari ini (status "telat" celengan & sapu bersih) */
  const currentDay = today ? dayOfMonth(today, CURRENT_DAY) : CURRENT_DAY

  /** caption di bawah judul — posisinya sama dengan baris tanggal Dashboard,
   *  jadi user membaca "konteks + isi halaman" dari titik yang sama.
   *
   *  PAKET 78: konteks `pribadi` TIDAK punya caption sama sekali (permintaan
   *  pemilik produk: hapus "Rencana uangmu sendiri."). Bukan cuma teksnya yang
   *  hilang — paragrafnya juga tidak dirender, jadi tidak ada ruang kosong yang
   *  tersisa di atas judul. Dua konteks lain tetap punya kalimatnya, dan
   *  kalimatnya tinggal di `lib/data/budget.ts` (`BUDGET_PAGE_COPY`), bukan di
   *  JSX seperti sebelumnya. */
  const scopeCaption = scopeCaptionFor(context)

  /* ── PERIODE AKTIF ─────────────────────────────────────────────────────
     Satu `window` dipakai bareng oleh kartu Jatah Hari Ini, daftar kategori,
     dan garis pacing — jadi tidak mungkin ada dua angka periode berbeda di
     layar yang sama. `payday` cuma nama tampil untuk model 'custom'. */
  const period = useMemo(() => periodWindowForTab(periodTab, todayIso), [periodTab, todayIso])

  /* ── DATA TURUNAN — semua ikut konteks (Pribadi / Keluarga) ───────────── */
  const visibleBudgets = useMemo(
    () => budgets.filter((budget) => budget.scope === context),
    [budgets, context],
  )
  const visibleFunds = useMemo(
    () => funds.filter((fund) => fund.scope === context),
    [funds, context],
  )
  /**
   * SATU daftar budget, disaring periode aktif (bukan daftar terpisah).
   *
   * `spent` DIHITUNG dari baris ledger NYATA kategori ini di periode aktif —
   * bukan angka simpanan. Jadi kartu kategori selalu mencerminkan catatan user,
   * dan "sisa yang bisa disapu" pun tidak pernah mengarang.
   */
  const periodBudgets = useMemo(
    () =>
      budgetsForPeriod(visibleBudgets, period).map((budget) => ({
        ...budget,
        spent: spentForBudget(budget, ledger, period),
      })),
    [visibleBudgets, period, ledger],
  )

  /* H5-2 (audit UI/UX) — saran kategori budget dari RIWAYAT nyata: kategori
     pengeluaran tersering yang belum punya limit di konteks ini. Turunan murni
     (`suggestedBudgetCategory`), jadi tidak ada angka contoh yang dikarang. */
  const budgetSuggestion = useMemo(
    () =>
      suggestedBudgetCategory(
        ledger,
        visibleBudgets.map((budget) => budget.category),
      ),
    [ledger, visibleBudgets],
  )

  /* ── JATAH HARIAN — dihitung SETELAH cicilan & celengan (audit UX #2) ──
     Kalau kewajiban celengan periode ini melebihi uang yang masuk, `hud.shortfall`
     bernilai true → kartu Jatah Hari Ini pindah ke nada terracotta dan jatah
     harian DITAHAN, bukan ditampilkan seolah aman dibelanjakan.

     DUA PERBAIKAN 6 Des 2026 (keluhan "maksud jatah ditahan tuh kaya gimana?"):

     • CELENGAN YANG DIPOTONG = CELENGAN KONTEKS AKTIF (`visibleFunds`). Dulu
       daftar `funds` dikirim APA ADANYA dengan alasan "kartu ini metrik global",
       padahal daftar celengan di halaman yang sama disaring konteks: memilih
       "Pribadi" tetap menagih celengan "Keluarga", dan user tidak bisa melihat
       sumber angkanya di daftar mana pun. Sekarang yang dipotong = yang tampil.

     • PEMASUKAN & PENGELUARAN dari ledger konteks aktif (`ledger` di atas),
       sama dengan `DailyHudCard` di Home. Sebelumnya Home bisa menampilkan angka
       berbeda untuk user yang sama (Home mengabaikan `earned`, halaman ini tidak).

     `window` tetap menentukan panjang pembagi & kolam periode (tab Mingguan
     memakai pemasukan & pengeluaran MINGGU itu, tab Siklus Gajian memakai
     rentang 25-an).

     Angka panel Review & kartu kategori membaca `hud` dan `window` yang sama
     (lihat `spendingReview()`), jadi satu layar tidak mungkin punya dua cerita. */
  const spent = useMemo(() => spentInWindow(ledger, period), [ledger, period])
  const earned = useMemo(() => earnedInWindow(ledger, period), [ledger, period])
  /* Uang keluar HARI INI — dipakai METER Jatah Hari Ini (`hud.todayUsedPct`,
     paket 76). Tanpa ini `spentToday` default 0, jadi meternya selalu kosong
     padahal kartu Dashboard di halaman lain mengisinya. Sumbernya SAMA dengan
     kartu Home: baris ledger NYATA pada tanggal ini. */
  const spentToday = useMemo(() => spentOn(ledger, todayIso), [ledger, todayIso])
  const hud = useMemo(
    () =>
      computeDailyHud({
        monthlyIncome: settings.monthlyIncome,
        totalInstallments: settings.totalInstallments,
        sinkingFunds: visibleFunds,
        spent,
        spentToday,
        earned,
        window: period,
      }),
    [
      settings.monthlyIncome,
      settings.totalInstallments,
      visibleFunds,
      spent,
      spentToday,
      earned,
      period,
    ],
  )

  /* ── PEMASUKAN DI PERIODE AKTIF (PRD 2B.3) ─────────────────────────────
     Tidak ada pemasukan di jendela → kartu Dry Spell (tanpa Rp 0/hari).
     Pemasukan masuk di tengah periode → catatan kecil di bawah jatah harian. */
  /* PAKET 57 - dua keadaan yang dibedakan kartu:
       - `!income.configured` -> CTA "atur pemasukan" (angka belum bisa dihitung);
       - `!income.hasIncome`  -> Dry Spell (sudah diatur, belum ada catatan masuk).
     Sumbernya konfigurasi user + baris ledger NYATA, bukan `HISTORY_TRANSACTIONS`. */
  const income = useMemo(
    () => periodIncome(period, ledger, settings.monthlyIncome),
    [period, ledger, settings.monthlyIncome],
  )

  /* ── AKSI ────────────────────────────────────────────────────────────── */

  /**
   * Hapus budget kategori (paket 60.1) — tiga langkah, urutannya disengaja:
   *   1. `handleDeleteBudget` hanya MENAHAN niatnya (dialog konfirmasi);
   *   2. `confirmBudgetDelete` mencabut barisnya lewat `removeBudget()` dan
   *      mencatat posisi aslinya untuk Undo, lalu memberi tahu dengan jujur bahwa
   *      saldo & Jatah Harian TIDAK berubah;
   *   3. `undoBudgetDelete` mengembalikannya ke posisi semula — kalau jendelanya
   *      sudah lewat, user diberi tahu apa adanya (bukan diam-diam gagal).
   */
  function handleDeleteBudget(budget: BudgetItem) {
    setPendingBudgetDelete(budget)
  }

  function confirmBudgetDelete() {
    if (!pendingBudgetDelete) return
    const target = pendingBudgetDelete
    const result = removeBudget(budgets, target.id)
    setPendingBudgetDelete(null)
    /* tidak ada baris yang cocok (mis. state berubah di tab lain) → tidak ada
       yang berubah, jadi tidak ada toast "berhasil" */
    if (!result.removed) return

    setBudgets(result.budgets)
    budgetUndoRef.current = result.removed
    /* id-nya dipensiunkan: budget berikutnya tidak boleh mewarisi id baris ini
       selama jendela Undo masih hidup */
    retiredBudgetIds.current = [...retiredBudgetIds.current, target.id]

    toast(BUDGET_DELETE_TOAST.title(target.category), {
      description: BUDGET_DELETE_TOAST.description,
      action: { label: BUDGET_DELETE_TOAST.undo, onClick: () => undoBudgetDelete(target.id) },
      /* lama toast = lama hak undo; keduanya dibaca dari satu konstanta */
      duration: UNDO_WINDOW_MS,
    })
    later(() => {
      if (budgetUndoRef.current?.item.id === target.id) budgetUndoRef.current = null
    }, UNDO_WINDOW_MS)
  }

  function undoBudgetDelete(budgetId: number) {
    const removal = budgetUndoRef.current
    if (!removal || removal.item.id !== budgetId) {
      toast(BUDGET_DELETE_TOAST.expired)
      return
    }
    budgetUndoRef.current = null
    setBudgets((prev) => restoreBudget(prev, removal))
    /* id-nya dipakai lagi oleh baris ini → dilepas dari daftar pensiun supaya
       tidak ada id yang "hangus" tanpa alasan */
    retiredBudgetIds.current = retiredBudgetIds.current.filter((id) => id !== budgetId)
    toast.success(BUDGET_DELETE_TOAST.undoneTitle, {
      description: BUDGET_DELETE_TOAST.undoneDescription,
    })
  }

  /**
   * Hapus celengan (paket 60.2) — pola yang sama dengan hapus budget, tapi
   * konsekuensinya menyentuh UANG: kewajiban bulanannya berhenti dipotong dari
   * kolam, jadi Jatah Harian naik. Karena itu dialognya memakai kalimat dari
   * `FUND_DELETE_COPY` (yang menyebut nominal kewajiban yang dilepas) dan
   * toast-nya menegaskan bahwa uang yang sudah disetor tetap tercatat.
   */
  function handleDeleteFund(fund: SinkingFundItem) {
    setPendingFundDelete(fund)
  }

  function confirmFundDelete() {
    if (!pendingFundDelete) return
    const target = pendingFundDelete
    const removed = deleteFund(target.id)
    setPendingFundDelete(null)
    if (!removed) return

    fundUndoRef.current = target.id
    toast(FUND_DELETE_TOAST.title(target.name), {
      description: FUND_DELETE_TOAST.description,
      action: { label: FUND_DELETE_TOAST.undo, onClick: () => undoFundDelete(target.id) },
      duration: UNDO_WINDOW_MS,
    })
    later(() => {
      if (fundUndoRef.current === target.id) fundUndoRef.current = null
    }, UNDO_WINDOW_MS)
  }

  function undoFundDelete(fundId: number) {
    if (fundUndoRef.current !== fundId) {
      toast(FUND_DELETE_TOAST.expired)
      return
    }
    fundUndoRef.current = null
    if (!restoreFund(fundId)) {
      toast(FUND_DELETE_TOAST.expired)
      return
    }
    toast.success(FUND_DELETE_TOAST.undoneTitle, {
      description: FUND_DELETE_TOAST.undoneDescription,
    })
  }

  /** 3F — simpan budget. Satu jalur untuk tambah & atur ulang limit: keputusan
   *  "baris baru atau baris yang sama" ada di `applyBudgetSave()` (paket 28),
   *  yang memakai kategori + konteks uang sebagai kunci. Jadi mustahil ada dua
   *  baris untuk satu kategori, dari jalan mana pun — dan toast-nya mengikuti
   *  mode yang BENAR-BENAR terjadi, bukan yang ditebak komponen. */
  function handleSaveBudget(data: Omit<BudgetItem, 'id' | 'spent'>) {
    /* id baris yang sudah dipensiunkan ikut dikirim: tanpa itu, budget baru bisa
       memakai ulang id baris yang baru dicabut (paket 60.1) */
    const result = applyBudgetSave(budgets, data, retiredBudgetIds.current)
    setBudgets(result.budgets)
    handleCloseAddBudget()

    if (result.mode === 'edit') {
      toast.success(BUDGET_SAVE_TOAST.updated(data.category), {
        description: BUDGET_SAVE_TOAST.updatedBody(money(data.limit)),
      })
      return
    }
    toast.success(BUDGET_SAVE_TOAST.created(data.category), {
      description: BUDGET_SAVE_TOAST.createdBody(money(data.limit)),
    })
  }

  /** tutup sheet tambah budget — sekaligus melepas kategori yang datang dari URL
   *  (dipakai sekali), jadi form berikutnya kembali mulai dari Step 1 */
  function handleCloseAddBudget() {
    setShowAddBudget(false)
    setPrefilledCategory(undefined)
  }

  /** H5-2 (audit UI/UX) — buka sheet tambah budget dengan kategori saran
   *  dari riwayat sudah terpilih. */
  function handleAddSuggested(category: string) {
    setPrefilledCategory(category)
    setShowAddBudget(true)
  }

  /** 4C — celengan baru selalu mulai dari benih 🧩 (ditulis lewat store, jadi
   *  ia langsung muncul juga di Home & bisa dibuka halaman detailnya) */
  function handleSaveGoal(
    data: Omit<SinkingFundItem, 'id' | 'current' | 'stage' | 'contributedThisMonth'>,
  ) {
    addFund({
      name: data.name,
      target: data.target,
      deadline: data.deadline,
      priority: data.priority,
      scope: data.scope,
    })
    setShowAddGoal(false)
    toast.success(FUND_CREATE_TOAST.title, { description: FUND_CREATE_TOAST.body(data.name) })
  }

  /** 4B — setoran: saldo celengan naik, tanaman tumbuh, & riwayat setoran
   *  bertambah SEKALIGUS (satu tulisan di store, jadi halaman detail yang
   *  membaca setoran yang sama tidak mungkin bercerita beda) */
  function handleContribute(fundId: number, amount: number, walletId: string) {
    /* Dua sebab penolakan dibedakan SEBELUM memanggil store: saldo dompet sumber
       tidak cukup (uang setoran benar-benar keluar dari dompet) vs celengannya
       sudah dihapus. Dulu keduanya jatuh ke kalimat "celengan sudah tidak ada",
       jadi user yang saldonya kurang diberi tahu hal yang salah. */
    /* Nama dompet dibaca dari LEDGER HIDUP lebih dulu (paket 104): dompet buatan
       user tidak ada di tabel sumber statis, dan dulu namanya muncul sebagai
       "Dompet" di kalimat saldo. */
    const walletName =
      walletNameOfId(getMoneySnapshot(), walletId) || walletSourceName(walletId)
    const funds = walletFundsCheckById(getMoneySnapshot(), walletId, amount)
    if (funds.known && !funds.sufficient) {
      toast.error(FUND_CONTRIBUTE_INSUFFICIENT_COPY.title, {
        description: FUND_CONTRIBUTE_INSUFFICIENT_COPY.body(walletName),
      })
      return
    }
    const result = contributeToFund(fundId, amount, walletId)
    /* store menolak → tutup sheet & katakan apa adanya; jangan tinggalkan user
       menebak kenapa tidak terjadi apa-apa. DUA sebab diucapkan dengan DUA
       kalimat: celengannya memang sudah hilang, atau DOMPET yang dipilih sudah
       tidak ada. Dulu semuanya jatuh ke "celengan sudah tidak ada", padahal
       celengannya jelas ada di layar — dan itu yang membuat pemilik produk
       mengira app-nya rusak. */
    if (!result) {
      setContributeTarget(null)
      if (fundById(getFundsSnapshot(), fundId)) {
        toast.error(FUND_CONTRIBUTE_WALLET_GONE_COPY.title, {
          description: FUND_CONTRIBUTE_WALLET_GONE_COPY.body,
        })
      } else {
        toast(FUND_DELETE_COPY.goneNote)
      }
      return
    }
    setContributeTarget(null)
    /* ── REKAM KE LEDGER DIPINDAH KE STORE (paket 65 · Tugas B) ─────────────
       Dulu baris `saving` ditulis DI SINI, jadi setoran dari pintu lain
       (`goal-detail-screen.tsx`, modal review, sapu bersih) tidak pernah
       tercatat. Sekarang `contributeToFund()` (di store) yang menulis baris
       ledger, sehingga SEMUA pemanggilnya otomatis tercatat di Riwayat &
       menggerakkan saldo dompet. UI tinggal memberi tahu user. */
    toast.success(FUND_DETAIL_COPY.setToastTitle(money(amount), result.fund.name), {
      description: FUND_DETAIL_COPY.setToastHint(walletName),
    })
  }

  /** 3G — sapu sisa budget ke celengan pilihan */
  function handleSweep(fundId: number) {
    const target = funds.find((fund) => fund.id === fundId)
    /* yang disapu = sisa budget PERIODE yang sedang dilihat (persis yang
       ditampilkan kartu Sapu Bersih, bukan seluruh daftar konteks) */
    const swept = totalSurplus(periodBudgets)
    const sweptIds = new Set(
      periodBudgets.filter((budget) => budget.limit - budget.spent > 0).map((b) => b.id),
    )

    /* satu tulisan ke store: progres + baris riwayat "Sisa budget" (Sapu Bersih
       bukan dompet, jadi sumbernya punya nama sendiri — lihat CONTRIBUTION_SOURCES) */
    const sweptRow = sweepIntoFund(fundId, swept)
    /* celengan tujuannya keburu dihapus → TIDAK ada yang berpindah, jadi limit
       kategori juga tidak boleh dianggap terpakai (dulu baris di bawah tetap
       jalan dan toast "berhasil" muncul padahal store menolak) */
    if (!sweptRow) {
      setShowSweepModal(false)
      toast(FUND_DELETE_COPY.goneNote)
      return
    }
    /* sisa dianggap terpakai → limit mulai dari nol lagi bulan depan */
    setBudgets((prev) =>
      prev.map((budget) =>
        sweptIds.has(budget.id) ? { ...budget, spent: budget.limit } : budget,
      ),
    )
    setShowSweepModal(false)
    toast.success(FUND_SWEEP_TOAST.title(money(swept), target?.name ?? 'celengan'), {
      description: FUND_SWEEP_TOAST.body,
    })
  }

  /** Detail celengan: progres besar + riwayat setoran + tanaman yang tumbuh.
   *  Kartu Celengan Impian (badan kartu) BENAR-BENAR membuka halaman detail —
   *  route `app/budget/[id]/page.tsx`. Sebelumnya aksi ini cuma memunculkan
   *  toast "belum tersedia" (jalan buntu di dalam app, Fase 1 ROADMAP).
   *
   *  Penjaga "celengan baru cuma ada di halaman ini" DIHAPUS di paket 46:
   *  celengan sekarang hidup di store yang sama dengan halaman detailnya
   *  (`lib/money/funds-store.ts`), jadi SEMUA celengan di daftar ini — termasuk
   *  yang baru ditanam — punya halaman yang benar-benar bisa dibuka. */
  function handleOpenFund(fund: SinkingFundItem) {
    router.push(`/budget/${fund.id}`)
  }

  /** CTA "Review Pengeluaran Hari Ini" — dari banner over-budget (Zona A) maupun
   *  tombol `Review Pengeluaran →` di kartu kategori. Sejak prompt 19 keduanya
   *  membuka PANEL ringkasan hari ini, bukan toast "panel segera hadir". */
  function handleReviewCoach() {
    setShowReview(true)
  }

  /** Kaki panel: lanjut ngobrol sama Minca dengan pertanyaan sudah terisi.
   *  Panel ditutup DULU, baru AI Coach dibuka: dua overlay yang hidup bersamaan
   *  bikin glitch di mobile (bottom sheet z-[70] menutupi panel chat z-[60]
   *  selama animasi tutupnya), jadi kita beri jeda sepanjang animasi itu.
   *  Pertanyaannya dikirim lewat bus event — state percakapan tetap SATU, milik
   *  `ai-chat-widget.tsx` (lihat lib/ai-chat-bus.ts untuk alasannya). */
  function handleContinueToCoach() {
    setShowReview(false)
    window.setTimeout(
      () => openAICoachWithSeed(SPENDING_REVIEW_COPY.coachSeed),
      COACH_HANDOFF_MS,
    )
  }

  /** Tab zona kini HANYA untuk mobile (audit #4: di desktop kedua zona sudah
   *  tampil berdampingan, jadi tab = redundansi UX). Cukup ganti zona aktif. */
  function handleZoneTab(tab: ZoneTab) {
    setActiveTab(tab)
  }

  /* ── RENDER ──────────────────────────────────────────────────────────── */
  return (
    <ScreenShell>
      {/* ── BARIS KONTEKS + ZONA (mobile) ─────────────────────────────────────
          PAKET 75: header logo+avatar milik halaman ini DIHAPUS. Header mobile
          sekarang SATU untuk semua halaman, di-render `ScreenShell`
          (`app-mobile-header`): logo, lonceng, tombol mata (kondisional), menu.
          Halaman ini cukup menyisakan pemilih konteks + tab zona di barisnya
          sendiri, mengikuti pola Dashboard.

          Pemilih konteksnya kini DROPDOWN label-penuh (`ContextMenu`), sama
          persis dengan semua halaman lain — segmented control lama dicabut
          karena label panjang ("Keluarga"/"Bersama") terpotong di lebar sempit.
          Di desktop tab zona disembunyikan (kedua zona sudah berdampingan) dan
          pemilih konteksnya PINDAH ke baris judul di bawah. */}
      {/* ── baris judul — struktur & spasi identik dengan header Dashboard ─── */}
      <div className="mt-4 lg:mt-0 lg:flex lg:items-center lg:justify-between lg:gap-8">
        <div className="min-w-0">
          {/* caption konteks: HANYA keluarga & bersama (paket 78) — konteks pribadi
              tidak merender paragraf apa pun, jadi judulnya langsung di atas */}
          {scopeCaption ? (
            <p className="text-[14px] font-medium text-forest-muted">{scopeCaption}</p>
          ) : null}
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-forest lg:text-4xl">
            {BUDGET_PAGE_COPY.title}
          </h1>
          <div className="mt-2 hidden flex-wrap items-center gap-2 lg:mt-3 lg:flex">
            <MetaChip icon={TargetIcon}>
              {BUDGET_PAGE_COPY.budgetCount(visibleBudgets.length)}
            </MetaChip>
            <MetaChip icon={PiggyBank}>
              {BUDGET_PAGE_COPY.fundCount(visibleFunds.length)}
            </MetaChip>
          </div>
        </div>
        <div className="hidden items-center gap-3 lg:flex">
          {/* audit 46: switcher konteks untuk DESKTOP. Dulu ia hanya hidup di
              header mobile, sementara blok "Konteks Uang" sudah dihapus dari
              Sidebar → user desktop tidak punya cara berpindah ke Keluarga /
              Bersama, jadi Budget & Dashboard tampak "cuma Pribadi". */}
          <ContextMenu value={context} onChange={setContext} className="w-44" />
          <GlobalPrivacyToggle />
        </div>
      </div>

      {/* Konteks + tab zona (MOBILE) — diletakkan SETELAH judul supaya hierarki
          halaman terbaca: judul dulu, baru cara berpindah zona. Di desktop tab
          disembunyikan karena kedua zona sudah tampil berdampingan. */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 lg:hidden">
        <ContextMenu value={context} onChange={setContext} className="w-56" />
        <ZoneTabs value={activeTab} onChange={handleZoneTab} />
      </div>

      {hydrating ? (
        <div
          data-catetind-skeleton
          className="mt-6 space-y-4 lg:mt-8"
          aria-busy="true"
          aria-live="polite"
        >
          <SkeletonCard lines={3} />
          <SkeletonCard lines={4} />
        </div>
      ) : (
        <>
      {/* ── JATAH HARI INI — kartu super-hero full-width (audit #3) ──────────
          Membentang SEBELUM halaman terbelah dua kolom: metrik global tidak
          boleh dikurung di dalam kolom "Budget Kategori". */}
      <div className="mt-6 lg:mt-8">
        <DailyHudSummary
          hud={hud}
          masked={masked}
          window={period}
          income={income}
          /* rincian celengan penyebab + CTA "Kelola celengan" yang pindah ke
             zona Celengan Impian pada halaman ini (bukan tautan ke halaman lain) */
          funds={visibleFunds}
          onManageFunds={() => setActiveTab('goals')}
        />
      </div>

      {/* ── KONTEN: mobile = satu zona per tab, desktop = dua kolom ───────── */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={context}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -14 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="mt-5 grid grid-cols-1 gap-5 pb-2 lg:mt-6 lg:grid-cols-12 lg:gap-6"
        >
          {/* ZONA A — Budget Kategori */}
          <section
            id="zone-budget"
            aria-label={BUDGET_PAGE_COPY.zoneBudget}
            className={cn(
              'scroll-mt-36 lg:col-span-7 lg:scroll-mt-40',
              activeTab !== 'budget' && 'hidden lg:block',
            )}
          >
            <div className="mb-3 hidden items-center justify-between gap-3 lg:flex">
              <h2 className="font-display text-[18px] font-semibold tracking-tight text-forest">
                {BUDGET_PAGE_COPY.zoneBudget}
              </h2>
              <span
                className="rounded-full bg-sage/50 px-2 py-0.5 text-[11.5px] font-semibold text-forest-muted tabular-nums"
                aria-label={BUDGET_PAGE_COPY.budgetPeriodCount(period.label)}
              >
                {periodBudgets.length}
              </span>
            </div>
            <BudgetZoneA
              budgets={periodBudgets}
              masked={masked}
              window={period}
              periodTab={periodTab}
              onPeriodChange={setPeriodTab}
              onAddBudget={() => setShowAddBudget(true)}
              onSweep={() => setShowSweepModal(true)}
              onReviewCoach={handleReviewCoach}
              onDeleteBudget={handleDeleteBudget}
              suggestion={budgetSuggestion}
              onAddSuggested={handleAddSuggested}
            />
          </section>

          {/* ZONA B — Celengan Impian */}
          <section
            id="zone-goals"
            aria-label={BUDGET_PAGE_COPY.zoneGoals}
            className={cn(
              'scroll-mt-36 lg:col-span-5 lg:scroll-mt-40',
              activeTab !== 'goals' && 'hidden lg:block',
            )}
          >
            <div className="mb-3 hidden items-center justify-between gap-3 lg:flex">
              <h2 className="font-display text-[18px] font-semibold tracking-tight text-forest">
                {BUDGET_PAGE_COPY.zoneGoals}
              </h2>
              <span className="rounded-full bg-sage/50 px-2 py-0.5 text-[11.5px] font-semibold text-forest-muted tabular-nums">
                {visibleFunds.length}
              </span>
            </div>
            <BudgetZoneB
              funds={visibleFunds}
              masked={masked}
              currentDay={currentDay}
              onAddGoal={() => setShowAddGoal(true)}
              onContribute={setContributeTarget}
              onOpenFund={handleOpenFund}
              onDeleteGoal={handleDeleteFund}
            />
          </section>
        </motion.div>
      </AnimatePresence>
        </>
      )}

      {/* ── BOTTOM SHEET (mobile) / DIALOG (desktop) ─────────────────────── */}
      {addBudgetMounted && (
        <AddBudgetSheet
          open={showAddBudget}
          onClose={handleCloseAddBudget}
          scope={context}
          initialPeriod={periodFromTab(periodTab)}
          initialCategory={prefilledCategory}
          /* daftar yang SAMA dengan yang dibaca kartu kategori (tersaring konteks):
             dari sini sheet tahu kategori mana yang sudah punya limit → mode
             "Atur Ulang Limit", jadi baris ganda tidak mungkin lahir (paket 28) */
          existingBudgets={visibleBudgets}
          onSave={handleSaveBudget}
        />
      )}
      {addGoalMounted && (
        <AddGoalSheet
          open={showAddGoal}
          onClose={() => setShowAddGoal(false)}
          scope={context}
          onSave={handleSaveGoal}
        />
      )}
      {contributeMounted && (
        <ContributeSheet
          fund={contributeTarget}
          open={contributeTarget !== null}
          onClose={() => setContributeTarget(null)}
          onContribute={handleContribute}
          masked={masked}
        />
      )}
      {sweepMounted && (
        <SweepSheet
          open={showSweepModal}
          onClose={() => setShowSweepModal(false)}
          budgets={periodBudgets}
          funds={funds}
          masked={masked}
          onConfirm={handleSweep}
        />
      )}
      {/* Panel review hari ini — dibuka dua CTA over-budget (prompt 19).
          Menerima `hud`/`period`/`income` yang SAMA dengan kartu di atasnya,
          jadi angka panel tidak mungkin beda dari layar ini. */}
      {reviewMounted && (
        <SpendingReviewSheet
          open={showReview}
          onClose={() => setShowReview(false)}
          hud={hud}
          window={period}
          income={income}
          masked={masked}
          txs={ledger}
          todayISO={todayIso}
          onContinueChat={handleContinueToCoach}
        />
      )}

      {/* ── KONFIRMASI HAPUS (paket 60) ──────────────────────────────────────
          Dua dialog, dua kalimat jujur yang berbeda — dan keduanya memakai
          `<ConfirmDialog/>` yang sama dengan hapus tagihan/transaksi (satu
          wujud dialog untuk semua aksi merusak, `CONTEXT-WAJIB` §2). */}

      {/* hapus BUDGET: limit bukan uang → `note` menegaskan saldo & Jatah
          Harian TIDAK berubah (60.1) */}
      <AnimatePresence>
        {pendingBudgetDelete && (
          <ConfirmDialog
            titleId="hapus-budget-judul"
            overlayLabel={BUDGET_DELETE_COPY.overlay}
            title={BUDGET_DELETE_COPY.title}
            safety={BUDGET_DELETE_COPY.safety(UNDO_WINDOW_MS / 1000)}
            cancelLabel={BUDGET_DELETE_COPY.cancel}
            confirmLabel={BUDGET_DELETE_COPY.confirm}
            onCancel={() => setPendingBudgetDelete(null)}
            onConfirm={confirmBudgetDelete}
          />
        )}
      </AnimatePresence>

      {/* hapus CELENGAN: efeknya menyentuh uang → nominal kewajiban yang dilepas
          disebut lebih dulu (60.2 · temuan audit #4) */}
      <AnimatePresence>
        {pendingFundDelete && (
          <ConfirmDialog
            titleId="hapus-celengan-judul"
            overlayLabel={FUND_DELETE_COPY.overlay}
            title={FUND_DELETE_COPY.title}
            body={FUND_DELETE_COPY.body(pendingFundDelete.name)}
            safety={FUND_DELETE_COPY.safety(UNDO_WINDOW_MS / 1000)}
            cancelLabel={FUND_DELETE_COPY.cancel}
            confirmLabel={FUND_DELETE_COPY.confirm}
            onCancel={() => setPendingFundDelete(null)}
            onConfirm={confirmFundDelete}
          />
        )}
      </AnimatePresence>
    </ScreenShell>
  )
}

/**
 * Kalimat efek uang untuk dialog hapus celengan.
 *
 * Nominalnya dihitung dengan `sinkingObligationOf([fund])` — rumus yang SAMA
 * dengan yang memotong kolam Jatah Hari Ini — jadi angka yang dijanjikan dialog
 * tidak mungkin berbeda dari yang benar-benar terjadi. Kalau kewajibannya nol
 * (sudah disetor bulan ini / target penuh), dialog TIDAK menjanjikan kenaikan;
 * ia memakai `noObligationNote` yang mengatakan jatah hariannya tetap.
 */
function fundDeleteNote(fund: SinkingFundItem, masked: boolean): string {
  const obligation = sinkingObligationOf([fund])
  if (obligation <= 0) {
    return `${FUND_DELETE_COPY.cashNote} ${FUND_DELETE_COPY.noObligationNote}`
  }
  return `${FUND_DELETE_COPY.cashNote} ${FUND_DELETE_COPY.obligationNote(
    maskNominal(obligation, masked),
  )}`
}

/* ── Catatan design system ───────────────────────────────────────────────────
   Toggle privasi & pemilih konteks TIDAK didefinisikan lokal di halaman ini.
   Keduanya kini komponen baku yang dipakai semua halaman:
   • privasi → <GlobalPrivacyToggle /> (audit UX #7)
   • konteks → <ContextMenu />  — dropdown label-penuh (paket 65/75), dipakai di
     baris konteks MOBILE halaman ini dan cluster aksi DESKTOP (baris judul).
     State-nya dari <MoneyContextProvider> (root layout), jadi SATU konteks
     global yang sama untuk seluruh app.
   ────────────────────────────────────────────────────────────────────────── */

const ZONE_TABS: { id: ZoneTab; label: string }[] = [
  { id: 'budget', label: BUDGET_PAGE_COPY.zoneBudget },
  { id: 'goals', label: BUDGET_PAGE_COPY.zoneGoals },
]

/** Tab zona — HANYA dirender di mobile. Audit UX #4: di desktop tab DIHAPUS
 *  karena kedua zona sudah tampil berdampingan (tab = redundansi UX).
 *  PAKET 78: label & aria-label-nya dari `BUDGET_PAGE_COPY` — judul zona yang
 *  sama dengan <h2> desktop, jadi tab & judul mustahil berbeda kata. */
function ZoneTabs({ value, onChange }: { value: ZoneTab; onChange: (value: ZoneTab) => void }) {
  return (
    <div
      role="tablist"
      aria-label={BUDGET_PAGE_COPY.zonesAria}
      className="flex items-center gap-1 rounded-full bg-cream/70 p-1 ring-1 ring-soil/12"
    >
      {ZONE_TABS.map((tab) => {
        const active = value === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className="relative rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-200 active:scale-95"
          >
            {active && (
              <motion.span
                aria-hidden
                layoutId="budget-zone-pill"
                className="absolute inset-0 rounded-full bg-forest"
                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
              />
            )}
            <span className={cn('relative z-10', active ? 'text-mint' : 'text-forest-muted hover:text-forest')}>
              {tab.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

