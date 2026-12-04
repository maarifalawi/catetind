/**
 * scripts/qa/tx-sheet-fit.mjs — UJI TATA LETAK SHEET TRANSAKSI SAAT KEYBOARD
 *
 * Memeriksa tiga hal yang dilaporkan pemilik produk (4 Des 2026):
 *   1. sheet tidak lagi "tenggelam" di balik keyboard / terpotong tepi layar;
 *   2. baris tombol (📸 / Catat / 🎤) SELALU terlihat penuh — tidak kepotong;
 *   3. saat nominal difokuskan, form memakai mode RAPAT (kategori & dompet
 *      sebaris, catatan ditutup) sehingga semuanya muat satu layar.
 *
 * Keyboard asli tidak ada di Chromium headless, tapi dua hal yang menentukan
 * bisa diukur persis: (a) mode rapat dipicu oleh FOKUS, bukan oleh keyboard;
 * (b) menyusutkan viewport 375x420 menirukan ruang yang tersisa setelah keyboard
 * naik — kandang visual viewport harus mengikuti dan tombol tetap terlihat.
 *
 * Pakai: node scripts/qa/tx-sheet-fit.mjs [--base=http://localhost:3000]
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
  record,
  results,
  log,
} from './harness.mjs'

const BASE = (process.argv.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:3000').slice(7)
const SHOTS = path.resolve('qa-shots')
fs.mkdirSync(SHOTS, { recursive: true })
const stamp = Date.now().toString(36)
const USER = { email: `qa.fit.${stamp}@catetind.test`, password: `Qa!${stamp}Ft9`, name: 'Uji Fit' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const auth = await createUser(USER)
await grantTier(auth.id, 'waras')
const session = await passwordSession(USER)

const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
const context = await browser.newContext({
  viewport: { width: 375, height: 667 },
  locale: 'id-ID',
  timezoneId: 'Asia/Jakarta',
  isMobile: true,
  hasTouch: true,
})
await context.addCookies([
  { name: COOKIE_NAME, value: sessionCookieValue(session), url: BASE, httpOnly: false, sameSite: 'Lax' },
])
const page = await context.newPage()
page.on('pageerror', (err) => log(`  pageerror: ${String(err).slice(0, 200)}`))

/** potret geometri sheet: semua angka dibulatkan, koordinat dalam CSS px */
const probe = () =>
  page.evaluate(() => {
    const r = (el) => {
      if (!el) return null
      const b = el.getBoundingClientRect()
      return {
        top: Math.round(b.top),
        bottom: Math.round(b.bottom),
        left: Math.round(b.left),
        right: Math.round(b.right),
        h: Math.round(b.height),
      }
    }
    const sheet = document.querySelector('[data-catetind-sheet="true"]')
    const footer = document.querySelector('[data-catetind-sheet-footer]')
    const body = document.querySelector('[data-catetind-sheet-body]')
    const pickers = sheet ? [...sheet.querySelectorAll('[aria-haspopup="dialog"]')] : []
    const catat = sheet
      ? [...sheet.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('Catat'))
      : null
    return {
      viewport: {
        height: Math.round(window.visualViewport?.height ?? window.innerHeight),
        layout: Math.round(window.innerHeight),
      },
      sheets: document.querySelectorAll('[data-catetind-sheet="true"]').length,
      sheet: r(sheet),
      footer: r(footer),
      body: body
        ? { ...r(body), scrollH: Math.round(body.scrollHeight), clientH: Math.round(body.clientHeight) }
        : null,
      catat: r(catat),
      pickers: pickers.map(r),
      gridCols: pickers[0] ? getComputedStyle(pickers[0].parentElement.parentElement).gridTemplateColumns : null,
      noteCount: sheet ? sheet.querySelectorAll('input[aria-label="Catatan transaksi (opsional)"]').length : -1,
      amountFocused: Boolean(sheet && sheet.contains(document.activeElement)),
      engineDensity: sheet?.querySelector('[data-tx-density]')?.getAttribute('data-tx-density') ?? null,
      engineFocused: sheet?.querySelector('[data-tx-amount-focused]')?.getAttribute('data-tx-amount-focused') ?? null,
      activeLabel: document.activeElement?.getAttribute('aria-label') ?? null,
      hasCage: Boolean(document.querySelector('[data-catetind-sheet-cage]')),
      scrollW: Math.round(document.documentElement.scrollWidth),
      innerW: Math.round(window.innerWidth),
    }
  })

async function openSheet() {
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Escape').catch(() => {})
    await wait(250)
  }
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole('button', { name: 'Catat transaksi' }).first().click()
    await wait(700)
    const open = await page.evaluate(() =>
      [...document.querySelectorAll('[role="dialog"]')].some(
        (el) => el.querySelector('input[aria-label="Nominal transaksi"]') && el.getBoundingClientRect().height > 120,
      ),
    )
    if (open) return true
  }
  return false
}


try {
  /* onboarding singkat: satu dompet + satu transaksi supaya /app punya data */
  await page.goto(`${BASE}/app/onboarding`, { waitUntil: 'networkidle' })
  await page.getByRole('group', { name: 'Situasi hidup' }).getByRole('button').first().click()
  await page.getByRole('button', { name: /^Lanjut/ }).click()
  await page.locator('button[aria-pressed]').first().click()
  await page.getByLabel(/^Saldo /).fill('5000000')
  await page.getByRole('button', { name: /^Lanjut/ }).click()
  await page.locator('input[aria-label="Nominal transaksi pertama"]:visible').first().fill('25000')
  await page.getByRole('button', { name: /Catat Pertama/ }).click()
  await wait(1500)
  await page.getByRole('button', { name: /Masuk ke Dashboard/ }).click()
  await page.waitForURL('**/app', { timeout: 30_000 })
  await wait(1200)

  record('sheet', 'sheet Catat Transaksi terbuka', await openSheet())
  await wait(500)
  const compact = await probe()
  log(`  compact: ${JSON.stringify(compact)}`)
  await page.screenshot({ path: path.join(SHOTS, 'tx-sheet-compact.png') })

  record('kandang', 'sheet dibungkus kandang visual viewport', compact.hasCage)
  record(
    'kandang',
    'dasar sheet tidak melewati ruang terlihat',
    compact.sheet.bottom <= compact.viewport.height + 1,
    `${compact.sheet.bottom} ≤ ${compact.viewport.height}`,
  )
  record('rapat', 'nominal ter-fokus → mode rapat aktif (catatan ditutup)', compact.noteCount === 0 && compact.amountFocused)
  record(
    'rapat',
    'kategori & dompet duduk SEBARIS',
    compact.pickers.length === 2 && Math.abs(compact.pickers[0].top - compact.pickers[1].top) <= 6,
    JSON.stringify(compact.pickers),
  )
  record(
    'tombol',
    'tombol Catat terlihat penuh (tidak kepotong)',
    Boolean(compact.catat) && compact.catat.top >= 0 && compact.catat.bottom <= compact.viewport.height + 1,
    JSON.stringify(compact.catat),
  )
  record(
    'tombol',
    'baris tombol menempel di dasar sheet',
    Boolean(compact.footer) &&
      compact.footer.bottom <= compact.sheet.bottom &&
      compact.footer.bottom >= compact.sheet.bottom - 20,
    JSON.stringify(compact.footer),
  )
  record('layar', 'tidak ada overflow horizontal', compact.scrollW <= compact.innerW + 1, `${compact.scrollW} ≤ ${compact.innerW}`)

  /* keyboard TURUN (blur) → form penuh kembali */
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await wait(400)
  const full = await probe()
  log(`  penuh: ${JSON.stringify(full)}`)
  await page.screenshot({ path: path.join(SHOTS, 'tx-sheet-full.png') })
  record('penuh', 'catatan & label kembali tampil', full.noteCount === 1)
  record(
    'penuh',
    'tombol Catat tetap terlihat penuh',
    Boolean(full.catat) && full.catat.bottom <= full.viewport.height + 1,
    JSON.stringify(full.catat),
  )

  /* SIMULASI RUANG SISA SETELAH KEYBOARD NAIK: viewport 375x420 */
  await page.setViewportSize({ width: 375, height: 420 })
  await wait(500)
  const tight = await probe()
  log(`  sempit 375x420: ${JSON.stringify(tight)}`)
  await page.screenshot({ path: path.join(SHOTS, 'tx-sheet-tight.png') })
  record('sempit', 'kandang mengikuti tinggi baru', tight.viewport.height <= 421, `${tight.viewport.height}`)
  record('sempit', 'dasar sheet tetap di dalam ruang terlihat', tight.sheet.bottom <= 421, `${tight.sheet.bottom}`)
  record(
    'sempit',
    'tombol Catat TIDAK kepotong walau isi harus digulir',
    Boolean(tight.catat) && tight.catat.top >= 0 && tight.catat.bottom <= 421,
    JSON.stringify(tight.catat),
  )
  record(
    'sempit',
    'hanya badan form yang digulir (bukan seluruh sheet)',
    Boolean(tight.body) && tight.body.scrollH > tight.body.clientH && tight.body.bottom <= 421,
    JSON.stringify(tight.body),
  )

  /* pemilih kategori dari dalam sheet tidak menutup form transaksi */
  await page.setViewportSize({ width: 375, height: 667 })
  await wait(400)
  await page.locator('[data-catetind-sheet="true"] [aria-haspopup="dialog"]').first().click()
  await wait(600)
  const picker = await page.evaluate(() => ({
    pickerOpen: Boolean(document.querySelector('[data-catetind-picker="true"]')),
    sheetAlive: Boolean(document.querySelector('[data-catetind-sheet="true"] input[aria-label="Nominal transaksi"]')),
    pickerRect: (() => {
      const el = document.querySelector('[data-catetind-picker="true"]')
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { top: Math.round(b.top), bottom: Math.round(b.bottom) }
    })(),
  }))
  log(`  pemilih: ${JSON.stringify(picker)}`)
  await page.screenshot({ path: path.join(SHOTS, 'tx-sheet-picker.png') })
  record('pemilih', 'pemilih kategori terbuka', picker.pickerOpen)
  record('pemilih', 'form transaksi tidak ikut tertutup', picker.sheetAlive)
  record(
    'pemilih',
    'pemilih tetap berada di dalam area terlihat',
    Boolean(picker.pickerRect) && picker.pickerRect.top >= 0 && picker.pickerRect.bottom <= 668,
    JSON.stringify(picker.pickerRect),
  )

  /* TUTUP SHEET: latar harus dilepas kembali dari `inert`/kunci gulir. Kalau
     tidak, aplikasi di belakangnya mati total — tidak bisa diklik selamanya. */
  await page.keyboard.press('Escape')
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(700)
  const afterClose = await page.evaluate(() => ({
    sheets: document.querySelectorAll('[data-catetind-sheet="true"]').length,
    pageInert: [...document.querySelectorAll('[data-catetind-page-root]')].some((el) => el.hasAttribute('inert')),
    bodyLocked: document.body.getAttribute('data-catetind-sheet-open'),
  }))
  log(`  setelah tutup: ${JSON.stringify(afterClose)}`)
  record('tutup', 'sheet benar-benar tertutup', afterClose.sheets === 0)
  record('tutup', 'latar tidak dibiarkan inert', afterClose.pageInert === false)
  record('tutup', 'kunci gulir latar dilepas', afterClose.bodyLocked === null)
  record('tutup', 'sheet bisa dibuka lagi setelah ditutup', await openSheet())
} catch (error) {
  record('alur', 'skrip berjalan sampai selesai', false, String(error).slice(0, 500))
  await page.screenshot({ path: path.join(SHOTS, 'tx-sheet-failure.png') }).catch(() => {})
} finally {
  await context.close()
  await browser.close()
  const removed = await deleteUserByEmail(USER.email)
  record('bersih-bersih', 'akun uji terhapus', removed)
}

const failed = results.filter((r) => !r.ok)
log(`\nRingkasan tata letak sheet transaksi: ${results.length - failed.length}/${results.length} lulus · ${failed.length} gagal`)
fs.writeFileSync('qa-tx-sheet-report.json', JSON.stringify(results, null, 2))
if (failed.length) {
  log('\nGagal:')
  for (const f of failed) log(`  ✗ [${f.area}] ${f.name} — ${f.detail}`)
  process.exit(1)
}

