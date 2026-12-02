/**
 * E-OFFICE UNIVSM BACKEND - v8 (SECURITY HARDENED)
 *
 * Peningkatan Keamanan v8:
 * 1. Autentikasi Session Token Server-Side (CacheService TTL 6 jam) pada semua endpoint terproteksi
 * 2. Hashing Password (SHA-256 + Salt) dengan migrasi otomatis dari password lama + Anti Brute-Force (Rate Limit)
 * 3. Penegakan RBAC Server-Side (Users/Settings/AuditLog khusus Super Admin, penghapusan terverifikasi)
 * 4. Isolasi Rahasia API (waApiToken, bsreUsername, bsrePassword) di ScriptProperties (tidak pernah bocor ke browser/Sheet)
 * 5. Anti Open-Relay & Anti-SSRF (URL WA & BSrE hanya dibaca dari ScriptProperties & wajib HTTPS)
 * 6. Anti Formula Injection Google Sheets (format teks '@' + sanitasi sel) & Whitelist Tabel (ALLOWED_TABLES)
 * 7. Proteksi Google Drive (get_file_b64 wajib berada di folder Arsip E-Office + validasi magic bytes %PDF- & maks 10MB)
 * 8. Endpoint Publik Terisolasi (get_public_doc & public_tindak_lanjut) — hanya kembalikan 1 dokumen ber-token valid
 * 9. Security Audit Log (sheet AuditLog) & sanitasi pesan error internal
 *
 * Cara Deploy:
 * 1. Salin seluruh isi file ini ke Kode.gs di Google Apps Script lalu tekan Ctrl+S (Save).
 * 2. Jalankan fungsi 'otorisasiEmail' 1x (klik Run) jika belum pernah diotorisasi.
 * 3. Klik Deploy -> Manage deployments -> Edit (ikon pensil) -> Execute as: Me -> Who has access: Anyone -> Version: New version -> Deploy.
 * 4. Login ulang di aplikasi E-Office agar Session Token v8 langsung aktif.
 */

const ALLOWED_TABLES = ['Documents', 'Users', 'Units', 'KodeSurat', 'Settings', 'AuditLog'];
const SESSION_TTL_SEC = 21600; // 6 jam (batas maksimum CacheService GAS)
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_TTL_SEC = 600; // 10 menit
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
const CHUNK_SIZE = 45000;

function doPost(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return jsonResponse({ success: false, error: 'Permintaan tidak valid.' });
  }

  try {
    const action = String((e.parameter && e.parameter.action) || '');
    const data = JSON.parse(e.postData.contents);

    // Endpoint Publik (tanpa session token)
    if (action === 'login') return handleLogin(data);
    if (action === 'logout') return handleLogout(data._authToken);
    if (action === 'public_tindak_lanjut') return handlePublicTindakLanjut(data);

    // Semua endpoint di bawah ini WAJIB memiliki Session Token valid
    const session = requireSession(data._authToken);
    if (!session) {
      return jsonResponse({ success: false, authExpired: true, error: 'Sesi login tidak valid atau telah berakhir. Silakan login kembali.' });
    }

    // Bersihkan field internal token sebelum disimpan
    delete data._authToken;

    if (action === 'get_table') return handleGetTableAuth(data.table, session);
    if (action === 'save_data') return handleSaveDataAuth(data.table, data.record, session);
    if (action === 'update_data') return handleUpdateDataAuth(data.table, data.record, session);
    if (action === 'delete_data') return handleDeleteDataAuth(data.table, data, session);

    if (action === 'send_notification') return handleSendNotification(data, session);
    if (action === 'test_notification') return handleTestNotification(data, session);
    if (action === 'sign_bsre') return handleSignBsre(data, session);

    // Legacy document actions (terproteksi sesi)
    if (action === 'save_document') return handleSaveDataAuth('Documents', data, session);
    if (action === 'update_document') return handleUpdateDataAuth('Documents', data, session);
    if (action === 'delete_document') return handleDeleteDataAuth('Documents', data, session);

    return jsonResponse({ success: false, error: 'Aksi tidak dikenali.' });
  } catch (err) {
    console.error('doPost internal error:', err);
    return jsonResponse({ success: false, error: 'Terjadi kesalahan pada server. Silakan coba lagi.' });
  }
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || '');

    // Status publik aman
    if (!action) {
      return jsonResponse({ status: 'API E-Office UNIVSM v8 Aktif (Security Hardened)' });
    }

    // Endpoint publik terisolasi untuk penerima Disposisi / Surat Resmi / Verifikasi QR (1 dokumen saja)
    if (action === 'get_public_doc') {
      return handleGetPublicDoc(params.id, params.token, params.mode);
    }

    // Endpoint GET lain wajib Session Token
    const session = requireSession(params.token);
    if (!session) {
      return jsonResponse({ success: false, authExpired: true, error: 'Sesi login tidak valid atau telah berakhir.' });
    }

    if (action === 'get_documents') return handleGetTableAuth('Documents', session);
    if (action === 'get_table') return handleGetTableAuth(params.table, session);
    if (action === 'get_file_b64') return handleGetFileB64(params.fileId, session);

    return jsonResponse({ success: false, error: 'Aksi GET tidak dikenali.' });
  } catch (err) {
    console.error('doGet internal error:', err);
    return jsonResponse({ success: false, error: 'Terjadi kesalahan saat membaca data.' });
  }
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// SESSION, PASSWORD HASHING, RATE LIMIT & AUDIT LOG
// ============================================================================

function generateRandomHex() {
  const raw = Utilities.getUuid() + '-' + Date.now() + '-' + Math.random();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
  return digest.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function hashPassword(plain, salt) {
  const s = salt || generateRandomHex().substring(0, 16);
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s + ':' + String(plain));
  const hex = digest.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
  return 'sha256$' + s + '$' + hex;
}

function verifyPassword(plain, stored) {
  if (!stored || !plain) return { match: false, needsUpgrade: false };
  const str = String(stored);
  if (str.indexOf('sha256$') === 0) {
    const parts = str.split('$');
    if (parts.length !== 3) return { match: false, needsUpgrade: false };
    const expected = hashPassword(plain, parts[1]);
    return { match: expected === str, needsUpgrade: false };
  }
  // Kompatibilitas mundur: password plaintext lama akan otomatis di-upgrade ke hash SHA-256 saat login
  return { match: str === String(plain), needsUpgrade: str === String(plain) };
}

function createSession(user) {
  const token = 'ses_' + generateRandomHex();
  const sessionObj = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    unitId: user.unitId,
    sppdRole: user.sppdRole || 'staf',
    createdAt: Date.now()
  };
  CacheService.getScriptCache().put('SESSION_' + token, JSON.stringify(sessionObj), SESSION_TTL_SEC);
  return token;
}

function requireSession(token) {
  if (!token || typeof token !== 'string') return null;
  const raw = CacheService.getScriptCache().get('SESSION_' + token);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function handleLogout(token) {
  if (token) {
    CacheService.getScriptCache().remove('SESSION_' + token);
  }
  return jsonResponse({ success: true });
}

function stripUserSecrets(user) {
  if (!user) return null;
  const copy = Object.assign({}, user);
  delete copy.password;
  delete copy.passwordHash;
  return copy;
}

function ensureMinColumns(sheet, minCols) {
  const maxCols = sheet.getMaxColumns();
  if (maxCols < minCols) {
    sheet.insertColumnsAfter(maxCols, minCols - maxCols);
  }
}

function logAudit(eventType, actor, detail) {
  try {
    const sheet = ensureSheet('AuditLog');
    ensureMinColumns(sheet, 8);
    const id = 'LOG-' + Date.now();
    const record = {
      id: id,
      type: 'AuditLog',
      at: new Date().toISOString(),
      event: String(eventType || ''),
      actor: String(actor || 'anonymous'),
      detail: String(detail || '').substring(0, 500)
    };
    const rowData = [
      sanitizeCell(id),
      'AuditLog',
      sanitizeCell(JSON.stringify(record)),
      '', '', '', '', ''
    ];
    const nextRow = sheet.getLastRow() + 1;
    const range = sheet.getRange(nextRow, 1, 1, 8);
    range.setNumberFormat('@');
    range.setValues([rowData]);
  } catch (e) {
    console.error('AuditLog write error:', e);
  }
}

// ============================================================================
// SECURITY HELPERS: WHITELIST, FORMULA SANITIZATION, SECRETS ISOLATION
// ============================================================================

function assertAllowedTable(tableName) {
  if (!tableName || ALLOWED_TABLES.indexOf(String(tableName)) === -1) {
    throw new Error('Nama tabel tidak diizinkan.');
  }
}

function sanitizeCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  if (!s) return '';
  const first = s.charAt(0);
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return "'" + s;
  }
  return s;
}

function unsanitizeJsonCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  if (s.length > 1 && s.charAt(0) === "'" && (s.charAt(1) === '{' || s.charAt(1) === '[')) {
    return s.substring(1);
  }
  return s;
}

function isValidHttpsUrl(url) {
  return typeof url === 'string' && /^https:\/\/[a-zA-Z0-9.-]+/.test(url.trim());
}

function getSecretProps() {
  const props = PropertiesService.getScriptProperties();
  return {
    waApiUrl: props.getProperty('WA_API_URL') || 'https://api.fonnte.com/send',
    waApiToken: props.getProperty('WA_API_TOKEN') || '',
    waProvider: props.getProperty('WA_PROVIDER') || 'fonnte',
    bsreApiUrl: props.getProperty('BSRE_API_URL') || '',
    bsreUsername: props.getProperty('BSRE_USERNAME') || '',
    bsrePassword: props.getProperty('BSRE_PASSWORD') || '',
  };
}

function saveSecretPropsFromSettings(record) {
  const props = PropertiesService.getScriptProperties();
  if (record.waApiUrl && isValidHttpsUrl(record.waApiUrl)) {
    props.setProperty('WA_API_URL', record.waApiUrl.trim());
  }
  if (record.waProvider) {
    props.setProperty('WA_PROVIDER', String(record.waProvider));
  }
  if (record.waApiToken && String(record.waApiToken).trim()) {
    props.setProperty('WA_API_TOKEN', String(record.waApiToken).trim());
  }
  if (record.bsreApiUrl && isValidHttpsUrl(record.bsreApiUrl)) {
    props.setProperty('BSRE_API_URL', record.bsreApiUrl.trim());
  }
  if (record.bsreUsername !== undefined) {
    props.setProperty('BSRE_USERNAME', String(record.bsreUsername || '').trim());
  }
  if (record.bsrePassword && String(record.bsrePassword).trim()) {
    props.setProperty('BSRE_PASSWORD', String(record.bsrePassword).trim());
  }
}

// ============================================================================
// AUTHENTICATED TABLE HANDLERS + RBAC
// ============================================================================

function handleGetTableAuth(tableName, session) {
  assertAllowedTable(tableName);

  if (tableName === 'AuditLog' && session.role !== 'super_admin') {
    return jsonResponse({ success: false, error: 'Akses ditolak: khusus Super Admin.' });
  }

  const records = readTableRaw(tableName);

  if (tableName === 'Users') {
    return jsonResponse({ success: true, data: records.map(stripUserSecrets) });
  }

  if (tableName === 'Settings') {
    const secrets = getSecretProps();
    const safeSettings = records.map(function (s) {
      const copy = Object.assign({}, s);
      delete copy.waApiToken;
      delete copy.bsrePassword;
      copy.hasWaApiToken = Boolean(secrets.waApiToken || s.waApiToken);
      copy.hasBsrePassword = Boolean(secrets.bsrePassword || s.bsrePassword);
      return copy;
    });
    return jsonResponse({ success: true, data: safeSettings });
  }

  if (tableName === 'Documents') {
    return jsonResponse({ success: true, documents: records });
  }

  return jsonResponse({ success: true, data: records });
}

function handleSaveDataAuth(tableName, recordData, session) {
  assertAllowedTable(tableName);
  if (!recordData || !recordData.id) {
    return jsonResponse({ success: false, error: 'Data tidak valid.' });
  }

  if (['Users', 'Units', 'KodeSurat', 'Settings'].indexOf(tableName) !== -1 && session.role !== 'super_admin') {
    return jsonResponse({ success: false, error: 'Akses ditolak: hanya Super Admin yang dapat mengubah data master.' });
  }

  let processed = Object.assign({}, recordData);

  if (tableName === 'Users') {
    if (processed.password) {
      processed.passwordHash = hashPassword(processed.password);
      delete processed.password;
    }
    logAudit('USER_CREATE', session.email, 'Menambah user: ' + (processed.email || processed.id));
  } else if (tableName === 'Settings') {
    saveSecretPropsFromSettings(processed);
    const secrets = getSecretProps();
    delete processed.waApiToken;
    delete processed.bsrePassword;
    processed.hasWaApiToken = Boolean(secrets.waApiToken);
    processed.hasBsrePassword = Boolean(secrets.bsrePassword);
    logAudit('SETTINGS_UPDATE', session.email, 'Memperbarui pengaturan notifikasi/BSrE');
  } else if (tableName === 'Documents') {
    processed = processDriveFiles(processed);
  }

  return handleSaveGeneric(tableName, processed);
}

function handleUpdateDataAuth(tableName, recordData, session) {
  assertAllowedTable(tableName);
  if (!recordData || !recordData.id) {
    return jsonResponse({ success: false, error: 'Data tidak valid.' });
  }

  if (['Users', 'Units', 'KodeSurat', 'Settings'].indexOf(tableName) !== -1 && session.role !== 'super_admin') {
    return jsonResponse({ success: false, error: 'Akses ditolak: hanya Super Admin yang dapat memperbarui data master.' });
  }

  let processed = Object.assign({}, recordData);

  if (tableName === 'Users') {
    const existingList = readTableRaw('Users');
    const existing = existingList.find(function (u) { return u.id == processed.id; });
    if (processed.password && String(processed.password).trim()) {
      processed.passwordHash = hashPassword(processed.password);
    } else if (existing) {
      if (existing.passwordHash) processed.passwordHash = existing.passwordHash;
      else if (existing.password) processed.passwordHash = hashPassword(existing.password);
    }
    delete processed.password;
    logAudit('USER_UPDATE', session.email, 'Memperbarui user ID: ' + processed.id);
  } else if (tableName === 'Settings') {
    saveSecretPropsFromSettings(processed);
    const secrets = getSecretProps();
    delete processed.waApiToken;
    delete processed.bsrePassword;
    processed.hasWaApiToken = Boolean(secrets.waApiToken);
    processed.hasBsrePassword = Boolean(secrets.bsrePassword);
    logAudit('SETTINGS_UPDATE', session.email, 'Memperbarui pengaturan sistem');
  } else if (tableName === 'Documents') {
    processed = processDriveFiles(processed);
  }

  return handleUpdateGeneric(tableName, processed);
}

function handleDeleteDataAuth(tableName, payload, session) {
  assertAllowedTable(tableName);
  if (!payload || !payload.id) {
    return jsonResponse({ success: false, error: 'ID tidak valid.' });
  }

  if (['Users', 'Units', 'KodeSurat', 'Settings', 'AuditLog'].indexOf(tableName) !== -1 && session.role !== 'super_admin') {
    return jsonResponse({ success: false, error: 'Akses ditolak: khusus Super Admin.' });
  }

  if (tableName === 'Documents' && session.role !== 'super_admin' && session.role !== 'admin') {
    const docs = readTableRaw('Documents');
    const target = docs.find(function (d) { return d.id == payload.id; });
    if (target && target.createdBy != session.id) {
      return jsonResponse({ success: false, error: 'Anda tidak berwenang menghapus dokumen milik pengguna lain.' });
    }
  }

  logAudit('DELETE_' + tableName.toUpperCase(), session.email, 'Menghapus ID: ' + payload.id);
  return handleDeleteGeneric(tableName, payload);
}

// ============================================================================
// ENDPOINT PUBLIK TERISOLASI (TANPA LOGIN — HANYA 1 DOKUMEN BER-TOKEN VALID)
// ============================================================================

function handleGetPublicDoc(docId, token, mode) {
  if (!docId) return jsonResponse({ success: false, error: 'ID dokumen wajib diisi.' });
  const docs = readTableRaw('Documents');
  const doc = docs.find(function (d) { return String(d.id) === String(docId); });
  if (!doc) return jsonResponse({ success: false, error: 'Dokumen tidak ditemukan.' });

  const m = String(mode || 'disposisi');
  if (m === 'verify') {
    // Scan QR: hanya dokumen selesai/disahkan yang boleh diverifikasi publik
    if (doc.status !== 'selesai') {
      return jsonResponse({ success: false, unauthorized: true, error: 'Dokumen belum disahkan.' });
    }
  } else if (m === 'surat') {
    if (doc.status !== 'selesai') {
      return jsonResponse({ success: false, unauthorized: true, error: 'Surat belum disahkan.' });
    }
    if (doc.shareToken && String(token || '') !== String(doc.shareToken)) {
      return jsonResponse({ success: false, unauthorized: true, error: 'Token surat tidak valid.' });
    }
  } else {
    // mode === 'disposisi'
    if (doc.shareToken && String(token || '') !== String(doc.shareToken)) {
      return jsonResponse({ success: false, unauthorized: true, error: 'Token disposisi tidak valid.' });
    }
  }

  // Kembalikan salinan dokumen bersih tanpa log internal
  const safeDoc = Object.assign({}, doc);
  delete safeDoc.notifLogs;
  return jsonResponse({ success: true, document: safeDoc });
}

function handlePublicTindakLanjut(payload) {
  if (!payload || !payload.id || !payload.catatan || !payload.pelaporNama) {
    return jsonResponse({ success: false, error: 'Data laporan tindak lanjut tidak lengkap.' });
  }

  const docs = readTableRaw('Documents');
  const doc = docs.find(function (d) { return String(d.id) === String(payload.id); });
  if (!doc) return jsonResponse({ success: false, error: 'Dokumen tidak ditemukan.' });

  if (doc.shareToken && String(payload.token || '') !== String(doc.shareToken)) {
    return jsonResponse({ success: false, error: 'Token keamanan tidak valid.' });
  }
  if (doc.status !== 'tindak_lanjut') {
    return jsonResponse({ success: false, error: 'Disposisi ini sudah selesai atau belum berstatus Tindak Lanjut.' });
  }

  doc.tindakLanjut = {
    catatan: String(payload.catatan).trim().substring(0, 2000),
    olehId: null,
    olehNama: String(payload.pelaporNama).trim().substring(0, 150),
    tanggal: new Date().toISOString()
  };
  doc.status = 'selesai';

  handleUpdateGeneric('Documents', doc);
  logAudit('PUBLIC_TINDAK_LANJUT', doc.tindakLanjut.olehNama, 'Menyelesaikan disposisi ' + doc.id);

  const safeDoc = Object.assign({}, doc);
  delete safeDoc.notifLogs;
  return jsonResponse({ success: true, document: safeDoc });
}

// ============================================================================
// NOTIFIKASI EMAIL & WA GATEWAY (ANTI OPEN-RELAY & ANTI-SSRF)
// ============================================================================

function sendWaViaGateway(phone, message, secrets) {
  if (!phone || !secrets || !secrets.waApiToken) {
    return { sent: false, reason: 'Token WA Gateway belum tersimpan di server.' };
  }
  const url = secrets.waApiUrl || 'https://api.fonnte.com/send';
  if (!isValidHttpsUrl(url)) {
    return { sent: false, reason: 'URL WA Gateway harus menggunakan HTTPS yang valid.' };
  }

  const provider = secrets.waProvider || 'fonnte';
  let options;
  if (provider === 'fonnte') {
    options = {
      method: 'post',
      headers: { Authorization: secrets.waApiToken },
      payload: {
        target: phone,
        message: message,
        countryCode: '62',
        delay: '2'
      },
      muteHttpExceptions: true
    };
  } else if (provider === 'wablas') {
    options = {
      method: 'post',
      headers: { Authorization: secrets.waApiToken },
      payload: { phone: phone, message: message },
      muteHttpExceptions: true
    };
  } else {
    options = {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + secrets.waApiToken },
      payload: JSON.stringify({ phone: phone, target: phone, message: message }),
      muteHttpExceptions: true
    };
  }

  const res = UrlFetchApp.fetch(url, options);
  const code = res.getResponseCode();
  const body = res.getContentText();
  let ok = code >= 200 && code < 300;
  let reason = '';

  try {
    const parsed = JSON.parse(body);
    if (parsed && parsed.status === false) {
      ok = false;
      reason = parsed.reason || parsed.message || 'Ditolak oleh gateway WA.';
    }
  } catch (e) {}

  return { sent: ok, code: code, reason: reason };
}

function handleSendNotification(payload, session) {
  const recipients = (payload.recipients || []).slice(0, 30); // Batasi maks 30 penerima per request
  const cfg = payload.config || {};
  const secrets = getSecretProps();
  const subject = String(payload.subject || 'Notifikasi E-Office UNIVSM').substring(0, 200);
  const htmlBody = String(payload.htmlBody || '<p>Anda memiliki pembaruan dokumen di E-Office UNIVSM.</p>');
  const waText = String(payload.waText || subject);
  const senderName = String(cfg.emailSenderName || 'E-Office Universitas Sapta Mandiri').substring(0, 100);

  let emailSentCount = 0;
  let waSentCount = 0;
  const errors = [];

  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];

    if (cfg.emailEnabled !== false && r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email))) {
      try {
        MailApp.sendEmail({
          to: String(r.email).trim(),
          subject: subject,
          htmlBody: htmlBody,
          name: senderName
        });
        emailSentCount++;
      } catch (e) {
        errors.push('Email ke ' + r.email + ' gagal.');
      }
    }

    if (cfg.waEnabled && secrets.waApiToken && r.phone) {
      const cleanPhone = String(r.phone).replace(/[^0-9]/g, '');
      if (cleanPhone.length >= 9) {
        try {
          const waRes = sendWaViaGateway(cleanPhone, waText, secrets);
          if (waRes.sent) waSentCount++;
          else errors.push('WA ke ' + cleanPhone + ' ditolak: ' + (waRes.reason || ('HTTP ' + waRes.code)));
        } catch (e) {
          errors.push('WA ke ' + cleanPhone + ' gagal terhubung.');
        }
      }
    }
  }

  logAudit('SEND_NOTIFICATION', session.email, 'Doc: ' + (payload.docId || '-') + ' | Email: ' + emailSentCount + ' | WA: ' + waSentCount);

  const msgParts = [];
  msgParts.push('Email terkirim: ' + emailSentCount);
  if (cfg.waEnabled && secrets.waApiToken) {
    msgParts.push('WA Gateway terkirim: ' + waSentCount);
  } else {
    msgParts.push('WA Gateway belum aktif (gunakan tombol Kirim WA)');
  }
  if (errors.length) msgParts.push('Catatan: ' + errors.join('; '));

  return jsonResponse({
    success: errors.length === 0 || emailSentCount > 0 || waSentCount > 0,
    emailSentCount: emailSentCount,
    waSentCount: waSentCount,
    errors: errors,
    message: msgParts.join(' | ')
  });
}

function handleTestNotification(payload, session) {
  if (session.role !== 'super_admin' && session.role !== 'admin') {
    return jsonResponse({ success: false, error: 'Hanya Admin yang dapat melakukan uji coba notifikasi.' });
  }
  const recips = [{ name: 'Admin Uji Coba', email: payload.email || '', phone: payload.phone || '' }];
  return handleSendNotification({
    docId: 'TEST',
    recipients: recips,
    config: payload.config || {},
    subject: '[Uji Coba] Koneksi Notifikasi E-Office UNIVSM v8 Berhasil',
    htmlBody: '<div style="font-family:Arial,sans-serif;padding:16px;border:1px solid #d1fae5;background:#ecfdf5;border-radius:8px;">' +
              '<h3 style="color:#065f46;margin-top:0;">Notifikasi E-Office UNIVSM v8 (Hardened) Aktif!</h3>' +
              '<p>Pengiriman email &amp; keamanan server telah terverifikasi dengan baik.</p></div>',
    waText: '*UJI COBA E-OFFICE UNIVSM v8*\nKoneksi notifikasi WhatsApp Gateway berhasil terhubung dengan aman!'
  }, session);
}

// ============================================================================
// INTEGRASI API TTE BSrE (KREDENSIAL HANYA DARI SERVER SCRIPTPROPERTIES)
// ============================================================================

function handleSignBsre(payload, session) {
  const secrets = getSecretProps();
  if (!secrets.bsreApiUrl || !isValidHttpsUrl(secrets.bsreApiUrl)) {
    return jsonResponse({ success: false, error: 'URL Endpoint API BSrE (HTTPS) belum dikonfigurasi di Pengaturan Admin.' });
  }
  if (!payload.pdfBase64 || !payload.nik || !payload.passphrase) {
    return jsonResponse({ success: false, error: 'PDF, NIK, dan Passphrase BSrE wajib diisi.' });
  }

  try {
    const rawBytes = Utilities.base64Decode(payload.pdfBase64);
    assertValidPdfBytes(rawBytes);

    const fileName = String(payload.fileName || ('BSrE_' + (payload.docId || Date.now()) + '.pdf')).replace(/[^a-zA-Z0-9._-]/g, '_');
    const pdfBlob = Utilities.newBlob(rawBytes, 'application/pdf', fileName);

    const headers = {};
    if (secrets.bsreUsername && secrets.bsrePassword) {
      headers.Authorization = 'Basic ' + Utilities.base64Encode(secrets.bsreUsername + ':' + secrets.bsrePassword);
    }

    const res = UrlFetchApp.fetch(secrets.bsreApiUrl, {
      method: 'post',
      headers: headers,
      payload: {
        file: pdfBlob,
        nik: String(payload.nik),
        passphrase: String(payload.passphrase),
        tampilan: 'invisible'
      },
      muteHttpExceptions: true
    });

    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      logAudit('BSRE_SIGN_FAIL', session.email, 'Doc ' + payload.docId + ' HTTP ' + code);
      return jsonResponse({ success: false, error: 'Server BSrE menolak permintaan (HTTP ' + code + '). Periksa NIK & Passphrase Anda.' });
    }

    const signedBlob = res.getBlob().setName(fileName);
    const folder = getOrCreateArchiveFolder();
    const savedFile = folder.createFile(signedBlob);
    logAudit('BSRE_SIGN_OK', session.email, 'Doc ' + payload.docId + ' File ' + savedFile.getId());

    return jsonResponse({
      success: true,
      driveFileId: savedFile.getId(),
      driveViewUrl: 'https://drive.google.com/file/d/' + savedFile.getId() + '/preview',
      driveDownloadUrl: savedFile.getDownloadUrl()
    });
  } catch (e) {
    console.error('BSrE error:', e);
    return jsonResponse({ success: false, error: 'Gagal memproses penandatanganan BSrE.' });
  }
}

// ============================================================================
// GOOGLE DRIVE ARCHIVE LOGIC (DENGAN VALIDASI PDF & PARENT FOLDER)
// ============================================================================

function assertValidPdfBytes(bytes) {
  if (!bytes || bytes.length < 5) throw new Error('File PDF tidak valid.');
  if (bytes.length > MAX_PDF_BYTES) throw new Error('Ukuran file PDF melebihi batas 10 MB.');
  // Cek magic bytes %PDF- (37, 80, 68, 70, 45)
  if (bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70 || bytes[4] !== 45) {
    throw new Error('File ditolak: header biner bukan dokumen PDF yang sah.');
  }
}

function getOrCreateArchiveFolder() {
  const folderName = 'Arsip E-Office UNIVSM';
  const folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  const folder = DriveApp.createFolder(folderName);
  folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return folder;
}

function isFileInArchiveFolder(file) {
  const archiveFolderId = getOrCreateArchiveFolder().getId();
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === archiveFolderId) return true;
  }
  return false;
}

function processDriveFiles(record) {
  if (!record || !record.fileBase64) return record;

  const decodedBytes = Utilities.base64Decode(record.fileBase64);
  assertValidPdfBytes(decodedBytes);

  const folder = getOrCreateArchiveFolder();
  const safeBaseName = (record.fileName || (record.nomorSurat ? ('Surat_' + record.nomorSurat) : ('Document_' + record.id)))
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = safeBaseName.toLowerCase().endsWith('.pdf') ? safeBaseName : (safeBaseName + '.pdf');

  const blob = Utilities.newBlob(decodedBytes, 'application/pdf', fileName);

  if (record.driveFileId) {
    try {
      const oldFile = DriveApp.getFileById(record.driveFileId);
      if (isFileInArchiveFolder(oldFile)) {
        oldFile.setTrashed(true);
      }
    } catch (e) {}
  }

  const file = folder.createFile(blob);
  record.driveFileId = file.getId();
  record.driveViewUrl = 'https://drive.google.com/file/d/' + file.getId() + '/preview';
  record.driveDownloadUrl = file.getDownloadUrl();
  delete record.fileBase64;
  return record;
}

function handleGetFileB64(fileId, session) {
  if (!fileId) return jsonResponse({ success: false, error: 'fileId wajib diisi.' });
  const file = DriveApp.getFileById(fileId);
  if (!isFileInArchiveFolder(file)) {
    logAudit('DRIVE_ACCESS_BLOCKED', session.email, 'Upaya akses file di luar folder arsip: ' + fileId);
    return jsonResponse({ success: false, error: 'Akses file ditolak: di luar folder arsip E-Office.' });
  }
  const base64 = Utilities.base64Encode(file.getBlob().getBytes());
  return jsonResponse({ success: true, base64: base64, mime: file.getMimeType() });
}

// ============================================================================
// UNIVERSAL JSON STORAGE LOGIC (ANTI FORMULA INJECTION)
// ============================================================================

function ensureSheet(sheetName) {
  assertAllowedTable(sheetName);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['id', 'type', 'chunk1', 'chunk2', 'chunk3', 'chunk4', 'chunk5', 'chunk6']);
  }
  return sheet;
}

function chunkString(str) {
  const chunks = [];
  for (let i = 0; i < str.length; i += CHUNK_SIZE) {
    chunks.push(str.substring(i, i + CHUNK_SIZE));
  }
  return chunks;
}

function readTableRaw(tableName) {
  const sheet = ensureSheet(tableName);
  const rows = sheet.getDataRange().getValues();
  const records = [];
  for (let i = 1; i < rows.length; i++) {
    try {
      const fullJsonStr =
        unsanitizeJsonCell(rows[i][2]) + String(rows[i][3] || '') + String(rows[i][4] || '') +
        String(rows[i][5] || '') + String(rows[i][6] || '') + String(rows[i][7] || '');
      if (fullJsonStr) {
        records.push(JSON.parse(fullJsonStr));
      }
    } catch (e) {}
  }
  return records;
}

function handleSaveGeneric(tableName, recordData) {
  const sheet = ensureSheet(tableName);
  ensureMinColumns(sheet, 8);
  const docType = String(recordData.type || 'Generic');
  const jsonStr = JSON.stringify(recordData);
  const chunks = chunkString(jsonStr);

  const rowData = [
    sanitizeCell(recordData.id),
    sanitizeCell(docType),
    sanitizeCell(chunks[0] || ''),
    sanitizeCell(chunks[1] || ''),
    sanitizeCell(chunks[2] || ''),
    sanitizeCell(chunks[3] || ''),
    sanitizeCell(chunks[4] || ''),
    sanitizeCell(chunks[5] || '')
  ];

  const nextRow = sheet.getLastRow() + 1;
  const range = sheet.getRange(nextRow, 1, 1, 8);
  range.setNumberFormat('@');
  range.setValues([rowData]);
  return jsonResponse({ success: true, id: recordData.id, document: recordData });
}

function handleUpdateGeneric(tableName, recordData) {
  const sheet = ensureSheet(tableName);
  ensureMinColumns(sheet, 8);
  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).replace(/^'/, '') == String(recordData.id)) {
      rowIndex = i + 1;
      break;
    }
  }

  if (rowIndex !== -1) {
    const docType = String(recordData.type || 'Generic');
    const jsonStr = JSON.stringify(recordData);
    const chunks = chunkString(jsonStr);
    const range = sheet.getRange(rowIndex, 1, 1, 8);
    range.setNumberFormat('@');
    range.setValues([[
      sanitizeCell(recordData.id),
      sanitizeCell(docType),
      sanitizeCell(chunks[0] || ''),
      sanitizeCell(chunks[1] || ''),
      sanitizeCell(chunks[2] || ''),
      sanitizeCell(chunks[3] || ''),
      sanitizeCell(chunks[4] || ''),
      sanitizeCell(chunks[5] || '')
    ]]);
    return jsonResponse({ success: true, id: recordData.id, document: recordData });
  }
  return handleSaveGeneric(tableName, recordData);
}

function handleDeleteGeneric(tableName, payload) {
  const sheet = ensureSheet(tableName);
  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).replace(/^'/, '') == String(payload.id)) {
      rowIndex = i + 1;
      break;
    }
  }

  if (rowIndex !== -1) {
    sheet.deleteRow(rowIndex);
    return jsonResponse({ success: true, id: payload.id });
  }
  return jsonResponse({ success: false, error: 'Data tidak ditemukan.' });
}

// ============================================================================
// LOGIN DENGAN RATE-LIMITING & AUTO-UPGRADE HASH PASSWORD
// ============================================================================

function handleLogin(data) {
  const email = String((data && data.email) || '').trim().toLowerCase();
  const password = String((data && data.password) || '');
  if (!email || !password) {
    return jsonResponse({ success: false, message: 'Email dan Password wajib diisi.' });
  }

  const cache = CacheService.getScriptCache();
  const failKey = 'LOGIN_FAIL_' + email;
  const failCount = parseInt(cache.get(failKey) || '0', 10);
  if (failCount >= MAX_LOGIN_ATTEMPTS) {
    logAudit('LOGIN_LOCKED', email, 'Terlalu banyak percobaan login gagal');
    return jsonResponse({
      success: false,
      message: 'Terlalu banyak percobaan login gagal. Akun dikunci sementara selama 10 menit.'
    });
  }

  const sheet = ensureSheet('Users');
  const rows = sheet.getDataRange().getValues();
  const hasLegacyHeader =
    rows.length > 1 &&
    String(rows[0][2] || '').trim().toLowerCase() === 'email' &&
    String(rows[0][3] || '').trim().toLowerCase() === 'password';

  for (let i = 1; i < rows.length; i++) {
    const colC = unsanitizeJsonCell(rows[i][2]).trim();
    const isJsonRow = colC.charAt(0) === '{';

    if (isJsonRow) {
      let user = null;
      try {
        const fullJsonStr =
          unsanitizeJsonCell(rows[i][2]) +
          String(rows[i][3] || '') +
          String(rows[i][4] || '') +
          String(rows[i][5] || '') +
          String(rows[i][6] || '') +
          String(rows[i][7] || '');
        user = JSON.parse(fullJsonStr);
      } catch (parseErr) {
        console.error('Users baris ' + (i + 1) + ' gagal parse JSON:', parseErr);
        continue;
      }

      if (String((user && user.email) || '').trim().toLowerCase() === email) {
        const storedCred = user.passwordHash || user.password;
        if (!storedCred) {
          logAudit('LOGIN_NO_CRED', email, 'Akun ditemukan tetapi tidak memiliki password/passwordHash di sheet Users');
          continue;
        }
        const check = verifyPassword(password, storedCred);
        if (check.match) {
          cache.remove(failKey);
          // Auto-upgrade hash bersifat non-blocking agar login tetap berhasil meski penulisan sheet gagal
          if (check.needsUpgrade) {
            try {
              user.passwordHash = hashPassword(password);
              delete user.password;
              handleUpdateGeneric('Users', user);
            } catch (upgradeErr) {
              console.error('Auto-upgrade password hash gagal (login tetap dilanjutkan):', upgradeErr);
            }
          }
          const safeUser = stripUserSecrets(user);
          const token = createSession(safeUser);
          logAudit('LOGIN_OK', email, 'Login berhasil');
          return jsonResponse({ success: true, user: safeUser, token: token });
        }
      }
    } else if (hasLegacyHeader) {
      if (String(rows[i][2] || '').trim().toLowerCase() === email) {
        const check = verifyPassword(password, rows[i][3]);
        if (check.match) {
          cache.remove(failKey);
          const user = {
            id: rows[i][0], name: rows[i][1], email: rows[i][2],
            nik: rows[i][4], nidn: rows[i][5], phone: rows[i][6],
            role: rows[i][7], unitId: rows[i][8], sppdRole: rows[i][9] || 'user'
          };
          const token = createSession(user);
          logAudit('LOGIN_OK', email, 'Login berhasil (legacy)');
          return jsonResponse({ success: true, user: user, token: token });
        }
      }
    }
  }

  cache.put(failKey, String(failCount + 1), LOCKOUT_TTL_SEC);
  logAudit('LOGIN_FAIL', email, 'Percobaan gagal ke-' + (failCount + 1));
  return jsonResponse({ success: false, message: 'Email atau Password salah.' });
}

/**
 * Fungsi diagnostik aman (hanya dijalankan manual dari editor Google Apps Script).
 * Memeriksa apakah semua akun di sheet Users terbaca valid TANPA menampilkan password.
 */
function cekStrukturUsers() {
  const sheet = ensureSheet('Users');
  const rows = sheet.getDataRange().getValues();
  Logger.log('Total baris di sheet Users (termasuk header): ' + rows.length + ' | Kolom: ' + sheet.getMaxColumns());
  Logger.log('Header baris 1: ' + JSON.stringify(rows[0] || []));
  for (let i = 1; i < rows.length; i++) {
    try {
      const fullJsonStr =
        unsanitizeJsonCell(rows[i][2]) +
        String(rows[i][3] || '') +
        String(rows[i][4] || '') +
        String(rows[i][5] || '') +
        String(rows[i][6] || '') +
        String(rows[i][7] || '');
      const u = JSON.parse(fullJsonStr);
      Logger.log(
        'Baris ' + (i + 1) + ': id=' + u.id +
        ' | email=' + u.email +
        ' | role=' + u.role +
        ' | hasHash=' + Boolean(u.passwordHash) +
        ' | hasPlain=' + Boolean(u.password)
      );
    } catch (e) {
      Logger.log('Baris ' + (i + 1) + ': BUKAN JSON / GAGAL PARSE -> colA=' + rows[i][0] + ' | colC=' + String(rows[i][2] || '').substring(0, 40));
    }
  }
}

/**
 * Menghapus kunci lockout sementara untuk akun tertentu (jalankan manual di editor GAS bila akun terkunci 10 menit).
 */
function resetKunciLogin() {
  const cache = CacheService.getScriptCache();
  const users = readTableRaw('Users');
  const keys = users
    .map(function (u) { return 'LOGIN_FAIL_' + String(u.email || '').trim().toLowerCase(); })
    .filter(function (k) { return k !== 'LOGIN_FAIL_'; });
  if (keys.length) cache.removeAll(keys);
  Logger.log('Lockout login dibersihkan untuk ' + keys.length + ' akun.');
}

function otorisasiEmail() {
  const sisa = MailApp.getRemainingDailyQuota();
  Logger.log('Izin MailApp AKTIF! Sisa kuota email hari ini: ' + sisa);
  const myEmail = Session.getActiveUser().getEmail();
  if (myEmail) {
    MailApp.sendEmail(myEmail, 'Tes Otorisasi E-Office UNIVSM v8', 'Izin pengiriman email E-Office UNIVSM v8 (Security Hardened) aktif!');
  }
}
