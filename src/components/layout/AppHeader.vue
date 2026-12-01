<script setup>
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../../stores/auth.js'
import { usePlatform } from '../../composables/usePlatform.js'

const emit = defineEmits(['toggle-mobile-menu'])

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const platform = usePlatform()

const breadcrumbs = {
  '/dashboard': ['Dashboard'],
  '/surat-masuk': ['Persuratan', 'Surat Masuk'],
  '/surat-keluar': ['Persuratan', 'Surat Keluar'],
  '/surat-keluar/generator': ['Persuratan', 'Buku Agenda'],
  '/sppd': ['Perjalanan Dinas', 'SPPD'],
  '/admin/users': ['Admin', 'Manajemen User'],
  '/admin/units': ['Admin', 'Manajemen Unit'],
  '/admin/jenis-surat': ['Admin', 'Jenis Surat'],
  '/admin/pengaturan': ['Admin', 'Notifikasi & BSrE'],
}

function getBreadcrumb() {
  if (breadcrumbs[route.path]) return breadcrumbs[route.path]
  const path = '/' + route.path.split('/').slice(1, 3).join('/')
  return breadcrumbs[path] ?? [route.name ?? 'Halaman']
}

function handleLogout() {
  auth.logout()
  router.push('/login')
}
</script>

<template>
  <header class="print:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-gray-200 dark:border-slate-800 px-3 sm:px-6 py-2.5 sm:py-3 pt-safe flex items-center justify-between gap-2 sticky top-0 z-20 shadow-sm">
    <!-- Left: Hamburger (Mobile) + Breadcrumb -->
    <div class="flex items-center gap-2 sm:gap-3 min-w-0">
      <button
        type="button"
        class="lg:hidden p-2 -ml-1 rounded-lg text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800"
        title="Buka Menu Navigasi"
        @click="emit('toggle-mobile-menu')"
      >
        <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
      </button>

      <div class="flex items-center gap-1.5 text-sm truncate">
        <span class="font-bold text-primary-900 dark:text-gold-400 shrink-0">E-Office</span>
        <span class="text-gray-400 hidden sm:inline">/</span>
        <template v-for="(crumb, i) in getBreadcrumb()" :key="i">
          <span
            class="truncate"
            :class="[
              i === getBreadcrumb().length - 1 ? 'text-gray-700 dark:text-slate-200 font-medium' : 'text-gray-400 hidden sm:inline',
              i === getBreadcrumb().length - 1 ? 'sm:inline' : ''
            ]"
          >
            <span class="sm:hidden text-gray-400 mr-1">/</span>{{ crumb }}
          </span>
          <span v-if="i < getBreadcrumb().length - 1" class="text-gray-400 hidden sm:inline">/</span>
        </template>
      </div>
    </div>

    <!-- Right: Install PWA + Theme Switcher + User -->
    <div class="flex items-center gap-1.5 sm:gap-3 shrink-0">
      <!-- Tombol Install PWA (Android/iOS/Windows/macOS/Linux) -->
      <button
        v-if="platform.canInstallPwa.value"
        type="button"
        class="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gold-500/15 text-gold-700 dark:text-gold-300 hover:bg-gold-500/25 border border-gold-400/40 text-xs font-semibold transition-colors"
        :title="`Install E-Office di ${platform.osLabel.value}`"
        @click="platform.triggerInstallPwa()"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
        <span>Install App</span>
      </button>

      <!-- Tombol Ganti Tema (Ikuti OS / Terang / Gelap) -->
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs font-medium transition-colors"
        :title="`Tema aktif: ${platform.themeLabel.value} (klik untuk ganti)`"
        @click="platform.cycleThemeMode()"
      >
        <!-- System icon -->
        <svg v-if="platform.themeMode.value === 'system'" class="w-4 h-4 text-primary-700 dark:text-gold-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />
        </svg>
        <!-- Dark icon -->
        <svg v-else-if="platform.themeMode.value === 'dark'" class="w-4 h-4 text-gold-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
          <path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" />
        </svg>
        <!-- Light icon -->
        <svg v-else class="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" />
        </svg>
        <span class="hidden md:inline">{{ platform.themeLabel.value }}</span>
      </button>

      <!-- User avatar + info -->
      <div class="flex items-center gap-2 sm:gap-3">
        <div class="text-right hidden md:block">
          <p class="text-sm font-semibold text-gray-800 dark:text-slate-100 leading-tight">{{ auth.currentUser?.name }}</p>
          <p class="text-xs text-gray-500 dark:text-slate-400">{{ auth.currentUser?.jabatan }}</p>
        </div>
        <div class="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary-900 dark:bg-primary-600 text-white flex items-center justify-center text-xs sm:text-sm font-bold select-none">
          {{ auth.currentUser?.avatar ?? '??' }}
        </div>
        <button
          type="button"
          class="p-1.5 rounded-lg text-gray-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
          title="Keluar"
          @click="handleLogout"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
          </svg>
        </button>
      </div>
    </div>
  </header>
</template>
