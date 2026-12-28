"use client"

import type { ReactNode } from "react"

// Menampilkan data tambahan laporan bencana (hanya baca).
// Dipakai di halaman petugas (/admin/verifikasi) dan kabid (/kabid/approval).
// Laporan lama yang belum punya data tambahan tidak menampilkan apa-apa.

type Baris = [label: string, value: ReactNode]
type Korban = { nama?: string; usia?: number | null }

const fmtTgl = (v?: string | null) =>
  v
    ? new Date(v.length === 10 ? v + "T00:00:00" : v).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : ""

const orang = (v: any) => (Number(v) > 0 ? `${v} orang` : "")
const unit = (v: any) => (Number(v) > 0 ? `${v} unit` : "")

function Tautan({ url, teks }: { url: string; teks: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline">
      {teks}
    </a>
  )
}

function Kelompok({ judul, baris }: { judul: string; baris: Baris[] }) {
  const isi = baris.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false)
  if (isi.length === 0) return null

  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">{judul}</p>
      <div className="space-y-1.5 rounded-lg border border-gray-200 bg-gray-50 p-3 text-gray-900">
        {isi.map(([label, value]) => (
          <div
            key={label}
            className="flex items-start justify-between gap-4 border-b border-gray-200 pb-1.5 last:border-b-0 last:pb-0"
          >
            <span className="shrink-0 text-xs text-gray-500">{label}</span>
            <span className="max-w-[60%] break-words text-right text-xs font-medium text-gray-900">{value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function BencanaDetailTambahan({
  raw,
  berkasResmi = true,
}: {
  raw: any
  // false = jangan tampilkan skala, nomor surat, dan tautan surat (di halaman petugas bagian ini sudah ada di formnya)
  berkasResmi?: boolean
}) {
  if (!raw) return null

  const daftar: Korban[] = Array.isArray(raw.daftar_korban) ? raw.daftar_korban : []

  const waktuWilayah: Baris[] = [
    ["Tanggal Kejadian", fmtTgl(raw.tanggal_kejadian)],
    ["Jam Kejadian", raw.waktu_kejadian ? String(raw.waktu_kejadian).slice(0, 5) : ""],
    ["Frekuensi", raw.frekuensi ? `${raw.frekuensi} kali` : ""],
    ["Kecamatan", raw.kecamatan],
    ["Desa/Kelurahan", raw.desa],
    ["Tingkat Urgensi", raw.urgensi],
  ]

  const korban: Baris[] = [
    ["Jumlah Jiwa", Number(raw.jumlah_korban_jiwa) > 0 ? `${raw.jumlah_korban_jiwa} jiwa` : ""],
    ["Anak", orang(raw.korban_anak)],
    ["Lansia", orang(raw.korban_lansia)],
    ["Ibu Hamil", orang(raw.korban_ibu_hamil)],
    ["Disabilitas", orang(raw.korban_disabilitas)],
    ["Meninggal", orang(raw.korban_meninggal)],
    ["Hilang", orang(raw.korban_hilang)],
    ["Luka Berat", orang(raw.korban_luka_berat)],
    ["Luka Ringan", orang(raw.korban_luka_ringan)],
    [
      "Nama Korban",
      daftar.length > 0 ? (
        <ul className="space-y-0.5">
          {daftar.map((k, i) => (
            <li key={i}>
              {k.nama || "-"}
              {k.usia != null ? ` (${k.usia} th)` : ""}
            </li>
          ))}
        </ul>
      ) : (
        ""
      ),
    ],
  ]

  const kerusakan: Baris[] = [
    ["Bangunan Hancur", unit(raw.bangunan_hancur)],
    ["Rusak Berat", unit(raw.bangunan_rusak_berat)],
    ["Rusak Sedang", unit(raw.bangunan_rusak_sedang)],
    ["Rusak Ringan", unit(raw.bangunan_rusak_ringan)],
    ["Terancam", unit(raw.bangunan_terancam)],
    ["Taksiran Kerugian", Number(raw.taksiran_kerugian) > 0 ? `Rp ${Number(raw.taksiran_kerugian).toLocaleString("id-ID")}` : ""],
    ["Upaya yang Dilakukan", raw.upaya_dilakukan],
    ["Foto KK Korban", raw.foto_kk_url ? <Tautan url={raw.foto_kk_url} teks="Buka foto KK" /> : ""],
  ]

  const resmi: Baris[] = berkasResmi
    ? [
        ["Skala Bencana", raw.skala_bencana ? String(raw.skala_bencana).toUpperCase() : ""],
        ["Nomor Surat Permohonan", raw.nomor_surat],
        ["Surat Kelurahan/Kecamatan", raw.surat_keterangan_url ? <Tautan url={raw.surat_keterangan_url} teks="Buka surat" /> : ""],
        ["SK Tanggap Darurat Bupati", raw.sk_tanggap_darurat_url ? <Tautan url={raw.sk_tanggap_darurat_url} teks="Buka SK" /> : ""],
      ]
    : []

  return (
    <div className="space-y-4">
      <Kelompok judul="Waktu & Wilayah Kejadian" baris={waktuWilayah} />
      <Kelompok judul="Korban" baris={korban} />
      <Kelompok judul="Kerusakan & Penanganan" baris={kerusakan} />
      {berkasResmi && <Kelompok judul="Berkas Resmi" baris={resmi} />}
    </div>
  )
}