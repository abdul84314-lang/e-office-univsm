import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  generateNomorSuratKeluar,
  generateNomorFormulirHR,
  getNextUnitYearlySequence,
} from '../composables/useNomorSurat.js'
import { getUnitKode } from '../composables/useKopSurat.js'
import { gasGet, gasPost } from '../api/gasClient.js'
import { useSppdStore } from './sppd.js'
import { useLayananSuratStore } from './layananSurat.js'
import { generateSecureToken } from '../utils/security.js'
import {
  SWR_KEYS,
  readSwrCache,
  writeSwrCache,
  shouldSkipBackgroundPull,
  trackWrite,
} from '../composables/useSyncStatus.js'

export const DOCUMENT_STATUSES = [
  { key: 'draft', label: 'Draft', color: 'gray', step: 0 },
  { key: 'verifikasi', label: 'Verifikasi Atasan', color: 'yellow', step: 1 },
  { key: 'penomoran', label: 'Penomoran TU', color: 'blue', step: 2 },
  { key: 'menunggu_tte', label: 'Menunggu TTE', color: 'purple', step: 3 },
  { key: 'selesai', label: 'Selesai', color: 'green', step: 4 },
]

export const DEFAULT_SIGNER = {
  nama:   'Abdul Hamid, S.Kom., M.M., M.Kom.',
  jabatan: 'Rektor Universitas Sapta Mandiri',
  nidn:   '1101018501',
  nik:    '711018210693',
}

export const useDocumentsStore = defineStore('documents', () => {
  const cachedDocs = readSwrCache(SWR_KEYS.docs)
  const documents = ref(Array.isArray(cachedDocs?.documents) ? cachedDocs.documents : [])
  const agendaManual = ref(Array.isArray(cachedDocs?.agendaManual) ? cachedDocs.agendaManual : [])
  const isLoading = ref(false)

  function syncSwr() {
    writeSwrCache(SWR_KEYS.docs, { documents: documents.value, agendaManual: agendaManual.value })
  }

  const totalDocuments = computed(() => documents.value.length)
  const pendingApprovals = computed(() => documents.value.filter(d => ['verifikasi', 'pengesahan', 'menunggu_tte'].includes(d.status)).length)

  const sortedDocuments = computed(() =>
    [...documents.value].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  )

  const sortedAgenda = computed(() =>
    [...agendaManual.value].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  )

  /** Gabungkan semua record bernomor (Surat Keluar + Agenda Manual + SPPD + Layanan Surat) untuk hitung max+1 anti-dobel */
  function getAllNumberedRecords() {
    let sppdRecords = []
    let layananRecords = []
    try {
      const sppdStore = useSppdStore()
      sppdRecords = sppdStore.sppdList || []
    } catch {}
    try {
      const layananStore = useLayananSuratStore()
      layananRecords = (layananStore.requests || []).filter(r => r && r.nomorSurat)
    } catch {}
    return [...documents.value, ...agendaManual.value, ...sppdRecords, ...layananRecords]
  }

  function previewNextNomorSurat({ unitId, kodeSurat, date = new Date() }) {
    const unitKode = getUnitKode(unitId)
    const noUrut = getNextUnitYearlySequence(getAllNumberedRecords(), unitId, date, {
      kodeSurat,
      unitKode,
    })
    return generateNomorSuratKeluar({
      noUrut,
      kodeSurat,
      unitKode,
      date,
    })
  }

  function previewNextNomorHR({ kodeForm, singkatanForm, kategori, date = new Date() }) {
    const noUrut = getNextUnitYearlySequence(getAllNumberedRecords(), 'kep', date, {
      isFormulirHR: true,
      singkatanForm,
      kodeForm,
    })
    return generateNomorFormulirHR({
      noUrut,
      kodeForm,
      singkatanForm,
      kategori,
      date,
    })
  }

  async function fetchDocuments({ silent = false } = {}) {
    if (silent && shouldSkipBackgroundPull()) return
    if (!silent && documents.value.length === 0) {
      isLoading.value = true
    }
    try {
      const res = await gasGet('get_documents')
      if (res && res.success) {
        if (silent && shouldSkipBackgroundPull()) return
        documents.value = res.documents.filter(d => d.type === 'SuratKeluar' || (!d.isSPPD && !d.asalSurat && d.type !== 'AgendaManual' && d.type !== 'SuratMasuk' && d.type !== 'LayananSurat' && !String(d.id).startsWith('SM-') && !String(d.id).startsWith('REQ-')))
        agendaManual.value = res.documents.filter(d => d.type === 'AgendaManual')
        syncSwr()
      }
    } catch (e) {
      console.error('Failed to fetch documents', e)
    } finally {
      isLoading.value = false
    }
  }

  const getStatusInfo = (key) => DOCUMENT_STATUSES.find(s => s.key === key) ?? DOCUMENT_STATUSES[0]

  function getNextStatus(currentStatus) {
    const idx = DOCUMENT_STATUSES.findIndex(s => s.key === currentStatus)
    return idx < DOCUMENT_STATUSES.length - 1 ? DOCUMENT_STATUSES[idx + 1].key : currentStatus
  }

  function getPrevStatus(currentStatus) {
    const idx = DOCUMENT_STATUSES.findIndex(s => s.key === currentStatus)
    return idx > 0 ? DOCUMENT_STATUSES[idx - 1].key : currentStatus
  }

  function generateShareToken() {
    return generateSecureToken('srt')
  }

  async function createDocument(data, author) {
    const doc = {
      id: 'DOC-' + new Date().getTime(),
      shareToken: generateShareToken(),
      type: 'SuratKeluar',
      ...data,
      createdBy: author.id,
      nomorSurat: null,
      status: 'draft',
      createdAt: new Date().toISOString(),
      statusHistory: [{ status: 'draft', at: new Date().toISOString(), by: author.name }],
      tte: null,
    }

    documents.value.push(doc)
    syncSwr()

    trackWrite(gasPost('save_document', doc), 'Surat dibuat').then(res => {
      if (res && res.success && res.document) {
        Object.assign(doc, res.document)
        delete doc.fileBase64
        syncSwr()
      }
    })

    return doc
  }

  /**
   * Generate nomor otomatis sesuai SOP (Per Unit per Tahun, Max+1 anti-dobel) untuk sebuah Surat Keluar
   */
  async function assignSopNumber(docId, date = new Date()) {
    const doc = documents.value.find(d => d.id === docId)
    if (!doc) return null

    const nomor = previewNextNomorSurat({
      unitId: doc.unitId || 'rektor',
      kodeSurat: doc.kodeSurat || 'ST',
      date,
    })
    doc.nomorSurat = nomor
    syncSwr()
    trackWrite(gasPost('update_document', doc), 'Nomor surat ditetapkan')
    return nomor
  }

  async function advanceStatus(docId, author, signerUser, extraData = {}) {
    const doc = documents.value.find(d => d.id === docId)
    if (!doc) return { success: false, error: 'Dokumen tidak ditemukan.' }
    const nextStatus = getNextStatus(doc.status)
    if (nextStatus === doc.status) return { success: false, error: 'Status sudah tahap akhir.' }

    // SOP Penomoran: Surat wajib sudah diberi nomor oleh TU sebelum masuk tahap Menunggu TTE
    if (doc.status === 'penomoran' && nextStatus === 'menunggu_tte' && !doc.nomorSurat) {
      return {
        success: false,
        error: 'Nomor surat wajib ditetapkan terlebih dahulu (Generate Otomatis SOP atau Input Manual) sebelum diajukan ke TTE!'
      }
    }

    doc.status = nextStatus
    doc.statusHistory.push({ status: nextStatus, at: new Date().toISOString(), by: author.name })
    Object.assign(doc, extraData)

    if (nextStatus === 'selesai' && signerUser) {
      doc.tte = {
        tanggal: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
        signer: { nama: signerUser.name, jabatan: signerUser.jabatan, nidn: signerUser.nidn, nik: signerUser.nik }
      }
    }

    syncSwr()
    trackWrite(gasPost('update_document', doc), 'Status surat diperbarui')
    if (doc.linkedRequestId) {
      import('./layananSurat.js').then(({ useLayananSuratStore }) => {
        try { useLayananSuratStore().syncFromLinkedDocument(doc, author?.name) } catch {}
      }).catch(() => {})
    }
    return { success: true }
  }

  async function signDocument(docId, author, signerUser, extraData = {}) {
    const doc = documents.value.find(d => d.id === docId)
    if (!doc || doc.status === 'selesai') return { success: false }

    // SOP Ketat: Nomor surat tidak boleh otomatis meloncat di tahap TTE; wajib sudah disiapkan TU
    if (!doc.nomorSurat) {
      return {
        success: false,
        error: 'Nomor surat belum ditetapkan! Harap tetapkan nomor surat di tahap Penomoran TU (atau klik Set Nomor Manual) sebelum melakukan TTE.'
      }
    }

    if (!doc.shareToken) {
      doc.shareToken = generateShareToken()
    }
    doc.status = 'selesai'
    doc.statusHistory.push({ status: 'selesai', at: new Date().toISOString(), by: author.name })

    Object.assign(doc, extraData)

    if (signerUser && !doc.tte) {
      doc.tte = {
        tanggal: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
        method: extraData.tteMethod || 'bsre_qr',
        signer: { nama: signerUser.name, jabatan: signerUser.jabatan, nidn: signerUser.nidn, nik: signerUser.nik }
      }
    }

    syncSwr()
    trackWrite(gasPost('update_document', doc), 'Surat disahkan').then((res) => {
      if (res && res.success && res.document) {
        Object.assign(doc, res.document)
        delete doc.fileBase64
        syncSwr()
      }
    })

    if (doc.linkedRequestId) {
      import('./layananSurat.js').then(({ useLayananSuratStore }) => {
        try { useLayananSuratStore().syncFromLinkedDocument(doc, author?.name) } catch {}
      }).catch(() => {})
    }
    return { success: true }
  }

  async function rejectDocument(docId, reason, authorName) {
    const doc = documents.value.find(d => d.id === docId)
    if (!doc) return
    doc.status = 'draft'
    doc.statusHistory.push({ status: 'draft', at: new Date().toISOString(), by: authorName, note: reason })
    syncSwr()
    trackWrite(gasPost('update_document', doc), 'Surat dikembalikan ke Draft')
  }

  async function updateDocument(id, updates) {
    const idx = documents.value.findIndex(d => d.id === id)
    if (idx !== -1) {
      const updatedDoc = { ...documents.value[idx], ...updates }
      documents.value[idx] = updatedDoc
      syncSwr()
      trackWrite(gasPost('update_document', updatedDoc), 'Perubahan surat tersimpan').then((res) => {
        if (res && res.success && res.document) {
          Object.assign(documents.value[idx], res.document)
          delete documents.value[idx].fileBase64
          syncSwr()
        }
      })
      return true
    }
    return false
  }

  async function deleteDocument(id) {
    const idx = documents.value.findIndex(d => d.id === id)
    if (idx !== -1) {
      documents.value.splice(idx, 1)
      syncSwr()
      trackWrite(gasPost('delete_data', { table: 'Documents', id }), 'Surat dihapus')
      return true
    }
    return false
  }

  function generateNomorManual(data, author) {
    const targetDate = data.tanggal ? new Date(data.tanggal) : new Date()
    let nomorSurat = (data.customNomor || '').trim()
    let unitId = data.unitId || 'rektor'

    if (data.isFormulirHR) {
      unitId = 'kep'
      if (!nomorSurat) {
        nomorSurat = previewNextNomorHR({
          kodeForm: data.kodeForm || '01',
          singkatanForm: data.singkatanForm || 'FCT',
          kategori: data.kategori || 'Ds',
          date: targetDate,
        })
      }
    } else if (!nomorSurat) {
      nomorSurat = previewNextNomorSurat({
        unitId,
        kodeSurat: data.kodeSurat || 'ST',
        date: targetDate,
      })
    }

    const record = {
      id: 'MANUAL-' + Date.now(),
      type: 'AgendaManual',
      nomorSurat,
      ...data,
      unitId,
      createdBy: author.name,
      createdAt: new Date().toISOString()
    }
    delete record.customNomor

    agendaManual.value.push(record)
    syncSwr()
    trackWrite(gasPost('save_document', record), 'Nomor agenda tersimpan')
    return record
  }

  async function updateAgenda(id, updates) {
    const idx = agendaManual.value.findIndex(d => d.id === id)
    if (idx !== -1) {
      agendaManual.value[idx] = { ...agendaManual.value[idx], ...updates }
      syncSwr()
      trackWrite(gasPost('update_document', agendaManual.value[idx]), 'Agenda diperbarui')
    }
  }

  async function deleteAgenda(id) {
    const idx = agendaManual.value.findIndex(d => d.id === id)
    if (idx !== -1) {
      agendaManual.value.splice(idx, 1)
      syncSwr()
      trackWrite(gasPost('delete_data', { table: 'Documents', id }), 'Agenda dihapus')
    }
  }

  return {
    documents, agendaManual, isLoading, DOCUMENT_STATUSES, DEFAULT_SIGNER,
    totalDocuments, pendingApprovals, sortedDocuments, sortedAgenda,
    fetchDocuments, getStatusInfo, getNextStatus, getPrevStatus,
    previewNextNomorSurat, previewNextNomorHR, assignSopNumber,
    createDocument, advanceStatus, signDocument, rejectDocument,
    updateDocument, deleteDocument, generateNomorManual, updateAgenda, deleteAgenda
  }
})
