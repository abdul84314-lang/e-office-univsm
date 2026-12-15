import { ref } from 'vue'

export const SWR_KEYS = {
  docs: 'eoffice_swr_docs_v1',
  suratMasuk: 'eoffice_swr_sm_v1',
  sppd: 'eoffice_swr_sppd_v1',
  layanan: 'eoffice_swr_layanan_v1',
}

const pendingWrites = ref(0)
const lastSavedLabel = ref('')
const syncError = ref('')
const lastMutationAt = ref(0)

let savedTimer = null
let errorTimer = null
let syncChannel = null

try {
  if (typeof BroadcastChannel !== 'undefined') {
    syncChannel = new BroadcastChannel('eoffice_univsm_sync')
  }
} catch {}

export function markLocalMutation() {
  const now = Date.now()
  lastMutationAt.value = now
  try {
    syncChannel?.postMessage({ type: 'mutated', at: now })
  } catch {}
}

export function shouldSkipBackgroundPull() {
  return pendingWrites.value > 0 || (Date.now() - lastMutationAt.value < 8000)
}

/**
 * Menjalankan sinkronisasi penulisan ke GAS di latar belakang tanpa memblokir UI.
 */
export function trackWrite(promise, label = 'Tersimpan') {
  pendingWrites.value += 1
  syncError.value = ''
  markLocalMutation()

  return Promise.resolve(promise)
    .then((res) => {
      if (res && res.success === false) {
        syncError.value = res.error || res.message || 'Gagal menyinkronkan perubahan ke server.'
        if (errorTimer) clearTimeout(errorTimer)
        errorTimer = setTimeout(() => { syncError.value = '' }, 6000)
      } else {
        lastSavedLabel.value = label
        if (savedTimer) clearTimeout(savedTimer)
        savedTimer = setTimeout(() => { lastSavedLabel.value = '' }, 2200)
      }
      markLocalMutation()
      return res
    })
    .catch((err) => {
      syncError.value = err?.message || 'Gagal menyinkronkan ke server.'
      if (errorTimer) clearTimeout(errorTimer)
      errorTimer = setTimeout(() => { syncError.value = '' }, 6000)
      return { success: false, error: syncError.value }
    })
    .finally(() => {
      pendingWrites.value = Math.max(0, pendingWrites.value - 1)
    })
}

function stripLargeBlobs(item) {
  if (!item || typeof item !== 'object') return item
  const copy = { ...item }
  delete copy.fileBase64
  delete copy.lampiranBase64
  delete copy.finalPdfBase64
  return copy
}

export function readSwrCache(key) {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function writeSwrCache(key, data) {
  try {
    if (Array.isArray(data)) {
      sessionStorage.setItem(key, JSON.stringify(data.map(stripLargeBlobs)))
    } else if (data && typeof data === 'object') {
      const cleaned = {}
      for (const [k, v] of Object.entries(data)) {
        cleaned[k] = Array.isArray(v) ? v.map(stripLargeBlobs) : v
      }
      sessionStorage.setItem(key, JSON.stringify(cleaned))
    }
  } catch {}
}

export function clearAllSwrCaches() {
  try {
    for (const k of Object.values(SWR_KEYS)) {
      sessionStorage.removeItem(k)
    }
  } catch {}
}

export function subscribeCrossTabSync(callback) {
  if (!syncChannel || typeof callback !== 'function') return () => {}
  const handler = (ev) => {
    if (ev?.data?.type === 'mutated') {
      callback(ev.data)
    }
  }
  syncChannel.addEventListener('message', handler)
  return () => syncChannel.removeEventListener('message', handler)
}

export function useSyncStatus() {
  return {
    pendingWrites,
    lastSavedLabel,
    syncError,
    lastMutationAt,
    markLocalMutation,
    shouldSkipBackgroundPull,
    trackWrite,
  }
}
