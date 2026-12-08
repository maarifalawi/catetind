/* ── DAFTAR ROUTE PUBLIK / PRE-APP (satu sumber, empat gerbang) ───────────────
   Daftar ini dipakai EMPAT gerbang global:

     • `middleware.ts` - gerbang SESI: semua route di luar daftar ini wajib
       punya sesi Supabase yang sudah diverifikasi (`/app`, `/wallet`, dst.);
     • `middleware.ts` + `lib/subscription/app-access.ts` - gerbang PAKET:
       semua route di luar daftar ini juga wajib punya paket aktif; user yang
       belum membayar dialihkan ke `/checkout`;
     • `SubscriptionGateProvider` - jangan mengunci input di halaman yang user
       belum tentu punya langganan (mis. dia sedang MEMBAYAR di /checkout);
     • `AppLockProvider` - jangan menahan user di balik layar kunci PIN di
       halaman yang memang pintu masuk (kalau ditahan, user yang lupa PIN tidak
       punya jalan masuk sama sekali).

   Sebelum paket 39 daftarnya cuma ada di dalam `subscription-gate-provider.tsx`.
   Karena sekarang dipakai dua tempat, isinya dipindah ke file murni ini dan
   yang lama tetap di-export (kompatibilitas pemanggil + nama yang sudah
   menyebar di komentar), supaya tidak pernah ada dua daftar yang beda isi.
   ────────────────────────────────────────────────────────────────────────── */

import { matchesRoute } from './route-match'

export const PUBLIC_ROUTES = [
  /* Landing page publik di ROOT - pengunjungnya belum tentu punya akun, jadi
     kedua gerbang global (langganan & kunci PIN) harus dilewati di sini.
     Pencocokan `/` sengaja EXACT: matcher di `isPublicRoute` memakai
     `=== route || startsWith(route + '/')`, jadi `/` tidak ikut menyerap `/app`,
     `/wallet`, dst. */
  '/',
  /* Halaman "Terima kasih" setelah registrasi dari landing - user baru saja
     mendaftar, ia belum bisa login/berlangganan, jadi gerbang pun dilewati. */
  '/registered',
  /* Halaman kontak (Milestone C) - form membuka WhatsApp/email, bukan alur
     bayar. Pengunjungnya belum tentu punya akun, jadi gerbang sesi/PIN
     dilewati. */
  '/contact',
  /* Pusat Bantuan PUBLIK (`/bantuan`) - artikel bantuan + jalan kontak tanpa
     sidebar/data app. Ini tujuan tautan "Emailmu nggak ketemu? Kabarin kami di
     Pusat Bantuan" di `/login`, landing, dokumen legal, dan 404.
     PENTING: `/help` (Pusat Bantuan DI DALAM app) TIDAK pernah masuk daftar
     ini. Ia memakai `ScreenShell` - sidebar Dompet/Budget/Insight - jadi
     membukanya untuk anonim berarti membocorkan navigasi app sebelum login. */
  '/bantuan',
  /* Changelog publik - riwayat rilis produk, dibaca sebelum orang punya akun. */
  '/changelog',
  /* `/welcome` BUKAN halaman lagi: ia sudah 301 ke `/` (`next.config.mjs`) dan
     berkas rutenya dihapus. Entri ini SENGAJA dipertahankan supaya kalau
     redirect itu suatu hari hilang, permintaan tidak jatuh ke
     `307 /login?next=/welcome` - pengunjung lama yang membuka tautan `/welcome`
     tetap dilayani sebagai rute publik, bukan dianggap pelanggaran sesi. */
  '/welcome',
  '/login',
  '/checkout',
  '/privacy',
  '/terms',
  '/security',
  '/join',
  '/share',
] as const

/* `/install` SENGAJA TIDAK ada di daftar ini walau bisa dibuka tanpa akun.
   Panduan install adalah halaman APP: ia terdaftar di `NAV_GROUPS`
   (`lib/navigation.ts`) dan tampil di sidebar/bottom-nav - sama seperti
   `/help` yang juga tidak publik. Sebelumnya ia ada di sini SEMENTARA
   navigasi app-nya tetap tampil: dua aturan berbeda untuk satu halaman. */

/** true kalau pathname berada di (atau di bawah) halaman publik/pre-app */
export function isPublicRoute(pathname: string): boolean {
  /* SATU aturan pencocokan untuk semua daftar rute (`lib/route-match.ts`):
     batas segmen, bukan awalan string mentah. Dengan begitu `/joint`
     (Dompet Bersama) tidak pernah dianggap sebagai `/join` (undangan publik). */
  return PUBLIC_ROUTES.some((route) => matchesRoute(pathname, route))
}

/* ── RUTE YANG DIKECUALIKAN DARI GERBANG PROVIDER (bukan dari gerbang sesi) ──
   `/app/onboarding` WAJIB login (jadi TIDAK ada di `PUBLIC_ROUTES`), tapi ia
   juga tidak boleh dikunci oleh gerbang langganan/PIN: ini langkah pertama
   setelah akun dibuat, sebelum user sempat memilih paket. Dulu pengecualian ini
   menumpang di `PUBLIC_ROUTES`; sekarang dipisah supaya gerbang SESI di
   middleware bisa tegas tanpa memenjarakan user baru di layar onboarding.

   `/admin` ikut di sini karena alasan yang sama: Dashboard Admin dijaga oleh
   daftar email admin di server (bukan oleh paket), jadi gerbang langganan, FAB
   AI, dan layar kunci PIN tidak boleh menutupinya. Ia TETAP bukan rute publik -
   gerbang sesi middleware berlaku penuh. */
export const PROVIDER_EXEMPT_ROUTES = [...PUBLIC_ROUTES, '/app/onboarding', '/admin'] as const

/** true kalau pathname bebas dari gerbang langganan & kunci PIN */
export function isProviderExemptRoute(pathname: string): boolean {
  return PROVIDER_EXEMPT_ROUTES.some((route) => matchesRoute(pathname, route))
}
