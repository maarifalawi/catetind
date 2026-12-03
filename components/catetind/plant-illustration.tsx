import { cn } from '@/lib/utils'
import {
  PUZZLE_BOARD_HEIGHT,
  PUZZLE_BOARD_WIDTH,
  PUZZLE_PIECES,
  PUZZLE_TOTAL,
  piecesForProgress,
  piecesForStage,
  type PuzzleStage,
} from '@/lib/data/puzzle'

/* ── PAPAN PUZZLE KEUANGAN — SATU-SATUNYA ILUSTRASI PROGRES ──────────────────
   Metaforanya papan puzzle 4×3 = 12 kepingan: tiap kemajuan memasang satu
   keping, dan "puzzle lengkap" = target tercapai.

   SEJARAH SINGKAT (penting supaya tidak terulang):
     · Dulu komponen ini menggambar tanaman yang tumbuh (benih → berbunga),
       lalu diganti metafora puzzle.
     · Saat penggantian itu, seluruh SVG-nya dicabut ("sapu bersih SVG hiasan")
       dan komponennya dikembalikan sebagai stub `return null` — padahal
       geometri jigsaw-nya tetap tertinggal di file sebagai kode mati.
       Akibatnya SEMUA permukaan yang memakai komponen ini kosong: kartu
       "Puzzle kamu" di Dashboard, kartu celengan di /budget, detail celengan,
       rekap mingguan/bulanan, overlay perayaan, halaman 404, dan kartu share.
       Itu yang dilaporkan pemilik produk sebagai "puzzle ngga berfungsi".
     · Sekarang bentuknya benar-benar dirender, dari data murni di
       `lib/data/puzzle.ts` (diuji `lib/data/puzzle.test.ts`).

   ATURAN YANG DIPEGANG:
     1. HIASAN, BUKAN ANGKA. Tidak ada teks/angka di dalam SVG; `aria-hidden`
        dan `role="presentation"`. Angka progres tetap dibaca dari teks di
        sekitarnya (badge kepingan, bar tahap) — bukan ditebak dari gambar.
     2. TANPA ASET & TANPA ACAK. Semua kepingan dari satu fungsi kurva jigsaw
        (deterministik) → tidak ada request tambahan, tidak ada hydration
        mismatch.
     3. WARNA DARI TOKEN. Hanya `var(--color-*)` palet kanon: tidak ada warna
        baru, dan otomatis ikut tema.
     4. TETAP TURUNAN. `progress` (persen celengan) menentukan jumlah kepingan;
        `stage` hanya dipakai saat pemanggil tidak punya persen (rekap).
   ────────────────────────────────────────────────────────────────────────── */

/** alias nama lama — pemanggil lama (`PlantStage`) tidak perlu diubah */
export type PlantStage = PuzzleStage

export const STAGE_NAMES: Record<PlantStage, string> = {
  1: 'Awal tersusun',
  2: 'Setengah jalan',
  3: 'Hampir lengkap',
  4: 'Puzzle lengkap',
}

/* Ekspor ulang supaya seluruh pemanggil lama tetap memakai satu pintu impor
   (`./plant-illustration`) dan tidak ada dua sumber angka kepingan. */
export { PUZZLE_TOTAL, piecesForProgress, piecesForStage }

/**
 * Papan puzzle — dipakai di SEMUA tempat yang menampilkan progres berilustrasi.
 *
 * `progress` OPSIONAL (0–100). Tanpa `progress`, jumlah kepingan mengikuti
 * `stage` (3/6/9/12). Dengan `progress`, kepingan bertambah tiap ~8%, jadi
 * celengan 20% dan 80% benar-benar terlihat berbeda — bukan empat wujud diskret.
 *
 * `wilted`  = progres rendah → kepingan terpasang dipudarkan (tanpa nada
 *             menghukum, tidak ada teks negatif).
 * `sleeping` = paket belum aktif → TIDAK ada kepingan terpasang; semua keping
 *             bergaris putus-putus (PRD 4542: menunggu, bukan gagal).
 */
export function PlantIllustration({
  stage,
  progress,
  wilted = false,
  sleeping = false,
  className,
}: {
  stage: PlantStage
  /** progres celengan 0–100 (opsional) — menentukan jumlah kepingan */
  progress?: number
  wilted?: boolean
  /** true = mode "menunggu paket aktif" (tanpa angka apa pun) */
  sleeping?: boolean
  className?: string
}) {
  const filled = sleeping
    ? 0
    : typeof progress === 'number' && Number.isFinite(progress)
      ? piecesForProgress(progress)
      : piecesForStage(stage)

  return (
    <svg
      viewBox={`0 0 ${PUZZLE_BOARD_WIDTH} ${PUZZLE_BOARD_HEIGHT}`}
      role="presentation"
      aria-hidden="true"
      focusable="false"
      /* `w-full` bawaan: papan mengisi kotak yang disediakan pemanggil; kelas
         dari pemanggil (mis. `w-36`) menang lewat tailwind-merge. */
      className={cn('block w-full', className)}
    >
      {PUZZLE_PIECES.map((piece) => {
        const attached = piece.index < filled
        return (
          <path
            key={piece.index}
            d={piece.d}
            /* terpasang: hijau brand dengan jahitan mint tipis;
               belum: permukaan sage dengan garis putus-putus (bukan lubang
               putih, supaya papannya tetap terbaca sebagai SATU papan). */
            fill={attached ? 'var(--color-forest)' : 'var(--color-sage)'}
            stroke={attached ? 'var(--color-mint)' : 'var(--color-forest)'}
            strokeOpacity={attached ? 0.5 : 0.26}
            strokeWidth={1}
            strokeLinejoin="round"
            strokeDasharray={attached ? undefined : '4 3'}
            className={cn(
              'puzzle-piece-enter',
              attached && wilted && 'opacity-70',
            )}
            /* kepingan "nempel" berurutan dari kiri-atas — gerakan yang sama
               dengan `puzzle-snap` di app/globals.css */
            style={{ animationDelay: `${Math.min(piece.index, 11) * 35}ms` }}
          />
        )
      })}
    </svg>
  )
}
