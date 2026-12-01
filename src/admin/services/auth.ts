// Stores the admin token and user in sessionStorage for the current browser tab; it does not call the backend.
import type { AdminUser } from '../types'

const tokenKey = 'mits-admin-token'
const userKey = 'mits-admin-user'

// Reads the current tab's token for authenticated API requests.
export function getToken() {
  return sessionStorage.getItem(tokenKey)
}

// Treat malformed or expired JWTs as unusable before making an admin API request.
export function isTokenExpired(token: string) {
  try {
    const encodedPayload = token.split('.')[1]
    if (!encodedPayload) return true
    const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { exp?: unknown }
    return typeof payload.exp !== 'number' || payload.exp <= Date.now() / 1000
  } catch {
    return true
  }
}

// Clears malformed cached user data rather than treating it as a valid session.
export function getUser(): AdminUser | null {
  const stored = sessionStorage.getItem(userKey)
  if (!stored) return null

  try {
    return JSON.parse(stored) as AdminUser
  } catch {
    clearAuth()
    return null
  }
}

// Keeps the token and identity together in tab-scoped storage after login.
export function setAuth(token: string, user: AdminUser) {
  sessionStorage.setItem(tokenKey, token)
  sessionStorage.setItem(userKey, JSON.stringify(user))
}

// Removes both cached values when signing out or when the backend rejects the session.
export function clearAuth() {
  sessionStorage.removeItem(tokenKey)
  sessionStorage.removeItem(userKey)
}
