'use client'

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { HOME_WALLET_STACK_COPY } from '@/lib/data/home'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Wallet as WalletIcon,
  Wifi,
} from 'lucide-react'
import { toast } from 'sonner'
import { usePrivacy } from './privacy-provider'
import { useMoneyContext } from './money-context-provider'
import { AddWalletSheet } from './add-wallet-sheet'
import { cn } from '@/lib/utils'
import { AMOUNT_XL } from '@/lib/typography'
import { addWalletAccount, cashTotal, homeWallets, useMoneyStore } from '@/lib/money/store'
import { ADD_WALLET_SHEET_COPY } from '@/lib/data/add-wallet'
import { type DeckSelection, type Wallet, type WalletArt, type WalletDraft } from '@/lib/wallets'
import { applyWalletDeckTheme } from '@/lib/data/wallet-themes'
import { setWalletTheme, useWalletThemePrefs } from '@/hooks/use-wallet-theme'

const TAP_THRESHOLD = 10 // px â€” gerakan di bawah ini dianggap tap, bukan drag
const DRAG_START = 14 // px â€” gerakan horizontal yang mengubah tekanan jadi swipe
const DRAG_INTENT = 1.4 // rasio |dx| / |dy| â€” drag baru mulai kalau niatnya horizontal
const DRAG_MAX = 150 // px â€” batas geser kartu depan, supaya kartu tidak keluar panel
const DRAG_RUBBER = 0.26 // faktor gerakan setelah melewati DRAG_MAX (terasa "direm")
const SWIPE_THRESHOLD = 90 // px â€” lepas melewati ini memutar deck
/* Transisi antar kartu = VERTIKAL. Kartu depan "diselipkan" kembali ke dalam
   kantong dompet (turun + memudar cepat), sementara kartu berikutnya naik dari
   bawah deck. Tidak ada lagi kartu yang terbang 680px ke kiri, jadi animasinya
   tidak pernah melintasi â€” apalagi menutupi â€” teks di sidebar, dan tidak ada
   momen layar kosong di tengah transisi. */
const EXIT_TUCK = 96 // px â€” jarak turun kartu yang keluar sebelum rotasi di-commit
const EXIT_FADE = 2.6 // pengali kekakuan pegas opacity saat kartu sedang keluar

// Deck slot-based: SEMUA kartu dirender full-size menumpuk; tiap kartu menempati
// "slot" (0 = depan). Satu rAF loop menggerakkan tiap kartu ke slot targetnya dengan
// spring physics (posisi + velocity) â€” gerakan terasa fisik, settle tegas, dan
// konsisten di semua refresh rate. Tumpukan bergerak seperti kaskade pegas.
const MAX_VISIBLE = 4 // slot terdalam yang masih terlihat mengintip di atas kartu depan
const SLOT_STEP = 30 // px â€” jarak vertikal antar slot (makin dalam makin naik)
const SLOT_SCALE = 0.045 // pengurangan scale per slot
const ENTER_RISE = 170 // px â€” kartu baru / kartu yang di-swipe naik dari bawah sejauh ini
// tinggi kartu responsif via CSS var --card-h di scene (mobile 176px, sm+ 192px) â€”
// nilai ini dipakai sebagai fallback inline style supaya engine & layout tetap sinkron.
// H2-1 (audit UI/UX): kartu diperkecil lagi Â±30% (272 â†’ 192) supaya "Jatah Hari
// Ini" (fitur killer) kelihatan tanpa harus menggulir. Saldo dompet sifatnya
// pasif, jadi ruang vertikalnya diserahkan ke Jatah Hari Ini & Tanaman.
const CARD_H = 192 // px â€” tinggi kartu di layar sm ke atas

// geometri sleeve dompet di sekeliling tumpukan
const SLEEVE_X = 14 // px â€” sleeve lebih lebar dari kartu di tiap sisi
const SLEEVE_TOP = 18 // px â€” sleeve menjulang di atas kartu depan
const SLEEVE_BOTTOM = 26 // px â€” kedalaman kantong di bawah kartu depan
const LIP_OVERLAP = 18 // px â€” seberapa jauh bibir kantong menutupi tepi bawah kartu

/**
 * Ruang intipan tumpukan DI ATAS kartu depan â€” sejak paket 95 nilainya
 * MENGIKUTI JUMLAH KARTU, bukan selalu ruang untuk 4 kartu (`MAX_VISIBLE`).
 * Dulu 1 dompet pun menyisakan Â±128px kosong di atas kartunya; sekarang
 * `scenePadFor()` mengembalikan hanya sebesar intipan yang benar-benar ada.
 * Panjang scene terpendek (1 kartu) tetap menyisakan bibir sleeve penuh.
 */
const SCENE_PAD_MIN = SLEEVE_TOP + 4
function scenePadFor(cardCount: number): number {
  const peeks = Math.max(0, Math.min(cardCount - 1, MAX_VISIBLE))
  return Math.max(SCENE_PAD_MIN, peeks * SLOT_STEP + 8)
}

// konfigurasi spring per properti: k = stiffness, z = damping ratio
// (<1 = overshoot halus & hidup, 1 = tanpa overshoot)
const SPR_X = { k: 340, z: 0.82 } // kartu terbang keluar / snap balik ke tengah
const SPR_X_DRAG = { k: 950, z: 1.05 } // saat drag: tracking jari nyaris 1:1
const SPR_SLOT = { k: 250, z: 0.88 } // naik-turun slot â€” kaskade pegas
const SPR_RISE = { k: 220, z: 0.95 } // deal-in dari bawah deck
const SPR_OPACITY = { k: 320, z: 1 } // fade tanpa overshoot
const FLICK_VELOCITY = 550 // px/s â€” lepas secepat ini dihitung swipe walau jarak kurang

type DeckEntry = { type: 'all' } | { type: 'wallet'; wallet: Wallet } | { type: 'add' }

/** key stabil per kartu â€” wajib konsisten saat deck diputar supaya state animasinya nyambung */
const entryKey = (entry: DeckEntry) =>
  entry.type === 'all' ? 'all' : entry.type === 'wallet' ? entry.wallet.id : 'add'

/** variasi tempo per kartu (0.92 â€“ 1.10), stabil dari hash key â€” kaskade konsisten, bukan acak */
const tempoOf = (key: string) => {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return 0.92 + (Math.abs(h) % 10) * 0.02
}

/** spring 1 dimensi: posisi + velocity */
type Spring = { p: number; v: number }

/** keadaan visual satu kartu â€” tiap properti adalah spring yang diintegrasi tiap frame */
type Visual = {
  x: Spring // px â€” geser horizontal (drag / terbang keluar)
  slot: Spring // float â€” posisi slot saat ini (bisa di antara dua slot)
  rise: Spring // px â€” offset ke bawah; >0 saat kartu sedang naik dari bawah deck
  opacity: Spring // 0..1
}

const spring = (p: number): Spring => ({ p, v: 0 })

/**
 * Keadaan awal satu kartu.
 *
 * ── KENAPA MULAI "SETTLED" (opacity 1, rise 0) ─────────────────────────────
 * Dulu SEMUA kartu lahir di `opacity: 0` dan `rise: ENTER_RISE`, lalu engine
 * memudarkannya masuk. Itu terlihat benar untuk satu kartu yang baru di-deal,
 * tetapi saat halaman dibuka DECK PENUH lahir sekaligus (kartu agregat + tiap
 * dompet): keempat kartu memudar bersamaan sambil bertumpuk pada offset 30px,
 * sehingga beberapa ratus milidetik kartu depan TEMBUS PANDANG dan teks kartu
 * belakang terbaca menumpuk di atasnya ("BCA Rp 1.394.967" menimpa
 * "Rp 345.052.838"). Di HP lambat keadaan itu bertahan lama dan terbaca sebagai
 * dashboard rusak/ngelag - buktinya ada di `qa-shots/batik-deck-dashboard.png`.
 *
 * Sekarang kartu baru lahir LANGSUNG di tempatnya. Animasi "deal-in" tidak
 * hilang: ia dipasang eksplisit oleh jalur yang memang ingin menganimasikan
 * (`startPrev` / commit `startNext` / kartu baru setelah Tambah Dompet), jadi
 * yang beranimasi hanya kartu yang benar-benar BERpindah slot - bukan seluruh
 * deck saat halaman dimuat.
 */
const makeVisual = (slot: number): Visual => ({
  x: spring(0),
  slot: spring(slot),
  rise: spring(0),
  opacity: spring(1),
})

/** integrasi semi-implicit Euler + settle detection: snap saat benar-benar diam,
 *  jadi tidak ada tail merayap seperti exponential lerp. Mengembalikan `true`
 *  kalau spring ini SUDAH diam â€” dipakai engine untuk tahu kapan seluruh deck
 *  tenang sehingga rAF loop boleh berhenti (idle-stop). */
const integrate = (
  s: Spring,
  target: number,
  k: number,
  z: number,
  dt: number,
  epsP: number,
  epsV: number,
): boolean => {
  const c = 2 * z * Math.sqrt(k) // damping dari damping ratio
  s.v += (-k * (s.p - target) - c * s.v) * dt
  s.p += s.v * dt
  if (Math.abs(s.p - target) < epsP && Math.abs(s.v) < epsV) {
    s.p = target
    s.v = 0
    return true
  }
  return false
}

/** muka kartu: gradient vivid + aksen seni per dompet; kartu agregat tetap hijau brand */
const faceOf = (
  entry: DeckEntry,
  /**
   * Tema kartu kustom yang dipilih user untuk dompet ini (paket 77). `null` =
   * kartu memakai resep bawaan (`faceClass`/`bandClass`/`glowClass`) persis
   * seperti sebelumnya. Dilewatkan sebagai ARGUMEN (bukan dibaca di dalam) karena
   * fungsi ini hidup di luar komponen sementara deck merender banyak kartu dalam
   * satu loop â€” hook tidak boleh dipanggil di sini.
   */
  themeId: string | null = null,
): { face: string; swatch: string; glow: string; art: WalletArt } =>
  entry.type === 'wallet'
    ? (() => {
        const themed = applyWalletDeckTheme(entry.wallet, themeId)
        return {
          face: themed.faceClass,
          swatch: themed.bandClass,
          glow: themed.glowClass ?? 'bg-cream/20',
          art: themed.art,
        }
      })()
    : {
        face: 'from-forest via-forest to-evergreen-deeper',
        swatch: 'from-mint to-mint-soft',
        glow: 'bg-mint/25',
        art: 'kawung',
      }

/** motif yang punya definisi pattern di dalam scene deck (`card-art-…`) */
const CARD_ARTS: readonly WalletArt[] = ['kawung', 'mendung', 'parang', 'rings']

/**
 * motif aman per kartu. Nilai di luar daftar (data lama / tema tak dikenal)
 * jatuh ke kawung - tanpa ini `url(#card-art-undefined)` = lapisan kosong, dan
 * kartu tersebut tampil tanpa batik sama sekali.
 */
function artOf(art: WalletArt | string | undefined): WalletArt {
  return CARD_ARTS.includes(art as WalletArt) ? (art as WalletArt) : 'kawung'
}


/** Dibungkus `memo` â€” deck ini hanya menerima `onOpen` (yang di HomeScreen
 *  sudah distabilkan dengan useCallback), jadi klik buka/tutup popup tidak
 *  memicu re-render pohon kartu yang berat ini. PENTING: engine rAF-nya memang
 *  menggerakkan kartu lewat DOM langsung (bukan state), jadi skip re-render
 *  tidak mempengaruhi animasi deck sama sekali. */
export const WalletCardStack = memo(function WalletCardStack({
  onOpen,
}: {
  /**
   * Dipanggil saat kartu depan di-tap / di-Enter. Payload-nya pilihan kartu
   * yang sedang aktif, supaya panel "Your Balance Overview" menampilkan saldo
   * kartu yang dipencet (kartu A â†’ detail A, kartu B â†’ detail B) â€” bukan selalu
   * total gabungan semua dompet.
   */
  onOpen?: (selection: DeckSelection) => void
}) {
  /* Deck dompet dari SATU store uang â€” bukan salinan daftar dompet di state
     halaman ini. Sebelum paket 40 deck menghitung totalnya sendiri (Rp 4.309.573)
     sementara halaman Dompet & Kekayaan memakai angka lain; sekarang ketiganya
     membaca `opening + Î£ baris ledger` yang sama, dan dompet yang ditambahkan
     dari deck ini pun ikut muncul di `/wallet`. */
  const snapshot = useMoneyStore()
  /* â”€â”€ SATU PENYARING DENGAN /wallet (audit "8 vs 3 Wallet Paradox") â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
     Dulu deck ini MEMAKSA 'all' sementara halaman Dompet & Akun menyaring
     konteks uang yang sedang aktif (`useMoneyContext`). Dua halaman membaca
     store yang SAMA tapi menampilkan jumlah dompet berbeda â€” persis keluhan
     "Dashboard 8, /wallet 3". Sekarang keduanya memakai konteks global yang
     sama, jadi jumlah kartunya mustahil berbeda. Total saldo tetap `cashTotal`
     (seluruh dompet) â€” konteks menyaring DAFTAR, bukan total (paket 44). */
  const { context } = useMoneyContext()
  const wallets = useMemo(() => homeWallets(snapshot, context), [snapshot, context])
  /* jumlah SEMUA dompet hidup â€” index resep warna kartu preview modal Tambah
     Dompet (bukan jumlah yang tersaring, supaya warnanya tetap unik) */
  const allWalletCount = useMemo(() => homeWallets(snapshot, 'all').length, [snapshot])
  /* sensor nominal global â€” saldo di muka kartu ikut tombol mata di header */
  const { money } = usePrivacy()
  // rotasi deck â€” urutan melingkar tanpa akhir; swipe kartu depan = pindah ke belakang
  const [rot, setRot] = useState(0)
  /* modal Tambah Dompet (audit "Add Wallet Bypass"): kartu "+" membuka FORM,
     bukan menambah dompet diam-diam */
  const [addOpen, setAddOpen] = useState(false)

  // deck: kartu agregat dulu, lalu tiap dompet, terakhir kartu "tambah dompet".
  // PAKET 58 (58.7): keadaan 0 dompet = kartu "Tambah Dompet" sebagai
  // SATU-SATUNYA kartu. Kartu agregat "Semua Dompet" sengaja tidak dirender saat
  // kosong â€” "Rp 0" bukan ringkasan apa pun (dan Home tidak boleh memajang angka
  // contoh). Kalimat pengantar keadaan kosong menempel di muka kartu itu.
  const deck = useMemo<DeckEntry[]>(
    () => [
      ...(wallets.length === 0 ? [] : [{ type: 'all' } as const]),
      ...wallets.map((wallet) => ({ type: 'wallet', wallet }) as const),
      { type: 'add' },
    ],
    [wallets],
  )

  // urutan tampil = deck yang diputar: 1 2 3 4 â†’ swipe â†’ 2 3 4 1 (kartunya tidak hilang)
  const order = useMemo(() => {
    const len = deck.length
    const k = ((rot % len) + len) % len
    return [...deck.slice(k), ...deck.slice(0, k)]
  }, [deck, rot])

  /* PAKET 95 â€” tinggi scene & semua geometri kantong memakai SATU angka ini,
     turunan dari jumlah kartu: 1 dompet = pekat (tanpa space kosong), 3 dompet =
     ruang intipan secukupnya. `deck.length` (bukan hasil `order`) supaya nilainya
     tidak berubah saat deck diputar. */
  const scenePad = scenePadFor(deck.length)

  /**
   * TOTAL SALDO deck = `cashTotal(snapshot)` â€” SATU definisi untuk seluruh app
   * (paket 44). Sebelumnya baris ini menjumlahkan sendiri daftar yang sedang
   * dipakai component ini; sekarang angkanya datang dari helper yang sama dengan
   * hero `/wallet` dan kas likuid Kekayaan, jadi mustahil ada dua "Total Saldo":
   * kartu depan ("Semua Dompet"), panel Overview, dan label pembaca layar
   * semuanya membaca angka ini.
   */
  const totalBalance = useMemo(() => cashTotal(snapshot), [snapshot])
  /* TEMA KARTU (paket 77): peta `walletId â†’ themeId` dari perangkat, dibaca DI
     SINI (bukan di `faceOf`) karena deck merender banyak kartu dalam satu loop â€”
     satu pembacaan untuk seluruh deck, lalu dioper sebagai argumen per kartu.
     Dompet tanpa tema tidak berubah sedikit pun (kartu bawaan apa adanya). */
  const themePrefs = useWalletThemePrefs()
  // mirror state ke ref supaya rAF loop & pointer handler selalu baca nilai terbaru
  const orderRef = useRef(order)
  orderRef.current = order

  /* ---------- engine: semua state animasi hidup di ref (render React tetap murah) ---------- */
  const sceneRef = useRef<HTMLDivElement>(null)
  const visuals = useRef(new Map<string, Visual>()) // keadaan visual per kartu (by key)
  const els = useRef(new Map<string, HTMLDivElement>()) // elemen DOM per kartu (by key)
  const rafRef = useRef(0)
  /* isi `tick` engine â€” disimpan di ref supaya `startEngine` (dipanggil dari
     handler interaksi) bisa menghidupkan lagi loop yang sudah idle */
  const tickRef = useRef<(now: number) => void>(() => {})
  const pressStart = useRef<{ x: number; y: number } | null>(null)
  const activePointer = useRef<number | null>(null)
  const swipe = useRef<'idle' | 'dragging' | 'exiting'>('idle')
  const dragX = useRef(0) // offset x kartu depan saat di-drag
  const exitingKey = useRef<string | null>(null) // kartu yang sedang terbang keluar
  const pendingDelta = useRef(0) // rotasi yang di-commit saat animasi keluar selesai
  const hoverCard = useRef(false)
  const pressCard = useRef(false)
  const boost = useRef(1) // scale halus kartu depan saat hover/press
  const keyboardNav = useRef(false) // true saat deck dikendalikan keyboard â†’ fokus dijaga
  const lastT = useRef(0) // timestamp frame terakhir â€” sumber dt untuk spring
  const flick = useRef({ x: 0, t: 0, v: 0 }) // tracker velocity jari saat drag (EMA)
  /* pilihan kartu depan â€” dibaca callback lewat ref supaya handler tap/Enter
     tidak perlu dibuat ulang tiap render (lihat pola orderRef di atas) */
  const selectionRef = useRef<DeckSelection>({ type: 'all', total: 0 })

  /** ambil/buat keadaan visual kartu â€” dipanggil juga saat render supaya snapshot konsisten */
  const ensureVisual = (key: string, slot: number) => {
    let v = visuals.current.get(key)
    if (!v) {
      v = makeVisual(slot)
      visuals.current.set(key, v)
    }
    return v
  }

  /** Menyalakan kembali engine rAF. Loop-nya berhenti sendiri saat seluruh
   *  spring sudah settle (lihat `moving` di dalam tick) supaya halaman tidak
   *  terus membayar style recalc + re-raster selama deck diam; setiap interaksi
   *  yang mengubah target memanggil fungsi ini. Idempoten â€” aman dipanggil
   *  berkali-kali, termasuk saat loop sedang jalan. */
  const startEngine = useCallback(() => {
    if (rafRef.current !== 0) return
    /* `lastT` di-reset: frame pertama setelah idle harus memakai delta kecil,
       kalau tidak `now - lastT` yang besar membuat spring melompat sekali. */
    lastT.current = 0
    rafRef.current = requestAnimationFrame((now) => tickRef.current(now))
  }, [])

  /** ke kartu berikutnya: kartu depan diselipkan turun ke dalam kantong dompet
   *  sambil memudar, lalu muncul lagi dari bawah pada slot terdalam */
  const startNext = useCallback((count: number) => {
    if (swipe.current === 'exiting' || count < 1) return
    const front = orderRef.current[0]
    if (!front) return
    const key = entryKey(front)
    exitingKey.current = key
    pendingDelta.current = count
    pressCard.current = false
    dragX.current = 0
    swipe.current = 'exiting'
    // warisi momentum flick jari: kartu yang di-"lempar" masuk lebih cepat
    if (flick.current.v < 0) {
      const v = visuals.current.get(key)
      if (v) v.rise.v = Math.max(v.rise.v, Math.min(420, -flick.current.v * 0.5))
    }
    startEngine()
  }, [startEngine])

  /** ke kartu sebelumnya: kartu yang di belakang disiapkan tersembunyi di bawah
   *  deck, lalu spring menaikkannya ke slot depan â€” semua gerakan vertikal */
  const startPrev = useCallback((count: number) => {
    if (swipe.current === 'exiting' || count < 1) return
    dragX.current = 0
    const o = orderRef.current
    const incoming = o[o.length - count]
    if (incoming) {
      const key = entryKey(incoming)
      let v = visuals.current.get(key)
      if (!v) {
        v = makeVisual(o.length - count)
        visuals.current.set(key, v)
      }
      /* masuk dari bawah kantong, bukan menyapu dari kanan: tidak ada kartu yang
         terbang melintasi kolom lain di layar */
      v.x.p = 0
      v.x.v = 0
      v.opacity.p = 0
      v.opacity.v = 0
      v.rise.p = ENTER_RISE
      v.rise.v = 0
    }
    setRot((r) => r - count)
    startEngine()
  }, [startEngine])

  const step = useCallback(
    (dir: 1 | -1) => {
      if (dir === 1) startNext(1)
      else startPrev(1)
    },
    [startNext, startPrev],
  )

  // lompat ke kartu tertentu lewat dots â€” pilih arah putaran terpendek
  const goToKey = useCallback(
    (key: string) => {
      const o = orderRef.current
      const pos = o.findIndex((entry) => entryKey(entry) === key)
      if (pos <= 0) return
      if (pos <= o.length - pos) startNext(pos)
      else startPrev(o.length - pos)
    },
    [startNext, startPrev],
  )

  /* â”€â”€ Tambah Dompet = FORM, bukan mutasi diam-diam (audit "Add Wallet Bypass")
     Dulu kartu "+" memanggil `addPoolWallet()`: SATU tap langsung membuat dompet
     contoh dari pool demo (nama, jenis, & saldo dipilih kode) tanpa user pernah
     melihat atau menyetujuinya â€” itu yang membuat jumlah dompet membengkak dan
     tidak sinkron dengan /wallet. Sekarang kartu "+" membuka `AddWalletSheet`
     (form yang SAMA dengan halaman Dompet & Akun), dan store baru menulis setelah
     user mengisi Nama, Jenis Akun, dan Saldo Awal. */
  const goAfterAdd = useRef<string | null>(null)
  const addWallet = useCallback(() => {
    if (swipe.current === 'exiting') return
    setAddOpen(true)
  }, [])

  /** simpan dompet baru â€” SATU jalur tulis (`addWalletAccount`), sama dengan /wallet */
  const handleAddWalletSave = useCallback(
    (draft: WalletDraft) => {
      const account = addWalletAccount({
        name: draft.name,
        type: draft.type,
        number: draft.number,
        opening: draft.balance,
        /* konteks yang sedang aktif â€” dompet baru langsung muncul di daftar ini */
        context,
      })
      if (!account) {
        setAddOpen(false)
        toast.error(ADD_WALLET_SHEET_COPY.rejected)
        return
      }
      /* tema kartu yang dipilih di sheet disimpan setelah store memberi id
         (paket 77) â€” sama seperti jalur di /wallet, ia preferensi TAMPILAN, bukan
         bagian dari uang/ledger */
      setWalletTheme(account.id, draft.themeId ?? null)
      setAddOpen(false) // tutup seketika; animasi keluar jalan di background
      goAfterAdd.current = account.id
      // kartu baru di-"deal" masuk dari bawah deck â€” engine harus hidup untuk itu
      startEngine()
      toast.success(ADD_WALLET_SHEET_COPY.toastTitle, {
        description: ADD_WALLET_SHEET_COPY.toastDescription(account.name),
      })
    },
    [context, startEngine],
  )

  // setelah dompet baru masuk deck, putar deck supaya kartunya tampil di depan
  useEffect(() => {
    const key = goAfterAdd.current
    if (key && order.some((entry) => entryKey(entry) === key)) {
      goAfterAdd.current = null
      goToKey(key)
    }
  }, [order, goToKey])
  /* ===== engine: satu rAF loop â€” semua kartu digerakkan spring physics per frame.
     useLayoutEffect (bukan useEffect) supaya frame pertama menulis keadaan awal
     spring SEBELUM paint pertama â€” HTML server tidak sempat menampilkan tumpukan
     kartu tanpa transform. ===== */
  useLayoutEffect(() => {
    const tick = (now: number) => {
      /* frame ini sudah "diambil". Kalau di akhir frame tidak ada yang bergerak,
         loop sengaja TIDAK dijadwalkan ulang (lihat blok idle-stop di bawah) â€”
         jadi `rafRef.current === 0` berarti engine sedang berhenti. */
      rafRef.current = 0

      // dt dinormalisasi ke detik + di-clamp: kecepatan konsisten di 60/120Hz
      // dan spring tidak meledak saat tab kembali aktif setelah lama di background
      const dt = Math.min(Math.max((now - (lastT.current || now)) / 1000, 0.0001), 1 / 30)
      lastT.current = now

      /* true selama masih ada spring / animasi yang bergerak di frame ini */
      let moving = false

      const o = orderRef.current
      const len = o.length
      const front = o[0]
      const fKey = front ? entryKey(front) : null
      const exiting = exitingKey.current

      // boost scale kartu depan saat hover/press (dt-normalized)
      const boostTo =
        pressCard.current && swipe.current !== 'dragging'
          ? 0.975
          : hoverCard.current && swipe.current === 'idle'
            ? 1.012
            : 1
      /* boost di-snap begitu selisihnya tak terlihat; tanpa snap ini nilainya
         tidak pernah benar-benar diam sehingga engine tidak akan pernah idle */
      if (Math.abs(boostTo - boost.current) < 0.0004) {
        boost.current = boostTo
      } else {
        boost.current += (boostTo - boost.current) * (1 - Math.exp(-12 * dt))
        moving = true
      }

      // antisipasi: saat drag kartu-kartu belakang naik satu slot mengikuti jari;
      // saat kartu depan "masuk kantong" mereka lanjut naik proporsional dengan
      // seberapa dalam kartu itu sudah turun
      const frontV = fKey ? visuals.current.get(fKey) : undefined
      const dragProg =
        swipe.current === 'dragging' && frontV
          ? Math.min(1, Math.max(0, Math.abs(frontV.x.p) / (SWIPE_THRESHOLD * 1.2)))
          : 0
      const exitV = exiting ? visuals.current.get(exiting) : undefined
      const exitProg = exitV ? Math.min(1, Math.max(0, exitV.rise.p / EXIT_TUCK)) : 0

      for (let i = 0; i < len; i++) {
        const key = entryKey(o[i])
        let v = visuals.current.get(key)
        if (!v) {
          v = makeVisual(i)
          visuals.current.set(key, v)
        }

        const isExiting = key === exiting
        const isFront = key === fKey && !isExiting

        // ---- target ----
        let tSlot = i
        let tX = 0
        let tRise = 0
        let tOp = i > MAX_VISIBLE ? 0 : 1
        if (isExiting) {
          // turun ke dalam kantong dompet sambil memudar (tanpa terbang ke kiri)
          tRise = EXIT_TUCK
          tOp = 0
        } else if (swipe.current === 'dragging') {
          if (isFront) tX = dragX.current
          else tSlot = i - dragProg
        } else if (swipe.current === 'exiting') {
          tSlot = i - exitProg
        }

        // ---- spring per kartu: tempo unik & stabil tiap kartu; makin dalam slotnya
        // makin lembut pegasnya â€” tumpukan bergerak kaskade, settle-nya tetap tegas ----
        const depth = Math.min(Math.max(v.slot.p, 0), MAX_VISIBLE)
        const tempo = tempoOf(key)
        const kSlot = SPR_SLOT.k * tempo * Math.max(0.62, 1 - depth * 0.06)
        const dragging = swipe.current === 'dragging' && isFront
        const xCfg = dragging ? SPR_X_DRAG : SPR_X
        // kartu keluar memudar lebih cepat supaya tidak terlihat "menggantung"
        const opK = SPR_OPACITY.k * (isExiting ? EXIT_FADE : 1)

        const xStill = integrate(v.x, tX, xCfg.k * tempo, xCfg.z, dt, 0.05, 1.5)
        const slotStill = integrate(v.slot, tSlot, kSlot, SPR_SLOT.z, dt, 0.0015, 0.015)
        const riseStill = integrate(v.rise, tRise, SPR_RISE.k * tempo, SPR_RISE.z, dt, 0.05, 1.5)
        const opStill = integrate(v.opacity, tOp, opK, SPR_OPACITY.z, dt, 0.002, 0.02)
        if (!(xStill && slotStill && riseStill && opStill)) moving = true
        // ---- tulis ke DOM sekali per frame (React tidak boleh menyentuh properti
        //      ini â€” lihat catatan di blok render) ----
        const el = els.current.get(key)
        if (el) {
          const ty = -depth * SLOT_STEP + v.rise.p
          const s = (1 - depth * SLOT_SCALE) * (isFront ? boost.current : 1)
          const twist = isFront ? v.x.p * 0.02 : 0
          el.style.transform = `translate3d(${v.x.p.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${s.toFixed(3)}) rotate(${twist.toFixed(2)}deg)`
          el.style.opacity = Math.max(0, v.opacity.p).toFixed(3)
          /* z-index & filter hanya ditulis kalau nilainya BENAR-BENAR berubah.
             `filter` tidak bisa di-composite seperti transform â€” tiap perubahan
             memaksa kartu di-raster ulang â€” jadi shading slot di-kuantisasi ke
             langkah 0.05 (hanya 4 nilai untuk 4 slot). Bedanya tak terlihat,
             tapi memangkas puluhan raster per transisi deck. */
          const z = isExiting ? 60 : 50 - Math.round(v.slot.p * 10)
          if (el.dataset.deckZ !== String(z)) {
            el.dataset.deckZ = String(z)
            el.style.zIndex = String(z)
          }
          const shade = Math.round((1 - depth * 0.045) * 20) / 20
          if (el.dataset.deckShade !== String(shade)) {
            el.dataset.deckShade = String(shade)
            el.style.filter = `brightness(${shade})`
          }
        }
      }

      // kartu keluar sudah masuk kantong & hampir tak terlihat â†’ commit rotasi. Kartu
      // TIDAK hilang: diteleport ke bawah deck pada slot tujuan barunya, lalu spring
      // biasa menaikkannya ke belakang tumpukan â€” naik dari bawah, tanpa pop
      if (swipe.current === 'exiting' && exiting) {
        const ev = visuals.current.get(exiting)
        const nearlyHidden = ev ? ev.opacity.p < 0.06 : false
        if (ev && (ev.rise.p > EXIT_TUCK - 18 || nearlyHidden)) {
          const delta = pendingDelta.current
          pendingDelta.current = 0
          exitingKey.current = null
          swipe.current = 'idle'
          ev.x.p = 0
          ev.x.v = 0
          ev.slot.p = Math.min(len - 1, MAX_VISIBLE)
          ev.slot.v = 0
          ev.rise.p = ENTER_RISE
          ev.rise.v = 0
          ev.opacity.p = 0
          ev.opacity.v = 0
          if (delta) setRot((r) => r + delta)
          /* kartu ini baru diteleport ke bawah deck â†’ frame berikutnya WAJIB
             jalan supaya ia dianimasikan naik ke slot barunya */
          moving = true
        }
      }

      /* idle-stop: semua spring diam & tidak ada kartu yang sedang keluar â†’
         jangan jadwalkan frame lagi. Engine ini hidup di halaman yang sama
         dengan popup; kalau rAF-nya jalan terus tanpa henti, tiap frame ia
         menulis transform ke 4+ kartu (style recalc + re-raster) â€” beban yang
         terus menggerus frame budget animasi buka/tutup popup. Dinyalakan lagi
         lewat startEngine() dari tiap interaksi. */
      if (moving) rafRef.current = requestAnimationFrame(tick)
    }

    tickRef.current = tick

    /* frame pertama dijalankan SINKRON di dalam layout effect: keadaan awal
       spring (kartu tersembunyi di bawah deck) sudah tertulis sebelum paint
       pertama, jadi tidak ada kedipan "tumpukan kartu" di awal */
    tick(performance.now())
    return () => {
      cancelAnimationFrame(rafRef.current)
      /* WAJIB direset: kalau tidak, id frame lama yang sudah dibatalkan masih
         dianggap "loop sedang jalan" â€” di dev StrictMode (effect dipasang dua
         kali) startEngine() lalu menolak menyalakan engine dan deck membeku. */
      rafRef.current = 0
    }
  }, [])
  /* ===== gesture pointer ===== */
  const handleMove = useCallback((e: React.PointerEvent) => {
    const start = pressStart.current
    if (!start || activePointer.current !== e.pointerId) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (swipe.current === 'idle' && Math.abs(dx) > DRAG_START) {
      /* baru dianggap swipe kalau niatnya horizontal (bukan gulir vertikal).
         Tanpa cek ini, drag pelan yang agak miring membuat kartu "gemetar"
         antara mengikuti jari dan menggulir halaman. */
      if (Math.abs(dx) < Math.abs(dy) * DRAG_INTENT) return
      // mulai swipe â€” kunci pointer supaya drag tetap terlacak di luar kartu
      swipe.current = 'dragging'
      try {
        sceneRef.current?.setPointerCapture(e.pointerId)
      } catch {
        /* pointer sudah tidak aktif */
      }
    }
    if (swipe.current === 'dragging') {
      /* batasi geseran: lewat DRAG_MAX gerakan direm keras, jadi kartu depan
         tidak pernah keluar dari panelnya sendiri (mis. menutupi sidebar) */
      const over = Math.abs(dx) - DRAG_MAX
      dragX.current = over > 0 ? Math.sign(dx) * (DRAG_MAX + over * DRAG_RUBBER) : dx
      // lacak velocity jari (EMA) â€” dipakai untuk flick & momentum kartu keluar
      const now = performance.now()
      const ms = Math.max(1, now - flick.current.t)
      const inst = ((e.clientX - flick.current.x) / ms) * 1000
      flick.current.v = flick.current.v * 0.6 + inst * 0.4
      flick.current.x = e.clientX
      flick.current.t = now
      // target kartu berubah mengikuti jari â†’ pastikan engine hidup
      startEngine()
    }
  }, [startEngine])

  const handleDown = useCallback((e: React.PointerEvent) => {
    if (swipe.current === 'exiting') return
    keyboardNav.current = false
    pressStart.current = { x: e.clientX, y: e.clientY }
    activePointer.current = e.pointerId
    pressCard.current = true
    dragX.current = 0
    flick.current = { x: e.clientX, t: performance.now(), v: 0 }
    startEngine() // press = boost scale kartu depan turun ke 0.975
  }, [startEngine])

  const handleEnter = useCallback(() => {
    hoverCard.current = true
    startEngine() // hover = boost scale kartu depan naik ke 1.012
  }, [startEngine])

  const handleUp = useCallback(
    (e: React.PointerEvent) => {
      pressCard.current = false
      startEngine() // lepas jari = boost naik ke 1 + spring snap balik ke tengah
      const start = pressStart.current
      pressStart.current = null
      activePointer.current = null
      if (!start) return

      if (swipe.current === 'dragging') {
        swipe.current = 'idle'
        const dx = e.clientX - start.x
        const fv = flick.current.v
        dragX.current = 0
        // threshold jarak ATAU velocity â€” flick cepat tetap dianggap swipe
        if (dx <= -SWIPE_THRESHOLD || fv <= -FLICK_VELOCITY) step(1) // kartu depan pindah ke belakang
        else if (dx >= SWIPE_THRESHOLD || fv >= FLICK_VELOCITY) step(-1) // kartu belakang maju ke depan
        return
      }

      // tap â†’ buka overview, atau tambah dompet di kartu "+".
      // (Dulu di sini ada penjaga `[data-card-action]` untuk tombol Pemasukan/
      // Pengeluaran di muka kartu. Tombol itu sudah dihapus demi Single Entry
      // Point, jadi sekarang seluruh area kartu aman untuk tap.)
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y)
      if (moved > TAP_THRESHOLD) return

      const entry = orderRef.current[0]
      if (entry?.type === 'add') addWallet()
      else onOpen?.(selectionRef.current)
    },
    [addWallet, onOpen, startEngine, step],
  )

  const resetPointer = useCallback(() => {
    // swipe batal (pointer keluar/dibatalkan) â†’ kartu snap kembali ke tengah
    if (swipe.current === 'dragging') swipe.current = 'idle'
    dragX.current = 0
    flick.current.v = 0
    pressCard.current = false
    hoverCard.current = false
    pressStart.current = null
    activePointer.current = null
    startEngine() // hover/press berakhir â†’ boost & posisi kartu di-settle-kan
  }, [startEngine])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        keyboardNav.current = true
        step(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        keyboardNav.current = true
        step(1)
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        const entry = orderRef.current[0]
        if (entry?.type === 'add') addWallet()
        else onOpen?.(selectionRef.current)
      }
    },
    [addWallet, onOpen, step],
  )

  const activeEntry = order[0] ?? deck[0]
  const frontKey = entryKey(activeEntry)

  /* sinkronkan pilihan kartu depan ke ref â€” dipakai saat user tap / Enter */
  selectionRef.current =
    activeEntry.type === 'wallet'
      ? { type: 'wallet', wallet: activeEntry.wallet }
      : { type: 'all', total: totalBalance }

  // setelah rotasi lewat keyboard, fokus dipindah ke kartu depan yang baru
  useEffect(() => {
    if (keyboardNav.current) els.current.get(frontKey)?.focus({ preventScroll: true })
  }, [frontKey])

  // label untuk screen reader â€” diumumkan tiap kartu berganti (ikut tersensor
  // saat Global Eye aktif, supaya pembaca layar tidak membocorkan nominal)
  const srLabel =
    activeEntry.type === 'all'
      ? `Semua Dompet, total saldo ${money(totalBalance)}`
      : activeEntry.type === 'wallet'
        ? `Dompet ${activeEntry.wallet.name}, saldo ${money(activeEntry.wallet.balance)}`
        : 'Kartu tambah dompet baru'

  const cardAriaLabel =
    activeEntry.type === 'add'
      ? 'Tambah dompet baru, Enter untuk menambahkan'
      : `${srLabel}, Enter untuk buka ringkasan, panah kiri kanan untuk memutar kartu`
  /* ===== muka kartu: gradient vivid + aurora netral + kilau fisik + chip EMV =====
     CATATAN AUDIT: kartu dompet ini SENGAJA tidak punya tombol "Pemasukan /
     Pengeluaran" lagi. Dulu ada DUA pintu masuk (tombol sidebar + 2 tombol di
     kartu) yang bikin user ragu harus memencet yang mana. Sekarang satu pintu
     saja (tombol "+ Tambah Transaksi" di sidebar / FAB mobile), dan kartu ini
     murni jadi DISPLAY saldo + sarana swipe antar rekening. */
  const cardFace = ({
    entry,
    badge,
    name,
    sub,
    amount,
    peek = false,
  }: {
    entry: DeckEntry
    badge: ReactNode
    name: string
    sub: string
    /** nominal saldo (Rp) â€” satu-satunya angka di kartu */
    amount: number
    /**
     * true = kartu ini BUKAN kartu depan → hanya ±30px tepi atasnya yang
     * terlihat, jadi lapisan hiasan mahal (dua `blur-3xl`, kilau diagonal, sabuk
     * parang, garis highlight) dilewati. Hemat raster GPU di HP: sebelumnya
     * 4 kartu merender hiasan yang sama = 8 lingkaran blur besar hidup terus di
     * dashboard (keluhan "dashboard ngelag").
     */
    peek?: boolean
  }) => {
    const face = faceOf(entry, entry.type === 'wallet' ? themePrefs[entry.wallet.id] ?? null : null)
    const art = artOf(face.art)
    return (
      <div
        data-catetind-kartu-dompet
        data-wallet-id={entry.type === 'wallet' ? entry.wallet.id : 'semua-dompet'}
        className="relative h-full overflow-hidden rounded-[1.75rem] border border-cream/10 bg-forest text-cream shadow-sm"
      >
        {/* dasar gradient vivid khas dompet */}
        <div aria-hidden className={cn('absolute inset-0 bg-gradient-to-br', face.face)} />
        {/* CORAK BATIK per dompet - kawung/mendung/parang/rings sesuai tema,
            dipasang di SELURUH muka kartu (memudar dari kanan atas supaya nama
            & saldo tetap tajam). Karena tiap kartu di deck memakai pola yang
            sama-sama terdefinisi, corak ini muncul di kartu ke-1, ke-2, ke-3,
            dst. - bukan hanya kartu depan. */}
        <svg
          aria-hidden
          data-catetind-batik
          className="pointer-events-none absolute inset-0 h-full w-full [mask-image:radial-gradient(170%_150%_at_92%_-16%,black_22%,transparent_88%)]"
        >
          <rect width="100%" height="100%" fill={`url(#card-art-${art})`} />
        </svg>
        {/* SABUK PARANG di kaki kartu - motif yang sama untuk semua jenis
            dompet (bank, e-wallet, tunai), jadi tidak ada kartu yang polos.
            Kartu belakang (`peek`) tidak perlu: kakinya tertutup kartu depan. */}
        {!peek && (
          <svg
            aria-hidden
            data-catetind-batik
            className="pointer-events-none absolute inset-0 h-full w-full [mask-image:linear-gradient(to_top,black_0%,black_18%,transparent_50%)]"
          >
            <rect width="100%" height="100%" fill="url(#card-art-parang)" />
          </svg>
        )}
        {/* aurora + bayangan dalam: hanya kartu depan yang benar-benar terlihat
            utuh, jadi dua lingkaran `blur-3xl` ini pun hanya dirender di sana. */}
        {!peek && (
          <>
            <div
              aria-hidden
              className={cn('absolute -right-16 -top-24 h-64 w-64 rounded-full blur-3xl', face.glow)}
            />
            <div
              aria-hidden
              className="absolute -bottom-28 -left-12 h-64 w-64 rounded-full bg-soil/30 blur-3xl"
            />
            {/* kilau diagonal halus seperti kartu fisik */}
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-br from-cream/[0.13] via-cream/[0.03] to-transparent [mask-image:linear-gradient(135deg,black_0%,transparent_55%)]"
            />
            {/* garis highlight tipis di bibir atas kartu */}
            <div
              aria-hidden
              className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cream/40 to-transparent"
            />
          </>
        )}

        {/* TIGA blok isi â€” identitas (kiri atas) â†’ NOMINAL (tengah) â†’ baris bawah
            (chip EMV di kiri + brand mark di kanan) â€” DISEBAR rata vertikal
            dengan `justify-between`.
            Sebelumnya nominal di-`mt-auto` ke tepi bawah kartu, jadi ia jatuh
            persis di atas bibir kantong (`LIP_OVERLAP` = 18px) sementara paruh
            tengah kartu kosong: komposisinya berat ke bawah dan angkanya terlihat
            "terjatuh" (keluhan: "nominalnya jangan di bawah gitu"). Dengan sebar
            rata, angka saldo punya barisnya sendiri di tengah kartu dan tidak ada
            lagi satu paruh yang menganggur. */}
        <div className="relative flex h-full flex-col justify-between p-5 pb-7">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-forest shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)] ring-1 ring-cream/30',
                  face.swatch,
                )}
              >
                <WalletIcon className="size-4" strokeWidth={2.25} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{name}</p>
                <p className="truncate text-xs text-cream-muted">{sub}</p>
              </div>
            </div>
            {badge}
          </div>

          {/* NOMINAL â€” baris sendiri di TENGAH kartu (hasil sebar rata induk),
              bukan lagi ditempel ke tepi bawah. Satu-satunya angka di kartu;
              `leading-none` + token bersama `AMOUNT_XL` supaya tinggi barisnya
              sama di semua kartu deck ini.

              Label mikro "SALDO <nama dompet>" / "TOTAL SALDO" TETAP TIDAK
              dipakai (paket 77): nama dompet sudah tercetak di kepala kartu
              beberapa piksel di atasnya, jadi label itu cuma mengulang hal yang
              sama di SETIAP kartu. Angka tetap memakai DESIGN TOKEN bersama
              (`lib/typography.ts`) supaya tidak "beda rasa" dengan halaman
              Dompet & Akun.

              KOREKSI OPTIS ke atas (permintaan pemilik produk: angka nominal
              kartu "dibuat sedikit lebih ke atas"): sebar rata `justify-between`
              menaruh angka di TITIK TENGAH GEOMETRIS kartu, padahal bibir
              kantong menutupi LIP_OVERLAP = 18px di tepi bawah â€” bidang yang
              benar-benar TERLIHAT tingginya cuma `--card-h - 18px`, dan titik
              tengahnya Â±9px lebih tinggi. Tanpa koreksi, angka terbaca sedikit
              "turun" dari pusat pandangan. `-translate-y-2` (8px, dibulatkan
              dari 9px) menaikkannya ke pusat bidang yang terlihat. Dipakai
              `translate`, BUKAN margin: pembagian ruang tiga blok tetap utuh,
              jadi kepala kartu & baris bawah tidak ikut bergeser. */}
          <p className={cn(AMOUNT_XL, '-translate-y-2 leading-none')}>{money(amount)}</p>

          {/* BARIS BAWAH kartu â€” kiri: chip EMV + ikon contactless (detil benda
              fisik kartu); kanan: brand mark CatetInd (wordmark `cÉ™tet`, PUTIH).

              Mark-nya SENGAJA duduk di baris ini, bukan di pojok kanan-bawah
              kartu: `pb-7` di induk = 28px sedangkan bibir kantong menutupi
              LIP_OVERLAP = 18px, jadi apa pun yang dipasang LEBIH RENDAH dari
              baris ini pasti tertelan bibir (itulah sebabnya mark-nya tidak
              "terlalu bawah"). `items-center` + `ml-auto` menaruh tingginya
              sejajar dengan chip: cukup di kuadran kanan bawah untuk terbaca
              sebagai brand, tapi tidak jatuh ke tepi kartu. */}
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="relative h-7 w-9 shrink-0 overflow-hidden rounded-md bg-gradient-to-br from-brand via-brand to-daisy-deep shadow-[inset_0_1px_2px_rgba(255,255,255,0.45),0_2px_6px_rgba(0,0,0,0.3)]"
            >
              <span className="absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-soil/20" />
              <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-soil/20" />
              <span className="absolute left-1/2 top-1/2 h-3 w-4 -translate-x-1/2 -translate-y-1/2 rounded-[4px] border border-soil/25" />
            </span>
            <Wifi className="size-4 rotate-90 text-cream-muted" strokeWidth={2.25} aria-hidden />

            {/* BRAND MARK CatetInd â€” wordmark `cÉ™tet` PUTIH di ujung KANAN baris
                bawah SETIAP muka kartu: kartu agregat "Semua Dompet" maupun
                tiap dompet (BCA, GoPay, â€¦). Dulu hanya kartu agregat yang
                punya; yang di kartu dompet masih lambang jaringan bank di
                kanan ATAS, jadi satu kartu tetap satu logo di kanan bawah
                (keputusan pemilik produk: "semuanya").

                WARNANYA PUTIH (permintaan pemilik produk; sebelumnya emas
                `bg-daisy` `#ecd768`): bentuknya diambil dari ALPHA wordmark
                putih master `public/Dashboard-putih.png` (1779Ã-490 â€” bentuk &
                cakupan sama dengan `Dashboard.png`, hanya 2Ã- resolusi) lewat
                `mask-image`, lalu diisi token `cream` yang nilainya memang
                PUTIH RATA `#ffffff` (kelas putih bawaan Tailwind sengaja TIDAK
                dipakai â€” penjaga palet menandainya sebagai warna di luar
                palet). Jadi warnanya persis token, bukan hasil kira-kira
                filter, dan tidak ada elemen raster tambahan per kartu.
                Ukuran tetap sama seperti sebelumnya (`h-2.5` = 10px, rasio
                aset 1779Ã-490 â†’ lebar Â±36px). */}
            <span
              role="img"
              aria-label="CatetInd"
              className="ml-auto block h-2.5 aspect-[1779/490] bg-cream opacity-90 [mask-image:url(/Dashboard-putih.png)] [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain]"
            />
          </div>

        </div>
      </div>
    )
  }
  /* Badge jaringan kartu (VISA/DEBIT/E-WALLET) SENGAJA TIDAK ADA LAGI:
     permukaan kartu hanya memuat corak batik, nama dompet, dan saldo. */
  const addFace = (
    <div className="relative flex h-full flex-col items-center justify-center overflow-hidden rounded-[1.75rem] border-2 border-dashed border-forest/20 bg-cream p-6 text-center">
      <div
        aria-hidden
        className="absolute -right-10 -top-12 h-36 w-36 rounded-full bg-sage/60 blur-2xl"
      />
      <div
        aria-hidden
        className="absolute -bottom-14 -left-8 h-36 w-36 rounded-full bg-mint/20 blur-2xl"
      />
      <span className="relative flex size-12 items-center justify-center rounded-full bg-gradient-to-br from-mint to-mint-soft text-forest shadow-[0_10px_20px_-8px_rgba(145,187,158,0.7)] ring-4 ring-mint/15">
        <Plus className="size-5" strokeWidth={2.5} />
      </span>
      <p className="relative mt-3 text-sm font-medium text-forest">{HOME_WALLET_STACK_COPY.addTitle}</p>
      <p className="relative mt-1 text-xs text-forest-muted">{HOME_WALLET_STACK_COPY.addSubtitle}</p>
      {/* keadaan 0 dompet (58.7): kartu ini satu-satunya + kalimat jujur â€”
          dulu deck tetap menampilkan kartu agregat "Rp 0" di sebelahnya */}
      {wallets.length === 0 && (
        <p className="relative mt-2 max-w-[15rem] text-[12px] leading-relaxed text-forest-muted">
          {HOME_WALLET_STACK_COPY.emptyLine}
        </p>
      )}
    </div>
  )
  return (
    <>
    {/* inset horizontal = ruang napas di layar kecil; di lg inset-nya persis SLEEVE_X (14px)
        supaya tepi luar sleeve dompet lurus sejajar dengan tepi kolom (mis. kartu Transaksi Terakhir) */}
    <div className="px-4 sm:px-2 lg:px-3.5">
      <p className="sr-only" aria-live="polite">
        {srLabel}
      </p>

      {/* scene: tinggi fix = 1 kartu + ruang intipan tumpukan; tinggi kartu responsif
          lewat --card-h (mobile lebih pendek + kartu sengaja diperkecil supaya
          kolom Jatah Hari Ini / Tanaman dapat porsi visual lebih besar) */}
      {/* isolate: scene jadi stacking context sendiri â€” z-index internal kartu/lip
          (50â€“70) tidak bocor ke root & tidak menembus overlay global (AI Chat, dll.) */}
      <div
        ref={sceneRef}
        className="relative isolate select-none [touch-action:pan-y] [--card-h:176px] sm:[--card-h:192px] xl:[--card-h:218px]"
        style={{ height: `calc(${scenePad}px + var(--card-h, ${CARD_H}px))` }}
        onPointerMove={handleMove}
        onPointerDown={handleDown}
        onPointerUp={handleUp}
        onPointerEnter={handleEnter}
        onPointerLeave={resetPointer}
        onPointerCancel={resetPointer}
      >
        {/* CORAK BATIK - definisi motif dibuat SEKALI di sini, lalu dipakai
            setiap kartu lewat `url(#card-art-…)`. Empat motif punya bentuk
            asli batik (kawung bermahkota mlinjon, mega mendung berlapis,
            parang berpita ganda, rings ber-cecek emas) supaya kartu dompet
            terasa kain cap, bukan gradien polos. */}
        <svg aria-hidden data-catetind-batik className="pointer-events-none absolute size-0">
          <defs>
            <g id="card-art-kawung-unit">
              {[0, 90, 180, 270].map((angle) => (
                <g key={angle} transform={`rotate(${angle})`}>
                  <ellipse cx="0" cy="-18" rx="8.2" ry="13" />
                  <ellipse cx="0" cy="-18" rx="4.1" ry="7" />
                </g>
              ))}
              <circle cx="0" cy="0" r="1.5" fill="white" fillOpacity="0.4" stroke="none" />
            </g>
            <pattern id="card-art-kawung" width="62" height="62" patternUnits="userSpaceOnUse">
              <g fill="none" stroke="white" strokeOpacity="0.15" strokeWidth="1.15">
                {[
                  [31, 31],
                  [0, 0],
                  [62, 0],
                  [0, 62],
                  [62, 62],
                ].map(([x, y]) => (
                  <use key={`${x}-${y}`} href="#card-art-kawung-unit" x={x} y={y} />
                ))}
              </g>
            </pattern>

            <pattern id="card-art-mendung" width="90" height="44" patternUnits="userSpaceOnUse">
              <g fill="none" stroke="white" strokeLinecap="round">
                <path d="M0 36 Q11 12 22 36 Q33 12 44 36 Q55 12 66 36 Q77 12 90 36" strokeOpacity="0.16" strokeWidth="1.8" />
                <path d="M0 27 Q11 3 22 27 Q33 3 44 27 Q55 3 66 27 Q77 3 90 27" strokeOpacity="0.1" strokeWidth="1.5" />
                <path d="M0 18 Q11 -6 22 18 Q33 -6 44 18 Q55 -6 66 18 Q77 -6 90 18" strokeOpacity="0.07" strokeWidth="1.3" />
              </g>
            </pattern>

            <pattern
              id="card-art-parang"
              width="50"
              height="50"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <g fill="none" stroke="white" strokeOpacity="0.14" strokeWidth="1.8" strokeLinecap="round">
                <path d="M-25 13 Q-12.5 3 0 13 T25 13 T50 13" />
                <path d="M-25 33 Q-12.5 23 0 33 T25 33 T50 33" />
              </g>
              <g className="text-daisy" fill="currentColor" stroke="none" opacity="0.45">
                <path d="M12 20 16 26 12 32 8 26Z" />
                <path d="M37 40 41 46 37 52 33 46Z" />
              </g>
            </pattern>

            <pattern id="card-art-rings" width="150" height="150" patternUnits="userSpaceOnUse">
              <g fill="none" stroke="white" strokeWidth="1.6">
                <circle cx="150" cy="0" r="34" strokeOpacity="0.13" />
                <circle cx="150" cy="0" r="62" strokeOpacity="0.1" />
                <circle cx="150" cy="0" r="90" strokeOpacity="0.08" />
                <circle cx="150" cy="0" r="118" strokeOpacity="0.06" />
              </g>
              <g fill="white" fillOpacity="0.16" stroke="none">
                <circle cx="26" cy="112" r="1.1" />
                <circle cx="78" cy="48" r="1" />
              </g>
            </pattern>
          </defs>
        </svg>

        {/* glow ambient di belakang kartu â€” kesan lembut & hidup di atas kanvas cream */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 top-10">
          <div className="absolute inset-x-2 bottom-0 h-36 rounded-[50%] bg-mint/25 blur-2xl sm:blur-[70px]" />
          <div className="absolute left-4 top-4 h-28 w-40 rounded-[50%] bg-sage/80 blur-xl sm:blur-[60px]" />
        </div>

        {/* sleeve dompet: panel kulit forest di belakang tumpukan â€” kartu-kartu terlihat
            menyembul keluar dari kantongnya; jahitan dashed + bayangan dalam untuk kedalaman */}
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-[2.25rem] bg-gradient-to-b from-forest-soft via-forest to-evergreen-deep shadow-[0_2px_6px_rgba(0,0,0,0.25),0_24px_48px_-16px_rgba(0,0,0,0.5),0_48px_90px_-32px_rgba(0,0,0,0.45)] ring-1 ring-cream/10"
          style={{
            top: scenePad - SLEEVE_TOP,
            height: `calc(var(--card-h, ${CARD_H}px) + ${SLEEVE_TOP + SLEEVE_BOTTOM}px)`,
            left: -SLEEVE_X,
            right: -SLEEVE_X,
          }}
        >
          {/* tekstur kulit halus (polka dot timbul) */}
          <div className="absolute inset-0 rounded-[2.25rem] [background-image:radial-gradient(rgba(255,255,255,0.045)_1px,transparent_1.5px)] [background-size:9px_9px]" />
          {/* jahitan mengikuti bibir sleeve */}
          <div className="absolute inset-2.5 rounded-[1.9rem] border-2 border-dashed border-cream/[0.13]" />
          {/* bayangan dalam di mulut kantong â€” kesan kartu masuk ke dalam */}
          <div className="absolute inset-x-0 top-0 h-28 rounded-t-[2.25rem] bg-gradient-to-b from-soil/40 via-soil/15 to-transparent" />
          {/* highlight rim atas kulit */}
          <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cream/30 to-transparent" />
        </div>

        {/* SEMUA kartu dirender full-size menumpuk. transform / opacity / z-index /
            filter di bawah ini HANYA nilai awal per slot â€” setelah frame pertama,
            engine rAF yang memegang properti itu sepenuhnya. React sengaja tidak
            ikut menulisnya supaya re-render (mis. saat deck diputar) tidak pernah
            "menyentak" kartu yang sedang beranimasi â†’ tidak ada kedipan/blank. */}
        {order.map((entry, i) => {
          const key = entryKey(entry)
          const visual = ensureVisual(key, i)
          const isFront = i === 0
          const restDepth = Math.min(i, MAX_VISIBLE)
          const style: CSSProperties = {
            top: scenePad,
            height: `var(--card-h, ${CARD_H}px)`,
            transform: `translate3d(0, ${-restDepth * SLOT_STEP}px, 0) scale(${1 - restDepth * SLOT_SCALE})`,
            zIndex: 50 - Math.round(restDepth * 10),
            filter: `brightness(${1 - restDepth * 0.045})`,
            /* opacity IKUT nilai visual saat render: kartu yang memang belum
               "masuk" (mis. kartu yang baru diputar dari belakang) tidak sempat
               tercat penuh satu frame sebelum engine menuliskannya. Untuk kartu
               yang sudah settled nilainya 1, jadi tidak ada perubahan apa pun. */
            opacity: visual.opacity.p,
          }
          return (
            <div
              key={key}
              ref={(el) => {
                if (el) {
                  els.current.set(key, el)
                  /* Kartu yang baru ter-mount (ganti konteks Pribadi/Joint, dompet
                     baru) harus di-"deal" masuk dari bawah deck. Engine yang
                     sedang idle tidak akan menyadari kartu baru ini, jadi
                     dinyalakan di sini â€” sama seperti perilaku loop yang dulu
                     selalu jalan. */
                  startEngine()
                } else {
                  els.current.delete(key)
                }
              }}
              inert={!isFront}
              aria-hidden={!isFront || undefined}
              className={cn(
                'absolute inset-x-0',
                /* `will-change` HANYA di kartu depan: hanya dia yang benar-benar
                   bergerak (drag/keluar). Empat lapisan ber-will-change berarti
                   empat layer GPU permanen + dua blur besar masing-masing -
                   beban yang dibayar terus walau deck diam. */
                isFront
                  ? 'will-change-transform cursor-pointer rounded-[1.75rem] outline-none focus-visible:ring-2 focus-visible:ring-mint focus-visible:ring-offset-2 focus-visible:ring-offset-cream'
                  : 'pointer-events-none',
              )}
              style={style}
              {...(isFront
                ? {
                    role: 'button',
                    tabIndex: 0,
                    'aria-label': cardAriaLabel,
                    onKeyDown: handleKeyDown,
                  }
                : {})}
            >
              {entry.type === 'add'
                ? addFace
                : entry.type === 'all'
                  ? cardFace({
                      entry,
                      /* kanan ATAS kartu agregat sengaja KOSONG: ia bukan
                         rekening bank mana pun, jadi tidak ada badge jaringan di
                         situ. Brand mark-nya ada di kanan BAWAH â€” dan itu sudah
                         dipasang `cardFace` sendiri untuk SEMUA muka kartu,
                         jadi tidak lagi dikirim dari sini */
                      badge: null,
                      name: 'Semua Dompet',
                      /* tanpa nama pemilik: identitas user datang dari sesi,
                         bukan konstanta demo (perbaikan audit K4) */
                      sub: `${wallets.length} dompet aktif`,
                      amount: totalBalance,
                      peek: !isFront,
                    })
                  : cardFace({
                      entry,
                      /* permukaan kartu BERSIH (permintaan produk): tanpa kode
                         kartu, tanpa nomor rekening masking (•••• 1234), dan
                         tanpa badge jaringan. Yang tampil hanya corak batik,
                         identitas dompet, dan nominal saldo. */
                      badge: null,
                      name: entry.wallet.name,
                      sub: entry.wallet.holder,
                      amount: entry.wallet.balance,
                      peek: !isFront,
                    })}
            </div>
          )
        })}

        {/* bibir kantong (cover): menutupi tepi bawah kartu depan â€” ilusi kartu
            benar-benar dimasukkan ke dompet. z-70 supaya kartu yang di-swipe keluar
            meluncur di BELAKANG bibir, seperti ditarik dari kantong */}
        <div
          aria-hidden
          className="pointer-events-none absolute z-[70]"
          style={{
            top: `calc(${scenePad - LIP_OVERLAP}px + var(--card-h, ${CARD_H}px))`,
            height: LIP_OVERLAP + SLEEVE_BOTTOM,
            left: -SLEEVE_X,
            right: -SLEEVE_X,
          }}
        >
          {/* bayangan yang jatuh ke kartu tepat di atas bibir */}
          <div className="absolute inset-x-3 -top-4 h-4 bg-gradient-to-t from-soil/30 to-transparent" />
          {/* flap kulit */}
          <div className="absolute inset-0 rounded-b-[2.25rem] rounded-t-[0.85rem] bg-gradient-to-b from-forest-soft via-forest to-evergreen-deep shadow-[0_20px_40px_-14px_rgba(0,0,0,0.6)] ring-1 ring-cream/10">
            {/* tekstur kulit */}
            <div className="absolute inset-0 rounded-[inherit] [background-image:radial-gradient(rgba(255,255,255,0.045)_1px,transparent_1.5px)] [background-size:9px_9px]" />
            {/* rim atas bibir â€” tepi kulit yang menahan kartu */}
            <div className="absolute inset-x-5 top-0 h-[3px] rounded-full bg-gradient-to-r from-transparent via-cream/35 to-transparent" />
            {/* jahitan flap */}
            <div className="absolute inset-x-6 top-3.5 border-t-2 border-dashed border-cream/[0.13]" />
          </div>
        </div>
      </div>

      {/* dots + chevron â€” tap untuk lompat ke kartu tertentu (urutan tetap, deck berputar).
          Jarak besar dari scene: bibir dompet menjulur SLEEVE_BOTTOM px ke bawah kartu */}
      <div className="mt-12 flex items-center justify-center gap-3">
        <button
          type="button"
          aria-label="Kartu sebelumnya"
          onClick={() => step(-1)}
          className="flex size-8 items-center justify-center rounded-full border border-soil/12 bg-cream text-forest transition-colors hover:bg-sage"
        >
          <ChevronLeft className="size-4" />
        </button>

        <div className="flex items-center gap-1.5">
          {deck.map((entry) => {
            const key = entryKey(entry)
            const isActive = key === frontKey
            return entry.type === 'add' ? (
              <button
                key="add"
                type="button"
                aria-label="Tambah dompet"
                aria-current={isActive}
                onClick={() => (isActive ? addWallet() : goToKey(key))}
                className={cn(
                  'flex size-4 items-center justify-center rounded-full border border-dashed transition-colors',
                  isActive
                    ? 'border-forest text-forest'
                    : 'border-ink/20 text-forest-muted hover:border-forest/50 hover:text-forest-muted',
                )}
              >
                <Plus className="size-2.5" strokeWidth={2.5} />
              </button>
            ) : (
              <button
                key={key}
                type="button"
                aria-label={entry.type === 'all' ? 'Semua Dompet' : entry.wallet.name}
                aria-current={isActive}
                onClick={() => goToKey(key)}
                className={cn(
                  'h-1.5 rounded-full transition-all duration-300',
                  isActive ? 'w-5 bg-forest' : 'w-1.5 bg-ink/15 hover:bg-ink/30',
                )}
              />
            )
          })}
        </div>

        <button
          type="button"
          aria-label="Kartu berikutnya"
          onClick={() => step(1)}
          className="flex size-8 items-center justify-center rounded-full border border-soil/12 bg-cream text-forest transition-colors hover:bg-sage"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>

    {/* modal Tambah Dompet (audit "Add Wallet Bypass") â€” form kanon yang SAMA
        dengan /wallet; `cardIndex` = posisi dompet baru untuk resep warnanya */}
    <AddWalletSheet
      open={addOpen}
      onClose={() => setAddOpen(false)}
      onSave={handleAddWalletSave}
      cardIndex={allWalletCount}
      takenNames={homeWallets(snapshot, 'all').map((wallet) => wallet.name)}
    />
    </>
  )
})
