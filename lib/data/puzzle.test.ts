import { describe, expect, it } from 'vitest'
import {
  PUZZLE_BOARD_HEIGHT,
  PUZZLE_BOARD_WIDTH,
  PUZZLE_COLS,
  PUZZLE_PIECES,
  PUZZLE_ROWS,
  PUZZLE_TOTAL,
  piecesForProgress,
  piecesForStage,
} from './puzzle'

/* Penjaga "papan puzzle benar-benar ada".
   Komponen `PlantIllustration` pernah dikembalikan sebagai stub `return null`
   dan tidak ada satu test pun yang gagal — keluhan "puzzle ngga berfungsi" baru
   ketahuan dari layar. Test ini mengunci bentuk datanya: 12 kepingan, path
   tertutup, dan semuanya berbeda. */

describe('papan puzzle', () => {
  it('grid 4×3 = 12 kepingan dengan ukuran papan 240×180', () => {
    expect(PUZZLE_COLS).toBe(4)
    expect(PUZZLE_ROWS).toBe(3)
    expect(PUZZLE_TOTAL).toBe(12)
    expect(PUZZLE_BOARD_WIDTH).toBe(240)
    expect(PUZZLE_BOARD_HEIGHT).toBe(180)
    expect(PUZZLE_PIECES).toHaveLength(PUZZLE_TOTAL)
  })

  it('setiap kepingan punya path tertutup yang siap dipakai <path d>', () => {
    for (const piece of PUZZLE_PIECES) {
      expect(piece.d.startsWith('M ')).toBe(true)
      expect(piece.d.trim().endsWith('Z')).toBe(true)
      expect(piece.d).toContain('L ')
    }
  })

  it('dua belas path-nya berbeda (bukan satu bentuk yang diulang)', () => {
    expect(new Set(PUZZLE_PIECES.map((piece) => piece.d)).size).toBe(PUZZLE_TOTAL)
  })

  it('urutan kepingan mengikuti baris-baris (kiri→kanan, atas→bawah)', () => {
    expect(PUZZLE_PIECES.map((piece) => [piece.row, piece.col])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ])
  })
})

describe('jumlah kepingan terpasang', () => {
  it('tanpa persen: ikut tahap (3 · 6 · 9 · 12)', () => {
    expect(piecesForStage(1)).toBe(3)
    expect(piecesForStage(2)).toBe(6)
    expect(piecesForStage(3)).toBe(9)
    expect(piecesForStage(4)).toBe(12)
  })

  it('dengan persen: 0/50/100 → 0/6/12', () => {
    expect(piecesForProgress(0)).toBe(0)
    expect(piecesForProgress(50)).toBe(6)
    expect(piecesForProgress(100)).toBe(12)
  })

  it('persen di luar 0–100 dijepit, bukan menghasilkan jumlah aneh', () => {
    expect(piecesForProgress(-20)).toBe(0)
    expect(piecesForProgress(140)).toBe(12)
    expect(piecesForProgress(Number.NaN)).toBe(0)
  })
})
