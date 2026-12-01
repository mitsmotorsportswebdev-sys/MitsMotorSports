// Shared shell for protected /admin routes; navigation links map directly to their admin routes.
// The admin-active class is scoped to this shell so only admin pages reserve a stable scrollbar gutter.
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CalendarDays, FolderKanban, GraduationCap, History, Image, LayoutDashboard, LockKeyhole, LogOut, Menu, PanelLeftClose, UsersRound, X } from 'lucide-react'
import { adminApi } from '../services/api'
import { clearAuth, getUser } from '../services/auth'
import '../styles/admin.css'

// Each sidebar path is also the destination used to resolve the current header label.
const navigation = [
  { label: 'Overview', path: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Events', path: '/admin/events', icon: CalendarDays },
  { label: 'Projects', path: '/admin/projects', icon: FolderKanban },
  { label: 'Team', path: '/admin/team', icon: UsersRound },
  { label: 'Alumni', path: '/admin/alumni', icon: GraduationCap },
  { label: 'Legacy', path: '/admin/legacy', icon: History },
  { label: 'Gallery', path: '/admin/gallery', icon: Image },
  { label: 'Security', path: '/admin/security', icon: LockKeyhole },
]

export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const user = getUser()
  const current = navigation.find((item) => item.end ? location.pathname === item.path : location.pathname.startsWith(item.path))

  useEffect(() => {
    // Keep the scrollbar gutter stable while the admin layout is mounted, without affecting public pages.
    document.documentElement.classList.add('admin-active')
    return () => document.documentElement.classList.remove('admin-active')
  }, [])

  // Revokes all devices before clearing this tab and returning to login.
  async function logout() {
    try {
      await adminApi.logout()
    } catch (error) {
      console.error('Admin logout request failed; clearing this browser session.', error)
    } finally {
      clearAuth()
      navigate('/admin/login', { replace: true })
    }
  }

  return (
    <div className="admin-shell">
      <button className="admin-mobile-toggle" aria-label="Open admin navigation" onClick={() => setOpen(true)}>
        <Menu size={20} />
      </button>
      {open && <button className="admin-backdrop" aria-label="Close admin navigation" onClick={() => setOpen(false)} />}
      <aside className={`admin-sidebar ${open ? 'is-open' : ''}`}>
        <div className="admin-brand">
          <img className="admin-brand-logo" src="/images/about/faviconLogo.png" alt="MITS Motorsports" />
          <button className="admin-close-button" aria-label="Close admin navigation" onClick={() => setOpen(false)}><X size={18} /></button>
        </div>
        <div className="admin-sidebar-label">Workspace</div>
        <nav className="admin-nav">
          {navigation.map(({ label, path, icon: Icon, end }) => (
            <NavLink key={path} to={path} end={end} onClick={() => setOpen(false)} className={({ isActive }) => isActive ? 'is-active' : ''}>
              <Icon size={17} /> <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <div className="admin-user-chip"><span className="admin-avatar">{user?.email?.slice(0, 1).toUpperCase() || 'A'}</span><span>{user?.email || 'Admin'}</span></div>
          <button className="admin-logout" onClick={logout}><LogOut size={16} /> Sign out</button>
        </div>
      </aside>
      <section className="admin-main">
        <header className="admin-header">
          <div><span className="admin-eyebrow">MITS MOTORSPORTS / ADMIN</span><h1>{current?.label || 'Overview'}</h1></div>
          <div className="admin-header-meta"><span className="admin-live-dot" /> <span>{user?.email}</span><button className="admin-collapse" aria-label="Open navigation" onClick={() => setOpen(true)}><PanelLeftClose size={18} /></button></div>
        </header>
        <main className="admin-content"><Outlet /></main>
      </section>
    </div>
  )
}
