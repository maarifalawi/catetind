import type { MetadataRoute } from 'next'
import { SITE_ORIGIN } from '@/lib/site'

/**
 * Sitemap - peta halaman PUBLIK yang layak diindeks. Ditautkan dari
 * `app/robots.ts` (`Sitemap: https://catetind.com/sitemap.xml`).
 *
 * ISI SENGAJA PENDEK. Yang masuk HANYA halaman publik yang layak diindeks:
 *   • halaman app TIDAK dimasukkan - isinya data pribadi user dan tidak punya
 *     `noindex` sendiri (`/wallet`, `/settings`, …);
 *   • halaman yang sudah `robots: noindex` di metadata-nya TIDAK dimasukkan
 *     (`/login`, `/login/verify`, `/registered`, `/checkout/bayar`,
 *     `/checkout/selesai`, `/join/[code]`, `/share/[id]`) - sitemap dan metadata
 *     tidak boleh saling bertentangan;
 *   • route dinamis (`/share/[id]`, `/join/[code]`) juga tidak bisa didaftar
 *     karena isinya per-user;
 *   • `/welcome` TIDAK didaftar lagi - halaman itu sudah dihapus dan sekarang
 *     301 ke `/` (`next.config.mjs`). Mendaftarkannya di sini dulu membuat
 *     Google mengindeks dua halaman merek sekaligus, dan yang tampil di hasil
 *     pencarian "catetind" justru halaman yang tidak dipakai.
 *
 * `lastModified` diisi tanggal tinjauan konten yang SEBENARNYA (bukan
 * `new Date()` yang selalu "sekarang"): Google memakai tanggal yang terus
 * berubah tanpa perubahan isi sebagai sinyal lemah, bukan sinyal recrawl.
 * Perbarui konstanta ini setiap kali copy halaman benar-benar berubah.
 *
 * Halaman di bawah ini juga WAJIB punya `alternates.canonical` sendiri: root
 * layout (`app/layout.tsx`) memasang canonical = beranda, jadi halaman yang
 * tidak menimpanya akan dibaca Google sebagai duplikat beranda.
 */

/** tanggal copy halaman publik terakhir benar-benar diubah */
const CONTENT_REVIEWED = new Date('2026-12-01T00:00:00.000Z')

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_ORIGIN}/`,
      changeFrequency: 'monthly',
      priority: 1,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/contact`,
      changeFrequency: 'monthly',
      priority: 0.8,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/changelog`,
      changeFrequency: 'weekly',
      priority: 0.6,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/checkout`,
      changeFrequency: 'monthly',
      priority: 0.9,
      lastModified: CONTENT_REVIEWED,
    },
    /* `/bantuan` = Pusat Bantuan publik. `/help` & `/install` TIDAK didaftar:
       keduanya halaman app di balik gerbang sesi, jadi crawler hanya akan
       menerima redirect ke /login. */
    {
      url: `${SITE_ORIGIN}/bantuan`,
      changeFrequency: 'monthly',
      priority: 0.7,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/privacy`,
      changeFrequency: 'yearly',
      priority: 0.4,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/terms`,
      changeFrequency: 'yearly',
      priority: 0.4,
      lastModified: CONTENT_REVIEWED,
    },
    {
      url: `${SITE_ORIGIN}/security`,
      changeFrequency: 'yearly',
      priority: 0.4,
      lastModified: CONTENT_REVIEWED,
    },
  ]
}
