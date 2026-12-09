#!/usr/bin/env node
/* ── ISI DATA SATU AKUN (KONTEN/REVIEW), jalankan MANUAL, bukan CI ───────────
   Menulis data 2 bulan terakhir ke SATU akun: dompet, baris ledger, tagihan,
   celengan + setoran, investasi + riwayat harga, utang/piutang + cicilan, aset
   fisik, kantong bersama, notifikasi, kuota AI, dan konfigurasi uang.

   Kenapa lewat server (PostgREST + service role), bukan lewat layar app:
   app membaca SERVER sebagai sumber otoritatif saat login
   (`lib/money/store.ts` → `readRemoteMoney()`, `mergeWithRemote()`), jadi data
   yang ditulis di sini muncul di perangkat mana pun tanpa env demo dan tanpa
   satu pun jalur tulis baru di dalam aplikasi. Tidak ada kode app yang diubah
   dan tidak ada migrasi baru: yang ditulis hanya baris di tabel yang sudah ada.

   Aturan angka yang SAMA dengan app (bukan angka karangan yang melanggar kanon):
     · saldo dompet = `opening` + Σ efek baris ledger (`lib/money/ledger.ts`);
       tidak ada kolom saldo yang ditulis langsung;
     · transfer dua sisi wajib seimbang (`counter_wallet_id`), setoran celengan
       ditulis sebagai transfer SATU sisi (persis `contributeToFund()`);
     · pelunasan utang menulis baris `debt_payment` (uang benar-benar keluar),
       pelunasan piutang menulis `receivable_payment` (uang masuk);
     · setiap baris punya `client_tx_id` unik, jadi menjalankan ulang tidak
       menggandakan catatan.

   Jalankan:
     node scripts/supabase/isi-data-akun.mjs --email=al@gmail.com --dry-run
     node scripts/supabase/isi-data-akun.mjs --email=al@gmail.com --reset
     node scripts/supabase/isi-data-akun.mjs --email=al@gmail.com --verify

   Opsi:
     --email=<email>   akun tujuan (default: al@gmail.com)
     --bulan=<n>       jumlah BULAN PENUH sebelum bulan berjalan (default: 2)
     --reset           hapus baris domain akun ini lebih dulu (dompet TIDAK dihapus)
     --dry-run         cetak rencana + pemeriksaan angka, tidak menulis apa pun
     --verify          hanya baca balik + bandingkan dengan hitungan klien
     --hari-ini=<ISO>  jangkar "hari ini" (default: tanggal perangkat)
   ⚠️ Menulis ke project Supabase di `.env.local`.
   ────────────────────────────────────────────────────────────────────────── */

import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

/* ── 1. ARGUMEN ───────────────────────────────────────────────────────────── */

const argv = process.argv.slice(2)
const hasFlag = (name) => argv.includes(`--${name}`)
const option = (name, fallback) => {
  const hit = argv.find((arg) => arg.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3).trim() : fallback
}

const EMAIL = option('email', 'al@gmail.com').toLowerCase()
const NICKNAME = option('nama', 'Dika')
const FULL_MONTHS = Math.max(1, Math.min(6, Number(option('bulan', '2')) || 2))
const DRY_RUN = hasFlag('dry-run')
const RESET = hasFlag('reset')
const VERIFY_ONLY = hasFlag('verify')
const TODAY_ISO = option('hari-ini', '') || isoOf(new Date())
/** jam lokal sekarang (`HH:MM`) - dipakai memotong transaksi hari ini yang
 *  jamnya belum terjadi, supaya tidak ada catatan "jam 18:10" saat masih pagi */
const NOW_TIME = (() => {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
})()

if (!EMAIL.includes('@')) {
  console.error(`Email tidak sah: "${EMAIL}"`)
  process.exit(1)
}


/* ── 2. UTIL TANGGAL (LOKAL, bukan UTC) ───────────────────────────────────────
   Tanggal di ledger adalah `date` lokal user. Memakai `toISOString()` akan
   menggeser hari untuk WIB (UTC+7) pada jam 00:00-06:59, jadi semua tanggal di
   sini dibentuk dari komponen lokal seperti `lib/time.ts`. */

function isoOf(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function monthKeyOf(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`
}

/** jumlah hari dalam bulan `month` (1-12) */
function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate()
}

/** `2026-12-05` + `07:32` WIB → ISO timestamptz yang disimpan database */
function timestampOf(dateISO, time = '09:00') {
  return new Date(`${dateISO}T${time}:00+07:00`).toISOString()
}

/* ── 3. UUID DETERMINISTIK ────────────────────────────────────────────────────
   Tabel domain memakai primary key uuid yang dibuat database. Kalau script
   dijalankan dua kali, uuid acak akan MENGGANDAKAN baris (id baru, isi sama).
   Karena itu id diturunkan dari kunci yang stabil (email akun + nama baris),
   sehingga `upsert` benar-benar idempoten. Bentuknya tetap uuid sah (32 heks,
   versi 5) supaya kolom `uuid` menerimanya. */

function uuidOf(key) {
  const hex = createHash('sha1').update(key).digest('hex')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

/** id domain numerik dari uuid, SAMA dengan `numericIdFromUuid()` app */
function numericIdFromUuid(uuid) {
  return parseInt(uuid.replace(/[^0-9a-fA-F]/g, '').slice(0, 12), 16)
}

/* ── 4. ENV (pola skrip supabase lain) ────────────────────────────────────── */

async function readEnvFile() {
  const env = {}
  try {
    const text = await readFile('.env.local', 'utf8')
    for (const line of text.split(/\r?\n/)) {
      if (!line.includes('=') || line.trim().startsWith('#')) continue
      const i = line.indexOf('=')
      env[line.slice(0, i).trim()] = line.slice(i + 1).trim()
    }
  } catch {
    /* tanpa .env.local: pakai process.env */
  }
  return env
}

const envFile = await readEnvFile()
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || envFile.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || envFile.SUPABASE_SERVICE_ROLE_KEY

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('env kurang: butuh NEXT_PUBLIC_SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY (env atau .env.local)')
  process.exit(1)
}

const ADMIN_HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
}

/* ── 5. REST ──────────────────────────────────────────────────────────────── */

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: prefer ? { ...ADMIN_HEADERS, Prefer: prefer } : ADMIN_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} gagal (${res.status}): ${text}`)
  return text ? JSON.parse(text) : null
}

/** upsert bertahap supaya satu request tidak terlalu besar */
async function upsertRows(table, rows, onConflict, chunk = 200) {
  for (let i = 0; i < rows.length; i += chunk) {
    await rest(`${table}?on_conflict=${onConflict}`, {
      method: 'POST',
      body: rows.slice(i, i + chunk),
      prefer: 'resolution=merge-duplicates,return=minimal',
    })
  }
}

async function deleteRows(table, filter) {
  return rest(`${table}?${filter}`, { method: 'DELETE', prefer: 'return=minimal' })
}

/** cari user-id dari email lewat Admin API (PostgREST tidak bisa baca auth.users) */
async function findUserIdByEmail(target) {
  const perPage = 1000
  for (let page = 1; page <= 50; page += 1) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=${perPage}`, {
      headers: ADMIN_HEADERS,
    })
    if (!res.ok) throw new Error(`Admin API menolak daftar user (${res.status}): ${await res.text()}`)
    const body = await res.json()
    const list = Array.isArray(body) ? body : (body?.users ?? [])
    const hit = list.find((user) => (user?.email ?? '').toLowerCase() === target)
    if (hit?.id) return hit.id
    if (list.length < perPage) return null
  }
  return null
}

/* ── 6. DOMPET: 3 YANG SUDAH ADA DIPERTAHANKAN, SISANYA DITAMBAH ─────────────
   `opening` dompet yang sudah ada TIDAK diubah (itu uang yang benar-benar
   diinput pemilik akun). Dompet baru diberi `opening` kecil dan warna kartu dari
   palet kanon (`lib/wallets.ts`), bukan kelas warna karangan. */

const WALLET_SPECS = [
  { key: 'mandiri', name: 'Mandiri', sortIndex: 0, required: true },
  { key: 'jago', name: 'Jago', sortIndex: 1, required: true },
  { key: 'darurat', name: 'Dana Darurat', sortIndex: 2, required: true },
  {
    key: 'gopay',
    name: 'GoPay',
    sortIndex: 3,
    opening: 350_000,
    number: '•••• 2210',
    network: 'E-WALLET',
    kind: 'ewallet',
    type: 'E-Wallet',
    art: 'mendung',
    color: 'bg-gradient-to-r from-mint-soft to-mint',
    face: 'bg-gradient-to-br from-mint via-forest-soft to-evergreen-deeper',
    band: 'from-mint-soft via-cream to-mint-soft',
    faceClass: 'from-mint via-forest-soft to-evergreen-deeper',
    glow: 'bg-leaf/25',
  },
  {
    key: 'shopeepay',
    name: 'ShopeePay',
    sortIndex: 4,
    opening: 200_000,
    number: '•••• 3390',
    network: 'E-WALLET',
    kind: 'ewallet',
    type: 'E-Wallet',
    art: 'parang',
    color: 'bg-gradient-to-r from-evergreen-light to-forest',
    face: 'bg-gradient-to-br from-forest-soft via-forest to-evergreen-deeper',
    band: 'from-evergreen-light via-cream to-evergreen-light',
    faceClass: 'from-forest-soft via-forest to-evergreen-deeper',
    glow: 'bg-evergreen/25',
  },
  {
    key: 'tunai',
    name: 'Tunai',
    sortIndex: 5,
    opening: 150_000,
    number: 'Uang cash',
    network: 'TUNAI',
    kind: 'cash',
    type: 'Cash',
    art: 'kawung',
    color: 'bg-gradient-to-r from-olive-light to-hud-sage',
    face: 'bg-gradient-to-br from-hud-sage via-olive-deep to-soil',
    band: 'from-olive-light via-cream to-olive-light',
    faceClass: 'from-hud-sage via-olive-deep to-soil',
    glow: 'bg-olive/30',
  },
]

/**
 * Petakan dompet akun ke `key` cerita. Dompet yang sudah ada dicocokkan lewat
 * NAMA (case-insensitive) supaya id aslinya dipakai - baris ledger baru harus
 * menunjuk dompet yang benar-benar ada, bukan dompet kembar.
 */
function resolveWallets(existing, userId) {
  const byName = new Map()
  for (const wallet of existing) {
    if (wallet?.name) byName.set(wallet.name.trim().toLowerCase(), wallet)
  }

  const wallets = []
  const toCreate = []
  for (const spec of WALLET_SPECS) {
    const found = byName.get(spec.name.toLowerCase())
    if (found) {
      wallets.push({ ...spec, id: found.id, opening: Number(found.opening) || 0 })
      continue
    }
    if (spec.required) {
      throw new Error(
        `Dompet "${spec.name}" tidak ada di akun ini. Script ini mempertahankan dompet yang sudah ada; ` +
          'buat dompetnya dulu di app, atau sesuaikan WALLET_SPECS.',
      )
    }
    const id = `w-${uuidOf(`wallet-${EMAIL}-${spec.key}`)}`
    toCreate.push({
      user_id: userId,
      id,
      name: spec.name,
      holder: '',
      number: spec.number,
      network: spec.network,
      kind: spec.kind,
      type: spec.type,
      context: 'pribadi',
      opening: spec.opening,
      art: spec.art,
      color: spec.color,
      face: spec.face,
      band_class: spec.band,
      face_class: spec.faceClass,
      glow_class: spec.glow,
      sort_index: spec.sortIndex,
    })
    wallets.push({ ...spec, id, opening: spec.opening })
  }
  return { wallets, toCreate }
}

/* ── 7. CERITA DUA BULAN ──────────────────────────────────────────────────────
   Angka cerita (bukan angka acak): gaji 12,5 juta masuk Mandiri tanggal 1,
   side income freelance 3 kali, biaya hidup harian disebar, auto-save ke Jago,
   setoran 3 celengan, cicilan Kredivo 2 kali, dan satu piutang yang sebagian
   sudah diterima. Semua nominal bulat rupiah. */

const STORY = {
  gaji: 12_500_000,
  sideIncome: [
    { day: 18, time: '19:20', wallet: 'mandiri', amount: 1_750_000, note: 'Freelance desain logo' },
    { day: 20, time: '16:45', wallet: 'mandiri', amount: 2_250_000, note: 'Freelance landing page' },
    { day: 5, time: '11:15', wallet: 'mandiri', amount: 1_500_000, note: 'Freelance edit video' },
  ],
  fixedBills: [
    { day: 1, time: '08:10', wallet: 'mandiri', amount: 2_200_000, note: 'Kos Bulanan', category: 'Kos & Sewa' },
    { day: 5, time: '09:15', wallet: 'mandiri', amount: 320_000, note: 'Listrik & Air', category: 'Listrik' },
    { day: 8, time: '08:20', wallet: 'gopay', amount: 100_000, note: 'Paket Data Telkomsel', category: 'Pulsa & Paket Data' },
    { day: 10, time: '10:05', wallet: 'mandiri', amount: 385_000, note: 'IndiHome', category: 'Internet & Wi-Fi' },
    { day: 15, time: '21:10', wallet: 'gopay', amount: 54_000, note: 'Netflix', category: 'Streaming' },
    { day: 20, time: '22:05', wallet: 'gopay', amount: 54_990, note: 'Spotify Premium', category: 'Streaming' },
    { day: 20, time: '19:40', wallet: 'mandiri', amount: 1_000_000, note: 'Transfer Mamah', category: 'Keluarga' },
    { day: 12, time: '20:30', wallet: 'shopeepay', amount: 350_000, note: 'Belanja Shopee', category: 'Belanja Online' },
    { day: 16, time: '10:40', wallet: 'mandiri', amount: 150_000, note: 'Vitamin & obat', category: 'Suplemen & Vitamin' },
    { day: 22, time: '19:10', wallet: 'shopeepay', amount: 200_000, note: 'Nonton XXI', category: 'Bioskop' },
  ],
  transfers: [
    { day: 2, time: '08:45', from: 'mandiri', to: 'jago', amount: 2_500_000, note: 'Auto save ke Jago' },
    { day: 2, time: '09:10', from: 'mandiri', to: 'gopay', amount: 1_200_000, note: 'Top up GoPay' },
    { day: 3, time: '09:25', from: 'mandiri', to: 'shopeepay', amount: 600_000, note: 'Top up ShopeePay' },
    { day: 4, time: '18:30', from: 'mandiri', to: 'tunai', amount: 1_000_000, note: 'Tarik tunai ATM' },
  ],
  savings: [
    { day: 4, time: '09:50', wallet: 'jago', amount: 750_000, name: 'Liburan Jepang' },
    { day: 4, time: '09:52', wallet: 'jago', amount: 500_000, name: 'Laptop Baru' },
    { day: 4, time: '09:54', wallet: 'jago', amount: 600_000, name: 'Motor Listrik' },
  ],
  kredivo: { amount: 1_100_000, day: 5, time: '11:05' },
  friendDebt: { amount: 500_000, day: 25, time: '20:15', name: 'Dimas' },
  receivable: { amount: 700_000, day: 2, time: '13:20', name: 'Rian' },
}

const LUNCH_AMOUNTS = [28_500, 35_000, 42_000, 32_000, 38_500]
const LUNCH_NOTES = ['GoFood ayam geprek', 'GoFood nasi padang', 'GoFood mie gacoan', 'GoFood katsu', 'GoFood bakso']
const LUNCH_TIMES = ['12:05', '12:40', '13:10', '11:55']

const WARTEG_AMOUNTS = [55_000, 62_000, 58_000, 48_000]
const WARTEG_NOTES = ['Warteg Bahari', 'Nasi uduk Bu Tini', 'Pecel lele depan kantor', 'Makan siang food court']
const WARTEG_TIMES = ['13:05', '12:50', '13:25']

const COFFEE_AMOUNTS = [28_000, 32_000, 34_000, 30_000]
const COFFEE_NOTES = ['Kopi Kenangan', 'Janji Jiwa americano', 'Es kopi susu gula aren', 'Ngopi bareng anak kantor']
const COFFEE_TIMES = ['15:40', '16:05', '14:35', '17:10']

const RIDE_AMOUNTS = [20_000, 40_000, 55_000, 22_000, 32_000]
const RIDE_NOTES = ['Gojek ke kantor', 'KRL ke kantor', 'Gojek pulang lembur', 'Ojol ke stasiun', 'Grab ke mall']
const RIDE_TIMES = ['07:20', '07:35', '21:40', '18:10']
const RIDE_CATEGORIES = ['Ojek Online', 'Transportasi Umum', 'Ojek Online', 'Transportasi Umum', 'Ojek Online']

/** pilih isi kolam secara berputar tapi stabil (tidak acak, supaya hasilnya bisa diuji) */
function pick(pool, seed) {
  return pool[seed % pool.length]
}

/* ── 8. RENTANG BULAN ─────────────────────────────────────────────────────────
   `--bulan=2` berarti DUA bulan penuh sebelum bulan berjalan, plus bulan
   berjalan sampai hari ini. Contoh untuk 8 Des 2026: Oktober, November, dan
   1-8 Desember. Rentangnya dihitung dari `TODAY_ISO`, bukan dipatok, jadi
   menjalankan ulang bulan depan tetap menghasilkan "2 bulan terakhir". */

function buildMonths() {
  const [year, month, day] = TODAY_ISO.split('-').map(Number)
  const today = new Date(year, month - 1, day)
  const months = []
  for (let offset = FULL_MONTHS; offset >= 0; offset -= 1) {
    const cursor = new Date(today.getFullYear(), today.getMonth() - offset, 1)
    const cursorYear = cursor.getFullYear()
    const cursorMonth = cursor.getMonth() + 1
    const current = offset === 0
    months.push({
      key: monthKeyOf(cursorYear, cursorMonth),
      label: `${cursorYear}-${String(cursorMonth).padStart(2, '0')}`,
      year: cursorYear,
      month: cursorMonth,
      current,
      lastDay: current ? today.getDate() : daysInMonth(cursorYear, cursorMonth),
    })
  }
  return months
}

/* ── 9. BARIS CERITA ──────────────────────────────────────────────────────────
   Satu entri = satu baris ledger. `type` mengikuti bahasa app:
     income / expense / transfer (dua sisi) / saving (transfer satu sisi ke
     celengan) / debt_payment / receivable_payment.
   `seq` belum diisi di sini: nomor urut diberikan setelah diurutkan, supaya
   urutan "terbaru dulu" di Riwayat sama dengan yang dibaca user. */

function buildEntries(months, wallets) {
  const known = new Set(wallets.map((wallet) => wallet.key))
  const entries = []
  let counter = 0

  const add = (m, day, time, wallet, type, amount, note, category, counterWallet) => {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error(`nominal tidak sah pada "${note}": ${amount}`)
    }
    if (!known.has(wallet)) throw new Error(`dompet tidak dikenal pada "${note}": ${wallet}`)
    if (counterWallet && !known.has(counterWallet)) {
      throw new Error(`dompet lawan tidak dikenal pada "${note}": ${counterWallet}`)
    }
    /* tanggal yang belum terjadi di bulan berjalan tidak ditulis */
    if (day < 1 || day > m.lastDay) return
    /* hari ini: jam yang belum lewat juga tidak ditulis (lihat NOW_TIME) */
    if (m.current && day === m.lastDay && TODAY_ISO === isoOf(new Date()) && time > NOW_TIME) return
    counter += 1
    entries.push({
      order: counter,
      monthKey: m.key,
      dateISO: `${m.key}-${String(day).padStart(2, '0')}`,
      time,
      wallet,
      type,
      amount,
      note,
      category,
      ...(counterWallet ? { counterWallet } : {}),
    })
  }

  months.forEach((m, index) => {
    /* 1 · pemasukan */
    add(m, 1, '07:32', 'mandiri', 'income', STORY.gaji, 'Gaji Bulanan', 'Gaji')
    const side = pick(STORY.sideIncome, index)
    add(m, side.day, side.time, side.wallet, 'income', side.amount, side.note, 'Freelance / Proyek')

    /* 2 · tagihan + belanja tetap
       KHUSUS bulan berjalan: baris pembayaran tagihan SENGAJA tidak ditulis.
       Status "lunas" tagihan hidup di perangkat (`paidMonth`/`paidRowId`), BUKAN
       kolom server (`toBill()` di `lib/supabase/domain-mappers.ts`). Kalau baris
       bayarnya ditulis di server sementara stempel lunasnya tidak bisa ikut,
       halaman Tagihan akan bilang "telat" padahal Riwayat menunjukkan sudah
       dibayar. Untuk bulan berjalan keduanya dibiarkan konsisten: tagihan belum
       dibayar, dan belum ada baris kasnya. */
    if (!m.current) {
      for (const bill of STORY.fixedBills) {
        add(m, bill.day, bill.time, bill.wallet, 'expense', bill.amount, bill.note, bill.category)
      }
    }

    /* 3 · pindah dana (dua sisi, total kas tidak berubah) */
    for (const move of STORY.transfers) {
      add(m, move.day, move.time, move.from, 'transfer', move.amount, move.note, 'Transfer', move.to)
    }

    /* 4 · setoran celengan (transfer SATU sisi, persis `contributeToFund`) */
    for (const saving of STORY.savings) {
      add(m, saving.day, saving.time, saving.wallet, 'saving', saving.amount, `Setor ${saving.name}`, 'Tabungan')
    }

    /* 5 · cicilan Kredivo: bulan lalu lunas, bulan berjalan BELUM (jadi ada
       satu tagihan yang telat, seperti hidup nyata) */
    if (!m.current) {
      add(m, STORY.kredivo.day, STORY.kredivo.time, 'mandiri', 'debt_payment', STORY.kredivo.amount, 'Bayar Kredivo', 'Cicilan')
    }
    /* 6 · utang ke teman: dibayar sebagian di bulan kedua */
    if (index === 1) {
      add(m, STORY.friendDebt.day, STORY.friendDebt.time, 'mandiri', 'debt_payment', STORY.friendDebt.amount, `Bayar ${STORY.friendDebt.name}`, 'Cicilan')
    }
    /* 7 · piutang: diterima sebagian di bulan berjalan */
    if (m.current) {
      add(m, STORY.receivable.day, STORY.receivable.time, 'mandiri', 'receivable_payment', STORY.receivable.amount, `Terima dari ${STORY.receivable.name}`, 'Lainnya')
    }

    /* 8 · pengeluaran harian, disebar dari tanggal 2 sampai hari terakhir */
    for (let day = 2; day <= m.lastDay; day += 1) {
      const seed = day + index
      add(m, day, pick(LUNCH_TIMES, seed), 'mandiri', 'expense', pick(LUNCH_AMOUNTS, seed), pick(LUNCH_NOTES, seed), 'Delivery Makanan')
      if (day % 2 === 0) {
        add(m, day, pick(WARTEG_TIMES, seed), 'tunai', 'expense', pick(WARTEG_AMOUNTS, seed), pick(WARTEG_NOTES, seed), 'Makan di Luar')
      }
      if (day % 2 === 1) {
        add(m, day, pick(COFFEE_TIMES, seed), 'gopay', 'expense', pick(COFFEE_AMOUNTS, seed), pick(COFFEE_NOTES, seed), 'Kopi & Minuman')
      }
      if (day % 3 === 0) {
        add(m, day, pick(RIDE_TIMES, seed), 'gopay', 'expense', pick(RIDE_AMOUNTS, seed), pick(RIDE_NOTES, seed), pick(RIDE_CATEGORIES, seed))
      }
    }
  })

  entries.sort(
    (a, b) => a.dateISO.localeCompare(b.dateISO) || a.time.localeCompare(b.time) || a.order - b.order,
  )
  return entries.map((entry, index) => ({ ...entry, seq: index + 1 }))
}

/* ── 10. SIMULASI SALDO (PAGAR, BUKAN HIASAN) ────────────────────────────────
   Baris ditulis langsung ke database, jadi pemeriksaan "uang tidak boleh minus"
   milik app (`postExpense`/`walletFundsCheckById`) TIDAK berjalan. Supaya tidak
   ada dompet yang tampil minus (klaim yang mustahil di hidup nyata), seluruh
   baris disimulasikan berurutan memakai rumus yang sama dengan
   `walletDelta()`; satu saldo minus = script berhenti sebelum menulis apa pun. */

function simulateBalances(entries, wallets) {
  const balances = new Map(wallets.map((wallet) => [wallet.key, wallet.opening]))
  const names = new Map(wallets.map((wallet) => [wallet.key, wallet.name]))

  const move = (key, delta, entry) => {
    const next = (balances.get(key) ?? 0) + delta
    balances.set(key, next)
    if (next < 0) {
      throw new Error(
        `saldo ${names.get(key) ?? key} jadi minus (${next}) pada ${entry.dateISO} ${entry.time} "${entry.note}"`,
      )
    }
  }

  for (const entry of entries) {
    switch (entry.type) {
      case 'income':
      case 'receivable_payment':
        move(entry.wallet, entry.amount, entry)
        break
      case 'expense':
      case 'saving':
      case 'debt_payment':
        move(entry.wallet, -entry.amount, entry)
        break
      case 'transfer':
        move(entry.wallet, -entry.amount, entry)
        move(entry.counterWallet, entry.amount, entry)
        break
      default:
        throw new Error(`jenis baris tidak dikenal: ${entry.type}`)
    }
  }
  return balances
}

/** ringkasan per bulan: yang dibaca manusia saat `--dry-run` */
function summarizeEntries(entries) {
  const months = new Map()
  for (const entry of entries) {
    const bucket = months.get(entry.monthKey) ?? {
      monthKey: entry.monthKey,
      count: 0,
      income: 0,
      expense: 0,
      cicilan: 0,
      tabungan: 0,
      masukPiutang: 0,
    }
    bucket.count += 1
    if (entry.type === 'income') bucket.income += entry.amount
    if (entry.type === 'expense') bucket.expense += entry.amount
    if (entry.type === 'debt_payment') bucket.cicilan += entry.amount
    if (entry.type === 'saving') bucket.tabungan += entry.amount
    if (entry.type === 'receivable_payment') bucket.masukPiutang += entry.amount
    months.set(entry.monthKey, bucket)
  }
  return [...months.values()].sort((a, b) => a.monthKey.localeCompare(b.monthKey))
}

const rupiah = (value) => `Rp ${Math.round(value).toLocaleString('id-ID')}`

function printPlan({ months, wallets, entries, balances }) {
  console.log(`\nAkun       : ${EMAIL}`)
  console.log(`Rentang    : ${months[0].key} s.d. ${TODAY_ISO} (${FULL_MONTHS} bulan penuh + bulan berjalan)`)
  console.log(`Baris      : ${entries.length} transaksi, ${months.length} bulan\n`)

  console.log('RINGKASAN PER BULAN')
  for (const row of summarizeEntries(entries)) {
    console.log(
      `  ${row.monthKey}  ${String(row.count).padStart(3)} baris  ` +
        `masuk ${rupiah(row.income).padEnd(14)} keluar ${rupiah(row.expense).padEnd(14)} ` +
        `cicilan ${rupiah(row.cicilan).padEnd(13)} tabungan ${rupiah(row.tabungan)}`,
    )
  }

  console.log('\nDOMPET (opening → saldo akhir)')
  for (const wallet of wallets) {
    const opening = wallet.opening
    const closing = balances.get(wallet.key) ?? 0
    const sign = closing >= opening ? '+' : '-'
    console.log(
      `  ${wallet.name.padEnd(14)} ${rupiah(opening).padStart(14)} → ${rupiah(closing).padStart(14)}  (${sign}${rupiah(Math.abs(closing - opening))})`,
    )
  }
  const totalOpening = wallets.reduce((sum, wallet) => sum + wallet.opening, 0)
  const totalClosing = wallets.reduce((sum, wallet) => sum + (balances.get(wallet.key) ?? 0), 0)
  console.log(`  ${'TOTAL'.padEnd(14)} ${rupiah(totalOpening).padStart(14)} → ${rupiah(totalClosing).padStart(14)}`)

  const negative = [...balances.entries()].filter(([, value]) => value < 0)
  if (negative.length > 0) {
    console.log(`\n✗ ada saldo minus: ${negative.map(([key, value]) => `${key}=${value}`).join(', ')}`)
  } else {
    console.log('\n✓ tidak ada saldo minus di titik mana pun')
  }
}

/* ── 11. BENTUK BARIS DATABASE ───────────────────────────────────────────────
   Semua id deterministik (lihat `uuidOf`), semua nominal integer rupiah, dan
   `client_tx_id` unik per akun. Nama kolom mengikuti skema yang sudah ada
   (`supabase/migrations`), jadi tidak ada migrasi baru. */

/** awalan id yang unik per akun, supaya dua akun yang diisi script ini tidak
 *  bertabrakan di kolom `id` (kolomnya unik per user, tapi prefix membuatnya
 *  kebal kalau suatu saat diubah jadi unik global) */
const ID_PREFIX = `seed-${EMAIL.replace(/[^a-z0-9]+/g, '-')}`
const idOf = (kind, key) => `${ID_PREFIX}-${kind}-${key}`

const BILLS = [
  { name: 'Kos Bulanan', amount: 2_200_000, dueDay: 1, category: 'Tagihan', wallet: 'mandiri', remind: 3 },
  { name: 'Listrik & Air', amount: 320_000, dueDay: 5, category: 'Tagihan', wallet: 'mandiri', remind: 1 },
  { name: 'Paket Data Telkomsel', amount: 100_000, dueDay: 8, category: 'Tagihan', wallet: 'gopay', remind: 1 },
  { name: 'IndiHome', amount: 385_000, dueDay: 10, category: 'Tagihan', wallet: 'mandiri', remind: 2 },
  { name: 'Netflix', amount: 54_000, dueDay: 15, category: 'Hiburan', wallet: 'gopay', remind: 1 },
  { name: 'Spotify Premium', amount: 54_990, dueDay: 20, category: 'Hiburan', wallet: 'gopay', remind: 1 },
]

const GOALS = [
  { name: 'Liburan Jepang', target: 30_000_000, deadline: '2027-10-01', monthly: 750_000 },
  { name: 'Laptop Baru', target: 15_000_000, deadline: '2027-04-01', monthly: 500_000 },
  { name: 'Motor Listrik', target: 25_000_000, deadline: '2027-12-01', monthly: 600_000 },
]

const INVESTMENT_PLAN = [
  {
    name: 'Reksadana Pasar Uang',
    assetClass: 'mutual_fund',
    units: 3000,
    avgPrice: 1001,
    buys: [
      { index: 0, day: 12, units: 2000, price: 1000 },
      { index: 1, day: 14, units: 1000, price: 1003 },
    ],
    prices: [
      { index: 0, day: 30, price: 1000 },
      { index: 1, day: 29, price: 1002 },
      { index: 2, day: 7, price: 1005 },
    ],
  },
  {
    name: 'Saham BBCA',
    assetClass: 'stock',
    units: 100,
    avgPrice: 9250,
    buys: [{ index: 0, day: 10, units: 100, price: 9250 }],
    prices: [
      { index: 0, day: 31, price: 9300 },
      { index: 1, day: 28, price: 9450 },
      { index: 2, day: 7, price: 9500 },
    ],
  },
  {
    name: 'Emas Antam',
    assetClass: 'gold',
    units: 5,
    avgPrice: 1_450_000,
    buys: [{ index: 0, day: 20, units: 5, price: 1_450_000 }],
    prices: [
      { index: 0, day: 31, price: 1_470_000 },
      { index: 1, day: 30, price: 1_500_000 },
      { index: 2, day: 7, price: 1_520_000 },
    ],
  },
]

const DEBT_PLAN = [
  {
    key: 'kredivo',
    direction: 'owed_by_me',
    type: 'platform',
    counterparty: 'Kredivo',
    provider: 'Kredivo',
    principal: 6_600_000,
    monthlyInstallment: 1_100_000,
    tenor: 6,
    interest: 2.95,
    payments: [
      { index: 0, day: 5, amount: 1_100_000, kind: 'debt' },
      { index: 1, day: 5, amount: 1_100_000, kind: 'debt' },
    ],
  },
  {
    key: 'dimas',
    direction: 'owed_by_me',
    type: 'personal',
    counterparty: 'Dimas',
    principal: 2_000_000,
    monthlyInstallment: 0,
    payments: [{ index: 1, day: 25, amount: 500_000, kind: 'debt' }],
  },
  {
    key: 'rian',
    direction: 'owed_to_me',
    type: 'personal',
    counterparty: 'Rian',
    principal: 1_500_000,
    monthlyInstallment: 0,
    payments: [{ index: 2, day: 2, amount: 700_000, kind: 'receivable' }],
  },
]

const PHYSICAL_ASSETS = [
  { name: 'MacBook Pro M4', category: 'lainnya', purchasePrice: 28_000_000, currentValue: 24_000_000, acquiredAt: '2025-11-15', note: 'Buat kerja & freelance' },
  { name: 'Honda Vario 160', category: 'kendaraan', purchasePrice: 24_000_000, currentValue: 19_000_000, acquiredAt: '2023-06-10', note: 'Motor harian' },
  { name: 'iPhone 15 Pro', category: 'lainnya', purchasePrice: 13_000_000, currentValue: 10_000_000, acquiredAt: '2024-02-20', note: 'HP utama' },
]

function buildRows({ userId, wallets, entries, months }) {
  const walletIdOf = (key) => {
    const wallet = wallets.find((item) => item.key === key)
    if (!wallet) throw new Error(`dompet "${key}" tidak ada di rencana`)
    return wallet.id
  }
  const pad = (day) => String(day).padStart(2, '0')
  const firstMonth = months[0]

  /* ── baris ledger ─────────────────────────────────────────────────────────
     `saving` ditulis sebagai `transfer` SATU sisi (tanpa counter wallet), persis
     `ledgerTypeOf()` di `lib/money/store.ts`. Kalau ditulis `income`, saldo naik
     padahal uangnya pindah ke celengan. */
  const ledgerRows = entries.map((entry) => {
    const rowId = idOf('tx', String(entry.seq).padStart(4, '0'))
    return {
      user_id: userId,
      id: rowId,
      wallet_id: walletIdOf(entry.wallet),
      type: entry.type === 'saving' ? 'transfer' : entry.type,
      amount: entry.amount,
      date: entry.dateISO,
      note: entry.note,
      category: entry.category,
      counter_wallet_id: entry.counterWallet ? walletIdOf(entry.counterWallet) : null,
      client_tx_id: rowId,
      ai_generated: false,
      time_label: entry.time,
      seq: entry.seq,
    }
  })

  /* ── tagihan rutin ────────────────────────────────────────────────────────
     Status "lunas" TIDAK disimpan di tabel `bills` (skema tidak punya kolomnya,
     lihat `toBill()`), jadi tagihan bulan berjalan tampil belum dibayar. Itu
     memang keadaan yang benar untuk tanggal 8 Desember: sebagian belum jatuh
     tempo, dan satu sudah lewat. */
  const billRows = BILLS.map((bill) => ({
    user_id: userId,
    id: uuidOf(`bill-${EMAIL}-${bill.name}`),
    name: bill.name,
    amount: bill.amount,
    due_day: bill.dueDay,
    category: bill.category,
    wallet_id: walletIdOf(bill.wallet),
    active: true,
    remind_days: bill.remind,
  }))

  /* ── celengan + setoran ───────────────────────────────────────────────────
     `current` TIDAK ditulis: ia turunan Σ setoran (view `goal_savings` dan
     `netSavedById()` di `lib/supabase/funds-remote.ts`). Satu setoran tiap bulan
     untuk tiap celengan. */
  const goalRows = GOALS.map((goal) => ({
    user_id: userId,
    id: uuidOf(`goal-${EMAIL}-${goal.name}`),
    name: goal.name,
    target: goal.target,
    due_date: goal.deadline,
    emoji: null,
    category: null,
    status: 'active',
    created_at: timestampOf(`${firstMonth.key}-01`, '07:00'),
  }))

  const contributionRows = []
  for (const goal of GOALS) {
    const goalId = uuidOf(`goal-${EMAIL}-${goal.name}`)
    for (const m of months) {
      const dateISO = `${m.key}-04`
      const rowId = uuidOf(`contrib-${EMAIL}-${goal.name}-${m.key}`)
      contributionRows.push({
        id: rowId,
        user_id: userId,
        goal_id: goalId,
        amount: goal.monthly,
        contributed_at: dateISO,
        wallet_id: walletIdOf('jago'),
        client_tx_id: rowId,
        created_at: timestampOf(dateISO, '09:50'),
      })
    }
  }

  /* ── investasi + riwayat harga ────────────────────────────────────────────
     Nilai aset = `units` x harga terakhir dari baris `kind='price'` (view
     `investment_values`). `created_at` harga diisi jam sebenarnya: "Terakhir
     diperbarui" di halaman Kekayaan membaca kolom itu, bukan `date`. */
  const investmentRows = INVESTMENT_PLAN.map((plan) => ({
    user_id: userId,
    id: uuidOf(`inv-${EMAIL}-${plan.name}`),
    name: plan.name,
    asset_class: plan.assetClass,
    platform: null,
    units: plan.units,
    avg_price: plan.avgPrice,
    created_at: timestampOf(`${firstMonth.key}-05`, '08:00'),
  }))

  const assetTxRows = []
  for (const plan of INVESTMENT_PLAN) {
    const investmentId = uuidOf(`inv-${EMAIL}-${plan.name}`)
    const addTx = (kind, slot, note, time, extra) => {
      const m = months[slot.index]
      if (!m || slot.day > m.lastDay) return
      const dateISO = `${m.key}-${pad(slot.day)}`
      const rowId = uuidOf(`asset-${kind}-${EMAIL}-${plan.name}-${dateISO}`)
      assetTxRows.push({
        id: rowId,
        user_id: userId,
        investment_id: investmentId,
        kind,
        units: slot.units ?? plan.units,
        price: slot.price,
        amount: Math.round((slot.units ?? plan.units) * slot.price),
        date: dateISO,
        note,
        client_tx_id: rowId,
        created_at: timestampOf(dateISO, time),
        ...extra,
      })
    }
    for (const buy of plan.buys) addTx('buy', buy, '', '10:30')
    for (const price of plan.prices) addTx('price', price, 'Koreksi harga manual', '20:15')
  }

  return {
    ledgerRows,
    billRows,
    goalRows,
    contributionRows,
    investmentRows,
    assetTxRows,
    walletIdOf,
  }
}

/* ── 12. KEKAYAAN, KANTONG BERSAMA, LONCENG, KUOTA, PENGATURAN ────────────── */

const JOINT_TRANSACTIONS = [
  { index: 0, day: 3, time: '18:20', description: 'Belanja bulanan Indomaret', amount: 285_000, category: 'Belanja Dapur' },
  { index: 0, day: 7, time: '19:40', description: 'Makan bareng', amount: 180_000, category: 'Makan di Luar' },
  { index: 0, day: 12, time: '20:10', description: 'Galon & gas', amount: 95_000, category: 'Belanja Dapur' },
  { index: 0, day: 19, time: '21:05', description: 'Nonton bareng', amount: 150_000, category: 'Bioskop' },
  { index: 0, day: 26, time: '18:45', description: 'Belanja sayur & buah', amount: 165_000, category: 'Belanja Dapur' },
  { index: 1, day: 2, time: '19:15', description: 'Belanja bulanan', amount: 320_000, category: 'Belanja Dapur' },
  { index: 1, day: 9, time: '20:30', description: 'Makan malam bareng', amount: 210_000, category: 'Makan di Luar' },
  { index: 1, day: 16, time: '18:05', description: 'Sabun & alat kebersihan', amount: 78_000, category: 'Perawatan Rumah' },
  { index: 1, day: 23, time: '21:20', description: 'Top up gas & galon', amount: 110_000, category: 'Belanja Dapur' },
  { index: 2, day: 3, time: '19:30', description: 'Belanja bulanan', amount: 295_000, category: 'Belanja Dapur' },
  { index: 2, day: 6, time: '20:15', description: 'Makan bareng', amount: 175_000, category: 'Makan di Luar' },
]

const NOTIFICATION_PLAN = [
  { index: 0, day: 1, time: '08:05', kind: 'bill', title: 'Tagihan baru dibuat', body: 'Kos Bulanan', href: '/bills', read: true },
  { index: 0, day: 4, time: '10:10', kind: 'fund', title: 'Setoran celengan tercatat', body: 'Liburan Jepang', href: '/budget', read: true },
  { index: 0, day: 5, time: '09:20', kind: 'bill-due', title: 'Tagihan jatuh tempo hari ini', body: 'Listrik & Air', href: '/bills', read: true },
  { index: 0, day: 20, time: '19:45', kind: 'budget', title: 'Budget kategori hampir habis', body: 'Kopi tinggal 18%', href: '/budget', read: true },
  { index: 1, day: 5, time: '09:20', kind: 'bill-due', title: 'Tagihan jatuh tempo hari ini', body: 'Listrik & Air', href: '/bills', read: true },
  { index: 1, day: 14, time: '20:05', kind: 'fund', title: 'Setoran celengan tercatat', body: 'Laptop Baru', href: '/budget', read: true },
  { index: 1, day: 25, time: '20:20', kind: 'settle', title: 'Dompet Bersama sudah settle', body: 'Dimas', href: '/wealth', read: true },
  { index: 2, day: 5, time: '11:20', kind: 'income', title: 'Pemasukan tercatat', body: 'Freelance edit video', href: '/history', read: false },
  { index: 2, day: 6, time: '19:35', kind: 'joint', title: 'Catatan baru di Dompet Bersama', body: 'Makan bareng', href: '/joint', read: false },
]

const AI_USAGE_PLAN = [
  { activity: 'categorize', calls: [120, 260, 90] },
  { activity: 'chat', calls: [30, 64, 18] },
  { activity: 'ocr', calls: [12, 24, 6] },
  { activity: 'voice', calls: [18, 30, 9] },
  { activity: 'appreciation', calls: [1, 2, 0] },
  { activity: 'recap', calls: [4, 4, 1] },
]

function buildExtras({ userId, months, walletIdOf, wallets }) {
  const pad = (day) => String(day).padStart(2, '0')
  const firstMonth = months[0]
  const lastMonth = months[months.length - 1]

  /* ── utang / piutang + cicilan ─────────────────────────────────────────────
     `remaining` tidak ditulis: view `debt_balances` menghitung
     `principal - Σ debt_payments`, sama seperti aturan skema. */
  const debtRows = DEBT_PLAN.map((debt) => ({
    id: uuidOf(`debt-${EMAIL}-${debt.key}`),
    user_id: userId,
    direction: debt.direction,
    type: debt.type,
    counterparty: debt.counterparty,
    provider: debt.provider ?? null,
    principal: debt.principal,
    monthly_installment: debt.monthlyInstallment,
    tenor: debt.tenor ?? null,
    interest: debt.interest ?? null,
    due_date: debt.monthlyInstallment > 0 ? `${lastMonth.key}-05` : null,
    status: 'active',
    created_at: timestampOf(`${firstMonth.key}-02`, '09:00'),
  }))

  const paymentRows = []
  for (const debt of DEBT_PLAN) {
    for (const pay of debt.payments) {
      const m = months[pay.index]
      if (!m || pay.day > m.lastDay) continue
      const dateISO = `${m.key}-${pad(pay.day)}`
      const rowId = uuidOf(`pay-${EMAIL}-${debt.key}-${dateISO}-${pay.amount}`)
      paymentRows.push({
        id: rowId,
        user_id: userId,
        debt_id: uuidOf(`debt-${EMAIL}-${debt.key}`),
        amount: pay.amount,
        paid_at: dateISO,
        wallet_id: walletIdOf('mandiri'),
        kind: pay.kind,
        cash_moved: pay.amount,
        change_amount: 0,
        client_tx_id: rowId,
        created_at: timestampOf(dateISO, '11:10'),
      })
    }
  }

  /* ── aset fisik ──────────────────────────────────────────────────────────── */
  const physicalRows = PHYSICAL_ASSETS.map((asset) => ({
    id: uuidOf(`physical-${EMAIL}-${asset.name}`),
    user_id: userId,
    name: asset.name,
    category: asset.category,
    purchase_price: asset.purchasePrice,
    current_value: asset.currentValue,
    acquired_at: asset.acquiredAt,
    note: asset.note,
  }))

  /* ── kantong bersama ───────────────────────────────────────────────────────
     Satu anggota (pemilik akun). Split `equal` dengan peserta tunggal tetap sah
     secara skema; menambah anggota kedua butuh akun kedua yang benar-benar ada
     (`joint_members.user_id` menunjuk `auth.users`), jadi tidak dikarang. */
  const jointWalletId = uuidOf(`joint-${EMAIL}-kas-bareng`)
  const jointWalletRow = {
    id: jointWalletId,
    name: 'Kas Bareng Rumah',
    owner_id: userId,
    created_at: timestampOf(`${firstMonth.key}-01`, '08:00'),
  }
  const jointMemberRow = {
    joint_wallet_id: jointWalletId,
    user_id: userId,
    role: 'owner',
    joined_at: timestampOf(`${firstMonth.key}-01`, '08:00'),
  }
  const jointTxRows = []
  for (const tx of JOINT_TRANSACTIONS) {
    const m = months[tx.index]
    if (!m || tx.day > m.lastDay) continue
    const dateISO = `${m.key}-${pad(tx.day)}`
    const rowId = uuidOf(`joint-tx-${EMAIL}-${dateISO}-${tx.amount}`)
    jointTxRows.push({
      id: rowId,
      joint_wallet_id: jointWalletId,
      user_id: userId,
      paid_by_user_id: userId,
      description: tx.description,
      amount: tx.amount,
      category: tx.category,
      date: dateISO,
      time_label: tx.time,
      split_type: 'equal',
      split_percents: null,
      split_amounts: null,
      bearer_id: null,
      is_private: false,
      private_for_user: null,
      is_settlement: false,
      month_key: m.key,
      client_tx_id: rowId,
      created_at: timestampOf(dateISO, tx.time),
    })
  }

  /* ── lonceng ─────────────────────────────────────────────────────────────── */
  const notificationRows = NOTIFICATION_PLAN.map((note) => {
    const m = months[note.index] ?? lastMonth
    const dateISO = `${m.key}-${pad(Math.min(note.day, m.lastDay))}`
    return {
      id: uuidOf(`notif-${EMAIL}-${note.index}-${note.day}-${note.kind}`),
      user_id: userId,
      kind: note.kind,
      title: note.title,
      body: note.body,
      href: note.href,
      is_read: note.read,
      created_at: timestampOf(dateISO, note.time),
    }
  })

  /* ── kuota AI (meter per bulan) ──────────────────────────────────────────── */
  const aiUsageRows = []
  months.forEach((m, index) => {
    for (const item of AI_USAGE_PLAN) {
      const calls = item.calls[index] ?? 0
      if (calls <= 0) continue
      aiUsageRows.push({
        user_id: userId,
        month_key: m.key,
        activity: item.activity,
        calls_used: calls,
        addon_tokens_remaining: 0,
        purchased_tokens: 0,
        updated_at: timestampOf(`${m.key}-${pad(Math.min(28, m.lastDay))}`, '21:00'),
      })
    }
  })

  /* ── konfigurasi uang, budget, target bulanan ──────────────────────────────
     Bentuknya PERSIS yang dibaca parser app (`parseUserMoneySettings`,
     `readBudgets`, `readSavedTarget`): versi + `updatedAt`, bukan angka telanjang.
     `updatedAt` = sekarang supaya nilai server menang atas nilai lama di
     perangkat (last-write-wins di `hydrateMoneySettingsFromServer`). */
  const now = Date.now()
  const money = {
    version: 1,
    monthlyIncome: STORY.gaji,
    totalInstallments: 1_100_000,
    paydayDate: 1,
    dashboardPeriod: 'calendar',
    enabledContexts: ['pribadi'],
    purged: false,
    updatedAt: now,
  }

  const onboarding = {
    situations: ['first-jobber'],
    modules: [],
    dashboardPeriod: 'calendar',
    paydayDate: 1,
    monthlyIncome: STORY.gaji,
    /* saldo dompet di payload onboarding = SALDO AWAL yang diisi saat onboarding,
       bukan saldo akhir dua bulan kemudian. Nilai ini dipakai pemulih dompet
       (`OnboardingWalletRepair`) kalau cache perangkat hilang. */
    wallet: {
      name: 'Mandiri',
      balance: Math.max(0, Math.round(wallets.find((wallet) => wallet.key === 'mandiri')?.opening ?? 0)),
    },
    firstTransaction: null,
    reminderEnabled: true,
    completedAt: timestampOf(`${firstMonth.key}-01`, '07:00'),
  }

  const budgets = {
    version: 1,
    updatedAt: now,
    budgets: [
      { id: 1, category: 'Makanan', icon: '🍜', limit: 2_000_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 2, category: 'Transportasi', icon: '🚗', limit: 500_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 3, category: 'Kopi', icon: '☕', limit: 500_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 4, category: 'Belanja', icon: '🛍️', limit: 500_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 5, category: 'Hiburan', icon: '🎮', limit: 400_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 6, category: 'Tagihan', icon: '🧾', limit: 3_500_000, spent: 0, period: 'monthly', scope: 'pribadi' },
      { id: 7, category: 'Kesehatan', icon: '💊', limit: 400_000, spent: 0, period: 'monthly', scope: 'pribadi' },
    ],
  }

  const tripFundId = numericIdFromUuid(uuidOf(`goal-${EMAIL}-Liburan Jepang`))
  const history = {}
  for (const m of months) history[m.key] = { amount: 2_000_000, fundId: tripFundId }
  const monthlyTargets = { month: lastMonth.key, amount: 2_000_000, fundId: tripFundId, history }

  return {
    debtRows,
    paymentRows,
    physicalRows,
    jointWalletRow,
    jointMemberRow,
    jointTxRows,
    notificationRows,
    aiUsageRows,
    settingsRow: {
      user_id: userId,
      masked: false,
      onboarding,
      monthly_targets: monthlyTargets,
      privacy: {},
      money,
      budgets,
      updated_at: new Date().toISOString(),
    },
    profileRow: {
      user_id: userId,
      nickname: NICKNAME,
      updated_at: new Date().toISOString(),
    },
  }
}

/* ── 13. HAPUS DATA DOMAIN (DOMPET TIDAK DISENTUH) ───────────────────────────
   `--reset` membersihkan baris yang dibuat script ini, bukan dompet: `opening`
   dompet adalah uang yang benar-benar diinput pemilik akun, jadi menghapusnya
   berarti mengubah saldo nyata. Urutannya dari anak ke induk supaya kunci asing
   tidak menghalangi. */

async function resetDomainRows(userId) {
  await deleteRows('notifications', `user_id=eq.${userId}`)
  await deleteRows('ai_usage', `user_id=eq.${userId}`)
  await deleteRows('joint_transactions', `user_id=eq.${userId}`)
  await deleteRows('joint_members', `user_id=eq.${userId}`)
  await deleteRows('joint_wallets', `owner_id=eq.${userId}`)
  await deleteRows('goal_contributions', `user_id=eq.${userId}`)
  await deleteRows('goals', `user_id=eq.${userId}`)
  await deleteRows('debt_payments', `user_id=eq.${userId}`)
  await deleteRows('debts', `user_id=eq.${userId}`)
  await deleteRows('asset_transactions', `user_id=eq.${userId}`)
  await deleteRows('investments', `user_id=eq.${userId}`)
  await deleteRows('physical_assets', `user_id=eq.${userId}`)
  await deleteRows('bills', `user_id=eq.${userId}`)
  await deleteRows('ledger_rows', `user_id=eq.${userId}`)
}

/* ── 15. VERIFIKASI: BACA BALIK SERVER DAN BANDINGKAN DENGAN HITUNGAN KLIEN ──
   Yang dibuktikan di sini bukan "insert tidak error", tapi tiga hal yang dipakai
   layar: (1) saldo view server sama dengan `opening + Σ baris` versi klien,
   (2) angka per bulan masuk akal, (3) turunan kekayaan (celengan, utang, nilai
   aset, net worth) benar-benar terbentuk dari baris yang ditulis. */

function clientBalance(rows, walletId, opening) {
  let total = opening
  for (const row of rows) {
    if (row.wallet_id === walletId) {
      const amount = Number(row.amount)
      const signed =
        row.type === 'income' ||
        row.type === 'receivable_payment' ||
        row.type === 'saving_withdraw' ||
        row.type === 'balance_adjustment' ||
        row.type === 'change'
      total += signed ? amount : -amount
    }
    if (row.counter_wallet_id === walletId) total += Math.abs(Number(row.amount))
  }
  return total
}

async function verify(userId) {
  const [ledger, balances, goalRows, debtRows, investmentRows, netWorth] = await Promise.all([
    rest(`ledger_rows?select=wallet_id,type,amount,date,counter_wallet_id&user_id=eq.${userId}&order=date.asc`),
    rest(`wallet_balances?select=wallet_id,name,opening,balance&user_id=eq.${userId}&order=name.asc`),
    rest(`goal_savings?select=goal_id,name,target,saved&user_id=eq.${userId}&order=name.asc`),
    rest(`debt_balances?select=debt_id,direction,principal,remaining,status&user_id=eq.${userId}`),
    rest(`investment_values?select=investment_id,name,units,value&user_id=eq.${userId}&order=name.asc`),
    rest(`user_net_worth?select=cash,assets,receivables,debts,net_worth&user_id=eq.${userId}`),
  ])

  const rows = ledger ?? []
  console.log(`\nLEDGER: ${rows.length} baris`)
  const byMonth = new Map()
  for (const row of rows) {
    const month = String(row.date).slice(0, 7)
    const bucket = byMonth.get(month) ?? { income: 0, expense: 0, cicilan: 0, tabungan: 0 }
    const amount = Number(row.amount)
    if (row.type === 'income') bucket.income += amount
    if (row.type === 'expense') bucket.expense += amount
    if (row.type === 'debt_payment') bucket.cicilan += amount
    /* setoran celengan = transfer satu sisi berkategori Tabungan */
    if (row.type === 'transfer' && !row.counter_wallet_id) bucket.tabungan += amount
    byMonth.set(month, bucket)
  }
  for (const [month, bucket] of [...byMonth.entries()].sort()) {
    console.log(
      `  ${month}  masuk ${rupiah(bucket.income).padEnd(14)} keluar ${rupiah(bucket.expense).padEnd(14)} ` +
        `cicilan ${rupiah(bucket.cicilan).padEnd(13)} tabungan ${rupiah(bucket.tabungan)}`,
    )
  }

  console.log('\nSALDO DOMPET (server vs hitungan klien)')
  let mismatch = 0
  for (const wallet of balances ?? []) {
    const server = Math.round(Number(wallet.balance))
    const client = clientBalance(rows, wallet.wallet_id, Math.round(Number(wallet.opening)))
    const same = server === client
    if (!same) mismatch += 1
    console.log(
      `  ${String(wallet.name).padEnd(14)} ${rupiah(server).padStart(14)}  ${same ? 'cocok' : `BEDA (klien ${rupiah(client)})`}`,
    )
  }

  console.log('\nCELENGAN (goal_savings)')
  for (const goal of goalRows ?? []) {
    const saved = Number(goal.saved)
    const target = Number(goal.target)
    const pct = target > 0 ? Math.round((saved / target) * 100) : 0
    console.log(`  ${String(goal.name).padEnd(18)} ${rupiah(saved).padStart(13)} / ${rupiah(target).padStart(13)} (${pct}%)`)
  }

  console.log('\nUTANG / PIUTANG (debt_balances)')
  for (const debt of debtRows ?? []) {
    console.log(
      `  ${debt.direction === 'owed_to_me' ? 'piutang' : 'utang  '} ${String(debt.debt_id).slice(0, 8)}  ` +
        `pokok ${rupiah(Number(debt.principal)).padStart(13)} sisa ${rupiah(Number(debt.remaining)).padStart(13)}`,
    )
  }

  console.log('\nINVESTASI (investment_values)')
  for (const asset of investmentRows ?? []) {
    console.log(`  ${String(asset.name).padEnd(22)} ${rupiah(Number(asset.value)).padStart(14)}`)
  }

  const worth = (netWorth ?? [])[0]
  if (worth) {
    console.log('\nNET WORTH (user_net_worth)')
    console.log(
      `  kas ${rupiah(Number(worth.cash))} + aset ${rupiah(Number(worth.assets))} + piutang ${rupiah(Number(worth.receivables))} ` +
        `- utang ${rupiah(Number(worth.debts))} = ${rupiah(Number(worth.net_worth))}`,
    )
  }

  /* hitungan jumlah baris domain lain, supaya "semua halaman terisi" bisa dicek */
  const counts = {}
  for (const table of ['wallets', 'bills', 'goals', 'goal_contributions', 'debts', 'debt_payments', 'investments', 'asset_transactions', 'physical_assets', 'joint_wallets', 'joint_transactions', 'notifications', 'ai_usage']) {
    const column = table === 'joint_wallets' ? 'owner_id' : 'user_id'
    const select = table === 'ai_usage' ? 'month_key' : 'id'
    const found = await rest(`${table}?select=${select}&${column}=eq.${userId}&limit=1000`)
    counts[table] = (found ?? []).length
  }
  console.log('\nJUMLAH BARIS PER TABEL')
  console.log(
    Object.entries(counts)
      .map(([table, count]) => `${table}=${count}`)
      .join('  '),
  )

  if (mismatch > 0) {
    console.log(`\n✗ ${mismatch} dompet berbeda antara server dan klien. Jangan dipakai sebelum dibetulkan.`)
    return false
  }
  console.log('\n✓ saldo server = opening + Σ baris untuk SEMUA dompet')
  return true
}


/* ── 14. TULIS ─────────────────────────────────────────────────────────────── */

async function writeAll({ walletRows, rows, extras }) {
  const steps = [
    ['profiles', [extras.profileRow], 'user_id'],
    ['user_settings', [extras.settingsRow], 'user_id'],
    ['wallets', walletRows, 'user_id,id'],
    ['ledger_rows', rows.ledgerRows, 'user_id,id'],
    ['bills', rows.billRows, 'id'],
    ['goals', rows.goalRows, 'id'],
    ['goal_contributions', rows.contributionRows, 'id'],
    ['investments', rows.investmentRows, 'id'],
    ['asset_transactions', rows.assetTxRows, 'id'],
    ['debts', extras.debtRows, 'id'],
    ['debt_payments', extras.paymentRows, 'id'],
    ['physical_assets', extras.physicalRows, 'id'],
    ['joint_wallets', [extras.jointWalletRow], 'id'],
    ['joint_members', [extras.jointMemberRow], 'joint_wallet_id,user_id'],
    ['joint_transactions', extras.jointTxRows, 'id'],
    ['notifications', extras.notificationRows, 'id'],
    ['ai_usage', extras.aiUsageRows, 'user_id,month_key,activity'],
  ]

  for (const [table, tableRows, onConflict] of steps) {
    if (!tableRows || tableRows.length === 0) continue
    await upsertRows(table, tableRows, onConflict)
    console.log(`  ✓ ${table.padEnd(20)} ${tableRows.length} baris`)
  }
}

/* ── 16. JALAN ─────────────────────────────────────────────────────────────── */

async function printCurrentState(userId) {
  const tables = [
    'wallets',
    'ledger_rows',
    'bills',
    'goals',
    'debts',
    'investments',
    'physical_assets',
    'joint_wallets',
    'notifications',
    'ai_usage',
  ]
  const parts = []
  for (const table of tables) {
    const column = table === 'joint_wallets' ? 'owner_id' : 'user_id'
    /* `ai_usage` tidak punya kolom `id` (kunci primernya gabungan), jadi
       penghitungnya memakai kolom yang memang ada. */
    const select = table === 'ai_usage' ? 'month_key' : 'id'
    const found = await rest(`${table}?select=${select}&${column}=eq.${userId}&limit=1000`)
    parts.push(`${table}=${(found ?? []).length}`)
  }
  console.log(`Data sekarang: ${parts.join('  ')}`)
}

async function main() {
  console.log(`Project : ${SUPABASE_URL}`)
  console.log(`Akun    : ${EMAIL}`)
  if (DRY_RUN) console.log('MODE    : DRY-RUN (tidak menulis apa pun)')
  if (RESET) console.log('MODE    : RESET (baris domain dihapus dulu, dompet tetap)')

  const userId = await findUserIdByEmail(EMAIL)
  if (!userId) {
    console.error(
      `✗ Akun ${EMAIL} tidak ditemukan. Buat dulu: node scripts/supabase/tambah-akun.mjs ${EMAIL} sultan`,
    )
    process.exit(1)
  }
  console.log(`user_id : ${userId}`)

  if (VERIFY_ONLY) {
    const ok = await verify(userId)
    process.exit(ok ? 0 : 1)
  }

  await printCurrentState(userId)

  /* dompet yang sudah ada dipakai apa adanya (id + opening), sisanya ditambah */
  const existing = await rest(`wallets?select=*&user_id=eq.${userId}&order=sort_index.asc`)
  const { wallets, toCreate } = resolveWallets(existing ?? [], userId)
  const months = buildMonths()
  const entries = buildEntries(months, wallets)
  const balances = simulateBalances(entries, wallets)
  printPlan({ months, wallets, entries, balances })

  const rows = buildRows({ userId, wallets, entries, months })
  const extras = buildExtras({ userId, months, walletIdOf: rows.walletIdOf, wallets })

  const existingLedger = await rest(`ledger_rows?select=id&user_id=eq.${userId}&limit=1`)
  const hasRows = (existingLedger ?? []).length > 0

  if (DRY_RUN) {
    console.log(
      `\nAkan menulis: ${rows.ledgerRows.length} baris ledger, ${rows.billRows.length} tagihan, ` +
        `${rows.goalRows.length} celengan + ${rows.contributionRows.length} setoran, ` +
        `${rows.investmentRows.length} investasi + ${rows.assetTxRows.length} riwayat aset, ` +
        `${extras.debtRows.length} utang/piutang + ${extras.paymentRows.length} cicilan, ` +
        `${extras.physicalRows.length} aset fisik, ${extras.jointTxRows.length} catatan bersama, ` +
        `${extras.notificationRows.length} notifikasi, ${extras.aiUsageRows.length} baris kuota AI.`,
    )
    if (toCreate.length > 0) console.log(`Dompet baru: ${toCreate.map((wallet) => wallet.name).join(', ')}`)
    if (hasRows) console.log('Akun ini SUDAH punya baris ledger. Saat menulis, pakai --reset.')
    console.log('\nTidak ada yang ditulis (dry-run).')
    return
  }

  if (hasRows && !RESET) {
    console.error('\n✗ Akun ini sudah punya baris ledger. Jalankan dengan --reset kalau memang mau diganti.')
    process.exit(1)
  }

  if (RESET) {
    console.log('\nMenghapus baris domain lama (dompet tidak disentuh)...')
    await resetDomainRows(userId)
  }

  console.log('\nMenulis...')
  await writeAll({ walletRows: toCreate, rows, extras })

  console.log('\nVerifikasi (baca balik dari server)...')
  const ok = await verify(userId)
  console.log(
    `\nSelesai. Buka app, login ${EMAIL}, lalu hard refresh sekali (Ctrl+Shift+R) karena ` +
      'cache per akun memakai stale-while-revalidate.',
  )
  if (!ok) process.exit(1)
}

main().catch((error) => {
  console.error(`\n✗ ${error?.message ?? error}`)
  process.exit(1)
})
