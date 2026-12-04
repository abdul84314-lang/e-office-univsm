<script setup>
import { ref, computed } from 'vue'
import { RouterLink } from 'vue-router'
import { gasPost } from '../../api/gasClient.js'
import { getAllUnits } from '../../data/orgData.js'
import { JENIS_PERMOHONAN_OPTIONS } from '../../stores/layananSurat.js'
import { validatePdfFile } from '../../utils/security.js'
import { buildWaLink } from '../../composables/useNotification.js'
import { usePlatform } from '../../composables/usePlatform.js'

const platform = usePlatform()
const allUnits = getAllUnits()

const form = ref({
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
  lampiranFileName: '',
  lampiranBase64: null,
})

const isSubmitting = ref(false)
const submitError = ref('')
const submitSuccess = ref(null)
const copied = ref(false)

const selectedJenis = computed(() =>
  JENIS_PERMOHONAN_OPTIONS.find(j => j.label === form.value.jenisSurat)
)

function handleJenisChange() {
  if (selectedJenis.value) {
    form.value.kodeSurat = selectedJenis.value.kodeSurat
    if (selectedJenis.value.label.includes('Jafung')) {
      form.value.butuhTelaah = true
      form.value.penelaahLabel = 'Senat Universitas'
    }
  }
}

async function handleFileUpload(e) {
  const file = e.target.files[0]
  if (!file) {
    form.value.lampiranFileName = ''
    form.value.lampiranBase64 = null
    return
  }
  const check = await validatePdfFile(file)
  if (!check.valid) {
    alert(check.error)
    e.target.value = ''
    return
  }
  form.value.lampiranFileName = file.name
  const reader = new FileReader()
  reader.onload = (ev) => {
    form.value.lampiranBase64 = String(ev.target.result || '').split(',')[1] || null
  }
  reader.readAsDataURL(file)
}

const trackingUrl = computed(() => {
  if (!submitSuccess.value) return ''
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/tracking/${encodeURIComponent(submitSuccess.value.trackingCode)}?t=${encodeURIComponent(submitSuccess.value.trackingToken)}`
})

const waSelfSaveUrl = computed(() => {
  if (!submitSuccess.value) return '#'
  const text = `*KODE TRACKING PERMOHONAN SURAT UNIVSM*\nKode: ${submitSuccess.value.trackingCode}\nPerihal: ${submitSuccess.value.record?.perihal || ''}\nLink Lacak & Unduh:\n${trackingUrl.value}`
  return buildWaLink(form.value.pemohonWa, text)
})

async function handleSubmit() {
  submitError.value = ''
  const resolvedUnit = form.value.pemohonUnit === '__custom__'
    ? form.value.pemohonUnitCustom.trim()
    : form.value.pemohonUnit.trim()
  const resolvedJenis = form.value.jenisSurat === 'Lainnya (Manual)'
    ? (form.value.jenisSuratCustom.trim() || 'Surat Permohonan Lainnya')
    : form.value.jenisSurat

  if (!resolvedUnit) {
    submitError.value = 'Unit Kerja / Prodi wajib dipilih atau diisi.'
    return
  }

  isSubmitting.value = true
  try {
    const res = await gasPost('public_submit_layanan', {
      pemohonKategori: form.value.pemohonKategori,
      pemohonNama: form.value.pemohonNama,
      pemohonNik: form.value.pemohonNik,
      pemohonNuptk: form.value.pemohonKategori === 'Dosen' ? form.value.pemohonNuptk : '',
      pemohonUnit: resolvedUnit,
      pemohonEmail: form.value.pemohonEmail,
      pemohonWa: form.value.pemohonWa,
      jenisSurat: resolvedJenis,
      kodeSurat: form.value.kodeSurat,
      perihal: form.value.perihal,
      keperluan: form.value.keperluan,
      tanggalDibutuhkan: form.value.tanggalDibutuhkan,
      butuhTelaah: form.value.butuhTelaah,
      penelaahLabel: form.value.penelaahLabel,
      lampiranFileName: form.value.lampiranFileName,
      lampiranBase64: form.value.lampiranBase64,
      appBaseUrl: typeof window !== 'undefined' ? window.location.origin : '',
    })

    if (res && res.success) {
      submitSuccess.value = res
    } else {
      submitError.value = res?.error || res?.message || 'Gagal mengirim permohonan surat.'
    }
  } catch (err) {
    submitError.value = 'Terjadi gangguan koneksi ke server E-Office.'
  } finally {
    isSubmitting.value = false
  }
}

async function copyTrackingLink() {
  if (!trackingUrl.value) return
  try {
    await navigator.clipboard.writeText(trackingUrl.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2500)
  } catch {}
}

function resetForm() {
  submitSuccess.value = null
  submitError.value = ''
  form.value.perihal = ''
  form.value.keperluan = ''
  form.value.lampiranFileName = ''
  form.value.lampiranBase64 = null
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
            <p class="font-bold text-sm leading-tight">Layanan Permohonan Surat Rektor</p>
            <p class="text-xs text-primary-200 dark:text-slate-400">Universitas Sapta Mandiri &bull; Pengajuan Tanpa Login</p>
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
          <RouterLink to="/tracking" class="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors">
            Lacak Status Surat
          </RouterLink>
          <RouterLink to="/login" class="px-3 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-primary-950 text-xs font-bold transition-colors">
            Masuk E-Office
          </RouterLink>
        </div>
      </div>

      <!-- Success State -->
      <div v-if="submitSuccess" class="card space-y-5 border-t-4 border-t-emerald-500">
        <div class="flex items-start gap-3">
          <div class="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <h1 class="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">Permohonan Berhasil Dikirim!</h1>
            <p class="text-sm text-gray-600 dark:text-slate-300 mt-0.5">
              Permohonan Anda telah masuk ke antrean Sekretariat Rektorat. Konfirmasi juga dikirim ke Email &amp; WhatsApp Anda (bila gateway aktif).
            </p>
          </div>
        </div>

        <div class="p-4 rounded-xl bg-primary-50 dark:bg-slate-800/80 border border-primary-200 dark:border-slate-700 text-center space-y-2">
          <p class="text-xs uppercase tracking-wider font-semibold text-primary-700 dark:text-gold-400">Kode Tracking Anda</p>
          <p class="text-2xl sm:text-3xl font-extrabold font-mono text-primary-900 dark:text-white tracking-wider">
            {{ submitSuccess.trackingCode }}
          </p>
          <p class="text-xs text-gray-500 dark:text-slate-400">
            Simpan kode ini atau tautan di bawah untuk memantau progres hingga mengunduh file PDF surat selesai.
          </p>
        </div>

        <div class="space-y-2">
          <label class="form-label">Tautan Tracking Pribadi (1-Klik Langsung Lacak &amp; Unduh)</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input :value="trackingUrl" type="text" readonly class="form-input font-mono text-xs bg-gray-50 dark:bg-slate-900" />
            <button type="button" class="btn-secondary shrink-0" @click="copyTrackingLink">
              {{ copied ? 'Tersalin!' : 'Salin Tautan' }}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-2">
          <RouterLink
            :to="{ path: `/tracking/${submitSuccess.trackingCode}`, query: { t: submitSuccess.trackingToken } }"
            class="btn-primary"
          >
            Buka Halaman Tracking Sekarang
          </RouterLink>
          <a :href="waSelfSaveUrl" target="_blank" rel="noopener noreferrer" class="btn-secondary">
            Simpan Link ke WhatsApp
          </a>
          <button type="button" class="btn-secondary ml-auto" @click="resetForm">
            Ajukan Permohonan Lain
          </button>
        </div>
      </div>

      <!-- Form State -->
      <form v-else class="card space-y-5" @submit.prevent="handleSubmit">
        <div class="border-b border-gray-100 dark:border-slate-800 pb-4">
          <h1 class="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">
            Formulir Permohonan Surat (Tanda Tangan Rektor)
          </h1>
          <p class="text-xs sm:text-sm text-gray-500 dark:text-slate-400 mt-1">
            Ajukan permohonan pembuatan surat untuk ditandatangani Rektor. Sekretariat akan memproses surat, meneruskan telaah bila diperlukan, dan Anda dapat memantau status serta mengunduh PDF hasilnya lewat Kode Tracking.
          </p>
        </div>

        <div v-if="submitError" class="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
          {{ submitError }}
        </div>

        <!-- Identitas Pemohon -->
        <div class="space-y-4">
          <h2 class="text-sm font-bold text-primary-900 dark:text-gold-400 uppercase tracking-wide">
            A. Data Pemohon
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">Status Pemohon <span class="text-red-500">*</span></label>
              <select v-model="form.pemohonKategori" class="form-input">
                <option value="Dosen">Dosen</option>
                <option value="Karyawan / Tendik">Karyawan / Tendik</option>
                <option value="Pimpinan Unit / Prodi">Pimpinan Unit / Prodi</option>
              </select>
            </div>
            <div class="sm:col-span-2">
              <label class="form-label">Nama Lengkap &amp; Gelar <span class="text-red-500">*</span></label>
              <input v-model="form.pemohonNama" type="text" class="form-input" placeholder="Contoh: Dr. Ahmad Fauzi, M.Kom." required />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">NIK <span class="text-red-500">*</span></label>
              <input v-model="form.pemohonNik" type="text" class="form-input" placeholder="16 digit NIK / Nomor Induk Kepegawaian" required />
            </div>
            <div>
              <label class="form-label">
                NUPTK / NIDN
                <span class="text-xs font-normal text-gray-400">({{ form.pemohonKategori === 'Dosen' ? 'Opsional untuk Dosen' : 'Opsional' }})</span>
              </label>
              <input v-model="form.pemohonNuptk" type="text" class="form-input" placeholder="Kosongkan jika belum ada / karyawan" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">Unit Kerja / Program Studi <span class="text-red-500">*</span></label>
              <select v-model="form.pemohonUnit" class="form-input" required>
                <option value="" disabled>-- Pilih Unit Kerja / Prodi --</option>
                <option v-for="u in allUnits" :key="u.id" :value="u.label">{{ u.label }}</option>
                <option value="__custom__">+ Lainnya (Tulis Manual)</option>
              </select>
              <input
                v-if="form.pemohonUnit === '__custom__'"
                v-model="form.pemohonUnitCustom"
                type="text"
                class="form-input mt-2"
                placeholder="Tuliskan nama Unit Kerja / Fakultas / Prodi"
                required
              />
            </div>
            <div>
              <label class="form-label">Email Aktif <span class="text-red-500">*</span></label>
              <input v-model="form.pemohonEmail" type="email" class="form-input" placeholder="nama@univsm.ac.id / email aktif" required />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">Nomor WhatsApp Aktif <span class="text-red-500">*</span></label>
              <input v-model="form.pemohonWa" type="tel" class="form-input" placeholder="0812xxxxxxxx" required />
              <p class="text-[11px] text-gray-400 mt-1">Digunakan untuk notifikasi progres &amp; verifikasi unduh surat.</p>
            </div>
            <div>
              <label class="form-label">Target Tanggal Dibutuhkan <span class="text-xs font-normal text-gray-400">(Opsional)</span></label>
              <input v-model="form.tanggalDibutuhkan" type="date" class="form-input" />
            </div>
          </div>
        </div>

        <!-- Detail Permohonan Surat -->
        <div class="space-y-4 pt-2 border-t border-gray-100 dark:border-slate-800">
          <h2 class="text-sm font-bold text-primary-900 dark:text-gold-400 uppercase tracking-wide">
            B. Rincian Surat yang Diajukan
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">Jenis Surat <span class="text-red-500">*</span></label>
              <select v-model="form.jenisSurat" class="form-input" @change="handleJenisChange">
                <option v-for="j in JENIS_PERMOHONAN_OPTIONS" :key="j.label" :value="j.label">
                  {{ j.label }}
                </option>
              </select>
              <input
                v-if="form.jenisSurat === 'Lainnya (Manual)'"
                v-model="form.jenisSuratCustom"
                type="text"
                class="form-input mt-2"
                placeholder="Tuliskan jenis surat yang dibutuhkan"
                required
              />
            </div>
            <div>
              <label class="form-label">Perihal / Judul Surat <span class="text-red-500">*</span></label>
              <input
                v-model="form.perihal"
                type="text"
                class="form-input"
                placeholder="Contoh: Surat Pengantar Usulan Kenaikan Jafung Lektor"
                required
              />
            </div>
          </div>

          <div>
            <label class="form-label">Uraian Keperluan &amp; Data Isi Surat <span class="text-red-500">*</span></label>
            <textarea
              v-model="form.keperluan"
              rows="4"
              class="form-input"
              placeholder="Tuliskan tujuan surat, ditujukan kepada siapa/instansi mana, serta data penting yang perlu dicantumkan oleh Sekretariat (misal: jabatan asal ke jabatan tujuan, nama kegiatan, tanggal, tempat, dll.)."
              required
            ></textarea>
          </div>

          <div class="p-3.5 rounded-lg bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-2">
            <label class="flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-slate-200 cursor-pointer">
              <input v-model="form.butuhTelaah" type="checkbox" class="rounded border-gray-300 text-primary-800" />
              <span>Surat ini memerlukan telaah/pertimbangan Senat atau Pimpinan Unit sebelum ditandatangani Rektor</span>
            </label>
            <input
              v-if="form.butuhTelaah"
              v-model="form.penelaahLabel"
              type="text"
              class="form-input text-xs"
              placeholder="Contoh: Senat Universitas / Wakil Rektor I / Dekan"
            />
          </div>

          <div>
            <label class="form-label">Lampiran Berkas Pendukung (PDF, maks 10 MB — Opsional)</label>
            <input
              type="file"
              accept="application/pdf,.pdf"
              class="block w-full text-xs text-gray-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-primary-50 file:text-primary-800 hover:file:bg-primary-100"
              @change="handleFileUpload"
            />
            <p v-if="form.lampiranFileName" class="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
              File siap diunggah: {{ form.lampiranFileName }}
            </p>
          </div>
        </div>

        <div class="pt-3 border-t border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p class="text-xs text-gray-500 dark:text-slate-400">
            Privasi terlindungi: file &amp; detail surat hanya dapat dibuka lewat tautan token atau verifikasi 4 digit terakhir WA/NIK.
          </p>
          <button type="submit" class="btn-primary w-full sm:w-auto px-6 py-2.5" :disabled="isSubmitting">
            {{ isSubmitting ? 'Mengirim Permohonan...' : 'Kirim Permohonan Surat' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
