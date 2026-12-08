import { describe, expect, it } from 'vitest'
import {
  shouldCompactTransactionForm,
  shouldPinTransactionActions,
} from './transaction-form-density'

/* ── Test ATURAN KEPADATAN FORM TRANSAKSI ────────────────────────────────────
   Yang dikunci di sini adalah syarat "mode rapat" (penyelamat tombol Catat di
   iPhone saat keyboard terbuka). Fungsi murni dipakai APA ADANYA oleh engine -
   bukan salinan aturannya - jadi menambah syarat di sini langsung mengubah
   perilaku form, dan sebaliknya: perilaku form tidak bisa berubah tanpa test
   ini gagal. */

const BASE = {
  layout: 'sheet' as const,
  amountFocused: true,
  editing: false,
  hasExtraFields: false,
  narrowViewport: true,
}

describe('shouldCompactTransactionForm', () => {
  it('sheet mobile + mengetik nominal + mode tambah → rapat', () => {
    expect(shouldCompactTransactionForm(BASE)).toBe(true)
  })

  it('viewport lebar (desktop) TIDAK pernah rapat - tidak ada keyboard yang menutupi', () => {
    expect(shouldCompactTransactionForm({ ...BASE, narrowViewport: false })).toBe(false)
  })

  it('keyboard turun (nominal tidak fokus) → form penuh kembali', () => {
    expect(shouldCompactTransactionForm({ ...BASE, amountFocused: false })).toBe(false)
  })

  it('mode edit TIDAK pernah rapat - yang dibetulkan justru kategori/dompet/tanggal', () => {
    expect(shouldCompactTransactionForm({ ...BASE, editing: true })).toBe(false)
  })

  it('dialog (modal web, kalender, edit) TIDAK pernah rapat walau nominal fokus', () => {
    expect(shouldCompactTransactionForm({ ...BASE, layout: 'dialog' })).toBe(false)
  })

  it('field tambahan (Dompet Bersama) mematikan mode rapat', () => {
    expect(shouldCompactTransactionForm({ ...BASE, hasExtraFields: true })).toBe(false)
  })
})

describe('shouldPinTransactionActions', () => {
  it('sheet → baris tombol menempel di dasar area gulir', () => {
    expect(shouldPinTransactionActions('sheet')).toBe(true)
  })

  it('dialog → tombol tetap di alur normal (panel web sudah cukup tinggi)', () => {
    expect(shouldPinTransactionActions('dialog')).toBe(false)
  })
})
