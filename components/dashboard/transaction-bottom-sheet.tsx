'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Drawer } from 'vaul'
import {
  TransactionInputEngine,
  type TransactionTypeId,
} from './transaction-input-engine'
import { TransferFlow } from '@/components/catetind/transfer-flow'
import { useMoneyContext } from '@/components/catetind/money-context-provider'
import { usePrivacy } from '@/components/catetind/privacy-provider'
import { useIsBottomSheet } from '@/hooks/use-sheet-drag'
import {
  useSheetBackgroundIsolation,
  useSheetViewportCage,
} from '@/hooks/use-sheet-viewport-cage'
import { defaultWalletNameFor } from '@/lib/money/store'
import { useTransactionSubmit } from '@/hooks/use-transaction-submit'

/**
 * Jeda serah-terima engine → alur Pindah Dana (paket 70).
 *
 * Sheet transaksi HARUS menutup dulu (animasi tutup Vaul ±280ms) sebelum drawer
 * Pindah Dana dibuka. Membuka dua drawer Vaul bertumpuk langsung membuat dua
 * scroll-lock & dua perangkap fokus saling menimpa, dan sheet barunya tampak
 * "melompat" masuk. 320ms = animasi tutup + sedikit kelonggaran.
 */
const TRANSFER_HANDOFF_MS = 320

/**
 * Shell MOBILE dari Transaction Input Engine (inventaris 97a/b/c).
 *
 * FAB (+) di bottom nav membuka Vaul bottom sheet yang isinya LANGSUNG engine
 * manual - siap mengetik tanpa menu perantara. Tombol OCR & Voice ada di dalam
 * engine sebagai quick-action sekunder.
 *
 * Versi web-nya ada di `transaction-web-modal.tsx`; keduanya memakai engine yang
 * sama supaya perilaku mobile & web tidak pernah divergen.
 *
 * PAKET 33: shell ini yang MENYIMPAN hasilnya. Sebelumnya ia cuma menutup panel
 * (`onSubmitted={() => setOpen(false)}`), jadi semua pintu yang memakai sheet ini
 * - FAB, "+ Catat Transaksi" di Home, tombol di dompet, CTA Dry Spell di /budget
 * - menghasilkan catatan yang tidak ada di mana pun. Sekarang urutannya:
 * tulis (`useTransactionSubmit`) → tutup → toast.
 */
export function TransactionBottomSheet({
  trigger,
  defaultType = 'expense',
  walletName,
  walletId,
}: {
  trigger: ReactNode
  /** tipe terpilih saat sheet dibuka - dipakai tombol cepat di kartu dompet */
  defaultType?: TransactionTypeId
  /**
   * Dompet yang SUDAH jelas dari halaman pemanggil (mis. tombol "Catat" di
   * `/wallet/[id]`) - paket 59 · 59.3.
   *
   * Tanpa prop ini, catatan yang dibuat dari halaman dompet jatuh ke dompet
   * DEFAULT KONTEKS (biasanya BCA), padahal user sedang menatap dompet lain -
   * CTA "Catat Sekarang" di empty state dompet baru pun janji yang tidak
   * ditepati. Dompetnya kini dipakai sebagai sumber tulis DAN ditampilkan di
   * dalam sheet (`sourceLabel`) supaya tidak ada penempelan diam-diam.
   */
  walletName?: string
  /**
   * ID dompet halaman pemanggil (paket 102) - WAJIB dikirim bersama `walletName`
   * dari halaman dompet detail.
   *
   * Tanpa ini, tombol "Catat" di kartu BCA kedua menulis ke BCA pertama (store
   * mencocokkan by-name). Nama saja dulu dianggap cukup karena nama dompet
   * dianggap unik; sekarang tidak lagi.
   */
  walletId?: string
}) {
  const [open, setOpen] = useState(false)
  /* dompet default ikut konteks uang aktif (Pribadi/Keluarga/Bersama) - sumber
     yang sama dengan penyaring dompet & budget di halaman lain */
  const { context } = useMoneyContext()
  /* Toast sukses menampilkan nominal transaksi - jadi ia WAJIB ikut sensor tombol
     mata (paket 31). `hooks/` sengaja tidak mengimpor provider dari `components/`,
     jadi statusnya dioper dari sini. */
  const { masked } = usePrivacy()
  const submit = useTransactionSubmit(walletName ?? defaultWalletNameFor(context), masked)

  /* ── KEYBOARD VIRTUAL × BOTTOM SHEET (keluhan pemilik produk, 4 Des 2026) ───
     Shell ini dulu satu-satunya sheet di app yang TIDAK memakai kandang visual
     viewport - akibatnya di iOS Safari (layout viewport tidak menyusut saat
     keyboard naik) dasarnya tertinggal di belakang keyboard: Kategori, Sumber
     Dompet, dan tombol Catat tidak pernah bisa dilihat sekaligus, dan di
     Android baris Catat terpotong tepi layar.

     Sekarang perilakunya sama dengan `budget-sheet.tsx`:
       · `useSheetViewportCage` menyematkan sheet ke ruang yang BENAR-BENAR
         terlihat (event `resize` + `scroll` milik `window.visualViewport`);
       · `useSheetBackgroundIsolation` membekukan latar (overflow hidden + inert)
         supaya elemen fixed/sticky dashboard tidak ikut bergeser/terbocor;
       · `repositionInputs={false}` mematikan hitungan keyboard bawaan Vaul yang
         menulis tinggi/`bottom` relatif ke layout viewport. */
  const isBottomSheet = useIsBottomSheet()
  const cageRef = useSheetViewportCage(open && isBottomSheet)
  useSheetBackgroundIsolation(open)

  /* Pintu "Pindah Dana" dari engine (paket 70): tutup sheet ini DULU, baru buka
     alur pindah dana yang sebenarnya - lihat `TRANSFER_HANDOFF_MS` di atas. */
  const [transferOpen, setTransferOpen] = useState(false)
  const transferTimer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (transferTimer.current !== null) window.clearTimeout(transferTimer.current)
    },
    [],
  )
  function openTransferFlow() {
    setOpen(false)
    transferTimer.current = window.setTimeout(() => setTransferOpen(true), TRANSFER_HANDOFF_MS)
  }

  return (
    <>
      <Drawer.Root
        open={open}
        onOpenChange={setOpen}
        autoFocus={false}
        /* keyboard virtual ditangani kandang di bawah - bukan oleh Vaul */
        repositionInputs={false}
      >
        <Drawer.Trigger asChild>{trigger}</Drawer.Trigger>

        <Drawer.Portal>
        {/* overlay disamakan dengan shell WEB (transaction-web-modal.tsx):
            digelapkan TANPA `backdrop-blur`. Blur layar penuh memaksa browser
            menghitung ulang blur tiap frame selama animasi buka/tutup, padahal
            konten dashboard di belakangnya repaint terus (komet CashFlowCard,
            ayunan tanaman, titik `animate-ping`) - itu yang bikin sheet
            "patah-patah". Fokus user dijaga lewat kegelapan saja. */}
        <Drawer.Overlay
          data-catetind-overlay="true"
          className="fixed inset-0 z-[70] bg-ink/60"
        />

        {/* KANDANG VISUAL VIEWPORT - `top` & tingginya diisi dari
            `window.visualViewport` (event `resize` + `scroll`); gaya
            `position`/`transform` ada di app/globals.css
            (`[data-catetind-sheet-cage]`). Karena kandang punya `transform`, sheet
            `fixed` di dalamnya berhenti di dasar KANDANG - bukan di dasar layout
            viewport yang tidak ikut menyusut di iOS. */}
        <div ref={cageRef} data-catetind-sheet-cage="true">
        <Drawer.Content
          data-catetind-sheet="true"
          aria-label="Catat transaksi"
          /* `max-h-full` (bukan `94dvh`): satu-satunya batas tinggi yang benar
             adalah KANDANG di bawah - tingginya = ruang yang benar-benar terlihat.
             `dvh` statis di iOS, jadi ia tidak pernah tahu keyboard sudah naik.
             `overflow-hidden` wajib supaya isi tidak pernah meluber keluar kotak
             sheet (itu penyebab tombol "kepotong setengah" di Android). */
          className="pointer-events-auto fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-t-[2rem] bg-cream shadow-[0_-24px_60px_-24px_rgba(0,0,0,0.55)] outline-none"
        >
          {/* drag handle khas Vaul - nuansa warm white */}
          <div className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-ink/10" />

          <Drawer.Title className="sr-only">Catat transaksi</Drawer.Title>
          <Drawer.Description className="sr-only">
            Pilih tipe transaksi, masukkan nominal, lalu tekan Catat. Tersedia
            juga tombol scan struk dan input suara.
          </Drawer.Description>

          <div
            data-catetind-sheet-body="true"
            data-lenis-prevent
            /* BADAN GULIR - satu-satunya bagian yang boleh menyusut & menggulir.
               `min-h-0 flex-1` wajib: tanpa itu flex item menolak mengecil di
               bawah tinggi kontennya (Safari), sehingga isinya meluber dan
               terpotong. `data-catetind-sheet-body` dipakai `revealFieldInSheet`
               untuk menggeser field yang sedang fokus, tanpa pernah menggeser
               window (menggeser window = menggeser visual viewport di iOS). */
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-2"
          >
            {/* Radix melepas isi Content setelah animasi tutup selesai, jadi
                state form otomatis fresh; prop `active` tetap dikirim sebagai
                jaring pengaman kalau shell berubah perilaku di masa depan */}
            <TransactionInputEngine
              active={open}
              layout="sheet"
              defaultType={defaultType}
              /* dompet yang sudah jelas dari halaman ditampilkan di sheet -
                 user melihat ke mana catatannya akan masuk (paket 59) */
              sourceLabel={walletName}
              sourceId={walletId}
              onSubmitted={(draft) => submit(draft, () => setOpen(false))}
              /* pintu Pindah Dana (paket 70) */
              onTransferRequest={openTransferFlow}
            />
          </div>
        </Drawer.Content>
        </div>
        </Drawer.Portal>
      </Drawer.Root>

      {/* alur Pindah Dana yang SEBENARNYA - sheet yang sama dengan pintu lain
          (menu "Lainnya", sidebar desktop, kartu dompet), jadi tidak ada jalur
          tulis transfer kedua. `source` sengaja null: engine tidak menebak
          dompet asalnya, user memilihnya di langkah pertama sheet itu. */}
      <TransferFlow open={transferOpen} onOpenChange={setTransferOpen} />
    </>
  )
}


