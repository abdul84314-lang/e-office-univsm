import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import * as XLSX from 'xlsx'
import { useKopSurat, ADDRESS_BLOCK } from './useKopSurat.js'
import { SPPD_ZONES, SPPD_MATRIX, getUangHarian, getPenginapanMax, formatRp } from '../data/sppdData.js'
import { JABATAN_ROLES } from '../data/orgData.js'

const SATUAN_BILANGAN = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas']

function terbilangInt(n) {
  const num = Math.floor(Math.abs(Number(n) || 0))
  if (num === 0) return ''
  if (num < 12) return SATUAN_BILANGAN[num]
  if (num < 20) return `${terbilangInt(num - 10)} Belas`
  if (num < 100) return `${terbilangInt(Math.floor(num / 10))} Puluh ${terbilangInt(num % 10)}`.trim()
  if (num < 200) return `Seratus ${terbilangInt(num - 100)}`.trim()
  if (num < 1000) return `${terbilangInt(Math.floor(num / 100))} Ratus ${terbilangInt(num % 100)}`.trim()
  if (num < 2000) return `Seribu ${terbilangInt(num - 1000)}`.trim()
  if (num < 1_000_000) return `${terbilangInt(Math.floor(num / 1000))} Ribu ${terbilangInt(num % 1000)}`.trim()
  if (num < 1_000_000_000) return `${terbilangInt(Math.floor(num / 1_000_000))} Juta ${terbilangInt(num % 1_000_000)}`.trim()
  return `${terbilangInt(Math.floor(num / 1_000_000_000))} Miliar ${terbilangInt(num % 1_000_000_000)}`.trim()
}

export function terbilangRupiah(amount) {
  const num = Math.floor(Math.abs(Number(amount) || 0))
  if (num === 0) return 'Nol Rupiah'
  return `${terbilangInt(num).replace(/\s+/g, ' ').trim()} Rupiah`
}

export function getPejabatBerwenang(sppd) {
  if (sppd?.sppdRole === 'rektor') {
    return {
      nama: 'Adieb Mursyada, SP., MM',
      jabatan: 'Wakil Rektor II',
      nik: '7 1 0422 020379',
    }
  }
  return {
    nama: 'Abdul Hamid, S.Kom., M.M., M.Kom.',
    jabatan: 'Rektor',
    nik: '711018210693',
  }
}

export function normalizeTravelers(sppd) {
  const rawList = (Array.isArray(sppd?.travelers) && sppd.travelers.length > 0)
    ? sppd.travelers
    : [{
        nama: sppd?.nama || '-',
        nip: sppd?.nip || '-',
        jabatan: sppd?.jabatan || '-',
        sppdRole: sppd?.sppdRole || 'staf',
      }]

  const hari = Math.max(1, Number(sppd?.jumlahHari) || 1)
  return rawList.map((t) => {
    const roleKey = t.sppdRole || sppd?.sppdRole || 'staf'
    const roleLabel = JABATAN_ROLES.find(r => r.sppdKey === roleKey)?.label || roleKey
    const uh = getUangHarian(sppd?.zoneId, roleKey)
    return {
      nama: t.nama || '-',
      nip: t.nip || '-',
      jabatan: t.jabatan || '-',
      sppdRole: roleKey,
      roleLabel,
      uangHarianSatuan: uh,
      jumlahHari: hari,
      subtotalUangHarian: uh * hari,
    }
  })
}

function getZoneLabel(zoneId) {
  return SPPD_ZONES.find(z => z.id === zoneId)?.label ?? (zoneId || '-')
}

function formatLongDate(dateStr) {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return String(dateStr)
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
}

function formatShortDate(dateStr) {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return String(dateStr)
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
}

function cleanAscii(txt) {
  return String(txt ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function resolveKop(unitId) {
  try {
    return useKopSurat(unitId || 'rektor')
  } catch {
    return {
      yayasan: 'YAYASAN SAPTA BAKTI PENDIDIKAN',
      univName: 'UNIVERSITAS SAPTA MANDIRI',
      lembagaLine: null,
      fakultasLine: null,
      prodiLine: null,
      sk: 'SK Pendirian No. 661 / E/O/2024',
      address: ADDRESS_BLOCK,
    }
  }
}

function wrapTextLines(text, font, fontSize, maxWidth) {
  const rawParagraphs = String(text ?? '').split(/\r?\n/)
  const lines = []
  const safeMax = Math.max(12, maxWidth)
  for (const rawP of rawParagraphs) {
    const p = cleanAscii(rawP)
    if (!p.trim()) {
      lines.push('')
      continue
    }
    const words = p.trim().split(/\s+/)
    let line = ''
    for (const w of words) {
      if (font.widthOfTextAtSize(w, fontSize) > safeMax) {
        if (line) {
          lines.push(line)
          line = ''
        }
        let chunk = ''
        for (const ch of w) {
          const testChunk = chunk + ch
          if (font.widthOfTextAtSize(testChunk, fontSize) > safeMax && chunk) {
            lines.push(chunk)
            chunk = ch
          } else {
            chunk = testChunk
          }
        }
        line = chunk
        continue
      }
      const test = line ? `${line} ${w}` : w
      if (font.widthOfTextAtSize(test, fontSize) > safeMax && line) {
        lines.push(line)
        line = w
      } else {
        line = test
      }
    }
    if (line) lines.push(line)
  }
  return lines.length ? lines : ['-']
}

async function loadLogoPng(pdfDoc) {
  try {
    const resp = await fetch('/logo.png')
    if (!resp.ok) return null
    const bytes = await resp.arrayBuffer()
    return await pdfDoc.embedPng(bytes)
  } catch {
    return null
  }
}

function drawKopPdf(page, pdfDoc, kop, logoImg, fonts) {
  const pageWidth = page.getWidth()
  const pageHeight = page.getHeight()
  const marginX = 46
  let y = pageHeight - 36

  if (logoImg) {
    page.drawImage(logoImg, {
      x: marginX,
      y: pageHeight - 102,
      width: 68,
      height: 68,
    })
  }

  const centerX = pageWidth / 2 + 22
  const drawCentered = (txt, size, font) => {
    if (!txt) return
    const safe = cleanAscii(txt)
    const w = font.widthOfTextAtSize(safe, size)
    page.drawText(safe, { x: centerX - w / 2, y, size, font, color: rgb(0, 0, 0) })
    y -= size + 3.5
  }

  drawCentered(kop.yayasan || 'YAYASAN SAPTA BAKTI PENDIDIKAN', 9.5, fonts.times)
  drawCentered(kop.univName || 'UNIVERSITAS SAPTA MANDIRI', 14.5, fonts.timesBold)
  if (kop.lembagaLine) drawCentered(kop.lembagaLine, 10, fonts.timesBold)
  if (kop.fakultasLine) drawCentered(kop.fakultasLine, 10, fonts.timesBold)
  if (kop.prodiLine) drawCentered(kop.prodiLine, 10, fonts.timesBold)
  if (kop.sk) drawCentered(kop.sk, 9.5, fonts.timesBold)
  for (const addr of kop.address || []) {
    drawCentered(addr, 7.8, fonts.times)
  }

  y -= 2
  page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 2, color: rgb(0, 0, 0) })
  y -= 3
  page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 0.75, color: rgb(0, 0, 0) })
  return y - 16
}

function getSafeFileNo(sppd) {
  return String(sppd?.nomorSurat || sppd?.id || 'SPPD').replace(/[^a-zA-Z0-9_-]/g, '_')
}

// ============================================================================
// FILE 1: EXPORT DOKUMEN SPPD RESMI (PDF 2 HALAMAN)
// ============================================================================
export async function buildSppdDocumentPdfBytes(sppd, calc) {
  const pdfDoc = await PDFDocument.create()
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold)
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fonts = { times, timesBold, helvetica }

  const kop = resolveKop(sppd?.unitId || 'rektor')
  const logoImg = await loadLogoPng(pdfDoc)
  const pejabat = getPejabatBerwenang(sppd)
  const travelers = normalizeTravelers(sppd)
  const mainTraveler = travelers[0]

  const pageWidth = 595.28
  const pageHeight = 841.89
  const marginX = 46
  const tableWidth = pageWidth - marginX * 2

  // ── PAGE 1 ────────────────────────────────────────────────────────────────
  const p1 = pdfDoc.addPage([pageWidth, pageHeight])
  let y = drawKopPdf(p1, pdfDoc, kop, logoImg, fonts)

  const title1 = 'SURAT PERINTAH PERJALANAN DINAS (SPPD)'
  const t1W = timesBold.widthOfTextAtSize(title1, 12.5)
  p1.drawText(title1, { x: (pageWidth - t1W) / 2, y, size: 12.5, font: timesBold })
  p1.drawLine({
    start: { x: (pageWidth - t1W) / 2, y: y - 2 },
    end: { x: (pageWidth + t1W) / 2, y: y - 2 },
    thickness: 1,
    color: rgb(0, 0, 0),
  })
  y -= 15
  const noStr = cleanAscii(`Nomor : ${sppd?.nomorSurat || sppd?.id || '-'}`)
  const noW = timesBold.widthOfTextAtSize(noStr, 10.5)
  p1.drawText(noStr, { x: (pageWidth - noW) / 2, y, size: 10.5, font: timesBold })
  y -= 16

  const col1W = 24
  const col2W = 165
  const col3W = tableWidth - col1W - col2W
  const xCol1 = marginX
  const xCol2 = marginX + col1W
  const xCol3 = xCol2 + col2W

  const rowsData = [
    {
      no: '1.',
      label: ['Pejabat berwenang yang', 'memberi perintah'],
      valLines: [
        ...wrapTextLines(`Nama    : ${pejabat.nama}`, times, 9.5, col3W - 12),
        ...wrapTextLines(`Jabatan : ${pejabat.jabatan}`, times, 9.5, col3W - 12),
        ...wrapTextLines(`NIK/NIP : ${pejabat.nik}`, times, 9.5, col3W - 12),
      ],
    },
    {
      no: '2.',
      label: ['Pegawai yang diperintahkan'],
      valLines: [
        ...wrapTextLines(`Nama    : ${mainTraveler.nama}`, timesBold, 9.5, col3W - 12),
        ...wrapTextLines(`Jabatan : ${mainTraveler.jabatan}`, times, 9.5, col3W - 12),
        ...wrapTextLines(`NIK/NIP : ${mainTraveler.nip}`, times, 9.5, col3W - 12),
        ...(travelers.length > 1
          ? [
              'Pengikut:',
              ...travelers.slice(1).flatMap((t, i) =>
                wrapTextLines(`${i + 1}. ${t.nama} (${t.jabatan})`, times, 9.5, col3W - 12)
              ),
            ]
          : []),
      ],
    },
    {
      no: '3.',
      label: ['Maksud Perjalanan Dinas'],
      valLines: wrapTextLines(`"${sppd?.keperluan || sppd?.maksud || '-'}"`, timesBold, 9.5, col3W - 12),
      boldVal: true,
    },
    {
      no: '4.',
      label: ['Alat angkutan yang', 'dipergunakan'],
      valLines: [calc?.transportMode === 'operasional' ? 'Transportasi Kampus' : 'Transportasi Umum / Pribadi'],
    },
    {
      no: '5.',
      label: ['a. Tempat berangkat', 'b. Tempat tujuan', 'c. Waktu Berangkat'],
      valLines: wrapTextLines(
        `a. Kampus Universitas Sapta Mandiri\nb. ${sppd?.tujuan || '-'} (${getZoneLabel(sppd?.zoneId)})\nc. -`,
        times,
        9.5,
        col3W - 12
      ),
    },
    {
      no: '6.',
      label: ['a. Lama perjalanan dinas', 'b. Tanggal berangkat', 'c. Tanggal kembali'],
      valLines: [
        `a. ${sppd?.jumlahHari || 1} Hari`,
        `b. ${formatLongDate(sppd?.tanggalBerangkat)}`,
        `c. ${formatLongDate(sppd?.tanggalKembali)}`,
      ],
    },
    {
      no: '7.',
      label: ['Biaya'],
      valLines: ['Anggaran Universitas Sapta Mandiri'],
    },
    {
      no: '8.',
      label: ['Keterangan lain-lain'],
      valLines: [sppd?.status === 'approved' ? 'Status: Disetujui Pimpinan' : sppd?.status === 'rejected' ? 'Status: Ditolak' : 'Status: Draft'],
    },
  ]

  const tableTopY = y
  const lineH = 13
  for (const r of rowsData) {
    const maxLines = Math.max(r.label.length, r.valLines.length)
    const rowH = Math.max(24, maxLines * lineH + 10)
    const rowBottom = y - rowH

    p1.drawRectangle({
      x: marginX,
      y: rowBottom,
      width: tableWidth,
      height: rowH,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.9,
    })

    let textY = y - 13
    p1.drawText(r.no, { x: xCol1 + 6, y: textY, size: 9.5, font: times })
    r.label.forEach((l, i) => {
      p1.drawText(cleanAscii(l), { x: xCol2 + 6, y: textY - i * lineH, size: 9.5, font: times })
    })
    r.valLines.forEach((v, i) => {
      p1.drawText(cleanAscii(v), {
        x: xCol3 + 6,
        y: textY - i * lineH,
        size: 9.5,
        font: r.boldVal || (r.no === '2.' && i === 0) ? timesBold : times,
      })
    })
    y = rowBottom
  }

  // Vertical dividers on table
  p1.drawLine({ start: { x: xCol2, y: tableTopY }, end: { x: xCol2, y }, thickness: 0.9, color: rgb(0, 0, 0) })
  p1.drawLine({ start: { x: xCol3, y: tableTopY }, end: { x: xCol3, y }, thickness: 0.9, color: rgb(0, 0, 0) })

  // Signature block Page 1
  y -= 26
  const sigX = pageWidth - marginX - 205
  p1.drawText('Dikeluarkan di : Balangan', { x: sigX, y, size: 9.5, font: times })
  y -= 13
  p1.drawText(cleanAscii(`Pada Tanggal   : ${formatShortDate(sppd?.createdAt || new Date())}`), { x: sigX, y, size: 9.5, font: times })
  y -= 22
  p1.drawText(cleanAscii(`${pejabat.jabatan},`), { x: sigX, y, size: 9.5, font: times })
  y -= 52
  p1.drawText(cleanAscii(pejabat.nama), { x: sigX, y, size: 9.5, font: timesBold })
  const nameW = timesBold.widthOfTextAtSize(cleanAscii(pejabat.nama), 9.5)
  p1.drawLine({ start: { x: sigX, y: y - 2 }, end: { x: sigX + nameW, y: y - 2 }, thickness: 0.8, color: rgb(0, 0, 0) })
  y -= 13
  p1.drawText(cleanAscii(`NIK. ${pejabat.nik}`), { x: sigX, y, size: 9.5, font: times })

  // ── PAGE 2 ────────────────────────────────────────────────────────────────
  const p2 = pdfDoc.addPage([pageWidth, pageHeight])
  let y2 = drawKopPdf(p2, pdfDoc, kop, logoImg, fonts)
  const halfW = tableWidth / 2
  const boxHeights = [105, 105, 105, 160]
  const p2TopY = y2

  for (let i = 0; i < 4; i++) {
    const h = boxHeights[i]
    const bot = y2 - h
    p2.drawRectangle({ x: marginX, y: bot, width: tableWidth, height: h, borderColor: rgb(0, 0, 0), borderWidth: 0.9 })
    const leftX = marginX + 8
    const rightX = marginX + halfW + 8

    if (i === 0) {
      p2.drawText('Berangkat dari (Universitas Sapta Mandiri)', { x: rightX, y: y2 - 16, size: 9.5, font: times })
      p2.drawText('Pada Tanggal :', { x: rightX, y: y2 - 30, size: 9.5, font: times })
      p2.drawText('Tujuan       :', { x: rightX, y: y2 - 44, size: 9.5, font: times })
      p2.drawLine({ start: { x: rightX, y: bot + 14 }, end: { x: marginX + tableWidth - 20, y: bot + 14 }, thickness: 0.7, color: rgb(0, 0, 0) })
    } else if (i === 1 || i === 2) {
      p2.drawText(`${i}. Tiba di tempat :`, { x: leftX, y: y2 - 16, size: 9.5, font: times })
      p2.drawText('   Pada Tanggal   :', { x: leftX, y: y2 - 30, size: 9.5, font: times })
      p2.drawLine({ start: { x: leftX, y: bot + 14 }, end: { x: marginX + halfW - 20, y: bot + 14 }, thickness: 0.7, color: rgb(0, 0, 0) })

      p2.drawText('Berangkat dari (........................................)', { x: rightX, y: y2 - 16, size: 9.5, font: times })
      p2.drawText('Pada Tanggal :', { x: rightX, y: y2 - 30, size: 9.5, font: times })
      p2.drawText('Tujuan       :', { x: rightX, y: y2 - 44, size: 9.5, font: times })
      p2.drawLine({ start: { x: rightX, y: bot + 14 }, end: { x: marginX + tableWidth - 20, y: bot + 14 }, thickness: 0.7, color: rgb(0, 0, 0) })
    } else {
      p2.drawText('Tiba di Tempat :', { x: rightX, y: y2 - 16, size: 9.5, font: times })
      p2.drawText('Pada Tanggal   :', { x: rightX, y: y2 - 30, size: 9.5, font: times })
      const jabTxt = cleanAscii(`${pejabat.jabatan},`)
      const jabW = times.widthOfTextAtSize(jabTxt, 9.5)
      p2.drawText(jabTxt, { x: rightX + (halfW - 16 - jabW) / 2, y: y2 - 58, size: 9.5, font: times })
      const nmTxt = cleanAscii(pejabat.nama)
      const nmW = timesBold.widthOfTextAtSize(nmTxt, 9.5)
      const nmX = rightX + (halfW - 16 - nmW) / 2
      p2.drawText(nmTxt, { x: nmX, y: y2 - 118, size: 9.5, font: timesBold })
      p2.drawLine({ start: { x: nmX, y: y2 - 120 }, end: { x: nmX + nmW, y: y2 - 120 }, thickness: 0.8, color: rgb(0, 0, 0) })
      const nikTxt = cleanAscii(`NIK. ${pejabat.nik}`)
      const nikW = times.widthOfTextAtSize(nikTxt, 9.5)
      p2.drawText(nikTxt, { x: rightX + (halfW - 16 - nikW) / 2, y: y2 - 132, size: 9.5, font: times })
    }
    y2 = bot
  }
  p2.drawLine({ start: { x: marginX + halfW, y: p2TopY }, end: { x: marginX + halfW, y: y2 }, thickness: 0.9, color: rgb(0, 0, 0) })

  y2 -= 18
  p2.drawText('CATATAN :', { x: marginX, y: y2, size: 8.5, font: timesBold })
  const catatanLines = [
    '- SEMUA BIAYA YANG MENYIMPANG DARI PERINTAH PERJALANAN DINAS MENJADI TANGGUNGAN YANG BERSANGKUTAN',
    '- UNIT PENERIMA TIDAK BOLEH MENERIMA PERSEKOT UNTUK PEGAWAI YANG SEDANG MELAKUKAN PERJALANAN DINAS KECUALI SEIJIN UNIT PENGIRIM',
    '- SPPD INI SUDAH HARUS DISERAHKAN KEMBALI SELAMBAT-LAMBATNYA 2 (DUA) MINGGU SETELAH KEMBALI DI TEMPAT',
  ]
  y2 -= 12
  for (const c of catatanLines) {
    for (const ln of wrapTextLines(c, times, 8, tableWidth - 10)) {
      p2.drawText(ln, { x: marginX + 6, y: y2, size: 8, font: times })
      y2 -= 10
    }
  }

  return pdfDoc.save()
}

export async function exportSppdDocumentPdf(sppd, calc) {
  const bytes = await buildSppdDocumentPdfBytes(sppd, calc)
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `SPPD_${getSafeFileNo(sppd)}.pdf`)
}

// ============================================================================
// FILE 2A: EXPORT RINCIAN PERHITUNGAN BIAYA SPPD (PDF RAB — TANPA BLOK TTD)
// ============================================================================
function drawAlignedCellLines(page, lines, { x, w, topY, size, font, color, align = 'left', padX = 5, padY = 6, lineH = 10.5 }) {
  lines.forEach((ln, idx) => {
    const safe = cleanAscii(ln)
    if (!safe) return
    const textW = font.widthOfTextAtSize(safe, size)
    let drawX = x + padX
    if (align === 'right') {
      drawX = Math.max(x + padX, x + w - padX - textW)
    } else if (align === 'center') {
      drawX = x + Math.max(padX, (w - textW) / 2)
    }
    const drawY = topY - padY - size * 0.85 - idx * lineH
    page.drawText(safe, { x: drawX, y: drawY, size, font, color })
  })
}

export async function buildSppdCalculationPdfBytes(sppd, calc) {
  const pdfDoc = await PDFDocument.create()
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold)
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const fonts = { times, timesBold, helvetica }

  const kop = resolveKop(sppd?.unitId || 'rektor')
  const logoImg = await loadLogoPng(pdfDoc)
  const travelers = normalizeTravelers(sppd)

  const pageWidth = 595.28
  const pageHeight = 841.89
  const marginX = 46
  const bottomMargin = 54
  const contentW = pageWidth - marginX * 2

  let page = pdfDoc.addPage([pageWidth, pageHeight])
  let y = drawKopPdf(page, pdfDoc, kop, logoImg, fonts)

  const heading = 'RINCIAN PERHITUNGAN BIAYA PERJALANAN DINAS (SPPD)'
  const hW = helveticaBold.widthOfTextAtSize(heading, 11.5)
  page.drawText(heading, { x: (pageWidth - hW) / 2, y, size: 11.5, font: helveticaBold })
  y -= 14
  const subNo = cleanAscii(`Nomor SPPD: ${sppd?.nomorSurat || sppd?.id || '-'}`)
  const sW = helvetica.widthOfTextAtSize(subNo, 9.5)
  page.drawText(subNo, { x: (pageWidth - sW) / 2, y, size: 9.5, font: helvetica })
  y -= 18

  // Metadata Box
  const zoneLabel = getZoneLabel(sppd?.zoneId)
  const zoneNote = SPPD_MATRIX[sppd?.zoneId]?.notes || '-'
  const metaRows = [
    ['Tujuan Perjalanan', `${sppd?.tujuan || '-'} (${zoneLabel})`],
    ['Maksud / Keperluan', sppd?.keperluan || sppd?.maksud || '-'],
    ['Tanggal & Lama', `${formatShortDate(sppd?.tanggalBerangkat)} s.d. ${formatShortDate(sppd?.tanggalKembali)} (${sppd?.jumlahHari || 1} Hari)`],
    ['Moda Transportasi', calc?.transportMode === 'operasional' ? 'Transportasi Operasional Kampus' : 'Transportasi Umum / Pribadi (Real Cost)'],
    ['Status Pengajuan', sppd?.status === 'approved' ? 'Disetujui' : sppd?.status === 'rejected' ? 'Ditolak' : 'Draft'],
  ]
  for (const [k, v] of metaRows) {
    page.drawText(cleanAscii(k), { x: marginX, y, size: 9, font: helveticaBold })
    page.drawText(':', { x: marginX + 115, y, size: 9, font: helvetica })
    const wrapped = wrapTextLines(v, helvetica, 9, contentW - 125)
    for (const l of wrapped) {
      page.drawText(l, { x: marginX + 123, y, size: 9, font: helvetica })
      y -= 12.5
    }
  }
  y -= 10

  const ensureSpace = (neededH, onBreakRepeat = null) => {
    if (y - neededH < bottomMargin) {
      page = pdfDoc.addPage([pageWidth, pageHeight])
      y = pageHeight - 48
      if (typeof onBreakRepeat === 'function') {
        onBreakRepeat()
      }
    }
  }

  const drawTableRow = ({
    cols,
    alignments,
    cells,
    isHeader = false,
    isTotal = false,
    isZebra = false,
    mergeLeftCols = 0,
    fontSize = 8,
    padX = 5,
    padY = 6,
    lineH = 10.5,
    minH = 22,
    onBreakRepeat = null,
  }) => {
    const f = isHeader || isTotal ? helveticaBold : helvetica
    const textCol = isHeader ? rgb(1, 1, 1) : rgb(0.09, 0.09, 0.09)
    const bgCol = isHeader
      ? rgb(0.12, 0.23, 0.54)
      : isTotal
        ? rgb(0.92, 0.98, 0.94)
        : isZebra
          ? rgb(0.975, 0.98, 0.995)
          : rgb(1, 1, 1)

    // Pre-wrap each cell (taking merged width into account for total row label)
    const wrappedCells = cells.map((txt, idx) => {
      let cellW = cols[idx]
      if (isTotal && mergeLeftCols > 1 && idx === 0) {
        cellW = cols.slice(0, mergeLeftCols).reduce((sum, w) => sum + w, 0)
      } else if (isTotal && mergeLeftCols > 1 && idx > 0 && idx < mergeLeftCols) {
        return []
      }
      return wrapTextLines(txt, f, fontSize, cellW - padX * 2)
    })

    const maxLines = Math.max(1, ...wrappedCells.map(arr => arr.length))
    const rowH = Math.max(minH, maxLines * lineH + padY * 2)

    ensureSpace(rowH, onBreakRepeat)

    const bot = y - rowH
    page.drawRectangle({
      x: marginX,
      y: bot,
      width: contentW,
      height: rowH,
      color: bgCol,
      borderColor: rgb(0.32, 0.37, 0.47),
      borderWidth: 0.7,
    })

    let cx = marginX
    for (let idx = 0; idx < cols.length; idx++) {
      const colW = cols[idx]
      const nextX = cx + colW

      if (!(isTotal && mergeLeftCols > 1 && idx > 0 && idx < mergeLeftCols)) {
        const drawW = (isTotal && mergeLeftCols > 1 && idx === 0)
          ? cols.slice(0, mergeLeftCols).reduce((sum, w) => sum + w, 0)
          : colW
        const align = isHeader
          ? (idx === 0 || alignments[idx] === 'center' ? 'center' : alignments[idx])
          : (alignments[idx] || 'left')

        drawAlignedCellLines(page, wrappedCells[idx], {
          x: cx,
          w: drawW,
          topY: y,
          size: fontSize,
          font: f,
          color: textCol,
          align,
          padX,
          padY,
          lineH,
        })
      }

      const skipDivider = isTotal && mergeLeftCols > 1 && idx < mergeLeftCols - 1
      if (idx < cols.length - 1 && !skipDivider) {
        page.drawLine({
          start: { x: nextX, y },
          end: { x: nextX, y: bot },
          thickness: 0.6,
          color: rgb(0.45, 0.5, 0.6),
        })
      }
      cx = nextX
    }

    y = bot
  }

  // Tabel A: Rincian Uang Harian Per Pelaksana (contentW = 503.28)
  page.drawText('A. Rincian Uang Harian Per Pelaksana', { x: marginX, y, size: 9.5, font: helveticaBold })
  y -= 8

  const colsA = [24, 172, 128, 68, 32, contentW - 424]
  const alignA = ['center', 'left', 'left', 'right', 'center', 'right']
  const headersA = ['No', 'Nama Pelaksana & NIK/NIP', 'Kategori SPPD', 'Tarif/Hari', 'Hari', 'Subtotal (Rp)']

  const drawHeaderA = () => drawTableRow({
    cols: colsA,
    alignments: alignA,
    cells: headersA,
    isHeader: true,
    fontSize: 8,
    padX: 5,
    padY: 5,
    lineH: 10,
    minH: 20,
  })

  drawHeaderA()
  travelers.forEach((t, idx) => {
    const namaNikCell = t.nip && t.nip !== '-' ? `${t.nama}\nNIK/NIP: ${t.nip}` : t.nama
    drawTableRow({
      cols: colsA,
      alignments: alignA,
      cells: [
        String(idx + 1),
        namaNikCell,
        t.roleLabel,
        formatRp(t.uangHarianSatuan),
        String(t.jumlahHari),
        formatRp(t.subtotalUangHarian),
      ],
      isZebra: idx % 2 === 1,
      fontSize: 8,
      padX: 5,
      padY: 5.5,
      lineH: 10.5,
      minH: 22,
      onBreakRepeat: drawHeaderA,
    })
  })
  drawTableRow({
    cols: colsA,
    alignments: alignA,
    cells: ['Total Uang Harian Seluruh Pelaksana', '', '', '', '', formatRp(calc?.totalUangHarian || 0)],
    isTotal: true,
    mergeLeftCols: 5,
    fontSize: 8.2,
    padX: 6,
    padY: 6,
    lineH: 10.5,
    minH: 22,
  })
  y -= 18

  // Tabel B: Rekapitulasi Biaya Perjalanan Dinas
  ensureSpace(90)
  page.drawText('B. Rekapitulasi Pagu & Biaya Perjalanan Dinas', { x: marginX, y, size: 9.5, font: helveticaBold })
  y -= 8

  const colsB = [24, 185, 194, contentW - 403]
  const alignB = ['center', 'left', 'left', 'right']
  const headersB = ['No', 'Komponen Biaya', 'Keterangan', 'Jumlah (Rp)']
  const drawHeaderB = () => drawTableRow({
    cols: colsB,
    alignments: alignB,
    cells: headersB,
    isHeader: true,
    fontSize: 8.2,
    padX: 5,
    padY: 5,
    lineH: 10.5,
    minH: 20,
  })

  const maxHotel = getPenginapanMax(sppd?.zoneId, travelers[0].sppdRole)
  drawHeaderB()
  const rekapRows = [
    ['1', 'Total Uang Harian', `${travelers.length} orang x ${sppd?.jumlahHari || 1} hari`, formatRp(calc?.totalUangHarian || 0)],
    ['2', 'Biaya Transportasi', calc?.transportMode === 'operasional' ? 'Operasional Kampus' : 'Real Cost (Lampirkan Bukti)', formatRp(calc?.biayaTransport || 0)],
    ['3', 'Biaya Penginapan', maxHotel ? `Plafon maks ${formatRp(maxHotel)}/malam` : 'Rumah Singgah / Rp 0', formatRp(calc?.biayaPenginapan || 0)],
  ]
  rekapRows.forEach((rowCells, idx) => {
    drawTableRow({
      cols: colsB,
      alignments: alignB,
      cells: rowCells,
      isZebra: idx % 2 === 1,
      fontSize: 8.2,
      padX: 5,
      padY: 5.5,
      lineH: 10.5,
      minH: 21,
      onBreakRepeat: drawHeaderB,
    })
  })
  drawTableRow({
    cols: colsB,
    alignments: alignB,
    cells: ['TOTAL BIAYA / PAGU SPPD', '', '', formatRp(calc?.totalPagu || 0)],
    isTotal: true,
    mergeLeftCols: 3,
    fontSize: 8.5,
    padX: 6,
    padY: 6,
    lineH: 11,
    minH: 23,
  })
  y -= 16

  // Kotak Terbilang & Catatan Resmi YSBP (Tanpa Blok TTD)
  const terbilangLines = wrapTextLines(`Terbilang : # ${terbilangRupiah(calc?.totalPagu || 0)} #`, timesBold, 9.2, contentW - 18)
  const noteLines = wrapTextLines(`Catatan Standar YSBP : ${zoneNote}`, helvetica, 8.2, contentW - 18)
  const boxH = 12 + terbilangLines.length * 12 + 4 + noteLines.length * 11 + 8
  ensureSpace(boxH + 40)

  const boxBot = y - boxH
  page.drawRectangle({
    x: marginX,
    y: boxBot,
    width: contentW,
    height: boxH,
    color: rgb(0.97, 0.985, 0.975),
    borderColor: rgb(0.75, 0.84, 0.78),
    borderWidth: 0.7,
  })
  let by = y - 14
  for (const ln of terbilangLines) {
    page.drawText(ln, { x: marginX + 9, y: by, size: 9.2, font: timesBold, color: rgb(0.06, 0.2, 0.1) })
    by -= 12
  }
  by -= 3
  for (const ln of noteLines) {
    page.drawText(ln, { x: marginX + 9, y: by, size: 8.2, font: helvetica, color: rgb(0.28, 0.28, 0.28) })
    by -= 11
  }

  y = boxBot - 16
  const footerNote = `Lampiran Rincian Perhitungan Biaya (RAB) ini merupakan bagian tidak terpisahkan dari SPPD Nomor ${sppd?.nomorSurat || sppd?.id || '-'} yang telah disahkan sesuai SOP SPPD Universitas Sapta Mandiri.`
  for (const ln of wrapTextLines(footerNote, helvetica, 7.8, contentW)) {
    page.drawText(ln, { x: marginX, y, size: 7.8, font: helvetica, color: rgb(0.42, 0.45, 0.5) })
    y -= 10
  }

  return pdfDoc.save()
}

export async function exportSppdCalculationPdf(sppd, calc) {
  const bytes = await buildSppdCalculationPdfBytes(sppd, calc)
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `Perhitungan_SPPD_${getSafeFileNo(sppd)}.pdf`)
}

// ============================================================================
// FILE 2B: EXPORT RINCIAN PERHITUNGAN BIAYA SPPD (EXCEL .XLSX + FORMULA)
// ============================================================================
export function buildSppdCalculationExcelBytes(sppd, calc) {
  const travelers = normalizeTravelers(sppd)
  const pejabat = getPejabatBerwenang(sppd)
  const zoneLabel = getZoneLabel(sppd?.zoneId)
  const zoneNote = SPPD_MATRIX[sppd?.zoneId]?.notes || '-'
  const maxHotel = getPenginapanMax(sppd?.zoneId, travelers[0].sppdRole)

  const aoa = [
    ['UNIVERSITAS SAPTA MANDIRI'],
    ['RINCIAN PERHITUNGAN BIAYA PERJALANAN DINAS (SPPD)'],
    [],
    ['Nomor SPPD', sppd?.nomorSurat || sppd?.id || '-', '', 'Tujuan', `${sppd?.tujuan || '-'}`],
    ['Status', sppd?.status === 'approved' ? 'Disetujui' : sppd?.status === 'rejected' ? 'Ditolak' : 'Draft', '', 'Zona Perjalanan', zoneLabel],
    ['Tanggal Berangkat', formatShortDate(sppd?.tanggalBerangkat), '', 'Tanggal Kembali', formatShortDate(sppd?.tanggalKembali)],
    ['Lama Perjalanan', `${sppd?.jumlahHari || 1} Hari`, '', 'Moda Transportasi', calc?.transportMode === 'operasional' ? 'Operasional Kampus' : 'Real Cost'],
    ['Maksud / Keperluan', sppd?.keperluan || sppd?.maksud || '-'],
    ['Catatan Standar YSBP', zoneNote],
    [],
    ['A. RINCIAN UANG HARIAN PER PELAKSANA'],
    ['No', 'Nama Pelaksana', 'NIK / NIP', 'Jabatan', 'Kategori SPPD', 'Uang Harian / Hari (Rp)', 'Jumlah Hari', 'Subtotal Uang Harian (Rp)'],
  ]

  const travelerStartExcelRow = aoa.length + 1 // 1-based Excel row index of first traveler
  travelers.forEach((t, idx) => {
    const excelRow = travelerStartExcelRow + idx
    aoa.push([
      idx + 1,
      t.nama,
      t.nip,
      t.jabatan,
      t.roleLabel,
      Number(t.uangHarianSatuan || 0),
      Number(t.jumlahHari || 1),
      { t: 'n', v: Number(t.subtotalUangHarian || 0), f: `F${excelRow}*G${excelRow}`, z: '#,##0' },
    ])
  })
  const travelerEndExcelRow = travelerStartExcelRow + travelers.length - 1
  const totalUhExcelRow = travelerEndExcelRow + 1

  aoa.push([
    '',
    'TOTAL UANG HARIAN SELURUH PELAKSANA',
    '', '', '', '', '',
    { t: 'n', v: Number(calc?.totalUangHarian || 0), f: `SUM(H${travelerStartExcelRow}:H${travelerEndExcelRow})`, z: '#,##0' },
  ])

  aoa.push([])
  aoa.push(['B. REKAPITULASI BIAYA PERJALANAN DINAS'])
  aoa.push(['No', 'Komponen Biaya', 'Jumlah Biaya (Rp)', 'Keterangan / Dasar Standar YSBP'])

  const rekapStartExcelRow = aoa.length + 1
  aoa.push([1, 'Total Uang Harian', { t: 'n', v: Number(calc?.totalUangHarian || 0), f: `H${totalUhExcelRow}`, z: '#,##0' }, `${travelers.length} pelaksana x ${sppd?.jumlahHari || 1} hari`])
  aoa.push([2, 'Biaya Transportasi', Number(calc?.biayaTransport || 0), calc?.transportMode === 'operasional' ? 'Transportasi Operasional Kampus' : 'Real Cost (lampirkan bukti)'])
  aoa.push([3, 'Biaya Penginapan', Number(calc?.biayaPenginapan || 0), maxHotel ? `Plafon maks ${formatRp(maxHotel)}/malam` : 'Rumah Singgah / Rp 0'])
  const rekapEndExcelRow = aoa.length

  aoa.push([
    '',
    'TOTAL BIAYA / PAGU SPPD',
    { t: 'n', v: Number(calc?.totalPagu || 0), f: `SUM(C${rekapStartExcelRow}:C${rekapEndExcelRow})`, z: '#,##0' },
    `Terbilang: ${terbilangRupiah(calc?.totalPagu || 0)}`,
  ])

  aoa.push([])
  const noteRowIdx = aoa.length
  aoa.push([
    `Lampiran Rincian Perhitungan Biaya (RAB) SPPD Nomor ${sppd?.nomorSurat || sppd?.id || '-'} — Pengesahan tanda tangan merujuk pada dokumen SPPD sesuai SOP UNIVSM.`,
  ])

  const ws1 = XLSX.utils.aoa_to_sheet(aoa)
  ws1['!cols'] = [
    { wch: 6 },
    { wch: 36 },
    { wch: 24 },
    { wch: 26 },
    { wch: 36 },
    { wch: 22 },
    { wch: 13 },
    { wch: 24 },
  ]
  ws1['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
    { s: { r: 7, c: 1 }, e: { r: 7, c: 7 } },
    { s: { r: 8, c: 1 }, e: { r: 8, c: 7 } },
    { s: { r: 10, c: 0 }, e: { r: 10, c: 7 } },
    { s: { r: noteRowIdx, c: 0 }, e: { r: noteRowIdx, c: 7 } },
  ]

  // Format numeric currency cells on sheet 1
  for (let r = travelerStartExcelRow; r <= travelerEndExcelRow; r++) {
    const cellF = ws1[`F${r}`]
    if (cellF) cellF.z = '#,##0'
  }
  for (let r = rekapStartExcelRow; r <= rekapEndExcelRow; r++) {
    const cellC = ws1[`C${r}`]
    if (cellC) cellC.z = '#,##0'
  }

  // Sheet 2: Data Ringkas SPPD
  const sheet2Data = [
    ['Field', 'Nilai'],
    ['Nomor SPPD', sppd?.nomorSurat || sppd?.id || '-'],
    ['Unit Pengaju', sppd?.unitId || '-'],
    ['Pejabat Berwenang', `${pejabat.nama} (${pejabat.jabatan})`],
    ['Pelaksana Utama', travelers[0].nama],
    ['Jumlah Pelaksana', travelers.length],
    ['Tujuan', sppd?.tujuan || '-'],
    ['Zona', zoneLabel],
    ['Keperluan', sppd?.keperluan || sppd?.maksud || '-'],
    ['Tanggal Berangkat', sppd?.tanggalBerangkat || '-'],
    ['Tanggal Kembali', sppd?.tanggalKembali || '-'],
    ['Lama (Hari)', Number(sppd?.jumlahHari || 1)],
    ['Total Uang Harian (Rp)', Number(calc?.totalUangHarian || 0)],
    ['Biaya Transportasi (Rp)', Number(calc?.biayaTransport || 0)],
    ['Biaya Penginapan (Rp)', Number(calc?.biayaPenginapan || 0)],
    ['Total Pagu SPPD (Rp)', Number(calc?.totalPagu || 0)],
    ['Terbilang', terbilangRupiah(calc?.totalPagu || 0)],
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(sheet2Data)
  ws2['!cols'] = [{ wch: 26 }, { wch: 52 }]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws1, 'Perhitungan Biaya')
  XLSX.utils.book_append_sheet(wb, ws2, 'Data SPPD')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
}

export function exportSppdCalculationExcel(sppd, calc) {
  const wbout = buildSppdCalculationExcelBytes(sppd, calc)
  downloadBlob(
    new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Perhitungan_SPPD_${getSafeFileNo(sppd)}.xlsx`
  )
}
