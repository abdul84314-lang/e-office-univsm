<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { gasGet } from '../../api/gasClient.js'
import { useAuthStore } from '../../stores/auth.js'
import { useDocumentsStore } from '../../stores/documents.js'
import { useMasterDataStore } from '../../stores/masterData.js'
import {
  useLayananSuratStore,
  LAYANAN_STATUSES,
  getLayananStatusInfo,
} from '../../stores/layananSurat.js'
import { validatePdfFile, sanitizeHttpUrl } from '../../utils/security.js'
import { downloadBase64Pdf } from '../../composables/usePdfExport.js'
import {
  getAppBaseUrl,
  buildWaLink,
  buildLayananStatusEmailHtml,
  buildLayananStatusWaText,
  dispatchNotification,
} from '../../composables/useNotification.js'
import StatusBadge from '../../components/common/StatusBadge.vue'
import PdfQrPlacerModal from '../../components/common/PdfQrPlacerModal.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const docStore = useDocumentsStore()
const mdStore = useMasterDataStore()
const layananStore = useLayananSuratStore()

const reqId = computed(() => String(route.params.id || ''))
const req = computed(() => layananStore.requests.find(r => r.id === reqId.value))

onMounted(async () => {
  if (!layananStore.requests.length) {
    await layananStore.fetchRequests()
  }
  if (!docStore.documents.length) {
    await docStore.fetchDocuments()
  }
})

// Role permissions
const isSekretariat = computed(() =>
  auth.isAdmin || auth.isUnitAdmin || ['tu', 'sru', 'rektor', 'kep'].includes(auth.currentUser?.unitId)
)
const isPimpinan = computed(() => auth.isPimpinan || auth.isAdmin)

// Local editable action fields
const kodeSurat = ref('Speng')
const unitSurat = ref('rektor')
const nomorSurat = ref('')
const butuhTelaah = ref(false)
const penelaahLabel = ref('Senat Universitas')
const actionNote = ref('')
const revisiReason = ref('')
const autoNotify = ref(true)

const draftPdfName = ref('')
const draftPdfBase64 = ref(null)
const finalPdfName = ref('')
const finalPdfBase64 = ref(null)

const isProcessing = ref(false)
const notifStatus = ref('')
const linkCopied = ref(false)
const showQrPlacerModal = ref(false)
const placerPdfBase64 = ref('')

const layananVerifyUrl = computed(() => {
  if (!req.value) return getAppBaseUrl()
  return `${getAppBaseUrl()}/tracking/${encodeURIComponent(req.value.trackingCode)}`
})

watch(req, (val) => {
  if (val) {
    kodeSurat.value = val.kodeSurat || 'Speng'
    nomorSurat.value = val.nomorSurat || ''
    butuhTelaah.value = Boolean(val.butuhTelaah)
    penelaahLabel.value = val.penelaahLabel || 'Senat Universitas'
  }
}, { immediate: true })

const statusInfo = computed(() => getLayananStatusInfo(req.value?.status))
const currentStep = computed(() => {
  const s = req.value?.status
  if (s === 'revisi') return 2
  if (s === 'ditolak') return 1
  return LAYANAN_STATUSES.find(st => st.key === s)?.step || 1
})

const trackingLink = computed(() => {
  if (!req.value) return ''
  return `${getAppBaseUrl()}/tracking/${encodeURIComponent(req.value.trackingCode)}?t=${encodeURIComponent(req.value.trackingToken)}`
})

const waDirectLink = computed(() => {
  if (!req.value) return '#'
  const msg = buildLayananStatusWaText(req.value, statusInfo.value.label, trackingLink.value)
  return buildWaLink(req.value.pemohonWa, msg)
})

const safeLampiranUrl = computed(() => sanitizeHttpUrl(req.value?.lampiranDriveViewUrl))
const safeFinalViewUrl = computed(() => sanitizeHttpUrl(req.value?.finalDriveViewUrl))
const safeFinalDownloadUrl = computed(() => sanitizeHttpUrl(req.value?.finalDriveDownloadUrl))

const linkedDoc = computed(() => {
  if (!req.value?.linkedDocId) return null
  return docStore.documents.find(d => d.id === req.value.linkedDocId) || null
})

function copyTrackingLink() {
  if (!trackingLink.value) return
  navigator.clipboard?.writeText(trackingLink.value).then(() => {
    linkCopied.value = true
    setTimeout(() => { linkCopied.value = false }, 2000)
  }).catch(() => {})
}

function generateSopNomor() {
  nomorSurat.value = docStore.previewNextNomorSurat({
    unitId: unitSurat.value || 'rektor',
    kodeSurat: kodeSurat.value || 'Speng',
    date: new Date(),
  })
}

async function handlePdfSelect(e, targetType) {
  const file = e.target.files[0]
  if (!file) return
  const check = await validatePdfFile(file)
  if (!check.valid) {
    alert(check.error)
    e.target.value = ''
    return
  }
  const reader = new FileReader()
  reader.onload = (ev) => {
    const b64 = String(ev.target.result || '').split(',')[1] || null
    if (targetType === 'final') {
      finalPdfName.value = file.name
      finalPdfBase64.value = b64
    } else {
      draftPdfName.value = file.name
      draftPdfBase64.value = b64
    }
  }
  reader.readAsDataURL(file)
}

async function sendApplicantNotif(updatedReq, stageLabel, note = '') {
  if (!autoNotify.value || !updatedReq) return
  notifStatus.value = ''
  const link = `${getAppBaseUrl()}/tracking/${encodeURIComponent(updatedReq.trackingCode)}?t=${encodeURIComponent(updatedReq.trackingToken)}`
  const res = await dispatchNotification({
    docId: updatedReq.id,
    category: 'layanan_surat',
    recipients: [{
      name: updatedReq.pemohonNama,
      email: updatedReq.pemohonEmail,
      phone: updatedReq.pemohonWa,
    }],
    subject: `[E-Office UNIVSM] ${stageLabel} (${updatedReq.trackingCode})`,
    htmlBody: buildLayananStatusEmailHtml(updatedReq, stageLabel, link, note),
    waText: buildLayananStatusWaText(updatedReq, stageLabel, link, note),
  })
  if (res?.message) notifStatus.value = res.message
}

async function runTransition(nextStatus, noteText, extraFields = {}) {
  if (!req.value) return
  isProcessing.value = true
  try {
    const res = await layananStore.transitionStatus(
      req.value.id,
      nextStatus,
      auth.currentUser?.name || 'Sekretariat',
      noteText,
      extraFields
    )
    if (res.success && res.record) {
      actionNote.value = ''
      draftPdfBase64.value = null
      finalPdfBase64.value = null
      // Kirim notifikasi Email/WA di latar belakang agar UI langsung terbuka & responsif
      sendApplicantNotif(res.record, getLayananStatusInfo(nextStatus).label, noteText).catch(console.error)
    } else {
      alert(res.error || 'Gagal memperbarui status permohonan.')
    }
  } finally {
    isProcessing.value = false
  }
}

// Aksi 1: Terima ke tahap "Sedang Dibuat Sekretariat"
async function terimaDanProses() {
  await runTransition(
    'diproses',
    actionNote.value || 'Berkas permohonan diterima Sekretariat dan sedang dibuatkan draf suratnya.',
    { butuhTelaah: butuhTelaah.value, penelaahLabel: penelaahLabel.value }
  )
}

// Aksi 2A: Generate Surat Keluar di E-Office (terintegrasi Penomoran & TTE BSrE/QR)
async function generateKeSuratKeluar() {
  if (!req.value) return
  isProcessing.value = true
  try {
    const rektorUser = auth.users.find(u => u.sppdRole === 'rektor' || u.role === 'pimpinan')
    const newDoc = await docStore.createDocument({
      linkedRequestId: req.value.id,
      judul: req.value.perihal,
      kodeSurat: kodeSurat.value || req.value.kodeSurat || 'Speng',
      unitId: unitSurat.value || 'rektor',
      sifatTujuan: 'eksternal',
      penandatanganId: rektorUser?.id || '',
      perihal: req.value.perihal,
      kepada: req.value.pemohonNama,
      tujuanEmail: req.value.pemohonEmail,
      tujuanWa: req.value.pemohonWa,
      isiSurat: `Menindaklanjuti permohonan ${req.value.pemohonNama} (${req.value.pemohonUnit}) — Kode Tracking ${req.value.trackingCode}:\n\n${req.value.keperluan}`,
      lampiran: req.value.lampiranFileName || '-',
    }, auth.currentUser)

    await layananStore.transitionStatus(
      req.value.id,
      'diproses',
      auth.currentUser?.name || 'Sekretariat',
      `Draf surat dibuat di modul Surat Keluar (${newDoc.id}).`,
      { linkedDocId: newDoc.id, kodeSurat: kodeSurat.value }
    )
    router.push(`/surat-keluar/${newDoc.id}`)
  } finally {
    isProcessing.value = false
  }
}

// Aksi 2B: Teruskan draft / PDF ke Telaah atau langsung ke TTD Rektor
async function teruskanSetelahDibuat() {
  const next = butuhTelaah.value ? 'telaah' : 'menunggu_ttd'
  const extra = {
    kodeSurat: kodeSurat.value,
    nomorSurat: nomorSurat.value.trim(),
    butuhTelaah: butuhTelaah.value,
    penelaahLabel: penelaahLabel.value,
  }
  if (draftPdfBase64.value) {
    extra.finalPdfBase64 = draftPdfBase64.value
    extra.finalPdfFileName = draftPdfName.value
  }
  const defaultNote = next === 'telaah'
    ? `Diteruskan untuk telaah & validasi ${penelaahLabel.value || 'Pimpinan/Senat'}.`
    : 'Draf surat telah selesai dibuat Sekretariat dan diajukan untuk Tanda Tangan Rektor.'
  await runTransition(next, actionNote.value || defaultNote, extra)
}

// Aksi 3: Penelaah menyetujui -> Menunggu TTD Rektor
async function setujuiTelaah() {
  await runTransition(
    'menunggu_ttd',
    actionNote.value || `Telah ditelaah & divalidasi (${penelaahLabel.value || auth.currentUser?.jabatan}). Diteruskan ke Rektor.`,
    {}
  )
}

async function kembalikanKeSekretariat() {
  await runTransition(
    'diproses',
    actionNote.value || 'Dikembalikan ke Sekretariat untuk perbaikan draf sebelum ditandatangani Rektor.',
    {}
  )
}

// Aksi 4: Rektor menandatangani & menyelesaikan surat
async function tandatanganiRektor() {
  const extra = {
    nomorSurat: nomorSurat.value.trim() || req.value.nomorSurat || '',
    tteInfo: {
      tanggal: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
      method: 'eoffice_rektor',
      signer: {
        nama: auth.currentUser?.name || 'Rektor Universitas Sapta Mandiri',
        jabatan: auth.currentUser?.jabatan || 'Rektor',
      },
    },
  }
  if (finalPdfBase64.value) {
    extra.finalPdfBase64 = finalPdfBase64.value
    extra.finalPdfFileName = finalPdfName.value
  }
  await runTransition(
    'selesai',
    actionNote.value || `Surat resmi (${extra.nomorSurat || 'Disahkan'}) telah ditandatangani Rektor dan siap diunduh.`,
    extra
  )
}

async function openLayananQrPlacer() {
  if (!req.value?.finalDriveFileId) {
    alert('Belum ada PDF draf yang diunggah pada permohonan ini. Unggah PDF terlebih dahulu atau tanda tangani melalui Surat Keluar.')
    return
  }
  isProcessing.value = true
  try {
    const res = await gasGet('get_file_b64', { fileId: req.value.finalDriveFileId })
    if (!res || !res.success || !res.base64) {
      alert('Gagal mengambil PDF draf dari Drive: ' + (res?.error || 'Tidak ditemukan'))
      return
    }
    placerPdfBase64.value = res.base64
    showQrPlacerModal.value = true
  } finally {
    isProcessing.value = false
  }
}

async function downloadPlainLayananPdf() {
  if (!req.value?.finalDriveFileId) return
  isProcessing.value = true
  try {
    const res = await gasGet('get_file_b64', { fileId: req.value.finalDriveFileId })
    if (res && res.success && res.base64) {
      const safeNo = (nomorSurat.value || req.value.nomorSurat || req.value.trackingCode).replace(/[^a-zA-Z0-9_-]/g, '_')
      downloadBase64Pdf(res.base64, `Surat_Polos_${safeNo}.pdf`)
    } else if (safeFinalDownloadUrl.value) {
      window.open(safeFinalDownloadUrl.value, '_blank', 'noopener,noreferrer')
    }
  } finally {
    isProcessing.value = false
  }
}

async function handleLayananQrConfirm({ stampedBase64 }) {
  if (!req.value || !stampedBase64) return
  const no = nomorSurat.value.trim() || req.value.nomorSurat || ''
  const safeNo = (no || req.value.trackingCode).replace(/[^a-zA-Z0-9_-]/g, '_')
  await runTransition(
    'selesai',
    actionNote.value || `Surat resmi (${no || 'Disahkan'}) telah ditempel barcode TTE & ditandatangani Rektor.`,
    {
      nomorSurat: no,
      finalPdfBase64: stampedBase64,
      finalPdfFileName: `TTE_${safeNo}.pdf`,
      tteInfo: {
        tanggal: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
        method: 'bsre_qr',
        signer: {
          nama: auth.currentUser?.name || 'Rektor Universitas Sapta Mandiri',
          jabatan: auth.currentUser?.jabatan || 'Rektor',
        },
      },
    }
  )
  showQrPlacerModal.value = false
  placerPdfBase64.value = ''
}

// Aksi Khusus: Minta kelengkapan / revisi ke pemohon
async function mintaRevisiPemohon() {
  if (!revisiReason.value.trim()) {
    alert('Tuliskan catatan kekurangan berkas agar pemohon tahu apa yang harus dilengkapi.')
    return
  }
  await runTransition('revisi', revisiReason.value.trim(), { catatanRevisi: revisiReason.value.trim() })
  revisiReason.value = ''
}

async function tolakPermohonan() {
  const reason = prompt('Tuliskan alasan penolakan / pembatalan permohonan:')
  if (!reason) return
  await runTransition('ditolak', reason, { catatanRevisi: reason })
}

async function hapusPermohonan() {
  if (!confirm('Hapus data permohonan ini secara permanen?')) return
  await layananStore.deleteRequest(req.value.id)
  router.push('/layanan')
}
</script>

<template>
  <div v-if="!req" class="card text-center py-12 space-y-3">
    <p class="text-lg font-bold text-gray-800 dark:text-white">Permohonan Tidak Ditemukan</p>
    <RouterLink to="/layanan" class="btn-secondary inline-flex">Kembali ke Daftar Layanan</RouterLink>
  </div>

  <div v-else class="space-y-5">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <RouterLink to="/layanan" class="text-xs text-primary-700 dark:text-gold-400 hover:underline font-semibold">
            &larr; Kembali ke Daftar
          </RouterLink>
          <span class="font-mono text-xs font-bold px-2 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300">
            {{ req.trackingCode }}
          </span>
          <StatusBadge
            :key="'hdr-' + req.status"
            :status="statusInfo.color"
            :label="statusInfo.label"
          />
        </div>
        <h1 class="text-xl font-bold text-gray-900 dark:text-white mt-1.5">{{ req.perihal }}</h1>
      </div>
      <button v-if="auth.isAdmin" type="button" class="btn-secondary text-xs text-red-600" @click="hapusPermohonan">
        Hapus Permohonan
      </button>
    </div>

    <div v-if="notifStatus" class="p-3 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-medium">
      Info Notifikasi: {{ notifStatus }}
    </div>

    <!-- 5-Step Progress Tracker -->
    <div class="card p-4">
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div
          v-for="st in LAYANAN_STATUSES"
          :key="st.key"
          :class="[
            'p-2.5 rounded-lg border text-center',
            st.step < currentStep || req.status === 'selesai'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
              : st.step === currentStep
                ? 'bg-primary-50 border-primary-500 text-primary-900 font-bold dark:bg-primary-900/40 dark:border-gold-400 dark:text-white'
                : 'bg-gray-50 border-gray-200 text-gray-400 dark:bg-slate-900 dark:border-slate-800',
          ]"
        >
          <div class="text-[11px] font-bold">Tahap {{ st.step }}</div>
          <div class="text-xs mt-0.5">{{ st.shortLabel }}</div>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <!-- Left 2 cols: Detail & Processing Actions -->
      <div class="lg:col-span-2 space-y-5">
        <!-- Detail Pemohon -->
        <div class="card space-y-4">
          <h2 class="text-base font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-slate-800 pb-2">
            Data Pemohon &amp; Rincian Permohonan
          </h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div><span class="text-gray-500 dark:text-slate-400">Nama:</span> <strong>{{ req.pemohonNama }}</strong></div>
            <div><span class="text-gray-500 dark:text-slate-400">Kategori:</span> {{ req.pemohonKategori }}</div>
            <div><span class="text-gray-500 dark:text-slate-400">NIK:</span> <span class="font-mono">{{ req.pemohonNik }}</span></div>
            <div><span class="text-gray-500 dark:text-slate-400">NUPTK / NIDN:</span> <span class="font-mono">{{ req.pemohonNuptk || '-' }}</span></div>
            <div><span class="text-gray-500 dark:text-slate-400">Unit Kerja:</span> {{ req.pemohonUnit }}</div>
            <div><span class="text-gray-500 dark:text-slate-400">Kontak:</span> {{ req.pemohonEmail }} &bull; {{ req.pemohonWa }}</div>
            <div><span class="text-gray-500 dark:text-slate-400">Jenis Surat:</span> <strong>{{ req.jenisSurat }}</strong></div>
            <div><span class="text-gray-500 dark:text-slate-400">Nomor Surat:</span> <strong class="font-mono">{{ req.nomorSurat || '[Belum ditetapkan]' }}</strong></div>
          </div>

          <div class="p-3 rounded-lg bg-gray-50 dark:bg-slate-800/60 text-sm">
            <p class="text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1">Uraian Keperluan:</p>
            <p class="text-gray-800 dark:text-slate-200 whitespace-pre-line">{{ req.keperluan }}</p>
          </div>

          <div class="flex flex-wrap gap-2">
            <a v-if="safeLampiranUrl" :href="safeLampiranUrl" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs">
              Buka Lampiran Pemohon ({{ req.lampiranFileName || 'PDF' }})
            </a>
            <a v-if="safeFinalDownloadUrl" :href="safeFinalDownloadUrl" target="_blank" rel="noopener noreferrer" class="btn-primary text-xs bg-emerald-600 hover:bg-emerald-700">
              Unduh PDF Surat Final
            </a>
            <a v-else-if="safeFinalViewUrl" :href="safeFinalViewUrl" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs">
              Lihat Draf/Surat PDF
            </a>
            <RouterLink v-if="linkedDoc" :to="`/surat-keluar/${linkedDoc.id}`" class="btn-secondary text-xs">
              Buka di Surat Keluar ({{ linkedDoc.status }})
            </RouterLink>
          </div>
        </div>

        <!-- Panel Pemrosesan Sesuai Tahap & Peran -->
        <div v-if="(isSekretariat || isPimpinan) && req.status !== 'selesai' && req.status !== 'ditolak'" class="card space-y-4 border-t-4 border-t-primary-700">
          <h2 class="text-base font-bold text-gray-900 dark:text-white">Panel Pemrosesan Surat</h2>

          <label class="flex items-center gap-2 text-xs font-semibold text-primary-800 dark:text-gold-400">
            <input v-model="autoNotify" type="checkbox" class="rounded" />
            <span>Kirim notifikasi update progres otomatis ke Email &amp; WhatsApp pemohon</span>
          </label>

          <div>
            <label class="form-label">Catatan Progres (Tampil di Timeline Tracking Pemohon)</label>
            <input v-model="actionNote" type="text" class="form-input text-sm" placeholder="Contoh: Surat telah bernomor 015/SP/REK/XII/2026, menunggu TTE Rektor." />
          </div>

          <!-- TAHAP 1: MASUK -> DIPROSES -->
          <div v-if="req.status === 'masuk' && isSekretariat" class="space-y-3 pt-2 border-t border-gray-100 dark:border-slate-800">
            <div class="p-3 rounded-lg bg-gray-50 dark:bg-slate-800/60 space-y-2">
              <label class="flex items-center gap-2 text-xs font-medium">
                <input v-model="butuhTelaah" type="checkbox" class="rounded" />
                <span>Perlu tahap Telaah / Validasi Pimpinan/Senat sebelum TTD Rektor</span>
              </label>
              <input v-if="butuhTelaah" v-model="penelaahLabel" type="text" class="form-input text-xs" placeholder="Penelaah (misal: Senat Universitas / Wakil Rektor I)" />
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn-primary text-sm" :disabled="isProcessing" @click="terimaDanProses">
                Terima &amp; Tandai "Sedang Dibuat"
              </button>
              <button type="button" class="btn-secondary text-sm" :disabled="isProcessing" @click="generateKeSuratKeluar">
                Buat Langsung di Modul Surat Keluar
              </button>
            </div>
          </div>

          <!-- TAHAP 2: SEDANG DIBUAT -> TELAAH ATAU TTD REKTOR -->
          <div v-if="req.status === 'diproses' && isSekretariat" class="space-y-4 pt-2 border-t border-gray-100 dark:border-slate-800">
            <div class="p-3 rounded-lg bg-blue-50/70 dark:bg-slate-800/70 border border-blue-200 dark:border-slate-700 space-y-3">
              <p class="text-xs font-bold text-primary-900 dark:text-gold-400">Opsi A — Buat Terintegrasi di E-Office (SOP + TTE BSrE/QR)</p>
              <button type="button" class="btn-secondary text-xs" :disabled="isProcessing" @click="generateKeSuratKeluar">
                {{ linkedDoc ? 'Buka Dokumen Surat Keluar Terhubung' : 'Generate ke Modul Surat Keluar' }}
              </button>
            </div>

            <div class="p-3 rounded-lg bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-3">
              <p class="text-xs font-bold text-gray-800 dark:text-white">Opsi B — Tetapkan Nomor (SOP / Manual) &amp; Unggah PDF</p>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select v-model="unitSurat" class="form-input text-xs">
                  <option value="rektor">Rektorat (REK)</option>
                  <option value="senat">Senat Universitas (SNU)</option>
                  <option value="sru">Sekretaris Univ (SRU)</option>
                  <option v-for="u in mdStore.units" :key="u.id" :value="u.id">{{ u.label }}</option>
                </select>
                <select v-model="kodeSurat" class="form-input text-xs">
                  <option v-for="k in mdStore.kodeSurat" :key="k.singkatan" :value="k.singkatan">{{ k.singkatan }} — {{ k.arti || k.jenis }}</option>
                </select>
                <button type="button" class="btn-secondary text-xs" @click="generateSopNomor">
                  Generate Nomor SOP
                </button>
              </div>
              <input v-model="nomorSurat" type="text" class="form-input font-mono text-xs" placeholder="Nomor Surat (Hasil Generate SOP atau isi manual)" />

              <div>
                <label class="form-label text-xs">Unggah Draf/File PDF Surat (Opsional jika belum ada, maks 10 MB)</label>
                <input type="file" accept="application/pdf,.pdf" class="block w-full text-xs text-gray-600 dark:text-slate-300" @change="handlePdfSelect($event, 'draft')" />
                <p v-if="draftPdfName" class="text-[11px] text-emerald-600 mt-1">PDF terpilih: {{ draftPdfName }}</p>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                <label class="flex items-center gap-2 text-xs">
                  <input v-model="butuhTelaah" type="checkbox" class="rounded" />
                  <span>Lewati tahap Telaah &amp; Validasi dulu</span>
                </label>
                <input v-if="butuhTelaah" v-model="penelaahLabel" type="text" class="form-input text-xs" placeholder="Penelaah (misal: Senat Universitas)" />
              </div>

              <button type="button" class="btn-primary text-sm" :disabled="isProcessing" @click="teruskanSetelahDibuat">
                {{ butuhTelaah ? 'Ajukan ke Tahap Telaah & Validasi' : 'Ajukan ke Tanda Tangan Rektor' }}
              </button>
            </div>
          </div>

          <!-- TAHAP 3: TELAAH & VALIDASI -->
          <div v-if="req.status === 'telaah' && (isPimpinan || isSekretariat)" class="space-y-3 pt-2 border-t border-gray-100 dark:border-slate-800">
            <p class="text-xs text-gray-600 dark:text-slate-300">
              Penelaah yang ditunjuk: <strong>{{ req.penelaahLabel || 'Pimpinan / Senat' }}</strong>
            </p>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn-primary text-sm" :disabled="isProcessing" @click="setujuiTelaah">
                Validasi / Setujui &rarr; Ajukan TTD Rektor
              </button>
              <button type="button" class="btn-secondary text-sm" :disabled="isProcessing" @click="kembalikanKeSekretariat">
                Kembalikan ke Sekretariat
              </button>
            </div>
          </div>

          <!-- TAHAP 4: MENUNGGU TTD REKTOR -->
          <div v-if="req.status === 'menunggu_ttd' && isPimpinan" class="space-y-3 pt-2 border-t border-gray-100 dark:border-slate-800">
            <div v-if="linkedDoc" class="p-3 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 space-y-2">
              <p class="text-xs text-purple-900 dark:text-purple-200">
                Permohonan ini terhubung ke Surat Keluar <strong>{{ linkedDoc.nomorSurat || linkedDoc.id }}</strong>. Tandatangani melalui halaman Surat Keluar untuk memilih posisi barcode / TTE:
              </p>
              <RouterLink :to="`/surat-keluar/${linkedDoc.id}`" class="btn-primary text-xs inline-flex">
                Buka Surat Keluar untuk TTE Rektor
              </RouterLink>
            </div>

            <div class="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
              <p class="text-xs font-bold text-emerald-900 dark:text-emerald-300">Opsi Pengesahan Langsung (Setelah Validasi)</p>
              <input v-model="nomorSurat" type="text" class="form-input font-mono text-xs" placeholder="Nomor Surat Resmi (jika belum diisi)" />

              <!-- Opsi A: Tempatkan Barcode Manual (Visual) di atas PDF Draf -->
              <div v-if="req.finalDriveFileId" class="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 space-y-2">
                <p class="text-[11px] font-semibold text-primary-900 dark:text-gold-400">Opsi 1: Tempatkan Barcode Manual (Visual) di Atas PDF</p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" class="btn-primary text-xs" :disabled="isProcessing" @click="openLayananQrPlacer">
                    {{ isProcessing ? 'Memuat PDF...' : 'Atur Posisi Barcode Manual & Sahkan' }}
                  </button>
                  <button type="button" class="btn-secondary text-xs" :disabled="isProcessing" @click="downloadPlainLayananPdf">
                    1. Unduh PDF Polos (Tanpa Barcode)
                  </button>
                </div>
              </div>

              <!-- Opsi B: Unggah PDF Hasil TTD / Barcode Sendiri -->
              <div class="space-y-1.5">
                <label class="form-label text-xs">Opsi 2: Unggah PDF Hasil TTD / Barcode Sendiri &amp; Sahkan</label>
                <input type="file" accept="application/pdf,.pdf" class="block w-full text-xs text-gray-600 dark:text-slate-300" @change="handlePdfSelect($event, 'final')" />
                <p v-if="finalPdfName" class="text-[11px] text-emerald-600 mt-1">PDF Final: {{ finalPdfName }}</p>
              </div>
              <button type="button" class="btn-primary bg-emerald-600 hover:bg-emerald-700 text-sm" :disabled="isProcessing" @click="tandatanganiRektor">
                Sahkan / Tanda Tangani Rektor &amp; Selesai
              </button>
            </div>
          </div>

          <!-- MINTA KELENGKAPAN / TOLAK -->
          <div v-if="isSekretariat" class="pt-3 border-t border-gray-100 dark:border-slate-800 space-y-2">
            <label class="form-label text-xs text-amber-700 dark:text-amber-400">Minta Kelengkapan Berkas ke Pemohon (Status Revisi)</label>
            <div class="flex flex-col sm:flex-row gap-2">
              <input v-model="revisiReason" type="text" class="form-input text-xs" placeholder="Misal: Mohon lampirkan SK Jafung terakhir & bukti BKD 4 semester." />
              <button type="button" class="btn-secondary text-xs shrink-0" :disabled="isProcessing" @click="mintaRevisiPemohon">
                Kirim Permintaan Revisi
              </button>
              <button type="button" class="btn-secondary text-xs text-red-600 shrink-0" :disabled="isProcessing" @click="tolakPermohonan">
                Tolak
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Right col: Link Tracking & Timeline -->
      <div class="space-y-5">
        <div class="card space-y-3">
          <h3 class="text-sm font-bold text-gray-900 dark:text-white">Tautan Tracking Pemohon</h3>
          <p class="text-xs text-gray-500 dark:text-slate-400">
            Kirimkan tautan ini ke dosen/pemohon agar dapat memantau status dan mengunduh PDF tanpa perlu login.
          </p>
          <input :value="trackingLink" type="text" readonly class="form-input font-mono text-[11px] bg-gray-50 dark:bg-slate-800" />
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-secondary text-xs" @click="copyTrackingLink">
              {{ linkCopied ? 'Tersalin!' : 'Salin Link' }}
            </button>
            <a :href="waDirectLink" target="_blank" rel="noopener noreferrer" class="btn-primary text-xs">
              Kirim via WhatsApp
            </a>
            <button type="button" class="btn-secondary text-xs" @click="sendApplicantNotif(req, statusInfo.label)">
              Kirim Email/Gateway
            </button>
          </div>
        </div>

        <div class="card space-y-3">
          <h3 class="text-sm font-bold text-gray-900 dark:text-white">Riwayat Tracking</h3>
          <div class="space-y-3 border-l-2 border-primary-200 dark:border-slate-700 ml-2 pl-4">
            <div v-for="(item, idx) in [...(req.timeline || [])].reverse()" :key="idx" class="relative">
              <span class="w-2.5 h-2.5 rounded-full bg-primary-600 dark:bg-gold-400 absolute -left-[21px] top-1.5"></span>
              <p class="text-xs font-bold text-gray-900 dark:text-white">{{ item.label }}</p>
              <p class="text-[11px] text-gray-500 dark:text-slate-400">
                {{ new Date(item.at).toLocaleString('id-ID') }} &bull; {{ item.by }}
              </p>
              <p v-if="item.note" class="text-xs text-gray-700 dark:text-slate-300 mt-1">{{ item.note }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <PdfQrPlacerModal
      :show="showQrPlacerModal"
      :pdf-base64="placerPdfBase64"
      :verify-url="layananVerifyUrl"
      :signer="auth.currentUser || {}"
      :is-submitting="isProcessing"
      :file-prefix="req?.nomorSurat || req?.trackingCode || 'Layanan'"
      @close="showQrPlacerModal = false"
      @download-plain="downloadPlainLayananPdf"
      @confirm="handleLayananQrConfirm"
    />
  </div>
</template>
