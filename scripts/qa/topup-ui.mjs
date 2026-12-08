/**
 * scripts/qa/topup-ui.mjs - bukti visual bug "top up token kepotong".
 *
 * Skenario yang diuji (persis keluhan pemilik produk):
 *   1. buka Pengaturan → Langganan, tekan "Beli Kuota Tambahan" (TopUpModal);
 *   2. pilih Full Tank (default) lalu "Isi Sekarang" → tagihan QRIS dibuat;
 *   3. layar QRIS harus tampil SEBAGAI LAYAR PENUH (menempel di <body>),
 *      BUKAN terpotong di dalam panel modal.
 *
 * Kesalahan yang dijaga: kartu pembayaran memakai `fixed inset-0`, sedangkan
 * panel modal memakai `transform` + `overflow-hidden`. Tanpa portal, `fixed`
 * diposisikan relatif ke panel dan ikut terpotong - itulah layar yang terlihat
 * "kepotong" di laporan. Skrip ini memeriksa kotak layar QRIS = viewport,
 * isinya bisa digulir sampai bawah, dan tangkapan layarnya disimpan.
 *
 * Pakai: node scripts/qa/topup-ui.mjs [--base=http://localhost:3000]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  COOKIE_NAME,
  chromiumPath,
  createUser,
  deleteUserByEmail,
  grantTier,
  log,
  passwordSession,
  record,
  results,
  restService,
  sessionCookieValue,
} from './harness.mjs'

const BASE = (process.argv.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:3000').slice(7)
const SHOTS = path.resolve('qa-shots')
fs.mkdirSync(SHOTS, { recursive: true })

const stamp = Date.now().toString(36)
const USER = { email: `qa.topupui.${stamp}@catetind.test`, password: `Qa!${stamp}Ui1`, name: 'Uji TopUp UI' }
const auth = await createUser(USER)
await grantTier(auth.id, 'waras')
const session = await passwordSession(USER)

const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: 'id-ID',
  timezoneId: 'Asia/Jakarta',
})
await context.addCookies([
  { name: COOKIE_NAME, value: sessionCookieValue(session), url: BASE, httpOnly: false, sameSite: 'Lax' },
])
const page = await context.newPage()
let orderId = null

try {
  /* onboarding nyata - gerbang /settings/billing membutuhkannya */
  await page.goto(`${BASE}/app/onboarding`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(900)
  await page.getByRole('group', { name: 'Situasi hidup' }).getByRole('button').first().click()
  await page.getByRole('button', { name: /^Lanjut/ }).click()
  await page.locator('button[aria-pressed]').first().click()
  await page.getByLabel(/^Saldo /).fill('1500000')
  await page.getByRole('button', { name: /^Lanjut/ }).click()
  await page.locator('input[aria-label="Nominal transaksi pertama"]:visible').first().fill('25000')
  await page.getByRole('button', { name: /Catat Pertama/ }).click()
  await page.waitForTimeout(1600)
  await page.getByRole('button', { name: /Masuk ke Dashboard/ }).click()
  await page.waitForURL('**/app', { timeout: 30_000 })

  await page.goto(`${BASE}/settings/billing`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)
  const openTopUp = page.getByRole('button', { name: /Beli Kuota Tambahan/i }).first()
  record('topup', 'tombol "Beli Kuota Tambahan" tampil di Langganan', await openTopUp.isVisible().catch(() => false), '')
  await openTopUp.click()
  await page.waitForTimeout(800)

  const pay = page.getByRole('button', { name: /Isi Sekarang/i }).first()
  record('topup', 'modal Top Up terbuka (CTA "Isi Sekarang" tampil)', await pay.isVisible().catch(() => false), '')
  const [chargeResponse] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/payment/charge') && res.request().method() === 'POST',
      { timeout: 30_000 },
    ),
    pay.click(),
  ])
  const chargeBody = await chargeResponse.json().catch(() => null)
  orderId = typeof chargeBody?.orderId === 'string' ? chargeBody.orderId : null
  record(
    'topup',
    'tagihan QRIS dibuat lewat /api/payment/charge',
    chargeResponse.status() === 200 && Boolean(orderId),
    `HTTP ${chargeResponse.status()} · ${orderId ?? '-'}`,
  )

  const overlay = page.locator('[aria-label="QRIS pembayaran"]')
  await overlay.waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForTimeout(1200)

  const box = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="QRIS pembayaran"]')
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const embed = document.getElementById('catetind-snap-embed')
    const embedRect = embed?.getBoundingClientRect() ?? null
    return {
      portaled: el.parentElement === document.body,
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      embedBottom: embedRect ? Math.round(embedRect.bottom) : null,
    }
  })

  record(
    'topup',
    'layar QRIS dipindah ke <body> (portal, bukan di dalam modal)',
    box?.portaled === true,
    JSON.stringify(box),
  )
  record(
    'topup',
    'layar QRIS menutup SELURUH viewport (tidak terpotong panel)',
    box?.x === 0 && box?.y === 0 && box?.width === box?.viewportWidth && box?.height === box?.viewportHeight,
    box
      ? `layar ${box.width}×${box.height} vs viewport ${box.viewportWidth}×${box.viewportHeight} · posisi ${box.x},${box.y}`
      : 'overlay tidak ditemukan',
  )
  record(
    'topup',
    'isi QRIS tidak terpotong (embed tercapai di dalam layar / bisa digulir)',
    Boolean(box) &&
      box.embedBottom !== null &&
      (box.embedBottom <= box.viewportHeight || box.scrollHeight > box.clientHeight),
    box
      ? `embed bawah ${box.embedBottom}px · viewport ${box.viewportHeight}px · scrollHeight ${box.scrollHeight}px`
      : '',
  )

  /* gulir ke bawah: QR + tombol paling bawah harus benar-benar tercapai */
  const reach = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="QRIS pembayaran"]')
    if (!el) return null
    el.scrollTop = el.scrollHeight
    const embed = document.getElementById('catetind-snap-embed')
    const embedRect = embed?.getBoundingClientRect() ?? null
    return {
      embedBottom: embedRect ? Math.round(embedRect.bottom) : null,
      viewportHeight: window.innerHeight,
      scrollTop: Math.round(el.scrollTop),
    }
  })
  record(
    'topup',
    'dasar QRIS tercapai setelah digulir (tidak terpotong)',
    Boolean(reach) && reach.embedBottom !== null && reach.embedBottom <= reach.viewportHeight + 2,
    JSON.stringify(reach),
  )

  /* halaman QR milik Midtrans benar-benar tergambar di dalam kotak itu */
  const embedFrame = page.locator('#catetind-snap-embed iframe').first()
  const frameVisible = await embedFrame
    .waitFor({ state: 'visible', timeout: 25_000 })
    .then(() => true)
    .catch(() => false)
  record(
    'topup',
    'halaman QR Midtrans tampil di dalam layar penuh (bukan kotak kosong)',
    frameVisible,
    frameVisible ? 'iframe Midtrans terlihat' : 'iframe tidak muncul',
  )

  await page.waitForTimeout(2500)
  await page.screenshot({ path: path.join(SHOTS, 'topup-qris-fullscreen.png') })
  record('topup', 'tangkapan layar QRIS disimpan (qa-shots/topup-qris-fullscreen.png)', true, '')
} catch (error) {
  record('topup', 'skenario top up berjalan tanpa exception', false, String(error).slice(0, 200))
} finally {
  await browser.close()
  let cleaned = true
  try {
    if (orderId) {
      await restService(`purchases?order_id=eq.${encodeURIComponent(orderId)}`, { method: 'DELETE' })
    }
    await deleteUserByEmail(USER.email)
  } catch (error) {
    /* gangguan jaringan saat bersih-bersih TIDAK boleh menyamarkan hasil uji */
    cleaned = false
    log(`  ⚠ bersih-bersih gagal: ${String(error).slice(0, 160)}`)
  }
  record('bersih-bersih', 'akun & baris order uji dihapus', cleaned, USER.email)
}

const failed = results.filter((row) => !row.ok)
log(`\nRingkasan topup-ui: ${results.length - failed.length}/${results.length} lulus · ${failed.length} gagal`)
if (failed.length) process.exit(1)

