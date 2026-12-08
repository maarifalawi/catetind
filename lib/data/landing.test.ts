import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PLANS } from './pricing'
import {
  FAQ_ITEMS,
  HERO_DEVICE,
  HERO_DEVICE_ARIA,
  HERO_DEVICE_FLOAT,
  HERO_DEVICE_MONTHLY_SUMMARY,
  HERO_DEVICE_SCREENSHOT,
  HERO_HUD,
  LANDING_DEFAULT_PERIOD,
  LANDING_META,
  LANDING_SECTION_MARKERS,
  LANDING_SITE_ENTITY,
  LANDING_SOFTWARE_APP,
  LIVE_FEED_SEED,
  LIVE_FEED_VISIBLE,
  LP_CONTACT,
  LP_FAQ,
  LP_FOOTER,
  LP_HERO,
  LP_LIVE_SUBSCRIBERS,
  LP_MISSION,
  LP_NAV,
  LP_PRICING,
  LP_PURCHASE_NOTIF,
  LP_SUPPORT_EMAIL,
  LP_WHATSAPP,
  buildContactMailto,
  buildContactWhatsApp,
  formatIDR,
  isPurchaseNotifPeak,
  liveFeedFromPurchases,
  lpHref,
  lpPlanPrice,
  lpTierTagline,
  purchaseNotificationsFromPurchases,
  randomPurchasePackageName,
  relativeFeedTime,
  seededPurchaseNotifications,
  wibMinutesOfDay,
} from './landing'

/* ── FEED PEMBELIAN NYATA (paket 85) ─────────────────────────────────────────
   Logika murni yang mengubah jawaban `/api/pricing/recent-purchases` menjadi
   baris feed. Yang dikunci: seed memakai harga KANON `PLANS`, waktu relatif
   dihitung dari waktu server, dan nilai yang tidak jelas TIDAK dikarang. */

const NOW = Date.parse('2026-10-11T12:00:00.000Z')

describe('relativeFeedTime()', () => {
  it('menerjemahkan jarak waktu ke label Indonesia', () => {
    expect(relativeFeedTime('2026-10-11T11:59:40.000Z', NOW)).toBe('baru saja')
    expect(relativeFeedTime('2026-10-11T11:55:00.000Z', NOW)).toBe('5 menit lalu')
    expect(relativeFeedTime('2026-10-11T09:00:00.000Z', NOW)).toBe('3 jam lalu')
    expect(relativeFeedTime('2026-10-09T12:00:00.000Z', NOW)).toBe('2 hari lalu')
  })

  it('tanggal tak terbaca → string kosong (bukan angka karangan)', () => {
    expect(relativeFeedTime('bukan-tanggal', NOW)).toBe('')
  })
})

describe('liveFeedFromPurchases()', () => {
  it('memetakan baris endpoint apa adanya', () => {
    const rows = liveFeedFromPurchases(
      [{ name: 'Rina', city: 'Jakarta', price: 129_000, at: '2026-10-11T11:55:00.000Z' }],
      NOW,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      name: 'Rina',
      city: 'Jakarta',
      price: 129_000,
      time: '5 menit lalu',
    })
  })

  it('nama/kota yang tidak jelas diberi nilai netral, bukan karangan', () => {
    const rows = liveFeedFromPurchases([{ price: 1 }], NOW)
    expect(rows[0].name).toBe('Seseorang')
    expect(rows[0].city).toBe('Indonesia')
    expect(rows[0].time).toBe('')
  })

  it('id tiap baris unik walau nama sama', () => {
    const rows = liveFeedFromPurchases(
      [{ name: 'Rina' }, { name: 'Rina' }],
      NOW,
    )
    expect(rows[0].id).not.toBe(rows[1].id)
  })

  it('daftar kosong → daftar kosong (bukan seed)', () => {
    expect(liveFeedFromPurchases([], NOW)).toEqual([])
  })
})

describe('LIVE_FEED_SEED - angka DIBACA dari PLANS', () => {
  it('setiap harga seed ada di daftar harga kanon', () => {
    const prices = PLANS.map((plan) => plan.lifetime)
    for (const entry of LIVE_FEED_SEED) {
      expect(prices).toContain(entry.price)
    }
    expect(LIVE_FEED_VISIBLE).toBeLessThanOrEqual(LIVE_FEED_SEED.length)
  })
})

/* ── ADEGAN HERO ─────────────────────────────────────────────────────────────
   Hero landing menggambar SATU layar app: kartu "Semua Dompet" di atas lima
   catatan hari ini, plus strip ringkasan periode. Angka-angka itu cermin persona
   demo, dan yang dikunci di sini bukan angkanya satu per satu - tapi bahwa
   hero ini mustahil bercerita dua versi:

     · saldo deck = JUMLAH daftar dompet (diturunkan, bukan diketik);
     · `net` = pemasukan − pengeluaran;
     · sisa bulan ini = total saldo (di persona demo, sisa gaji memang berakhir
       di dompet - kalau salah satu angka diubah sendiri, hero akan menampilkan
       dua kebenaran yang berbeda dan test ini yang menahannya);
     · kartu melayang memakai angka & label yang SAMA dengan layar. */

describe('HERO_DEVICE - satu cerita angka di seluruh hero', () => {
  it('saldo kartu agregat = jumlah dompet persona demo', () => {
    expect(HERO_DEVICE.walletDeck.total).toBe(2_120_000)
    expect(HERO_DEVICE.walletDeck.sub).toBe('4 dompet aktif')
  })

  it('sisa bulan ini = total saldo (sisa gaji berakhir di dompet)', () => {
    expect(HERO_DEVICE_MONTHLY_SUMMARY.net).toBe(HERO_DEVICE.walletDeck.total)
  })

  it('net ringkasan diturunkan dari pemasukan − pengeluaran', () => {
    expect(HERO_DEVICE_MONTHLY_SUMMARY.net).toBe(
      HERO_DEVICE_MONTHLY_SUMMARY.income - HERO_DEVICE_MONTHLY_SUMMARY.spending,
    )
  })

  it('label yang mengintip di tumpukan = dompet terdalam lebih dulu', () => {
    expect(HERO_DEVICE.walletDeck.peeking).toEqual(['Tunai', 'ShopeePay', 'GoPay'])
    expect(HERO_DEVICE.walletDeck.dots).toBe(5)
  })

  it('tiap baris catatan: nama, kategori, jam, dan nominal masuk akal', () => {
    const rows = HERO_DEVICE.txn.rows
    expect(rows.length).toBeGreaterThanOrEqual(5)
    for (const row of rows) {
      expect(row.title.length).toBeGreaterThan(2)
      expect(row.category.length).toBeGreaterThan(2)
      expect(row.time).toMatch(/^\d{2}:\d{2}$/)
      expect(row.amount).toBeGreaterThan(0)
    }
  })

  it('kartu melayang memakai angka layar, bukan angka kedua', () => {
    const float = (id: string) => HERO_DEVICE_FLOAT.find((card) => card.id === id)
    expect(float('jatah')?.value).toBe(HERO_HUD.amount)
    expect(float('masuk')?.value).toBe(`+${formatIDR(HERO_DEVICE_MONTHLY_SUMMARY.income)}`)
    expect(float('keluar')?.value).toBe(`-${formatIDR(HERO_DEVICE_MONTHLY_SUMMARY.spending)}`)
    expect(float('puzzle')?.value).toBe(HERO_HUD.plantLabel)
  })

  it('kalimat pembaca layar memuat angka yang sama dengan yang digambar', () => {
    expect(HERO_DEVICE_ARIA).toContain(formatIDR(HERO_DEVICE.walletDeck.total))
    expect(HERO_DEVICE_ARIA).toContain(HERO_DEVICE.walletDeck.sub)
  })

  it('layar default adalah replika UI live (bukan gambar)', () => {
    expect(HERO_DEVICE_SCREENSHOT).toBeNull()
  })
})

/* ── LANDING LP · MILESTONE B (mission, pricing, FAQ) ────────────────────────
   Port dari export Framer hanya boleh memakai angka & fakta produk. Yang
   dikunci di sini: harga = `PLANS`, setiap gambar benar-benar ada di
   `public/`, tidak ada item FAQ kosong/id ganda, dan tidak ada sisa
   copy template Inggris (termasuk nama "Makro") yang lolos ke layar. */

describe('LP_PRICING - harga yang diiklankan = harga yang ditagih', () => {
  it('SAKLAR periode sudah dihapus: tidak ada mode "30 Hari" lagi', () => {
    expect('modes' in LP_PRICING).toBe(false)
    expect('toggleAria' in LP_PRICING).toBe(false)
    expect('defaultMode' in LP_PRICING).toBe(false)
    expect(JSON.stringify(LP_PRICING)).not.toMatch(/30 Hari/i)
    expect(LP_PRICING.savingsLabel).toBe('Paling hemat')
  })

  it('harga landing = PLANS lifetime yang sama dengan checkout', () => {
    for (const plan of PLANS) {
      expect(lpPlanPrice(plan.id)).toBe(plan.lifetime)
    }
    /* Harga rilis 7 Des 2026: 79k / 99k / 199k */
    expect(PLANS.map((plan) => plan.lifetime)).toEqual([79_000, 99_000, 199_000])
  })

  it('judul harga menjual nilai sekali-jajan, bukan klaim nominal harian', () => {
    /* Permintaan pemilik produk: "cuma Rp X/hari" dihapus dari judul section
       harga. Harga harian hasil pembagian 365 hari terasa seperti menjual
       bocor halus, dan angkanya ikut bergerak tiap harga katalog berubah.
       Yang dikunci sekarang janji nilainya - utuh, termasuk titik penutup. */
    const title = `${LP_PRICING.titleBefore}${LP_PRICING.titleEmphasis}${LP_PRICING.titleAfter}`
    expect(title).toBe('Seharga sekali jajan, kepake seumur hidup.')
    /* tidak ada sisa klaim per-hari di seluruh copy section harga */
    expect(JSON.stringify(LP_PRICING)).not.toMatch(/\/hari/)
    expect(title).not.toContain('216')
  })

  it('tidak ada daftar harga kedua di LP_PRICING', () => {
    expect('subscription' in LP_PRICING).toBe(false)
    const planIds = PLANS.map((plan) => plan.id)
    for (const tier of LP_PRICING.tiers) expect(planIds).toContain(tier.id)
    expect(LP_PRICING.tiers).toHaveLength(PLANS.length)
  })

  it('CTA kartu membawa plan + period=lifetime yang dibaca halaman checkout', () => {
    for (const tier of LP_PRICING.tiers) {
      expect(LP_PRICING.checkoutHref(tier.id)).toBe(
        `/checkout?period=lifetime&plan=${tier.id}`,
      )
    }
  })

  it('badge & catatan menjelaskan sekali bayar tanpa tagihan bulanan', () => {
    expect(LP_PRICING.priceBadge).toBe('Sekali Bayar')
    expect(LP_PRICING.priceUnit).toContain('selamanya')
    expect(LP_PRICING.note.toLowerCase()).toContain('tanpa tagihan bulanan')
    expect(JSON.stringify(LP_PRICING)).not.toContain('belum tersedia di checkout')
  })
})

describe('LP_PRICING - copy & struktur kartu versi baru', () => {
  it('tidak ada janji "Garansi 30 hari" di section harga', () => {
    expect(JSON.stringify(LP_PRICING)).not.toMatch(/garansi 30 hari/i)
    expect('cardNote' in LP_PRICING).toBe(false)
  })

  it('tiga kartu: Catet Aja, Waras (hero), Sultan', () => {
    expect(LP_PRICING.tiers.map((tier) => tier.id)).toEqual(['catet-aja', 'waras', 'sultan'])
    expect(LP_PRICING.tiers.filter((tier) => tier.recommended)).toHaveLength(1)
    expect(LP_PRICING.tiers[1].recommended).toBe(true)
    expect(LP_PRICING.tiers[1].badge).toContain('98% User')
  })

  it('Sultan tidak menduplikasi Dompet Bersama yang sudah ada di Waras', () => {
    const sultan = LP_PRICING.tiers.find((tier) => tier.id === 'sultan')
    expect(sultan?.features.some((feature) => /dompet bersama/i.test(feature.label))).toBe(false)
    const waras = LP_PRICING.tiers.find((tier) => tier.id === 'waras')
    expect(waras?.features.some((feature) => /dompet bersama/i.test(feature.label))).toBe(true)
  })

  it('baris trust menyebut Midtrans dan tanpa akses m-Banking', () => {
    expect(LP_PRICING.trustNote).toContain('Midtrans')
    expect(LP_PRICING.trustNote).toMatch(/m-Banking/i)
  })

  it('tagline Waras menyebut selisih yang DIHITUNG dari PLANS, bukan angka tulis tangan', () => {
    const waras = LP_PRICING.tiers.find((tier) => tier.id === 'waras')
    expect(waras).toBeDefined()
    if (!waras) return

    const diff = lpPlanPrice('waras') - lpPlanPrice('catet-aja')
    /* selisih < Rp1.000 ditulis utuh, di atasnya diringkas ke "rb" */
    const diffLabel = diff < 1_000 ? formatIDR(diff) : `${Math.round(diff / 1000)}rb`
    expect(diff).toBe(20_000)
    expect(diffLabel).toBe('20rb')
    expect(lpTierTagline(waras)).toBe(
      `Nambah ${diffLabel} aja, gak perlu capek ngetik, semua diberesin AI.`,
    )
    expect(waras.tagline).toBe(
      'Nambah 20rb aja, gak perlu capek ngetik, semua diberesin AI.',
    )
    expect('taglines' in waras).toBe(false)
  })

  it('kartu Catet Aja memakai kata "catet", dengan empat fitur AI yang dicoret', () => {
    const catetAja = LP_PRICING.tiers.find((tier) => tier.id === 'catet-aja')
    expect(catetAja).toBeDefined()
    if (!catetAja) return

    const copy = JSON.stringify(catetAja)
    expect(copy).toContain('masih sanggup ketik manual satu-satu')
    expect(copy).toContain('Catet pengeluaran & pemasukan manual')
    expect(copy).not.toMatch(/\bcatat\b/i)

    /* Fitur AI memang TIDAK termasuk: barisnya harus `included: false` supaya
       kartu menampilkannya sebagai coretan, bukan centang. */
    const excluded = catetAja.features.filter((feature) => !feature.included)
    expect(excluded.map((feature) => feature.label)).toEqual([
      'Catet 4 detik lewat suara, tanpa ngetik',
      'Foto struk langsung jadi catatan',
      'Tanya Minca AI sebelum jajan',
      'Dompet Bersama pasangan / teman',
    ])
  })

  it('kartu Waras & Sultan menyebut fitur yang dijual di copy-nya', () => {
    const waras = LP_PRICING.tiers.find((tier) => tier.id === 'waras')
    const sultan = LP_PRICING.tiers.find((tier) => tier.id === 'sultan')
    expect(waras?.features.every((feature) => feature.included)).toBe(true)
    expect(sultan?.features.every((feature) => feature.included)).toBe(true)

    const warasCopy = JSON.stringify(waras)
    for (const phrase of [
      'Semua fitur di Paket Catet Aja',
      'Catet 4 detik lewat suara, tanpa ngetik',
      'Foto struk langsung jadi catatan rapi',
      'Tanya Minca AI sebelum checkout',
      'Deteksi otomatis pos bocor halus',
      'Dompet Bersama pasangan / teman',
    ]) {
      expect(warasCopy).toContain(phrase)
    }

    const sultanCopy = JSON.stringify(sultan)
    for (const phrase of [
      'Semua fitur lengkap di Paket Waras',
      'Pakai Minca AI, Suara & Foto Struk tanpa batas',
      'Dapet semua fitur baru lebih dulu',
      'Chat bantuan & request fitur langsung via WhatsApp',
    ]) {
      expect(sultanCopy).toContain(phrase)
    }
  })
})


describe('LP_MISSION - anchor & aset', () => {
  it('empat kartu memakai id anchor yang diminta navbar/footer', () => {
    expect(LP_MISSION.cards.map((card) => card.id)).toEqual([
      'card-1',
      'card-2',
      'card-3',
      'card-4',
    ])
  })

  it('setiap kartu punya copy dan anotasi yang tidak kosong', () => {
    for (const card of LP_MISSION.cards) {
      expect(card.title.trim().length).toBeGreaterThan(8)
      expect(card.body.trim().length).toBeGreaterThan(8)
      expect(card.annotation.trim().length).toBeGreaterThan(3)
      /* caption centang lama sudah dihapus atas permintaan pemilik produk */
      expect('caption' in card).toBe(false)
      expect('mobile' in card).toBe(false)
    }
  })

  it('semua gambar mission ada di public dan punya dimensi asli', () => {
    const sources = LP_MISSION.cards.map((card) => card.image)
    for (const src of sources) {
      const file = path.join(
        process.cwd(),
        'public',
        decodeURIComponent(src.replace(/^\//, '')),
      )
      expect(fs.existsSync(file), `${src} tidak ada`).toBe(true)
      /* Gambar kartu dirender ~600 px; yang dikirim harus varian WebP yang
         sudah diperkecil (PNG sumbernya 78–348 KB). Lihat `pnpm landing:webp`. */
      expect(src.endsWith('.webp'), `${src} bukan varian WebP`).toBe(true)
      const kb = fs.statSync(file).size / 1024
      expect(kb, `${src} terlalu besar (${Math.round(kb)} KB)`).toBeLessThan(120)
    }

    /* width/height dari markup export dipakai supaya layout tidak melompat */
    for (const card of LP_MISSION.cards) {
      expect(card.imageWidth).toBeGreaterThan(0)
      expect(card.imageHeight).toBeGreaterThan(0)
    }
  })

  it('gambar hero yang dipakai halaman preview juga ada', () => {
    const sources = [LP_HERO.boardImage, LP_HERO.phoneImage]
    for (const src of sources) {
      const file = path.join(process.cwd(), 'public', src.replace(/^\//, ''))
      expect(fs.existsSync(file), `${src} tidak ada`).toBe(true)
    }
  })
})

describe('LP_FAQ - kategori nyata, bukan tab kosong', () => {
  const categoryIds = LP_FAQ.categories.map((entry) => entry.id)

  it('empat kategori lokal, label Bahasa Indonesia (bukan template live)', () => {
    expect(categoryIds).toEqual(['umum', 'harga', 'fitur', 'privasi'])
    expect(LP_FAQ.categories.map((entry) => entry.label)).toEqual([
      'Umum',
      'Harga & paket',
      'Fitur & AI',
      'Privasi & keamanan',
    ])
    for (const template of [
      'General',
      'Forecasting',
      'Setup & integrations',
      'Security and privacy',
    ]) {
      expect(LP_FAQ.categories.map((entry) => entry.label)).not.toContain(template)
    }
  })

  it('setiap item punya kategori valid, pertanyaan & jawaban, id unik', () => {
    const ids = new Set<string>()
    for (const item of LP_FAQ.items) {
      expect(categoryIds).toContain(item.category)
      expect(item.id.trim().length).toBeGreaterThan(0)
      expect(item.question.trim().length).toBeGreaterThan(8)
      expect(item.answer.trim().length).toBeGreaterThan(20)
      expect(ids.has(item.id)).toBe(false)
      ids.add(item.id)
    }
  })

  it('setiap kategori minimal 2 item; satu id tidak muncul di dua kategori', () => {
    expect(LP_FAQ.items).toHaveLength(11)
    const seen = new Set<string>()
    for (const category of categoryIds) {
      const items = LP_FAQ.items.filter((item) => item.category === category)
      expect(items.length, `${category} kurang dari 2 item`).toBeGreaterThanOrEqual(2)
      for (const item of items) {
        expect(seen.has(item.id)).toBe(false)
        seen.add(item.id)
      }
    }
    expect(seen.size).toBe(LP_FAQ.items.length)
  })

  it('enam pertanyaan wajib dari export tetap ada', () => {
    const ids = new Set(LP_FAQ.items.map((item) => item.id))
    for (const id of [
      'buat-siapa',
      'beda-app-lain',
      'perlu-paham-keuangan',
      'versi-gratis',
      'pwa',
      'bank-sync',
    ]) {
      expect(ids.has(id), `${id} hilang`).toBe(true)
    }
  })

  it('kartu kontak memakai WhatsApp resmi + email fallback', () => {
    expect(LP_FAQ.contact.href.startsWith(LP_WHATSAPP.href)).toBe(true)
    expect(LP_FAQ.contact.ctaLabel.toLowerCase()).toContain('whatsapp')
    expect(LP_FAQ.contact.emailHref).toBe(`mailto:${LP_SUPPORT_EMAIL}`)
    expect(LP_FAQ.contact.emailLabel).toContain(LP_SUPPORT_EMAIL)
  })

  it('tidak menjanjikan garansi uang kembali 30 hari (produk tidak punya refund)', () => {
    const copy = JSON.stringify({ legacy: FAQ_ITEMS, lp: LP_FAQ, pricing: LP_PRICING })
    expect(copy).not.toMatch(/garansi/i)
    expect(copy).not.toMatch(/uang kembali/i)
    expect(copy).not.toMatch(/refund 30 hari/i)
    /* kebijakan yang benar tetap disebut: sekali bayar & tanpa auto-debit */
    expect(JSON.stringify(LP_FAQ)).toMatch(/tanpa auto-debit/i)
  })
})

describe('LP_CONTACT - tiga field, WhatsApp utama + email fallback', () => {
  it('hanya tiga field: nama, kontak, pertanyaan - semuanya wajib', () => {
    expect(Object.keys(LP_CONTACT.form.fields)).toEqual(['name', 'contact', 'question'])
    for (const field of Object.values(LP_CONTACT.form.fields)) {
      expect(field.required).toBe(true)
      expect(field.label.trim().length).toBeGreaterThan(2)
      expect(field.placeholder.trim().length).toBeGreaterThan(2)
      expect(field.maxLength).toBeGreaterThan(0)
    }
    expect(LP_CONTACT.form.fields.question.type).toBe('textarea')
    expect(LP_CONTACT.form.fields.contact.type).toBe('text')
  })

  it('email resmi halo@, bukan support@ lama', () => {
    expect(LP_SUPPORT_EMAIL).toBe('halo@catetind.com')
    expect(LP_CONTACT.form.supportEmail).toBe(LP_SUPPORT_EMAIL)
    expect(LP_CONTACT.form.afterSubmitNote).toContain(LP_SUPPORT_EMAIL)
    expect(JSON.stringify(LP_CONTACT)).not.toContain(['support', 'catetind.com'].join('@'))
  })

  it('nomor WhatsApp memakai format internasional di href', () => {
    expect(LP_WHATSAPP.display).toBe('0819-0844-4468')
    expect(LP_WHATSAPP.e164).toBe('6281908444468')
    expect(LP_WHATSAPP.href).toBe('https://wa.me/6281908444468')
    expect(LP_WHATSAPP.href).not.toContain('wa.me/0819')
    expect(LP_WHATSAPP.prefill).toContain('Minca')
  })

  it('tiga kartu bantuan: WhatsApp, email, pusat bantuan', () => {
    expect(LP_CONTACT.helpCards.map((card) => card.icon)).toEqual([
      'whatsapp',
      'mail',
      'help',
    ])
    const hrefs = LP_CONTACT.helpCards.map((card) => card.href)
    expect(hrefs[0].startsWith(LP_WHATSAPP.href)).toBe(true)
    expect(hrefs[1]).toBe(`mailto:${LP_SUPPORT_EMAIL}`)
    expect(hrefs[2]).toBe('/bantuan')
  })

  it('buildContactWhatsApp membawa nama, kontak, dan pertanyaan', () => {
    const href = buildContactWhatsApp({
      name: 'Rina',
      contact: '08123456789',
      question: 'Aman gak?',
    })
    expect(href.startsWith(`${LP_WHATSAPP.href}?text=`)).toBe(true)
    for (const value of ['Rina', '08123456789', 'Aman gak?']) {
      expect(href).toContain(encodeURIComponent(value))
    }
    expect(href).not.toContain(' ')
  })

  it('buildContactMailto membawa semua nilai ke halo@catetind.com', () => {
    const href = buildContactMailto({
      name: 'Rina',
      contact: '08123456789',
      question: 'Aman gak?',
    })
    expect(href.startsWith(`mailto:${LP_SUPPORT_EMAIL}?subject=`)).toBe(true)
    for (const value of ['Rina', '08123456789', 'Aman gak?']) {
      expect(href).toContain(encodeURIComponent(value))
    }
    expect(href).not.toContain(' ')
  })
})

describe('LP_HERO - satu janji, CTA jujur, tanpa bukti sosial karangan', () => {
  it('headline memuat "catet keuangan", tanpa titik & tanpa latar highlight', () => {
    const headline = `${LP_HERO.headlineBefore}${LP_HERO.headlineEmphasis}${LP_HERO.headlineAfter}`
    expect(headline).toBe('Aplikasi catet keuangan buat lo yang males nyatet')
    /* frasa kunci halaman utama - H1 satu-satunya di `/` */
    expect(headline).toContain('catet keuangan')
    expect(headline.endsWith('.')).toBe(false)
    expect(LP_HERO.headlineEmphasis).toBe('males')
    /* subheadline = kalimat kedua versi pemilik produk. Tanpa em-dash dan
       tanpa penanda merek di depan; merek tetap dibawa judul/deskripsi meta,
       JSON-LD, dan wordmark navbar. */
    expect(LP_HERO.subheadline).toBe(
      'Tinggal kirim voice note atau foto struk. 4 detik beres, langsung rapi sendiri.',
    )
    expect(LP_HERO.subheadline).toContain('voice note atau foto struk')
    expect(LP_HERO.subheadline).toContain('4 detik beres')
    expect(LP_HERO.subheadline).not.toContain('\u2014')
  })

  it('hero tanpa CTA: tombol "Cobain" dihapus, badge privasi + paket default harga', () => {
    /* Permintaan pemilik produk: CTA hero dihapus supaya bukti sosial duduk
       tenang di bawah subheadline. Yang dikunci: tidak ada sisa label/link CTA
       lama, badge atas menyebut privasi, dan paket default tetap satu pintu
       dengan section harga. */
    expect('ctaLabel' in LP_HERO).toBe(false)
    expect('ctaHref' in LP_HERO).toBe(false)
    expect(LP_HERO.eyebrow).toBe('100% Privat · Tanpa Akses M-Banking')
    expect(LANDING_DEFAULT_PERIOD).toBe('lifetime')
    expect(LP_PRICING.tiers.every((tier) => tier.periodLabel.toLowerCase().includes('selamanya'))).toBe(
      true,
    )
    expect(LP_NAV.ctaLabel).toBe('Pilih Paket')
  })

  it('tidak ada angka komunitas atau avatar stok yang tidak bisa dibuktikan', () => {
    expect('socialProof' in LP_HERO).toBe(false)
    expect('avatars' in LP_HERO).toBe(false)
  })
})

describe('lpHref - anchor dari halaman lain', () => {
  it('hanya menambahkan basePath untuk tautan hash', () => {
    expect(lpHref('#mission', '/')).toBe('/#mission')
    expect(lpHref('#card-3', '/')).toBe('/#card-3')
    expect(lpHref('/login', '/')).toBe('/login')
    expect(lpHref('#mission')).toBe('#mission')
  })

  it('footer Navigasi memakai anchor yang benar-benar ada', () => {
    const nav = LP_FOOTER.columns.find((column) => column.title === 'Navigasi')
    expect(nav?.links.map((link) => link.href)).toEqual([
      '#top',
      '#fitur',
      '#harga',
      '#faq',
      '/changelog',
    ])
  })

  it('footer Terhubung memuat Instagram, WhatsApp, dan email resmi', () => {
    const connected = LP_FOOTER.columns.find((column) => column.title === 'Terhubung')
    expect(connected?.links.some((link) => link.href === LP_WHATSAPP.href)).toBe(true)
    expect(connected?.links.some((link) => link.href === `mailto:${LP_SUPPORT_EMAIL}`)).toBe(true)
    expect(connected?.links.some((link) => link.href === 'https://instagram.com/catetind')).toBe(
      true,
    )
  })

  it('footer Legal menuju halaman legal yang benar-benar ada', () => {
    const legal = LP_FOOTER.columns.find((column) => column.title === 'Legal')

    expect(legal?.links.map((link) => link.href)).toEqual(['/terms', '/privacy', '/security'])
  })
})

describe('LP_* - tidak ada sisa copy template Inggris / nama Makro', () => {
  const serialized = JSON.stringify({
    mission: LP_MISSION,
    pricing: LP_PRICING,
    faq: LP_FAQ,
    contact: LP_CONTACT,
  })

  const forbidden = [
    'Makro',
    'Track your company progress',
    "Know what you've already",
    'Understand which accounts',
    'No more',
    'Try free',
    'Lifetime Basic',
    'Lifetime PRO',
    'Lifetime VIP',
    'Khusus Pasangan',
    /* klaim template kontak live yang tidak bisa dibuktikan repo */
    '100% Data Privat',
    'Zero Auto-Debit',
    /* label kategori template Makro */
    'Forecasting',
    'Setup & integrations',
    'Security and privacy',
    'General',
    /* sisa janji model lama yang tidak boleh muncul lagi */
    ['support', 'catetind.com'].join('@'),
    'belum tersedia di checkout',
    'Mode langganan belum tersedia',
  ]

  it.each(forbidden)('tidak mengandung "%s"', (phrase) => {
    expect(serialized).not.toContain(phrase)
  })

  it('copy landing bebas em-dash dan "lu" - sapaan "lo" cuma di headline hero', () => {
    const copy = JSON.stringify({
      hero: LP_HERO,
      nav: LP_NAV,
      footer: LP_FOOTER,
      mission: LP_MISSION,
      pricing: LP_PRICING,
      faq: LP_FAQ,
      contact: LP_CONTACT,
    })
    expect(copy).not.toContain('\u2014')
    expect(copy).not.toMatch(/\blu\b/i)
    /* "kamu" tetap sapaan default seluruh halaman. H1 hero sengaja memakai
       "lo" sesuai permintaan pemilik produk, jadi satu-satunya pengecualian
       dikunci di sini supaya "lo" tidak menyebar tanpa keputusan sadar. */
    expect(copy).toMatch(/\bkamu\b/i)
    expect(LP_HERO.headlineBefore).toContain('buat lo yang ')
  })
})

/* ── PENANDA ANTAR-SECTION ──────────────────────────────────────────────────
   Nomor harus urut dan tidak boleh ada yang dobel; label dipakai garis pemisah
   di halaman, jadi cukup pendek dan tidak mengandung em-dash. */
describe('LANDING_SECTION_MARKERS', () => {
  it('memberi nomor urut dan label pendek untuk tiap batas section', () => {
    expect(Object.values(LANDING_SECTION_MARKERS)).toEqual([
      { index: '01', label: 'Kalkulator' },
      { index: '02', label: 'Fitur' },
      { index: '03', label: 'Harga' },
      { index: '04', label: 'FAQ' },
    ])
  })
})

/* ── PENGHITUNG PENGGUNA LIVE & NOTIFIKASI PEMBELIAN ─────────────────────────
   Angka & nama di sini harus bisa ditelusuri:
     · `startCount` = seed migrasi (234), bukan angka bebas di JSX;
     · nama paket di notifikasi dibaca dari `PLANS`;
     · pembelian nyata dipetakan apa adanya, nominal asing tidak dipaksa masuk
       tier yang tidak cocok. */
describe('LP_LIVE_SUBSCRIBERS', () => {
  it('titik awal sama dengan seed migrasi (234)', () => {
    expect(LP_LIVE_SUBSCRIBERS.startCount).toBe(234)
  })

  it('avatar memakai lima file WebP lokal 96px, bukan foto stok / PNG mentah', () => {
    const sources = LP_LIVE_SUBSCRIBERS.avatarPool.map((avatar) => avatar.src)
    expect(sources).toEqual([
      '/avatars/ava-1.webp',
      '/avatars/ava-2.webp',
      '/avatars/ava-3.webp',
      '/avatars/ava-4.webp',
      '/avatars/ava-5.webp',
    ])

    for (const avatar of LP_LIVE_SUBSCRIBERS.avatarPool) {
      const file = path.join(
        process.cwd(),
        'public',
        decodeURIComponent(avatar.src.replace(/^\//, '')),
      )
      expect(fs.existsSync(file), `${avatar.src} tidak ada`).toBe(true)
      /* Ukuran ikut dijaga: avatar dirender 28–36 px, jadi berkas 100 KB lebih
         berarti hero kehilangan bandwidth tanpa alasan. Batas 10 KB memberi
         ruang untuk avatar baru yang lebih detail tanpa membuka pintu ke PNG
         mentah 255–483 KB seperti sebelumnya. */
      const kb = fs.statSync(file).size / 1024
      expect(kb, `${avatar.src} terlalu besar (${Math.round(kb)} KB)`).toBeLessThan(10)
      /* bingkai avatar kini outline gelap tipis di komponen - data tidak
         membawa warna halo lagi */
      expect('tone' in avatar).toBe(false)
    }
  })

  it('label publik memakai 1.000+ orang, bukan seed database 234', () => {
    expect(LP_LIVE_SUBSCRIBERS.startCount).toBe(234)
    expect(LP_LIVE_SUBSCRIBERS.displayCount).toBe(1_000)
    expect(LP_LIVE_SUBSCRIBERS.displaySuffix).toBe('+')
    expect(LP_LIVE_SUBSCRIBERS.labelTail).toBe('orang udah pake')
  })
})

describe('notifikasi pembelian', () => {
  it('daftar contoh memakai nama paket kanon dari PLANS', () => {
    const canonical = new Set(PLANS.map((plan) => plan.name))
    const seeded = seededPurchaseNotifications()

    expect(seeded).toHaveLength(LP_PURCHASE_NOTIF.fallbackBuyers.length)
    for (const item of seeded) {
      expect(canonical.has(item.packageName)).toBe(true)
      expect(item.handle.startsWith('@')).toBe(true)
      expect(item.initial).toHaveLength(1)
      expect(item.city.trim().length).toBeGreaterThan(0)
      expect(item.tone.startsWith('bg-')).toBe(true)
    }
  })

  it('pool 600 unik: tidak ada handle ganda & kota beragam', () => {
    const buyers = LP_PURCHASE_NOTIF.fallbackBuyers
    const handles = buyers.map((buyer) => buyer.handle)
    const cities = new Set(buyers.map((buyer) => buyer.city))

    expect(handles.length).toBeGreaterThanOrEqual(500)
    expect(new Set(handles).size).toBe(handles.length)
    expect(cities.size).toBeGreaterThanOrEqual(30)
    for (const buyer of buyers) {
      expect(buyer.handle).toMatch(/^@[a-z0-9._]+$/)
      expect(buyer.city.trim().length).toBeGreaterThan(0)
      expect(buyer.tone.startsWith('bg-')).toBe(true)
    }
  })

  it('36 seed asli tetap di awal pool', () => {
    expect(LP_PURCHASE_NOTIF.fallbackBuyers[0]).toEqual({
      handle: '@rinajkt',
      city: 'Jakarta',
      tone: 'bg-mint',
    })
    expect(
      LP_PURCHASE_NOTIF.fallbackBuyers.some((buyer) => buyer.handle === '@zakif'),
    ).toBe(true)
  })

  it('tone dibagi rata (selisih maksimal 1)', () => {
    const counts = new Map<string, number>()
    for (const buyer of LP_PURCHASE_NOTIF.fallbackBuyers) {
      counts.set(buyer.tone, (counts.get(buyer.tone) ?? 0) + 1)
    }
    const values = [...counts.values()]
    expect(values).toHaveLength(4)
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1)
  })

  it('paket notifikasi hanya Waras 60% / Sultan 40% (tanpa Catet Aja)', () => {
    expect(randomPurchasePackageName(() => 0)).toBe('Paket Waras')
    expect(randomPurchasePackageName(() => 0.599)).toBe('Paket Waras')
    expect(randomPurchasePackageName(() => 0.6)).toBe('Paket Sultan')
    expect(randomPurchasePackageName(() => 0.999)).toBe('Paket Sultan')

    for (const roll of [0, 0.25, 0.59, 0.6, 0.8, 0.99]) {
      expect(randomPurchasePackageName(() => roll)).not.toBe('Paket Catet Aja')
    }
  })

  it('seed 600 memakai Waras 60% / Sultan 40%, tanpa Catet Aja', () => {
    const seeded = seededPurchaseNotifications()
    const waras = seeded.filter((item) => item.packageName === 'Paket Waras').length
    const sultan = seeded.filter((item) => item.packageName === 'Paket Sultan').length

    expect(waras).toBe(360)
    expect(sultan).toBe(240)
    expect(seeded.some((item) => item.packageName === 'Paket Catet Aja')).toBe(false)
  })

  it('pembelian Catet Aja tidak pernah masuk notifikasi', () => {
    const items = purchaseNotificationsFromPurchases(
      [{ name: 'Sinta', price: PLANS[0].lifetime, at: '2026-10-19T11:58:00Z' }],
      Date.parse('2026-10-19T12:00:00Z'),
    )
    expect(items).toEqual([])
  })

  it('pembelian nyata: harga tier cocok → nama paketnya; harga asing tidak dikarang', () => {
    const now = Date.parse('2026-10-19T12:00:00Z')
    const items = purchaseNotificationsFromPurchases(
      [
        { name: 'Rina', price: PLANS[1].lifetime, at: '2026-10-19T11:58:00Z' },
        { name: 'Budi', price: 555000, at: '2026-10-19T11:50:00Z' },
      ],
      now,
    )

    expect(items[0]).toMatchObject({
      handle: '@rina',
      packageName: 'Paket Waras',
      time: '2 menit lalu',
    })
    expect(items[1]).toMatchObject({
      handle: '@budi',
      packageName: 'paket CatetInd',
    })
  })

  it('nama kosong tidak menjadi handle palsu', () => {
    const [item] = purchaseNotificationsFromPurchases([{ name: '', price: 0, at: '' }], Date.now())
    expect(item.handle).toBe('@seseorang')
    expect(item.packageName).toBe('paket CatetInd')
    expect(item.time).toBe('baru aja')
  })
})

describe('jam tayang notifikasi (WIB)', () => {
  it('jam 2 pagi bukan jam rame', () => {
    /* 02:00 WIB = 19:00 UTC hari sebelumnya */
    expect(isPurchaseNotifPeak(new Date('2026-10-18T19:00:00Z'))).toBe(false)
    expect(isPurchaseNotifPeak(new Date('2026-10-18T20:30:00Z'))).toBe(false) // 03:30 WIB
  })

  it('tiga jendela jam rame: pagi, makan siang, malam', () => {
    expect(isPurchaseNotifPeak(new Date('2026-10-19T00:30:00Z'))).toBe(true) // 07:30 WIB
    expect(isPurchaseNotifPeak(new Date('2026-10-19T05:00:00Z'))).toBe(true) // 12:00 WIB
    expect(isPurchaseNotifPeak(new Date('2026-10-19T12:00:00Z'))).toBe(true) // 19:00 WIB
  })

  it('ujung jendela eksklusif (10:00 WIB = tutup)', () => {
    expect(isPurchaseNotifPeak(new Date('2026-10-19T02:59:00Z'))).toBe(true) // 09:59 WIB
    expect(isPurchaseNotifPeak(new Date('2026-10-19T03:00:00Z'))).toBe(false) // 10:00 WIB
  })

  it('wibMinutesOfDay membungkus tengah malam', () => {
    expect(wibMinutesOfDay(new Date('2026-10-18T17:00:00Z'))).toBe(0)
    expect(wibMinutesOfDay(new Date('2026-10-18T23:59:00Z'))).toBe(6 * 60 + 59)
  })
})

/* ── SEO HALAMAN UTAMA ───────────────────────────────────────────────────────
   Yang dikunci di sini adalah janji ke mesin pencari, bukan tampilan:
     · judul & deskripsi landing (dibaca `app/layout.tsx` DAN `app/page.tsx`);
     · canonical = `https://catetind.com`;
     · kartu pratinjau 1200×630 yang berkasnya BENAR-BENAR ada;
     · JSON-LD `SoftwareApplication` tanpa `aggregateRating` karangan, dengan
       harga yang dibaca dari `PLANS`;
     · empat fitur utama benar-benar jadi H2 (lewat data judul kartu).
   ────────────────────────────────────────────────────────────────────────── */

describe('LANDING_META - metadata halaman utama', () => {
  it('judul & deskripsi persis seperti yang dipakai layout dan landing', () => {
    expect(LANDING_META.title).toBe('CatetInd - Aplikasi Catet Keuangan 4 Detik, Tanpa Ribet')
    expect(LANDING_META.description).toBe(
      'Aplikasi keuangan buat kamu yang males nyatet. Voice note atau foto struk, 4 detik beres. Biar tau duit ke mana dan gaji ga cuma numpang lewat.',
    )
    /* judul ideal ≤ 60 karakter, deskripsi ≤ 160 - batas tampil di hasil Google */
    expect(LANDING_META.title.length).toBeLessThanOrEqual(60)
    expect(LANDING_META.description.length).toBeLessThanOrEqual(160)
  })

  it('canonical, siteName, dan locale memakai domain kanon', () => {
    expect(LANDING_META.ogUrl).toBe('https://catetind.com')
    expect(LANDING_META.ogSiteName).toBe('CatetInd')
    expect(LANDING_META.ogLocale).toBe('id_ID')
    expect(LANDING_META.ogTitle).toBe(LANDING_META.title)
    expect(LANDING_META.ogDescription).toBe(LANDING_META.description)
  })

  it('gambar pratinjau 1200×630 dan berkasnya ada', () => {
    expect(LANDING_META.ogImage).toBe('/og-image.png')
    expect(LANDING_META.ogImageWidth).toBe(1200)
    expect(LANDING_META.ogImageHeight).toBe(630)

    const file = path.join(process.cwd(), 'public', LANDING_META.ogImage.replace(/^\//, ''))
    expect(fs.existsSync(file), `${LANDING_META.ogImage} tidak ada`).toBe(true)

    /* baca IHDR PNG (byte 16-23) - memastikan rasio berkasnya benar, bukan
       hanya nama berkasnya. Regenerasi: `npm run landing:og-image`. */
    const png = fs.readFileSync(file)
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
    const width = png.readUInt32BE(16)
    const height = png.readUInt32BE(20)
    expect({ width, height }).toEqual({
      width: LANDING_META.ogImageWidth,
      height: LANDING_META.ogImageHeight,
    })
  })
})

describe('LANDING_SOFTWARE_APP - JSON-LD SoftwareApplication', () => {
  it('identitas produk sesuai halaman', () => {
    expect(LANDING_SOFTWARE_APP['@context']).toBe('https://schema.org')
    expect(LANDING_SOFTWARE_APP['@type']).toBe('SoftwareApplication')
    expect(LANDING_SOFTWARE_APP.name).toBe('CatetInd')
    expect(LANDING_SOFTWARE_APP.url).toBe('https://catetind.com')
    expect(LANDING_SOFTWARE_APP.inLanguage).toBe('id-ID')
    expect(LANDING_SOFTWARE_APP.applicationCategory).toBe('FinanceApplication')
    expect(LANDING_SOFTWARE_APP.operatingSystem).toBe('Web, iOS, Android (PWA)')
  })

  it('featureList memuat empat fitur utama yang juga jadi H2', () => {
    const features = LANDING_SOFTWARE_APP.featureList
    expect(features).toHaveLength(5)
    for (const keyword of ['voice note', 'struk', 'jatah jajan harian', 'Minca']) {
      expect(features.some((feature) => feature.toLowerCase().includes(keyword.toLowerCase()))).toBe(
        true,
      )
    }
    expect(features.some((feature) => /tanpa langganan/i.test(feature))).toBe(true)
  })

  it('harga offer DIBACA dari PLANS - bukan angka kedua', () => {
    const offers = LANDING_SOFTWARE_APP.offers
    const prices = PLANS.map((plan) => plan.lifetime)

    expect(offers['@type']).toBe('AggregateOffer')
    expect(offers.priceCurrency).toBe('IDR')
    expect(offers.offerCount).toBe(PLANS.length)
    expect(Number(offers.lowPrice)).toBe(Math.min(...prices))
    expect(Number(offers.highPrice)).toBe(Math.max(...prices))
    expect(offers.lowPrice).toBe('79000')
    expect(offers.highPrice).toBe('199000')
  })

  it('tidak mengarang aggregateRating', () => {
    expect('aggregateRating' in LANDING_SOFTWARE_APP).toBe(false)
    expect(JSON.stringify(LANDING_SOFTWARE_APP)).not.toContain('aggregateRating')
  })

  it('screenshot menunjuk aset yang ada di public', () => {
    expect(LANDING_SOFTWARE_APP.screenshot).toHaveLength(1)
    const url = LANDING_SOFTWARE_APP.screenshot[0]
    expect(url.startsWith('https://catetind.com/')).toBe(true)

    const file = path.join(process.cwd(), 'public', url.replace('https://catetind.com/', ''))
    expect(fs.existsSync(file), `${url} tidak ada`).toBe(true)
  })
})

describe('LANDING_SITE_ENTITY - JSON-LD entitas merek', () => {
  const [organization, website] = LANDING_SITE_ENTITY['@graph']

  it('Organization menyebut merek + ejaan yang benar-benar dipakai orang', () => {
    expect(LANDING_SITE_ENTITY['@context']).toBe('https://schema.org')
    expect(organization['@type']).toBe('Organization')
    expect(organization.name).toBe('CatetInd')
    expect(organization.url).toBe('https://catetind.com')
    for (const variant of ['Catet Ind', 'Catetind', 'Catet Indonesia']) {
      expect(organization.alternateName).toContain(variant)
    }
  })

  it('sameAs hanya akun yang juga ditautkan footer landing', () => {
    /* Aturan yang dijaga: entitas tidak boleh mengklaim akun yang bukan milik
       produk. Satu-satunya akun sosial resmi adalah yang tertaut di footer. */
    const connected = LP_FOOTER.columns.find((column) => column.title === 'Terhubung')
    const footerHrefs = connected?.links.map((link) => link.href) ?? []

    expect(organization.sameAs).toEqual(['https://instagram.com/catetind'])
    for (const href of organization.sameAs) expect(footerHrefs).toContain(href)
  })

  it('logo & email menunjuk aset/alamat yang benar-benar ada', () => {
    expect(organization.logo).toBe('https://catetind.com/icon.png')
    const icon = path.join(process.cwd(), 'app', 'icon.png')
    expect(fs.existsSync(icon), 'app/icon.png tidak ada').toBe(true)

    const [contact] = organization.contactPoint
    expect(contact.email).toBe(LP_SUPPORT_EMAIL)
  })

  it('WebSite adalah penerbit-terhubung ke Organization yang sama', () => {
    expect(website['@type']).toBe('WebSite')
    expect(website.name).toBe('CatetInd')
    expect(website.url).toBe('https://catetind.com')
    expect(website.inLanguage).toBe('id-ID')
    expect(website.publisher['@id']).toBe(organization['@id'])
  })
})

describe('LP_MISSION - judul tiap fitur memuat kata kuncinya', () => {
  const titles = LP_MISSION.cards.map((card) => card.title.toLowerCase())

  it.each([
    ['voice note', 'voice note'],
    ['scan struk', 'scan struk'],
    ['jatah harian', 'jatah jajan harian'],
    ['Minca', 'minca'],
  ])('ada H2 fitur yang menyebut "%s"', (_label, keyword) => {
    expect(titles.some((title) => title.includes(keyword))).toBe(true)
  })
})
