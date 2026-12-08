/* ── GEOMETRI PAPAN PUZZLE - LAPIS DATA MURNI ────────────────────────────────
   Papan puzzle CatetInd = grid 4×3 = 12 kepingan jigsaw. Seluruh bentuknya
   dihitung di sini (tanpa React, tanpa DOM) supaya:

     1. BISA DIUJI. `lib/data/puzzle.test.ts` memastikan selalu ada 12 path
        yang berbeda. Dulu satu-satunya penjaga "papan benar-benar digambar"
        adalah komentar, dan komponennya sempat mengembalikan `null` tanpa ada
        yang gagal - keluhan pemilik produk ("puzzle ngga berfungsi") baru
        ketahuan dari layar.
     2. DETERMINISTIK. Arah tonjolan/lekuk tiap sisi internal diambil dari tabel
        konstanta (`V_SIGN`/`H_SIGN`), BUKAN `Math.random()`. Server dan browser
        harus menghasilkan `d` yang identik, kalau tidak React melaporkan
        hydration mismatch. Koordinat dibulatkan 3 desimal karena alasan sama.
     3. TETAP TURUNAN, BUKAN ANGKA PAJANGAN. `progress` (persen celengan) yang
        menentukan jumlah kepingan terpasang; `stage` hanya dipakai saat
        pemanggil tidak punya persen (mis. rekap mingguan/bulanan).

   Komponennya (`components/catetind/plant-illustration.tsx`) hanya mengubah
   data ini menjadi SVG - tidak ada perhitungan kedua di sana.
   ────────────────────────────────────────────────────────────────────────── */

/** tahap kepingan puzzle - kanon Domain 3B */
export type PuzzleStage = 1 | 2 | 3 | 4

export const PUZZLE_COLS = 4
export const PUZZLE_ROWS = 3
export const PUZZLE_TOTAL = PUZZLE_COLS * PUZZLE_ROWS

/* Ukuran sel 60 dipilih supaya `viewBox` tetap kecil (240×180) tetapi kurvanya
   tetap mulus saat diperbesar di kartu Dashboard. */
const CELL = 60
export const PUZZLE_BOARD_WIDTH = PUZZLE_COLS * CELL
export const PUZZLE_BOARD_HEIGHT = PUZZLE_ROWS * CELL

/** arah tonjolan tiap sisi INTERNAL vertikal: +1 = menonjol ke kanan */
const V_SIGN: ReadonlyArray<ReadonlyArray<1 | -1>> = [
  [1, -1, 1],
  [-1, 1, -1],
  [1, 1, -1],
]

/** arah tonjolan tiap sisi INTERNAL horizontal: +1 = menonjol ke bawah */
const H_SIGN: ReadonlyArray<ReadonlyArray<1 | -1>> = [
  [1, -1, 1, -1],
  [-1, 1, -1, 1],
]

/** jumlah kepingan yang terpasang untuk tiap tahap (3 · 6 · 9 · 12) */
export function piecesForStage(stage: PuzzleStage): number {
  return Math.min(PUZZLE_TOTAL, stage * 3)
}

/** persen progres (0–100) → jumlah kepingan terpasang, dibulatkan */
export function piecesForProgress(percent: number): number {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0))
  return Math.round((clamped / 100) * PUZZLE_TOTAL)
}

/** bulatkan ke 3 desimal: angka panjang bikin `d` berbeda antar-render */
function r3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Satu sisi kepingan: garis lurus (sisi tepi papan) atau kurva jigsaw.
 *
 * `sign` = arah tonjolan terhadap arah gambar: `1` menonjol KELUAR, `-1` masuk
 * (lekuk), `0` lurus. Normal keluar dihitung `(uy, -ux)` karena semua kepingan
 * digambar searah jarum jam.
 */
function edgePath(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sign: 1 | -1 | 0,
): string {
  if (sign === 0) return `L ${r3(x1)} ${r3(y1)}`

  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len
  const nx = uy * sign
  const ny = -ux * sign

  /** titik pada sisi: `t` = posisi memanjang (0–1), `n` = tinggi tonjolan */
  const at = (t: number, n: number) =>
    `${r3(x0 + ux * len * t + nx * len * n)} ${r3(y0 + uy * len * t + ny * len * n)}`

  /* kurva jigsaw klasik: leher sempit → kepala melebar → leher lagi */
  return [
    `L ${at(0.34, 0)}`,
    `C ${at(0.42, 0.02)} ${at(0.33, 0.1)} ${at(0.38, 0.16)}`,
    `C ${at(0.44, 0.24)} ${at(0.56, 0.24)} ${at(0.62, 0.16)}`,
    `C ${at(0.67, 0.1)} ${at(0.58, 0.02)} ${at(0.66, 0)}`,
    `L ${r3(x1)} ${r3(y1)}`,
  ].join(' ')
}

/** path tertutup satu kepingan (baris, kolom) - searah jarum jam dari kiri-atas */
function piecePath(row: number, col: number): string {
  const x0 = col * CELL
  const y0 = row * CELL
  const x1 = x0 + CELL
  const y1 = y0 + CELL

  /* sisi papan (tepi luar) selalu lurus; sisi internal memakai tonjolan yang
     SAMA dengan kepingan tetangganya, hanya arahnya dibalik. */
  const top: 1 | -1 | 0 = row === 0 ? 0 : ((-H_SIGN[row - 1][col]) as 1 | -1)
  const right: 1 | -1 | 0 = col === PUZZLE_COLS - 1 ? 0 : V_SIGN[row][col]
  const bottom: 1 | -1 | 0 = row === PUZZLE_ROWS - 1 ? 0 : H_SIGN[row][col]
  const left: 1 | -1 | 0 = col === 0 ? 0 : ((-V_SIGN[row][col - 1]) as 1 | -1)

  return [
    `M ${x0} ${y0}`,
    edgePath(x0, y0, x1, y0, top),
    edgePath(x1, y0, x1, y1, right),
    edgePath(x1, y1, x0, y1, bottom),
    edgePath(x0, y1, x0, y0, left),
    'Z',
  ].join(' ')
}

export interface PuzzlePiece {
  /** urutan kepingan (0–11), dipakai menentukan mana yang terpasang & jeda animasi */
  index: number
  row: number
  col: number
  /** atribut `d` siap pakai untuk `<path>` */
  d: string
}

/**
 * Dua belas kepingan dalam urutan baca (kiri→kanan, atas→bawah). Urutan ini
 * yang dipakai tampilan: kepingan ke-0..N-1 dianggap "terpasang", jadi progres
 * kecil mengisi pojok kiri atas lebih dulu - pola yang sama dengan cara orang
 * menyusun puzzle sungguhan.
 */
export const PUZZLE_PIECES: readonly PuzzlePiece[] = Object.freeze(
  Array.from({ length: PUZZLE_TOTAL }, (_unused, index) => {
    const row = Math.floor(index / PUZZLE_COLS)
    const col = index % PUZZLE_COLS
    return { index, row, col, d: piecePath(row, col) }
  }),
)
