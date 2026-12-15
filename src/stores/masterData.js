import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getAllUnits as getSeedUnits, KODE_SURAT_LIST as getSeedKodeSurat } from '../data/orgData.js'
import { gasGet, gasPost } from '../api/gasClient.js'
import { trackWrite } from '../composables/useSyncStatus.js'

export const useMasterDataStore = defineStore('masterData', () => {
  const units = ref([])
  const kodeSurat = ref([])

  const isFetching = ref(false)

  async function fetchMasterData() {
    isFetching.value = true
    try {
      const resUnits = await gasPost('get_table', { table: 'Units' })
      if (resUnits && resUnits.success && resUnits.data.length > 0) {
        units.value = resUnits.data
      } else if (resUnits && resUnits.success && resUnits.data.length === 0) {
        console.log('Seeding Units to DB...')
        const seedUnits = getSeedUnits()
        for (const u of seedUnits) {
          await gasPost('save_data', { table: 'Units', record: u })
        }
        units.value = seedUnits
      }

      const resKode = await gasPost('get_table', { table: 'KodeSurat' })
      if (resKode && resKode.success && resKode.data.length > 0) {
        kodeSurat.value = resKode.data
      } else if (resKode && resKode.success && resKode.data.length === 0) {
        console.log('Seeding KodeSurat to DB...')
        for (const k of getSeedKodeSurat) {
          k.id = k.singkatan // Give it an ID property for DB
          await gasPost('save_data', { table: 'KodeSurat', record: k })
        }
        kodeSurat.value = [...getSeedKodeSurat]
      }
    } catch (e) {
      console.warn('Gagal load master data dari DB, fallback ke memori', e)
    } finally {
      isFetching.value = false
    }
  }

  // --- CRUD Units ---
  async function addUnit(unitData) {
    const newUnit = {
      ...unitData,
      id: unitData.id || `unit-${Date.now()}`
    }
    units.value.push(newUnit)
    trackWrite(gasPost('save_data', { table: 'Units', record: newUnit }), 'Unit ditambahkan')
  }

  async function updateUnit(id, unitData) {
    const idx = units.value.findIndex(u => u.id === id)
    if (idx !== -1) {
      units.value[idx] = { ...units.value[idx], ...unitData }
      trackWrite(gasPost('update_data', { table: 'Units', record: units.value[idx] }), 'Unit diperbarui')
    }
  }

  async function deleteUnit(id) {
    units.value = units.value.filter(u => u.id !== id)
    trackWrite(gasPost('delete_data', { table: 'Units', id }), 'Unit dihapus')
  }

  // --- CRUD Kode Surat ---
  async function addKodeSurat(data) {
    const newData = { ...data, id: data.singkatan }
    kodeSurat.value.push(newData)
    trackWrite(gasPost('save_data', { table: 'KodeSurat', record: newData }), 'Kode surat ditambahkan')
  }

  async function updateKodeSurat(singkatanLama, data) {
    const idx = kodeSurat.value.findIndex(k => k.singkatan === singkatanLama)
    if (idx !== -1) {
      kodeSurat.value[idx] = { ...kodeSurat.value[idx], ...data, id: data.singkatan }
      trackWrite(gasPost('update_data', { table: 'KodeSurat', record: kodeSurat.value[idx] }), 'Kode surat diperbarui')
    }
  }

  async function deleteKodeSurat(singkatan) {
    kodeSurat.value = kodeSurat.value.filter(k => k.singkatan !== singkatan)
    trackWrite(gasPost('delete_data', { table: 'KodeSurat', id: singkatan }), 'Kode surat dihapus')
  }

  fetchMasterData()

  return {
    units,
    kodeSurat,
    isFetching,
    fetchMasterData,
    addUnit,
    updateUnit,
    deleteUnit,
    addKodeSurat,
    updateKodeSurat,
    deleteKodeSurat
  }
})
