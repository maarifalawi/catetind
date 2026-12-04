/* ── KEPADATAN FORM TRANSAKSI ("mode rapat" saat keyboard terbuka) ────────────
   KENAPA ATURAN INI ADA. Di HP, begitu field nominal difokuskan (engine memang
   auto-focus saat panel dibuka), keyboard menutupi 40-50% layar. Form lengkap
   — pil tipe + nominal + kategori + sumber dompet + catatan + baris tombol —
   butuh ±400-430px, sedangkan ruang yang benar-benar terlihat di iPhone kecil
   tinggal ±200-260px. Hasilnya (keluhan pemilik produk, 4 Des 2026): tombol
   Catat "kepotong", dan form harus digulir untuk sampai ke kategori/dompet.

   Jawabannya BUKAN menyembunyikan fitur, melainkan MENGEPATKAN bentuk kontrol
   yang sama selama user mengetik nominal:
     · label kecil di atas pemilih disembunyikan (nama pilihannya sudah
       menjelaskan dirinya: "Makanan", "BCA");
     · kategori & sumber dompet duduk berdampingan dalam satu baris;
     · kolom catatan (opsional) disembunyikan — bisa diisi setelah "Detail";
     · baris tombol tetap menempel di dasar sheet.

   ATURANNYA MURNI & DIKUNCI TEST di `transaction-form-density.test.ts`, karena
   salah menentukan kondisi di sini berarti mengubah form di tempat yang salah:
     · hanya `layout="sheet"` (mobile). Modal web & sheet lain memakai
       `layout="dialog"` — tampilannya tidak boleh bergeser satu piksel pun;
     · hanya MODE TAMBAH. Di mode edit yang perlu dibetulkan justru
       kategori/dompet/tanggal, jadi menyembunyikan label & catatan di situ
       melawan tujuan sheet-nya;
     · hanya kalau TIDAK ada field tambahan (halaman Dompet Bersama): di sana
       form memang sengaja ringkas supaya pemilih pembagian tetap terlihat;
     · hanya selama field nominal DIFOKUS — itulah penanda jujur "keyboard
       sedang terbuka". Saat blur (keyboard turun), form penuh kembali sendiri. */
export interface TransactionFormDensityInput {
  /** layout engine: 'sheet' = bottom sheet mobile, 'dialog' = modal web/sheet lain */
  layout: 'sheet' | 'dialog'
  /** field nominal sedang fokus = keyboard virtual kemungkinan besar terbuka */
  amountFocused: boolean
  /** engine sedang di MODE EDIT (form terisi data lama) */
  editing: boolean
  /** shell mengirim `extraFields` (mis. pemilih pembagian Dompet Bersama) */
  hasExtraFields: boolean
  /**
   * viewport SEMPIT (< lg, sama dengan `useIsBottomSheet`). Wajib: bottom sheet
   * ini juga dipakai di dashboard DESKTOP (kartu Cash Flow, HUD harian, Riwayat
   * kosong). Di sana tidak ada keyboard yang menutupi layar, jadi form penuh
   * tetap bentuk yang benar — mode rapat hanya untuk layar HP.
   */
  narrowViewport: boolean
}

/**
 * true = pakai tata letak RAPAT (satu layar tanpa gulir saat mengetik nominal).
 * Lihat blok komentar di atas untuk alasan tiap syarat.
 */
export function shouldCompactTransactionForm(input: TransactionFormDensityInput): boolean {
  if (input.layout !== 'sheet') return false
  if (!input.narrowViewport) return false
  if (input.editing) return false
  if (input.hasExtraFields) return false
  return input.amountFocused
}

/**
 * true = baris tombol (📸 / Catat / 🎤) menempel di dasar area gulir, jadi ia
 * TIDAK PERNAH ikut tergulir keluar layar. Hanya berlaku di `layout="sheet"`;
 * dialog web sudah punya panel sendiri yang tingginya cukup.
 */
export function shouldPinTransactionActions(layout: 'sheet' | 'dialog'): boolean {
  return layout === 'sheet'
}
