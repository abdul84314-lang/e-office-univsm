import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { generateNomorSppd, getNextUnitYearlySequence } from '../composables/useNomorSurat.js'
import { getUnitKode } from '../composables/useKopSurat.js'
import { gasGet, gasPost } from '../api/gasClient.js'
import { calculateSppd } from '../data/sppdData.js'
import { useDocumentsStore } from './documents.js'
import {
  SWR_KEYS,
  readSwrCache,
  writeSwrCache,
  shouldSkipBackgroundPull,
  trackWrite,
} from '../composables/useSyncStatus.js'

export const useSppdStore = defineStore('sppd', () => {
  const cached = readSwrCache(SWR_KEYS.sppd)
  const sppdList = ref(Array.isArray(cached) ? cached : [])
  const isLoading = ref(false)

  function syncSwr() {
    writeSwrCache(SWR_KEYS.sppd, sppdList.value)
  }

  const sortedList = computed(() => {
    return [...sppdList.value].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  })

  async function fetchSPPDs({ silent = false } = {}) {
    if (silent && shouldSkipBackgroundPull()) return
    if (!silent && sppdList.value.length === 0) {
      isLoading.value = true
    }
    try {
      const res = await gasGet('get_documents')
      if (res && res.success) {
        if (silent && shouldSkipBackgroundPull()) return
        sppdList.value = res.documents.filter(d => d.type === 'SPPD' || d.isSPPD)
        syncSwr()
      }
    } catch (e) {
      console.error('Failed to fetch SPPD', e)
    } finally {
      isLoading.value = false
    }
  }

  function previewNextNomorSppd(unitId = 'rektor', date = new Date()) {
    let allDocs = [...sppdList.value]
    try {
      const docStore = useDocumentsStore()
      allDocs = [...allDocs, ...(docStore.documents || []), ...(docStore.agendaManual || [])]
    } catch {}
    const unitKode = getUnitKode(unitId)
    const noUrut = getNextUnitYearlySequence(allDocs, unitId, date, {
      kodeSurat: 'SPPD',
      kodeNomor: '12',
      unitKode,
    })
    return generateNomorSppd({
      noUrut,
      unitKode,
      date,
    })
  }

  async function saveSppd(data, author) {
    const existingIdx = sppdList.value.findIndex(s => s.id === data.id)

    if (existingIdx !== -1) {
      const updated = { ...sppdList.value[existingIdx], ...data, type: 'SPPD' }
      sppdList.value[existingIdx] = updated
      syncSwr()
      trackWrite(gasPost('update_document', updated), 'SPPD diperbarui')
    } else {
      const unitId = data.unitId || 'rektor'
      const manualNo = (data.nomorSurat || '').trim()
      const nomorSurat = manualNo || previewNextNomorSppd(unitId, new Date())

      const newSppd = {
        ...data,
        unitId,
        id: 'SPPD-' + Date.now(),
        nomorSurat,
        createdAt: new Date().toISOString(),
        createdBy: author.id,
        isSPPD: true,
        type: 'SPPD'
      }

      sppdList.value.push(newSppd)
      syncSwr()
      trackWrite(gasPost('save_document', newSppd), 'SPPD diajukan')
    }
  }

  function getCalc(sppd) {
    return calculateSppd({
      zoneId: sppd.zoneId,
      roleKey: sppd.sppdRole,
      jumlahHari: sppd.jumlahHari,
      biayaTransport: sppd.biayaTransport,
      biayaPenginapan: sppd.biayaPenginapan,
      travelers: sppd.travelers
    })
  }

  async function deleteSppd(id) {
    const idx = sppdList.value.findIndex(s => s.id === id)
    if (idx !== -1) {
      sppdList.value.splice(idx, 1)
      syncSwr()
      // Perbaikan: SPPD disimpan di tabel Documents, bukan tabel SPPD
      trackWrite(gasPost('delete_data', { table: 'Documents', id }), 'SPPD dihapus')
    }
  }

  return {
    sppdList,
    sortedList,
    isLoading,
    fetchSPPDs,
    previewNextNomorSppd,
    saveSppd,
    getCalc,
    deleteSppd
  }
})
