<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { usePlatform } from '../composables/usePlatform.js'

const auth = useAuthStore()
const router = useRouter()
const platform = usePlatform()

const email = ref('')
const password = ref('')
const loginError = ref(false)
const isLoading = ref(false)

async function handleLogin() {
  loginError.value = false
  isLoading.value = true
  
  try {
    const success = await auth.loginWithCredentials(email.value, password.value)
    if (success) {
      router.push('/dashboard')
    } else {
      loginError.value = true
    }
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <div class="min-h-[100dvh] bg-primary-900 dark:bg-slate-950 flex relative">
    <!-- Quick Theme Toggle di Pojok Kanan Atas -->
    <div class="fixed top-3 right-3 pt-safe z-20 flex items-center gap-2">
      <button
        v-if="platform.canInstallPwa.value"
        type="button"
        class="px-3 py-1.5 rounded-full bg-gold-500 text-primary-950 text-xs font-bold shadow-sm hover:bg-gold-600 transition-colors"
        @click="platform.triggerInstallPwa()"
      >
        Install App
      </button>
      <button
        type="button"
        class="px-3 py-1.5 rounded-full bg-white/90 dark:bg-slate-800/90 text-gray-700 dark:text-slate-200 border border-gray-200 dark:border-slate-700 text-xs font-medium shadow-sm"
        @click="platform.cycleThemeMode()"
      >
        {{ platform.themeLabel.value }}
      </button>
    </div>
    <!-- Left panel — branding -->
    <div class="hidden lg:flex lg:w-1/2 flex-col items-center justify-center p-12 relative overflow-hidden">
      <!-- Background pattern -->
      <div class="absolute inset-0 opacity-10">
        <div class="absolute top-1/4 left-1/4 w-64 h-64 rounded-full bg-gold-400 blur-3xl"></div>
        <div class="absolute bottom-1/4 right-1/4 w-48 h-48 rounded-full bg-white blur-3xl"></div>
      </div>

      <div class="relative z-10 text-center">
        <img src="/logo.png" alt="Logo UNIVSM" class="w-32 h-32 mx-auto mb-6 drop-shadow-lg" />
        <h1 class="text-4xl font-extrabold text-white leading-tight">E-Office</h1>
        <h2 class="text-xl font-bold text-gold-400 mt-1">Universitas Sapta Mandiri</h2>
        <p class="text-primary-200 mt-4 max-w-xs mx-auto text-sm leading-relaxed">
          Sistem Persuratan dan Administrasi Elektronik Terpadu Universitas Sapta Mandiri
        </p>
        <div class="mt-6 flex flex-col gap-2 text-xs text-primary-300">
          <p>📍 Paringin, Kab. Balangan, Kalimantan Selatan</p>
          <p>🌐 www.univsm.ac.id</p>
        </div>
      </div>
    </div>

    <!-- Right panel — login form -->
    <div class="w-full lg:w-1/2 flex items-center justify-center p-5 sm:p-8 pt-16 sm:pt-8 pb-safe bg-gray-50 dark:bg-slate-950">
      <div class="w-full max-w-md">
        <!-- Mobile logo -->
        <div class="lg:hidden text-center mb-6">
          <img src="/logo.png" alt="Logo UNIVSM" class="w-20 h-20 mx-auto mb-3" />
          <h1 class="text-2xl font-extrabold text-primary-900 dark:text-white">E-Office UNIVSM</h1>
          <p class="text-xs text-gray-500 dark:text-slate-400 mt-0.5">Multiplatform &bull; {{ platform.osLabel.value }}</p>
        </div>

        <div class="card">
          <h2 class="text-2xl font-bold text-gray-900 mb-1">Masuk</h2>
          <p class="text-sm text-gray-500 mb-6">Silakan masukkan Email dan Password Anda</p>

          <form @submit.prevent="handleLogin" class="space-y-4">
            <div v-if="loginError" class="p-3 bg-red-100 text-red-700 text-sm rounded-lg border border-red-200">
              {{ auth.lastLoginError || 'Email atau Password salah. Silakan coba lagi.' }}
            </div>
            
            <div>
              <label class="form-label">Alamat Email</label>
              <input 
                v-model="email"
                type="email" 
                class="form-input" 
                placeholder="contoh: rektor@univsm.ac.id" 
                required 
              />
            </div>

            <div>
              <label class="form-label">Password</label>
              <input 
                v-model="password"
                type="password" 
                class="form-input" 
                placeholder="Masukkan Password" 
                required 
              />
            </div>

            <button type="submit" class="btn-primary w-full py-2.5 text-base mt-2" :disabled="isLoading">
              {{ isLoading ? 'Menghubungkan ke Server...' : 'Masuk ke Sistem' }}
            </button>
          </form>
        </div>

        <p class="text-center text-xs text-gray-400 mt-6">
          &copy; 2025 Yayasan Sapta Bakti Pendidikan — UNIVSM
        </p>
      </div>
    </div>
  </div>
</template>
