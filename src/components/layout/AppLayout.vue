<script setup>
import { ref, watch, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useDocumentsStore } from '../../stores/documents.js'
import { useSppdStore } from '../../stores/sppd.js'
import { useSuratMasukStore } from '../../stores/suratMasuk.js'
import { usePlatform } from '../../composables/usePlatform.js'
import AppSidebar from './AppSidebar.vue'
import AppHeader from './AppHeader.vue'
import AppBottomNav from './AppBottomNav.vue'

const route = useRoute()
const docStore = useDocumentsStore()
const sppdStore = useSppdStore()
const smStore = useSuratMasukStore()
const platform = usePlatform()

const mobileMenuOpen = ref(false)

watch(() => route.fullPath, () => {
  mobileMenuOpen.value = false
})

onMounted(() => {
  docStore.fetchDocuments()
  sppdStore.fetchSPPDs()
  smStore.fetchSuratMasuk()
})
</script>

<template>
  <div class="flex h-[100dvh] bg-gray-50 dark:bg-slate-950 print:h-auto print:block print:bg-white">
    <AppSidebar
      class="print:hidden"
      :mobile-open="mobileMenuOpen"
      @close-mobile="mobileMenuOpen = false"
    />

    <div class="flex-1 flex flex-col min-w-0 overflow-y-auto print:overflow-visible print:block">
      <AppHeader
        class="print:hidden"
        @toggle-mobile-menu="mobileMenuOpen = !mobileMenuOpen"
      />

      <!-- Mobile PWA Install Banner (opsional & bisa ditutup) -->
      <div
        v-if="platform.canInstallPwa.value && !platform.installDismissed.value"
        class="sm:hidden print:hidden bg-primary-900 text-white px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
      >
        <div class="flex items-center gap-2 min-w-0">
          <img src="/logo.png" alt="Logo" class="w-7 h-7 rounded-full bg-white p-0.5 shrink-0" />
          <p class="truncate">Pasang <strong>E-Office UNIVSM</strong> di layar utama {{ platform.osLabel.value }}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            class="px-2.5 py-1 rounded bg-gold-500 text-primary-950 font-bold"
            @click="platform.triggerInstallPwa()"
          >
            Pasang
          </button>
          <button
            type="button"
            class="p-1 text-primary-200 hover:text-white"
            @click="platform.dismissInstallBanner()"
          >
            &times;
          </button>
        </div>
      </div>

      <main class="flex-1 p-3.5 sm:p-6 pb-24 lg:pb-6 print:p-0 print:block">
        <RouterView />
      </main>
    </div>

    <!-- Bottom Navigation Bar khusus Smartphone / Tablet Kecil -->
    <AppBottomNav @open-menu="mobileMenuOpen = true" />

    <!-- Modal Panduan Install iOS (Safari) -->
    <Teleport to="body">
      <div
        v-if="platform.showIosInstallModal.value"
        class="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 p-4"
        @click.self="platform.showIosInstallModal.value = false"
      >
        <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
          <div class="flex items-center gap-3">
            <img src="/logo.png" alt="Logo UNIVSM" class="w-12 h-12 rounded-xl bg-white p-1 border" />
            <div>
              <h3 class="font-bold text-gray-900 dark:text-white text-base">Install E-Office di iPhone / iPad</h3>
              <p class="text-xs text-gray-500 dark:text-slate-400">Tampil layar penuh seperti aplikasi App Store</p>
            </div>
          </div>
          <ol class="text-sm text-gray-700 dark:text-slate-300 space-y-2 list-decimal pl-5">
            <li>Ketuk tombol <strong>Bagikan (Share)</strong> di bagian bawah browser Safari.</li>
            <li>Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.</li>
            <li>Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas.</li>
          </ol>
          <button
            type="button"
            class="btn-primary w-full"
            @click="platform.showIosInstallModal.value = false"
          >
            Mengerti
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
