import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { gasPost } from '../api/gasClient.js'
import { generateSecureToken } from '../utils/security.js'
import {
  SWR_KEYS,
  readSwrCache,
  writeSwrCache,
  shouldSkipBackgroundPull,
  trackWrite,
} from '../composables/useSyncStatus.js'

export const LAYANAN_STATUSES = [
  { key: 'masuk', label: 'Masuk ke Sekretariat', shortLabel: 'Masuk Sekretariat', step: 1, color: 'blue' },
  { key: 'diproses', label: 'Sedang Dibuat Sekretariat', shortLabel: 'Sedang Dibuat', step: 2, color: 'orange' },
  { key: 'telaah', label: 'Telaah Pimpinan & Validasi', shortLabel: 'Telaah & Validasi', step: 3, color: 'yellow' },
  { key: 'menunggu_ttd', label: 'Proses Tanda Tangan Rektor', shortLabel: 'Menunggu TTD Rektor', step: 4, color: 'purple' },
  { key: 'selesai', label: 'Surat Selesai & Siap Diunduh', shortLabel: 'Selesai', step: 5, color: 'green' },
]

export const LAYANAN_SPECIAL_STATUSES = {
  revisi: { key: 'revisi', label: 'Perlu Kelengkapan / Revisi Pemohon', shortLabel: 'Revisi Berkas', color: 'yellow' },
  ditolak: { key: 'ditolak', label: 'Ditolak / Dibatalkan', shortLabel: 'Ditolak', color: 'red' },
}

export const JENIS_PERMOHONAN_OPTIONS = [
  { label: 'Surat Pengantar Jafung / LLDIKTI', kodeSurat: 'Speng' },
  { label: 'Surat Tugas', kodeSurat: 'ST' },
  { label: 'Surat Keputusan', kodeSurat: 'SK' },
  { label: 'Surat Keterangan', kodeSurat: 'SKet' },
  { label: 'Surat Rekomendasi', kodeSurat: 'SR' },
  { label: 'Surat Pengantar Umum', kodeSurat: 'Speng' },
  { label: 'Surat Undangan / Kerjasama', kodeSurat: 'SU' },
  { label: 'Lainnya (Manual)', kodeSurat: 'ST' },
]

export function getLayananStatusInfo(key) {
  return LAYANAN_STATUSES.find(s => s.key === key) || LAYANAN_SPECIAL_STATUSES[key] || LAYANAN_STATUSES[0]
}

export const useLayananSuratStore = defineStore('layananSurat', () => {
  const cached = readSwrCache(SWR_KEYS.layanan)
  const requests = ref(Array.isArray(cached) ? cached : [])
  const isLoading = ref(false)

  function syncSwr() {
    writeSwrCache(SWR_KEYS.layanan, requests.value)
  }

  const sortedRequests = computed(() =>
    [...requests.value].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  )

  const activeCount = computed(() =>
    requests.value.filter(r => !['selesai', 'ditolak'].includes(r.status)).length
  )

  const waitingTtdCount = computed(() =>
    requests.value.filter(r => r.status === 'menunggu_ttd').length
  )

  const waitingTelaahCount = computed(() =>
    requests.value.filter(r => r.status === 'telaah').length
  )

  function generateNextTrackingCode() {
    const year = String(new Date().getFullYear())
    const prefix = `TRK-${year}-`
    let maxSeq = 0
    for (const r of requests.value) {
      const code = String(r?.trackingCode || '')
      if (code.startsWith(prefix)) {
        const seq = parseInt(code.slice(prefix.length), 10)
        if (!isNaN(seq) && seq > maxSeq) maxSeq = seq
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`
  }

  async function fetchRequests({ silent = false } = {}) {
    if (silent && shouldSkipBackgroundPull()) return
    if (!silent && requests.value.length === 0) {
      isLoading.value = true
    }
    try {
      const res = await gasPost('get_table', { table: 'LayananSurat' })
      if (res && res.success && Array.isArray(res.data)) {
        if (silent && shouldSkipBackgroundPull()) return
        requests.value = res.data
        syncSwr()
      }
    } catch (e) {
      console.error('Gagal memuat LayananSurat:', e)
    } finally {
      isLoading.value = false
    }
  }

  async function createInternalRequest(data, author) {
    const nowIso = new Date().toISOString()
    const trackingCode = generateNextTrackingCode()
    const trackingToken = generateSecureToken('trk')
    const initialStatus = data.initialStatus || 'masuk'
    const statusLabel = getLayananStatusInfo(initialStatus).label

    const record = {
      id: 'REQ-' + Date.now(),
      type: 'LayananSurat',
      trackingCode,
      trackingToken,
      source: data.source || 'sekretariat',
      pemohonKategori: data.pemohonKategori || 'Dosen',
      pemohonNama: String(data.pemohonNama || '').trim(),
      pemohonNik: String(data.pemohonNik || '').trim(),
      pemohonNuptk: String(data.pemohonNuptk || '').trim(),
      pemohonUnit: String(data.pemohonUnit || '').trim(),
      pemohonEmail: String(data.pemohonEmail || '').trim().toLowerCase(),
      pemohonWa: String(data.pemohonWa || '').replace(/[^0-9]/g, ''),
      jenisSurat: data.jenisSurat || 'Surat Pengantar Umum',
      kodeSurat: data.kodeSurat || 'ST',
      perihal: String(data.perihal || '').trim(),
      keperluan: String(data.keperluan || '').trim(),
      tanggalDibutuhkan: data.tanggalDibutuhkan || '',
      lampiranFileName: data.lampiranFileName || '',
      lampiranBase64: data.lampiranBase64 || null,
      butuhTelaah: Boolean(data.butuhTelaah),
      penelaahLabel: data.penelaahLabel || '',
      status: initialStatus,
      catatanRevisi: '',
      nomorSurat: '',
      linkedDocId: '',
      createdBy: author?.id || null,
      createdByName: author?.name || 'Sekretariat',
      createdAt: nowIso,
      updatedAt: nowIso,
      timeline: [
        {
          status: initialStatus,
          label: statusLabel,
          at: nowIso,
          by: author?.name || 'Sekretariat Rektorat',
          note: data.note || 'Permohonan dicatat oleh Sekretariat / Senat untuk diproses.',
        },
      ],
    }

    requests.value.push(record)
    syncSwr()
    trackWrite(gasPost('save_data', { table: 'LayananSurat', record }), 'Permohonan tersimpan').then((res) => {
      if (res && res.success && res.document) {
        Object.assign(record, res.document)
        delete record.lampiranBase64
        syncSwr()
      }
    })
    return { success: true, record }
  }

  async function updateRequest(id, updates) {
    const idx = requests.value.findIndex(r => r.id === id)
    if (idx === -1) return { success: false, error: 'Data permohonan tidak ditemukan.' }

    const updated = {
      ...requests.value[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    }
    requests.value[idx] = updated
    syncSwr()

    trackWrite(gasPost('update_data', { table: 'LayananSurat', record: updated }), 'Status permohonan diperbarui').then((res) => {
      if (res && res.success && res.document) {
        requests.value[idx] = { ...requests.value[idx], ...res.document }
        delete requests.value[idx].lampiranBase64
        delete requests.value[idx].finalPdfBase64
        syncSwr()
      }
    })
    return { success: true, record: requests.value[idx] }
  }

  async function transitionStatus(id, nextStatus, actorName, note = '', extraFields = {}) {
    const req = requests.value.find(r => r.id === id)
    if (!req) return { success: false, error: 'Data permohonan tidak ditemukan.' }

    const info = getLayananStatusInfo(nextStatus)
    const nowIso = new Date().toISOString()
    const history = Array.isArray(req.timeline) ? [...req.timeline] : []
    history.push({
      status: nextStatus,
      label: info.label,
      at: nowIso,
      by: actorName || 'Admin E-Office',
      note: String(note || '').trim(),
    })

    return await updateRequest(id, {
      ...extraFields,
      status: nextStatus,
      timeline: history,
    })
  }

  async function deleteRequest(id) {
    const idx = requests.value.findIndex(r => r.id === id)
    if (idx === -1) return false
    requests.value.splice(idx, 1)
    syncSwr()
    trackWrite(gasPost('delete_data', { table: 'LayananSurat', id }), 'Permohonan dihapus')
    return true
  }

  /**
   * Sinkronisasi otomatis apabila permohonan terhubung ke dokumen Surat Keluar (linkedDocId)
   */
  async function syncFromLinkedDocument(doc, actorName) {
    if (!doc) return
    const req = requests.value.find(r => r.linkedDocId === doc.id || r.id === doc.linkedRequestId)
    if (!req) return

    let mappedStatus = req.status
    if (doc.status === 'verifikasi') mappedStatus = 'telaah'
    else if (doc.status === 'penomoran') mappedStatus = 'diproses'
    else if (doc.status === 'menunggu_tte') mappedStatus = 'menunggu_ttd'
    else if (doc.status === 'selesai') mappedStatus = 'selesai'

    const extra = {
      linkedDocId: doc.id,
      linkedDocToken: doc.shareToken || req.linkedDocToken || '',
      nomorSurat: doc.nomorSurat || req.nomorSurat || '',
    }

    if (doc.status === 'selesai') {
      if (doc.driveViewUrl) extra.finalDriveViewUrl = doc.driveViewUrl
      if (doc.driveDownloadUrl) extra.finalDriveDownloadUrl = doc.driveDownloadUrl
      if (doc.tte) extra.tteInfo = doc.tte
    }

    if (mappedStatus !== req.status) {
      const note = mappedStatus === 'selesai'
        ? `Surat telah ditandatangani resmi (${doc.nomorSurat || 'Selesai'}) dan siap diunduh.`
        : `Disinkronkan dari proses Surat Keluar (${doc.nomorSurat || doc.id}).`
      await transitionStatus(req.id, mappedStatus, actorName || 'Sistem E-Office', note, extra)
    } else {
      await updateRequest(req.id, extra)
    }
  }

  return {
    requests,
    isLoading,
    sortedRequests,
    activeCount,
    waitingTtdCount,
    waitingTelaahCount,
    fetchRequests,
    createInternalRequest,
    updateRequest,
    transitionStatus,
    deleteRequest,
    syncFromLinkedDocument,
    getLayananStatusInfo,
  }
})
