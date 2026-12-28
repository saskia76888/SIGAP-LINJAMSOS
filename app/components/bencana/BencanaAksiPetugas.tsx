"use client"

import { useState } from "react"
import { supabase } from "@/lib/supabase"

// Aksi petugas untuk satu laporan bencana di halaman /admin/verifikasi.
// Alurnya: baru -> survey -> diverifikasi (diteruskan ke Kabid) -> disetujui/ditolak (oleh Kabid).
// Petugas tidak bisa menyetujui sendiri. Rekomendasi ke Kabid baru bisa dikirim kalau berkas resmi
// (skala, nomor surat, PDF surat kelurahan/kecamatan, dan SK Tanggap Darurat untuk skala makro) sudah lengkap.

const MAKS_UKURAN = 5 * 1024 * 1024 // 5MB
const TIPE_BOLEH = ["application/pdf", "image/jpeg", "image/png"]

type Props = {
  raw: any
  // Dipanggil setelah berkas resmi tersimpan, supaya halaman induk ikut memperbarui datanya
  onBerkasTersimpan: (hasil: Record<string, string | null>) => void
  // Dipanggil setelah status berhasil diubah (halaman induk menutup modal dan memuat ulang daftar)
  onStatusTersimpan: () => void
}

function pesanGalat(err: any) {
  const pesan = String(err?.message || err || "")
  if (pesan.toLowerCase().includes("row-level security")) {
    return (
      pesan +
      "\n\nAkun petugas belum diizinkan oleh aturan RLS Supabase (pada tabel atau storage bucket). Minta dibuatkan policy-nya."
    )
  }
  return pesan
}

async function unggah(file: File, folder: string): Promise<string> {
  const ext = file.name.split(".").pop()
  const namaFile = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`

  const { error } = await supabase.storage.from("bukti-pengajuan").upload(namaFile, file)
  if (error) throw error

  const { data } = supabase.storage.from("bukti-pengajuan").getPublicUrl(namaFile)
  return data.publicUrl
}

function Centang({ ok, teks }: { ok: boolean; teks: string }) {
  return (
    <li className={`flex items-center gap-2 text-[11px] ${ok ? "text-emerald-700" : "text-gray-500"}`}>
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
          ok ? "bg-emerald-100 text-emerald-700" : "bg-gray-200 text-gray-500"
        }`}
      >
        {ok ? "✓" : "•"}
      </span>
      {teks}
    </li>
  )
}

export default function BencanaAksiPetugas({ raw, onBerkasTersimpan, onStatusTersimpan }: Props) {
  const [skala, setSkala] = useState<string>(raw?.skala_bencana || "")
  const [nomorSurat, setNomorSurat] = useState<string>(raw?.nomor_surat || "")
  const [suratFile, setSuratFile] = useState<File | null>(null)
  const [skFile, setSkFile] = useState<File | null>(null)
  const [resetKey, setResetKey] = useState(0) // dipakai untuk mengosongkan kotak pilih file setelah simpan
  const [catatan, setCatatan] = useState("")
  const [savingBerkas, setSavingBerkas] = useState(false)
  const [savingStatus, setSavingStatus] = useState(false)

  // Berkas yang sudah benar-benar tersimpan di database
  const [tersimpan, setTersimpan] = useState({
    skala: (raw?.skala_bencana as string) || "",
    nomor: (raw?.nomor_surat as string) || "",
    suratUrl: (raw?.surat_keterangan_url as string) || "",
    skUrl: (raw?.sk_tanggap_darurat_url as string) || "",
  })

  // Sama seperti usulan BPJS: yang sudah disetujui tidak bisa diubah lagi dari halaman petugas
  const terkunci = ["disetujui", "selesai"].includes(String(raw?.status || "").toLowerCase())

  const perluSk = tersimpan.skala === "makro"
  const kurang: string[] = []
  if (!tersimpan.skala) kurang.push("skala bencana")
  if (!tersimpan.nomor) kurang.push("nomor surat")
  if (!tersimpan.suratUrl) kurang.push("PDF surat dari kelurahan/kecamatan")
  if (perluSk && !tersimpan.skUrl) kurang.push("SK Tanggap Darurat Bupati")
  const berkasLengkap = kurang.length === 0

  const adaPerubahan =
    skala !== tersimpan.skala || nomorSurat.trim() !== tersimpan.nomor || !!suratFile || !!skFile

  const sibuk = savingBerkas || savingStatus

  function pilihFile(e: React.ChangeEvent<HTMLInputElement>, simpanKe: (f: File | null) => void) {
    const file = e.target.files?.[0]
    if (!file) {
      simpanKe(null)
      return
    }
    if (!TIPE_BOLEH.includes(file.type)) {
      alert("Format file harus PDF, JPG, atau PNG.")
      e.target.value = ""
      simpanKe(null)
      return
    }
    if (file.size > MAKS_UKURAN) {
      alert("Ukuran file maksimal 5MB.")
      e.target.value = ""
      simpanKe(null)
      return
    }
    simpanKe(file)
  }

  async function simpanBerkas() {
    if (!skala) {
      alert("Pilih skala bencana terlebih dahulu.")
      return
    }
    if (!nomorSurat.trim()) {
      alert("Isi nomor surat permohonan dari kelurahan/kecamatan.")
      return
    }

    setSavingBerkas(true)
    try {
      const suratUrl = suratFile ? await unggah(suratFile, "bencana/surat") : tersimpan.suratUrl || null
      const skUrl = skFile ? await unggah(skFile, "bencana/sk") : tersimpan.skUrl || null

      const payload = {
        skala_bencana: skala,
        nomor_surat: nomorSurat.trim(),
        surat_keterangan_url: suratUrl,
        sk_tanggap_darurat_url: skUrl,
      }

      const { data, error } = await supabase
        .from("laporan_bencana")
        .update(payload)
        .eq("id", raw.id)
        .select("id")

      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error(
          "Tidak ada data yang berubah. Kemungkinan akun ini tidak diizinkan mengubah tabel laporan_bencana (aturan RLS di Supabase)."
        )
      }

      setTersimpan({
        skala,
        nomor: nomorSurat.trim(),
        suratUrl: suratUrl || "",
        skUrl: skUrl || "",
      })
      setSuratFile(null)
      setSkFile(null)
      setResetKey((k) => k + 1)
      onBerkasTersimpan(payload)
      alert("Berkas resmi tersimpan.")
    } catch (err: any) {
      alert("Gagal menyimpan berkas: " + pesanGalat(err))
    } finally {
      setSavingBerkas(false)
    }
  }

  async function ubahStatus(target: "survey" | "diverifikasi" | "ditolak") {
    if (target === "ditolak" && !catatan.trim()) {
      alert("Alasan penolakan wajib diisi di kolom catatan (misal: tidak ada surat permohonan resmi dari kecamatan).")
      return
    }
    if (target === "diverifikasi") {
      if (adaPerubahan) {
        alert('Ada perubahan berkas yang belum disimpan. Klik "Simpan Berkas Resmi" dulu.')
        return
      }
      if (!berkasLengkap) {
        alert("Berkas resmi belum lengkap: " + kurang.join(", ") + ".")
        return
      }
    }

    setSavingStatus(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const user = sessionData.session?.user
      if (!user) {
        alert("Sesi login habis, silakan login ulang.")
        return
      }

      const { data, error } = await supabase
        .from("laporan_bencana")
        .update({ status: target })
        .eq("id", raw.id)
        .select("id")

      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error(
          "Tidak ada data yang berubah. Kemungkinan akun ini tidak diizinkan mengubah tabel laporan_bencana (aturan RLS di Supabase)."
        )
      }

      await supabase.from("riwayat_status").insert({
        ref_tabel: "laporan_bencana",
        ref_id: raw.id,
        status: target,
        catatan: catatan.trim() || null,
        changed_by: user.id,
      })

      alert(
        target === "diverifikasi"
          ? "Laporan direkomendasikan ke Kabid."
          : target === "survey"
          ? "Laporan ditandai sedang disurvei."
          : "Laporan ditolak."
      )
      onStatusTersimpan()
    } catch (err: any) {
      alert("Gagal memperbarui status: " + pesanGalat(err))
    } finally {
      setSavingStatus(false)
    }
  }

  const inputTerang =
    "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60"

  return (
    <div className="space-y-4">
      {/* Berkas resmi dari kelurahan/kecamatan */}
      <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-gray-900">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Berkas Resmi Kelurahan/Kecamatan</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-gray-600">
            Laporan RT/RW hanyalah laporan awal. Penanganan resmi Dinsos memerlukan surat permohonan dari kepala desa
            atau camat. Catat nomor surat dan unggah PDF-nya di sini.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-gray-700">Skala bencana</label>
            <select value={skala} onChange={(e) => setSkala(e.target.value)} disabled={terkunci} className={inputTerang}>
              <option value="">Pilih skala</option>
              <option value="mikro">Mikro (kades lapor ke camat)</option>
              <option value="makro">Makro (camat lapor ke bupati)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-gray-700">Nomor surat permohonan</label>
            <input
              type="text"
              value={nomorSurat}
              onChange={(e) => setNomorSurat(e.target.value)}
              disabled={terkunci}
              placeholder="Contoh: 460/123/Kesra"
              className={inputTerang}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-gray-700">
            Surat permohonan dari kelurahan/kecamatan (PDF)
          </label>
          <input
            key={`surat-${resetKey}`}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            disabled={terkunci}
            onChange={(e) => pilihFile(e, setSuratFile)}
            className="block w-full text-xs text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700"
          />
          {tersimpan.suratUrl && (
            <p className="mt-1 text-[11px] text-emerald-700">
              Sudah tersimpan.{" "}
              <a href={tersimpan.suratUrl} target="_blank" rel="noopener noreferrer" className="underline">
                Buka surat
              </a>
              {" "}Pilih file baru hanya jika ingin menggantinya.
            </p>
          )}
        </div>

        {skala === "makro" && (
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-gray-700">SK Tanggap Darurat Bupati (PDF)</label>
            <input
              key={`sk-${resetKey}`}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              disabled={terkunci}
              onChange={(e) => pilihFile(e, setSkFile)}
              className="block w-full text-xs text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700"
            />
            {tersimpan.skUrl && (
              <p className="mt-1 text-[11px] text-emerald-700">
                Sudah tersimpan.{" "}
                <a href={tersimpan.skUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  Buka SK
                </a>
              </p>
            )}
          </div>
        )}

        <ul className="space-y-1 border-t border-indigo-100 pt-3">
          <Centang ok={!!tersimpan.skala} teks="Skala bencana ditentukan" />
          <Centang ok={!!tersimpan.nomor} teks="Nomor surat tercatat" />
          <Centang ok={!!tersimpan.suratUrl} teks="PDF surat kelurahan/kecamatan terunggah" />
          {perluSk && <Centang ok={!!tersimpan.skUrl} teks="SK Tanggap Darurat Bupati terunggah (skala makro)" />}
        </ul>

        {!terkunci && (
          <button
            type="button"
            onClick={simpanBerkas}
            disabled={sibuk}
            className="w-full rounded-lg bg-indigo-700 py-2.5 text-xs font-bold text-white transition-all hover:bg-indigo-800 disabled:bg-gray-300"
          >
            {savingBerkas ? "Menyimpan berkas..." : "Simpan Berkas Resmi"}
          </button>
        )}
      </div>

      {/* Catatan dan tombol status */}
      <div>
        <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wide">
          Catatan Verifikasi <span className="normal-case font-medium text-gray-400">(wajib diisi jika menolak)</span>
        </label>
        <textarea
          value={catatan}
          onChange={(e) => setCatatan(e.target.value)}
          rows={3}
          disabled={terkunci}
          placeholder="Tuliskan hasil survei lapangan, hasil koordinasi dengan camat/kades, atau alasan penolakan..."
          className="w-full bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-gray-700 rounded-xl p-3 text-xs text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:border-purple-600 dark:focus:border-purple-500 transition-all disabled:opacity-60"
        />
      </div>

      {terkunci ? (
        <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-xl p-3">
          Laporan ini sudah disetujui dan tidak dapat diubah lagi dari halaman petugas.
        </p>
      ) : (
        <div className="space-y-3">
          {!berkasLengkap && (
            <p className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg p-2.5 leading-relaxed">
              Belum bisa direkomendasikan ke Kabid. Yang masih kurang: {kurang.join(", ")}.
            </p>
          )}
          {berkasLengkap && adaPerubahan && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
              Ada perubahan berkas yang belum disimpan. Klik &quot;Simpan Berkas Resmi&quot; dulu.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => ubahStatus("ditolak")}
              disabled={sibuk}
              className="w-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 disabled:opacity-60 text-xs font-bold rounded-xl py-3.5 transition-all"
            >
              Tolak / Kembalikan
            </button>
            <button
              type="button"
              onClick={() => ubahStatus("survey")}
              disabled={sibuk}
              className="w-full border border-purple-200 dark:border-purple-500/30 bg-purple-50 hover:bg-purple-100 dark:bg-purple-500/10 dark:hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 disabled:opacity-60 text-xs font-bold rounded-xl py-3.5 transition-all"
            >
              Tandai Sedang Survei
            </button>
            <button
              type="button"
              onClick={() => ubahStatus("diverifikasi")}
              disabled={sibuk || !berkasLengkap || adaPerubahan}
              className="w-full bg-[#1e1b4b] hover:bg-purple-900 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:bg-gray-300 dark:disabled:bg-gray-700 text-white text-xs font-bold rounded-xl py-3.5 transition-all shadow-sm"
            >
              {savingStatus ? "Menyimpan..." : "Rekomendasikan ke Kabid"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}