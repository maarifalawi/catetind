/**
 * scripts/qa/topup-audit.mjs - AUDIT E2E top up token AI terhadap database NYATA.
 *
 * Yang dibuktikan (bukan diklaim):
 *   1. notifikasi Midtrans `settlement` untuk order `purpose = 'topup'`
 *      BENAR-BENAR menambah saldo token user lewat RPC `catetind_fulfill_purchase`
 *      (tabel `ai_addons`) - jumlahnya sama dengan `addon_tokens` paket;
 *   2. token itu TERBACA oleh sesi user sendiri (RLS `ai_addons`), yaitu jalur
 *      yang dipakai `readAiUsage()` di Pengaturan / AI Coach;
 *   3. notifikasi yang SAMA dikirim ulang TIDAK menambah token dua kali
 *      (`ai_addons.order_id` unik + `on conflict do nothing`).
 *
 * Pakai: node scripts/qa/topup-audit.mjs
 * Akun & baris uji dihapus di akhir (cascade).
 */
import { readFile } from 'node:fs/promises'
import {
  createUser,
  deleteUserByEmail,
  passwordSession,
  rest,
  restService,
  record,
  results,
  log,
} from './harness.mjs'

/** baca paket top up langsung dari sumbernya (`lib/ai-quota.ts`) - bukan angka tulis tangan */
const quotaSrc = await readFile('lib/ai-quota.ts', 'utf8')
const gede = quotaSrc.match(/id: 'gede',[\s\S]*?price: ([\d_]+),[\s\S]*?tokens: ([\d_]+),/)
if (!gede) {
  console.error('✗ paket gede (Full Tank) tidak ditemukan di lib/ai-quota.ts')
  process.exit(1)
}
const PACKAGE = {
  id: 'gede',
  price: Number(gede[1].replace(/_/g, '')),
  tokens: Number(gede[2].replace(/_/g, '')),
}

const stamp = Date.now().toString(36)
const USER = {
  email: `qa.topup.${stamp}@catetind.test`,
  password: `Qa!${stamp}Tp1`,
  name: 'Uji Top Up',
}
const ORDER = `topup-qa-${stamp}`

let buyer = null
try {
  buyer = await createUser(USER)
  const service = await restService('purchases', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify([
      {
        user_id: buyer.id,
        order_id: ORDER,
        tier_name: 'waras',
        status: 'pending',
        price_paid: 0,
        billing_period: 'lifetime',
        expected_amount: PACKAGE.price,
        purpose: 'topup',
        addon_package_id: PACKAGE.id,
        addon_tokens: PACKAGE.tokens,
      },
    ]),
  })
  record('persiapan', 'baris purchases top up uji tersimpan', service.ok, `HTTP ${service.status}`)
  if (!service.ok) throw new Error('gagal menyiapkan baris purchases')

  const before = await restService(`ai_addons?user_id=eq.${buyer.id}&select=tokens`)
  record(
    'awal',
    'saldo token add-on mulai dari 0',
    Array.isArray(before.data) && before.data.length === 0,
    JSON.stringify(before.data),
  )

  /* notifikasi pertama: settlement */
  const first = await restService('rpc/catetind_fulfill_purchase', {
    method: 'POST',
    body: JSON.stringify({
      p_order_id: ORDER,
      p_status: 'settlement',
      p_amount: PACKAGE.price,
      p_payment_method: 'qris',
      p_midtrans_tx_id: 'qa-topup-tx-1',
    }),
  })
  const firstRow = Array.isArray(first.data) ? first.data[0] : first.data
  record('pemenuhan', 'RPC pemenuhan settlement sukses', first.ok, `HTTP ${first.status}`)
  record(
    'pemenuhan',
    'notifikasi pertama bukan duplikat',
    firstRow?.already_processed === false,
    JSON.stringify(firstRow),
  )

  const afterFirst = await restService(`ai_addons?user_id=eq.${buyer.id}&select=order_id,tokens`)
  const firstTokens = (afterFirst.data ?? []).reduce((sum, row) => sum + Number(row.tokens ?? 0), 0)
  record(
    'saldo',
    `token bertambah ${PACKAGE.tokens.toLocaleString('id-ID')} otomatis setelah settlement`,
    firstTokens === PACKAGE.tokens,
    `${firstTokens} token · baris=${JSON.stringify(afterFirst.data)}`,
  )

  /* jalur UI: sesi USER membaca `ai_addons` lewat RLS - persis `readAiUsage()` */
  const session = await passwordSession(USER)
  const asUser = await rest(session.access_token, 'ai_addons?select=tokens')
  const userTokens = (asUser.data ?? []).reduce((sum, row) => sum + Number(row.tokens ?? 0), 0)
  record(
    'ui',
    'sesi user sendiri membaca saldo token yang sama (jalur Pengaturan/AI Coach)',
    asUser.ok && userTokens === PACKAGE.tokens,
    `HTTP ${asUser.status} · ${userTokens} token`,
  )

  /* notifikasi yang SAMA dikirim ulang */
  const second = await restService('rpc/catetind_fulfill_purchase', {
    method: 'POST',
    body: JSON.stringify({
      p_order_id: ORDER,
      p_status: 'settlement',
      p_amount: PACKAGE.price,
      p_payment_method: 'qris',
      p_midtrans_tx_id: 'qa-topup-tx-1',
    }),
  })
  const secondRow = Array.isArray(second.data) ? second.data[0] : second.data
  record(
    'idempoten',
    'notifikasi kedua dikenali duplikat (already_processed)',
    second.ok && secondRow?.already_processed === true,
    JSON.stringify(secondRow),
  )

  const afterSecond = await restService(`ai_addons?user_id=eq.${buyer.id}&select=order_id,tokens`)
  const secondTokens = (afterSecond.data ?? []).reduce((sum, row) => sum + Number(row.tokens ?? 0), 0)
  record(
    'idempoten',
    'token TIDAK bertambah dua kali (tetap satu baris ai_addons)',
    secondTokens === PACKAGE.tokens && (afterSecond.data ?? []).length === 1,
    `${secondTokens} token · ${(afterSecond.data ?? []).length} baris`,
  )

  const purchase = await restService(`purchases?order_id=eq.${ORDER}&select=status,price_paid`)
  const row = Array.isArray(purchase.data) ? purchase.data[0] : null
  record(
    'pemenuhan',
    'baris purchases tercatat settlement dengan nominal yang dibayar',
    row?.status === 'settlement' && Number(row?.price_paid) === PACKAGE.price,
    JSON.stringify(row),
  )
} catch (error) {
  record('audit', 'audit top up berjalan tanpa exception', false, String(error).slice(0, 200))
} finally {
  if (buyer) {
    let cleaned = true
    try {
      await restService(`purchases?order_id=eq.${ORDER}`, { method: 'DELETE' })
      await deleteUserByEmail(USER.email)
    } catch (error) {
      cleaned = false
      log(`  ⚠ bersih-bersih gagal: ${String(error).slice(0, 160)}`)
    }
    record('bersih-bersih', 'akun & baris uji top up dihapus', cleaned, USER.email)
  }
}

const failed = results.filter((row) => !row.ok)
log(`\nRingkasan topup-audit: ${results.length - failed.length}/${results.length} lulus · ${failed.length} gagal`)
if (failed.length) process.exit(1)

