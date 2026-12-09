# Isi Data Satu Akun (akun konten)

> **Untuk siapa:** akun yang dipakai merekam konten atau review, bukan akun
> pelanggan. **Alat:** `scripts/supabase/isi-data-akun.mjs`
> (`pnpm supabase:isi-data`).

## Kenapa lewat server, bukan lewat layar app

Saat login, app membaca **Supabase sebagai sumber otoritatif**
(`lib/money/store.ts` → `readRemoteMoney()` lalu `mergeWithRemote()`). Karena
itu data yang ditulis ke database muncul di perangkat mana pun, tanpa env demo,
dan tanpa menambah jalur tulis baru di dalam aplikasi.

Yang **tidak** berubah: nol migrasi, nol kode app, nol mock baru. Script hanya
menulis baris ke tabel yang sudah ada, memakai aturan angka yang sama dengan
app:

- saldo dompet = `opening` + Σ efek baris ledger (`lib/money/ledger.ts`), tidak
  ada kolom saldo yang ditulis langsung;
- transfer dua sisi wajib seimbang (`counter_wallet_id`); setoran celengan
  ditulis sebagai transfer **satu sisi** persis seperti `contributeToFund()`;
- pelunasan utang menulis `debt_payment` (uang keluar), pelunasan piutang
  menulis `receivable_payment` (uang masuk);
- setiap baris punya `client_tx_id` unik, jadi menjalankan ulang tidak
  menggandakan catatan.

## Cara pakai

```bash
# 1. lihat rencana + pemeriksaan angka, tidak menulis apa pun
pnpm supabase:isi-data -- --email=al@gmail.com --dry-run

# 2. tulis (menghapus baris domain lama lebih dulu, dompet TIDAK dihapus)
pnpm supabase:isi-data -- --email=al@gmail.com --reset

# 3. cek ulang kapan saja: baca balik server vs hitungan klien
pnpm supabase:isi-data -- --email=al@gmail.com --verify
```

Opsi lain:

| Opsi | Arti |
|---|---|
| `--email=<email>` | akun tujuan (default `al@gmail.com`) |
| `--bulan=<n>` | jumlah bulan penuh sebelum bulan berjalan (default `2`) |
| `--hari-ini=<ISO>` | jangkar tanggal, mis. `--hari-ini=2026-12-08` |
| `--nama=<nama>` | nama panggilan yang ditulis ke `profiles.nickname` |
| `--reset` | hapus baris domain akun ini dulu |
| `--dry-run` | cetak rencana, tidak menulis |
| `--verify` | hanya membaca dan membandingkan |

Script **menolak menulis** kalau akun sudah punya baris ledger dan `--reset`
tidak disebut. Pagar ini mencegah dua cerita bercampur dalam satu akun.

## Rentang tanggal

`--bulan=2` berarti **dua bulan penuh sebelum bulan berjalan + bulan berjalan
sampai hari ini**. Dijalankan 9 Desember 2026 → data 1 Oktober 2026 s.d.
9 Desember 2026. Tanggal dihitung dari tanggal perangkat, jadi menjalankan
ulang bulan depan tetap menghasilkan "2 bulan terakhir", bukan rentang basi.

Transaksi di **hari berjalan** dipotong pada jam sekarang: tidak ada catatan
"jam 18:10" saat script dijalankan pagi.

## Yang ditulis

| Tabel | Isi |
|---|---|
| `profiles` | `nickname` |
| `user_settings` | `money` (pemasukan, cicilan, gajian, periode), `onboarding` (penanda selesai + dompet awal), `budgets` (limit kategori), `monthly_targets` (target + riwayat) |
| `wallets` | 3 dompet yang sudah ada dipakai apa adanya + GoPay, ShopeePay, Tunai |
| `ledger_rows` | ± 205 baris: gaji 3x, freelance 3x, pengeluaran harian, tagihan (bulan lalu), pindah dana, setoran celengan, cicilan, piutang |
| `bills` | 6 tagihan rutin dengan `due_day` tersebar |
| `goals` + `goal_contributions` | 3 celengan + setoran tiap bulan |
| `investments` + `asset_transactions` | 3 aset: baris beli + pembaruan harga tiap bulan |
| `debts` + `debt_payments` | Kredivo, utang teman, satu piutang, plus cicilannya |
| `physical_assets` | laptop, motor, HP |
| `joint_wallets` + `joint_members` + `joint_transactions` | 1 kantong bersama + 11 catatan |
| `notifications` | 9 notifikasi (tagihan, celengan, budget, joint), campuran terbaca |
| `ai_usage` | kuota AI per bulan (chat, categorize, ocr, voice, recap) |

## Angka cerita (bisa diubah)

Semua angka ada di blok `STORY`, `BILLS`, `GOALS`, `INVESTMENT_PLAN`,
`DEBT_PLAN`, `PHYSICAL_ASSETS`, dan `JOINT_TRANSACTIONS` di dalam script.

Persona bawaan: gaji **Rp 12.500.000** masuk Mandiri tanggal 1, side income
freelance 3 kali, kos Rp 2.200.000, auto-save Rp 2.500.000 per bulan ke Jago,
setoran 3 celengan Rp 1.850.000 per bulan, cicilan Kredivo Rp 1.100.000, dan
satu piutang yang sebagian sudah diterima.

## Batas jujur yang perlu dibaca

1. **Status "Lunas" tagihan hidup di perangkat, bukan di server.** Tabel `bills`
   tidak punya kolom status bayar (`toBill()` di
   `lib/supabase/domain-mappers.ts`), jadi stempel lunas tidak bisa ikut dari
   database. Karena itu script **tidak menulis** baris pembayaran tagihan untuk
   bulan berjalan: halaman Tagihan menampilkan "belum dibayar / telat / akan
   datang" dan Riwayat tidak mengklaim sebaliknya. Pembayaran tagihan 2 bulan
   sebelumnya tetap ada di Riwayat sebagai baris kas. Kalau mau stempel LUNAS
   muncul di rekaman, tandai lunas dari app: itu menulis baris kas sungguhan.
2. **Kantong bersama baru punya 1 anggota** (pemilik akun). `joint_members`
   menunjuk `auth.users`, jadi anggota kedua harus akun yang benar-benar ada.
   Script tidak mengarang akun.
3. **Dompet lama dipertahankan.** `opening` dompet yang sudah ada tidak diubah
   karena itu uang yang benar-benar diinput pemilik akun. Akibatnya saldo akhir
   = `opening` + Σ baris baru, dan angka besar yang sudah ada (mis. Jago Rp 100
   juta) tetap terlihat.
4. **Saldo tidak boleh minus di titik mana pun.** Seluruh baris disimulasikan
   berurutan sebelum ditulis; satu saldo minus = script berhenti tanpa menulis
   apa pun. Pemeriksaan yang sama dengan `walletDelta()` app.
5. **Data perangkat tidak disentuh.** Script hanya menulis server. Cache
   IndexedDB per akun akan menyusul saat app dibuka (server otoritatif). Kalau
   layar masih menampilkan keadaan lama, lakukan hard refresh sekali.

## Bukti validasi (9 Desember 2026)

```
LEDGER: 205 baris
  2026-10  90 baris  masuk Rp 14.250.000  keluar Rp 7.520.990  cicilan Rp 1.100.000  tabungan Rp 1.850.000
  2026-11  89 baris  masuk Rp 14.750.000  keluar Rp 7.417.990  cicilan Rp 1.600.000  tabungan Rp 1.850.000
  2026-12  26 baris  masuk Rp 14.000.000  keluar Rp 605.000    cicilan Rp 0          tabungan Rp 1.850.000

SALDO DOMPET (server vs hitungan klien)  -> semua "cocok"
  Mandiri Rp 18.850.226 · Jago Rp 101.950.000 · Dana Darurat Rp 35.000.000
  GoPay Rp 1.822.020 · ShopeePay Rp 900.000 · Tunai Rp 1.257.000

CELENGAN   Laptop Baru 1.500.000/15.000.000 · Liburan Jepang 2.250.000/30.000.000 · Motor Listrik 1.800.000/25.000.000
UTANG      Kredivo sisa 4.400.000 · Dimas sisa 1.500.000 · piutang Rian sisa 800.000
INVESTASI  Emas Antam 7.600.000 · Reksadana 3.015.000 · BBCA 950.000
NET WORTH  kas 159.779.246 + aset 11.565.000 + piutang 800.000 - utang 5.900.000 = 166.244.246
```

Pemeriksaan tambahan: 205 baris dengan 205 `client_tx_id` unik, tanggal
1 Okt 2026 s.d. 8 Des 2026, dan tidak ada transaksi bertanggal masa depan.

## Kalau perlu diulang dari nol

```bash
pnpm supabase:isi-data -- --email=al@gmail.com --reset
```

`--reset` menghapus baris domain (ledger, tagihan, celengan, kekayaan, aset
fisik, kantong bersama, notifikasi, kuota AI) lalu menulis ulang. Dompet,
langganan, dan profil tetap. Untuk menghapus akunnya sama sekali, pakai
`purge-akun.mjs` (hati-hati: itu menghapus seluruh data akun).

