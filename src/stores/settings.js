import { defineStore } from 'pinia'
import { ref } from 'vue'
import { gasPost } from '../api/gasClient.js'

const STORAGE_KEY = 'eoffice_system_settings_v2'

const DEFAULT_SETTINGS = {
  id: 'system_settings',
  type: 'Settings',
  appBaseUrl: typeof window !== 'undefined' ? window.location.origin : '',
  emailEnabled: true,
  emailSenderName: 'E-Office Universitas Sapta Mandiri',
  waMode: 'hybrid',
  waProvider: 'fonnte',
  waApiUrl: 'https://api.fonnte.com/send',
  // Rahasia disimpan aman di ScriptProperties server GAS v8, tidak disimpan di localStorage browser!
  hasWaApiToken: false,
  bsreEnabled: false,
  bsreApiUrl: '',
  bsreUsername: '',
  hasBsrePassword: false,
}

function stripSecrets(obj) {
  const clean = { ...obj }
  delete clean.waApiToken
  delete clean.bsrePassword
  return clean
}

function loadCached() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...stripSecrets(JSON.parse(raw)) }
  } catch {}
  return { ...DEFAULT_SETTINGS }
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref(loadCached())
  const isLoading = ref(false)
  const isSaving = ref(false)
  const hasFetchedFromServer = ref(false)

  if (!settings.value.appBaseUrl && typeof window !== 'undefined') {
    settings.value.appBaseUrl = window.location.origin
  }

  async function fetchSettings() {
    isLoading.value = true
    try {
      const res = await gasPost('get_table', { table: 'Settings' })
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        const remote = res.data.find(r => r.id === 'system_settings') || res.data[0]
        const sanitized = stripSecrets(remote)
        settings.value = {
          ...DEFAULT_SETTINGS,
          ...sanitized,
          hasWaApiToken: Boolean(remote.hasWaApiToken || remote.waApiToken),
          hasBsrePassword: Boolean(remote.hasBsrePassword || remote.bsrePassword),
          appBaseUrl: remote.appBaseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings.value))
        hasFetchedFromServer.value = true
      }
    } catch {
      // Gunakan cache lokal non-rahasia
    } finally {
      isLoading.value = false
    }
  }

  async function saveSettings(newValues) {
    isSaving.value = true
    const hasNewWaToken = Boolean(newValues.waApiToken && String(newValues.waApiToken).trim())
    const hasNewBsrePass = Boolean(newValues.bsrePassword && String(newValues.bsrePassword).trim())

    // Kirim rahasia baru (jika diisi) ke server GAS agar disimpan di ScriptProperties, jangan simpan di localStorage
    const serverPayload = {
      ...DEFAULT_SETTINGS,
      ...settings.value,
      ...newValues,
      id: 'system_settings',
      type: 'Settings',
      hasWaApiToken: hasNewWaToken || settings.value.hasWaApiToken,
      hasBsrePassword: hasNewBsrePass || settings.value.hasBsrePassword,
      updatedAt: new Date().toISOString(),
    }

    const safeLocal = stripSecrets(serverPayload)
    settings.value = safeLocal
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safeLocal))

    try {
      const res = await gasPost('update_data', { table: 'Settings', record: serverPayload })
      return Boolean(res && res.success)
    } catch {
      return false
    } finally {
      isSaving.value = false
    }
  }

  return {
    settings,
    isLoading,
    isSaving,
    hasFetchedFromServer,
    DEFAULT_SETTINGS,
    fetchSettings,
    saveSettings,
  }
})
