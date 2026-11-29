// Admin API client for /admin endpoints; VITE_API_URL overrides the localhost API default.
// Relative backend image paths use the configured API origin when it is absolute; absolute, blob, and data URLs are preserved.
// Authenticated requests attach the session token; API errors retain status/field details, and authenticated 401 responses clear auth and redirect to login.
import { clearAuth, getToken } from './auth'
import type {
  AdminEvent,
  AdminUser,
  ApiEnvelope,
  AuthResponse,
  GalleryItem,
  ImageAsset,
  LegacyItem,
  Project,
} from '../types'

const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '')

// Resolves backend-relative image paths without rewriting URLs that already have their own origin.
export function resolveImageUrl(url?: string | null): string {
  if (!url) return ''
  if (/^https?:\/\//i.test(url) || url.startsWith('blob:') || url.startsWith('data:')) return url
  if (!apiUrl) return url
  if (/^https?:\/\//i.test(apiUrl)) {
    try {
      const parsed = new URL(apiUrl)
      const origin = parsed.origin
      if (url.startsWith('/')) {
        const apiPath = parsed.pathname.replace(/\/$/, '')
        if (apiPath && (url === apiPath || url.startsWith(`${apiPath}/`))) {
          return `${origin}${url}`
        }
        return `${origin}${apiPath}${url}`
      }
      return `${origin}/${url}`
    } catch {
      return url
    }
  }
  return url
}

export class ApiError extends Error {
  status: number
  fields?: Record<string, string[]>

  constructor(message: string, status: number, fields?: Record<string, string[]>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
  }

}

export type AdminMember = { id: string; name: string; role?: string; extras: string; imageUrl: string | null; imageId?: string | null; groupId: string; order: number; visible: boolean }
export type AdminGroup = { id: string; name: string; order: number; members: AdminMember[] }
export type AdminProjectSummary = { id: string; slug: string; title: string; tagline: string; heroImageUrl: string | null; memberCount?: number }
export type AdminProject = AdminProjectSummary & { overview: string; stats: Array<{ label: string; value: string }>; specs: Array<{ label: string; value: string; description?: string; icon?: string }>; sections: Array<{ title: string; description: string; bullets: string[] }>; groups: AdminGroup[] }
export type LegacyCreate = Omit<LegacyItem, 'id' | 'createdAt' | 'updatedAt' | 'photos'>
export type LegacyUpdate = Partial<LegacyCreate> & { photos?: Array<{ alt?: string; caption?: string }> }

async function request<T>(path: string, init: RequestInit = {}, authenticated = false): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (authenticated) {
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
  }

  let response: Response
  try {
    response = await fetch(`${apiUrl}${path}`, { ...init, headers })
  } catch {
    throw new ApiError('The backend could not be reached.', 0)
  }

  let payload: ApiEnvelope<T> | null = null
  try {
    payload = await response.json() as ApiEnvelope<T>
  } catch {
    payload = null
  }

  if (response.status === 401 && authenticated) {
    clearAuth()
    window.location.assign('/admin/login')
  }
  if (!response.ok) {
    throw new ApiError(payload?.message || getStatusMessage(response.status), response.status, payload?.fields)
  }
  return (payload?.data ?? payload) as T
}

function getStatusMessage(status: number) {
  if (status === 400) return 'Please check the submitted fields.'
  if (status === 403) return 'You do not have permission to perform that action.'
  if (status === 404) return 'The requested content was not found.'
  if (status === 409) return 'That content already exists.'
  if (status === 413) return 'The selected file is too large.'
  if (status === 429) return 'Too many requests. Try again shortly.'
  if (status >= 500) return 'The server encountered an error.'
  return 'Something went wrong.'
}

export const adminApi = {
  // Auth: submits credentials to POST /admin/login.
  async login(email: string, password: string) {
    return request<AuthResponse>('/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
  },
  // Auth: validates the current token with GET /admin/session.
  getSession: () => request<{ user: AdminUser }>('/admin/session', {}, true),
  // Auth: changes the password through POST /admin/password.
  changePassword: (currentPassword: string, newPassword: string) => request<void>('/admin/password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  }, true),
  // Projects/crew: lists editable projects through GET /admin/projects.
  getAdminProjects: () => request<AdminProjectSummary[]>('/admin/projects', {}, true),
  // Projects/crew: loads one project and its groups/members.
  getAdminProject: (slug: string) => request<AdminProject>(`/admin/projects/${slug}`, {}, true),
  // Projects/crew: updates project details through PATCH /admin/projects/:slug.
  updateAdminProject: (slug: string, project: Partial<AdminProject>) => request<AdminProject>(`/admin/projects/${slug}`, { method: 'PATCH', body: JSON.stringify(project) }, true),
  // Projects/crew: creates a group for the selected project.
  createGroup: (slug: string, name: string) => request(`/admin/projects/${slug}/groups`, { method: 'POST', body: JSON.stringify({ name }) }, true),
  // Projects/crew: renames a group.
  renameGroup: (id: string, name: string) => request(`/admin/groups/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }, true),
  // Projects/crew: moves a group one position up or down.
  moveGroup: (id: string, direction: 'up' | 'down') => request(`/admin/groups/${id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }, true),
  // Projects/crew: confirms deletion of a group at the API boundary.
  deleteGroup: (id: string) => request(`/admin/groups/${id}`, { method: 'DELETE', body: JSON.stringify({ confirm: true }) }, true),
  // Projects/crew: adds a member to a group.
  createMember: (groupId: string, member: Omit<AdminMember, 'id' | 'groupId' | 'order' | 'imageUrl' | 'imageId' | 'extras'> & { extras?: string }) => request<AdminMember>(`/admin/groups/${groupId}/members`, { method: 'POST', body: JSON.stringify(member) }, true),
  // Projects/crew: updates a member's fields.
  updateMember: (id: string, member: Partial<AdminMember>) => request<AdminMember>(`/admin/members/${id}`, { method: 'PATCH', body: JSON.stringify(member) }, true),
  // Projects/crew: moves a member one position up or down.
  moveMember: (id: string, direction: 'up' | 'down') => request(`/admin/members/${id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }, true),
  // Projects/crew: confirms deletion of a member at the API boundary.
  deleteMember: (id: string) => request(`/admin/members/${id}`, { method: 'DELETE', body: JSON.stringify({ confirm: true }) }, true),
  // Projects/crew: uploads a prepared JPEG as the project hero image.
  uploadProjectHero: (slug: string, file: File) => request<{ imageUrl: string }>(`/admin/projects/${slug}/hero`, { method: 'PUT', body: file, headers: { 'Content-Type': 'image/jpeg' } }, true),
  // Projects/crew: removes the project hero image.
  deleteProjectHero: (slug: string) => request(`/admin/projects/${slug}/hero`, { method: 'DELETE' }, true),
  // Projects/crew: uploads a prepared JPEG as a member photo.
  uploadMemberPhoto: (id: string, file: File) => request<{ imageUrl: string }>(`/admin/members/${id}/photo`, { method: 'PUT', body: file, headers: { 'Content-Type': 'image/jpeg' } }, true),
  // Projects/crew: removes a member photo.
  deleteMemberPhoto: (id: string) => request<{ imageUrl: null }>(`/admin/members/${id}/photo`, { method: 'DELETE' }, true),
  // Projects/crew: creates a project record.
  createProject: (project: Omit<Project, '_id'>) => request<Project>('/admin/projects', { method: 'POST', body: JSON.stringify(project) }, true),
  // Gallery: retrieves cards, optionally limited to one program.
  getGallery: (program?: GalleryItem['program']) => request<GalleryItem[]>(`/admin/gallery${program ? `?program=${program}` : ''}`, {}, true),
  // Gallery: creates a card before its photos are uploaded.
  createGallery: (item: Omit<GalleryItem, 'id' | 'photos'>) => request<GalleryItem>('/admin/gallery', { method: 'POST', body: JSON.stringify(item) }, true),
  // Gallery: updates card metadata.
  updateGallery: (id: string, item: Partial<Omit<GalleryItem, 'id' | 'photos'>>) => request<GalleryItem>(`/admin/gallery/${id}`, { method: 'PUT', body: JSON.stringify(item) }, true),
  // Gallery: deletes a card.
  deleteGallery: (id: string) => request<void>(`/admin/gallery/${id}`, { method: 'DELETE' }, true),
  // Gallery: appends a photo to a card.
  addGalleryPhoto: (id: string, file: File) => request<GalleryItem>(`/admin/gallery/${id}/photos`, { method: 'POST', body: file, headers: { 'Content-Type': file.type } }, true),
  // Gallery: removes one photo from a card.
  deleteGalleryPhoto: (id: string, photoId: string) => request<GalleryItem>(`/admin/gallery/${id}/photos/${photoId}`, { method: 'DELETE' }, true),
  // Gallery: makes the selected photo the card cover.
  coverGalleryPhoto: (id: string, photoId: string) => request<GalleryItem>(`/admin/gallery/${id}/cover/${photoId}`, { method: 'PUT' }, true),
  // Legacy: retrieves the archive entries.
  getLegacy: () => request<LegacyItem[]>('/admin/legacy', {}, true),
  // Legacy: creates an entry before its slot photos are uploaded.
  createLegacy: (entry: LegacyCreate) => request<LegacyItem>('/admin/legacy', {
    method: 'POST',
    body: JSON.stringify(entry),
  }, true),
  // Legacy: updates an entry and its photo-slot descriptions.
  updateLegacy: (id: string, entry: LegacyUpdate) => request<LegacyItem>(`/admin/legacy/${id}`, {
    method: 'PUT',
    body: JSON.stringify(entry),
  }, true),
  // Legacy: deletes an entry and its attached photos.
  deleteLegacy: (id: string) => request<void>(`/admin/legacy/${id}`, { method: 'DELETE' }, true),
  // Legacy: uploads a photo into one of the entry's numbered slots.
  uploadLegacyPhoto: (id: string, slot: number, file: File) => request<LegacyItem>(`/admin/legacy/${id}/photos/${slot}`, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type },
  }, true),
  // Legacy: removes a photo from one numbered slot.
  deleteLegacyPhoto: (id: string, slot: number) => request<LegacyItem>(`/admin/legacy/${id}/photos/${slot}`, { method: 'DELETE' }, true),
  // Events: lists events with admin registration summaries.
  getEvents: () => request<AdminEvent[]>('/admin/events', {}, true),
  // Events: manually opens or closes registration for an event.
  setRegistrationOpen: (id: string, open: boolean) => request<AdminEvent>(`/admin/events/${id}/registration`, {
    method: 'PATCH',
    body: JSON.stringify({ open }),
  }, true),
  // Events: loads event details for editing or its registration summary.
  getEvent: (id: string) => request<AdminEvent & EventFormPayload>(`/admin/events/${id}`, {}, true),
  // Events: creates an event.
  createEvent: (event: EventFormPayload) => request<AdminEvent>('/admin/events', {
    method: 'POST',
    body: JSON.stringify(event),
  }, true),
  // Events: confirms the destructive operation in the request body.
  deleteEvent: (id: string) => request<void>(`/admin/events/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirm: true }),
  }, true),
  // Registrations: filters an event's registrations by search text and status.
  getRegistrations: (id: string, search = '', status = '') => request<Registration[]>(`/admin/events/${id}/registrations?${new URLSearchParams({ ...(search ? { search } : {}), ...(status ? { status } : {}) })}`, {}, true),
  // Registrations: edits a single registration.
  updateRegistration: (id: string, registration: RegistrationPayload) => request<Registration>(`/admin/registrations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(registration),
  }, true),
  // Registrations: approves a single pending registration.
  approveRegistration: (id: string) => request<Registration>(`/admin/registrations/${id}/approve`, { method: 'POST' }, true),
  // Registrations: approves all pending registrations for one event.
  approveAll: (id: string) => request<{ approved: number }>(`/admin/events/${id}/approve-all`, { method: 'POST' }, true),
  // Registrations: confirms deletion in the request body.
  deleteRegistration: (id: string) => request<void>(`/admin/registrations/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirm: true }),
  }, true),
  // Registrations: downloads the export directly so the response headers remain available to the caller.
  downloadExport: async (id: string, includePending: boolean) => {
    const token = getToken()
    const response = await fetch(`${apiUrl}/admin/events/${id}/export${includePending ? '?includePending=true' : ''}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!response.ok) throw new ApiError('Unable to download the export.', response.status)
    return response
  },
  // Events: updates an event.
  updateEvent: (id: string, event: EventFormPayload) => request<AdminEvent & { warning?: string }>(`/admin/events/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(event),
  }, true),
  // Images: uploads a page-scoped image as multipart form data.
  uploadImage: async (page: string, file: File) => {
    const body = new FormData()
    body.append('image', file)
    return request<ImageAsset>(`/admin/upload/${page}`, { method: 'POST', body }, true)
  },
  // Connection: checks the public home endpoint without requiring an admin token.
  checkConnection: () => request('/home'),
}

export type Registration = {
  _id: string
  event: string
  fullName: string
  email: string
  mobile: string
  department?: string
  year: number
  collegeId?: string
  collegeName?: string
  teamName?: string
  members?: Array<{ fullName: string; department?: string; year: number; collegeId?: string }>
  headcount: number
  status: 'pending' | 'approved'
  registeredAt: string
}

export type RegistrationPayload = Omit<Registration, '_id' | 'event' | 'headcount' | 'status' | 'registeredAt'>

export type EventFormPayload = {
  title: string
  description: string
  image: string
  eventDate: string
  time: string
  venue: string
  allowedYears: number[]
  seatLimit: number
  closingAt: string
  published: boolean
  participation: 'individual' | 'group'
  minTeamSize?: number
  maxTeamSize?: number
  collegeOnly: boolean
}

export type User = AdminUser
