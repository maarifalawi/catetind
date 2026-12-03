'use client'

import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CELEBRATION_COPY } from '@/lib/data/milestones'
import { HOME_PLANT_COPY } from '@/lib/data/home'
import { PlantIllustration, STAGE_NAMES, type PlantStage } from './plant-illustration'

type PlantState = {
  stage: PlantStage
  hp: number
  activeDays: number
  wilted: boolean
}

const STAGES: PlantStage[] = [1, 2, 3, 4]

/**
 * Puzzle Detail View (inventaris modal j, Domain 3B):
 * papan puzzle + breakdown stats. Framing selalu positif -
 * TIDAK ada angka streak tertulis ("kamu skip Y hari" dilarang, baris 1780).
 *
 * Sejak paket Milestone Celebration (inventaris #k) modal ini juga jadi SATU
 * PINTU meninjau ulang perayaan: perayaan otomatis memang sengaja hanya muncul
 * sekali, tapi fiturnya tidak boleh tersembunyi — jadi `onReplay` (opsional)
 * merender tombol di bawah, tepat di zona ibu jari.
 */
export function PlantDetailModal({
  open,
  onClose,
  plant,
  onReplay,
  canReplay = true,
}: {
  open: boolean
  onClose: () => void
  plant: PlantState
  /** buka lagi overlay perayaan terakhir; kosong = tombolnya tidak dirender */
  onReplay?: () => void
  /**
   * false = belum ada perayaan yang bisa diputar untuk state ini.
   *
   * WAJIB dibedakan dari "tidak ada `onReplay`": dulu tombolnya selalu muncul
   * dan menekannya tidak melakukan apa pun (karena `bestMilestone()` = `null`),
   * sehingga terasa seperti tombol rusak. Sekarang tombol hanya muncul kalau
   * ada isi; kalau tidak, pintunya menjelaskan dirinya dengan jujur.
   */
  canReplay?: boolean
}) {

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/50 p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Detail puzzle"
                className="w-full max-w-sm rounded-3xl bg-cream p-6 shadow-[0_20px_60px_-12px_rgba(0,0,0,0.15)] ring-1 ring-soil/12"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium tracking-tight text-forest">
            {HOME_PLANT_COPY.detailTitle}
          </h2>
          <button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            className="flex size-9 items-center justify-center rounded-full bg-cream text-forest ring-1 ring-soil/12 transition-colors hover:bg-sage"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* papan puzzle besar — `progress` diteruskan supaya jumlah kepingan
            di modal SAMA dengan kartu di Dashboard (satu sumber, bukan dua) */}
        <div className="relative mt-2 flex justify-center rounded-2xl bg-gradient-to-b from-sage/60 to-cream py-4 ring-1 ring-soil/8">
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-4 h-16 w-32 rounded-full bg-mint/25 blur-2xl"
          />
          <PlantIllustration
            stage={plant.stage}
            progress={plant.hp}
            wilted={plant.wilted}
            className="relative w-40"
          />
        </div>

        {/* progres tahap - dots tahap 1 → 4 */}
        <div className="mt-5">
          <div className="flex items-center justify-between">
            {STAGES.map((s) => (
              <div key={s} className="flex flex-1 flex-col items-center gap-1.5">
                <span
                  className={cn(
                    'size-2.5 rounded-full transition-colors',
                    s < plant.stage && 'bg-forest',
                    s === plant.stage && 'bg-mint ring-4 ring-mint/25',
                    s > plant.stage && 'bg-soil/10',
                  )}
                />
                <span
                  className={cn(
                    'text-[11px] font-medium',
                    s === plant.stage ? 'text-forest' : 'text-forest-muted',
                  )}
                >
                  {STAGE_NAMES[s]}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* stats - framing positif semua. Angkanya TURUNAN (paket 58): `hp` dari
            progres celengan, `activeDays` dari tanggal unik di ledger — tanpa
            aktivitas, barisnya jujur bilang "Belum ada aktivitas", bukan "0 hari". */}
        <div className="mt-5 space-y-2.5">
          <StatRow label={HOME_PLANT_COPY.hpLabel}>
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-soil/[0.11]">
                <span
                  className={cn(
                    'block h-full rounded-full',
                    plant.hp > 20 ? 'bg-hud-sage' : 'bg-hud-terracotta',
                  )}
                  style={{ width: `${plant.hp}%` }}
                />
              </span>
              <b className="font-medium text-forest tabular-nums">{plant.hp}%</b>
            </span>
          </StatRow>
          <StatRow label={HOME_PLANT_COPY.activeDaysLabel}>
            <b className="font-medium text-forest tabular-nums">
              {plant.activeDays > 0
                ? HOME_PLANT_COPY.activeDaysValue(plant.activeDays)
                : HOME_PLANT_COPY.activeEmptyValue}
            </b>
          </StatRow>
        </div>

        {/* pintu meninjau ulang perayaan (inventaris #k) — bukan aksi utama,
            jadi gayanya sekunder; hanya muncul kalau pemanggil menyediakannya
            DAN memang ada perayaan yang layak diputar. Kalau belum ada, jangan
            gambar tombol yang diam: jelaskan keadaannya. */}
        {onReplay && canReplay && (
          <button
            type="button"
            onClick={onReplay}
            title={CELEBRATION_COPY.replayHint}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-cream text-[14.5px] font-medium text-forest ring-1 ring-soil/12 transition-colors hover:bg-sage/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/25 active:scale-[0.99] motion-reduce:transition-none"
          >
            {CELEBRATION_COPY.replayLabel}
          </button>
        )}
        {onReplay && !canReplay && (
          <p className="mt-3 rounded-2xl bg-sage/40 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-forest-muted ring-1 ring-soil/10">
            {CELEBRATION_COPY.replayEmpty}
          </p>
        )}
      </div>
    </div>
  )
}

function StatRow({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-forest-muted">{label}</span>
      {children}
    </div>
  )
}
