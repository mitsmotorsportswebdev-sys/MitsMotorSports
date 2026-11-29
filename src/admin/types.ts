// Shared client-side shapes for admin screens; these mirror the backend models and API responses.
export type AdminRole = 'admin' | string

// Mirrors the admin identity returned by the authentication endpoints.
export interface AdminUser {
  id: string
  email: string
  role: AdminRole
}

// Mirrors image metadata returned by the admin image upload endpoint.
export interface ImageAsset {
  url: string
  filename: string
  type?: string
  size?: number
}

// Mirrors the project summary fields returned by the project API.
export interface Project {
  _id: string
  slug: string
  name: string
  description: string
  category: string
  image?: ImageAsset
  isPublished: boolean
  order: number
}

// Mirrors a gallery card; the backend caps each card at six photos.
export interface GalleryItem {
  id: string
  program: 'gkdc' | 'fkdc' | 'baja'
  number: number
  title: string
  description: string
  caption?: string | null
  year?: number | null
  photos: string[]
  published: boolean
}

// Mirrors one achievement in a Legacy entry; the backend limits the list to ten.
export interface LegacyAchievement {
  title: string
  description: string
}

// Mirrors one of the three fixed photo slots in a Legacy entry.
export interface LegacyPhoto {
  imageUrl: string | null
  alt: string
  caption: string
}

// Mirrors the Legacy backend model, including its fixed three-photo array.
export interface LegacyItem {
  id: string
  year: number
  season: string
  competition: string
  location: string
  result: string
  achievements: LegacyAchievement[]
  photos: LegacyPhoto[]
  visible: boolean
  createdAt?: string
  updatedAt?: string
}

// Mirrors one scheduled item within an event.
export interface EventScheduleItem {
  time: string
  title: string
  description: string
}

// Mirrors the event fields accepted by the create and update endpoints.
export interface EventPayload {
  slug: string
  category: string
  title: string
  tagline: string
  description: string
  image: string
  eventDate: string
  time: string
  venue: string
  location: string
  address: string
  entryFee: string
  eventType: string
  eligibility: string
  highlights: string[]
  rules: string[]
  eligibilityDetails: string[]
  schedule: EventScheduleItem[]
  venueDescription: string
  seatLimit: number
  closingAt: string
  registrationOpen: boolean
  published: boolean
}

// Mirrors the admin event response, including derived registration counts and state.
export interface AdminEvent extends Omit<EventPayload, 'closingAt'> {
  _id?: string
  id?: string
  date?: string
  closingAt: string
  seatsLeft?: number
  registrationState?: 'open' | 'full-waiting-list' | 'closed' | 'ended'
  ended?: boolean
  confirmedCount: number
  waitlistCount: number
  needsContactingCount: number
  registrationsDeleteAt?: string
  retentionDays?: number
}

// Mirrors the login response returned by the admin authentication endpoint.
export interface AuthResponse {
  token: string
  user: AdminUser
}

// Mirrors the standard API response envelope used by admin requests.
export interface ApiEnvelope<T> {
  success: boolean
  data: T
  message?: string
  fields?: Record<string, string[]>
}
