/* ── COPY: KEPATUHAN DATA - Export & Hapus Akun ──────────────────────────────
   Dua fitur yang paling banyak "dijanjikan" aplikasi keuangan dan paling sering
   bohong: (1) "unduh datamu" yang tidak pernah menghasilkan file, dan (2) "hapus
   akun" yang cuma menyembunyikan menu. Semua kalimatnya ditinggal di sini (aturan
   repo: nol string user-facing di JSX) supaya bisa dibaca sebagai satu janji.

   App ini berjalan penuh di produksi dengan database sungguhan: baris dompet,
   catatan, tagihan, dan seterusnya hidup di server, dan "Hapus Akun" benar-benar
   menjalankan RPC `catetind_delete_account_data` (menghapus baris akun + akun
   login-nya). Jadi copy di sini tidak boleh lagi mengaku aplikasinya cuma demo
   atau menjanjikan angka contoh, semuanya harus sesuai yang terjadi.

   Gaya: santai, satu kalimat, tanpa basa-basi dan tanpa hiasan. */

/** kata kunci konfirmasi hapus akun - huruf besar, mudah diketik ulang, tidak ambigu */
export const DELETE_ACCOUNT_KEYWORD = 'HAPUS AKUN'

/**
 * Cocokkan kata kunci konfirmasi. Sengaja toleran terhadap kapital & spasi
 * berlebih (user mengetik di HP), tapi TIDAK toleran terhadap kesalahan kata:
 * keputusan ini tidak bisa dibatalkan, jadi harus benar-benar ketik.
 */
export function matchesDeleteKeyword(value: string): boolean {
  return value.trim().replace(/\s+/g, ' ').toUpperCase() === DELETE_ACCOUNT_KEYWORD
}

/* ── 1. KEBIJAKAN RETENSI (ditulis di UI, bukan disembunyikan di komentar) ────
   Empat baris ini menjawab pertanyaan yang paling sering muncul saat user mau
   menghapus akun: "apa yang hilang", "apa yang tersisa", dan "apakah masih ada
   salinannya". Semuanya menyebut keadaan yang BENAR-BENAR terjadi di produksi. */

export const RETENTION_POLICY = {
  title: 'Apa yang terjadi saat dihapus',
  detailLabel: 'Detail',
  points: [
    {
      icon: 'device' as const,
      title: 'Langsung hilang dari app',
      body: 'Catatan, dompet, saldo, hutang/piutang, target, kode undangan, PIN, dan antrean catatan offline.',
    },
    {
      icon: 'database' as const,
      title: 'Cache perangkat dikosongkan',
      body: 'Penyimpanan lokal tempat catatan disimpan dihapus, bukan cuma dikosongkan isinya.',
    },
    {
      icon: 'server' as const,
      title: 'Database ikut dihapus',
      body: 'Dompet, catatan, tagihan, celengan, dan pengaturanmu dihapus dari database, termasuk akun login-nya.',
    },
    {
      icon: 'lock' as const,
      title: 'Yang tersisa',
      body: 'Satu penanda "sudah dihapus" di perangkat ini, tanpa nominal dan tanpa catatan.',
    },
  ],
} as const

export const DELETE_ACCOUNT_COPY = {
  /* kartu di panel Keamanan & Privasi: judul + tombol saja. Akibatnya disebut
     oleh daftar retensi tepat di atasnya dan oleh dua lapis dialog di bawah
     (tulis `HAPUS AKUN`, lalu konfirmasi terakhir) - tidak diulang di sini. */
  cardTitle: 'Hapus Akun',
  cardCta: 'Hapus Akun Saya',
  /* lapis 1 - apa yang terjadi + tulis kata kunci */
  dialogOneTitle: 'Hapus akun dan semua datanya?',
  dialogOneLead: 'Ketiga hal ini terjadi bersamaan dan tidak bisa dibatalkan:',
  dialogOneSteps: [
    'Catatan, dompet, dan pengaturan di akun ini dihapus.',
    'Cache di perangkat ini dikosongkan.',
    'Akun login-nya ikut dihapus, lalu kamu kembali ke halaman masuk.',
  ],
  keywordLabel: `Ketik ${DELETE_ACCOUNT_KEYWORD} untuk lanjut`,
  keywordPlaceholder: DELETE_ACCOUNT_KEYWORD,
  downloadFirstLead: 'Mau simpan salinannya dulu?',
  downloadFirstCta: 'Unduh Data Saya (JSON)',
  downloadFirstHint:
    'File JSON-nya berisi dompet, seluruh baris ledger, hutang/piutang, celengan, dan pengaturan privasimu.',
  continueCta: 'Lanjut Hapus',
  cancelCta: 'Batal',
  /* lapis 2 - konfirmasi terakhir, setelah kata kuncinya benar */
  dialogTwoTitle: 'Konfirmasi terakhir',
  dialogTwoBody: 'Kesempatan terakhir. Setelah ini datanya nggak bisa dikembalikan.',
  dialogTwoCta: 'Ya, Hapus Permanen',
  cancelTwoCta: 'Simpan Dataku',
  busyLabel: 'Menghapus…',
  /* hasil */
  doneTitle: 'Akun dan datanya sudah dihapus',
  doneDescription: 'Kamu diarahkan ke halaman masuk.',
  idbBlockedTitle: 'Sebagian penghapusan tertutup tab lain',
  idbBlockedDescription:
    'Penyimpanan lokal masih dipakai tab CatetInd lain. Tutup tab lainnya, lalu ulangi penghapusan.',
  sessionFailedTitle: 'Sesi tidak bisa diakhiri',
  sessionFailedDescription:
    'Datanya sudah dihapus, tapi sesi gagal ditutup. Muat ulang halaman, lalu keluar sekali lagi.',
} as const

/* ── 2. PANEL EXPORT DATA SAYA (/settings/data) ─────────────────────────────
   Satu tombol, satu janji: filenya keluar di perangkat user sendiri. Tidak ada
   jalur email, karena mengirim email butuh layanan pengirim yang belum ada dan
   tombol yang mengaku "sudah dikirim" adalah kebohongan yang paling gampang
   diperiksa user (inbox-nya kosong). */

export const EXPORT_DATA_COPY = {
  title: 'Export Data Saya',
  cardTitle: 'Isi filenya apa saja?',
  includes: [
    'Dompet & saldo',
    'Dompet yang sudah kamu hapus (ditandai)',
    'Semua baris ledger, termasuk yang dihapus (ditandai)',
    'Hutang & piutang + riwayat bayarnya',
    'Celengan & target bulanan',
    'Pengaturan privasi di perangkat ini',
  ],
  metadataNote: 'Plus metadata: waktu ekspor, versi skema, dan jumlah baris.',
  downloadCta: 'Unduh File JSON',
  preparingCta: 'Menyiapkan file…',
  downloadedTitle: (fileName: string) => `Tersimpan: ${fileName}`,
  downloadedDescription: (wallets: number, rows: number) =>
    `${wallets} dompet & ${rows} baris ledger ikut di dalamnya.`,
  failedTitle: 'File nggak bisa disiapkan di sini',
  failedDescription: 'Browser ini menolak unduhan. Coba buka di tab biasa (bukan mode privasi ketat).',
} as const

/* ── 3. KEADAAN KOSONG SETELAH AKUN DIHAPUS (dipakai Home) ───────────────────
   Satu judul, satu kalimat, satu tombol. Tidak ada penjelasan tambahan: yang
   perlu dibaca user cuma apa yang terjadi dan apa langkah berikutnya. */

export const EMPTY_ACCOUNT_COPY = {
  title: 'Akun ini kosong',
  body: 'Semua data di akun ini sudah kamu hapus.',
  cta: 'Mulai dari awal',
} as const

/* ── 4. KEADAAN KOSONG AKUN BARU (BUKAN "sudah dihapus") ─────────────────────
   Ditemukan dari uji pakai nyata: user baru menyelesaikan onboarding (mengisi
   dompet + saldo awal), lalu Home menampilkan "Akun ini kosong, datanya sudah
   dihapus". Kalimat itu milik alur Hapus Akun - untuk akun baru ia klaim palsu,
   dan efeknya bukan cuma salah teks: user mengira datanya hilang.

   Karena itu keadaan kosong dibedakan lewat penanda `purged` di snapshot uang:
     · `purged` true  → `EMPTY_ACCOUNT_COPY` (janji Hapus Akun, apa adanya);
     · akun baru/baru-onboarding → copy di bawah: sebut langkah berikutnya tanpa
       menuduh ada data yang dihapus.

   `href` sengaja halaman Dompet: di sana ada form Tambah Dompet yang sudah teruji. */
export const FRESH_ACCOUNT_COPY = {
  title: 'Belum ada dompet',
  body: 'Tambah satu dompet biar saldomu kebaca.',
  cta: 'Tambah Dompet',
  href: '/wallet',
} as const
