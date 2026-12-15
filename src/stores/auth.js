import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { gasPost, setSessionToken, getSessionToken } from '../api/gasClient.js'
import { clearAllSwrCaches, trackWrite } from '../composables/useSyncStatus.js'

// Daftar profil awal TANPA password plaintext di kode client (keamanan OWASP A02/A07)
// Validasi login & penyimpanan hash password ditangani di backend GAS v8
const FALLBACK_PUBLIC_PROFILES = [
  { id: 99, name: 'Super Admin', nik: '9999999999999999', jabatan: 'Administrator Sistem', sppdRole: 'staf', unitId: 'rektor', email: 'admin@univsm.ac.id', phone: '083167495307', avatar: 'SA', role: 'super_admin' },
  { id: 1, name: 'Abdul Hamid, S.Kom., M.M., M.Kom.', nik: '711018210693', nidn: '1101018501', jabatan: 'Rektor', sppdRole: 'rektor', unitId: 'rektor', email: 'rektor@univsm.ac.id', phone: '081352126907', avatar: 'AH', role: 'pimpinan' },
]

function sanitizeUser(u) {
  if (!u) return null
  const clean = { ...u }
  delete clean.password
  delete clean.passwordHash
  return clean
}

export const useAuthStore = defineStore('auth', () => {
  const users = ref([...FALLBACK_PUBLIC_PROFILES])
  const currentUser = ref(null)
  const lastLoginError = ref('')

  const isAuthenticated = computed(() => currentUser.value !== null)
  const isAdmin = computed(() => currentUser.value?.role === 'super_admin')
  const isUnitAdmin = computed(() => currentUser.value?.role === 'admin')
  const isPimpinan = computed(() => currentUser.value?.role === 'pimpinan')
  const isRegularUser = computed(() => currentUser.value?.role === 'user')

  // Login terverifikasi di server GAS (menerbitkan session token & melindungi password)
  async function loginWithCredentials(email, password) {
    lastLoginError.value = ''
    try {
      const res = await gasPost('login', {
        email: String(email || '').trim().toLowerCase(),
        password: String(password || ''),
      })

      if (res && res.success && res.user) {
        const cleanUser = sanitizeUser(res.user)
        currentUser.value = cleanUser
        localStorage.setItem('eoffice_user', JSON.stringify(cleanUser))
        if (res.token) {
          setSessionToken(res.token)
        }
        // Muat daftar pengguna (tanpa field password) setelah sesi aktif
        fetchUsers()
        return true
      } else if (res && (res.message || res.error)) {
        lastLoginError.value = res.message || res.error
      } else {
        lastLoginError.value = 'Email atau Password salah. Silakan coba lagi.'
      }
    } catch {
      lastLoginError.value = 'Gagal menghubungi server autentikasi.'
    }
    return false
  }

  function logout() {
    const token = getSessionToken()
    if (token) {
      gasPost('logout', {}).catch(() => {})
    }
    currentUser.value = null
    setSessionToken('')
    clearAllSwrCaches()
    localStorage.removeItem('eoffice_user')
    users.value = [...FALLBACK_PUBLIC_PROFILES]
  }

  function restoreSession() {
    const saved = localStorage.getItem('eoffice_user')
    if (saved) {
      try {
        currentUser.value = sanitizeUser(JSON.parse(saved))
      } catch {
        localStorage.removeItem('eoffice_user')
      }
    }
  }

  const isFetchingUsers = ref(false)

  async function fetchUsers() {
    // Hanya muat daftar user jika sudah login (jangan bocorkan data user ke pengunjung tanpa login)
    if (!currentUser.value) return
    isFetchingUsers.value = true
    try {
      const res = await gasPost('get_table', { table: 'Users' })
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        users.value = res.data.map(sanitizeUser)
      }
    } catch {
      // fallback ke profil memori
    } finally {
      isFetchingUsers.value = false
    }
  }

  // --- CRUD Users for Admin ---
  async function addUser(userData) {
    const newId = Math.max(...users.value.map(u => Number(u.id) || 0), 0) + 1
    const payload = {
      ...userData,
      id: newId,
      email: String(userData.email || '').trim().toLowerCase(),
      avatar: (userData.name || 'US').split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
    }
    // Simpan versi bersih tanpa password di state lokal
    users.value.push(sanitizeUser(payload))
    trackWrite(gasPost('save_data', { table: 'Users', record: payload }), 'User ditambahkan')
  }

  async function updateUser(id, userData) {
    const idx = users.value.findIndex(u => u.id === id)
    if (idx !== -1) {
      const payload = {
        ...users.value[idx],
        ...userData,
        email: String(userData.email || users.value[idx].email || '').trim().toLowerCase(),
      }
      // Jika password dikosongkan saat edit, jangan timpa hash password yang ada di server
      if (!payload.password || !String(payload.password).trim()) {
        delete payload.password
      }
      users.value[idx] = sanitizeUser(payload)
      trackWrite(gasPost('update_data', { table: 'Users', record: payload }), 'Data user diperbarui')
      if (currentUser.value?.id === id) {
        currentUser.value = sanitizeUser(users.value[idx])
        localStorage.setItem('eoffice_user', JSON.stringify(currentUser.value))
      }
    }
  }

  async function deleteUser(id) {
    users.value = users.value.filter(u => u.id !== id)
    trackWrite(gasPost('delete_data', { table: 'Users', id }), 'User dihapus')
  }

  restoreSession()
  if (currentUser.value) {
    fetchUsers()
  }

  const MOCK_USERS = computed(() => users.value)

  return {
    users,
    currentUser,
    lastLoginError,
    isAuthenticated,
    isAdmin,
    isUnitAdmin,
    isPimpinan,
    isRegularUser,
    fetchUsers,
    loginWithCredentials,
    logout,
    MOCK_USERS,
    addUser,
    updateUser,
    deleteUser
  }
})
