/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  /* ── `/welcome` DIHAPUS SEBAGAI HALAMAN — 301 KE BERANDA ────────────────────
     `/welcome` dulu halaman depan editorial gelap, tetapi sejak landing baru
     hidup di `/` ia tidak dipakai satu tautan pun: `PublicNavbar` (satu-satunya
     komponen yang logo-nya menunjuk ke sana) sudah tidak dipakai halaman mana
     pun. Yang tersisa hanyalah entri sitemap `priority 0.9` — akibatnya Google
     mengindeksnya sebagai halaman merek KEDUA dan menampilkannya di hasil
     pencarian "catetind" alih-alih beranda.

     `statusCode: 301` dipakai (bukan `permanent: true` yang menghasilkan 308)
     supaya sinyal & otoritas halaman lama benar-benar pindah ke `/`. Redirect
     di berkas ini dieksekusi SEBELUM middleware dan SEBELUM filesystem route,
     jadi aturan ini menang walau folder rutenya masih ada di disk.

     `/welcome` sengaja DIPERTAHANKAN di `PUBLIC_ROUTES` (`lib/public-routes.ts`):
     kalau suatu hari aturan ini hilang, permintaan tidak jatuh ke
     `307 /login?next=/welcome` yang membingungkan pengunjung. */
  async redirects() {
    return [
      {
        source: '/welcome',
        destination: '/',
        statusCode: 301,
      },
    ]
  },
  typescript: {
    // Gerbang tipe ikut nyala di build (task 25). `pnpm exec tsc --noEmit` sudah
    // bersih, jadi build tidak boleh lolos dengan tipe rusak. Kalau build nanti
    // gagal karena tipe, PERBAIKI tipenya — jangan matikan gerbang ini lagi.
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
