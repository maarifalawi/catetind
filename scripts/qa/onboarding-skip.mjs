/**
 * scripts/qa/onboarding-skip.mjs — BUKTI TIGA LAPIS untuk jalur "Lewati langkah 3".
 *
 * Bug yang ditutup: dompet langkah 2 (nama + saldo awal) dulu hanya ditulis ke
 * ledger di dalam langkah 3. User yang menekan "Lewati dulu, catat nanti" selesai
 * onboarding TANPA dompet: saldo Rp 500.000 yang ia isi tidak pernah jadi saldo,
 * dan Home berbunyi "akun kosong".
 *
 * Yang dibuktikan di sini, dengan akun uji sementara di layar HP 390x844:
 *   (a) LAYAR     → mendarat di Dashboard, saldo Rp 500.000 tampil, kartu akun
 *                   kosong TIDAK muncul;
 *   (b) SERVER    → baris dompet `BCA` dengan `opening = 500000` benar-benar ada
 *                   di tabel `wallets` Supabase (token user, RLS aktif);
 *   (c) TAHAN     → setelah `page.reload()` penuh, saldo & baris server tetap utuh.
 *
 * Ditambah satu bukti Fase C (pemulihan lintas perangkat): akun kedua yang
 * payload onboarding-nya HANYA ada di server dibuka di konteks browser baru tanpa
 * cache lokal — dompet + saldo awalnya harus muncul lagi dan ikut tersinkron.
 *
 * Akun uji dihapus di akhir, lalu `sisa akun uji` diverifikasi 0.
 *
 * Pakai: node scripts/qa/onboarding-skip.mjs [--base=http://localhost:3000]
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
  listUsers,
  chromiumPath,
  rest,
  restService,
  record,
  results,
  log,
} from './harness.mjs'

const BASE = (process.argv.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:3000').slice(7)
const SHOTS = path.resolve('qa-shots')
fs.mkdirSync(SHOTS, { recursive: true })

const stamp = Date.now().toString(36)
const USER = { email: `qa.onbskip.${stamp}@catetind.test`, password: `Qa!${stamp}Sk7`, name: 'Uji Lewati' }
/** akun kedua: perangkat tanpa cache lokal (Fase C — pemulihan dari server) */
const USER_C = { email: `qa.onbrepair.${stamp}@catetind.test`, password: `Qa!${stamp}Rp4`, name: 'Uji Pulih' }
const WALLET = 'BCA'
const OPENING = 500_000
const REPAIR_WALLET = 'Mandiri'
const REPAIR_OPENING = 250_000

/** teks yang menandakan kartu keadaan kosong masih muncul (dua copy yang mungkin) */
const EMPTY_CARDS = ['Akun ini kosong', 'Belum ada dompet', 'datanya sudah dihapus']

const auth = await createUser(USER)
await grantTier(auth.id, 'waras')
const session = await passwordSession(USER)
const token = session.access_token

const wallets = async () => {
  const res = await rest(token, 'wallets?select=id,name,opening')
  return Array.isArray(res.data) ? res.data : []
}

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
page.on('pageerror', (err) => log(`  ⚠ pageerror: ${String(err).slice(0, 200)}`))
page.on('response', async (res) => {
  if (res.status() < 400) return
  if (!res.url().includes('/api/')) return
  log(`  ⚠ HTTP ${res.status()} ${res.request().method()} ${res.url().replace(BASE, '')}`)
})

const screen = () => page.locator('body').innerText()
const wait = (ms) => page.waitForTimeout(ms)

let failureReason = ''

try {
  /* ── LANGKAH 1 ───────────────────────────────────────────────────────────── */
  await page.goto(`${BASE}/app/onboarding`, { waitUntil: 'networkidle' })
  await page.getByRole('group', { name: 'Situasi hidup' }).getByRole('button').first().click()
  await page.getByRole('button', { name: /^Lanjut/ }).click()

  /* ── LANGKAH 2: dompet + saldo awal Rp 500.000 ───────────────────────────── */
  await page.locator('button[aria-pressed]').first().click()
  await page.getByLabel(/^Saldo /).fill(String(OPENING))
  await page.getByRole('button', { name: /^Lanjut/ }).click()

  /* ── LANGKAH 3: LEWATI (inti skenario) ───────────────────────────────────── */
  await page.getByRole('button', { name: 'Lewati dulu, catat nanti' }).click()
  await page.waitForURL('**/app', { timeout: 30_000 })
  await wait(2500)

  /* ── (a) LAYAR ───────────────────────────────────────────────────────────── */
  let text = await screen()
  await page.screenshot({ path: path.join(SHOTS, 'onboarding-skip-dashboard.png') })
  const shown = /500\.000/.test(text)
  const cardLeak = EMPTY_CARDS.filter((phrase) => text.includes(phrase))
  record('layar 390', 'saldo Rp 500.000 tampil di Dashboard', shown, shown ? '' : text.slice(0, 220))
  record('layar 390', 'kartu akun kosong tidak muncul', cardLeak.length === 0, cardLeak.join(' | '))
  record('layar 390', 'dompet BCA ada di daftar dompet Home', text.includes(WALLET))

  /* ── (b) SERVER: baris dompet nyata di Supabase ───────────────────────────── */
  let row = null
  for (let attempt = 0; attempt < 12; attempt += 1) {
    row = (await wallets()).find((wallet) => wallet.name === WALLET) ?? null
    if (row) break
    await wait(1000)
  }
  record(
    'server wallets',
    `baris dompet ${WALLET} tercatat`,
    Boolean(row),
    row ? `id=${row.id} opening=${row.opening}` : 'tidak ada baris',
  )
  record(
    'server wallets',
    `saldo awal = ${OPENING}`,
    Number(row?.opening) === OPENING,
    row ? String(row.opening) : 'tanpa baris',
  )

  /* ── (c) TAHAN REFRESH PENUH ─────────────────────────────────────────────── */
  await page.reload({ waitUntil: 'networkidle' })
  await wait(2500)
  text = await screen()
  await page.screenshot({ path: path.join(SHOTS, 'onboarding-skip-reload.png') })
  const shownAfter = /500\.000/.test(text)
  const leakAfter = EMPTY_CARDS.filter((phrase) => text.includes(phrase))
  record('reload', 'saldo Rp 500.000 tetap utuh setelah reload', shownAfter, shownAfter ? '' : text.slice(0, 220))
  record('reload', 'kartu akun kosong tetap tidak muncul', leakAfter.length === 0, leakAfter.join(' | '))

  const rowAfter = (await wallets()).find((wallet) => wallet.name === WALLET) ?? null
  record(
    'reload',
    'baris dompet server tetap ada setelah reload',
    Boolean(rowAfter) && Number(rowAfter.opening) === OPENING,
    rowAfter ? `opening=${rowAfter.opening}` : 'tidak ada baris',
  )
  /* ── FASE C: PERANGKAT TANPA CACHE LOKAL ─────────────────────────────────────
     Skenario "ganti HP / browser lain / data situs dibersihkan": perangkat baru
     tidak punya `catet-onboarding`, jadi satu-satunya salinan dompet ada di
     `user_settings.onboarding` di server. Pemulih harus mengambilnya dari
     `GET /api/onboarding` lalu mengirim dompetnya kembali ke server.

     Akun kedua sengaja TIDAK lewat onboarding di browser ini: payload-nya
     ditulis langsung ke `user_settings` (persis bentuk yang ditulis
     `POST /api/onboarding`), lalu konteks browser baru dibuka tanpa localStorage
     apa pun. */
  await restartUserPhaseC()

  async function restartUserPhaseC() {
    const authC = await createUser(USER_C)
    await grantTier(authC.id, 'waras')
    const sessionC = await passwordSession(USER_C)

    const payload = {
      completedAt: new Date().toISOString(),
      situations: ['first-jobber'],
      modules: [],
      dashboardPeriod: 'calendar',
      paydayDate: null,
      monthlyIncome: 0,
      wallet: { name: REPAIR_WALLET, balance: REPAIR_OPENING },
      firstTransaction: null,
      reminderEnabled: false,
    }
    const saved = await restService('user_settings?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: authC.id,
        onboarding: payload,
        updated_at: new Date().toISOString(),
      }),
    })
    record('fase C', 'payload onboarding tersimpan di server', saved.ok, `status=${saved.status}`)

    const fresh = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: 'id-ID',
      timezoneId: 'Asia/Jakarta',
    })
    await fresh.addCookies([
      {
        name: COOKIE_NAME,
        value: sessionCookieValue(sessionC),
        url: BASE,
        httpOnly: false,
        sameSite: 'Lax',
      },
    ])
    const freshPage = await fresh.newPage()
    try {
      await freshPage.goto(`${BASE}/app`, { waitUntil: 'networkidle' })
      await freshPage.waitForTimeout(2500)
      const freshText = await freshPage.locator('body').innerText()
      await freshPage.screenshot({ path: path.join(SHOTS, 'onboarding-repair-server.png') })

      const repairedOnScreen = new RegExp(
        REPAIR_OPENING.toLocaleString('id-ID').replace(/\./g, '\\.'),
      ).test(freshText)
      record(
        'fase C',
        'dompet dipulihkan dari server di perangkat tanpa cache',
        repairedOnScreen && freshText.includes(REPAIR_WALLET),
        repairedOnScreen ? '' : freshText.slice(0, 220),
      )

      let repairedRow = null
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const res = await rest(sessionC.access_token, 'wallets?select=id,name,opening')
        repairedRow =
          (Array.isArray(res.data) ? res.data : []).find((wallet) => wallet.name === REPAIR_WALLET) ??
          null
        if (repairedRow) break
        await freshPage.waitForTimeout(1000)
      }
      record(
        'fase C',
        'dompet hasil pemulihan ikut tersinkron ke server',
        Number(repairedRow?.opening) === REPAIR_OPENING,
        repairedRow ? `opening=${repairedRow.opening}` : 'tidak ada baris',
      )
    } finally {
      await fresh.close()
    }
  }

} catch (error) {
  failureReason = String(error).slice(0, 400)
  record('alur', 'skrip berjalan sampai selesai', false, failureReason)
} finally {
  await context.close()
  await browser.close()

  /* ── BERSIH-BERSIH: akun uji kembali 0 ───────────────────────────────────── */
  const deleted = await deleteUserByEmail(USER.email)
  record('bersih-bersih', 'akun uji dihapus', deleted, USER.email)
  const deletedC = await deleteUserByEmail(USER_C.email)
  record('bersih-bersih', 'akun uji fase C dihapus', deletedC, USER_C.email)

  const leftovers = (await listUsers()).filter((u) =>
    (u?.email ?? '').toLowerCase().endsWith('@catetind.test'),
  )
  if (leftovers.length > 0) {
    log(`  sisa akun uji: ${leftovers.map((u) => u.email).join(', ')}`)
    for (const user of leftovers) await deleteUserByEmail(user.email)
  }
  const remaining = (await listUsers()).filter((u) =>
    (u?.email ?? '').toLowerCase().endsWith('@catetind.test'),
  )
  record('bersih-bersih', 'sisa akun uji 0', remaining.length === 0, `sisa=${remaining.length}`)
}

const failed = results.filter((item) => !item.ok)
const report = {
  base: BASE,
  viewport: '390x844',
  at: new Date().toISOString(),
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.length,
  failureReason,
  results,
}
const outFile = path.resolve('qa-onboarding-skip-report.json')
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`)
log(`\nLaporan: ${outFile}`)
log(`${report.passed}/${report.total} lolos · ${report.failed} gagal`)
if (failed.length) process.exit(1)
