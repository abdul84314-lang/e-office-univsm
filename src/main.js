import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router/index.js'
import App from './App.vue'
import './style.css'
import { usePlatform } from './composables/usePlatform.js'

// Inisialisasi deteksi OS (iOS/Android/Windows/macOS/Linux), tema sistem, & PWA
usePlatform()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')

// Registrasi Service Worker untuk PWA (Installable di iOS, Android, Windows, macOS, Linux)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
