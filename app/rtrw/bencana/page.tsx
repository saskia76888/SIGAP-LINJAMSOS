"use client"
import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import dynamic from "next/dynamic"
import { supabase } from "@/lib/supabase"

const MapPicker = dynamic(() => import("@/app/components/MapPicker"), { ssr: false })

// ---------- Konfigurasi field "Data Detail" (semua opsional) ----------
type NumField = [key: string, label: string]

const FIELD_RENTAN: NumField[] = [
  ["korban_anak", "Anak"],
  ["korban_lansia", "Lansia"],
  ["korban_ibu_hamil", "Ibu hamil"],
  ["korban_disabilitas", "Disabilitas"],
]

const FIELD_KORBAN: NumField[] = [
  ["korban_meninggal", "Meninggal"],
  ["korban_hilang", "Hilang"],
  ["korban_luka_berat", "Luka berat"],
  ["korban_luka_ringan", "Luka ringan"],
]

const FIELD_BANGUNAN: NumField[] = [
  ["bangunan_hancur", "Hancur"],
  ["bangunan_rusak_berat", "Rusak berat"],
  ["bangunan_rusak_sedang", "Rusak sedang"],
  ["bangunan_rusak_ringan", "Rusak ringan"],
  ["bangunan_terancam", "Terancam"],
]

const ALL_DETAIL_KEYS = [...FIELD_RENTAN, ...FIELD_KORBAN, ...FIELD_BANGUNAN].map(([k]) => k)

const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB
const ALLOWED_TYPES = ["image/jpeg", "image/png"]

const inputClass =
  "w-full border border-gray-200 bg-gray-50/30 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-950 focus:bg-white transition-all"
const labelClass = "block text-xs font-bold text-blue-950 uppercase tracking-wide"
const cardClass = "bg-white border border-gray-100 rounded-2xl p-4 shadow-sm"

function toInt(value: string | undefined): number {
  const n = parseInt(value ?? "", 10)
  return Number.isNaN(n) || n < 0 ? 0 : n
}

function blockNonNumberKeys(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === "-" || e.key === "e" || e.key === "+" || e.key === ".") e.preventDefault()
}

function todayString() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Kotak angka kecil dipakai berulang di bagian Data Detail
function NumberBox({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="space-y-1">
      <span className="block text-[11px] text-gray-500">{label}</span>
      <input
        type="number"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={blockNonNumberKeys}
        placeholder="0"
        className={inputClass}
      />
    </div>
  )
}

export default function LaporBencanaPage() {
  const router = useRouter()
  const fotoInputRef = useRef<HTMLInputElement>(null)
  const kkInputRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(false)
  const [showDetail, setShowDetail] = useState(false)
  const [urgensi, setUrgensi] = useState("Sedang")
  const [kategoriBencanaId, setKategoriBencanaId] = useState("")
  const [koordinat, setKoordinat] = useState<{ lat: number; lng: number } | null>(null)

  // Isi alamat otomatis dari titik peta (reverse geocoding OpenStreetMap)
  const [infoAlamat, setInfoAlamat] = useState("")
  const touchedRef = useRef<Set<string>>(new Set()) // kolom yang sudah diketik manual, tidak ditimpa otomatis
  const geocodeAbortRef = useRef<AbortController | null>(null)

  const [formData, setFormData] = useState({
    alamat: "",
    deskripsi: "",
    jumlahKkTerdampak: "",
    tanggalKejadian: "",
    waktuKejadian: "",
    frekuensi: "1",
    kecamatan: "",
    desa: "",
  })

  // Data Detail (opsional): jiwa, kelompok rentan, korban, bangunan, kerugian, upaya
  const [jumlahJiwa, setJumlahJiwa] = useState("")
  const [detail, setDetail] = useState<Record<string, string>>({})
  const [taksiranKerugian, setTaksiranKerugian] = useState("")
  const [upayaDilakukan, setUpayaDilakukan] = useState("")

  // Daftar nama korban (maksimal 5 orang, sesuai format surat Dinsos)
  const [daftarKorban, setDaftarKorban] = useState<{ nama: string; usia: string }[]>([])

  function tambahKorban() {
    setDaftarKorban([...daftarKorban, { nama: "", usia: "" }])
  }

  function ubahKorban(index: number, field: "nama" | "usia", value: string) {
    setDaftarKorban(daftarKorban.map((k, i) => (i === index ? { ...k, [field]: value } : k)))
  }

  function hapusKorban(index: number) {
    setDaftarKorban(daftarKorban.filter((_, i) => i !== index))
  }

  const [kategoriBencanaList, setKategoriBencanaList] = useState<{ id: string; nama_kategori: string }[]>([])

  const [fotoFile, setFotoFile] = useState<File | null>(null)
  const [fotoPreview, setFotoPreview] = useState<string | null>(null)
  const [kkFile, setKkFile] = useState<File | null>(null)
  const [kkPreview, setKkPreview] = useState<string | null>(null)

  useEffect(() => {
    async function loadKategoriBencana() {
      const { data } = await supabase
        .from("kategori_bencana")
        .select("id, nama_kategori")
        .order("nama_kategori")

      if (data) {
        const sorted = [...data].sort((a, b) => {
          if (a.nama_kategori === "Lainnya") return 1
          if (b.nama_kategori === "Lainnya") return -1
          return a.nama_kategori.localeCompare(b.nama_kategori)
        })
        setKategoriBencanaList(sorted)
      }
    }
    loadKategoriBencana()
  }, [])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    // Kalau pengguna mengetik sendiri, isian itu tidak akan ditimpa lagi oleh peta
    if (name === "alamat" || name === "kecamatan" || name === "desa") {
      touchedRef.current.add(name)
    }
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  async function handleMapPick(lat: number, lng: number) {
    setKoordinat({ lat, lng })
    setInfoAlamat("Mencari alamat dari titik peta...")

    geocodeAbortRef.current?.abort()
    const controller = new AbortController()
    geocodeAbortRef.current = controller

    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=id&lat=${lat}&lon=${lng}`,
        { signal: controller.signal }
      )
      if (!res.ok) throw new Error("Gagal mengambil alamat")

      const data = await res.json()
      const a = data.address ?? {}

      const bersih = (s?: string) => (s ?? "").replace(/^(Kecamatan|Kelurahan|Desa)\s+/i, "").trim()

      const desa = bersih(a.village || a.suburb || a.neighbourhood || a.hamlet)
      const kecamatan = bersih(a.city_district || a.municipality || a.subdistrict)
      const jalan = [a.road, a.neighbourhood || a.hamlet].filter(Boolean).join(", ")
      const alamat = jalan || data.display_name || ""

      if (!alamat && !desa && !kecamatan) {
        setInfoAlamat("Alamat tidak ditemukan untuk titik ini. Silakan isi manual.")
        return
      }

      setFormData((prev) => ({
        ...prev,
        alamat: touchedRef.current.has("alamat") ? prev.alamat : alamat,
        kecamatan: touchedRef.current.has("kecamatan") ? prev.kecamatan : kecamatan,
        desa: touchedRef.current.has("desa") ? prev.desa : desa,
      }))
      setInfoAlamat("Alamat terisi otomatis dari peta. Periksa dan ubah jika kurang tepat.")
    } catch (err: any) {
      if (err?.name === "AbortError") return
      setInfoAlamat("Alamat otomatis tidak tersedia. Silakan isi manual.")
    }
  }

  function setDetailValue(key: string, value: string) {
    setDetail((prev) => ({ ...prev, [key]: value }))
  }

  // Validasi file: hanya JPG/PNG dan maksimal 5MB
  function validateFile(file: File): string | null {
    if (!ALLOWED_TYPES.includes(file.type)) return "Format file harus JPG atau PNG"
    if (file.size > MAX_FILE_SIZE) return "Ukuran file maksimal 5MB"
    return null
  }

  function handleFotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const err = validateFile(file)
    if (err) {
      alert(err)
      e.target.value = ""
      return
    }
    setFotoFile(file)
    setFotoPreview(URL.createObjectURL(file))
  }

  function handleKkSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const err = validateFile(file)
    if (err) {
      alert(err)
      e.target.value = ""
      return
    }
    setKkFile(file)
    setKkPreview(URL.createObjectURL(file))
  }

  async function uploadFile(file: File, folder: string): Promise<string> {
    const fileExt = file.name.split(".").pop()
    const fileName = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`

    const { error: uploadError } = await supabase.storage
      .from("bukti-pengajuan")
      .upload(fileName, file)

    if (uploadError) throw uploadError

    const { data: urlData } = supabase.storage
      .from("bukti-pengajuan")
      .getPublicUrl(fileName)

    return urlData.publicUrl
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!kategoriBencanaId) {
      alert("Pilih jenis bencana terlebih dahulu")
      return
    }

    if (!formData.tanggalKejadian || !formData.waktuKejadian) {
      alert("Isi tanggal dan jam kejadian")
      return
    }

    if (formData.tanggalKejadian > todayString()) {
      alert("Tanggal kejadian tidak boleh melebihi hari ini")
      return
    }

    setLoading(true)

    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const user = sessionData.session?.user

      if (!user) {
        alert("Sesi login habis, silakan login ulang")
        router.push("/login")
        return
      }

      const fotoUrl = fotoFile ? await uploadFile(fotoFile, "bencana") : null
      const fotoKkUrl = kkFile ? await uploadFile(kkFile, "bencana/kk") : null

      const noTiket = "DRT-" + Date.now()

      const lokasiFinal = koordinat
        ? `${formData.alamat} (Titik peta: ${koordinat.lat.toFixed(5)}, ${koordinat.lng.toFixed(5)})`
        : formData.alamat

      // Semua kolom angka pada Data Detail diubah ke integer (kosong = 0)
      const detailNumbers: Record<string, number> = {}
      ALL_DETAIL_KEYS.forEach((key) => {
        detailNumbers[key] = toInt(detail[key])
      })

      const { error: insertError } = await supabase.from("laporan_bencana").insert({
        no_tiket: noTiket,
        rt_rw_id: user.id,
        kategori_bencana_id: kategoriBencanaId,
        lokasi: lokasiFinal,
        jumlah_kk_terdampak: toInt(formData.jumlahKkTerdampak),
        jumlah_korban_jiwa: toInt(jumlahJiwa),
        kebutuhan_mendesak: formData.deskripsi,
        foto_url: fotoUrl,
        status: "baru",

        // kolom baru
        tanggal_kejadian: formData.tanggalKejadian,
        waktu_kejadian: formData.waktuKejadian,
        frekuensi: Math.max(1, toInt(formData.frekuensi)),
        urgensi: urgensi,
        taksiran_kerugian: toInt(taksiranKerugian),
        upaya_dilakukan: upayaDilakukan.trim() || null,
        kecamatan: formData.kecamatan.trim(),
        desa: formData.desa.trim(),
        daftar_korban: daftarKorban
          .filter((k) => k.nama.trim() !== "")
          .map((k) => ({
            nama: k.nama.trim(),
            usia: k.usia === "" ? null : toInt(k.usia),
          })),
        foto_kk_url: fotoKkUrl,
        ...detailNumbers,
      })

      if (insertError) throw insertError

      alert(`Laporan bencana berhasil dikirim! Nomor tiket: ${noTiket}`)
      router.push("/rtrw/dashboard")
    } catch (err: any) {
      alert("Gagal mengirim: " + err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#f8fafc] font-sans antialiased text-gray-950">

      <nav className="bg-white border-b border-gray-100 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-blue-900" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
            <span className="font-bold text-sm text-blue-950 tracking-wider uppercase">Sigap Bansos</span>
          </div>
          <button onClick={() => router.push("/rtrw/dashboard")} className="text-xs font-medium text-gray-500 hover:text-gray-900 border border-gray-200 rounded-lg px-3 py-1.5 bg-white shadow-sm">
            Batal
          </button>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 pb-12">

        <div className="lg:col-span-7 space-y-5">
          <div>
            <h1 className="text-2xl font-bold text-blue-950 tracking-tight">Lapor Bencana</h1>
            <p className="text-xs text-gray-400 mt-1">Laporkan kejadian bencana alam yang terjadi di wilayah Anda.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">

            {/* ---------- Lokasi ---------- */}
            <div className={`${cardClass} space-y-3`}>
              <label className={labelClass}>Lokasi Kejadian</label>

              <MapPicker onPick={handleMapPick} />
              {koordinat && (
                <p className="text-[10px] text-green-600 flex items-center gap-1">
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                  Titik lokasi terpilih: {koordinat.lat.toFixed(5)}, {koordinat.lng.toFixed(5)}
                </p>
              )}
              {infoAlamat && (
                <p className="text-[10px] text-gray-500">{infoAlamat}</p>
              )}

              <input
                type="text" name="alamat" value={formData.alamat} onChange={handleChange} required
                placeholder="Masukkan alamat lengkap atau patokan lokasi"
                className={inputClass}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Kecamatan</span>
                  <input
                    type="text" name="kecamatan" value={formData.kecamatan} onChange={handleChange} required
                    placeholder="Contoh: Garut Kota"
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Desa / Kelurahan</span>
                  <input
                    type="text" name="desa" value={formData.desa} onChange={handleChange} required
                    placeholder="Contoh: Kota Wetan"
                    className={inputClass}
                  />
                </div>
              </div>
              <p className="text-[10px] text-gray-400">Klik titik di peta di atas untuk menandai lokasi persis (opsional, tapi sangat membantu).</p>
            </div>

            {/* ---------- Waktu kejadian ---------- */}
            <div className={`${cardClass} space-y-3`}>
              <label className={labelClass}>Waktu Kejadian</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Tanggal</span>
                  <input
                    type="date" name="tanggalKejadian" value={formData.tanggalKejadian} onChange={handleChange}
                    max={todayString()} required
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Jam</span>
                  <input
                    type="time" name="waktuKejadian" value={formData.waktuKejadian} onChange={handleChange} required
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* ---------- Jenis bencana & frekuensi ---------- */}
            <div className={`${cardClass} space-y-3`}>
              <label className={labelClass}>Jenis Bencana</label>
              <select
                value={kategoriBencanaId} onChange={(e) => setKategoriBencanaId(e.target.value)} required
                className="w-full border border-gray-200 bg-gray-50/30 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-950 focus:bg-white transition-all appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20width%3D%2220%22%20height%3D%2220%22%20viewBox%3D%220%200%2020%2020%22%20fill%3D%22none%22%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%3E%3Cpath%20d%3D%22M5%207.5L10%2012.5L15%207.5%22%20stroke%3D%22%23475569%22%20stroke-width%3D%221.67%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22/%3E%3C/svg%3E')] bg-[length:1.25rem] bg-[right_0.875rem_center] bg-no-repeat"
              >
                <option value="">Pilih jenis bencana</option>
                {kategoriBencanaList.map((k) => (
                  <option key={k.id} value={k.id}>{k.nama_kategori}</option>
                ))}
              </select>

              <div className="space-y-1">
                <span className="block text-[11px] text-gray-500">Frekuensi (berapa kali kejadian terjadi)</span>
                <input
                  type="number" name="frekuensi" value={formData.frekuensi} onChange={handleChange}
                  min="1" onKeyDown={blockNonNumberKeys}
                  placeholder="Contoh: 1"
                  className={inputClass}
                />
              </div>
            </div>

            {/* ---------- Dampak: KK dan jiwa ---------- */}
            <div className={`${cardClass} space-y-3`}>
              <label className={labelClass}>Warga Terdampak</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Jumlah KK</span>
                  <input
                    type="number" name="jumlahKkTerdampak" value={formData.jumlahKkTerdampak} onChange={handleChange}
                    min="0" onKeyDown={blockNonNumberKeys}
                    placeholder="Contoh: 5"
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-[11px] text-gray-500">Jumlah jiwa (opsional)</span>
                  <input
                    type="number" value={jumlahJiwa} onChange={(e) => setJumlahJiwa(e.target.value)}
                    min="0" onKeyDown={blockNonNumberKeys}
                    placeholder="Contoh: 18"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* ---------- Deskripsi ---------- */}
            <div className={`${cardClass} space-y-2`}>
              <label className={labelClass}>Deskripsi & Kebutuhan Mendesak</label>
              <textarea
                name="deskripsi" rows={4} value={formData.deskripsi} onChange={handleChange} required
                placeholder="Ceritakan detail kejadian, kondisi terkini, dan kebutuhan mendesak di lokasi..."
                className={inputClass}
              />
            </div>

            {/* ---------- Data Detail (opsional, bisa dibuka-tutup) ---------- */}
            <div className={`${cardClass} space-y-4`}>
              <button
                type="button"
                onClick={() => setShowDetail(!showDetail)}
                aria-expanded={showDetail}
                className="w-full flex items-center justify-between text-left"
              >
                <span>
                  <span className={labelClass}>Data Detail</span>
                  <span className="block text-[10px] text-gray-400 mt-0.5">
                    Opsional. Isi jika datanya sudah ada, membantu petugas menilai kebutuhan bantuan.
                  </span>
                </span>
                <svg
                  className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${showDetail ? "rotate-180" : ""}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showDetail && (
                <div className="space-y-5 pt-1 border-t border-gray-100">

                  <div className="space-y-2 pt-3">
                    <p className="text-xs font-semibold text-gray-700">Kelompok rentan terdampak (orang)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {FIELD_RENTAN.map(([key, label]) => (
                        <NumberBox key={key} label={label} value={detail[key] ?? ""} onChange={(v) => setDetailValue(key, v)} />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gray-700">Korban (orang)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {FIELD_KORBAN.map(([key, label]) => (
                        <NumberBox key={key} label={label} value={detail[key] ?? ""} onChange={(v) => setDetailValue(key, v)} />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gray-700">Kondisi bangunan (unit)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      {FIELD_BANGUNAN.map(([key, label]) => (
                        <NumberBox key={key} label={label} value={detail[key] ?? ""} onChange={(v) => setDetailValue(key, v)} />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-gray-700">Taksiran kerugian (Rp)</p>
                    <input
                      type="number" min="0" value={taksiranKerugian}
                      onChange={(e) => setTaksiranKerugian(e.target.value)}
                      onKeyDown={blockNonNumberKeys}
                      placeholder="Contoh: 15000000"
                      className={inputClass}
                    />
                    {toInt(taksiranKerugian) > 0 && (
                      <p className="text-[10px] text-gray-500">
                        Rp {toInt(taksiranKerugian).toLocaleString("id-ID")}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-gray-700">Upaya yang sudah dilakukan</p>
                    <textarea
                      rows={3} value={upayaDilakukan} onChange={(e) => setUpayaDilakukan(e.target.value)}
                      placeholder="Contoh: warga kerja bakti, korban dievakuasi ke balai desa..."
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-gray-700">Nama korban</p>
                      <span className="text-[10px] text-gray-400">{daftarKorban.length} orang</span>
                    </div>

                    {daftarKorban.length === 0 && (
                      <p className="text-[11px] text-gray-400">
                        Belum ada nama. Tambahkan korban yang sudah terdata.
                      </p>
                    )}

                    {daftarKorban.map((korban, index) => (
                      <div key={index} className="grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-7 space-y-1">
                          <span className="block text-[11px] text-gray-500">Nama lengkap</span>
                          <input
                            type="text" value={korban.nama}
                            onChange={(e) => ubahKorban(index, "nama", e.target.value)}
                            placeholder="Nama lengkap korban"
                            className={inputClass}
                          />
                        </div>
                        <div className="col-span-3 space-y-1">
                          <span className="block text-[11px] text-gray-500">Usia</span>
                          <input
                            type="number" min="0" max="120" value={korban.usia}
                            onChange={(e) => ubahKorban(index, "usia", e.target.value)}
                            onKeyDown={blockNonNumberKeys}
                            placeholder="Tahun"
                            className={inputClass}
                          />
                        </div>
                        <button
                          type="button" onClick={() => hapusKorban(index)}
                          aria-label={`Hapus korban ${index + 1}`}
                          className="col-span-2 text-xs text-red-600 border border-red-100 bg-red-50/50 rounded-xl py-2.5 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}

                    <button
                      type="button" onClick={tambahKorban}
                      className="text-xs font-medium text-blue-900 border border-blue-100 bg-blue-50/50 rounded-xl px-3 py-2 hover:bg-blue-50"
                    >
                      + Tambah nama korban
                    </button>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gray-700">Foto KK korban</p>
                    <input
                      type="file" ref={kkInputRef} accept="image/jpeg,image/png"
                      onChange={handleKkSelect} className="hidden"
                    />
                    <div
                      onClick={() => kkInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-200 bg-gray-50/20 rounded-xl p-4 text-center hover:bg-gray-50/50 cursor-pointer transition-all flex flex-col items-center justify-center gap-1"
                    >
                      {kkPreview ? (
                        <img src={kkPreview} alt="Preview KK" className="h-20 rounded-lg object-cover" />
                      ) : (
                        <>
                          <span className="text-xs font-semibold text-gray-700">Ketuk untuk unggah foto KK</span>
                          <span className="text-[10px] text-gray-400">Format: JPG, PNG (Maks 5MB)</span>
                        </>
                      )}
                    </div>
                    {kkFile && (
                      <p className="text-[10px] text-green-600">Foto KK dipilih: {kkFile.name}</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ---------- Urgensi ---------- */}
            <div className={`${cardClass} space-y-2.5`}>
              <label className={labelClass}>Tingkat Urgensi</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button" onClick={() => setUrgensi("Rendah")}
                  className={`py-2.5 rounded-xl font-medium text-xs border transition-all flex items-center justify-center gap-1 ${urgensi === "Rendah" ? "bg-slate-100 border-slate-300 text-slate-800 font-bold" : "bg-gray-50/50 border-gray-200 text-gray-500"}`}
                >
                  ❕ Rendah
                </button>
                <button
                  type="button" onClick={() => setUrgensi("Sedang")}
                  className={`py-2.5 rounded-xl font-medium text-xs border transition-all flex items-center justify-center gap-1 ${urgensi === "Sedang" ? "bg-blue-50 border-blue-200 text-blue-600 font-bold" : "bg-gray-50/50 border-gray-200 text-gray-500"}`}
                >
                  ⚠ Sedang
                </button>
                <button
                  type="button" onClick={() => setUrgensi("Tinggi")}
                  className={`py-2.5 rounded-xl font-medium text-xs border transition-all flex items-center justify-center gap-1 ${urgensi === "Tinggi" ? "bg-red-50 border-red-200 text-red-600 font-bold" : "bg-gray-50/50 border-gray-200 text-gray-500"}`}
                >
                  🚨 Tinggi
                </button>
              </div>
            </div>

            {/* ---------- Foto kejadian ---------- */}
            <div className={`${cardClass} space-y-2`}>
              <label className={labelClass}>Lampiran Foto Kejadian</label>
              <input
                type="file"
                ref={fotoInputRef}
                accept="image/jpeg,image/png"
                onChange={handleFotoSelect}
                className="hidden"
              />
              <div
                onClick={() => fotoInputRef.current?.click()}
                className="border-2 border-dashed border-gray-200 bg-gray-50/20 rounded-xl p-6 text-center hover:bg-gray-50/50 cursor-pointer transition-all flex flex-col items-center justify-center gap-2"
              >
                {fotoPreview ? (
                  <img src={fotoPreview} alt="Preview" className="h-24 rounded-lg object-cover" />
                ) : (
                  <>
                    <svg className="w-8 h-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                    </svg>
                    <span className="text-xs font-semibold text-gray-700">Ketuk untuk unggah bukti foto</span>
                    <span className="text-[10px] text-gray-400">Format: JPG, PNG (Maks 5MB)</span>
                  </>
                )}
              </div>
              {fotoFile && (
                <p className="text-[10px] text-green-600 flex items-center gap-1">
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                  Foto terunggah: {fotoFile.name}
                </p>
              )}
            </div>

            <div className="space-y-3 pt-2">
              <button
                type="submit" disabled={loading}
                className="w-full bg-blue-950 hover:bg-blue-900 disabled:bg-gray-300 text-white text-xs font-bold rounded-xl py-3.5 flex items-center justify-center gap-2 transition-all shadow-sm"
              >
                <svg className="w-3.5 h-3.5 rotate-45" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                {loading ? "Mengirim Laporan..." : "Kirim Laporan"}
              </button>
              <p className="text-[10px] text-center text-gray-500 flex items-center justify-center gap-1">
                🔒 Data Anda dienkripsi dan dijamin kerahasiaannya.
              </p>
            </div>
          </form>
        </div>

        {/* ---------- Panel informasi ---------- */}
        <div className="lg:col-span-5 space-y-4 self-start lg:sticky lg:top-20">
          <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm space-y-3.5">
            <h3 className="text-xs font-bold text-blue-950 uppercase tracking-wider">Informasi Pelaporan</h3>
            <p className="text-xs text-gray-500 leading-relaxed font-light">
              Gunakan menu ini untuk melaporkan kejadian bencana alam yang membutuhkan penanganan segera di wilayah Anda.
            </p>
            <div className="border-t border-gray-100 pt-3 space-y-2 text-[11px] text-gray-500">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                <span>Respon cepat instansi terkait dalam waktu 1x24 jam.</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                <span>Laporan langsung terintegrasi dengan dasbor pusat Dinsos.</span>
              </div>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-100 rounded-2xl p-5 space-y-2">
            <h3 className="text-xs font-bold text-amber-900 uppercase tracking-wider">Laporan Awal</h3>
            <p className="text-xs text-amber-900/80 leading-relaxed">
              Laporan ini adalah laporan awal dari lapangan. Penanganan resmi oleh Dinas Sosial tetap memerlukan surat permohonan dari kelurahan atau kecamatan, yang akan dilengkapi petugas setelah laporan ditinjau.
            </p>
          </div>
        </div>

      </div>

      <footer className="text-center py-6 border-t border-gray-200/60 text-[10px] text-gray-400">
        &copy; 2026 SIGAP LINJAMSOS. Melayani dengan Empati dan Transparansi.
      </footer>
    </main>
  )
}