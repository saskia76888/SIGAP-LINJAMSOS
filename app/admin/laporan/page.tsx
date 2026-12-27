"use client"
import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { supabase } from "@/lib/supabase"

type Tab = "bansos" | "bencana"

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
  const disetujui = list.filter((d) => d.status === "disetujui" || d.status === "selesai").length
  const ditolak = list.filter((d) => d.status === "ditolak").length
  return {
    total: list.length,
    diproses: list.length - disetujui - ditolak,
    disetujui,
    ditolak,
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

export default function LaporanPage() {
  const [loading, setLoading] = useState(true)
  const [dataBansos, setDataBansos] = useState<any[]>([])
  const [dataBencana, setDataBencana] = useState<any[]>([])
  const [galat, setGalat] = useState("")
  const [tab, setTab] = useState<Tab>("bansos")
  const [filterStatus, setFilterStatus] = useState("semua")

  // Pakai next-themes sebagai satu-satunya sumber kebenaran untuk tema,
  // biar sinkron dengan toggle di AdminLayout dan reaktif kalau diganti
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const isDark = mounted && resolvedTheme === "dark"

  useEffect(() => {
    setMounted(true)

    async function loadStats() {
      const [bansosRes, bencanaRes] = await Promise.all([
        supabase
          .from("usulan_bansos")
          .select("id, no_tiket, nama_warga, jenis_kepesertaan, desil_verifikasi, desa, kecamatan, status, created_at"),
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

      const bansos = bansosRes.data || []
      const bencana = bencanaRes.data || []

      // Cari peserta dari usulan-usulan ini yang sudah dinonaktifkan (disetujui Kabid)
      // Hanya membaca. Kalau kosong atau gagal, tampilan tetap seperti biasa
      const nonaktifMap: Record<string, string> = {}
      if (bansos.length > 0) {
        const { data: nonaktifRows } = await supabase
          .from("penerima_bansos")
          .select("usulan_id, alasan_nonaktif")
          .in("usulan_id", bansos.map((d: any) => d.id))
          .eq("status_kepesertaan", "nonaktif")
          .is("deleted_at", null)

        ;(nonaktifRows || []).forEach((row: any) => {
          if (row.usulan_id && !nonaktifMap[row.usulan_id]) {
            nonaktifMap[row.usulan_id] = row.alasan_nonaktif || "-"
          }
        })
      }

      const urut = (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()

      setDataBansos(
        bansos
          .map((d: any) => ({ ...d, judul: d.nama_warga, nonaktif: nonaktifMap[d.id] || null }))
          .sort(urut)
      )
      setDataBencana(
        bencana
          .map((d: any) => ({ ...d, judul: d.kategori_bencana?.nama_kategori || "Bencana" }))
          .sort(urut)
      )

      setLoading(false)
    }
    loadStats()
  }, [])

  const dataAktif = tab === "bansos" ? dataBansos : dataBencana
  const stats = hitung(dataAktif)

  const filteredData = dataAktif.filter(
    (item) => filterStatus === "semua" || item.status?.toLowerCase() === filterStatus.toLowerCase()
  )

  const namaTab = tab === "bansos" ? "BPJS PBI" : "Bencana"

  function pindahTab(t: Tab) {
    setTab(t)
    setFilterStatus("semua")
  }

  function exportTab() {
    const rows =
      tab === "bansos"
        ? filteredData.map((item) => ({
            "Nama Peserta": item.judul,
            "Jenis Kepesertaan": labelJenisKepesertaan(item.jenis_kepesertaan),
            Desil: item.desil_verifikasi != null ? `Desil ${item.desil_verifikasi}` : "-",
            Wilayah: wilayah(item) || "-",
            "No. Tiket": item.no_tiket,
            Status: item.nonaktif ? "dinonaktifkan" : item.status,
            Tanggal: new Date(item.created_at).toLocaleDateString("id-ID"),
          }))
        : filteredData.map((item) => ({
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

    unduhCsv(rows, tab === "bansos" ? "rekap-bpjs-pbi" : "rekap-bencana")
  }

  const handlePrint = () => {
    window.print()
  }

  const getStatusBadge = (status: string) => {
    switch (status?.toLowerCase()) {
      case "diproses":
      case "survey":
      case "baru":
        return "bg-blue-500/10 text-blue-400 border border-blue-500/20"
      case "diverifikasi":
        return "bg-amber-500/10 text-amber-400 border border-amber-500/20"
      case "selesai":
      case "disetujui":
        return "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
      case "ditolak":
        return "bg-rose-500/10 text-rose-400 border border-rose-500/20"
      // Peserta sudah dinonaktifkan
      case "dinonaktifkan":
        return "bg-rose-500/10 text-rose-400 border border-rose-500/20"
      default:
        return "bg-gray-500/10 text-gray-400 border border-gray-500/20"
    }
  }

  const getUrgensiBadge = (urgensi?: string | null) => {
    switch (urgensi?.toLowerCase()) {
      case "tinggi":
        return "bg-rose-500/10 text-rose-400 border border-rose-500/20"
      case "sedang":
        return "bg-amber-500/10 text-amber-400 border border-amber-500/20"
      case "rendah":
        return "bg-gray-500/10 text-gray-400 border border-gray-500/20"
      default:
        return ""
    }
  }

  if (loading) {
    return <div className="p-8 text-sm opacity-60 font-medium">Memuat rekapitulasi laporan...</div>
  }

  // Styling dinamis agar kotak tidak ngeblok hitam pekat di mode malam, melainkan ada efek glow kaca (glassmorphism) dengan nuansa ungu
  const cardStyle = isDark
    ? "bg-[#111c38]/70 backdrop-blur-xl border border-indigo-500/30 shadow-[0_0_20px_rgba(99,102,241,0.15)] text-white"
    : "bg-white border border-gray-200/80 shadow-sm text-gray-900"

  const tabs: { key: Tab; label: string; jumlah: number }[] = [
    { key: "bansos", label: "BPJS PBI", jumlah: dataBansos.length },
    { key: "bencana", label: "Bencana", jumlah: dataBencana.length },
  ]

  return (
    <div className="space-y-8">
      {/* Header Halaman */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className={`text-3xl font-extrabold tracking-tight ${isDark ? "text-white" : "text-[#1e1b4b]"}`}>Rekapitulasi Laporan</h1>
          <p className="text-xs opacity-60 mt-1">Ringkasan statistik, filter data, dan cetak rekapitulasi laporan, dipisah per kategori.</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={exportTab}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-sm flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
            Export CSV {namaTab}
          </button>
          <button
            onClick={handlePrint}
            className="bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-sm flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Cetak PDF
          </button>
        </div>
      </div>

      {galat && (
        <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 print:hidden">{galat}</div>
      )}

      {/* Tab kategori */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {tabs.map((t) => {
          const aktif = tab === t.key
          return (
            <button
              key={t.key}
              onClick={() => pindahTab(t.key)}
              className={`text-xs font-semibold px-4 py-2.5 rounded-xl transition-all flex items-center gap-2 border ${
                aktif
                  ? "bg-purple-700 border-purple-700 text-white shadow-sm"
                  : isDark
                  ? "bg-white/5 border-indigo-500/30 text-gray-300 hover:bg-white/10"
                  : "bg-white border-gray-200 text-gray-600 hover:bg-purple-50"
              }`}
            >
              {t.label}
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${aktif ? "bg-white/20" : isDark ? "bg-white/10" : "bg-gray-100"}`}>
                {t.jumlah}
              </span>
            </button>
          )
        })}
      </div>

      {/* Kotak Statistik (mengikuti tab yang dipilih) */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4 print:hidden">
        <div className={`${cardStyle} rounded-2xl p-5 space-y-1 transition-all`}>
          <p className="text-[11px] font-semibold opacity-50 uppercase tracking-wider">{tab === "bansos" ? "Total Usulan" : "Total Laporan"}</p>
          <p className="text-2xl font-extrabold text-blue-400">{stats.total}</p>
        </div>
        <div className={`${cardStyle} rounded-2xl p-5 space-y-1 transition-all`}>
          <p className="text-[11px] font-semibold opacity-50 uppercase tracking-wider">Sedang Diproses</p>
          <p className="text-2xl font-extrabold text-amber-400">{stats.diproses}</p>
        </div>
        <div className={`${cardStyle} rounded-2xl p-5 space-y-1 transition-all`}>
          <p className="text-[11px] font-semibold opacity-50 uppercase tracking-wider">Disetujui</p>
          <p className="text-2xl font-extrabold text-emerald-400">{stats.disetujui}</p>
        </div>
        <div className={`${cardStyle} rounded-2xl p-5 space-y-1 transition-all`}>
          <p className="text-[11px] font-semibold opacity-50 uppercase tracking-wider">Ditolak</p>
          <p className="text-2xl font-extrabold opacity-60">{stats.ditolak}</p>
        </div>
      </div>

      {/* Filter Laporan */}
      <div className={`${cardStyle} rounded-2xl p-4 flex flex-wrap gap-4 items-center justify-between print:hidden transition-all`}>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[10px] uppercase font-semibold opacity-50 mb-1">Filter Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className={`text-xs rounded-xl px-3 py-2 outline-none border uppercase transition-all ${
                isDark ? "bg-[#1a2647] border-indigo-500/30 text-white focus:border-purple-500" : "bg-gray-50/80 border-gray-200 text-gray-900 focus:border-purple-600"
              }`}
            >
              <option value="semua">Semua Status</option>
              <option value="baru">Baru</option>
              <option value="survey">Survey</option>
              <option value="diverifikasi">Diverifikasi</option>
              <option value="disetujui">Disetujui</option>
              <option value="ditolak">Ditolak</option>
              <option value="selesai">Selesai</option>
            </select>
          </div>
        </div>

        <div className="text-xs opacity-60">
          Menampilkan <span className="font-bold">{filteredData.length}</span> dari {dataAktif.length} laporan {namaTab}
        </div>
      </div>

      {/* Tabel Rekapitulasi */}
      <div className={`${cardStyle} rounded-2xl overflow-hidden transition-all`}>
        <div className="hidden print:block p-6 text-center border-b border-gray-300 text-black">
          <h2 className="text-xl font-bold uppercase tracking-wider">Laporan Rekapitulasi Layanan Sigap Bansos</h2>
          <p className="text-sm font-semibold mt-1">Kategori: {namaTab}</p>
          <p className="text-xs text-gray-600 mt-1">Dicetak tanggal: {new Date().toLocaleDateString("id-ID", { dateStyle: "full" })}</p>
        </div>

        <div className="p-6 border-b border-inherit flex items-center justify-between print:hidden">
          <h3 className="font-bold text-sm">Daftar Rekapitulasi {namaTab}</h3>
          <span className="text-xs opacity-50">Data sinkron database</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className={`opacity-60 font-bold uppercase tracking-wider border-b border-inherit print:bg-gray-100 print:text-black ${isDark ? "bg-[#16223f]" : "bg-white"}`}>
                {tab === "bansos" ? (
                  <>
                    <th className="py-4 px-6">Nama Peserta</th>
                    <th className="py-4 px-6">Jenis Kepesertaan</th>
                    <th className="py-4 px-6">Desil</th>
                    <th className="py-4 px-6">Wilayah</th>
                    <th className="py-4 px-6">Nomor Tiket</th>
                    <th className="py-4 px-6">Status</th>
                    <th className="py-4 px-6 text-right">Tanggal Masuk</th>
                  </>
                ) : (
                  <>
                    <th className="py-4 px-6">Jenis Bencana</th>
                    <th className="py-4 px-6">Lokasi</th>
                    <th className="py-4 px-6">KK Terdampak</th>
                    <th className="py-4 px-6">Urgensi</th>
                    <th className="py-4 px-6">Skala</th>
                    <th className="py-4 px-6">Nomor Tiket</th>
                    <th className="py-4 px-6">Status</th>
                    <th className="py-4 px-6 text-right">Tanggal Masuk</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y border-inherit">
              {filteredData.length === 0 ? (
                <tr>
                  <td colSpan={tab === "bansos" ? 7 : 8} className="text-center py-12 opacity-40 text-xs">
                    Tidak ada data rekapitulasi {namaTab} yang cocok.
                  </td>
                </tr>
              ) : tab === "bansos" ? (
                filteredData.map((item) => (
                  <tr key={item.id} className={`transition-colors ${isDark ? "hover:bg-white/5" : "hover:bg-purple-50/30"}`}>
                    <td className="py-4 px-6 font-bold">{item.judul}</td>
                    <td className="py-4 px-6">{labelJenisKepesertaan(item.jenis_kepesertaan)}</td>
                    <td className="py-4 px-6">{item.desil_verifikasi != null ? `Desil ${item.desil_verifikasi}` : "-"}</td>
                    <td className="py-4 px-6 opacity-80">{wilayah(item) || "-"}</td>
                    <td className="py-4 px-6 font-mono text-purple-600 dark:text-purple-400 font-bold">{item.no_tiket}</td>
                    <td className="py-4 px-6">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold tracking-wider uppercase ${getStatusBadge(item.nonaktif ? "dinonaktifkan" : item.status)}`}>
                        {item.nonaktif ? "dinonaktifkan" : item.status || "baru"}
                      </span>
                      {/* Alasan penonaktifan */}
                      {item.nonaktif && (
                        <p className="text-[10px] text-rose-500 mt-1 font-medium">{item.nonaktif}</p>
                      )}
                    </td>
                    <td className="py-4 px-6 text-right opacity-60 font-medium">{tglPendek(item.created_at)}</td>
                  </tr>
                ))
              ) : (
                filteredData.map((item) => (
                  <tr key={item.id} className={`transition-colors ${isDark ? "hover:bg-white/5" : "hover:bg-purple-50/30"}`}>
                    <td className="py-4 px-6 font-bold">{item.judul}</td>
                    <td className="py-4 px-6 max-w-[240px]">
                      <p className="font-medium">{wilayah(item) || "-"}</p>
                      <p className="text-[11px] opacity-60 truncate" title={item.lokasi || ""}>{item.lokasi || "-"}</p>
                    </td>
                    <td className="py-4 px-6">{item.jumlah_kk_terdampak ?? 0}</td>
                    <td className="py-4 px-6">
                      {item.urgensi ? (
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold tracking-wider uppercase ${getUrgensiBadge(item.urgensi)}`}>
                          {item.urgensi}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="py-4 px-6 uppercase">{item.skala_bencana || "-"}</td>
                    <td className="py-4 px-6 font-mono text-purple-600 dark:text-purple-400 font-bold">{item.no_tiket}</td>
                    <td className="py-4 px-6">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-semibold tracking-wider uppercase ${getStatusBadge(item.status)}`}>
                        {item.status || "baru"}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-right opacity-60 font-medium">{tglPendek(item.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}