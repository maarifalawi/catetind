/**
 * scripts/qa/mobile-paint.mjs — P7 · Dashboard di HP: kartu dompet OPAK & cepat tampil (qa:paint).
 *
 * Latar (keluhan pemilik produk, 6 Des 2026):
 *   · "pas buka website selalu kaya gini kalo di mobile, padahal loadingnya udah
 *     selesai, tapi gambarnya dan elemennya belum muncul semua";
 *   · "dashboard juga seperti ini, ngelag" — dengan kartu dompet yang saling
 *     tembus pandang sehingga teks tiap kartu bertumpuk.
 *
 * Akar yang dijaga skrip ini:
 *   1. SEMUA kartu deck dulu lahir `opacity: 0` lalu memudar masuk bersamaan,
 *      jadi selama animasi kartu depan tembus pandang dan teks kartu belakang
 *      terbaca menimpanya. Sekarang kartu lahir settled (opacity 1) dan hanya
 *      kartu yang benar-benar berpindah slot yang dianimasikan.
 *   2. `recharts` (Arus Uang & Distribusi Pengeluaran) dulu ikut chunk halaman.
 *      Sekarang dimuat dinamis — halaman harus tetap tampil lebih dulu, dan
 *      grafiknya menyusul.
 *
 * Pakai: node scripts/qa/mobile-paint.mjs [--base=http://localhost:3000]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  COOKIE_NAME,
  createUser,
  grantTier,
  passwordSession,
  sessionCookieValue,
  deleteUserByEmail,
  chromiumPath,
  restService,
  record,
  results,
  log,
} from './harness.mjs'

const BASE = (process.argv.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:3000').slice(7)
const stamp = Date.now().toString(36)
const USER = { email: `qa.paint.${stamp}@catetind.test`, password: `Qa!${stamp}Pt1`, name: 'Uji Paint' }

const today = new Date().toISOString().slice(0, 10)

const auth = await createUser(USER)
await grantTier(auth.id, 'waras')

/* tiga dompet → deck berisi 5 kartu (agregat + 3 dompet + "tambah"), cukup untuk
   memunculkan tumpukan seperti di layar user */
const wallets = await restService('wallets', {
  method: 'POST',
  headers: { Prefer: 'return=minimal' },
  body: JSON.stringify([
    { user_id: auth.id, id: 'qa-paint-bca', name: 'QA BCA' },
    { user_id: auth.id, id: 'qa-paint-gopay', name: 'QA GoPay' },
    { user_id: auth.id, id: 'qa-paint-tunai', name: 'QA Tunai' },
  ]),
})
if (!wallets.ok) throw new Error(`seed wallets: ${wallets.status}`)

const rows = Array.from({ length: 6 }, (_, index) => ({
  user_id: auth.id,
  id: `qa-paint-${index}`,
  wallet_id: index % 3 === 0 ? 'qa-paint-bca' : index % 3 === 1 ? 'qa-paint-gopay' : 'qa-paint-tunai',
  type: index === 0 ? 'income' : 'expense',
  amount: 50_000 + index * 1_000,
  date: today,
  note: `catatan paint ${index}`,
  category: 'Makanan',
  client_tx_id: `qa-paint-tx-${index}`,
  ai_generated: false,
  time_label: `0${index}:15`,
  seq: 200_000 + index,
}))
const inserted = await restService('ledger_rows', {
  method: 'POST',
  headers: { Prefer: 'return=minimal' },
  body: JSON.stringify(rows),
})
if (!inserted.ok) throw new Error(`seed ledger: ${inserted.status}`)

const session = await passwordSession(USER)
const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'id-ID',
  timezoneId: 'Asia/Jakarta',
})
await context.addCookies([
  { name: COOKIE_NAME, value: sessionCookieValue(session), url: BASE, httpOnly: false, sameSite: 'Lax' },
])
const page = await context.newPage()
const pageErrors = []
page.on('pageerror', (err) => pageErrors.push(String(err).slice(0, 300)))

/** keadaan deck: opacity tiap elemen kartu (induk dari muka kartu) */
const readDeck = () =>
  page.evaluate(() => {
    const faces = Array.from(document.querySelectorAll('[data-catetind-kartu-dompet]'))
    return faces.map((face) => {
      const el = face.parentElement
      return {
        walletId: face.getAttribute('data-wallet-id'),
        opacity: el ? Number(getComputedStyle(el).opacity) : 0,
      }
    })
  })


try {
  const start = Date.now()
  await page.goto(`${BASE}/app`, { waitUntil: 'domcontentloaded' })

  /* ── 1. KARTU DOMPET OPAK & SUDAH TERISI ──────────────────────────────────
     Yang diukur bukan "halaman ter-load", tapi momen kartu dompet BENAR-BENAR
     siap dibaca: minimal dua kartu (agregat + satu dompet) dengan opacity 1. */
  let deck = []
  let readyMs = -1
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    deck = await readDeck()
    const opaque = deck.length >= 2 && deck.every((card) => card.opacity >= 0.99)
    if (opaque) {
      readyMs = Date.now() - start
      break
    }
    await page.waitForTimeout(100)
  }
  record(
    'dompet',
    'kartu dompet tampil opak (tidak tembus pandang) di HP',
    readyMs >= 0,
    readyMs >= 0 ? `${readyMs} ms · ${deck.length} kartu` : `kartu: ${JSON.stringify(deck)}`,
  )
  record(
    'dompet',
    'tidak ada kartu setengah transparan (penyebab teks bertumpuk)',
    deck.length > 0 && deck.every((card) => card.opacity >= 0.99),
    deck.map((card) => `${card.walletId}=${card.opacity}`).join(' · '),
  )
  record(
    'dompet',
    'kartu tampil < 8 detik (ambang kewajaran mesin uji)',
    readyMs >= 0 && readyMs < 8_000,
    `${readyMs} ms`,
  )

  /* animasi deck sempat berjalan setelah siap? pastikan tidak ada kartu yang
     kembali menjadi transparan sesudahnya */
  await page.waitForTimeout(900)
  const after = await readDeck()
  record(
    'dompet',
    'kartu TETAP opak setelah animasi (tidak ada fade yang menggantung)',
    after.length > 0 && after.every((card) => card.opacity >= 0.99),
    after.map((card) => `${card.walletId}=${card.opacity}`).join(' · '),
  )

  /* ── 2. GRAFIK DINAMIS TETAP SAMPAI ──────────────────────────────────────
     Bukti bahwa pemecahan chunk tidak mematikan kartu Arus Uang: `recharts`
     merender `.recharts-wrapper` setelah chunk-nya tiba. */
  const chartMounted = await page
    .locator('.recharts-wrapper')
    .first()
    .waitFor({ state: 'attached', timeout: 15_000 })
    .then(() => true)
    .catch(() => false)
  record('grafik', 'kartu Arus Uang (recharts, dimuat dinamis) tetap ter-render', chartMounted)

  /* ── 3. KONTEN UTAMA TIDAK MENUNGGU GRAFIK ───────────────────────────────
     Jatah Hari Ini & Transaksi Terakhir harus sudah tampil saat deck siap —
     bukan menunggu grafik datang. */
  const jatahVisible = await page.getByText('Jatah Hari Ini').first().isVisible()
  const transaksiVisible = await page.getByText('Transaksi Terakhir').first().isVisible()
  record('konten', 'kartu "Jatah Hari Ini" ikut tampil', jatahVisible)
  record('konten', 'kartu "Transaksi Terakhir" ikut tampil', transaksiVisible)

  /* ── 4. APP TIDAK LAGI MENUNGGU `/api/session` ────────────────────────────
     Id user sekarang datang bersama HTML (middleware → header → layout), jadi
     gerbang cakupan akun selesai tanpa round-trip itu. Buktinya: dengan
     `/api/session` DIMATIKAN, kartu dompet tetap muncul. Kalau regresi (id user
     diambil dari fetch lagi), halaman akan berhenti di layar krem kosong. */
  const blockedPage = await context.newPage()
  await blockedPage.route('**/api/session', (route) => route.abort())
  await blockedPage.goto(`${BASE}/app`, { waitUntil: 'domcontentloaded' })
  const deckWithoutSession = await blockedPage
    .locator('[data-catetind-kartu-dompet]')
    .first()
    .waitFor({ state: 'attached', timeout: 20_000 })
    .then(() => true)
    .catch(() => false)
  record(
    'gerbang-akun',
    'dashboard tampil walau `/api/session` diblokir (id user dari server)',
    deckWithoutSession,
  )
  await blockedPage.close()

  await page.screenshot({ path: path.resolve('qa-shots', 'mobile-dashboard.png'), fullPage: false })
  record('error', 'tidak ada pageerror selama pengukuran', pageErrors.length === 0, pageErrors.join(' | '))
} catch (error) {
  record('alur', 'skrip berjalan sampai selesai', false, String(error).slice(0, 500))
} finally {
  await browser.close()
  const removed = await deleteUserByEmail(USER.email)
  record('bersih-bersih', 'akun + data uji terhapus', removed)
}

const failed = results.filter((row) => !row.ok)
log(`\nRingkasan paint: ${results.length - failed.length}/${results.length} lulus · ${failed.length} gagal`)
fs.writeFileSync('qa-paint-report.json', JSON.stringify(results, null, 2))
if (failed.length) {
  log('\nGagal:')
  for (const row of failed) log(`  ✗ [${row.area}] ${row.name} — ${row.detail}`)
  process.exit(1)
}
