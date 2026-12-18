export const GAS_URL = 'https://script.google.com/macros/s/AKfycbxcU6PbRE0k2yQQQ5J2zcbn0OMsnKMPYC8Cf58YmoEKaQy3B2hQzCGHldiYeoAHRz-dQA/exec';

const SESSION_TOKEN_KEY = 'eoffice_session_token';
const READ_CACHE_TTL_MS = 2500;
const inFlightReads = new Map();
const recentReadCache = new Map();

export function invalidateReadCache() {
  recentReadCache.clear();
}

function isMutatingAction(action) {
  return /^(save_|update_|delete_|public_submit_|public_upload_|public_tindak_lanjut|sign_bsre)/.test(String(action || ''));
}

function buildGetCacheKey(action, params = {}) {
  const entries = Object.entries(params)
    .filter(([k]) => k !== 'force' && k !== 't')
    .sort(([a], [b]) => a.localeCompare(b));
  return `GET:${action}:${JSON.stringify(entries)}`;
}

let lastAuthExpiredEventAt = 0;

function handleAuthExpired(message) {
  recentReadCache.clear();
  setSessionToken('');
  try { localStorage.removeItem('eoffice_user'); } catch {}
  const now = Date.now();
  if (typeof window !== 'undefined' && now - lastAuthExpiredEventAt > 3000) {
    lastAuthExpiredEventAt = now;
    window.dispatchEvent(new CustomEvent('eoffice:auth-expired', {
      detail: { message: message || 'Sesi login telah berakhir. Silakan masuk kembali.' }
    }));
  }
}

export function getSessionToken() {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token) {
  try {
    if (token) localStorage.setItem(SESSION_TOKEN_KEY, token);
    else localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {}
}

/**
 * Memanggil endpoint POST di Google Apps Script
 * Otomatis melampirkan _authToken untuk verifikasi sesi server-side (GAS v8),
 * melakukan deduplikasi pembacaan get_table paralel, dan menginvalidasi cache baca saat mutasi.
 */
export async function gasPost(action, payload = {}) {
  const isReadTable = action === 'get_table' && !(payload && payload.force);
  const readKey = isReadTable ? `POST:get_table:${String(payload?.table || '')}` : '';

  if (isMutatingAction(action)) {
    recentReadCache.clear();
  }

  if (isReadTable) {
    const cached = recentReadCache.get(readKey);
    if (cached && (Date.now() - cached.at < READ_CACHE_TTL_MS)) {
      return cached.data;
    }
    if (inFlightReads.has(readKey)) {
      return inFlightReads.get(readKey);
    }
  }

  const execPromise = (async () => {
    try {
      const token = getSessionToken();
      const rawPayload = payload && typeof payload === 'object' ? { ...payload } : payload;
      if (rawPayload && typeof rawPayload === 'object' && 'force' in rawPayload) {
        delete rawPayload.force;
      }
      const securePayload =
        rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
          ? { ...rawPayload, _authToken: token }
          : rawPayload;

      const response = await fetch(`${GAS_URL}?action=${encodeURIComponent(action)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(securePayload),
      });

      const rawText = await response.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        return {
          success: false,
          error: `Server backend (GAS) tidak merespons JSON valid (HTTP ${response.status}). Pastikan Deploy GAS memakai akses "Anyone".`,
        };
      }

      if (data && data.authExpired) {
        handleAuthExpired(data.error);
      } else if (isReadTable && data && data.success) {
        recentReadCache.set(readKey, { at: Date.now(), data });
      }
      return data;
    } catch (error) {
      console.error(`Error GAS POST [${action}]:`, error);
      return { success: false, error: `Gagal terhubung ke server autentikasi (${error.message || 'Network Error'}).` };
    } finally {
      if (readKey) inFlightReads.delete(readKey);
    }
  })();

  if (readKey) {
    inFlightReads.set(readKey, execPromise);
  }
  return execPromise;
}

/**
 * Memanggil endpoint GET di Google Apps Script
 * Melampirkan token sesi bila tersedia serta men-deduplikasi GET paralel identik.
 */
export async function gasGet(action, params = {}) {
  const useDedup = action !== 'get_file_b64' && !params.force;
  const cacheKey = useDedup ? buildGetCacheKey(action, params) : '';

  if (useDedup) {
    const cached = recentReadCache.get(cacheKey);
    if (cached && (Date.now() - cached.at < READ_CACHE_TTL_MS)) {
      return cached.data;
    }
    if (inFlightReads.has(cacheKey)) {
      return inFlightReads.get(cacheKey);
    }
  }

  const execPromise = (async () => {
    try {
      const url = new URL(GAS_URL);
      url.searchParams.append('action', action);
      url.searchParams.append('t', Date.now()); // Prevent browser HTTP caching
      const token = getSessionToken();
      if (token && !params.skipAuth) {
        url.searchParams.append('token', token);
      }
      for (const [key, value] of Object.entries(params)) {
        if (key === 'skipAuth' || key === 'force') continue;
        url.searchParams.append(key, value);
      }
      const response = await fetch(url.toString(), {
        method: 'GET',
        cache: 'no-store',
      });
      const data = await response.json();
      if (data && data.authExpired && !params.skipAuth) {
        handleAuthExpired(data.error);
      } else if (useDedup && data && data.success) {
        recentReadCache.set(cacheKey, { at: Date.now(), data });
      }
      return data;
    } catch (error) {
      console.error(`Error GAS GET [${action}]:`, error);
      return { success: false, error: error.message };
    } finally {
      if (cacheKey) inFlightReads.delete(cacheKey);
    }
  })();

  if (useDedup) {
    inFlightReads.set(cacheKey, execPromise);
  }
  return execPromise;
}
