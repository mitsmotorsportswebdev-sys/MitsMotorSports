export type AdminRole = 'admin' | string

export interface AdminUser {
  id: string
  email: string
  role: AdminRole
}

export interface ImageAsset {
  url: string
  filename: string
  type?: string
  size?: number
}

export interface HomeContent {
  _id?: string
  title: string
  subtitle: string
  heroImage?: ImageAsset
  sections: unknown[]
  isPublished: boolean
}

export interface AboutContent {
  _id?: string
  title: string
  content: string
  image?: ImageAsset
  isPublished: boolean
}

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

export interface TeamMember {
  _id: string
  name: string
  role: string
  department: string
  bio: string
  image?: ImageAsset
  isPublished: boolean
  order: number
}

export interface Sponsor {
  _id: string
  name: string
  website: string
  tier: 'gold' | 'silver' | 'partner' | 'featured' | string
  image?: ImageAsset
  isPublished: boolean
  order: number
}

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

export interface LegacyAchievement {
  title: string
  description: string
}

export interface LegacyPhoto {
  imageUrl: string | null
  alt: string
  caption: string
}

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

export interface EventScheduleItem {
  time: string
  title: string
  description: string
}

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

export interface AuthResponse {
  token: string
  user: AdminUser
}

export interface ApiEnvelope<T> {
  success: boolean
  data: T
  message?: string
  fields?: Record<string, string[]>
}
