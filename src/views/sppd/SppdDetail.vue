<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSppdStore } from '../../stores/sppd.js'
import { useAuthStore } from '../../stores/auth.js'
import { SPPD_ZONES, SPPD_MATRIX, formatRp } from '../../data/sppdData.js'
import {
  exportSppdDocumentPdf,
  exportSppdCalculationPdf,
  exportSppdCalculationExcel,
  terbilangRupiah,
  normalizeTravelers,
} from '../../composables/useSppdExport.js'
import DocumentKop from '../../components/common/DocumentKop.vue'

const props = defineProps({
  id: { type: String, required: true }
})

const router = useRouter()
const sppdStore = useSppdStore()
const auth = useAuthStore()

const sppd = computed(() => sppdStore.sppdList.find(s => s.id === props.id))
const calc = computed(() => sppd.value ? sppdStore.getCalc(sppd.value) : null)
const travelerBreakdown = computed(() => sppd.value ? normalizeTravelers(sppd.value) : [])
const isExporting = ref(false)
const exportNotice = ref('')
const exportError = ref('')
let noticeTimer = null

onMounted(() => {
  if (!sppdStore.sppdList.length) {
    sppdStore.fetchSPPDs()
  }
})

function setNotice(msg) {
  exportError.value = ''
  exportNotice.value = msg
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { exportNotice.value = '' }, 5000)
}

function handleExportError(label, err) {
  console.error(label, err)
  exportNotice.value = ''
  exportError.value = `Gagal mengekspor ${label}: ${err?.message || err}`
}

async function handleDownloadSppdPdf() {
  if (!sppd.value || !calc.value) return
  isExporting.value = true
  try {
    await exportSppdDocumentPdf(sppd.value, calc.value)
    setNotice('File PDF SPPD berhasil disiapkan dan diunduh.')
  } catch (err) {
    handleExportError('SPPD PDF', err)
  } finally {
    isExporting.value = false
  }
}

function handleDownloadCalcExcel() {
  if (!sppd.value || !calc.value) return
  try {
    exportSppdCalculationExcel(sppd.value, calc.value)
    setNotice('File Perhitungan Biaya (.xlsx) berhasil disiapkan dan diunduh.')
  } catch (err) {
    handleExportError('Perhitungan Excel (.xlsx)', err)
  }
}

async function handleDownloadCalcPdf() {
  if (!sppd.value || !calc.value) return
  isExporting.value = true
  try {
    await exportSppdCalculationPdf(sppd.value, calc.value)
    setNotice('File Perhitungan Biaya (PDF) berhasil disiapkan dan diunduh.')
  } catch (err) {
    handleExportError('Perhitungan PDF', err)
  } finally {
    isExporting.value = false
  }
}

async function handleDownloadBoth() {
  if (!sppd.value || !calc.value) return
  isExporting.value = true
  try {
    await exportSppdDocumentPdf(sppd.value, calc.value)
    await new Promise(resolve => setTimeout(resolve, 250))
    exportSppdCalculationExcel(sppd.value, calc.value)
    setNotice('2 file diunduh: SPPD (.pdf) dan Perhitungan (.xlsx). Jika browser memblokir unduhan kedua, klik tombol Perhitungan (.xlsx).')
  } catch (err) {
    handleExportError('2 File SPPD & Excel', err)
  } finally {
    isExporting.value = false
  }
}

const canApprove = computed(() => {
  return auth.isAdmin || auth.currentUser?.role === 'admin' || auth.currentUser?.sppdRole === 'rektor'
})

async function approveSppd() {
  if (confirm('Setujui pengajuan SPPD ini?')) {
    await sppdStore.saveSppd({ ...sppd.value, status: 'approved' }, auth.currentUser)
  }
}

async function rejectSppd() {
  if (confirm('Tolak pengajuan SPPD ini?')) {
    await sppdStore.saveSppd({ ...sppd.value, status: 'rejected' }, auth.currentUser)
  }
}

function getZoneLabel(zoneId) {
  return SPPD_ZONES.find(z => z.id === zoneId)?.label ?? zoneId
}

function handlePrint() {
  window.print()
}

// Logic Penandatangan (Pejabat yang berwenang memberi perintah)
const pejabatBerwenang = computed(() => {
  // Rule: Kalau yang berangkat adalah Rektor (sppdRole == 'rektor'), yang tanda tangan Wakil Rektor II
  if (sppd.value?.sppdRole === 'rektor') {
    return {
      nama: 'Adieb Mursyada, SP., MM',
      jabatan: 'Wakil Rektor II',
      nik: '7 1 0422 020379'
    }
  } else {
    // Kalau yang berangkat BUKAN Rektor, maka yang tanda tangan adalah Rektor
    return {
      nama: 'Abdul Hamid, S.Kom., M.M., M.Kom.',
      jabatan: 'Rektor',
      nik: '711018210693'
    }
  }
})
</script>

<template>
  <div class="space-y-5 max-w-4xl mx-auto print:max-w-none print:w-full print:m-0 print:space-y-0">
    <!-- Header / Actions (No Print) -->
    <div class="flex flex-wrap items-center gap-3 print:hidden">
      <button class="btn-secondary btn-sm" @click="router.back()">Kembali</button>
      <div class="flex-1 min-w-[160px] flex flex-wrap items-center gap-2">
        <div>
          <h1 class="text-xl font-bold text-gray-900">Detail SPPD</h1>
          <p class="text-xs sm:text-sm text-gray-500 mt-0.5 font-mono">{{ sppd?.nomorSurat ?? props.id }}</p>
        </div>
        <span v-if="sppd" :class="[
          'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border',
          sppd.status === 'approved' ? 'bg-green-50 text-green-800 border-green-300' :
          sppd.status === 'rejected' ? 'bg-red-50 text-red-800 border-red-300' :
                                       'bg-gray-100 text-gray-700 border-gray-300',
        ]">
          {{ sppd.status === 'approved' ? 'Disetujui' : sppd.status === 'rejected' ? 'Ditolak' : 'Draft' }}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2" v-if="sppd">
        <button v-if="sppd.status === 'draft' && canApprove" class="btn-danger btn-sm" @click="rejectSppd">Tolak</button>
        <button v-if="sppd.status === 'draft' && canApprove" class="btn-primary bg-green-600 hover:bg-green-700 border-none btn-sm" @click="approveSppd">Setujui</button>
        <button type="button" class="btn-primary bg-emerald-600 hover:bg-emerald-700 border-none btn-sm text-xs" :disabled="isExporting" @click="handleDownloadBoth">
          {{ isExporting ? 'Menyiapkan File...' : 'Unduh 2 File (SPPD PDF + Excel)' }}
        </button>
        <button type="button" class="btn-secondary btn-sm text-xs" :disabled="isExporting" @click="handleDownloadSppdPdf">
          SPPD (PDF)
        </button>
        <button type="button" class="btn-secondary btn-sm text-xs" :disabled="isExporting" @click="handleDownloadCalcExcel">
          Perhitungan (.xlsx)
        </button>
        <button type="button" class="btn-secondary btn-sm text-xs" :disabled="isExporting" @click="handleDownloadCalcPdf">
          Perhitungan (PDF)
        </button>
        <button class="btn-primary btn-sm text-xs" @click="handlePrint">Cetak</button>
      </div>
    </div>

    <div v-if="exportError" class="print:hidden rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between gap-2">
      <span>{{ exportError }}</span>
      <button type="button" class="font-bold hover:underline shrink-0" @click="exportError = ''">Tutup</button>
    </div>
    <div v-else-if="exportNotice" class="print:hidden rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 flex items-center justify-between gap-2">
      <span>{{ exportNotice }}</span>
      <button type="button" class="font-bold hover:underline shrink-0" @click="exportNotice = ''">Tutup</button>
    </div>

    <div v-if="sppd && calc" class="card paper-sheet print:shadow-none print:border-0 bg-white overflow-x-auto">
      <!-- KOP Surat -->
      <DocumentKop :unit-id="sppd.unitId" :is-internal="false" />

      <!-- Title -->
      <div class="text-center mt-6 mb-8 font-serif">
        <h2 class="text-lg font-bold text-gray-900 underline underline-offset-4 tracking-wide uppercase">
          SURAT PERINTAH PERJALANAN DINAS (SPPD)
        </h2>
        <p class="text-sm mt-1 font-bold">Nomor : {{ sppd.nomorSurat }}</p>
      </div>

      <!-- Content Table (Matches Image Format) -->
      <div class="border-2 border-black font-serif">
        <table class="w-full text-sm text-left align-top">
          <tbody>
            <!-- 1. Pejabat Berwenang -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">1.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Pejabat berwenang yang memberi perintah</td>
              <td class="p-2">
                <table class="w-full">
                  <tr><td class="w-20">Nama</td><td class="w-2">:</td><td>{{ pejabatBerwenang.nama }}</td></tr>
                  <tr><td>Jabatan</td><td>:</td><td>{{ pejabatBerwenang.jabatan }}</td></tr>
                  <tr><td>NIK/NIP</td><td>:</td><td>{{ pejabatBerwenang.nik }}</td></tr>
                </table>
              </td>
            </tr>

            <!-- 2. Pegawai yang diperintahkan -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">2.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Pegawai yang diperintahkan</td>
              <td class="p-2">
                  <table class="w-full">
                    <tr><td class="w-20 font-bold">Nama</td><td class="w-2">:</td><td class="font-bold">{{ sppd.travelers?.[0]?.nama || sppd.nama }}</td></tr>
                    <tr><td>Jabatan</td><td>:</td><td>{{ sppd.travelers?.[0]?.jabatan || sppd.jabatan }}</td></tr>
                    <tr><td>NIK/NIP</td><td>:</td><td>{{ sppd.travelers?.[0]?.nip || sppd.nip || '-' }}</td></tr>
                  </table>
                </td>
              </tr>

              <tr v-if="sppd.travelers && sppd.travelers.length > 1" class="border-b border-black">
                <td class="w-8 border-r border-black p-2 text-center align-top"></td>
                <td class="w-1/3 border-r border-black p-2 align-top">Pengikut</td>
                <td class="p-2">
                  <div v-for="(p, i) in sppd.travelers.slice(1)" :key="i" class="mb-2">
                    <table class="w-full">
                      <tr><td class="w-20 font-bold">{{ i+1 }}. Nama</td><td class="w-2">:</td><td class="font-bold">{{ p.nama }}</td></tr>
                      <tr><td class="w-20">Jabatan</td><td class="w-2">:</td><td>{{ p.jabatan }}</td></tr>
                      <tr><td class="w-20">NIK/NIP</td><td class="w-2">:</td><td>{{ p.nip }}</td></tr>
                    </table>
                  </div>
                </td>
              </tr>

              <!-- 3. Maksud Perjalanan Dinas -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">3.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Maksud Perjalanan Dinas</td>
              <td class="p-2 font-bold font-italic">"{{ sppd.keperluan }}"</td>
            </tr>

            <!-- 4. Alat angkutan yang dipergunakan -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">4.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Alat angkutan yang dipergunakan</td>
              <td class="p-2">{{ calc.transportMode === 'operasional' ? 'Transportasi Kampus' : 'Transportasi Umum / Pribadi' }}</td>
            </tr>

            <!-- 5. Tempat berangkat & tujuan -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">5.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">
                a. Tempat berangkat<br/>
                b. Tempat tujuan<br/>
                c. Waktu Berangkat
              </td>
              <td class="p-2">
                a. Kampus Universitas Sapta Mandiri<br/>
                b. {{ sppd.tujuan }} ({{ getZoneLabel(sppd.zoneId) }})<br/>
                c. - 
              </td>
            </tr>

            <!-- 6. Lama perjalanan -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">6.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">
                a. Lama perjalanan dinas<br/>
                b. Tanggal berangkat<br/>
                c. Tanggal kembali
              </td>
              <td class="p-2">
                a. {{ sppd.jumlahHari }} Hari<br/>
                b. {{ new Date(sppd.tanggalBerangkat).toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) }}<br/>
                c. {{ new Date(sppd.tanggalKembali).toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) }}
              </td>
            </tr>

            <!-- 7. Biaya -->
            <tr class="border-b border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">7.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Biaya</td>
              <td class="p-2">Anggaran Universitas Sapta Mandiri</td>
            </tr>

            <!-- 8. Keterangan -->
            <tr class="border-black">
              <td class="w-8 border-r border-black p-2 text-center align-top">8.</td>
              <td class="w-1/3 border-r border-black p-2 align-top">Keterangan lain-lain</td>
              <td class="p-2"></td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- TTD Block -->
      <div class="mt-8 flex justify-end font-serif text-sm">
        <div class="w-72 text-left">
          <table class="w-full mb-6">
            <tr>
              <td class="w-24">Dikeluarkan di</td>
              <td>: Balangan</td>
            </tr>
            <tr>
              <td>Pada Tanggal</td>
              <td>: {{ new Date(sppd.createdAt || Date.now()).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) }}</td>
            </tr>
          </table>
          
          <p class="mb-20">{{ pejabatBerwenang.jabatan }},</p>
          
          <p class="font-bold underline underline-offset-4">{{ pejabatBerwenang.nama }}</p>
          <p>NIK. {{ pejabatBerwenang.nik }}</p>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- HALAMAN 2: CATATAN KEDATANGAN & KEBERANGKATAN  -->
      <!-- ============================================== -->
      <div class="break-before-page mt-8 pt-8">
        <!-- KOP Surat Halaman 2 -->
        <DocumentKop :unit-id="sppd.unitId" :is-internal="false" />

        <!-- Tabel Halaman 2 -->
        <div class="border-2 border-black font-serif mt-6">
          <table class="w-full text-sm text-left align-top table-fixed">
            <tbody>
              <!-- Baris 1 -->
              <tr class="border-b border-black h-40">
                <td class="w-1/2 border-r border-black p-3 align-top"></td>
                <td class="w-1/2 p-3 align-top relative">
                  <p>Berangkat dari (Universitas Sapta Mandiri)</p>
                  <p>Pada Tanggal :</p>
                  <p>Tujuan &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:</p>
                  <div class="absolute bottom-4 left-3 right-8 border-b border-black"></div>
                </td>
              </tr>
              <!-- Baris 2 -->
              <tr class="border-b border-black h-40">
                <td class="w-1/2 border-r border-black p-3 align-top relative">
                  <p>1. Tiba di tempat :</p>
                  <p>&nbsp;&nbsp;&nbsp;Pada Tanggal &nbsp;&nbsp;:</p>
                  <div class="absolute bottom-4 left-3 right-8 border-b border-black"></div>
                </td>
                <td class="w-1/2 p-3 align-top relative">
                  <p>Berangkat dari (........................................)</p>
                  <p>Pada Tanggal :</p>
                  <p>Tujuan &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:</p>
                  <div class="absolute bottom-4 left-3 right-8 border-b border-black"></div>
                </td>
              </tr>
              <!-- Baris 3 -->
              <tr class="border-b border-black h-40">
                <td class="w-1/2 border-r border-black p-3 align-top relative">
                  <p>2. Tiba di tempat :</p>
                  <p>&nbsp;&nbsp;&nbsp;Pada Tanggal &nbsp;&nbsp;:</p>
                  <div class="absolute bottom-4 left-3 right-8 border-b border-black"></div>
                </td>
                <td class="w-1/2 p-3 align-top relative">
                  <p>Berangkat dari (........................................)</p>
                  <p>Pada Tanggal :</p>
                  <p>Tujuan &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:</p>
                  <div class="absolute bottom-4 left-3 right-8 border-b border-black"></div>
                </td>
              </tr>
              <!-- Baris 4 (Tanda tangan pimpinan) -->
              <tr class="border-black">
                <td class="w-1/2 border-r border-black p-3 align-top"></td>
                <td class="w-1/2 p-3 align-top">
                  <p>Tiba di Tempat :</p>
                  <p>Pada Tanggal :</p>
                  <p class="text-center mt-6">{{ pejabatBerwenang.jabatan }},</p>
                  <p class="text-center mt-20 font-bold underline underline-offset-4">{{ pejabatBerwenang.nama }}</p>
                  <p class="text-center">NIK. {{ pejabatBerwenang.nik }}</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Catatan -->
        <div class="mt-4 font-serif text-[11px] leading-tight">
          <p>CATATAN :</p>
          <ul class="list-none pl-4 mt-1 space-y-1">
            <li class="relative before:content-['-'] before:absolute before:-left-3">SEMUA BIAYA YANG MENYIMPANG DARI PERINTAH PERJALANAN DINAS MENJADI TANGGUNGAN YANG BERSANGKUTAN</li>
            <li class="relative before:content-['-'] before:absolute before:-left-3">UNIT PENERIMA TIDAK BOLEH MENERIMA PERSEKOT UNTUK PEGAWAI YANG SEDANG MELAKUKAN PERJALANAN DINAS KECUALI SEIJIN UNIT PENGIRIM</li>
            <li class="relative before:content-['-'] before:absolute before:-left-3">SPPD INI SUDAH HARUS DISERAHKAN KEMBALI SELAMBAT-LAMBATNYA 2 (DUA) MINGGU SETELAH KEMBALI DI TEMPAT</li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Kartu Rincian Perhitungan Biaya SPPD (Terpisah untuk Export PDF / Excel) -->
    <div v-if="sppd && calc" class="card print:hidden space-y-4 border-t-4 border-t-emerald-600">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 dark:border-slate-800 pb-3">
        <div>
          <h2 class="text-base font-bold text-gray-900 dark:text-white">
            Rincian Perhitungan Biaya SPPD (File Lampiran Keuangan)
          </h2>
          <p class="text-xs text-gray-500 dark:text-slate-400">
            Zona: {{ getZoneLabel(sppd.zoneId) }} &bull; {{ SPPD_MATRIX[sppd.zoneId]?.notes || '-' }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary btn-sm text-xs" :disabled="isExporting" @click="handleDownloadCalcExcel">
            Export Perhitungan Excel (.xlsx)
          </button>
          <button type="button" class="btn-primary btn-sm text-xs" :disabled="isExporting" @click="handleDownloadCalcPdf">
            Export Perhitungan PDF
          </button>
        </div>
      </div>

      <!-- Tabel Uang Harian Per Pelaksana -->
      <div class="overflow-x-auto">
        <table class="w-full text-sm border border-gray-200 dark:border-slate-700 rounded-lg overflow-hidden">
          <thead class="bg-gray-50 dark:bg-slate-800 text-xs text-gray-700 dark:text-slate-300">
            <tr>
              <th class="p-2.5 text-left">No</th>
              <th class="p-2.5 text-left">Nama Pelaksana</th>
              <th class="p-2.5 text-left">Kategori Jabatan</th>
              <th class="p-2.5 text-right">Uang Harian / Hari</th>
              <th class="p-2.5 text-center">Hari</th>
              <th class="p-2.5 text-right">Subtotal Uang Harian</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-slate-800">
            <tr v-for="(t, idx) in travelerBreakdown" :key="idx">
              <td class="p-2.5 text-xs text-gray-500">{{ idx + 1 }}</td>
              <td class="p-2.5">
                <p class="font-semibold text-gray-900 dark:text-white">{{ t.nama }}</p>
                <p class="text-[11px] text-gray-500">{{ t.jabatan }} &bull; {{ t.nip }}</p>
              </td>
              <td class="p-2.5 text-xs text-gray-700 dark:text-slate-300">{{ t.roleLabel }}</td>
              <td class="p-2.5 text-right font-mono text-xs">{{ formatRp(t.uangHarianSatuan) }}</td>
              <td class="p-2.5 text-center text-xs">{{ t.jumlahHari }}</td>
              <td class="p-2.5 text-right font-semibold font-mono">{{ formatRp(t.subtotalUangHarian) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Rekapitulasi Pagu -->
      <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-gray-50 dark:bg-slate-800/70 p-4 rounded-xl border border-gray-200 dark:border-slate-700">
        <div>
          <p class="text-xs text-gray-500 dark:text-slate-400">Total Uang Harian</p>
          <p class="text-sm font-bold text-gray-900 dark:text-white font-mono">{{ formatRp(calc.totalUangHarian) }}</p>
        </div>
        <div>
          <p class="text-xs text-gray-500 dark:text-slate-400">Biaya Transportasi</p>
          <p class="text-sm font-bold text-gray-900 dark:text-white font-mono">{{ formatRp(calc.biayaTransport) }}</p>
        </div>
        <div>
          <p class="text-xs text-gray-500 dark:text-slate-400">Biaya Penginapan</p>
          <p class="text-sm font-bold text-gray-900 dark:text-white font-mono">{{ formatRp(calc.biayaPenginapan) }}</p>
        </div>
        <div>
          <p class="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">Total Biaya / Pagu SPPD</p>
          <p class="text-base font-extrabold text-emerald-700 dark:text-emerald-400 font-mono">{{ formatRp(calc.totalPagu) }}</p>
        </div>
        <div class="sm:col-span-4 text-xs text-gray-700 dark:text-slate-300 border-t border-gray-200 dark:border-slate-700 pt-2">
          <strong>Terbilang:</strong> <em>{{ terbilangRupiah(calc.totalPagu) }}</em>
        </div>
      </div>
    </div>

    <!-- 404 Error -->
    <div v-else class="card text-center py-12 text-gray-400">
      SPPD tidak ditemukan.
      <RouterLink to="/sppd" class="block mt-2 text-primary-700 hover:underline text-sm">Kembali ke daftar SPPD</RouterLink>
    </div>
  </div>
</template>
