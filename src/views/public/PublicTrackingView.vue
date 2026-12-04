<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { gasGet, gasPost } from '../../api/gasClient.js'
import { LAYANAN_STATUSES, getLayananStatusInfo } from '../../stores/layananSurat.js'
import { sanitizeHttpUrl, validatePdfFile } from '../../utils/security.js'
import { usePlatform } from '../../composables/usePlatform.js'

const route = useRoute()
const router = useRouter()
const platform = usePlatform()

const inputCode = ref(String(route.params.code || '').trim())
const inputVerify = ref('')
const tokenParam = computed(() => String(route.query.t || '').trim())

const isLoading = ref(false)
const lookupError = ref('')
const requestData = ref(null)

// Revisi upload state
const revisiNote = ref('')
const revisiFileName = ref('')
const revisiBase64 = ref(null)
const isSubmittingRevisi = ref(false)
const revisiMessage = ref('')

const statusInfo = computed(() => getLayananStatusInfo(requestData.value?.status))

const currentStepNum = computed(() => {
  const s = requestData.value?.status
  if (s === 'revisi') return 2
  if (s === 'ditolak') return 1
  return LAYANAN_STATUSES.find(st => st.key === s)?.step || 1
})

const safeFinalDownloadUrl = computed(() =>
  sanitizeHttpUrl(requestData.value?.finalDriveDownloadUrl || requestData.value?.finalDriveViewUrl)
)

const safeFinalViewUrl = computed(() =>
  sanitizeHttpUrl(requestData.value?.finalDriveViewUrl || requestData.value?.finalDriveDownloadUrl)
)

const safeLampiranViewUrl = computed(() =>
  sanitizeHttpUrl(requestData.value?.lampiranDriveViewUrl)
)

async function fetchTracking({ useToken = false } = {}) {
  lookupError.value = ''
  const code = inputCode.value.trim()
  if (!code) {
    lookupError.value = 'Masukkan Kode Tracking permohonan surat.'
    return
  }
  if (!useToken && inputVerify.value.replace(/[^0-9]/g, '').length !== 4) {
    lookupError.value = 'Masukkan 4 digit terakhir Nomor WA atau NIK pemohon untuk verifikasi privasi.'
    return
  }

  isLoading.value = true
  try {
    const res = await gasGet('public_track_layanan', {
      code,
      token: useToken ? tokenParam.value : '',
      verify: useToken ? '' : inputVerify.value.replace(/[^0-9]/g, ''),
      skipAuth: true,
    })

    if (res && res.success && res.request) {
      requestData.value = res.request
    } else {
      requestData.value = null
      lookupError.value = res?.error || 'Data permohonan tidak ditemukan atau verifikasi gagal.'
    }
  } catch {
    lookupError.value = 'Gagal menghubungi server E-Office UNIVSM.'
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  if (route.params.code && tokenParam.value) {
    fetchTracking({ useToken: true })
  }
})

async function handleRevisiFile(e) {
  const file = e.target.files[0]
  if (!file) {
    revisiFileName.value = ''
    revisiBase64.value = null
    return
  }
  const check = await validatePdfFile(file)
  if (!check.valid) {
    alert(check.error)
    e.target.value = ''
    return
  }
  revisiFileName.value = file.name
  const reader = new FileReader()
  reader.onload = (ev) => {
    revisiBase64.value = String(ev.target.result || '').split(',')[1] || null
  }
  reader.readAsDataURL(file)
}

async function submitRevisi() {
  if (!revisiBase64.value && !revisiNote.value.trim()) {
    alert('Lampirkan file PDF perbaikan atau tuliskan keterangan revisi.')
    return
  }
  isSubmittingRevisi.value = true
  revisiMessage.value = ''
  try {
    const res = await gasPost('public_upload_revisi', {
      code: requestData.value.trackingCode,
      token: tokenParam.value,
      verify: inputVerify.value.replace(/[^0-9]/g, ''),
      catatan: revisiNote.value.trim(),
      lampiranFileName: revisiFileName.value,
      lampiranBase64: revisiBase64.value,
    })
    if (res && res.success && res.request) {
      requestData.value = res.request
      revisiNote.value = ''
      revisiFileName.value = ''
      revisiBase64.value = null
      revisiMessage.value = 'Berkas perbaikan berhasil dikirim kembali ke Sekretariat.'
    } else {
      alert(res?.error || 'Gagal mengunggah berkas revisi.')
    }
  } finally {
    isSubmittingRevisi.value = false
  }
}

function resetSearch() {
  requestData.value = null
  lookupError.value = ''
  if (route.params.code) {
    router.replace('/tracking')
  }
}
</script>

<template>
  <div class="min-h-[100dvh] bg-gray-100 dark:bg-slate-950 py-5 px-3 sm:px-6 pb-safe">
    <div class="max-w-3xl mx-auto space-y-5">
      <!-- Header -->
      <div class="bg-primary-900 dark:bg-slate-900 text-white rounded-xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 shadow-sm border border-primary-800 dark:border-slate-800">
        <div class="flex items-center gap-3">
          <img src="/logo.png" alt="Logo UNIVSM" class="w-10 h-10 rounded-full bg-white p-0.5 object-contain shrink-0" />
          <div>
            <p class="font-bold text-sm leading-tight">Tracking Permohonan Surat Rektor</p>
            <p class="text-xs text-primary-200 dark:text-slate-400">Universitas Sapta Mandiri &bull; Pantau Progres &amp; Unduh Surat</p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium transition-colors"
            @click="platform.cycleThemeMode()"
          >
            {{ platform.themeLabel.value }}
          </button>
          <RouterLink to="/layanan-surat" class="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors">
            Ajukan Surat Baru
          </RouterLink>
          <RouterLink to="/login" class="px-3 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-primary-950 text-xs font-bold transition-colors">
            Masuk E-Office
          </RouterLink>
        </div>
      </div>

      <!-- Loading -->
      <div v-if="isLoading" class="card text-center py-14 space-y-2">
        <div class="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p class="text-sm text-gray-500 dark:text-slate-400">Mengambil status permohonan surat Anda...</p>
      </div>

      <!-- Lookup Form (if not loaded yet) -->
      <form v-else-if="!requestData" class="card space-y-4" @submit.prevent="fetchTracking({ useToken: false })">
        <div>
          <h1 class="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">Lacak Progres Surat Anda</h1>
          <p class="text-xs sm:text-sm text-gray-500 dark:text-slate-400 mt-1">
            Masukkan <strong>Kode Tracking</strong> dan <strong>4 digit terakhir Nomor WA / NIK pemohon</strong> agar dokumen Anda tetap terlindungi dan tidak dapat diakses pihak lain.
          </p>
        </div>

        <div v-if="lookupError" class="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
          {{ lookupError }}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="form-label">Kode Tracking</label>
            <input v-model="inputCode" type="text" class="form-input font-mono uppercase" placeholder="Contoh: TRK-2026-0001" required />
          </div>
          <div>
            <label class="form-label">4 Digit Terakhir No. WA atau NIK</label>
            <input v-model="inputVerify" type="text" maxlength="4" inputmode="numeric" class="form-input font-mono" placeholder="Contoh: 5307" required />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p class="text-[11px] text-gray-400 dark:text-slate-500">
            Atau buka langsung tautan tracking pribadi yang dikirim ke WhatsApp / Email Anda.
          </p>
          <button type="submit" class="btn-primary w-full sm:w-auto px-6">
            Cek Status Surat
          </button>
        </div>
      </form>

      <!-- Result Tracking -->
      <template v-else>
        <!-- Top Summary & Download Banner -->
        <div
          v-if="requestData.status === 'selesai'"
          class="card border-t-4 border-t-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-3"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                SURAT SELESAI &amp; TELAH DITANDATANGANI REKTOR
              </span>
              <h2 class="text-lg font-bold text-gray-900 dark:text-white mt-2">{{ requestData.perihal }}</h2>
              <p class="text-sm text-gray-700 dark:text-slate-300">
                Nomor Surat Resmi: <strong class="font-mono">{{ requestData.nomorSurat || '-' }}</strong>
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <a
                v-if="safeFinalDownloadUrl"
                :href="safeFinalDownloadUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-colors"
              >
                Unduh Surat Resmi (PDF)
              </a>
              <RouterLink
                v-if="requestData.linkedDocId && requestData.linkedDocToken"
                :to="{ path: `/surat/${requestData.linkedDocId}`, query: { t: requestData.linkedDocToken } }"
                class="btn-secondary"
              >
                Lihat / Cetak Surat
              </RouterLink>
            </div>
          </div>
          <p v-if="!safeFinalDownloadUrl && safeFinalViewUrl" class="text-xs text-gray-600 dark:text-slate-400">
            <a :href="safeFinalViewUrl" target="_blank" rel="noopener noreferrer" class="underline font-semibold">Buka pratinjau dokumen PDF</a>
          </p>
        </div>

        <!-- Revision Alert + Upload Box -->
        <div v-else-if="requestData.status === 'revisi'" class="card border-t-4 border-t-amber-500 space-y-3">
          <div>
            <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
              PERLU KELENGKAPAN / REVISI BERKAS
            </span>
            <h2 class="text-base font-bold text-gray-900 dark:text-white mt-2">Catatan dari Sekretariat / Penelaah:</h2>
            <p class="text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 p-3 rounded-lg border border-amber-200 dark:border-amber-800 mt-1">
              {{ requestData.catatanRevisi || 'Mohon lengkapi berkas pendukung dan kirimkan kembali.' }}
            </p>
          </div>
          <div class="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-800">
            <label class="form-label">Unggah Ulang Lampiran PDF (Opsional)</label>
            <input type="file" accept="application/pdf,.pdf" class="block w-full text-xs text-gray-600 dark:text-slate-300" @change="handleRevisiFile" />
            <label class="form-label">Keterangan Perbaikan</label>
            <textarea v-model="revisiNote" rows="2" class="form-input text-sm" placeholder="Contoh: Berkas SK & bukti BKD terbaru sudah saya lampirkan kembali."></textarea>
            <button type="button" class="btn-primary text-sm" :disabled="isSubmittingRevisi" @click="submitRevisi">
              {{ isSubmittingRevisi ? 'Mengirim Perbaikan...' : 'Kirim Ulang ke Sekretariat' }}
            </button>
          </div>
        </div>

        <div v-if="revisiMessage" class="p-3 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-sm">
          {{ revisiMessage }}
        </div>

        <!-- 5-Step Progress Tracker -->
        <div class="card space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 dark:border-slate-800 pb-3">
            <div>
              <p class="text-xs text-gray-400 uppercase font-semibold">Kode Tracking</p>
              <p class="text-lg font-extrabold font-mono text-primary-900 dark:text-gold-400">{{ requestData.trackingCode }}</p>
            </div>
            <div class="flex items-center gap-2">
              <span class="px-3 py-1 rounded-full text-xs font-bold bg-primary-50 text-primary-800 dark:bg-slate-800 dark:text-slate-200">
                {{ statusInfo.label }}
              </span>
              <button type="button" class="text-xs text-gray-500 hover:underline" @click="resetSearch">
                Lacak Kode Lain
              </button>
            </div>
          </div>

          <!-- Horizontal 5 Steps -->
          <div class="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <div
              v-for="st in LAYANAN_STATUSES"
              :key="st.key"
              :class="[
                'p-2.5 rounded-lg border text-center transition-colors',
                requestData.status === 'ditolak'
                  ? 'bg-gray-50 border-gray-200 text-gray-400 dark:bg-slate-900 dark:border-slate-800'
                  : st.step < currentStepNum || requestData.status === 'selesai'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                    : st.step === currentStepNum
                      ? 'bg-primary-50 border-primary-500 text-primary-900 font-bold dark:bg-primary-900/40 dark:border-gold-400 dark:text-white'
                      : 'bg-gray-50 border-gray-200 text-gray-400 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-500',
              ]"
            >
              <div class="text-[11px] font-bold">Tahap {{ st.step }}</div>
              <div class="text-xs mt-0.5 leading-snug">{{ st.shortLabel }}</div>
            </div>
          </div>

          <!-- Metadata Pemohon (Terlindungi) -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-gray-50 dark:bg-slate-800/60 p-4 rounded-lg border border-gray-200 dark:border-slate-700">
            <div><span class="text-gray-500 dark:text-slate-400">Pemohon:</span> <strong>{{ requestData.pemohonNama }}</strong> ({{ requestData.pemohonKategori }})</div>
            <div><span class="text-gray-500 dark:text-slate-400">Unit Kerja:</span> <strong>{{ requestData.pemohonUnit }}</strong></div>
            <div><span class="text-gray-500 dark:text-slate-400">Jenis Surat:</span> {{ requestData.jenisSurat }}</div>
            <div><span class="text-gray-500 dark:text-slate-400">NIK / WA:</span> {{ requestData.pemohonNikMasked }} / {{ requestData.pemohonWaMasked }}</div>
            <div class="sm:col-span-2"><span class="text-gray-500 dark:text-slate-400">Perihal:</span> <strong>{{ requestData.perihal }}</strong></div>
            <div class="sm:col-span-2">
              <span class="text-gray-500 dark:text-slate-400">Keperluan:</span>
              <p class="mt-0.5 text-gray-800 dark:text-slate-200 whitespace-pre-line">{{ requestData.keperluan }}</p>
            </div>
            <div v-if="safeLampiranViewUrl" class="sm:col-span-2">
              <a :href="safeLampiranViewUrl" target="_blank" rel="noopener noreferrer" class="text-xs text-primary-700 dark:text-gold-400 font-semibold underline">
                Lihat Berkas Lampiran Pemohon ({{ requestData.lampiranFileName || 'PDF' }})
              </a>
            </div>
          </div>

          <!-- Timeline Log -->
          <div>
            <h3 class="text-sm font-bold text-gray-900 dark:text-white mb-3">Riwayat Proses Surat</h3>
            <div class="space-y-3 border-l-2 border-primary-200 dark:border-slate-700 ml-2 pl-4">
              <div v-for="(item, idx) in [...(requestData.timeline || [])].reverse()" :key="idx" class="relative">
                <span class="w-2.5 h-2.5 rounded-full bg-primary-600 dark:bg-gold-400 absolute -left-[21px] top-1.5"></span>
                <p class="text-sm font-semibold text-gray-900 dark:text-white">{{ item.label }}</p>
                <p class="text-xs text-gray-500 dark:text-slate-400">
                  {{ new Date(item.at).toLocaleString('id-ID') }} &bull; Oleh: {{ item.by }}
                </p>
                <p v-if="item.note" class="text-xs text-gray-700 dark:text-slate-300 mt-1 bg-gray-50 dark:bg-slate-800/70 p-2 rounded">
                  {{ item.note }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
