// Guards protected /admin routes by checking the stored user and validating the session with GET /admin/session.
// An invalid session is not rendered; the API client clears it and redirects to login on an authenticated 401.
import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { adminApi } from '../services/api'
import { clearAuth, getToken, getUser, isTokenExpired } from '../services/auth'

export default function ProtectedRoute() {
  const location = useLocation()
  const user = getUser()
  const token = getToken()
  const tokenExpired = Boolean(token && isTokenExpired(token))
  const [checking, setChecking] = useState(Boolean(user))
  const [valid, setValid] = useState(false)

  useEffect(() => {
    if (!user || user.role !== 'admin') {
      setChecking(false)
      return
    }
    // A cached user is only a hint; the backend session endpoint decides whether it remains valid.
    adminApi.getSession().then(() => setValid(true)).catch(() => setValid(false)).finally(() => setChecking(false))
  }, [user?.id])

  if (tokenExpired) {
    clearAuth()
    return <Navigate to="/admin/login" replace state={{ message: 'Session expired, please sign in again' }} />
  }
  if (!user || user.role !== 'admin' || !token) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />
  }
  if (checking) return <div className="admin-auth-loading">Checking session...</div>
  if (!valid) return null
  return <Outlet />
}
