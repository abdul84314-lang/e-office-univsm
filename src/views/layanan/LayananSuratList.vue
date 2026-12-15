<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../../stores/auth.js'
import {
  useLayananSuratStore,
  LAYANAN_STATUSES,
  JENIS_PERMOHONAN_OPTIONS,
  getLayananStatusInfo,
} from '../../stores/layananSurat.js'
import { getAllUnits } from '../../data/orgData.js'
import { validatePdfFile } from '../../utils/security.js'
import {
  getAppBaseUrl,
  buildLayananStatusEmailHtml,
  buildLayananStatusWaText,
  dispatchNotification,
} from '../../composables/useNotification.js'
import StatusBadge from '../../components/common/StatusBadge.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const layananStore = useLayananSuratStore()
const allUnits = getAllUnits()

const activeFilter = ref(String(route.query.filter || 'all'))
const searchQuery = ref('')
const showNewModal = ref(false)
const copiedMsg = ref('')

watch(() => route.query.filter, (val) => {
  activeFilter.value = val ? String(val) : 'all'
})

onMounted(() => {
  layananStore.fetchRequests()
})

const statusTabs = computed(() => [
  { key: 'all', label: 'Semua', count: layananStore.requests.length },
  { key: 'masuk', label: 'Masuk', count: layananStore.requests.filter(r => r.status === 'masuk').length },
  { key: 'diproses', label: 'Sedang Dibuat', count: layananStore.requests.filter(r => r.status === 'diproses').length },
  { key: 'telaah', label: 'Telaah', count: layananStore.requests.filter(r => r.status === 'telaah').length },
  { key: 'menunggu_ttd', label: 'TTD Rektor', count: layananStore.requests.filter(r => r.status === 'menunggu_ttd').length },
  { key: 'revisi', label: 'Revisi', count: layananStore.requests.filter(r => r.status === 'revisi').length },
  { key: 'selesai', label: 'Selesai', count: layananStore.requests.filter(r => r.status === 'selesai').length },
])

const filteredRequests = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return layananStore.sortedRequests.filter((r) => {
    if (activeFilter.value !== 'all' && r.status !== activeFilter.value) return false
    if (!q) return true
    return [r.trackingCode, r.pemohonNama, r.pemohonUnit, r.jenisSurat, r.perihal, r.nomorSurat]
      .some(v => String(v || '').toLowerCase().includes(q))
  })
})

function copyPublicUrl(pathSuffix, label) {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  navigator.clipboard?.writeText(`${origin}${pathSuffix}`).then(() => {
    copiedMsg.value = `Link ${label} tersalin!`
    setTimeout(() => { copiedMsg.value = '' }, 2500)
  }).catch(() => {})
}

// Modal Input Permohonan (Inisiatif Sekretariat / Senat)
const newForm = ref({
  source: 'sekretariat',
  pemohonKategori: 'Dosen',
  pemohonNama: '',
  pemohonNik: '',
  pemohonNuptk: '',
  pemohonUnit: '',
  pemohonUnitCustom: '',
  pemohonEmail: '',
  pemohonWa: '',
  jenisSurat: JENIS_PERMOHONAN_OPTIONS[0].label,
  jenisSuratCustom: '',
  kodeSurat: JENIS_PERMOHONAN_OPTIONS[0].kodeSurat,
  perihal: '',
  keperluan: '',
  tanggalDibutuhkan: '',
  butuhTelaah: false,
  penelaahLabel: '',
  initialStatus: 'diproses',
  lampiranFileName: '',
  lampiranBase64: null,
  kirimNotif: true,
})
const isSaving = ref(false)

function handleJenisChange() {
  const found = JENIS_PERMOHONAN_OPTIONS.find(j => j.label === newForm.value.jenisSurat)
  if (found) {
    newForm.value.kodeSurat = found.kodeSurat
    if (found.label.includes('Jafung')) {
      newForm.value.butuhTelaah = true
      newForm.value.penelaahLabel = 'Senat Universitas'
    }
  }
}

async function handleModalFile(e) {
  const file = e.target.files[0]
  if (!file) {
    newForm.value.lampiranFileName = ''
    newForm.value.lampiranBase64 = null
    return
  }
  const check = await validatePdfFile(file)
  if (!check.valid) {
    alert(check.error)
    e.target.value = ''
    return
  }
  newForm.value.lampiranFileName = file.name
  const reader = new FileReader()
  reader.onload = (ev) => {
    newForm.value.lampiranBase64 = String(ev.target.result || '').split(',')[1] || null
  }
  reader.readAsDataURL(file)
}

async function submitInternalRequest() {
  const resolvedUnit = newForm.value.pemohonUnit === '__custom__'
    ? newForm.value.pemohonUnitCustom.trim()
    : newForm.value.pemohonUnit
  const resolvedJenis = newForm.value.jenisSurat === 'Lainnya (Manual)'
    ? (newForm.value.jenisSuratCustom.trim() || 'Surat Permohonan Lainnya')
    : newForm.value.jenisSurat

  if (!resolvedUnit) {
    alert('Unit Kerja / Prodi pemohon wajib dipilih.')
    return
  }

  isSaving.value = true
  try {
    const res = await layananStore.createInternalRequest({
      ...newForm.value,
      pemohonUnit: resolvedUnit,
      jenisSurat: resolvedJenis,
      note: 'Dibuat/dicatat langsung oleh Sekretariat / Senat untuk informasi tracking pemohon.',
    }, auth.currentUser)

    if (res.success && res.record) {
      const createdRec = res.record
      const shouldNotify = newForm.value.kirimNotif && (createdRec.pemohonEmail || createdRec.pemohonWa)
      showNewModal.value = false
      router.push(`/layanan/${createdRec.id}`)

      if (shouldNotify) {
        const trackLink = `${getAppBaseUrl()}/tracking/${encodeURIComponent(createdRec.trackingCode)}?t=${encodeURIComponent(createdRec.trackingToken)}`
        const stageLabel = getLayananStatusInfo(createdRec.status).label
        dispatchNotification({
          docId: createdRec.id,
          category: 'layanan_surat',
          recipients: [{
            name: createdRec.pemohonNama,
            email: createdRec.pemohonEmail,
            phone: createdRec.pemohonWa,
          }],
          subject: `[E-Office UNIVSM] Surat Sedang Diproses (${createdRec.trackingCode})`,
          htmlBody: buildLayananStatusEmailHtml(createdRec, stageLabel, trackLink),
          waText: buildLayananStatusWaText(createdRec, stageLabel, trackLink),
        }).catch(console.error)
      }
    } else {
      alert(res.error || 'Gagal menyimpan permohonan.')
    }
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Top Header -->
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">Layanan &amp; Tracking Surat Rektor</h1>
        <p class="text-xs sm:text-sm text-gray-500 dark:text-slate-400 mt-0.5">
          Kelola permohonan publik maupun inisiatif Sekretariat/Senat dengan tracking real-time untuk pemohon.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary text-xs" @click="copyPublicUrl('/layanan-surat', 'Form Pengajuan Publik')">
          Salin Link Form Publik
        </button>
        <button type="button" class="btn-secondary text-xs" @click="copyPublicUrl('/tracking', 'Tracking Publik')">
          Salin Link Tracking
        </button>
        <button type="button" class="btn-primary text-xs sm:text-sm" @click="showNewModal = true">
          + Input Permohonan (Sekretariat / Senat)
        </button>
      </div>
    </div>

    <div v-if="copiedMsg" class="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
      {{ copiedMsg }}
    </div>

    <!-- Filter & Search -->
    <div class="card p-4 space-y-3">
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="tab in statusTabs"
          :key="tab.key"
          type="button"
          :class="[
            'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
            activeFilter === tab.key
              ? 'bg-primary-900 text-white dark:bg-gold-500 dark:text-primary-950'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
          ]"
          @click="activeFilter = tab.key"
        >
          {{ tab.label }} ({{ tab.count }})
        </button>
      </div>
      <div class="flex flex-col sm:flex-row gap-2">
        <input
          v-model="searchQuery"
          type="text"
          class="form-input text-sm"
          placeholder="Cari Kode Tracking, Nama Pemohon, Unit, atau Perihal..."
        />
        <button type="button" class="btn-secondary shrink-0 text-xs" @click="layananStore.fetchRequests()">
          {{ layananStore.isLoading ? 'Memuat...' : 'Muat Ulang' }}
        </button>
      </div>
    </div>

    <!-- List: Mobile Cards + Desktop Table -->
    <div class="card p-0 overflow-hidden">
      <!-- Mobile Cards -->
      <div class="md:hidden divide-y divide-gray-100 dark:divide-slate-800">
        <div v-if="!filteredRequests.length" class="p-8 text-center text-sm text-gray-400">
          Belum ada data permohonan surat pada filter ini.
        </div>
        <div
          v-for="req in filteredRequests"
          :key="'m-' + req.id"
          class="p-4 active:bg-gray-50 dark:active:bg-slate-800/60 cursor-pointer space-y-2"
          @click="$router.push(`/layanan/${req.id}`)"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-xs font-bold text-primary-900 dark:text-gold-400">{{ req.trackingCode || req.id }}</span>
            <StatusBadge
              :key="'mb-' + req.status"
              :status="getLayananStatusInfo(req.status).color"
              :label="getLayananStatusInfo(req.status).shortLabel"
            />
          </div>
          <p class="font-semibold text-sm text-gray-900 dark:text-white">{{ req.perihal }}</p>
          <p class="text-xs text-gray-600 dark:text-slate-300">{{ req.pemohonNama }} &bull; {{ req.pemohonUnit }}</p>
          <div class="flex items-center justify-between text-[11px] text-gray-400">
            <span>{{ req.jenisSurat }}</span>
            <span>{{ new Date(req.createdAt).toLocaleDateString('id-ID') }}</span>
          </div>
        </div>
      </div>

      <!-- Desktop Table -->
      <div class="hidden md:block overflow-x-auto">
        <table class="w-full">
          <thead>
            <tr>
              <th class="table-header rounded-none">Kode Tracking</th>
              <th class="table-header">Pemohon &amp; Unit</th>
              <th class="table-header">Jenis &amp; Perihal</th>
              <th class="table-header">Jalur</th>
              <th class="table-header">Status</th>
              <th class="table-header">Tanggal</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!filteredRequests.length">
              <td colspan="6" class="table-cell text-center py-8 text-gray-400">
                Belum ada data permohonan surat pada filter ini.
              </td>
            </tr>
            <tr
              v-for="req in filteredRequests"
              :key="req.id"
              class="hover:bg-gray-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
              @click="$router.push(`/layanan/${req.id}`)"
            >
              <td class="table-cell font-mono text-xs font-bold text-primary-900 dark:text-gold-400 whitespace-nowrap">
                {{ req.trackingCode || req.id }}
                <div v-if="req.nomorSurat" class="text-[11px] font-normal text-gray-500 mt-0.5">{{ req.nomorSurat }}</div>
              </td>
              <td class="table-cell">
                <p class="font-semibold text-sm text-gray-900 dark:text-white">{{ req.pemohonNama }}</p>
                <p class="text-xs text-gray-500 dark:text-slate-400">{{ req.pemohonKategori }} &bull; {{ req.pemohonUnit }}</p>
              </td>
              <td class="table-cell max-w-xs">
                <p class="text-xs font-semibold text-primary-800 dark:text-gold-400">{{ req.jenisSurat }}</p>
                <p class="text-sm text-gray-800 dark:text-slate-200 truncate">{{ req.perihal }}</p>
              </td>
              <td class="table-cell text-xs capitalize text-gray-600 dark:text-slate-300">
                {{ req.source === 'public' ? 'Publik (Tanpa Login)' : req.source || 'Sekretariat' }}
              </td>
              <td class="table-cell">
                <StatusBadge
                  :key="'dt-' + req.status"
                  :status="getLayananStatusInfo(req.status).color"
                  :label="getLayananStatusInfo(req.status).shortLabel"
                />
              </td>
              <td class="table-cell text-xs text-gray-500 whitespace-nowrap">
                {{ new Date(req.createdAt).toLocaleDateString('id-ID') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Input Permohonan Sekretariat / Senat -->
    <div v-if="showNewModal" class="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
      <div class="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4">
        <div class="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
          <div>
            <h2 class="text-lg font-bold text-gray-900 dark:text-white">Input Permohonan (Sekretariat / Senat)</h2>
            <p class="text-xs text-gray-500 dark:text-slate-400">
              Cocok untuk surat yang dibuatkan langsung oleh Sekretariat/Senat (misal Jafung) agar dosen tetap mendapat link tracking &amp; unduh PDF.
            </p>
          </div>
          <button type="button" class="text-gray-400 hover:text-gray-600 text-lg font-bold px-2" @click="showNewModal = false">&times;</button>
        </div>

        <form class="space-y-3" @submit.prevent="submitInternalRequest">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">Sumber / Inisiatif</label>
              <select v-model="newForm.source" class="form-input">
                <option value="sekretariat">Sekretariat Rektorat</option>
                <option value="senat">Senat Universitas</option>
                <option value="pimpinan">Arahan Pimpinan</option>
              </select>
            </div>
            <div>
              <label class="form-label">Status Awal Tracking</label>
              <select v-model="newForm.initialStatus" class="form-input">
                <option value="masuk">Masuk ke Sekretariat</option>
                <option value="diproses">Sedang Dibuat Sekretariat</option>
                <option value="telaah">Telaah Pimpinan &amp; Validasi</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">Status Pemohon</label>
              <select v-model="newForm.pemohonKategori" class="form-input">
                <option value="Dosen">Dosen</option>
                <option value="Karyawan / Tendik">Karyawan / Tendik</option>
                <option value="Pimpinan Unit / Prodi">Pimpinan Unit / Prodi</option>
              </select>
            </div>
            <div class="sm:col-span-2">
              <label class="form-label">Nama Pemohon / Dosen *</label>
              <input v-model="newForm.pemohonNama" type="text" class="form-input" required />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">NIK *</label>
              <input v-model="newForm.pemohonNik" type="text" class="form-input" required />
            </div>
            <div>
              <label class="form-label">NUPTK / NIDN (Opsional)</label>
              <input v-model="newForm.pemohonNuptk" type="text" class="form-input" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">Unit Kerja / Prodi *</label>
              <select v-model="newForm.pemohonUnit" class="form-input" required>
                <option value="" disabled>-- Pilih Unit --</option>
                <option v-for="u in allUnits" :key="u.id" :value="u.label">{{ u.label }}</option>
                <option value="__custom__">+ Lainnya (Tulis Manual)</option>
              </select>
              <input v-if="newForm.pemohonUnit === '__custom__'" v-model="newForm.pemohonUnitCustom" type="text" class="form-input mt-2" required />
            </div>
            <div>
              <label class="form-label">Email Aktif *</label>
              <input v-model="newForm.pemohonEmail" type="email" class="form-input" required />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">No. WhatsApp Aktif *</label>
              <input v-model="newForm.pemohonWa" type="tel" class="form-input" required />
            </div>
            <div>
              <label class="form-label">Jenis Surat *</label>
              <select v-model="newForm.jenisSurat" class="form-input" @change="handleJenisChange">
                <option v-for="j in JENIS_PERMOHONAN_OPTIONS" :key="j.label" :value="j.label">{{ j.label }}</option>
              </select>
              <input v-if="newForm.jenisSurat === 'Lainnya (Manual)'" v-model="newForm.jenisSuratCustom" type="text" class="form-input mt-2" required />
            </div>
          </div>

          <div>
            <label class="form-label">Perihal Surat *</label>
            <input v-model="newForm.perihal" type="text" class="form-input" required />
          </div>

          <div>
            <label class="form-label">Uraian Keperluan *</label>
            <textarea v-model="newForm.keperluan" rows="3" class="form-input" required></textarea>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label class="flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-slate-300">
              <input v-model="newForm.butuhTelaah" type="checkbox" class="rounded" />
              <span>Butuh telaah / validasi Senat atau Pimpinan</span>
            </label>
            <input v-if="newForm.butuhTelaah" v-model="newForm.penelaahLabel" type="text" class="form-input text-xs" placeholder="Penelaah (misal: Senat Universitas)" />
          </div>

          <div>
            <label class="form-label">Lampiran Pendukung PDF (Opsional, maks 10 MB)</label>
            <input type="file" accept="application/pdf,.pdf" class="block w-full text-xs text-gray-600 dark:text-slate-300" @change="handleModalFile" />
          </div>

          <label class="flex items-center gap-2 text-xs font-semibold text-primary-900 dark:text-gold-400">
            <input v-model="newForm.kirimNotif" type="checkbox" class="rounded" />
            <span>Kirim link tracking otomatis ke Email &amp; WhatsApp pemohon</span>
          </label>

          <div class="flex justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
            <button type="button" class="btn-secondary" @click="showNewModal = false">Batal</button>
            <button type="submit" class="btn-primary" :disabled="isSaving">
              {{ isSaving ? 'Menyimpan...' : 'Simpan & Terbitkan Kode Tracking' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
