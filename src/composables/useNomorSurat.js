/**
 * useNomorSurat.js — Auto-number generator for Surat Keluar, SPPD, and Formulir HR
 * Sesuai SOP Penomoran Universitas Sapta Mandiri:
 * - Surat Keluar: [No_Urut].[Kode_Nomor]/[Singkatan]/[Unit]/[Bulan_Romawi]/[Tahun]
 * - SPPD:         [No_Urut].12/SPPD/[Unit]/[Bulan_Romawi]/[Tahun]
 * - Formulir HR:  [No_Urut].[Kode_Form]/[Singkatan_Form]/[Kategori]/KEP/[Bulan_Romawi]/[Tahun]
 * - Reset No_Urut per Jenis Surat & Unit per Tahun (kembali ke 001 tiap ganti tahun), memakai max + 1 (anti-dobel)
 */

import { useMasterDataStore } from '../stores/masterData.js'
import { KODE_SURAT_LIST } from '../data/orgData.js'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

export const FORMULIR_HR_DEFAULTS = [
  { kodeForm: '01', singkatanForm: 'FCT', label: 'Formulir Cuti (FCT)' },
  { kodeForm: '02', singkatanForm: 'FIZ', label: 'Formulir Izin (FIZ)' },
  { kodeForm: '03', singkatanForm: 'FPK', label: 'Formulir Pengajuan Kegiatan (FPK)' },
  { kodeForm: '04', singkatanForm: 'FPD', label: 'Formulir Pengembangan Diri / Studi (FPD)' },
  { kodeForm: '05', singkatanForm: 'FKL', label: 'Formulir Klaim / Tunjangan (FKL)' },
  { kodeForm: '06', singkatanForm: 'FUPS', label: 'Formulir Usulan Perubahan Status (FUPS)' },
  { kodeForm: '07', singkatanForm: 'FEK', label: 'Formulir Evaluasi Kinerja (FEK)' },
]

export const KATEGORI_HR_LIST = [
  { code: 'Ds', label: 'Ds — Dosen' },
  { code: 'Tk', label: 'Tk — Tenaga Kependidikan (Tendik)' },
  { code: 'Um', label: 'Um — Umum / Seluruh Pegawai' },
]

export function toRoman(month) {
  return ROMAN[month] ?? ''
}

export function padNumber(n, width = 3) {
  return String(n).padStart(width, '0')
}

/**
 * Ekstrak angka nomor urut di awal nomor surat (misal "012.08/ST/REK/XI/2026" -> 12)
 */
export function parseNomorUrut(nomorSurat) {
  if (!nomorSurat) return 0
  const m = String(nomorSurat).trim().match(/^(\d{1,5})(?:[./-]|$)/)
  return m ? parseInt(m[1], 10) : 0
}

/**
 * Normalisasi kunci jenis surat agar pencocokan konsisten tanpa tergantung huruf besar/kecil.
 */
export function normalizeJenisKey(val) {
  return String(val || '').trim().toUpperCase()
}

/**
 * Ekstrak singkatan jenis surat dari nomor surat (misal "012.08/ST/REK/XI/2026" -> "ST")
 */
export function parseNomorJenis(nomorSurat) {
  if (!nomorSurat) return ''
  const m = String(nomorSurat).trim().match(/^\d{1,5}(?:\.\d{1,3})?\/([^/\s]+)\//)
  return m ? m[1].trim() : ''
}

/**
 * Ekstrak kode angka jenis surat dari nomor surat (misal "012.08/ST/REK/XI/2026" -> "08")
 */
export function parseNomorKodeAngka(nomorSurat) {
  if (!nomorSurat) return ''
  const m = String(nomorSurat).trim().match(/^\d{1,5}\.(\d{1,3})\//)
  return m ? m[1].trim() : ''
}

/**
 * Ekstrak tahun 4 digit dari nomor surat (misal ".../XI/2026" -> 2026), fallback ke tanggal dokumen
 */
export function parseNomorYear(nomorSurat, fallbackDateStr) {
  if (nomorSurat) {
    const m = String(nomorSurat).match(/\/(20\d{2})\s*$/)
    if (m) return parseInt(m[1], 10)
  }
  if (fallbackDateStr) {
    const d = new Date(fallbackDateStr)
    if (!isNaN(d.getTime())) return d.getFullYear()
  }
  return new Date().getFullYear()
}

/**
 * Hitung nomor urut berikutnya (MAX + 1) secara terpisah per Jenis Surat, Unit, dan Tahun.
 * Menggabungkan seluruh dokumen (Surat Keluar sistem, Buku Agenda Manual, Layanan Surat, dan SPPD)
 * agar tidak pernah terjadi nomor duplikat meski ada surat yang dihapus,
 * dan otomatis reset ke 001 untuk setiap jenis surat di setiap pergantian tahun.
 */
export function getNextUnitYearlySequence(allRecords = [], unitId, targetDate = new Date(), options = {}) {
  const opts = typeof options === 'string' ? { kodeSurat: options } : (options || {})
  const dateObj = targetDate instanceof Date && !isNaN(targetDate.getTime())
    ? targetDate
    : new Date(targetDate || Date.now())
  const targetYear = dateObj.getFullYear()

  const isTargetHr = Boolean(opts.isFormulirHR)
  const targetJenis = normalizeJenisKey(isTargetHr ? (opts.singkatanForm || opts.kodeSurat) : opts.kodeSurat)
  const targetKodeAngka = String(isTargetHr ? (opts.kodeForm || opts.kodeNomor || '') : (opts.kodeNomor || '')).trim()
  const targetUnitKode = String(opts.unitKode || '').trim().toUpperCase()

  let maxUrut = 0
  for (const rec of allRecords) {
    if (!rec || !rec.nomorSurat) continue

    const parts = String(rec.nomorSurat).trim().split('/')
    const recIsHr = Boolean(rec.isFormulirHR) || (parts.length === 6 && String(parts[3] || '').toUpperCase() === 'KEP')

    // Formulir HR dan Surat Keluar/SPPD tidak pernah bercampur
    if (isTargetHr !== recIsHr) continue

    if (!isTargetHr) {
      if (rec.unitId && unitId) {
        if (rec.unitId !== unitId) continue
      } else if (!rec.unitId && targetUnitKode && parts.length >= 3) {
        if (String(parts[2] || '').trim().toUpperCase() !== targetUnitKode) continue
      }
    }

    const recYear = parseNomorYear(rec.nomorSurat, rec.tanggal || rec.createdAt)
    if (recYear !== targetYear) continue

    // Pisahkan urutan per jenis surat terdaftar
    if (targetJenis) {
      const recJenisFromNo = normalizeJenisKey(parseNomorJenis(rec.nomorSurat))
      const recJenisFromField = normalizeJenisKey(
        recIsHr
          ? (rec.singkatanForm || rec.kodeSurat)
          : ((rec.type === 'SPPD' || rec.isSPPD) ? 'SPPD' : rec.kodeSurat)
      )
      const effectiveRecJenis = recJenisFromNo || recJenisFromField
      if (effectiveRecJenis) {
        if (effectiveRecJenis !== targetJenis) continue
      } else if (targetKodeAngka) {
        if (parseNomorKodeAngka(rec.nomorSurat) !== targetKodeAngka) continue
      } else {
        continue
      }
    }

    const urut = parseNomorUrut(rec.nomorSurat)
    if (urut > maxUrut) maxUrut = urut
  }

  return maxUrut + 1
}

/**
 * Generate Surat Keluar number
 * Format: [No_Urut].[Kode_Nomor]/[Singkatan]/[Unit]/[Bulan_Romawi]/[Tahun]
 * Example: 002.01/SK/ILKOM/V/2026
 */
export function generateNomorSuratKeluar({ noUrut, kodeSurat, unitKode, date = new Date() }) {
  const dateObj = date instanceof Date && !isNaN(date.getTime()) ? date : new Date()
  const month = toRoman(dateObj.getMonth() + 1)
  const year = dateObj.getFullYear()
  const urut = padNumber(noUrut)

  let kodeList = KODE_SURAT_LIST
  try {
    const mdStore = useMasterDataStore()
    if (Array.isArray(mdStore?.kodeSurat) && mdStore.kodeSurat.length > 0) {
      kodeList = mdStore.kodeSurat
    }
  } catch {
    kodeList = KODE_SURAT_LIST
  }

  const targetKey = normalizeJenisKey(kodeSurat)
  const suratConfig = kodeList.find(k => normalizeJenisKey(k.singkatan) === targetKey)
  const kodeNomor = suratConfig ? suratConfig.kodeNomor : '00'
  const singkatan = suratConfig ? suratConfig.singkatan : kodeSurat

  return `${urut}.${kodeNomor}/${singkatan}/${unitKode}/${month}/${year}`
}

/**
 * Generate SPPD number sesuai SOP Tabel A (Kode 12 = SPPD)
 * Format: [No_Urut].12/SPPD/[Unit]/[Bulan_Romawi]/[Tahun]
 * Example: 001.12/SPPD/REK/XI/2026
 */
export function generateNomorSppd({ noUrut, unitKode, date = new Date() }) {
  const dateObj = date instanceof Date && !isNaN(date.getTime()) ? date : new Date()
  const month = toRoman(dateObj.getMonth() + 1)
  const year = dateObj.getFullYear()
  const urut = padNumber(noUrut)
  const kodeUnit = unitKode || 'REK'

  return `${urut}.12/SPPD/${kodeUnit}/${month}/${year}`
}

/**
 * Generate Formulir HR / Kepegawaian number
 * Format: [No_Urut].[Kode_Form]/[Singkatan_Form]/[Kategori]/KEP/[Bulan_Romawi]/[Tahun]
 * Example: 001.06/FUPS/Ds/KEP/XI/2026
 */
export function generateNomorFormulirHR({ noUrut, kodeForm, singkatanForm, kategori, date = new Date() }) {
  const dateObj = date instanceof Date && !isNaN(date.getTime()) ? date : new Date()
  const month = toRoman(dateObj.getMonth() + 1)
  const year = dateObj.getFullYear()
  const urut = padNumber(noUrut)
  return `${urut}.${kodeForm}/${singkatanForm}/${kategori}/KEP/${month}/${year}`
}

/** Legacy helper kept for compatibility */
export function getNextSequence(documents, prefix) {
  const matching = documents.filter(d => d.nomorSurat?.startsWith(prefix))
  return matching.length + 1
}
