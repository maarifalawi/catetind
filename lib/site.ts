/* ── SATU SUMBER ALAMAT SITUS ─────────────────────────────────────────────────
   Sebelum file ini ada, domain ditulis ulang di enam tempat — dan satu di
   antaranya (`lib/data/joint-invite.ts`) memakai `catetind.app`, sehingga
   undangan Joint Wallet yang dibagikan lewat WhatsApp mendarat di domain yang
   BERBEDA dari tautan share & referral produk yang sama. Sekarang seluruh
   alamat absolut diturunkan dari sini, jadi mustahil ada dua domain lagi.

   Dua bentuk sengaja dipisah karena keduanya memang dipakai untuk hal berbeda:
     • `SITE_ORIGIN` — dengan skema, untuk tautan yang BENAR-BENAR DIKIRIM
       (Web Share API, clipboard, `og:url`, redirect email).
     • `SITE_DOMAIN` — tanpa skema, untuk tautan yang DITAMPILKAN di UI supaya
       ringkas dibaca di kotak mono (pola `buildShareLinkText`).

   File ini murni (tanpa React) supaya boleh diimpor `lib/data/*`.
   ────────────────────────────────────────────────────────────────────────── */

/** origin kanon, mis. dipakai `siteUrl('/install')` → `https://catetind.com/install` */
export const SITE_ORIGIN = 'https://catetind.com'

/** domain kanon tanpa skema — untuk teks link yang ditampilkan ke user */
export const SITE_DOMAIN = 'catetind.com'

/* ── VERIFIKASI KEPEMILIKAN GOOGLE SEARCH CONSOLE ────────────────────────────
   Token dari Google Search Console. Google memakai SATU token yang sama untuk
   semua metode verifikasi, jadi nilai ini sah dipakai sebagai:
     · isi TXT record DNS (`google-site-verification=<token>`), DAN
     · `<meta name="google-site-verification" content="<token>">` di beranda
       (dipasang `app/layout.tsx` lewat `verification.google`).

   Kenapa dipasang di kode walau bisa lewat DNS saja: kalau record DNS hilang
   karena nameserver/provider/akun berganti, tag ini menyelamatkan status
   pemilik tanpa perlu deploy ulang — dan Google memeriksa ulang kepemilikan
   secara berkala (`Google Site Verifier`).

   Token ini BUKAN rahasia: ia memang tampil di HTML publik setiap pengunjung.
   Jangan tertukar dengan kunci API. JANGAN dihapus selama property Search
   Console masih dipakai — tag yang hilang membuat akses ke data hilang setelah
   masa tenggang. */
export const GOOGLE_SITE_VERIFICATION = 'dAS17TD4_ZMhoJlndnw52ocVHaDaHFvEAHUrfE5N0dQ'

/** URL absolut untuk satu jalur internal (`path` boleh tanpa atau dengan `/`) */
export function siteUrl(path: string): string {
  return `${SITE_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`
}
