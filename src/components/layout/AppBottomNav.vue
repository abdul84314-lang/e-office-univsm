<script setup>
import { RouterLink, useRoute } from 'vue-router'

const emit = defineEmits(['open-menu'])
const route = useRoute()

const items = [
  { name: 'Beranda', to: '/dashboard', icon: 'home' },
  { name: 'Masuk', to: '/surat-masuk', icon: 'inbox' },
  { name: 'Keluar', to: '/surat-keluar', icon: 'envelope' },
  { name: 'SPPD', to: '/sppd', icon: 'map' },
]

function isActive(to) {
  return route.path === to || route.path.startsWith(to + '/')
}
</script>

<template>
  <nav
    class="lg:hidden print:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-gray-200 dark:border-slate-800 pb-safe shadow-[0_-2px_10px_rgba(0,0,0,0.06)]"
  >
    <div class="grid grid-cols-5 h-16 max-w-lg mx-auto">
      <RouterLink
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors"
        :class="isActive(item.to)
          ? 'text-primary-900 dark:text-gold-400 font-semibold'
          : 'text-gray-500 dark:text-slate-400 hover:text-primary-800 dark:hover:text-slate-200'"
      >
        <svg v-if="item.icon === 'home'" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
        </svg>
        <svg v-else-if="item.icon === 'inbox'" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
        </svg>
        <svg v-else-if="item.icon === 'envelope'" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25H4.5a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5H4.5a2.25 2.25 0 00-2.25 2.25m19.5 0l-9.75 6.75L2.25 6.75" />
        </svg>
        <svg v-else class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 20.25l-5.25-2.625V3.75L9 6.375m0 13.875V6.375m0 13.875l6-3.375m-6-10.5l6 3.375m0 0v13.5l5.25-2.625V3.75L15 6.375" />
        </svg>
        <span>{{ item.name }}</span>
      </RouterLink>

      <!-- Tombol Menu Lengkap (Drawer) -->
      <button
        type="button"
        class="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400 hover:text-primary-800 dark:hover:text-slate-200"
        @click="emit('open-menu')"
      >
        <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
        <span>Menu</span>
      </button>
    </div>
  </nav>
</template>
