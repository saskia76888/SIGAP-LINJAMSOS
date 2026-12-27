"use client"

import { useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"
import { CheckCircle2, XCircle, Clock, Download } from "lucide-react"

type Tab = "bansos" | "bencana" | "odgj"

const JENIS_LABEL: Record<string, string> = {
  peserta_baru: "Peserta Baru",
  reaktivasi: "Reaktivasi",
  peralihan: "Peralihan",
}

// "peserta_baru" -> "Peserta Baru"
function labelJenisKepesertaan(v?: string | null) {
  if (!v) return "-"
  return JENIS_LABEL[v.trim().toLowerCase().replace(/\s+/g, "_")] || v
}

// Gabungkan desa dan kecamatan jadi satu teks wilayah
function wilayah(item: any) {
  return [item.desa, item.kecamatan].filter(Boolean).join(", ")
}

const tglPendek = (v: string) =>
  new Date(v).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })

// Hitung ringkasan untuk satu kelompok data
function hitung(list: any[]) {
  return {
    disetujui: list.filter((d) => d.status === "disetujui" || d.status === "selesai").length,
    ditolak: list.filter((d) => d.status === "ditolak").length,
    menunggu: list.filter((d) => d.status === "diverifikasi").length,
  }
}

// Sel CSV: tanda kutip di dalam teks digandakan supaya kolom tidak berantakan
const csvCell = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`

function unduhCsv(rows: Record<string, any>[], namaFile: string) {
  if (rows.length === 0) {
    alert("Tidak ada data untuk diekspor.")
    return
  }
  const header = Object.keys(rows[0]).map(csvCell).join(",")
  const body = rows.map((row) => Object.values(row).map(csvCell).join(",")).join("\n")
  const csv = `\uFEFF${header}\n${body}`

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `${namaFile}-${Date.now()}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function LaporanKabidPage() {
  const [loading, setLoading] = useState(true)
  const [dataBansos, setDataBansos] = useState<any[]>([])
  const [dataBencana, setDataBencana] = useState<any[]>([])
  const [dataOdgj, setDataOdgj] = useState<any[]>([])
  const [galat, setGalat] = useState("")
  const [tab, setTab] = useState<Tab>("bansos")

  useEffect(() => {
    async function loadData() {
      const [bansosRes, odgjRes, bencanaRes] = await Promise.all([
        supabase
          .from("usulan_bansos")
          .select("id, no_tiket, nama_warga, jenis_kepesertaan, desil_verifikasi, desa, kecamatan, status, created_at"),
        supabase.from("laporan_odgj").select("id, no_tiket, nama_terlapor, status, created_at"),
        supabase
          .from("laporan_bencana")
          .select(
            "id, no_tiket, lokasi, desa, kecamatan, jumlah_kk_terdampak, urgensi, skala_bencana, status, created_at, kategori_bencana(nama_kategori)"
          ),
      ])

      const pesanGalat: string[] = []
      if (bansosRes.error) pesanGalat.push("data BPJS PBI: " + bansosRes.error.message)
      if (bencanaRes.error) pesanGalat.push("data bencana: " + bencanaRes.error.message)
      setGalat(pesanGalat.length > 0 ? "Sebagian data gagal dimuat (" + pesanGalat.join("; ") + ")" : "")

      const urut = (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()

      setDataBansos(
        (bansosRes.data || []).map((d: any) => ({ ...d, judul: d.nama_warga })).sort(urut)
      )
      setDataBencana(
        (bencanaRes.data || [])
          .map((d: any) => ({ ...d, judul: d.kategori_bencana?.nama_kategori || "Bencana" }))
          .sort(urut)
      )
      setDataOdgj(
        (odgjRes.data || []).map((d: any) => ({ ...d, judul: d.nama_terlapor || "Tanpa nama" })).sort(urut)
      )
      setLoading(false)
    }
    loadData()
  }, [])

  const dataAktif = tab === "bansos" ? dataBansos : tab === "bencana" ? dataBencana : dataOdgj
  const stats = hitung(dataAktif)
  const namaTab = tab === "bansos" ? "BPJS PBI" : tab === "bencana" ? "Bencana" : "Darurat Sosial"

  function exportTab() {
    const rows =
      tab === "bansos"
        ? dataAktif.map((item) => ({
            "Nama Peserta": item.judul,
            "Jenis Kepesertaan": labelJenisKepesertaan(item.jenis_kepesertaan),
            Desil: item.desil_verifikasi != null ? `Desil ${item.desil_verifikasi}` : "-",
            Wilayah: wilayah(item) || "-",
            "No. Tiket": item.no_tiket,
            Status: item.status,
            Tanggal: new Date(item.created_at).toLocaleDateString("id-ID"),
          }))
        : tab === "bencana"
        ? dataAktif.map((item) => ({
            "Jenis Bencana": item.judul,
            Wilayah: wilayah(item) || "-",
            Lokasi: item.lokasi || "-",
            "KK Terdampak": item.jumlah_kk_terdampak ?? 0,
            Urgensi: item.urgensi || "-",
            Skala: item.skala_bencana || "-",
            "No. Tiket": item.no_tiket,
            Status: item.status,
            Tanggal: new Date(item.created_at).toLocaleDateString("id-ID"),
          }))
        : dataAktif.map((item) => ({
            "Nama/Judul": item.judul,
            "No. Tiket": item.no_tiket,
            Status: item.status,
            Tanggal: new Date(item.created_at).toLocaleDateString("id-ID"),
          }))

    unduhCsv(rows, tab === "bansos" ? "laporan-kabid-bpjs-pbi" : tab === "bencana" ? "laporan-kabid-bencana" : "laporan-kabid-darurat-sosial")
  }

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 border-4 border-purple-600 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm font-medium text-gray-500 animate-pulse">Memuat laporan pertanggungjawaban...</p>
      </div>
    )
  }

  // Tab "Darurat Sosial" hanya muncul kalau memang ada datanya, supaya tidak membingungkan
  const tabs: { key: Tab; label: string; jumlah: number }[] = [
    { key: "bansos", label: "BPJS PBI", jumlah: dataBansos.length },
    { key: "bencana", label: "Bencana", jumlah: dataBencana.length },
    ...(dataOdgj.length > 0 ? [{ key: "odgj" as Tab, label: "Darurat Sosial", jumlah: dataOdgj.length }] : []),
  ]

  const badgeStatus = "inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700"

  return (
    <div className="p-6 lg:p-8 space-y-6 bg-gray-50/30 min-h-screen">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-sm transition-all duration-300 hover:shadow-md">
        <div>
          <div className="inline-flex items-center px-3 py-1 rounded-full bg-purple-50 text-purple-700 text-xs font-semibold mb-2">
            Dokumentasi & Arsip Resmi
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">Laporan Pertanggungjawaban</h1>
          <p className="text-sm text-gray-500 mt-0.5">Rekap keputusan yang sudah diambil untuk pelaporan resmi, dipisah per kategori.</p>
        </div>
        <button
          onClick={exportTab}
          className="inline-flex items-center gap-2 bg-[#1e1b4b] hover:bg-purple-900 text-white text-xs font-bold px-4 py-3 rounded-xl shadow-sm transition-all duration-200 hover:scale-105 shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Export Rekap {namaTab} (CSV)</span>
        </button>
      </div>

      {galat && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded-xl p-3">{galat}</div>
      )}

      {/* Tab kategori */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const aktif = tab === t.key
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`text-xs font-semibold px-4 py-2.5 rounded-xl transition-all flex items-center gap-2 border ${
                aktif
                  ? "bg-purple-700 border-purple-700 text-white shadow-sm"
                  : "bg-white border-gray-200 text-gray-600 hover:bg-purple-50"
              }`}
            >
              {t.label}
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${aktif ? "bg-white/20" : "bg-gray-100"}`}>{t.jumlah}</span>
            </button>
          )
        })}
      </div>

      {/* Kartu Statistik (mengikuti tab yang dipilih) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        
        <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Disetujui</span>
            <CheckCircle2 className="w-5 h-5 text-purple-600" />
          </div>
          <p className="text-3xl font-extrabold text-purple-600 tracking-tight">{stats.disetujui}</p>
          <div className="mt-3 inline-block px-2.5 py-1 bg-purple-50 rounded-lg text-xs font-medium text-purple-700">
            Tervalidasi & Selesai
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Ditolak</span>
            <XCircle className="w-5 h-5 text-purple-600" />
          </div>
          <p className="text-3xl font-extrabold text-purple-600 tracking-tight">{stats.ditolak}</p>
          <div className="mt-3 inline-block px-2.5 py-1 bg-purple-50 rounded-lg text-xs font-medium text-purple-700">
            Tidak memenuhi syarat
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Masih Menunggu</span>
            <Clock className="w-5 h-5 text-purple-600 animate-pulse" />
          </div>
          <p className="text-3xl font-extrabold text-purple-600 tracking-tight">{stats.menunggu}</p>
          <div className="mt-3 inline-block px-2.5 py-1 bg-purple-50 rounded-lg text-xs font-medium text-purple-700">
            Menunggu review lanjutan
          </div>
        </div>

      </div>

      {/* Tabel Data */}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden transition-all duration-300 hover:shadow-md">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
          <span className="text-xs font-bold uppercase tracking-wide text-gray-700">Arsip Data {namaTab} (20 Teratas)</span>
          <span className="text-xs text-purple-600 font-semibold bg-purple-50 px-2.5 py-1 rounded-lg">Total Tercatat: {dataAktif.length}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-bold text-gray-400 uppercase tracking-wider">
              <tr>
                {tab === "bansos" && (
                  <>
                    <th className="px-6 py-3.5">Nama Peserta</th>
                    <th className="px-6 py-3.5">Jenis Kepesertaan</th>
                    <th className="px-6 py-3.5">Desil</th>
                    <th className="px-6 py-3.5">Wilayah</th>
                    <th className="px-6 py-3.5">No. Tiket</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5">Tanggal</th>
                  </>
                )}
                {tab === "bencana" && (
                  <>
                    <th className="px-6 py-3.5">Jenis Bencana</th>
                    <th className="px-6 py-3.5">Lokasi</th>
                    <th className="px-6 py-3.5">KK Terdampak</th>
                    <th className="px-6 py-3.5">Urgensi</th>
                    <th className="px-6 py-3.5">Skala</th>
                    <th className="px-6 py-3.5">No. Tiket</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5">Tanggal</th>
                  </>
                )}
                {tab === "odgj" && (
                  <>
                    <th className="px-6 py-3.5">Nama/Judul</th>
                    <th className="px-6 py-3.5">No. Tiket</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5">Tanggal</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {dataAktif.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-xs text-gray-400">
                    Belum ada data {namaTab}.
                  </td>
                </tr>
              )}

              {tab === "bansos" &&
                dataAktif.slice(0, 20).map((item) => (
                  <tr key={item.id} className="hover:bg-purple-50/30 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900">{item.judul}</td>
                    <td className="px-6 py-4 text-xs text-gray-700">{labelJenisKepesertaan(item.jenis_kepesertaan)}</td>
                    <td className="px-6 py-4 text-xs text-gray-700">{item.desil_verifikasi != null ? `Desil ${item.desil_verifikasi}` : "-"}</td>
                    <td className="px-6 py-4 text-xs text-gray-500">{wilayah(item) || "-"}</td>
                    <td className="px-6 py-4 font-mono text-xs text-purple-600 font-medium">{item.no_tiket}</td>
                    <td className="px-6 py-4 text-xs"><span className={badgeStatus}>{item.status}</span></td>
                    <td className="px-6 py-4 text-xs text-gray-500">{tglPendek(item.created_at)}</td>
                  </tr>
                ))}

              {tab === "bencana" &&
                dataAktif.slice(0, 20).map((item) => (
                  <tr key={item.id} className="hover:bg-purple-50/30 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900">{item.judul}</td>
                    <td className="px-6 py-4 max-w-[240px]">
                      <p className="text-xs font-medium text-gray-700">{wilayah(item) || "-"}</p>
                      <p className="text-[11px] text-gray-400 truncate" title={item.lokasi || ""}>{item.lokasi || "-"}</p>
                    </td>
                    <td className="px-6 py-4 text-xs text-gray-700">{item.jumlah_kk_terdampak ?? 0}</td>
                    <td className="px-6 py-4 text-xs text-gray-700">{item.urgensi || "-"}</td>
                    <td className="px-6 py-4 text-xs text-gray-700 uppercase">{item.skala_bencana || "-"}</td>
                    <td className="px-6 py-4 font-mono text-xs text-purple-600 font-medium">{item.no_tiket}</td>
                    <td className="px-6 py-4 text-xs"><span className={badgeStatus}>{item.status}</span></td>
                    <td className="px-6 py-4 text-xs text-gray-500">{tglPendek(item.created_at)}</td>
                  </tr>
                ))}

              {tab === "odgj" &&
                dataAktif.slice(0, 20).map((item) => (
                  <tr key={item.id} className="hover:bg-purple-50/30 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900">{item.judul}</td>
                    <td className="px-6 py-4 font-mono text-xs text-purple-600 font-medium">{item.no_tiket}</td>
                    <td className="px-6 py-4 text-xs"><span className={badgeStatus}>{item.status}</span></td>
                    <td className="px-6 py-4 text-xs text-gray-500">{tglPendek(item.created_at)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}