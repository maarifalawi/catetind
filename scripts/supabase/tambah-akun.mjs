#!/usr/bin/env node
/* ── TAMBAH / PERBARUI SATU AKUN + PAKETNYA (jalankan MANUAL, bukan CI) ──────
   Membuat akun uji/pemilik langsung di Supabase Auth memakai Admin API, tanpa
   lewat layar daftar dan tanpa menunggu email konfirmasi. Dipakai ketika satu
   akun harus benar-benar siap pakai (mis. akun demo, akun uji pemilik, atau
   akun yang diminta lewat pesan singkat seperti "tambahin user X paket max").

   Kenapa lewat Admin API: `auth.users` tidak bisa ditulis dengan kunci
   publishable - RLS-nya milik GoTrue. Yang boleh hanya kunci peran server
   (`SUPABASE_SERVICE_ROLE_KEY`), sama seperti `scripts/supabase/grant-akses.mjs`
   dan dashboard /admin.

   PIN: produk ini masuk dengan OTP email (nol password), jadi `--pin` di sini
   disimpan sebagai PASSWORD akun - satu-satunya cara PIN bisa dipakai tanpa
   membuka inbox. Di layar masuk, PIN 6 angka yang sama juga bisa dipakai kalau
   emailnya terdaftar di `OWNER_TEST_EMAIL` + `OWNER_TEST_OTP` (jalur kode tetap
   pemilik). `--pin 111111` = 6 angka, cocok untuk kedua jalur itu.

   Jalankan:
     node scripts/supabase/tambah-akun.mjs <email> [tier] [opsi]
       tier  : catet-aja | waras | sultan | tanpa     (default: sultan)
       opsi  : --pin=111111      PIN/password akun (default: 111111)
               --nama=al         nama panggilan (default: bagian depan email)

   Idempotent: akun yang sudah ada TIDAK dihapus - PIN, konfirmasi email, dan
   nama panggilannya yang diperbarui. Baris `user_subscriptions` di-upsert per
   `user_id` (satu baris per akun), dan `started_at` sengaja tidak ditulis ulang.
   ⚠️ Menulis ke project Supabase di `.env.local`.
   ────────────────────────────────────────────────────────────────────────── */

import { readFile } from 'node:fs/promises'

/** paket yang sah - HARUS sama dengan `PlanId` di `lib/data/pricing.ts`. */
const TIERS = ['catet-aja', 'waras', 'sultan']
/** nilai khusus: buat akunnya saja, jangan sentuh paket */
const NO_TIER = 'tanpa'

const argv = process.argv.slice(2)
const positional = argv.filter((arg) => !arg.startsWith('--'))
const option = (name, fallback) => {
  const hit = argv.find((arg) => arg.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3).trim() : fallback
}

const email = (positional[0] ?? '').trim().toLowerCase()
const tier = (positional[1] ?? 'sultan').trim().toLowerCase()
const pin = option('pin', '111111')
const nickname = option('nama', email.split('@')[0] ?? '')

if (!email.includes('@')) {
  console.error('Pakai: node scripts/supabase/tambah-akun.mjs <email> [tier] [--pin=111111] [--nama=Nama]')
  console.error('Contoh: node scripts/supabase/tambah-akun.mjs al@gmail.com sultan --pin=111111 --nama=al')
  process.exit(1)
}
if (tier !== NO_TIER && !TIERS.includes(tier)) {
  console.error(`Tier tidak dikenal: "${tier}". Pilih salah satu: ${[...TIERS, NO_TIER].join(' | ')}`)
  process.exit(1)
}
/* PIN 6 angka: form OTP di layar masuk hanya menerima enam angka, jadi nilai
   lain akan lolos ke Supabase tapi tidak pernah bisa dipakai di app. */
if (!/^\d{6}$/.test(pin)) {
  console.error(`PIN harus tepat 6 angka (diterima di layar masuk). Nilai sekarang: "${pin}"`)
  process.exit(1)
}

/** baca `.env.local` tanpa dependency tambahan (pola skrip supabase lain) */
const env = Object.fromEntries(
  (await readFile('.env.local', 'utf8'))
    .split(/\r?\n/)
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => {
      const i = line.indexOf('=')
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()]
    }),
)

const url = env.NEXT_PUBLIC_SUPABASE_URL
const service = env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !service) {
  console.error('env kurang: butuh NEXT_PUBLIC_SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY di .env.local')
  process.exit(1)
}

const admin = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }

/** cari user-id dari email lewat Admin API Auth (PostgREST tidak bisa baca `auth.users`) */
async function findUserIdByEmail(target) {
  const perPage = 1000
  for (let page = 1; page <= 50; page += 1) {
    const res = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=${perPage}`, {
      headers: admin,
    })
    if (!res.ok) throw new Error(`Admin API menolak daftar user (${res.status}): ${await res.text()}`)
    const users = await res.json()
    const list = Array.isArray(users) ? users : (users?.users ?? [])
    const hit = list.find((u) => (u?.email ?? '').toLowerCase() === target)
    if (hit?.id) return hit.id
    if (list.length < perPage) return null
  }
  return null
}

async function createAccount() {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: admin,
    body: JSON.stringify({
      email,
      password: pin,
      email_confirm: true,
      user_metadata: { nickname },
    }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Gagal membuat akun (${res.status}): ${JSON.stringify(body)}`)
  return body
}

async function updateAccount(userId) {
  const res = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers: admin,
    body: JSON.stringify({
      password: pin,
      email_confirm: true,
      user_metadata: { nickname },
    }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Gagal memperbarui akun (${res.status}): ${JSON.stringify(body)}`)
  return body
}

const existingId = await findUserIdByEmail(email)
const user = existingId ? await updateAccount(existingId) : await createAccount()
const userId = user?.id ?? existingId

if (!userId) {
  console.error('✗ Akun tidak mengembalikan id - baca balasan Supabase di atas.')
  process.exit(1)
}

console.log(`✓ Akun ${existingId ? 'diperbarui' : 'dibuat'}: ${email}`)
console.log(`  user_id      : ${userId}`)
console.log(`  nama panggilan: ${nickname}`)
console.log(`  PIN (password): ${pin}`)
console.log('  email terkonfirmasi: ya')

if (tier === NO_TIER) {
  console.log('\nPaket tidak disentuh (--tanpa).')
  process.exit(0)
}

/* upsert per `user_id` (kolomnya UNIQUE) - merge-duplicates = "update kolom yang
   dikirim kalau barisnya sudah ada". `started_at` TIDAK dikirim → tidak menimpa.
   `billing_period = 'lifetime'` sama dengan nilai yang ditulis RPC pemenuhan
   pembayaran (`catetind_fulfill_purchase`) untuk akses selamanya. */
const nowIso = new Date().toISOString()
const upsert = await fetch(`${url}/rest/v1/user_subscriptions?on_conflict=user_id`, {
  method: 'POST',
  headers: {
    ...admin,
    Prefer: 'resolution=merge-duplicates,return=representation',
  },
  body: JSON.stringify({
    user_id: userId,
    tier_name: tier,
    billing_period: 'lifetime',
    is_lifetime: true,
    expires_at: null,
    is_active: true,
    last_renewed_at: nowIso,
    updated_at: nowIso,
  }),
})

if (!upsert.ok) {
  console.error(`✗ Gagal menulis langganan (${upsert.status}): ${await upsert.text()}`)
  process.exit(1)
}

const rows = await upsert.json().catch(() => null)
const row = Array.isArray(rows) ? rows[0] : rows
console.log(`✓ Paket "${tier}" aktif untuk ${email}`)
console.log(`  tier_name    : ${row?.tier_name ?? tier}`)
console.log(`  is_lifetime  : ${row?.is_lifetime ?? true}`)
console.log(`  expires_at   : ${row?.expires_at ?? 'null'}`)
console.log(`  is_active    : ${row?.is_active ?? true}`)
console.log('\nMinta user logout-login (atau buka ulang app) supaya `/api/subscription` membaca paket barunya.')
