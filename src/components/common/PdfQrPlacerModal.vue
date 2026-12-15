<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import QRCode from 'qrcode'
import { stampPdfWithQrAtPosition, downloadBase64Pdf } from '../../composables/usePdfExport.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

const props = defineProps({
  show: { type: Boolean, default: false },
  pdfBase64: { type: String, default: '' },
  verifyUrl: { type: String, required: true },
  signer: { type: Object, default: () => ({}) },
  isSubmitting: { type: Boolean, default: false },
  filePrefix: { type: String, default: 'Surat_TTE' },
})

const emit = defineEmits(['close', 'confirm', 'download-plain'])

const canvasRef = ref(null)
const containerRef = ref(null)

const totalPages = ref(1)
const currentPageNum = ref(1)
const pdfWidthPt = ref(595.28)
const pdfHeightPt = ref(841.89)
const renderError = ref('')
const isRendering = ref(false)
const isStamping = ref(false)

// Visual placement state (top-left normalized 0..1 on the page)
const normX = ref(0.64)
const normY = ref(0.71)
const qrSizePt = ref(56)
const qrStyle = ref('qr_only')
const qrPreviewUrl = ref('')

let loadedPdfDoc = null
let activeRenderTask = null
let isDragging = false
let dragOffsetX = 0
let dragOffsetY = 0

async function buildQrPreview() {
  try {
    qrPreviewUrl.value = await QRCode.toDataURL(props.verifyUrl || 'https://univsm.ac.id', { width: 220, margin: 1 })
  } catch {
    qrPreviewUrl.value = ''
  }
}

async function loadPdfDocument() {
  renderError.value = ''
  if (!props.pdfBase64) return
  isRendering.value = true
  try {
    const rawBytes = Uint8Array.from(atob(props.pdfBase64), c => c.charCodeAt(0))
    const loadingTask = pdfjsLib.getDocument({ data: rawBytes })
    loadedPdfDoc = await loadingTask.promise
    totalPages.value = loadedPdfDoc.numPages || 1
    currentPageNum.value = totalPages.value // Default halaman terakhir (lokasi TTD)
    await nextTick()
    await renderSelectedPage()
  } catch (err) {
    console.warn('PDF.js preview fallback:', err)
    renderError.value = 'Pratinjau halaman PDF menggunakan kanvas standar A4 (posisi tetap akurat saat ditempel).'
    drawFallbackCanvas()
  } finally {
    isRendering.value = false
  }
}

function drawFallbackCanvas() {
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.width = 595
  canvas.height = 842
  pdfWidthPt.value = 595.28
  pdfHeightPt.value = 841.89
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#cbd5e1'
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40)
  ctx.fillStyle = '#64748b'
  ctx.font = '14px sans-serif'
  ctx.fillText('Pratinjau Kertas A4 — Geser QR ke area tanda tangan surat Anda', 48, 80)
}

async function renderSelectedPage() {
  if (!loadedPdfDoc || !canvasRef.value) return
  try {
    if (activeRenderTask) {
      try { activeRenderTask.cancel() } catch {}
    }
    const page = await loadedPdfDoc.getPage(currentPageNum.value)
    const baseViewport = page.getViewport({ scale: 1 })
    pdfWidthPt.value = baseViewport.width
    pdfHeightPt.value = baseViewport.height

    const scale = Math.min(1.5, 680 / baseViewport.width)
    const viewport = page.getViewport({ scale })
    const canvas = canvasRef.value
    canvas.width = viewport.width
    canvas.height = viewport.height
    const ctx = canvas.getContext('2d')
    activeRenderTask = page.render({ canvasContext: ctx, viewport })
    await activeRenderTask.promise
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException') {
      console.warn('Render page warning:', e)
    }
  }
}

watch(() => props.show, async (visible) => {
  if (visible) {
    await buildQrPreview()
    await nextTick()
    await loadPdfDocument()
  } else {
    loadedPdfDoc = null
  }
})

watch(currentPageNum, async () => {
  if (props.show && loadedPdfDoc) {
    await renderSelectedPage()
  }
})

onBeforeUnmount(() => {
  if (activeRenderTask) {
    try { activeRenderTask.cancel() } catch {}
  }
})

// Size percentage relative to PDF page
const qrWidthPct = computed(() => (qrSizePt.value / pdfWidthPt.value) * 100)
const qrHeightPct = computed(() => (qrSizePt.value / pdfHeightPt.value) * 100)

function clampPosition(nx, ny) {
  const maxW = Math.max(0.05, 1 - qrSizePt.value / pdfWidthPt.value)
  const maxH = Math.max(0.05, 1 - qrSizePt.value / pdfHeightPt.value)
  normX.value = Math.max(0, Math.min(maxW, nx))
  normY.value = Math.max(0, Math.min(maxH, ny))
}

function handleCanvasClick(e) {
  if (isDragging || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const clickNormX = (e.clientX - rect.left) / rect.width
  const clickNormY = (e.clientY - rect.top) / rect.height
  clampPosition(
    clickNormX - (qrSizePt.value / pdfWidthPt.value) / 2,
    clickNormY - (qrSizePt.value / pdfHeightPt.value) / 2
  )
}

function onPointerDownQr(e) {
  e.stopPropagation()
  if (!containerRef.value) return
  isDragging = true
  const rect = containerRef.value.getBoundingClientRect()
  const pointerNormX = (e.clientX - rect.left) / rect.width
  const pointerNormY = (e.clientY - rect.top) / rect.height
  dragOffsetX = pointerNormX - normX.value
  dragOffsetY = pointerNormY - normY.value
  window.addEventListener('pointermove', onPointerMoveQr)
  window.addEventListener('pointerup', onPointerUpQr)
}

function onPointerMoveQr(e) {
  if (!isDragging || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const pointerNormX = (e.clientX - rect.left) / rect.width
  const pointerNormY = (e.clientY - rect.top) / rect.height
  clampPosition(pointerNormX - dragOffsetX, pointerNormY - dragOffsetY)
}

function onPointerUpQr() {
  window.removeEventListener('pointermove', onPointerMoveQr)
  window.removeEventListener('pointerup', onPointerUpQr)
  setTimeout(() => { isDragging = false }, 50)
}

async function generateStampedBase64() {
  return await stampPdfWithQrAtPosition(
    props.pdfBase64,
    props.verifyUrl,
    props.signer,
    {
      pageIndex: currentPageNum.value - 1,
      normX: normX.value,
      normY: normY.value,
      qrSizePt: qrSizePt.value,
      style: qrStyle.value,
    }
  )
}

async function previewStampedDownload() {
  if (!props.pdfBase64) return
  isStamping.value = true
  try {
    const stamped = await generateStampedBase64()
    downloadBase64Pdf(stamped, `Preview_QR_${props.filePrefix}.pdf`)
  } catch (err) {
    alert('Gagal membuat pratinjau PDF: ' + err.message)
  } finally {
    isStamping.value = false
  }
}

async function confirmAndApply() {
  if (!props.pdfBase64) return
  isStamping.value = true
  try {
    const stampedBase64 = await generateStampedBase64()
    emit('confirm', {
      stampedBase64,
      pageIndex: currentPageNum.value - 1,
      normX: normX.value,
      normY: normY.value,
      qrSizePt: qrSizePt.value,
      style: qrStyle.value,
    })
  } catch (err) {
    alert('Gagal menempelkan barcode QR pada PDF: ' + err.message)
  } finally {
    isStamping.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div class="bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full max-w-5xl max-h-[95dvh] flex flex-col overflow-hidden">
        <!-- Modal Header -->
        <div class="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-gray-200 dark:border-slate-800 bg-primary-900 text-white">
          <div>
            <h3 class="font-bold text-sm sm:text-base">Atur Posisi Barcode TTE Secara Manual</h3>
            <p class="text-[11px] sm:text-xs text-primary-200">
              Klik atau seret kotak QR langsung di atas halaman surat agar pas di ruang kosong tanda tangan (tidak menimpa nama/NIK).
            </p>
          </div>
          <button type="button" class="text-white/80 hover:text-white text-xl font-bold px-2" @click="emit('close')">&times;</button>
        </div>

        <!-- Body: Canvas Left + Controls Right -->
        <div class="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 bg-gray-100 dark:bg-slate-950">
          <!-- PDF Canvas Stage -->
          <div class="lg:col-span-2 flex flex-col items-center">
            <div v-if="renderError" class="w-full mb-2 p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
              {{ renderError }}
            </div>

            <div
              ref="containerRef"
              class="relative inline-block shadow-lg border border-gray-300 bg-white select-none cursor-crosshair touch-none max-w-full"
              @click="handleCanvasClick"
            >
              <canvas ref="canvasRef" class="block max-w-full h-auto"></canvas>

              <!-- Draggable QR Overlay -->
              <div
                v-if="qrPreviewUrl"
                class="absolute border-2 border-dashed border-emerald-600 bg-white/95 rounded-sm shadow-md cursor-move flex items-center"
                :style="{
                  left: `${normX * 100}%`,
                  top: `${normY * 100}%`,
                  width: `${qrWidthPct}%`,
                  height: `${qrHeightPct}%`,
                }"
                title="Seret untuk memindahkan posisi barcode"
                @pointerdown="onPointerDownQr"
              >
                <img :src="qrPreviewUrl" alt="QR Preview" class="w-full h-full object-contain pointer-events-none" />
                <span class="absolute -top-5 left-0 bg-emerald-700 text-white text-[9px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap pointer-events-none">
                  Geser QR
                </span>
              </div>
            </div>
          </div>

          <!-- Controls Panel -->
          <div class="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-800 p-4 space-y-4 h-fit">
            <div>
              <label class="form-label text-xs">Halaman PDF Tujuan</label>
              <select v-model.number="currentPageNum" class="form-select text-xs">
                <option v-for="p in totalPages" :key="p" :value="p">
                  Halaman {{ p }} {{ p === totalPages ? '(Terakhir / Area TTD)' : '' }}
                </option>
              </select>
            </div>

            <div>
              <label class="form-label text-xs">Gaya Tampilan Barcode</label>
              <div class="space-y-2 mt-1">
                <label class="flex items-start gap-2 text-xs cursor-pointer p-2 rounded-lg border" :class="qrStyle === 'qr_only' ? 'border-primary-600 bg-primary-50/70 dark:bg-slate-800' : 'border-gray-200 dark:border-slate-700'">
                  <input v-model="qrStyle" type="radio" value="qr_only" class="mt-0.5" />
                  <div>
                    <span class="font-bold text-gray-900 dark:text-white">QR Code Saja (Rapi — Disarankan)</span>
                    <p class="text-[11px] text-gray-500 dark:text-slate-400">Hanya menempel gambar QR tanpa teks tambahan — pas untuk surat yang sudah tertera Nama &amp; NIK.</p>
                  </div>
                </label>
                <label class="flex items-start gap-2 text-xs cursor-pointer p-2 rounded-lg border" :class="qrStyle === 'qr_with_text' ? 'border-primary-600 bg-primary-50/70 dark:bg-slate-800' : 'border-gray-200 dark:border-slate-700'">
                  <input v-model="qrStyle" type="radio" value="qr_with_text" class="mt-0.5" />
                  <div>
                    <span class="font-bold text-gray-900 dark:text-white">QR Code + Teks Keterangan TTE</span>
                    <p class="text-[11px] text-gray-500 dark:text-slate-400">Menambahkan blok teks nama pejabat &amp; NIK di sebelah kanan QR.</p>
                  </div>
                </label>
              </div>
            </div>

            <div>
              <div class="flex justify-between text-xs mb-1">
                <label class="form-label m-0">Ukuran Barcode</label>
                <span class="font-mono font-bold text-primary-800 dark:text-gold-400">{{ qrSizePt }} pt</span>
              </div>
              <input v-model.number="qrSizePt" type="range" min="40" max="96" step="2" class="w-full" />
            </div>

            <div class="p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 text-[11px] text-gray-600 dark:text-slate-300 space-y-1">
              <p><strong>Koordinat:</strong> X {{ Math.round(normX * 100) }}% &bull; Y {{ Math.round(normY * 100) }}%</p>
              <p><strong>Tips:</strong> Klik tombol Pratinjau di bawah untuk mengecek hasil PDF sebelum disahkan permanen.</p>
            </div>

            <div class="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-800">
              <button
                type="button"
                class="btn-secondary btn-sm w-full text-xs"
                :disabled="isStamping || isRendering"
                @click="previewStampedDownload"
              >
                Unduh Pratinjau PDF Ber-QR
              </button>
              <button
                type="button"
                class="btn-secondary btn-sm w-full text-xs"
                @click="emit('download-plain')"
              >
                Unduh PDF Polos (Tanpa Barcode)
              </button>
              <button
                type="button"
                class="btn-primary w-full text-xs py-2.5"
                :disabled="isStamping || isSubmitting || isRendering"
                @click="confirmAndApply"
              >
                {{ isStamping || isSubmitting ? 'Menempel & Mengesahkan...' : 'Tempel Barcode di Posisi Ini & Sahkan Surat' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
