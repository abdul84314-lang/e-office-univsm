/**
 * security.js — Utilitas keamanan sisi client (crypto token, sanitasi URL, validasi file PDF)
 */

const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

/**
 * Menghasilkan token acak kriptografis (128-bit) yang mustahil ditebak
 * untuk tautan publik tanpa login (/disposisi/:id?t=... dan /surat/:id?t=...)
 */
export function generateSecureToken(prefix = 'tok') {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    return `${prefix}_${hex}`
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
}

/**
 * Validasi URL aman (hanya izinkan http:// atau https://, tolak javascript:, data:, vbscript:, dll.)
 */
export function sanitizeHttpUrl(url) {
  if (!url) return ''
  try {
    const parsed = new URL(String(url).trim())
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href
    }
  } catch {}
  return ''
}

/**
 * Validasi file PDF secara ketat: cek ekstensi/MIME, batas ukuran (10 MB),
 * serta header biner magic bytes "%PDF-" untuk mencegah upload file berbahaya yang diganti namanya.
 */
export async function validatePdfFile(file) {
  if (!file) return { valid: false, error: 'File tidak ditemukan.' }

  if (file.size > MAX_PDF_SIZE_BYTES) {
    return { valid: false, error: 'Ukuran file melebihi batas maksimal 10 MB.' }
  }

  const lowerName = (file.name || '').toLowerCase()
  if (file.type && file.type !== 'application/pdf' && !lowerName.endsWith('.pdf')) {
    return { valid: false, error: 'Hanya file berformat PDF (.pdf) yang diizinkan.' }
  }

  try {
    const scanLen = Math.min(file.size, 1024)
    const headerBuf = await file.slice(0, scanLen).arrayBuffer()
    const headerStr = new TextDecoder('ascii').decode(headerBuf)
    if (!headerStr.includes('%PDF-')) {
      return { valid: false, error: 'Isi file bukan dokumen PDF yang valid (header biner ditolak).' }
    }
  } catch {
    return { valid: false, error: 'Gagal memverifikasi keaslian file PDF.' }
  }

  return { valid: true }
}
