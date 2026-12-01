import { ref, computed } from 'vue'

const THEME_KEY = 'eoffice_theme_mode' // 'system' | 'light' | 'dark'

const osName = ref('other') // 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'other'
const osLabel = ref('Perangkat')
const isTouch = ref(false)
const isStandalone = ref(false)
const themeMode = ref('system')
const isDark = ref(false)
const deferredInstallPrompt = ref(null)
const showIosInstallModal = ref(false)
const installDismissed = ref(false)

let initialized = false

function detectOS() {
  if (typeof navigator === 'undefined') return { name: 'other', label: 'Web' }
  const ua = navigator.userAgent || ''
  const platform = navigator.platform || ''
  const maxTouch = navigator.maxTouchPoints || 0

  // iPadOS 13+ reports Macintosh with touch points
  if (/iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1)) {
    return { name: 'ios', label: 'iOS / iPadOS' }
  }
  if (/Android/i.test(ua)) {
    return { name: 'android', label: 'Android' }
  }
  if (/Mac/i.test(platform) || /Mac OS X/i.test(ua)) {
    return { name: 'macos', label: 'macOS' }
  }
  if (/Win/i.test(platform) || /Windows/i.test(ua)) {
    return { name: 'windows', label: 'Windows' }
  }
  if (/Linux|X11|CrOS/i.test(platform) || /Linux/i.test(ua)) {
    return { name: 'linux', label: 'Linux' }
  }
  return { name: 'other', label: 'Web' }
}

function applyTheme() {
  if (typeof window === 'undefined') return
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
  const darkActive = themeMode.value === 'dark' || (themeMode.value === 'system' && prefersDark)
  isDark.value = darkActive
  document.documentElement.classList.toggle('dark', darkActive)
}

function initPlatform() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  const detected = detectOS()
  osName.value = detected.name
  osLabel.value = detected.label
  isTouch.value = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0
  isStandalone.value =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true

  // Apply OS class to <html> for native font & scrollbar feel
  document.documentElement.classList.add(`os-${detected.name}`)

  // Load & apply theme
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      themeMode.value = saved
    }
    installDismissed.value = sessionStorage.getItem('eoffice_pwa_dismissed') === '1'
  } catch {}
  applyTheme()

  // React live when user changes OS dark/light theme!
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onMediaChange = () => {
      if (themeMode.value === 'system') applyTheme()
    }
    if (mq.addEventListener) mq.addEventListener('change', onMediaChange)
    else if (mq.addListener) mq.addListener(onMediaChange)
  }

  // Listen for native PWA install prompt (Android Chrome, Windows/macOS/Linux Edge/Chrome)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredInstallPrompt.value = e
  })

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt.value = null
    isStandalone.value = true
  })
}

function setThemeMode(mode) {
  themeMode.value = mode
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {}
  applyTheme()
}

function cycleThemeMode() {
  // system -> light -> dark -> system
  const order = ['system', 'light', 'dark']
  const next = order[(order.indexOf(themeMode.value) + 1) % order.length]
  setThemeMode(next)
}

async function triggerInstallPwa() {
  if (deferredInstallPrompt.value) {
    deferredInstallPrompt.value.prompt()
    const choice = await deferredInstallPrompt.value.userChoice
    if (choice?.outcome === 'accepted') {
      deferredInstallPrompt.value = null
    }
    return
  }
  if (osName.value === 'ios') {
    showIosInstallModal.value = true
  }
}

function dismissInstallBanner() {
  installDismissed.value = true
  try {
    sessionStorage.setItem('eoffice_pwa_dismissed', '1')
  } catch {}
}

export function usePlatform() {
  initPlatform()

  const canInstallPwa = computed(() => {
    if (isStandalone.value) return false
    return Boolean(deferredInstallPrompt.value) || osName.value === 'ios'
  })

  const themeLabel = computed(() => {
    if (themeMode.value === 'system') return isDark.value ? 'Tema OS (Gelap)' : 'Tema OS (Terang)'
    return themeMode.value === 'dark' ? 'Mode Gelap' : 'Mode Terang'
  })

  return {
    osName,
    osLabel,
    isTouch,
    isStandalone,
    themeMode,
    isDark,
    themeLabel,
    canInstallPwa,
    installDismissed,
    showIosInstallModal,
    setThemeMode,
    cycleThemeMode,
    triggerInstallPwa,
    dismissInstallBanner,
  }
}
