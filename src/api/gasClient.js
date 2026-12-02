export const GAS_URL = 'https://script.google.com/macros/s/AKfycby3TWjtD8uriDuUaAUpli-blBdf541hvdp03HZ784BXeUvuFFKJpBXE91gEzHPzI-_jqQ/exec';

const SESSION_TOKEN_KEY = 'eoffice_session_token';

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
 * Otomatis melampirkan _authToken untuk verifikasi sesi server-side (GAS v8)
 * (Menggunakan text/plain untuk menghindari preflight CORS error di GAS)
 */
export async function gasPost(action, payload = {}) {
  try {
    const token = getSessionToken();
    const securePayload =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { ...payload, _authToken: token }
        : payload;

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
      setSessionToken('');
      try { localStorage.removeItem('eoffice_user'); } catch {}
    }
    return data;
  } catch (error) {
    console.error(`Error GAS POST [${action}]:`, error);
    return { success: false, error: `Gagal terhubung ke server autentikasi (${error.message || 'Network Error'}).` };
  }
}

/**
 * Memanggil endpoint GET di Google Apps Script
 * Melampirkan token sesi bila tersedia
 */
export async function gasGet(action, params = {}) {
  try {
    const url = new URL(GAS_URL);
    url.searchParams.append('action', action);
    url.searchParams.append('t', Date.now()); // Prevent caching
    const token = getSessionToken();
    if (token && !params.skipAuth) {
      url.searchParams.append('token', token);
    }
    for (const [key, value] of Object.entries(params)) {
      if (key === 'skipAuth') continue;
      url.searchParams.append(key, value);
    }
    const response = await fetch(url.toString(), {
      method: 'GET',
      cache: 'no-store',
    });
    return await response.json();
  } catch (error) {
    console.error(`Error GAS GET [${action}]:`, error);
    return { success: false, error: error.message };
  }
}
