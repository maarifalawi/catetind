'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { toast } from 'sonner'
import {
  ArrowLeftRight, Camera, Check, ChevronDown, Lock, Mic, PiggyBank, ScanLine, Tag, TrendingDown, TrendingUp, Wallet, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { newClientTxId } from '@/lib/client-tx'
import { useIsBottomSheet } from '@/hooks/use-sheet-drag'
import { AI_QUOTA_EXHAUSTED_COPY } from '@/lib/ai-quota'
import {
  AMOUNT_MAX_DIGITS,
  formatAmountDigits,
  parseAmountInput,
  type AmountInputProblem,
} from '@/lib/money/amount-input'
import { amountInputFont } from '@/lib/typography'
import { useAiQuota } from '@/hooks/use-ai-quota'
import { FEATURE_LOCK_COPY } from '@/lib/data/upgrade'
import {
  shouldResetTransactionForm,
  transactionFormOpenKey,
  transactionFormResume,
  type TransactionFormResume,
} from '@/lib/data/transaction-form-reset'
import {
  shouldCompactTransactionForm,
  shouldPinTransactionActions,
} from '@/lib/data/transaction-form-density'
import { useSubscriptionGate } from '@/components/catetind/subscription-gate-provider'
import { useUpgradeGate } from '@/components/catetind/upgrade-gate-provider'
import { SubscriptionLockNote } from '@/components/catetind/subscription-lock-note'
import { AI_CAPTURE_COPY } from '@/lib/ai-chat'
import { requestReceiptTransaction, requestTextTransaction } from '@/lib/ai-capture-client'
import { readAiPrefs } from '@/lib/ai-prefs'
import { recordAiUsage } from '@/lib/ai-usage-store'
import { useVoiceTranscript } from '@/hooks/use-voice-transcript'
import {
  LOW_CONFIDENCE_THRESHOLD,
  parseSpokenTransaction,
  type ExtractedTransaction,
} from '@/lib/transaction-ai'
import {
  EDIT_TRANSACTION_COPY,
  TRANSACTION_FIXED_CATEGORY,
  TRANSACTION_INSUFFICIENT_FUNDS_COPY,
  TRANSACTION_INPUT_COPY,
  manualCategoryChoice,
  type HistoryTransaction,
} from '@/lib/data/history'
import { CategoryPicker } from '@/components/catetind/category-picker'
import { WalletPicker } from '@/components/catetind/wallet-picker'
import { useMoneyContext } from '@/components/catetind/money-context-provider'
import { usePrivacy } from '@/components/catetind/privacy-provider'
import { defaultWalletNameFor, captureWalletChoice, useMoneyStore, walletFundsCheck, walletFundsCheckById, walletIdOfName, walletSelectOptionsFor } from '@/lib/money/store'
/* ── Transaction Input Engine (inventaris 97a/b/c) ────────────────────────────
   Falsafah "Zero Cognitive Load & 4-Tap Strict Rule": tidak ada menu "mau input
   bagaimana?". Panel langsung membuka form manual — OCR & Voice cuma
   quick-action sekunder di dalam panel yang sama.

   PAKET 101 — DUA QUICK-ACTION ITU SEKARANG BENAR-BENAR AI.
   Sebelumnya keduanya MOCK: 📸 selalu mengisi "Rp 87.500" + nama dari nama
   berkas setelah 2,2 detik, dan 🎤 selalu mengisi "Beli kopi / Rp 25.000"
   setelah 3 detik. Itu sebabnya struk nyata (mis. total Rp 200.000.000) tetap
   terbaca "Rp 87.500" dan kategori tidak pernah terisi. Sekarang:
     · 📸 → `POST /api/ai/ocr` (model vision) lewat `requestReceiptTransaction`;
     · 🎤 → Web Speech API (`useVoiceTranscript`) → `POST /api/parse-voice`;
     · hasilnya mengisi NOMINAL, NAMA, KATEGORI, TIPE (dan DOMPET untuk ucapan)
       di form yang sama, dengan chip konfirmasi + kalimat jujur saat AI ragu;
     · gagal / total tak terbaca TIDAK diisi angka karangan.

   Satu engine, dua shell (biar perilaku mobile & web tidak pernah divergen):
   • layout="sheet"  → di dalam Vaul bottom sheet (TransactionBottomSheet)
   • layout="dialog" → di dalam modal tengah web (TransactionWebModal)

   Sejak paket 03 engine juga melayani MODE EDIT lewat prop `initial`: formnya
   terbuka sudah terisi (pre-filled) sehingga user cuma perlu membetulkan yang
   salah — bukan mengisi ulang dari nol. Mode tambah tidak berubah sama sekali.

   PAKET 42 (audit Stage 5) menambahkan empat hal yang semuanya di file ini:
     1. KUNCI SUBMIT + `clientTxId` → double-tap / Enter-lalu-tap tidak pernah
        jadi dua catatan (kuncinya diteruskan ke store lewat draft);
     2. NOMINAL MANUSIAWI → "2,5jt" = 2.500.000 (dulu 15!), batas 13 digit, dan
        input yang tak terbaca DIKATAKAN, bukan dibuang diam-diam;
     3. CHIP KONFIRMASI → nilai hasil parsing singkatan ditampilkan sebelum
        disimpan ("Rp 2.500.000?");
     4. KUOTA AI HABIS → tombol scan struk & input suara mati dengan penjelasan,
        sementara Catat manual tetap jalan penuh.

   PAKET 44 menahan pesan masalah sampai field ditinggalkan (blur) / submit,
   supaya user tidak dimarahi di tengah ketikan.

   PAKET 53 mengubah DUA hal di field nominal:
     1. TITIK RIBUAN DIRAPIKAN SAAT MENGETIK — field menampilkan `display` dari
        `parseAmountInput()` (bukan teks mentah), jadi "2000000" langsung terbaca
        "2.000.000" dan "2.000000" ikut dirapikan. Aman karena field ini
        `inputMode="numeric"`, ter-center, dan kursor selalu di ujung (lihat
        komentar kebijakan di `lib/money/amount-input.ts`);
     2. TIPOGRAFI — bobot turun dari `font-black` ke resep kanon angka app
        (`AMOUNT_INPUT*` di `lib/typography.ts`), dengan tiga tingkat ukuran yang
        mengecil saat angka makin panjang supaya 13 digit tetap muat di 375 px.
   Blur/submit menormalkan field ke bentuk kanon (`formatAmountDigits`) supaya
   satu nominal hanya punya SATU bentuk di layar — termasuk input singkatan.

   PAKET 54 (uji pemakaian 28 Sep 2026) mencabut TEBAKAN KATEGORI dari jalur
   manual, karena kategori disimpan sebagai fakta tanpa pernah dipilih user dan
   Riwayat jadi penuh kategori karangan:
     1. form TAMBAH punya PEMILIH KATEGORI sendiri — sejak paket 69 katalog
        9-grup (`lib/data/categories.ts`) lewat `CategoryPicker`; yang dianggap
        sah tetap satu daftar (`isCanonicalCategory` di `lib/data/history.ts`);
     2. badge "AI Suggested" + field `suggested` per tipe DIHAPUS: tidak ada lagi
        kategori yang tampil mengaku hasil AI lalu tersimpan tanpa persetujuan;
     3. form TERTAHAN tanpa pilihan user (tombol Catat nonaktif + petunjuk dari
        `lib/data/history.ts`); `'Lainnya'` tidak pernah dikirim diam-diam —
        kecuali Tabungan/Transfer, yang kategorinya memang aturan dan alasannya
        ditulis di layar (bukan tebakan, bukan pilihan).
   Aturan nilainya tinggal di `manualCategoryChoice()` (`lib/data/history.ts`),
   jadi yang diuji murni & yang dipakai engine adalah aturan yang sama.

   MODE RAPAT SAAT KEYBOARD TERBUKA (keluhan pemilik produk, 4 Des 2026).
   Di HP, keyboard menutupi 40-50% layar; dengan form penuh baris tombol Catat
   tertinggal di belakang keyboard (iOS) atau terpotong tepi layar (Android).
   Karena itu engine sekarang punya dua kepadatan, dan aturannya MURNI di
   `lib/data/transaction-form-density.ts` (+ test-nya):
     · `compact` — hanya di layout sheet, layar sempit, mode tambah, tanpa
       `extraFields`, dan selama field nominal DIFOKUS: label pemilih
       disembunyikan, kategori & dompet duduk sebaris (`compact` di kedua
       pemilih), kolom catatan ditutup, tinggi kosong stage dihapus, dan tombol
       chevron "buka detail" tersedia. Blur = form penuh kembali.
     · `pinActions` — di layout sheet, baris 📸/Catat/🎤 + semua penjelasan
       paket/kuota dibungkus wadah `sticky bottom-0`, jadi TIDAK PERNAH ikut
       tergulir keluar layar. Area gulir tinggal badan form-nya saja.
   Layout dialog (modal web, sheet kalender, sheet edit) tidak berubah sama
   sekali: baik `compact` maupun `pinActions` selalu false di sana. */

export type TransactionTypeId = 'expense' | 'income' | 'saving' | 'transfer'

/**
 * Payload submit engine.
 *
 * `category`/`wallet`/`date` HANYA terisi di mode edit: di mode tambah, tiga
 * nilai itu belum ada di form (ditentukan AI/backend), sedangkan di mode edit
 * semuanya sudah punya nilai dan bisa dikoreksi user. Karena opsional, shell
 * lama (bottom sheet, modal web, onboarding, joint wallet, kalender) tidak perlu
 * diubah sama sekali.
 */
export interface TransactionDraft {
  amount: number
  note: string
  type: TransactionTypeId
  category?: string
  wallet?: string
  /**
   * ID dompet yang dipilih (paket 102).
   *
   * Wajib dikirim bersama `wallet` sejak user boleh punya beberapa dompet
   * bernama sama: `postTransaction` memakai ID ini kalau ada, sehingga saldo
   * yang bergerak adalah dompet yang benar-benar dipilih — bukan dompet pertama
   * yang namanya kebetulan sama.
   */
  walletId?: string
  /** tanggal lokal `YYYY-MM-DD` */
  date?: string
  /**
   * Kunci idempotensi aksi tulis (paket 42). Diisi engine untuk mode TAMBAH;
   * shell meneruskannya ke store, dan store menolak baris kedua dengan kunci
   * yang sama — jadi double-tap/Enter-lalu-tap tidak pernah jadi dua catatan.
   * Mode edit sengaja tidak mengirimnya (edit tidak menulis baris baru).
   */
  clientTxId?: string
}

/** mode tampilan stage tengah engine */
type SheetMode = 'manual' | 'ocr' | 'voice' | 'parsing'

type TransactionType = {
  id: TransactionTypeId
  label: string
  icon: LucideIcon
  /** kelas pil saat aktif — accent per tipe (plum/olive/cantelope) */
  active: string
}

/**
 * Daftar tipe uang di engine.
 *
 * Field `suggested` DIHAPUS di paket 54: dulu tiap tipe membawa kategori
 * "tebakan AI" (Pengeluaran→Makanan, Pemasukan→Gaji Utama, Tabungan→Dana
 * Darurat) yang ikut TERSIMPAN tanpa user pernah memilihnya. Sekarang kategori
 * datang dari pilihan user (form tambah) atau dari aturan tipe
 * (`TRANSACTION_FIXED_CATEGORY` di `lib/data/history.ts`) — tidak ada tebakan.
 *
 * Chip `transfer` DIHAPUS di paket 55 — keputusannya sengaja (opsi b), bukan
 * lupa:
 *
 *   Engine ini TIDAK PUNYA dompet tujuan (formnya cuma membawa satu nama dompet
 *   dari konteks aktif), jadi chip Transfer di sini menulis baris `transfer` SATU
 *   SISI: uangnya keluar dari dompet dan tidak mendarat di mana pun — persis
 *   keluhan "fitur transfer masih ngambang". Sejak paket 55 store MENOLAK
 *   tulisan seperti itu (`postTransaction` mengembalikan `null` untuk
 *   `type: 'transfer'`), dan chip yang selalu gagal lebih buruk daripada chip
 *   yang tidak ada.
 *
 *   Pintu pindah dana sekarang berada di tempat yang memang punya kedua ujungnya:
 *   sheet `TransferFlow` (dari-dompet → ke-dompet → berapa) yang dibuka dari
 *   popover kartu dompet di /wallet, tombol “Pindah Dana” di /wallet/[id], entri
 *   menu “Lainnya” di bottom nav, dan sidebar desktop. Satu aksi, satu alur.
 */
const TYPES: TransactionType[] = [
  {
    id: 'expense',
    label: 'Pengeluaran',
    icon: TrendingDown,
    active: 'bg-hud-terracotta/[0.12] text-hud-terracotta ring-hud-terracotta/25',
  },
  {
    id: 'income',
    label: 'Pemasukan',
    icon: TrendingUp,
    active: 'bg-sage text-forest ring-forest/15',
  },
  {
    id: 'saving',
    label: 'Tabungan',
    icon: PiggyBank,
    active: 'bg-hud-amber/[0.18] text-hud-terracotta ring-hud-amber/40',
  },
]

/**
 * Meta tipe yang TIDAK ditawarkan lagi sebagai pilihan BARU, tapi tetap harus
 * bisa ditampilkan kalau baris yang sedang dibuka MEMANG sudah bertipe itu
 * (mode edit) — paket 55.
 *
 * Alasannya: baris `transfer` yang dibuat lewat alur Pindah Dana tetap bisa
 * dibuka di sheet Edit dari Riwayat. Kalau chipnya hilang sama sekali dari
 * daftar, header tipe di sheet itu tidak menunjukkan apa-apa padahal barisnya
 * jelas-jelas pindah dana — dan menekan chip mana pun di situ berarti mengubah
 * baris pindah dana menjadi catatan belanja (yang melepas dompet lawannya).
 * Karena itu tipenya ditampilkan apa adanya, tapi tidak pernah jadi tawaran.
 */
const RETIRED_TYPES: TransactionType[] = [
  {
    id: 'transfer',
    label: 'Transfer',
    icon: ArrowLeftRight,
    active: 'bg-hud-sage/[0.3] text-forest ring-hud-sage/50',
  },
]

/**
 * SEMUA tipe yang tersedia di engine. Dipakai sebagai nilai default prop
 * `types`, jadi shell yang tidak peduli urusan ini tidak berubah perilakunya.
 */
const ALL_TYPE_IDS: readonly TransactionTypeId[] = TYPES.map((item) => item.id)

/**
 * Kelas kolom sesuai jumlah tipe yang DITAWARKAN shell.
 *
 * Sengaja peta kelas literal (bukan `grid-cols-${n}` atau `style`): kelas yang
 * dirakit dinamis tidak terlihat oleh pemindai Tailwind, dan nilai yang tidak
 * ada di peta jatuh ke 4 kolom — grid tetap rapi walau daftarnya keliru.
 */
const TYPE_COLUMNS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
}

/** tinggi tiap bar gelombang suara (px) — mode voice */
const WAVE = [10, 20, 32, 18, 26, 14, 22]
/**
 * Lama kunci submit (paket 42). Cukup lama untuk menelan double-tap & Enter-tap,
 * cukup pendek supaya tombol tidak terasa "nyangkut" kalau shell-nya tidak
 * menutup panel (mis. dari halaman Joint yang membiarkan sheet terbuka).
 */
const SUBMIT_LOCK_MS = 600

/** masalah input nominal → kalimat yang menyebut jalan keluarnya (`lib/data/history.ts`) */
function amountProblemCopy(problem: AmountInputProblem): string {
  switch (problem) {
    case 'tooBig':
      return TRANSACTION_INPUT_COPY.amountTooBig(AMOUNT_MAX_DIGITS)
    case 'negative':
      return TRANSACTION_INPUT_COPY.amountNegative
    case 'fraction':
      return TRANSACTION_INPUT_COPY.amountFraction
    default:
      return TRANSACTION_INPUT_COPY.amountUnsupported
  }
}

/** getar fisik sukses — browser tanpa Vibration API (iOS Safari) cukup diabaikan */
function haptic(pattern: number[]) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern)
  } catch {
    /* haptic itu bonus, bukan syarat sukses — jangan sampai blokir submit */
  }
}

/** gaya kontrol kecil mode edit — senada dengan field catatan di atasnya */
const EDIT_CONTROL_CLASS =
  'w-full rounded-xl bg-soil/[0.09] px-3 py-2.5 text-[13.5px] font-medium text-forest outline-none ring-1 ring-transparent transition-all focus:bg-cream focus:ring-forest/15'

export function TransactionInputEngine({
  active,
  defaultType = 'expense',
  layout = 'sheet',
  initial = null,
  onSubmitted,
  sourceLabel,
  sourceId,
  extraFields,
  onDraftChange,
  resumeDraft,
  onTransferRequest,
  types = ALL_TYPE_IDS,
  bypassPlanGate = false,
}: {
  /** panel sedang terbuka — pemicu reset form + auto-focus (bekerja baik saat
      engine di-unmount maupun dibiarkan ter-mount oleh shell yang inert) */
  active: boolean
  /** tipe terpilih saat panel dibuka */
  defaultType?: TransactionTypeId
  /** 'sheet' = bottom sheet mobile (padat) · 'dialog' = modal web (lega) */
  layout?: 'sheet' | 'dialog'
  /**
   * Transaksi yang sedang diubah. Diisi = engine masuk MODE EDIT: tipe, nominal,
   * deskripsi (nama), kategori, dompet, dan tanggal semuanya terisi dari data
   * lamanya. `null` (default) = perilaku lama persis (mode tambah).
   */
  initial?: HistoryTransaction | null
  /** dipanggil setelah submit valid — shell yang menutup panelnya. Payload
      dikirim supaya shell bisa menyisipkan transaksi ke daftar (halaman Joint
      Wallet memakainya untuk memperbarui timeline tanpa memuat ulang halaman) */
  onSubmitted: (payload: TransactionDraft) => void
  /** opsional: label sumber dana (mis. dompet bersama) yang auto-terpilih */
  sourceLabel?: string
  /**
   * opsional: ID dompet yang sudah pasti dari halaman pemanggil (paket 102).
   *
   * `sourceLabel` saja tidak cukup kalau nama dompet tidak unik: halaman
   * `/wallet/[id]` bisa sedang membuka kartu BCA yang KEDUA, sedangkan store
   * akan memilih BCA pertama kalau yang dikirim hanya namanya. Diisi = catatan
   * dari halaman dompet selalu mendarat di dompet yang sedang dibuka.
   */
  sourceId?: string
  /** opsional: field tambahan khusus konteks (dipakai halaman Joint Wallet
      untuk pemilih split & toggle privasi) — dirender di bawah tombol Catat */
  extraFields?: ReactNode
  /**
   * opsional: isian yang DIPULIHKAN saat panel dibuka (bukan form kosong).
   *
   * Dipakai halaman Dompet Bersama: user membuka "Atur Pembagian" — yang
   * menutup sheet ini sebentar karena dua Drawer tidak boleh hidup bersamaan —
   * lalu kembali. Tanpa draft ini, effect reset mengosongkan nominal, catatan,
   * dan kategori yang barusan diketik. Shell lain tidak mengirimnya, jadi
   * perilakunya persis seperti sebelumnya.
   */
  resumeDraft?: TransactionFormResume | null
  /**
   * opsional: kabari shell setiap isian berubah (nominal, catatan, kategori,
   * tipe). Shell yang menyimpannya bisa memulangkan isian itu lewat
   * `resumeDraft` — jadi yang diketik user tidak hilang saat ia mampir ke
   * langkah lain di alur yang sama.
   */
  onDraftChange?: (draft: {
    amount: number
    note: string
    category: string
    type: TransactionTypeId
  }) => void
  /**
   * Pintu "Pindah Dana" (paket 70). Dikirim = pill Pindah Dana ikut tampil di
   * baris tipe, dan menekannya HANYA memanggil callback ini — shell yang menutup
   * panelnya lalu membuka alur pindah dana yang sebenarnya (`TransferFlow` →
   * `postTransfer`, satu baris dua sisi).
   *
   * Kenapa bukan "tipe keempat" di engine: form ini cuma punya SATU dompet
   * (sumber), sedangkan pindah dana wajib punya dompet TUJUAN. Kalau engine
   * menulis tipe `transfer` sendiri, uangnya keluar tanpa mendarat di mana pun —
   * persis bug "transfer ngambang" yang ditutup paket 55. Jadi pintunya
   * diarahkan, bukan diduplikasi: satu aksi, satu alur tulis.
   *
   * Shell yang tidak mengirim prop ini (kalender, joint, edit) berperilaku persis
   * seperti sebelumnya — tidak ada pill baru.
   */
  onTransferRequest?: () => void
  /**
   * Tipe yang DITAWARKAN shell ini (paket 49). Default = ketiga tipe uang yang
   * memang bisa dicatat dari form ini (Pengeluaran/Pemasukan/Tabungan), jadi
   * shell lama tetap berperilaku sama.
   *
   * PAKET 55: `transfer` TIDAK PERNAH ditawarkan — form ini tidak punya dompet
   * tujuan, jadi catatan transfer dari sini selalu sepihak (uang keluar tanpa
   * mendarat di dompet mana pun). Pindah dana punya alurnya sendiri
   * (`TransferFlow`) yang menanyakan dompet asal DAN tujuan. Halaman Kalender
   * memakai prop ini untuk membatasi catatannya ke pemasukan & pengeluaran.
   *
   * Dikirim sebagai array KONSTAN (bukan literal di dalam render) supaya
   * identitasnya stabil — engine memakai nilai ini sebagai dependensi effect
   * reset form.
   */
  types?: readonly TransactionTypeId[]
  /**
   * true = jangan tahan tombol simpan karena paket.
   *
   * Dipakai Dompet Bersama: anggota yang DIUNDANG (akun gratis) wajib bisa
   * mencatat selama dompetnya aktif — yang berlangganan cukup pembuat dompet.
   * Fitur AI (scan/voice) TETAP mengikuti paket karena itu bukan fitur dompet.
   */
  bypassPlanGate?: boolean
}) {
  const isDialog = layout === 'dialog'
  const isEdit = initial !== null
  /* layar SEMPIT (< lg) — penanda yang sama dengan `useIsBottomSheet` di shell.
     Mode rapat hanya untuk HP: di desktop bottom sheet ini tidak pernah tertutup
     keyboard, jadi form penuh tetap bentuk yang benar. */
  const narrowViewport = useIsBottomSheet()
  /* Paket belum aktif → engine ini pintu input uang, jadi tombol "Catat" mati.
     Ditempel DI ENGINE, bukan di tiap shell (bottom sheet, modal web, joint,
     kalender, edit transaksi), supaya nol titik yang bisa terlewat. Form-nya
     tetap bisa dibuka & dibaca — yang berhenti hanya penyimpanannya. */
  const { inputLocked, planKnown, canUse } = useSubscriptionGate()
  /**
   * Kunci input yang BERLAKU di form ini. `bypassPlanGate` dipakai Dompet
   * Bersama: anggota gratis yang diundang tetap bisa mencatat (pembuat dompet
   * yang berlangganan). Fitur AI tidak ikut dibuka — lihat `captureLocked`.
   */
  const planLocked = inputLocked && !bypassPlanGate
  /* PINTU OCR & VOICE ADALAH FITUR BERBAYAR (paket 84, diperketat di paket
     100): dulu keduanya cuma membaca `inputLocked` + kuota, sehingga paket
     Catet Aja tetap bisa "scan struk" dan "input suara" — dulu bahkan lewat
     timer mock. Sekarang kemampuan paket diperiksa DI SINI, sebelum file picker
     atau mikrofon disentuh. Saat paket belum diketahui (`planKnown` false),
     tidak ada yang dikunci: mengunci berdasarkan ketidaktahuan akan
     memenjarakan build demo & user yang backend-nya sedang tidak bisa dibaca. */
  const ocrLocked = planKnown && !canUse('ocr')
  const voiceLocked = planKnown && !canUse('voice')
  const captureLocked = ocrLocked || voiceLocked
  const { openUpgrade } = useUpgradeGate()
  /* Kuota AI yang BENAR-BENAR terpakai (paket 42): dua quick-action di stage ini
     (scan struk & input suara) memang memanggil AI, jadi keduanya mati saat kuota
     habis — dengan penjelasan, dan TANPA mengunci pencatatan manual. */
  const quota = useAiQuota()
  const quotaExhausted = quota.exhausted
  /* PAKET 69 - SUMBER DOMPET: daftar dompet datang dari LEDGER nyata
     (`walletSelectOptionsFor`, paket 102), bukan konstanta mock: dompet yang
     baru ditambahkan user langsung muncul, yang sudah dihapus tidak pernah
     ditawarkan lagi. Sejak paket 102 daftarnya SATU BARIS PER DOMPET (bukan per
     nama), jadi tiga dompet bernama "BCA" tetap bisa dipilih satu per satu.
     Saldonya ikut tombol mata privasi global. */
  const walletSnapshot = useMoneyStore()
  const { context } = useMoneyContext()
  const { masked } = usePrivacy()
  const pickerWalletOptions = useMemo(
    () => walletSelectOptionsFor(walletSnapshot),
    [walletSnapshot],
  )
  /* PAKET 86 — dompet default ikut SNAPSHOT, bukan cuma `context`.
     `defaultWalletNameFor()` membaca state modul `live`; sebelum hidrasi selesai
     isinya masih kosong, sehingga memo ber-dependensi `[context]` bisa "mengunci"
     nilai '' (form mulai tanpa dompet walau konteks ini punya dompet, dan user
     terpaksa memilih manual). Dengan ikut `walletSnapshot`, nilainya dihitung
     ulang begitu dompet benar-benar masuk. */
  const contextDefaultWallet = useMemo(
    () => defaultWalletNameFor(context),
    [context, walletSnapshot],
  )
  /* ID dompet default — dihitung dari nama yang SAMA, jadi dua nilai ini tidak
     mungkin menunjuk dompet berbeda. */
  const contextDefaultWalletId = useMemo(
    () => walletIdOfName(walletSnapshot, contextDefaultWallet),
    [walletSnapshot, contextDefaultWallet],
  )

  const [typeId, setTypeId] = useState<TransactionTypeId>(defaultType)
  /**
   * Apa yang benar-benar diketik user — digit, titik ribuan, atau singkatan.
   *
   * PAKET 53: isi state ini adalah `display` dari parser (bukan teks mentah
   * DOM), jadi titik ribuan sudah rapi di sini: "2000000" → "2.000.000".
   * Singkatan ("2,5jt") & input bermasalah sengaja tetap mentah (lihat
   * kebijakan di `lib/money/amount-input.ts`).
   */
  const [amountText, setAmountText] = useState('')
  /**
   * Field nominal sudah DITINGGALKAN (blur) atau submit sudah dicoba?
   *
   * PAKET 44 — "jangan marah saat user masih mengetik". Sebelumnya pesan masalah
   * muncul di setiap ketikan, sehingga mengetik "25.000" berhenti di "25." atau
   * "2,5" dan langsung teriak "Nominalnya belum kebaca" padahal user baru setengah
   * jalan. Sekarang `problem` hanya DIKATAKAN setelah:
   *   · user meninggalkan field (blur) — di situ ia memang sudah selesai mengetik, atau
   *   · user menekan Catat/Enter (submit) — di situ ia perlu tahu kenapa tertahan.
   * Ketikan berikutnya melepas penanda ini lagi (`handleAmountChange`), jadi begitu
   * user membetulkan angkanya, pesan lama tidak menempel di layar.
   */
  const [amountSettled, setAmountSettled] = useState(false)
  /**
   * Field nominal sedang DIFOKUS = keyboard virtual kemungkinan besar terbuka.
   *
   * Penanda ini yang menyalakan "mode rapat" di bottom sheet mobile
   * (`lib/data/transaction-form-density.ts`): label pemilih disembunyikan,
   * kategori & dompet duduk sebaris, catatan ditutup, dan baris tombol
   * menempel di dasar — supaya TIDAK ADA tombol yang kepotong keyboard.
   * Begitu field ditinggalkan (blur / tombol "Detail"), form penuh kembali.
   */
  const [amountFocused, setAmountFocused] = useState(false)
  /**
   * MODE RAPAT — satu layar penuh tanpa gulir saat user mengetik nominal.
   * Aturannya murni & diuji di `lib/data/transaction-form-density.ts`; di sini
   * kita hanya memakainya. `pinActions` menempelkan baris 📸/Catat/🎤 di dasar
   * area gulir, jadi tombol tidak pernah ikut tergulir keluar layar.
   */
  const compact = shouldCompactTransactionForm({
    layout,
    amountFocused,
    editing: isEdit,
    hasExtraFields: Boolean(extraFields),
    narrowViewport,
  })
  const pinActions = shouldPinTransactionActions(layout)
  const [note, setNote] = useState('')
  /* tiga field yang HANYA hidup di mode edit — nilainya dari transaksi aslinya */
  const [category, setCategory] = useState('')
  const [wallet, setWallet] = useState('')
  /**
   * ID dompet dari pilihan user (paket 102) — dikirim ke store bersama `wallet`.
   *
   * `wallet` sendiri tetap disimpan karena ia yang dibaca layar & ditulis ke
   * baris kas, sementara `walletId` yang memastikan dompet KEMBAR bernama sama
   * terpotong di dompet yang benar.
   */
  const [walletId, setWalletId] = useState('')
  const [date, setDate] = useState('')
  const [mode, setMode] = useState<SheetMode>('manual')
  /** tombol Catat sedang memproses satu penyimpanan (paket 42) */
  const [submitting, setSubmitting] = useState(false)
  /**
   * Kalimat jujur setelah AI bekerja (paket 101): "AI kurang yakin…" atau
   * "totalnya belum jelas". Ditampilkan DI FORM (bukan cuma toast yang lewat),
   * dan hilang begitu user membetulkan salah satu field.
   */
  const [aiNotice, setAiNotice] = useState<string | null>(null)

  const amountRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /* fokus pemilih kategori — dipakai saat Enter ditekan tanpa kategori dipilih */
  const categoryRef = useRef<HTMLSelectElement>(null)
  /** pembatalan permintaan AI yang sedang jalan (scan struk / rapikan ucapan) */
  const aiAbort = useRef<AbortController | null>(null)
  /**
   * KUNCI SUBMIT (paket 42) — sengaja `ref`, bukan state: dua pemanggilan
   * SINKRON dalam satu tick (Enter di keyboard numerik lalu tap tombol, atau
   * double-tap cepat) membaca state yang BELUM di-render ulang, jadi `useState`
   * saja tidak cukup menutup lubang itu.
   */
  const submitLock = useRef(false)
  const unlockTimer = useRef<number | null>(null)
  /**
   * KUNCI IDEMPOTENSI aksi tulis — dibuat sekali per PEMBUKAAN panel dan
   * diteruskan ke store lewat draft. Jadi tap kedua (walau lolos kunci) tetap
   * ditolak sebagai pengulangan, bukan jadi catatan kedua.
   */
  const clientTxId = useRef('')

  /* tipe yang benar-benar ditawarkan shell ini (default: Pengeluaran/Pemasukan/Tabungan) */
  const typeOptions = useMemo(
    () => TYPES.filter((item) => types.includes(item.id)),
    [types],
  )
  /* daftar kosong = kesalahan pemanggil, bukan alasan panel kosong: engine jatuh
     ke daftar penuh supaya pintu input tidak pernah mati tanpa penjelasan */
  const offeredTypes = typeOptions.length > 0 ? typeOptions : TYPES
  /**
   * Yang benar-benar DIRENDER: tawaran shell, ditambah tipe baris yang sedang
   * diedit kalau tipe itu sudah tidak ditawarkan lagi (`RETIRED_TYPES` — paket
   * 55). Tanpa ini, membuka baris pindah dana di sheet Edit akan menampilkan
   * pemilih tipe tanpa satu pun chip aktif.
   */
  const visibleTypes = useMemo(() => {
    const current = initial ? RETIRED_TYPES.find((item) => item.id === initial.type) : undefined
    if (!current) return offeredTypes
    if (offeredTypes.some((item) => item.id === current.id)) return offeredTypes
    return [...offeredTypes, current]
  }, [initial, offeredTypes])

  /* Pintu Pindah Dana ikut SATU BARIS dengan tipe (paket 70): shell yang
     mengirim `onTransferRequest` mendapat pill tambahan. Di MODE EDIT pill ini
     sengaja tidak tampil — yang diurus di situ justru koreksi baris lama. */
  const showTransferDoor = !isEdit && Boolean(onTransferRequest)
  const typeColumnCount = visibleTypes.length + (showTransferDoor ? 1 : 0)

  /* ── DRAFT UNTUK SHELL (opsional) ───────────────────────────────────────────
     Halaman Dompet Bersama perlu tahu isian yang sedang berjalan supaya bisa
     memulangkannya saat sheet ini dibuka lagi (mis. setelah mampir ke "Atur
     Pembagian"). Nilai terakhir disimpan di ref supaya `reportDraft` punya
     identitas stabil dan tidak memaksa `applyExtraction` di bawah ikut berubah
     di setiap ketikan. */
  const draftStateRef = useRef({ amountText, note, category, typeId })
  draftStateRef.current = { amountText, note, category, typeId }
  const reportDraft = useCallback(
    (patch: {
      amount?: number
      note?: string
      category?: string
      type?: TransactionTypeId
    }) => {
      if (!onDraftChange) return
      const current = draftStateRef.current
      onDraftChange({
        /* field yang tidak disebut di `patch` dibaca dari isian terakhir —
           pemanggil yang cuma mengubah satu field tidak perlu mengirim semua */
        amount: patch.amount ?? parseAmountInput(current.amountText).amount ?? 0,
        note: patch.note ?? current.note,
        category: patch.category ?? current.category,
        type: patch.type ?? current.typeId,
      })
    },
    [onDraftChange],
  )

  /* ── HASIL AI → ISI FORM (paket 101) ────────────────────────────────────────
     Satu fungsi untuk KETIGA sumber (struk, ucapan, dan nanti ketikan), supaya
     aturan "apa yang boleh diisi AI" tidak berbeda antar pintu:

       · TIPE      → hanya kalau tipe itu memang ditawarkan shell ini;
       · NOMINAL   → hanya angka yang benar-benar dibaca AI; 0 = field DIBIARKAN
                     kosong (tidak ada angka karangan — PRD A11);
       · NAMA & KATEGORI → mengikuti dua saklar di Pengaturan (`lib/ai-prefs.ts`),
                     sama seperti kartu konfirmasi AI Coach;
       · DOMPET    → hanya untuk UCAPAN, mis. "makan 25rb pakai gopay".
                     Foto struk TIDAK menentukan dompet: struk tidak pernah
                     menyebut uangnya keluar dari dompet mana, jadi dompet yang
                     sedang terpilih (konteks user) sengaja dibiarkan. Tebakan AI
                     yang bukan milik user juga tidak dipakai;
       · KATA JUJUR → nominal tak terbaca / keyakinan rendah diumumkan DI FORM,
                     bukan disimpan diam-diam. */
  const applyExtraction = useCallback(
    (extracted: ExtractedTransaction, kind: 'scan' | 'voice') => {
      const prefs = readAiPrefs()

      if (offeredTypes.some((item) => item.id === extracted.type)) setTypeId(extracted.type)

      if (extracted.amount > 0) {
        /* `display` parser = bentuk kanon yang sama dengan ketikan user
           ("2.000.000"), jadi chip konfirmasi muncul dari jalur yang sudah ada */
        setAmountText(parseAmountInput(String(extracted.amount)).display)
        setAmountSettled(true)
      } else {
        setAmountText('')
        setAmountSettled(false)
      }

      if (prefs.autoNaming && extracted.name) setNote(extracted.name)
      if (prefs.autoCategory && extracted.category) setCategory(extracted.category)
      /* hasil AI juga dilaporkan sebagai draft shell: kalau user langsung mampir
         ke "Atur Pembagian" lalu kembali, nominal & catatan hasil scan/ucapan
         tidak ikut hilang */
      reportDraft({
        amount: extracted.amount > 0 ? extracted.amount : 0,
        ...(prefs.autoNaming && extracted.name ? { note: extracted.name } : {}),
        ...(prefs.autoCategory && extracted.category ? { category: extracted.category } : {}),
        ...(offeredTypes.some((item) => item.id === extracted.type)
          ? { type: extracted.type }
          : {}),
      })

      if (kind === 'voice' && extracted.wallet) {
        const choice = captureWalletChoice(walletSnapshot, context, extracted.wallet)
        /* `unknownGuess` kosong = dompet yang disebut user memang miliknya */
        if (!choice.unknownGuess && choice.value) {
          setWallet(choice.value)
          /* paket 102: nama saja tidak cukup kalau dompetnya kembar */
          setWalletId(walletIdOfName(walletSnapshot, choice.value))
        }
      }

      if (extracted.amount <= 0) {
        const message =
          kind === 'scan'
            ? TRANSACTION_INPUT_COPY.aiScanAmountMissing
            : TRANSACTION_INPUT_COPY.aiVoiceAmountMissing
        setAiNotice(message)
        toast(message)
      } else if (extracted.confidence < LOW_CONFIDENCE_THRESHOLD) {
        setAiNotice(AI_CAPTURE_COPY.lowConfidenceAlarm)
        toast(kind === 'scan' ? TRANSACTION_INPUT_COPY.aiScanFilled : TRANSACTION_INPUT_COPY.aiVoiceFilled)
      } else {
        setAiNotice(null)
        toast(kind === 'scan' ? TRANSACTION_INPUT_COPY.aiScanFilled : TRANSACTION_INPUT_COPY.aiVoiceFilled)
      }

      setMode('manual')
      amountRef.current?.focus()
    },
    [context, offeredTypes, walletSnapshot, reportDraft],
  )

  /**
   * Transkrip ucapan → draft. Model di server dulu (`POST /api/parse-voice`);
   * kalau provider tak bisa dipakai, parser aturan LOKAL merapikan teks yang
   * SAMA — persis seperti jalur ucapan di AI Coach.
   */
  const runVoiceParse = useCallback(
    async (transcript: string) => {
      aiAbort.current?.abort()
      const controller = new AbortController()
      aiAbort.current = controller
      setMode('parsing')

      const extracted =
        (await requestTextTransaction(transcript, 'voice', controller.signal)) ??
        parseSpokenTransaction(transcript)
      if (controller.signal.aborted) return
      applyExtraction(extracted, 'voice')
    },
    [applyExtraction],
  )

  /* ── 🎤 MESIN STT (paket 101) ──────────────────────────────────────────────
     Mesin yang SAMA dengan kartu AI Coach (`hooks/use-voice-transcript.ts`).
     Dulu engine ini memakai timer 3 detik lalu mengisi "Beli kopi / 25.000". */
  const voice = useVoiceTranscript({
    onFinal: (transcript) => {
      /* METERING AI (paket 42): satu permintaan parsing yang benar-benar jalan */
      recordAiUsage('voice')
      void runVoiceParse(transcript)
    },
    onProblem: (message) => {
      setMode('manual')
      setAiNotice(message)
      toast(message)
    },
  })
  const cancelVoice = voice.cancel
  const startVoiceListening = voice.start
  const stopVoiceListening = voice.stop

  /* `type` (objek tipe terpilih) TIDAK LAGI dihitung di sini (paket 54): satu-
     satunya yang pernah dibacanya adalah `type.suggested` (kategori tebakan),
     dan itu sudah dihapus. Yang dibutuhkan sekarang `typeId` — kategori tetapnya
     datang dari `TRANSACTION_FIXED_CATEGORY`. */
  /* NOMINAL: parsing manusiawi (paket 42) — "1,5jt" = 1.500.000, bukan Rp 15.
     Sejak paket 53 yang DIHITUNG dan yang DITAMPILKAN sama-sama dari hasil
     parsing ini: `display`-nya yang dipasang ke field, jadi titik ribuan rapi
     saat mengetik. */
  const amountInput = parseAmountInput(amountText)
  const amount = amountInput.amount ?? 0
  const amountProblem = amountInput.problem
  /**
   * Masalah nominal baru "bicara" setelah blur/submit (paket 44) — bukan di tiap
   * ketikan. Ketikan berikutnya menutupnya lagi (`setAmountSettled(false)` di
   * `handleAmountChange`), karena saat itu user sedang membetulkan, bukan butuh
   * diingatkan ulang.
   */
  const showAmountProblem = amountProblem !== null && amountSettled
  /**
   * CHIP KONFIRMASI ("Rp 1.500.000?") — muncul saat `shorthand` (rb/jt, user harus
   * melihat angka penuhnya) ATAU saat field sudah ditinggalkan dengan angka yang
   * sah. Jadi nominal apa pun yang baru di-blur selalu bisa dicek sekali lagi
   * sebelum disimpan — termasuk angka biasa yang tidak lewat singkatan.
   */
  const showAmountConfirm =
    amountInput.amount !== null &&
    amountInput.amount > 0 &&
    (amountInput.shorthand || (amountSettled && amountProblem === null))
  const display = amountInput.display
  /* KATEGORI (paket 54): form TAMBAH tidak menebak. Nilainya = pilihan user,
     kecuali tipe yang kategorinya memang aturan (Tabungan/Transfer) — lihat
     `TRANSACTION_FIXED_CATEGORY`. Aturan "apa yang boleh tersimpan" tinggal di
     `manualCategoryChoice()` (`lib/data/history.ts`) dan diuji murni di sana. */
  const fixedCategory = TRANSACTION_FIXED_CATEGORY[typeId]
  const categoryChoice = manualCategoryChoice({
    editing: isEdit,
    type: typeId,
    picked: category,
    currentCategory: initial?.category,
  })
  /**
   * Petunjuk "pilih kategori dulu" — baru muncul saat form selebihnya sudah
   * siap (nominal sudah diketik/ditinggalkan). Sebelum itu user belum selesai
   * dengan langkah pertamanya, jadi tidak ada yang perlu dimarahi (sama seperti
   * kebijakan pesan nominal di paket 44).
   */
  const showCategoryNeeded = categoryChoice.needsChoice && (amountSettled || amount > 0)

  /* PAKET 69 - DOMPET. Tiga keadaan, dan bedanya penting: (1) shell yang SUDAH
     menetapkan dompetnya (tombol Catat di halaman dompet / Joint) mengirim
     `sourceLabel` - dompetnya tetap, tidak ditanyakan lagi; (2) form TAMBAH
     biasa - user memilih sendiri, belum memilih = form tertahan; (3) mode EDIT -
     dompet data lama, selalu ada. `decidedWallet` yang dikirim ke store, jadi
     yang tampil di form mustahil berbeda dari yang bergerak saldonya. */
  const walletIsFixed = !isEdit && Boolean(sourceLabel)
  const decidedWallet = walletIsFixed ? (sourceLabel ?? '') : wallet
  /**
   * ID dompet yang benar-benar dipakai (paket 102) — pasangan `decidedWallet`.
   *
   * Tiga sumber, berurutan: (1) ID yang dikirim halaman pemanggil (dompet tetap),
   * (2) pilihan user di pemilih, (3) nama yang sudah ada di ledger (dompet
   * default / data lama). Kalau semuanya kosong, store jatuh ke jalur lama
   * by-name — persis perilaku sebelum paket ini.
   */
  const decidedWalletId = walletIsFixed
    ? (sourceId || walletIdOfName(walletSnapshot, sourceLabel ?? ''))
    : (walletId || walletIdOfName(walletSnapshot, wallet))
  const walletNeeded = !isEdit && decidedWallet.trim().length === 0
  const showWalletNeeded = walletNeeded && (amountSettled || amount > 0)

  /**
   * SALDO TIDAK CUKUP — alasannya berdiri DI DALAM FORM (paket 86).
   *
   * Pagar "saldo tidak boleh sub-nol" (paket 74) memang MENOLAK uang yang keluar
   * melebihi saldo dompet — `expense` DAN `saving` (setoran celengan ikut
   * memotong saldo karena ditulis sebagai transfer satu sisi); lihat
   * `useTransactionSubmit` & `postTransaction`.
   * Masalahnya, penolakan itu cuma berbunyi sebagai toast sesaat: dompet BARU
   * dibuat dengan saldo Rp 0 (form Tambah Dompet men-default "Rp 0"), jadi user
   * yang mencatat pengeluaran pertama dari dompet itu melihat panel yang seolah
   * tidak melakukan apa-apa — catatannya memang tidak pernah lahir, di halaman
   * mana pun. Sekarang sebabnya terbaca di bawah pemilih dompet begitu
   * nominalnya terisi, SEBELUM user menekan Catat.
   */
  const fundsCheck = useMemo(
    () =>
      decidedWalletId
        ? walletFundsCheckById(walletSnapshot, decidedWalletId, amount || 0)
        : walletFundsCheck(walletSnapshot, decidedWallet, amount || 0),
    [walletSnapshot, decidedWalletId, decidedWallet, amount],
  )
  const fundsShort =
    !isEdit &&
    (typeId === 'expense' || typeId === 'saving') &&
    decidedWallet.trim().length > 0 &&
    fundsCheck.known &&
    !fundsCheck.sufficient
  const showFundsShort = fundsShort && (amountSettled || amount > 0)
  /*
   * PAKET 81 — daftar pilihan DOMPET mode EDIT dalam bentuk yang dimakan
   * `WalletPicker` (`{ id, label, balance, hint? }`), sumbernya dompet hidup yang
   * sama dengan mode TAMBAH (`pickerWalletOptions`).
   *
   * Nama dompet data lama yang tidak ada di daftar hidup tetap DITAMBAHKAN:
   * tanpa itu, sekadar membuka sheet edit akan diam-diam memindahkan catatan
   * user ke dompet lain. Baris itu tidak mengaku punya saldo — yang diketahui
   * cuma "belum ada di daftarmu" (`walletNotOwned`), bukan "Saldo Rp 0".
   *
   * Kenapa dulu pemilihnya `<select>` nama-nama: kuncinya NAMA, jadi dua dompet
   * bernama sama melahirkan galat React dan satu baris tak bisa dibedakan. `id`
   * dari ledger menutup keduanya.
   */
  const editWalletPickerOptions = useMemo(() => {
    const current = initial?.wallet?.trim() ?? ''
    const currentId = initial?.walletId ?? ''
    const known =
      Boolean(currentId) && pickerWalletOptions.some((option) => option.id === currentId)
    if (!current || known || pickerWalletOptions.some((option) => option.label === current)) {
      return pickerWalletOptions
    }
    return [
      {
        id: `edit-current:${current}`,
        label: current,
        displayLabel: current,
        balance: 0,
        hint: TRANSACTION_INPUT_COPY.walletNotOwned,
      },
      ...pickerWalletOptions,
    ]
  }, [pickerWalletOptions, initial?.wallet, initial?.walletId])
  /* font menyesuaikan panjang angka — memakai banyak DIGIT (bukan panjang string:
     titik ribuan ikut terhitung di `display`) dan token dari `lib/typography.ts`,
     jadi tidak ada lagi ukuran/bobot karangan di file ini (paket 53). */
  const amountFont = amountInputFont(amountText.replace(/\D/g, '').length)

  /**
   * Batalkan pekerjaan AI yang sedang jalan (baca struk / rapikan ucapan).
   * Dipakai saat panel ditutup, saat user menekan X, dan saat panel dibuka lagi
   * — tanpa satu pun tulisan ke state: hasil yang datang setelahnya diabaikan.
   */
  const cancelAiWork = useCallback(() => {
    aiAbort.current?.abort()
    aiAbort.current = null
    cancelVoice()
  }, [cancelVoice])

  /**
   * Lepas kunci submit. Dipanggil sengaja dua kali: (1) setelah jeda aman
   * (`SUBMIT_LOCK_MS`) supaya tombol tidak terkunci selamanya kalau shell-nya
   * ternyata tidak menutup panel, dan (2) saat panel dibuka lagi. Yang membuat
   * catatan ganda mustahil tetap `clientTxId`, bukan timer ini.
   */
  function releaseSubmitLock() {
    if (unlockTimer.current !== null) {
      window.clearTimeout(unlockTimer.current)
      unlockTimer.current = null
    }
    submitLock.current = false
    setSubmitting(false)
  }

  /* Reset form tiap kali panel dibuka: mode tambah = form KOSONG + auto-focus
     nominal (user langsung bisa mengetik tanpa tap tambahan); mode edit = form
     TERISI dari data lamanya dan TANPA auto-focus, karena yang perlu dibetulkan
     belum tentu nominalnya — memaksa keyboard numerik terbuka di mode edit
     justru menambah langkah (harus ditutup dulu sebelum mengubah kategori).

     KAPAN TIDAK RESET (temuan pemilik produk, 11 Nov 2026): render ulang biasa
     BUKAN pembukaan baru. Dulu effect ini mengosongkan nominal & catatan setiap
     kali salah satu dependensinya berganti IDENTITAS — dan di halaman Dompet
     Bersama itu terjadi di setiap digit: `onDraftChange` memperbarui state
     induk → induk render ulang → `types={['expense','income']}` (array literal)
     dianggap array baru → reset → isian user terhapus sendiri.
     Sekarang reset dijaga oleh KUNCI PEMBUKAAN (`'new'` / `'edit:<id>'`): hanya
     kunci yang berbeda yang mengosongkan form, jadi prop yang berubah identitas
     (array, callback, objek `initial` baru dari store) tidak menyentuh isian. */
  const openKey = transactionFormOpenKey(active, initial?.id)
  /** kunci pembukaan yang terakhir dipakai me-reset (null = panel tertutup) */
  const lastOpenKey = useRef<string | null>(null)
  /**
   * DRAFT milik shell (opsional), dibaca SAAT RESET saja.
   *
   * Disimpan di ref, bukan jadi dependensi effect: nilai ini berubah di setiap
   * ketikan (shell menyimpannya), dan kalau ia masuk daftar dependensi, effect
   * reset akan jalan terus — persis bug yang ditutup paket 103.
   */
  const resumeRef = useRef(resumeDraft)
  resumeRef.current = resumeDraft
  useEffect(() => {
    if (!active) {
      lastOpenKey.current = null
      cancelAiWork()
      /* panel ditutup: mode rapat dimatikan di sini (bukan di badan reset).
         Kalau ia di-reset SETELAH commit pembukaan, ia menimpa status fokus yang
         baru saja dilaporkan `onFocus`/autoFocus — dan mode rapat tidak pernah
         menyala sama sekali. */
      setAmountFocused(false)
      return
    }
    if (!shouldResetTransactionForm(lastOpenKey.current, openKey)) return
    lastOpenKey.current = openKey
    /* tipe awal: tipe data lama (mode edit) atau default shell. Kalau default
       shell tidak ditawarkan di panel ini (mis. kalender yang cuma punya
       pemasukan & pengeluaran), pakai tipe pertama yang memang ada — panel
       tidak pernah terbuka dalam keadaan tanpa tipe terpilih (paket 49). */
    const starterType = offeredTypes.some((item) => item.id === defaultType)
      ? defaultType
      : offeredTypes[0].id
    /* ISIAN AWAL: mode edit → data lamanya; mode tambah → draft yang dititipkan
       shell (kalau ada), kalau tidak ada ya form kosong seperti biasa. */
    const resumed = transactionFormResume(initial ? null : resumeRef.current, starterType)
    setTypeId(initial?.type ?? resumed.type)
    /* nominal dari data lama diformat ribuan ("1.500.000") supaya bisa dibaca
       sekilas, persis seperti yang tampil setelah user mengetiknya sendiri */
    setAmountText(initial ? parseAmountInput(String(initial.amount)).display : resumed.amountText)
    /* panel baru dibuka = belum ada masalah nominal yang perlu diumumkan; pesan
       /chip konfirmasi hanya muncul setelah user blur atau menekan Catat (paket 44) */
    setAmountSettled(false)
    setNote(initial?.name ?? resumed.note)
    setCategory(initial?.category ?? resumed.category)
    /* mode TAMBAH: dompet mulai dari dompet DEFAULT konteks uang aktif (dulu
       nilai ini tidak pernah tampil di form - paket 69). Konteks yang belum
       punya dompet menjawab '', dan pemilihnya yang meminta user memilih; mode
       EDIT tetap memakai dompet data lamanya apa adanya.
       ID-nya diisi SEKALIAN (paket 102): kalau nama dompetnya kembar, store
       harus tahu dompet mana yang dimaksud tanpa menebak "yang pertama". */
    const starterWallet = initial?.wallet ?? contextDefaultWallet
    setWallet(starterWallet)
    setWalletId(
      initial?.walletId ||
        (walletIsFixed
          ? sourceId || walletIdOfName(walletSnapshot, sourceLabel ?? '')
          : walletIdOfName(walletSnapshot, starterWallet)),
    )
    setDate(initial?.date ?? '')
    setMode('manual')
    /* panel baru dibuka = belum ada hasil AI dari sesi sebelumnya */
    setAiNotice(null)
    releaseSubmitLock()
    /* kunci idempotensi BARU tiap panel dibuka; di mode edit dibiarkan kosong
       karena mode edit tidak pernah menulis baris baru (lihat `useTransactionSubmit`) */
    clientTxId.current = initial ? '' : newClientTxId()
    /* Mode edit tidak pernah auto-focus; form yang isinya DIPULIHKAN juga tidak,
       karena keyboard yang muncul sendiri menutupi tombol "Catat" dan user
       datang ke sini untuk melanjutkan, bukan mengetik ulang. */
    if (initial || !resumed.focusAmount) return
    const id = window.setTimeout(() => {
      const field = amountRef.current
      if (!field) return
      field.focus()
      /* Laporkan keadaan SEBENARNYA, bukan asumsi: kalau `focus()` tidak
         menghasilkan fokus (mis. elemen sedang inert), mode rapat tidak boleh
         menyala. Ini juga yang membuat mode rapat benar sejak frame pertama
         saat panel dibuka, tanpa menunggu ketukan user. */
      setAmountFocused(document.activeElement === field)
    }, 110)
    return () => window.clearTimeout(id)
  }, [active, cancelAiWork, defaultType, initial, offeredTypes, openKey])

  /* buang timer kunci & permintaan AI saat unmount supaya tidak setState di
     komponen yang sudah mati */
  useEffect(
    () => () => {
      aiAbort.current?.abort()
      if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current)
    },
    [],
  )

  /**
   * Setiap ketikan = titik ribuan dirapikan (paket 53).
   *
   * Yang dipasang ke field adalah `display` hasil parser, bukan teks mentah DOM:
   * "2000000" → "2.000.000", "2.000000" → "2.000.000" (titik lama dibuang lalu
   * dikelompokkan ulang). Singkatan & input bermasalah tetap apa adanya — lihat
   * kebijakan panjang di `lib/money/amount-input.ts` (termasuk syarat "kursor
   * selalu di ujung" yang membuat ini aman).
   *
   * PAKET 44 tetap berlaku: masalah nominal belum diumumkan di sini, karena user
   * masih mengetik (pesannya baru muncul saat blur/submit).
   */
  function handleAmountChange(event: ChangeEvent<HTMLInputElement>) {
    const next = parseAmountInput(event.target.value)
    setAmountText(next.display)
    /* user masih mengetik → masalah nominal belum diumumkan (baru saat blur/submit) */
    setAmountSettled(false)
    /* user mulai membetulkan angkanya = peringatan AI yang lama sudah tidak perlu */
    setAiNotice(null)
    /* laporan ke shell luar (opsional) — dipakai halaman Joint Wallet: total
       yang sedang dibagi DAN draft yang harus dipulihkan saat form dibuka lagi */
    reportDraft({ amount: next.amount ?? 0 })
  }

  /**
   * Field ditinggalkan = momen MENORMALKAN + momen JUJUR (paket 44 & 53):
   *   · nominal yang sah dirapikan ke BENTUK KANON (`formatAmountDigits`), jadi
   *     singkatan pun berubah jadi digit bergrup — "2jt" → "2.000.000" — dan
   *     satu angka hanya punya satu bentuk di layar;
   *   · masalah input (kalau ada) baru dikatakan di sini, bersamaan dengan chip
   *     konfirmasi yang menampilkan angka yang akan disimpan.
   */
  function handleAmountBlur() {
    setAmountSettled(true)
    /* keyboard turun = mode rapat selesai: label, catatan, dan pemilih lebar
       kembali tampil (lihat `lib/data/transaction-form-density.ts`) */
    setAmountFocused(false)
    const next = parseAmountInput(amountText)
    if (next.problem) return
    setAmountText(next.amount === null ? next.display : formatAmountDigits(next.amount))
  }

  /** Enter / "done" di keyboard numerik = langsung Catat (hemat satu tap) */
  function handleAmountKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      handleSubmit()
    }
  }

  /**
   * 📸 SCAN STRUK (paket 101) — pilih foto lewat kamera native, lalu model
   * vision di server yang membacanya (`requestReceiptTransaction`).
   *
   * Sebelum paket ini fungsi ini memakai timer 2,2 detik lalu menulis "Rp 87.500"
   * dan nama berkas — hasil struk nyata tidak pernah dibaca sama sekali.
   */
  function handlePickPhoto() {
    /* Kunci paket diperiksa SEBELUM apa pun: tombol yang terlihat terkunci
       tidak boleh membuka file picker lewat jalur mana pun. */
    if (ocrLocked) {
      openUpgrade(
        'ocr',
        'Scan struk aktif di Paket Waras. Upgrade untuk membaca struk otomatis.',
      )
      return
    }
    /* Menekan X saat struk masih dibaca = batalkan permintaannya, bukan
       menunggu hasil yang sudah tidak dibutuhkan. */
    if (mode === 'ocr') {
      cancelAiWork()
      setMode('manual')
      return
    }
    /* Kuota AI habis = AI tidak bisa membaca struk. Tombolnya memang sudah mati,
       tapi guard ini menjaga jalur lain (mis. Enter) tetap jujur. */
    if (quotaExhausted) {
      toast(AI_QUOTA_EXHAUSTED_COPY.ocrOff)
      return
    }
    fileRef.current?.click()
  }

  function handlePhotoChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // file yang sama tetap bisa dipilih ulang
    if (!file) return
    /* jaring pengaman: kalau input file terbuka lewat cara lain (mis. DevTools),
       hasilnya tetap tidak diproses untuk paket yang tidak berhak. */
    if (ocrLocked) {
      openUpgrade(
        'ocr',
        'Scan struk aktif di Paket Waras. Upgrade untuk membaca struk otomatis.',
      )
      return
    }

    cancelAiWork()
    const controller = new AbortController()
    aiAbort.current = controller
    setAiNotice(null)
    setMode('ocr')
    /* METERING AI (paket 42): struk yang dibaca = satu panggilan OCR. */
    recordAiUsage('ocr')

    void (async () => {
      const result = await requestReceiptTransaction(file, controller.signal)
      /* panel ditutup / user membatalkan → jangan menyentuh form lagi */
      if (controller.signal.aborted) return
      if (!result.ok) {
        if (result.cancelled) return
        /* Gagal = form TIDAK diisi apa pun; alasannya disebut apa adanya (copy
           dari route bisa lebih spesifik: format foto, provider sedang penuh). */
        setMode('manual')
        setAiNotice(result.message)
        toast(result.message)
        return
      }
      applyExtraction(result.transaction, 'scan')
    })()
  }

  /** 🎤 VOICE — gelombang suara hangat saat mendengar, transkrip NYATA. */
  function handleVoiceToggle() {
    if (voiceLocked) {
      openUpgrade(
        'voice',
        'Input suara aktif di Paket Waras. Upgrade untuk mencatat pakai suara.',
      )
      return
    }
    /* Sedang mendengar → tombol mic = SELESAI (transkrip langsung diproses,
       pola yang sama dengan kartu AI Coach). Sedang merapikan → tombolnya
       membatalkan permintaan. Tidak ada satu pun jalur yang menyimpan uang. */
    if (mode === 'voice') {
      stopVoiceListening()
      return
    }
    if (mode === 'parsing') {
      cancelAiWork()
      setMode('manual')
      return
    }
    /* alasan yang sama dengan OCR: mengaku "mendengar" padahal kuota AI habis
       adalah janji yang tidak bisa ditepati */
    if (quotaExhausted) {
      toast(AI_QUOTA_EXHAUSTED_COPY.voiceOff)
      return
    }

    aiAbort.current?.abort()
    cancelVoice()
    setAiNotice(null)
    /* `start()` = false berarti perangkat tanpa Speech API; alasannya sudah
       tampil lewat `onProblem` (copy yang menyebut jalan keluarnya). */
    if (!startVoiceListening()) return
    setMode('voice')
  }

  /**
   * ANTI-BLOCKING (Domain 2A.4): serahkan payload 0ms → haptic → (shell menutup
   * panel & menembak toast). Tidak ada modal sukses full-screen, tidak ada
   * `await`, tidak ada spinner.
   *
   * PAKET 33: engine BERHENTI di menyerahkan payload. Toast sukses TIDAK lagi
   * ditembak dari sini — engine tidak tahu apakah catatannya tersimpan, dan dulu
   * itulah sumber klaim "kecatat" yang tidak benar. Shell yang menyimpannya
   * (`useTransactionSubmit` → `recordDraftTransaction`) yang menembak toast,
   * memakai copy dari `lib/data/history.ts`. Kalau ada shell baru: pakai hook
   * yang sama, jangan menembak sukses sendiri.
   */
  function handleSubmit() {
    /* TIGA lapis penjaga (paket 42 — audit #1):
         1. kunci SUBMIT sinkron di sini (Enter di keyboard numerik memanggil
            fungsi ini langsung, jadi guard-nya tidak boleh hanya di markup);
         2. `clientTxId` yang sama untuk satu pembukaan panel → store menolak
            baris kembar walau tap kedua lolos;
         3. tombolnya `disabled` selama `submitting` (umpan balik visual). */
    if (submitLock.current || submitting) return

    if (planLocked) {
      toast(FEATURE_LOCK_COPY.inputHint)
      return
    }

    /* Input nominal yang tidak terbaca DIKATAKAN, bukan dibuang diam-diam.
       PAKET 44: submit = salah satu momen sah untuk mengumumkan masalah, jadi
       penandanya dipasang lebih dulu supaya kalimatnya ikut tampil di field
       (bukan cuma lewat toast yang bisa lewat begitu saja). */
    if (amountProblem) {
      setAmountSettled(true)
      toast(amountProblemCopy(amountProblem))
      amountRef.current?.focus()
      return
    }

    if (amount <= 0) {
      // guard lembut — tetap non-blocking, panel sengaja TIDAK ditutup
      toast(TRANSACTION_INPUT_COPY.amountNeeded)
      amountRef.current?.focus()
      return
    }

    /* FORM TAMBAH: kategori = PILIHAN USER (paket 54). Tombolnya memang sudah
       nonaktif selama belum ada pilihan, tapi Enter di keyboard numerik memanggil
       fungsi ini langsung — jadi penjaganya harus hidup di sini juga. Panelnya
       TIDAK ditutup dan formnya tidak dikosongkan: user tinggal memilih.
       (Mode edit tidak pernah sampai ke sini: kategorinya sudah ada di data.) */
    const chosenCategory = categoryChoice.category
    if (chosenCategory === null) {
      toast(TRANSACTION_INPUT_COPY.categoryNeeded)
      categoryRef.current?.focus()
      return
    }

    /* Sumber dompet juga wajib jelas (paket 69): kalau konteks uang belum punya
       dompet & user belum memilih, formnya DITAHAN dengan arahan - bukan
       menempel ke dompet lain diam-diam (pagar paket 59 yang sekarang terlihat
       di form, bukan cuma di toast shell). */
    if (walletNeeded) {
      toast(TRANSACTION_INPUT_COPY.walletNeeded)
      return
    }

    /* Bentuk kanon juga saat submit (paket 53): panel biasanya langsung ditutup,
       tapi jalur yang membiarkannya terbuka (submit gagal di store, mode edit,
       Enter di keyboard) tetap menampilkan satu bentuk angka saja. */
    setAmountText(formatAmountDigits(amount))

    /* kunci dipasang SEBELUM `onSubmitted` — di sinilah double-tap dulu lolos */
    submitLock.current = true
    setSubmitting(true)
    unlockTimer.current = window.setTimeout(releaseSubmitLock, SUBMIT_LOCK_MS)

    /* MODE EDIT: engine berhenti di menyampaikan hasil. Toast "Sip, udah dicatet!"
       justru salah di sini (catatannya lama, bukan baru) dan pujian yang tidak
       nyambung bikin app terasa tidak mendengarkan — jadi yang tampil adalah
       toast "diperbarui" dari halaman pemanggil. Haptiknya tetap sama. */
    if (initial) {
      onSubmitted({
        amount,
        note: note.trim() || initial.name,
        type: typeId,
        category: chosenCategory || initial.category,
        wallet: wallet || initial.wallet,
        /* paket 102: baris lama bisa punya dompet kembar; id yang dipilih user
           harus ikut supaya `editRow` memindahkan catatan ke dompet ITU */
        walletId: walletId || initial.walletId,
        date: date || initial.date,
      })
      haptic([30, 50, 30])
      return
    }

    /* Kategori yang dikirim = pilihan user (form TAMBAH) atau kategori tetap
       tipe (Tabungan/Transfer) — tidak pernah tebakan lagi (paket 54). Nilainya
       dijamin salah satu kategori kanon oleh `manualCategoryChoice()`, jadi
       barisnya pasti terjaring filter kategori di Riwayat.
       `clientTxId` = kunci idempotensi aksi tulis ini (paket 42). */
    onSubmitted({
      amount,
      note: note.trim(),
      type: typeId,
      category: chosenCategory,
      /* dompet PILIHAN USER (paket 69): dikirim eksplisit supaya dompet yang
         terlihat di form = dompet yang saldonya bergerak. `walletId` (paket 102)
         menutup kasus nama kembar — dua dompet "BCA" bukan satu tujuan. */
      wallet: decidedWallet,
      walletId: decidedWalletId || undefined,
      clientTxId: clientTxId.current,
    })
    haptic([30, 50, 30]) // getar fisik sukses — bonus, bukan syarat (lihat `haptic`)

    /* Catatan: form TIDAK dikosongkan di sini. Reset dilakukan di effect saat
       panel dibuka lagi, supaya animasi tutup tetap menampilkan nominal yang
       barusan dicatat — kalau dibersihkan sekarang, angkanya berkedip.

       Toast & penutupan panel dipegang shell (lihat doc di atas fungsi ini). */
  }

  return (
    <div
      className="flex flex-col"
      /* PENANDA KEPADATAN (dibaca QA otomatis `scripts/qa/tx-sheet-fit.mjs`):
         membuktikan dari DOM apakah engine benar-benar memakai mode rapat dan
         apakah field nominal memang sedang fokus — tanpa menebak dari ukuran. */
      data-tx-density={compact ? 'compact' : 'full'}
      data-tx-amount-focused={amountFocused ? 'true' : 'false'}
    >
      {/* sumber dana terpilih (opsional) — halaman Joint Wallet memakai ini untuk
          menegaskan dompet bersama sudah otomatis jadi sumber transaksi */}
      {sourceLabel && (
        <div className="mb-3 flex items-center justify-center gap-2 rounded-2xl bg-hud-sage/15 px-3.5 py-2.5 text-[13px] font-medium text-forest ring-1 ring-hud-sage/30">
          <Wallet className="size-3.5" strokeWidth={2.4} />
          Dompet: {sourceLabel}
        </div>
      )}

      {/* ── 1. TYPE SELECTOR — satu baris horizontal ────────────────────────
          Pengeluaran DEFAULT (accent terracotta). Tap langsung, tanpa menu
          "mau input bagaimana". Jumlah pilnya mengikuti tipe yang ditawarkan
          shell (default 3; kalender cuma 2 — paket 49). */}
      <div
        className={cn(
          'grid',
          TYPE_COLUMNS[typeColumnCount] ?? 'grid-cols-4',
          isDialog ? 'gap-2.5' : 'gap-2',
        )}
      >
        {visibleTypes.map((item) => {
          const active = item.id === typeId
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTypeId(item.id)
                setMode('manual')
                setAiNotice(null)
                amountRef.current?.focus()
                reportDraft({ type: item.id })
              }}
              aria-pressed={active}
              className={cn(
                'flex flex-col items-center justify-center',
                'transition-all duration-150 active:scale-[0.96]',
                isDialog
                  ? 'gap-1.5 rounded-2xl px-2 py-3.5'
                  : 'gap-1 rounded-2xl px-1 py-2.5',
                active
                  ? cn('font-medium ring-1', item.active)
                  : 'bg-soil/[0.09] font-medium text-forest-muted hover:bg-soil/[0.09]',
              )}
            >
              <Icon
                className={isDialog ? 'size-5' : 'size-[18px]'}
                strokeWidth={2.1}
              />
              <span
                className={cn(
                  'leading-none whitespace-nowrap',
                  isDialog ? 'text-[12.5px]' : 'text-[11.5px]',
                )}
              >
                {item.label}
              </span>
            </button>
          )
        })}

        {/* ── PINTU PINDAH DANA (paket 70) ───────────────────────────────────
            Pill ini BUKAN tipe transaksi: ia tidak mengubah form, ia memindahkan
            user ke alur yang memang punya DUA ujung (dompet asal → dompet tujuan).
            Jadi tidak ada satu pun jalur tulis transfer yang lahir di sini — dan
            karena alur itu menulis lewat `postTransfer()`, saldo dua dompet +
            Riwayat + kartu Home bergerak bersamaan. */}
        {showTransferDoor && (
          <button
            type="button"
            onClick={() => onTransferRequest?.()}
            aria-label={TRANSACTION_INPUT_COPY.transferDoorHint}
            title={TRANSACTION_INPUT_COPY.transferDoorHint}
            className={cn(
              'flex flex-col items-center justify-center',
              'transition-all duration-150 active:scale-[0.96]',
              isDialog ? 'gap-1.5 rounded-2xl px-2 py-3.5' : 'gap-1 rounded-2xl px-1 py-2.5',
              'bg-soil/[0.09] font-medium text-forest-muted hover:bg-soil/[0.09]',
            )}
          >
            <ArrowLeftRight className={isDialog ? 'size-5' : 'size-[18px]'} strokeWidth={2.1} />
            <span
              className={cn(
                'leading-none whitespace-nowrap',
                isDialog ? 'text-[12.5px]' : 'text-[11.5px]',
              )}
            >
              {TRANSACTION_INPUT_COPY.transferDoorLabel}
            </span>
          </button>
        )}
      </div>

      {/* ── 2. STAGE — manual ⇄ OCR loading ⇄ voice listening ─────────── */}
      <div
        data-tx-stage="true"
        className={cn(
          'flex flex-col justify-center',
          compact
            ? /* MODE RAPAT: tidak ada tinggi kosong sama sekali. Kotak setinggi
                 188px inilah yang dulu (screenshot pemilik produk, 4 Des 2026)
                 tampak sebagai jurang putih lalu mendorong baris tombol keluar
                 layar begitu keyboard naik. */
              'mt-3'
            : cn(
                'mt-4',
                /* saat ada field tambahan (halaman Joint), stage diringkas supaya
                   tombol Catat & opsi pembagian tetap muat satu layar tanpa scroll */
                extraFields
                  ? isDialog
                    ? 'min-h-[150px]'
                    : 'min-h-[140px]'
                  : isDialog
                    ? 'min-h-[210px]'
                    : 'min-h-[188px]',
              ),
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {mode === 'manual' && (
            <motion.div
              key="manual"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
              className="flex flex-col items-center"
            >
              {/* nominal RAKSASA — prefix "Rp" + spacer kembar supaya angkanya
                  benar-benar center panel, bukan center area sisa.
                  Tinggi baris DIPAKU (`min-h`) dan isinya di-center: ukuran font
                  mengecil saat angka makin panjang (paket 53), jadi tanpa paku ini
                  chip bantuan di bawahnya ikut naik-turun tiap digit. */}
              <div
                className={cn(
                  /* CANGKANG FIELD (keluhan "placeholder terbaca seperti teks
                     biasa"): field ini dulu benar-benar telanjang — hanya angka
                     melayang tanpa batas, jadi tidak terlihat sebagai tempat
                     mengisi. Garis putus-putus adalah idiom "isi di sini" yang
                     sudah dipakai `sync-balance-modal`, dan berubah jadi mint
                     saat fokus. */
                  'flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-oat px-3 transition-colors focus-within:border-mint',
                  isDialog ? 'min-h-[3.25rem]' : 'min-h-[2.75rem] sm:min-h-[3.25rem]',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    /* bobot prefix sengaja setara nominal (semibold, bukan bold):
                       angka di sampingnya kini semibold, dan prefix yang lebih
                       tebal dari nominalnya justru bikin mata tertarik ke "Rp" */
                    'w-9 shrink-0 text-right font-medium text-forest-muted',
                    isDialog ? 'text-2xl' : 'text-xl',
                  )}
                >
                  Rp
                </span>
                <input
                  ref={amountRef}
                  /* autoFocus={active}: di bottom sheet engine di-mount saat
                     dibuka (fokus seketika), sedangkan modal web di-mount sejak
                     awal dengan active=false — supaya field tersembunyi ini
                     tidak mencuri fokus saat halaman baru dimuat. Di mode edit
                     fokus sengaja TIDAK diambil: yang perlu dibetulkan belum
                     tentu nominalnya, dan keyboard yang muncul sendiri justru
                     menghalangi field kategori/dompet/tanggal di bawahnya. */
                  autoFocus={active && !isEdit}
                  value={display}
                  onChange={handleAmountChange}
                  onFocus={() => setAmountFocused(true)}
                  onBlur={handleAmountBlur}
                  onKeyDown={handleAmountKeyDown}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="done"
                  placeholder="0"
                  aria-label="Nominal transaksi"
                  aria-invalid={showAmountProblem || undefined}
                  aria-describedby="tx-amount-help"
                  className={cn(
                    /* TIPOGRAFI NOMINAL (paket 53): kelas datang dari token
                       `lib/typography.ts` (`AMOUNT_INPUT*` lewat `amountInputFont`)
                       — bukan `font-black tracking-tighter` seperti dulu, karena
                       input yang sedang diketik harus terasa ringan sementara
                       identitas angka app ini semibold. */
                    'min-w-0 flex-1 bg-transparent text-center text-forest outline-none',
                    amountFont,
                  )}
                />
                <span aria-hidden className="w-9 shrink-0" />
              </div>

              {/* ── BANTUAN NOMINAL (paket 42, disetel ulang paket 44) ─────────
                  Tiga keadaannya saling menggantikan, sesuai isi field:
                    1. belum ada masalah → petunjuk singkatan;
                    2. input tidak terbaca **dan** field sudah ditinggalkan /
                       submit dicoba → KALIMAT masalahnya. Selama user masih
                       mengetik, kalimat ini sengaja TIDAK muncul (paket 44);
                    3. hasil parsing singkatan, atau field baru di-blur dengan
                       angka sah → chip konfirmasi "Rp 2.500.000?" supaya user
                       melihat angka yang benar-benar akan disimpan. */}
              {showAmountProblem ? (
                <p
                  id="tx-amount-help"
                  role="alert"
                  className={cn(
                    'mt-2.5 max-w-[20rem] text-center leading-relaxed text-hud-terracotta',
                    isDialog ? 'text-[13.5px]' : 'text-[12.5px]',
                  )}
                >
                  {amountProblemCopy(amountProblem)}
                </p>
              ) : showAmountConfirm ? (
                <p
                  id="tx-amount-help"
                  className={cn(
                    'mt-2.5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full bg-sage/40 px-3 py-1.5 font-medium text-forest ring-1 ring-mint/40',
                    isDialog ? 'text-xs' : 'text-[12.5px]',
                  )}
                >
                  {TRANSACTION_INPUT_COPY.amountConfirm(amount)}
                  <span className="font-medium text-forest-muted">
                    {TRANSACTION_INPUT_COPY.amountConfirmHint}
                  </span>
                </p>
              ) : (
                <p
                  id="tx-amount-help"
                  className={cn(
                    'mt-2.5 text-center leading-relaxed text-forest-muted',
                    isDialog ? 'text-[13px]' : 'text-[12px]',
                  )}
                >
                  {TRANSACTION_INPUT_COPY.amountHint}
                </p>
              )}

              {/* ── KATA JUJUR SETELAH AI BEKERJA (paket 101) ─────────────────
                  Muncul kalau AI tidak yakin atau totalnya tidak terbaca. Tidak
                  hilang sendiri: user yang menghapusnya dengan membetulkan field
                  (lihat `setAiNotice(null)` di handler di atas). */}
              {aiNotice && (
                <p
                  role="status"
                  className={cn(
                    'mt-2.5 max-w-[20rem] rounded-2xl bg-hud-amber/15 px-3 py-2 text-center leading-relaxed text-forest-soft ring-1 ring-hud-amber/25',
                    isDialog ? 'text-[13px]' : 'text-[12px]',
                  )}
                >
                  {aiNotice}
                </p>
              )}

              {/* ── KATEGORI (paket 54) ────────────────────────────────────────
                  Form TAMBAH TIDAK menebak kategori lagi. Dua wujudnya:
                    • tipe yang punya pilihan (Pengeluaran/Pemasukan) → pemilih
                      kategori, sumbernya hanya `TRANSACTION_CATEGORY_OPTIONS`;
                      belum memilih = form tertahan (tombol Catat nonaktif);
                    • tipe yang kategorinya memang ATURAN (Tabungan/Transfer) →
                      kategori tetapnya disebut apa adanya + alasannya, jadi tidak
                      ada kontrol mati dan tidak ada tebakan yang disembunyikan.
                  Di mode edit blok ini tidak tampil: nilainya sudah ada di data
                  dan dikoreksi lewat field Kategori di bawah. */}
              {!isEdit && (
                <div
                  className={cn(
                    'w-full text-left',
                    /* MODE RAPAT: kategori & sumber dompet duduk SEBARIS, jadi
                       keduanya tetap terlihat tanpa menggulir. Di form penuh,
                       pembungkus ini cuma blok biasa — dua anaknya tetap
                       bertumpuk persis seperti sebelum mode rapat ada, sehingga
                       pemilih yang sedang terbuka tidak pernah ter-unmount saat
                       mode berganti (turunnya keyboard). */
                    compact && 'mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2',
                  )}
                >
                  <div className={cn('w-full', !compact && 'mt-4')}>
                    {fixedCategory ? (
                      compact ? (
                        <CompactFact
                          icon={Tag}
                          label={TRANSACTION_INPUT_COPY.categoryLabel}
                          value={fixedCategory.category}
                        />
                      ) : (
                        <div className="rounded-2xl bg-cream px-3.5 py-2.5 ring-1 ring-soil/12">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-forest">
                            <Tag className="size-3.5 shrink-0 text-forest" strokeWidth={2.3} aria-hidden />
                            {TRANSACTION_INPUT_COPY.categoryLabel}
                            <span className="inline-flex items-center rounded-full bg-sage px-2.5 py-0.5 text-[12.5px] font-medium text-forest">
                              {fixedCategory.category}
                            </span>
                          </p>
                          <p className="mt-1.5 text-[12px] leading-relaxed text-forest-muted">
                            {fixedCategory.reason}
                          </p>
                        </div>
                      )
                    ) : (
                      <>
                        {/* PAKET 69: kategori dipilih lewat CategoryPicker 3
                            layer (Quick Pick -> 9 grup -> fuzzy search). Nilainya
                            TETAP kategori kanon yang sama (paket 54); yang berubah
                            cuma cara memilihnya. Varian mengikuti tipe:
                            Pengeluaran pakai 9 grup, Pemasukan pakai 7 chips. */}
                        <EditField label={TRANSACTION_INPUT_COPY.categoryLabel} compact={compact}>
                          <CategoryPicker
                            value={category}
                            onChange={(next) => {
                              setCategory(next)
                              setAiNotice(null)
                              reportDraft({ category: next })
                            }}
                            variant={typeId === 'income' ? 'income' : 'expense'}
                            invalid={showCategoryNeeded}
                            ariaLabel={TRANSACTION_INPUT_COPY.categoryLabel}
                            compact={compact}
                          />
                        </EditField>
                        {/* Petunjuk "Kategorinya belum dipilih." — dulu teksnya
                            ada di `TRANSACTION_INPUT_COPY` tapi TIDAK PERNAH
                            dirender, padahal tombol Catat menunjuk ke id ini lewat
                            `aria-describedby`. Sekarang benar-benar tampil tepat
                            di bawah pemilihnya, termasuk di mode rapat (di situ
                            tombol Catat juga masih tertahan sampai kategori ada). */}
                        {showCategoryNeeded && (
                          <p
                            id="tx-category-help"
                            className={cn(
                              'mt-1.5 font-medium leading-relaxed text-forest-soft',
                              compact ? 'text-[11.5px]' : 'text-[12px]',
                            )}
                          >
                            {TRANSACTION_INPUT_COPY.categoryNeeded}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  {/* PAKET 69 - SUMBER DOMPET: form TAMBAH sekarang menanyakan
                      dompetnya (dulu tidak ada, jadi user tidak pernah tahu uangnya
                      keluar dari mana). Kalau shell sudah menetapkannya
                      (`sourceLabel`), yang tampil baris TETAP + alasannya - bukan
                      pemilih mati tanpa penjelasan. */}
                  <div className={cn('w-full', !compact && 'mt-4')}>
                    {walletIsFixed ? (
                      compact ? (
                        <div className="w-full">
                          <CompactFact
                            icon={Wallet}
                            label={TRANSACTION_INPUT_COPY.walletLabel}
                            value={sourceLabel ?? ''}
                          />
                          {showFundsShort && (
                            <p className="mt-1 text-[11.5px] font-medium leading-relaxed text-forest-soft">
                              {typeId === 'saving'
                                ? TRANSACTION_INSUFFICIENT_FUNDS_COPY.savingBody(decidedWallet)
                                : TRANSACTION_INSUFFICIENT_FUNDS_COPY.body(decidedWallet)}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-cream px-3.5 py-2.5 ring-1 ring-soil/12">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-forest">
                            <Wallet className="size-3.5 shrink-0 text-forest" strokeWidth={2.3} aria-hidden />
                            {TRANSACTION_INPUT_COPY.walletLabel}
                            <span className="inline-flex items-center rounded-full bg-sage px-2.5 py-0.5 text-[12.5px] font-medium text-forest">
                              {sourceLabel}
                            </span>
                          </p>
                          {showFundsShort && (
                            <p className="mt-1.5 text-[12px] font-medium leading-relaxed text-forest-soft">
                              {typeId === 'saving'
                                ? TRANSACTION_INSUFFICIENT_FUNDS_COPY.savingBody(decidedWallet)
                                : TRANSACTION_INSUFFICIENT_FUNDS_COPY.body(decidedWallet)}
                            </p>
                          )}
                        </div>
                      )
                    ) : (
                      <>
                        <EditField label={TRANSACTION_INPUT_COPY.walletLabel} compact={compact}>
                          <WalletPicker
                            value={wallet}
                            selectedId={walletId}
                            options={pickerWalletOptions}
                            onChange={(nextName, nextId) => {
                              setWallet(nextName)
                              setWalletId(nextId)
                              setAiNotice(null)
                            }}
                            masked={masked}
                            invalid={showWalletNeeded || showFundsShort}
                            describedBy="tx-wallet-help"
                            compact={compact}
                          />
                        </EditField>
                        {(showWalletNeeded || showFundsShort) && (
                          <p
                            id="tx-wallet-help"
                            className={cn(
                              'mt-1.5 font-medium leading-relaxed text-forest-soft',
                              compact ? 'text-[11.5px]' : 'text-[12px]',
                            )}
                          >
                            {showWalletNeeded
                              ? TRANSACTION_INPUT_COPY.walletNeeded
                              : TRANSACTION_INSUFFICIENT_FUNDS_COPY.body(decidedWallet)}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  {/* PINTU KE FORM PENUH (khusus mode rapat): menutup keyboard
                      dengan meng-blur nominal, sehingga label, kolom catatan, dan
                      pemilih lebar muncul lagi — tanpa user harus menebak "sentuh
                      area kosong untuk menutup keyboard". */}
                  {compact && (
                    <button
                      type="button"
                      onClick={() => amountRef.current?.blur()}
                      aria-label="Tutup keyboard dan tampilkan semua kolom"
                      title="Tutup keyboard dan tampilkan semua kolom"
                      className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-soil/[0.09] text-forest-muted transition-colors hover:bg-soil/[0.12] active:scale-95"
                    >
                      <ChevronDown className="size-4" strokeWidth={2.2} aria-hidden />
                    </button>
                  )}
                </div>
              )}

              {/* catatan opsional — satu baris, tidak wajib diisi.
                  MODE RAPAT menutupnya sementara: kolom ini opsional, sedangkan
                  ruang di atas keyboard tidak cukup untuk menampung semuanya
                  sekaligus. Nilainya tetap hidup di state engine, dan user bisa
                  membukanya lagi lewat tombol chevron di samping pemilih. */}
              {!compact && (
                <input
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value)
                    setAiNotice(null)
                    reportDraft({ note: event.target.value })
                  }}
                  placeholder={TRANSACTION_INPUT_COPY.notePlaceholder}
                  aria-label={TRANSACTION_INPUT_COPY.noteLabel}
                  className="mt-4 h-12 w-full rounded-2xl bg-soil/[0.09] px-4 text-[14.5px] font-medium text-forest outline-none ring-1 ring-transparent transition-all placeholder:text-forest-muted focus:bg-cream focus:ring-forest/15"
                />
              )}
              {/* H3-4 (audit UI/UX) sempat menambahkan dorongan "Tambah 1 kata
                  aja…" di bawah field catatan. Baris itu DIHAPUS atas permintaan
                  pemilik produk: placeholder sudah cukup menjelaskan, dan form yang
                  lebih ringkas lebih penting. Sejak revisi ToV, placeholder-nya
                  memberi CONTOH NYATA (`notePlaceholder` di `lib/data/history.ts`)
                  supaya kolom ini tidak terasa seperti formulir pajak. */}

              {/* ── MODE EDIT: tiga field detail yang nilainya SUDAH ADA ────────
                  Di mode tambah, kategori/dompet/tanggal tidak ditentukan AI:
                  kategori dipilih user (blok di atas), dompet & tanggal dari
                  konteks. Di mode edit ketiganya sudah punya nilai dan justru
                  bagian yang paling sering salah (kasus paling umum: Minca salah
                  nebak kategori) — karena itu bisa dikoreksi di sini.

                  PAKET 81 — kategori & dompet bukan lagi `<select>` bawaan. Di HP
                  roda pilihan sistem operasi tidak bisa menampilkan emoji
                  kategori, pencarian, atau saldo dompet; dan kuncinya NAMA,
                  sehingga dua dompet bernama sama melahirkan galat React. Sekarang
                  keduanya memakai pemilih kustom yang SAMA dengan form TAMBAH —
                  satu bahasa di seluruh app. Nilai lama yang tidak ada di katalog
                  tetap aman: pemilih kategori menampilkan namanya apa adanya, dan
                  pemilih dompet menambahkan dompet itu sebagai baris ber-keterangan
                  `walletNotOwned` (bukan "Saldo Rp 0" yang tidak diketahui). */}
              {isEdit && initial && (
                <div className="mt-3 w-full">
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <EditField label={EDIT_TRANSACTION_COPY.categoryLabel}>
                      <CategoryPicker
                        value={category}
                        onChange={setCategory}
                        variant={typeId === 'income' ? 'income' : 'expense'}
                        ariaLabel={EDIT_TRANSACTION_COPY.categoryLabel}
                      />
                    </EditField>

                    <EditField label={EDIT_TRANSACTION_COPY.walletLabel}>
                      <WalletPicker
                        value={wallet}
                        selectedId={
                          walletId || (wallet ? `edit-current:${wallet}` : '')
                        }
                        options={editWalletPickerOptions}
                        onChange={(nextName, nextId) => {
                          setWallet(nextName)
                          setWalletId(nextId)
                        }}
                        masked={masked}
                      />
                    </EditField>

                    <EditField label={EDIT_TRANSACTION_COPY.dateLabel}>
                      <input
                        type="date"
                        value={date}
                        onChange={(event) => setDate(event.target.value)}
                        aria-label={EDIT_TRANSACTION_COPY.dateLabel}
                        className={EDIT_CONTROL_CLASS}
                      />
                    </EditField>
                  </div>
                </div>
              )}
            </motion.div>
          )}
          {mode === 'ocr' && (
            <motion.div
              key="ocr"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex flex-col items-center text-center"
            >
              <span className="relative flex size-14 items-center justify-center rounded-full bg-sage text-forest">
                <ScanLine className="size-6" strokeWidth={2} />
                <span className="absolute inset-0 animate-ping rounded-full bg-mint/40" />
              </span>
              <p className="mt-4 flex items-center gap-1.5 text-sm font-medium text-forest">
                {AI_CAPTURE_COPY.readingTitle}
              </p>
              <p className="mt-1 text-xs text-forest-muted">{AI_CAPTURE_COPY.readingHint}</p>
            </motion.div>
          )}

          {mode === 'voice' && (
            <motion.div
              key="voice"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex flex-col items-center text-center"
            >
              {/* mikropon + cincin denyut hangat */}
              <span className="relative flex size-14 items-center justify-center rounded-full bg-hud-terracotta/15 text-hud-terracotta">
                <Mic className="size-6" strokeWidth={2.1} />
                <span className="absolute inset-0 animate-ping rounded-full bg-hud-amber/30" />
              </span>

              {/* gelombang suara — tiap bar delay-nya digeser inline */}
              <div
                className="mt-4 flex h-9 items-center justify-center gap-1.5"
                aria-hidden
              >
                {WAVE.map((height, index) => (
                  <span
                    key={index}
                    className="sound-wave-bar w-1.5 rounded-full bg-hud-amber"
                    style={{ height, animationDelay: `${index * 90}ms` }}
                  />
                ))}
              </div>

              <p className="mt-4 text-sm font-medium text-forest">{AI_CAPTURE_COPY.listeningTitle}</p>
              {/* Transkrip interim ditampilkan SEBELUM diproses (PRD 516). Kalau
                  belum ada suara, yang tampil contoh ucapan — bukan kalimat palsu
                  seolah AI sudah mendengar sesuatu. */}
              <p className="mt-1 text-xs text-forest-muted" aria-live="polite">
                {voice.transcript.trim() || AI_CAPTURE_COPY.voiceExample}
              </p>
              <p className="mt-1 text-[11.5px] text-forest-muted">
                {AI_CAPTURE_COPY.listeningFinishHint}
              </p>
            </motion.div>
          )}

          {/* Parafrase ucapan sedang dirapikan model — fase yang sama dengan
              kartu AI Coach, supaya user tahu bedanya "mendengar" dan "mengolah". */}
          {mode === 'parsing' && (
            <motion.div
              key="parsing"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex flex-col items-center text-center"
            >
              <span className="relative flex size-14 items-center justify-center rounded-full bg-sage text-forest">
                <span className="absolute inset-0 animate-ping rounded-full bg-mint/40" />
              </span>
              <p className="mt-4 text-sm font-medium text-forest">
                {AI_CAPTURE_COPY.parsingVoiceTitle}
              </p>
              <p className="mt-1 text-xs text-forest-muted">{AI_CAPTURE_COPY.parsingHint}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {/* ── 3. AKSI — 📸 & 🎤 mengapit CTA "Catat" ─────────────────────
          layout dialog (web): tombol sekunder jadi pil berlabel karena
          ruangnya lega; layout sheet (mobile): tetap ikon bulat 56px.

          Catatan urutan (Stage 2): baris aksinya sengaja berada SETELAH field
          tambahan di bawah ini — opsi pembagian dulu, baru tombol simpan.

          BARIS AKSI MENEMPEL (paket keyboard, 4 Des 2026). Di layout sheet
          seluruh baris ini — termasuk penjelasan kenapa Catat mati — dibungkus
          satu wadah `position: sticky; bottom: 0`: ia selalu berada di dasar
          area gulir, jadi TIDAK PERNAH ikut tergulir keluar layar dan tidak
          pernah "kepotong setengah" seperti di screenshot pemilik produk.
          Latarnya `bg-cream` supaya field yang lewat di belakangnya tidak
          tembus pandang; `-mx-5 px-5` melebarkan pita ke tepi sheet (badan
          sheet memakai `px-5` — kontrak yang sama dengan kedua shell-nya).
          Di dialog web tidak ada sticky: panelnya sudah punya tinggi sendiri. */}
      {/* ── 3a. FIELD TAMBAHAN KONTEKS (opsional) ──────────────────────
          Halaman Joint Wallet memakai slot ini untuk pemilih split, pemilih
          "Siapa yang nalangin?", & toggle privasi. Stage 2: posisinya DI ATAS
          tombol Catat supaya opsi pembagian terlihat SEBELUM user menyimpan —
          dulu user bisa mencatat tanpa pernah melihat opsinya sama sekali. */}
      {extraFields && (
        <div className="mt-4">{extraFields}</div>
      )}

      <div
        data-catetind-sheet-footer={pinActions ? 'true' : undefined}
        className={cn(
          pinActions &&
            'sticky bottom-0 z-10 -mx-5 mt-3 border-t border-soil/12 bg-cream px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]',
        )}
      >
      <div
        className={cn(
          'flex items-center gap-3',
          extraFields ? 'mt-3' : pinActions ? '' : 'mt-6',
        )}
      >
        <button
          type="button"
          onClick={handlePickPhoto}
          /* Dua alasan tombol ini bisa tidak bekerja, dan keduanya dijelaskan
             di bawah baris aksi:
               · paket tidak punya `ocr` → popup upgrade (tetap bisa ditekan)
               · kuota AI habis → benar-benar disabled (tidak ada yang bisa
                 diproses sekarang) */
          disabled={!ocrLocked && quotaExhausted}
          aria-disabled={ocrLocked || quotaExhausted || undefined}
          aria-describedby={
            ocrLocked ? 'tx-ai-locked' : quotaExhausted ? 'tx-ai-off' : undefined
          }
          aria-label={
            ocrLocked
              ? 'Scan struk terkunci, aktif di Paket Waras'
              : mode === 'ocr'
                ? 'Batal scan struk'
                : 'Scan struk dengan kamera'
          }
          className={cn(
            'flex shrink-0 items-center justify-center',
            'transition-all duration-150 active:scale-95 disabled:active:scale-100',
            isDialog
              ? 'h-14 gap-2 rounded-2xl px-5 text-[14px] font-medium max-lg:px-3.5'
              : 'size-14 rounded-full',
            quotaExhausted && !ocrLocked
              ? 'cursor-not-allowed bg-soil/[0.07] text-forest-muted ring-1 ring-soil/12'
              : ocrLocked
                ? 'bg-soil/[0.07] text-forest-muted ring-1 ring-soil/12 hover:bg-soil/[0.12]'
                : mode === 'ocr'
                  ? 'bg-forest text-cream'
                  : 'bg-soil/[0.1] text-forest-soft ring-1 ring-soil/12 hover:bg-soil/[0.1]',
          )}
        >
          {ocrLocked ? (
            <Lock className="size-5" strokeWidth={2.1} />
          ) : mode === 'ocr' ? (
            <X className="size-5" />
          ) : (
            <Camera className="size-5" strokeWidth={2.1} />
          )}
          {isDialog && (
            <span className="hidden lg:inline">
              {ocrLocked ? 'Scan Struk' : mode === 'ocr' ? 'Batal' : 'Scan Struk'}
            </span>
          )}
        </button>

        {/* input file native: kamera belakang di HP, galeri/file picker di web */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          tabIndex={-1}
          aria-hidden
          onChange={handlePhotoChosen}
          className="sr-only"
        />

        <button
          type="button"
          onClick={handleSubmit}
          /* Tiga alasan tombol ini bisa mati, dan ketiganya dijelaskan di layar
             (tidak ada tombol mati tanpa sebab):
               · `inputLocked`  → belum ada paket aktif (SubscriptionLockNote)
               · `submitting`   → satu simpanan sedang jalan ("Menyimpan…")
               · belum ada kategori (paket 54) → petunjuk "Pilih kategori dulu"
                 tepat di bawah pemilihnya (`tx-category-help`) */
          disabled={planLocked || submitting || categoryChoice.needsChoice || walletNeeded}
          aria-disabled={
            planLocked || submitting || categoryChoice.needsChoice || walletNeeded || undefined
          }
          aria-describedby={
            categoryChoice.needsChoice
              ? 'tx-category-help'
              : walletNeeded
                ? 'tx-wallet-help'
                : undefined
          }
          className={cn(
            'flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-medium transition-all duration-150',
            planLocked || submitting || categoryChoice.needsChoice || walletNeeded
              ? 'cursor-not-allowed bg-ink/[0.07] text-forest-muted'
              : 'bg-forest text-cream shadow-[0_14px_28px_-14px_rgba(0,0,0,0.7)] hover:bg-forest-soft active:scale-[0.98]',
          )}
        >
          {submitting
            ? TRANSACTION_INPUT_COPY.submitting
            : isEdit
              ? TRANSACTION_INPUT_COPY.submitEdit
              : TRANSACTION_INPUT_COPY.submit}
          <Check className="size-5" strokeWidth={2.8} />
        </button>

        <button
          type="button"
          onClick={handleVoiceToggle}
          /* sama seperti scan struk: paket tanpa `voice` tetap bisa menekan
             tombol untuk melihat jalan upgrade; kuota habis = disabled. */
          disabled={!voiceLocked && quotaExhausted}
          aria-disabled={voiceLocked || quotaExhausted || undefined}
          aria-describedby={
            voiceLocked ? 'tx-ai-locked' : quotaExhausted ? 'tx-ai-off' : undefined
          }
          aria-label={
            voiceLocked
              ? 'Input suara terkunci, aktif di Paket Waras'
              : mode === 'voice'
                ? 'Selesai bicara'
                : mode === 'parsing'
                  ? 'Batal input suara'
                  : 'Catat pakai suara'
          }
          className={cn(
            'flex shrink-0 items-center justify-center',
            'transition-all duration-150 active:scale-95 disabled:active:scale-100',
            isDialog
              ? 'h-14 gap-2 rounded-2xl px-5 text-[14px] font-medium max-lg:px-3.5'
              : 'size-14 rounded-full',
            quotaExhausted && !voiceLocked
              ? 'cursor-not-allowed bg-soil/[0.07] text-forest-muted ring-1 ring-soil/12'
              : voiceLocked
                ? 'bg-soil/[0.07] text-forest-muted ring-1 ring-soil/12 hover:bg-soil/[0.12]'
                : mode === 'voice'
                  ? 'bg-forest text-cream'
                  : mode === 'parsing'
                    ? 'bg-forest/70 text-cream'
                    : 'bg-soil/[0.1] text-forest-soft ring-1 ring-soil/12 hover:bg-soil/[0.1]',
          )}
        >
          {voiceLocked ? (
            <Lock className="size-5" strokeWidth={2.1} />
          ) : mode === 'voice' ? (
            <Check className="size-5" strokeWidth={2.4} />
          ) : mode === 'parsing' ? (
            <X className="size-5" />
          ) : (
            <Mic className="size-5" strokeWidth={2.1} />
          )}
          {isDialog && (
            <span className="hidden lg:inline">
              {voiceLocked
                ? 'Input Suara'
                : mode === 'voice'
                  ? 'Selesai'
                  : mode === 'parsing'
                    ? 'Batal'
                    : 'Input Suara'}
            </span>
          )}
        </button>
      </div>

      {/* penjelasan kenapa tombol Catat mati — hanya saat paket belum aktif */}
      {planLocked && (
        <SubscriptionLockNote className={isDialog ? 'mt-3' : 'mt-2.5'} />
      )}

      {/* Kunci paket untuk dua quick-action AI. Disembunyikan saat `inputLocked`
          karena `SubscriptionLockNote` sudah menjelaskan keadaan yang lebih
          mendasar (belum ada paket sama sekali). */}
      {captureLocked && !inputLocked && (
        <p
          id="tx-ai-locked"
          role="status"
          className={cn(
            'flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-2xl bg-sage/40 px-3.5 py-2.5 leading-relaxed text-forest-soft ring-1 ring-soil/12',
            isDialog ? 'mt-3 text-[13.5px]' : 'mt-2.5 text-[12.5px]',
          )}
        >
          <Lock className="size-3.5 shrink-0 text-forest" strokeWidth={2.6} aria-hidden />
          <span>Scan struk & input suara aktif di Paket Waras.</span>
          <button
            type="button"
            onClick={() =>
              openUpgrade(
                ocrLocked ? 'ocr' : 'voice',
                'Scan struk & input suara aktif di Paket Waras. Upgrade untuk membukanya.',
              )
            }
            className="font-medium text-forest underline underline-offset-2"
          >
            Buka dengan upgrade
          </button>
        </p>
      )}

      {/* penjelasan kenapa scan struk & input suara mati (paket 42): kuota AI
          habis. Dua tombol itu memang dimatikan, tapi yang TIDAK ikut mati
          disebutkan juga — user butuh tahu ia masih bisa mencatat. */}
      {quotaExhausted && !captureLocked && (
        <p
          id="tx-ai-off"
          role="status"
          className={cn(
            'rounded-2xl bg-hud-amber/15 px-3.5 py-2.5 leading-relaxed text-forest-soft ring-1 ring-hud-amber/25',
            isDialog ? 'mt-3 text-[13.5px]' : 'mt-2.5 text-[12.5px]',
          )}
        >
          <span className="mr-1.5 inline-flex items-center rounded-full bg-hud-amber/40 px-2 py-0.5 text-[11px] font-medium tracking-[0.08em] text-forest-soft uppercase">
            {AI_QUOTA_EXHAUSTED_COPY.badge}
          </span>
          {AI_QUOTA_EXHAUSTED_COPY.body}
        </p>
      )}
      </div>
      {/* tutup wadah baris aksi menempel (lihat catatan "BARIS AKSI MENEMPAT") */}

    </div>
  )
}

/* ── komponen kecil engine ─────────────────────────────────────────────────── */

/**
 * NILAI TETAP versi RAPAT (mode rapat): kategori aturan (Tabungan) dan dompet
 * yang sudah ditetapkan shell ditampilkan sebagai chip kecil — bukan kartu
 * penjelasan setinggi ±70px yang di layar sempit justru mendorong tombol keluar.
 * Kartu panjangnya tetap dipakai di form penuh; yang diringkas di sini hanya
 * bentuknya, nilainya sama. Labelnya tetap dibaca screen reader (sr-only) supaya
 * "Tabungan" tidak muncul tanpa konteks "Kategori:".
 */
function CompactFact({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon
  label: string
  value: string
}) {
  return (
    <span className="flex h-9 w-full items-center gap-1.5 rounded-xl bg-soil/[0.09] px-2.5 text-[12.5px] font-medium text-forest">
      <Icon className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
      <span className="sr-only">{label}: </span>
      <span className="truncate">{value}</span>
    </span>
  )
}

/** label + kontrol untuk field detail yang cuma muncul di mode edit */
function EditField({
  label,
  children,
  compact = false,
}: {
  label: string
  children: ReactNode
  /**
   * true = label hanya untuk screen reader (`sr-only`). Dipakai mode rapat:
   * pemilih kategori & dompet berbagi satu baris, dan nama pilihannya sendiri
   * sudah cukup menjelaskan kolom apa itu.
   */
  compact?: boolean
}) {
  return (
    <label className="block text-left">
      <span
        className={cn(
          'mb-1 block text-[12px] font-medium text-forest-muted',
          compact && 'sr-only',
        )}
      >
        {label}
      </span>
      {children}
    </label>
  )
}
