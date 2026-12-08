import { beforeEach, describe, expect, it } from 'vitest'
import { loadMoneyState } from './idb'
import {
  ensureWalletAccount,
  getMoneySnapshot,
  isAccountEmpty,
  mergeMoneySnapshot,
  mergeWithRemote,
  purgeMoneyStore,
  resetMoneyStore,
  walletBalance,
  walletSeedOf,
  type PersistedMoney,
} from './store'

/* ── DOMPET ONBOARDING WAJIB ADA (perbaikan "akun kosong") ───────────────────
   Keluhan nyata dari produksi: user mengisi dompet + saldo Rp 500.000 di
   langkah 2 onboarding, menekan "Lewati dulu, catat nanti" di langkah 3, lalu
   Home berbunyi "Akun ini kosong, datanya sudah dihapus" dan deck dompet kosong.

   Sebabnya: dompet hanya ditulis di dalam langkah 3. `ensureWalletAccount()`
   adalah pintu yang dipakai jalur "selesai onboarding" SEHARUSNYA - idempoten,
   jadi aman dipanggil dari langkah 2, langkah 3, pemulihan akun, atau onboarding
   yang diulang.

   Test di bawah mengunci tiga sifat yang mahal kalau salah:
     1. membuat dompet + saldo awal;
     2. panggilan kedua TIDAK menggandakan dompet dan TIDAK menimpa `opening`
        (saldo dompet = `opening + Σ baris`, jadi menimpa opening = menggeser
        uang user tanpa satu baris pun yang menjelaskannya);
     3. akun yang tadinya "kosong" berhenti dianggap kosong → kartu keadaan
        kosong di Home hilang. */

beforeEach(() => {
  resetMoneyStore()
})

describe('ensureWalletAccount - dompet hasil onboarding tidak boleh hilang', () => {
  it('membuat dompet yang belum ada, lengkap dengan saldo awalnya', () => {
    const wallet = ensureWalletAccount({
      name: 'Dompet Onboarding',
      type: 'Bank',
      opening: 500_000,
      context: 'pribadi',
    })

    expect(wallet).not.toBeNull()
    expect(wallet!.name).toBe('Dompet Onboarding')
    expect(wallet!.type).toBe('Bank')
    expect(walletSeedOf(getMoneySnapshot(), wallet!.id)?.opening).toBe(500_000)
    expect(walletBalance(getMoneySnapshot(), wallet!.id)).toBe(500_000)
  })

  it('idempoten: panggilan kedua memakai dompet yang SAMA dan tidak menimpa saldonya', () => {
    const first = ensureWalletAccount({
      name: 'Dompet Onboarding',
      type: 'Cash',
      opening: 500_000,
    })
    /* nama ditulis beda kapital & berspasi: pencocokan dompet di app ini memang
       case-insensitive (lihat `walletNameKey`) */
    const second = ensureWalletAccount({
      name: '  dompet onboarding  ',
      type: 'Bank',
      opening: 1,
    })

    expect(first).not.toBeNull()
    expect(second?.id).toBe(first!.id)
    const owned = getMoneySnapshot().wallets.filter(
      (wallet) => wallet.name.toLowerCase() === 'dompet onboarding',
    )
    expect(owned).toHaveLength(1)
    /* saldo & tipe dompet lama TIDAK diubah oleh panggilan kedua */
    expect(owned[0].opening).toBe(500_000)
    expect(owned[0].type).toBe('Cash')
    expect(walletBalance(getMoneySnapshot(), first!.id)).toBe(500_000)
  })

  it('dompet yang sudah ada sebelum onboarding dipakai apa adanya (bukan dompet kembar)', () => {
    const existing = getMoneySnapshot().wallets.find((wallet) => wallet.name === 'BCA')!
    const ensured = ensureWalletAccount({ name: 'bca', type: 'Bank', opening: 9_999_999 })

    expect(ensured?.id).toBe(existing.id)
    expect(getMoneySnapshot().wallets.filter((wallet) => wallet.name.toLowerCase() === 'bca'))
      .toHaveLength(1)
    expect(walletBalance(getMoneySnapshot(), existing.id)).toBe(existing.opening)
  })

  it('nama kosong → null dan TIDAK ada dompet yang ditulis', () => {
    const before = getMoneySnapshot().wallets.length
    expect(ensureWalletAccount({ name: '   ', type: 'Cash', opening: 500_000 })).toBeNull()
    expect(getMoneySnapshot().wallets).toHaveLength(before)
  })

  it('setelah dompet onboarding ditulis, akun berhenti dianggap kosong', () => {
    purgeMoneyStore()
    expect(isAccountEmpty(getMoneySnapshot())).toBe(true)

    ensureWalletAccount({ name: 'BCA', type: 'Bank', opening: 500_000 })

    /* inilah yang membuat kartu "akun kosong" + deck "Belum ada dompet"
       hilang dari Home setelah user menyelesaikan onboarding */
    expect(isAccountEmpty(getMoneySnapshot())).toBe(false)
  })
})

describe('penanda `purged` di snapshot (dasar kalimat keadaan kosong)', () => {
  it('akun baru / kunjungan pertama: BUKAN akun yang dihapus', () => {
    expect(getMoneySnapshot().purged).toBe(false)
    expect(mergeMoneySnapshot(null).purged).toBe(false)
  })

  it('setelah akun dihapus: snapshot & state tersimpan sama-sama bertanda purged', () => {
    const purged = purgeMoneyStore()

    expect(purged.purged).toBe(true)
    expect(getMoneySnapshot().purged).toBe(true)
    /* refresh berikutnya membaca penanda dari state tersimpan - kalau hilang di
       sini, Home kembali mengklaim "akun ini kosong karena dihapus" padahal
       datanya memang sudah dibuang user (janji privasi paket 43) */
    expect(mergeMoneySnapshot({ wallets: [], rows: [], purged: true }).purged).toBe(true)
  })

  it('rekonsiliasi server tidak pernah mengubah penanda', () => {
    purgeMoneyStore()
    const merged = mergeWithRemote({ wallets: [], rows: [] }, null, getMoneySnapshot())

    expect(merged.purged).toBe(true)
  })

  it('akun yang diisi ulang setelah dihapus tidak lagi tampil sebagai keadaan kosong', () => {
    purgeMoneyStore()
    ensureWalletAccount({ name: 'BCA', type: 'Bank', opening: 500_000 })
    /* kartu keadaan kosong dijaga oleh `isAccountEmpty()`, bukan oleh `purged`
       sendirian - jadi dompet baru langsung mematikannya */
    expect(isAccountEmpty(getMoneySnapshot())).toBe(false)
  })

  /* ── PENANDA DICABUT SAAT AKUN DIPAKAI LAGI (sinkronisasi) ───────────────────
     Selama `purged` menyala, hidrasi tidak membaca server & antrean kirim sengaja
     pulang. Kalau penandanya tidak dicabut saat user mulai lagi, dompet barunya
     hanya hidup di perangkat ini - perangkat lain melihat akun kosong. */
  it('menambah dompet mencabut penanda "akun dihapus" (state + yang tersimpan)', async () => {
    purgeMoneyStore()
    expect(getMoneySnapshot().purged).toBe(true)

    ensureWalletAccount({ name: 'BCA', type: 'Bank', opening: 500_000 })

    expect(getMoneySnapshot().purged).toBe(false)
    /* penanda di penyimpanan juga ikut dicabut: kalau tidak, bug-nya kembali
       setelah refresh (hidrasi membaca `purged` dari sini) */
    const persisted = await loadMoneyState<PersistedMoney>()
    expect(persisted?.purged).toBe(false)
  })
})
