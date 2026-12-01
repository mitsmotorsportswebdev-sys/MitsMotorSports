// Creates the Express API and mounts authentication and resource routes.
// Used by index.js and the server tests.
import bcrypt from 'bcryptjs'
import cors from 'cors'
import express from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { passwordRules, passwordRulesMessage } from './utils/password.js'
import { mountEventRoutes } from './routes/event-routes.js'
import { Event, Registration } from './models/events-model.js'
import { mountLegacyRoutes } from './routes/legacy-routes.js'
import { Legacy } from './models/legacy-model.js'
import { mountGalleryRoutes } from './routes/gallery-routes.js'
import { Gallery } from './models/gallery-model.js'
import { mountTeamRoutes } from './routes/team-routes.js'
import { Group, Image, Member, Project } from './models/team-model.js'

// Unknown emails still take the password-hash comparison path.
const dummyHash = bcrypt.hashSync('dummy-password-that-is-never-valid', 12)
const credentialsSchema = z.object({ email: z.string().trim().email() })
const passwordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string() })

function publicUser(admin) {
  return { id: String(admin._id), email: admin.email, role: admin.role }
}

function setNoStore(response) {
  response.set('Cache-Control', 'no-store')
}

function noStoreMiddleware(_request, response, next) {
  setNoStore(response)
  next()
}

// Logs server errors without exposing them to the client.
export function errorHandler(error, _request, response, _next) {
  console.error(error.message, error.stack)
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ success: false, message: 'Invalid request body' })
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ success: false, message: 'Request too large' })
  }
  return response.status(500).json({ success: false, message: 'Internal server error' })
}

export function createApp({ Admin, config, EventModel = Event, RegistrationModel = Registration }) {
  const app = express()
  app.set('trust proxy', config.trustProxy)
  app.use(helmet())
  app.use(cors({ origin: config.clientUrl, credentials: false }))
  app.use(['/api/admin/login', '/api/admin/password', '/api/admin/logout'], express.json({ limit: '2kb' }))
  app.use(express.json({ limit: '20kb' }))

  // Login is limited to 5 attempts per minute per client.
  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many login attempts. Try again shortly.' },
  })
  const passwordChangeIpLimiter = rateLimit({
    windowMs: config.passwordChangeIpWindowMs,
    limit: config.passwordChangeIpLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many password-change attempts. Try again shortly.' },
  })
  const passwordChangeAccountLimiter = rateLimit({
    windowMs: config.passwordChangeAccountWindowMs,
    limit: config.passwordChangeAccountLimit,
    keyGenerator: (request) => String(request.admin._id),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many password-change attempts. Try again shortly.' },
  })
  let passwordChangeBusy = false

  // POST /api/admin/login — public; verifies credentials and returns an admin token.
  app.post('/api/admin/login', noStoreMiddleware, loginLimiter, async (request, response) => {
    const invalidLogin = () => response.status(401).json({ success: false, message: 'Invalid email or password.' })
    const password = request.body?.password
    if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 72) return invalidLogin()
    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) return response.status(400).json({ success: false, message: 'Please provide a valid email and password.' })
    const email = parsed.data.email.toLowerCase()
    const admin = await Admin.findOne({ email: config.adminEmail })
    const hash = admin && email === config.adminEmail ? admin.passwordHash : dummyHash
    const passwordMatches = await bcrypt.compare(password, hash)
    if (!admin || email !== config.adminEmail || !passwordMatches || admin.role !== 'admin') {
      return invalidLogin()
    }
    const token = jwt.sign({
      sub: String(admin._id),
      role: 'admin',
      passwordChangedAt: admin.passwordChangedAt.getTime(),
      tokenVersion: admin.tokenVersion ?? 0,
    }, config.jwtSecret, { expiresIn: config.jwtExpiresIn })
    return response.json({ success: true, data: { token, user: publicUser(admin) } })
  })

  // Checks the signed token against the current admin, password timestamp, and revocation version.
  async function authenticate(request, response, next) {
    const header = request.get('authorization')
    if (!header?.startsWith('Bearer ')) return response.status(401).json({ success: false, message: 'Authentication required.' })
    try {
      const payload = jwt.verify(header.slice(7), config.jwtSecret)
      if (typeof payload !== 'object' || payload.role !== 'admin' || !payload.sub
        || !Number.isInteger(payload.tokenVersion) || payload.tokenVersion < 0) throw new Error('Invalid token')
      const admin = await Admin.findById(payload.sub)
      if (!admin || admin.role !== 'admin'
        || (admin.tokenVersion ?? 0) !== payload.tokenVersion
        || admin.passwordChangedAt.getTime() !== payload.passwordChangedAt) throw new Error('Invalid token')
      request.admin = admin
      next()
    } catch {
      return response.status(401).json({ success: false, message: 'Session is invalid or expired.' })
    }
  }

  // GET /api/admin/session — admin; returns the current authenticated user.
  app.get('/api/admin/session', noStoreMiddleware, authenticate, (request, response) => {
    return response.json({ success: true, data: { user: publicUser(request.admin) } })
  })

  // POST /api/admin/logout — admin; increments tokenVersion to revoke sessions on every device.
  app.post('/api/admin/logout', noStoreMiddleware, authenticate, async (request, response) => {
    const admin = await Admin.findOneAndUpdate(
      { _id: request.admin._id },
      { $inc: { tokenVersion: 1 } },
      { new: true },
    )
    if (!admin) return response.status(401).json({ success: false, message: 'Session is invalid or expired.' })
    return response.json({ success: true, message: 'Logged out successfully.' })
  })

  // POST /api/admin/password — admin; changing the password invalidates older tokens.
  app.post('/api/admin/password', noStoreMiddleware, passwordChangeIpLimiter, authenticate, passwordChangeAccountLimiter, async (request, response) => {
    const parsed = passwordSchema.safeParse(request.body)
    if (!parsed.success) return response.status(400).json({ success: false, message: 'Please provide both current and new passwords.' })
    const { currentPassword, newPassword } = parsed.data
    if (Buffer.byteLength(currentPassword, 'utf8') > 72) {
      return response.status(400).json({ success: false, message: 'Current password is invalid.' })
    }
    if (!passwordRules(newPassword)) return response.status(400).json({ success: false, message: passwordRulesMessage })
    if (passwordChangeBusy) return response.status(429).json({ success: false, message: 'A password change is already in progress.' })

    passwordChangeBusy = true
    try {
      const currentMatches = await bcrypt.compare(currentPassword, request.admin.passwordHash)
      if (!currentMatches) return response.status(400).json({ success: false, message: 'Current password is incorrect.' })
      if (await bcrypt.compare(newPassword, request.admin.passwordHash)) {
        return response.status(400).json({ success: false, message: 'New password must differ from the current password.' })
      }
      const passwordHash = await bcrypt.hash(newPassword, 12)
      const minimumChangedAt = request.admin.passwordChangedAt.getTime() + 1
      const passwordChangedAt = new Date(Math.max(Date.now(), minimumChangedAt))
      const admin = await Admin.findOneAndUpdate(
        { _id: request.admin._id },
        { $set: { passwordHash, passwordChangedAt }, $inc: { tokenVersion: 1 } },
        { new: true },
      )
      if (!admin) return response.status(401).json({ success: false, message: 'Session is invalid or expired.' })
      return response.json({ success: true, message: 'Password changed successfully.' })
    } finally {
      passwordChangeBusy = false
    }
  })

  mountEventRoutes(app, {
    Event: EventModel,
    Registration: RegistrationModel,
    config, authenticate,
  })
  mountLegacyRoutes(app, { LegacyModel: Legacy, ImageModel: Image, authenticate, config })
  mountTeamRoutes(app, { ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image, authenticate, config })
  mountGalleryRoutes(app, { GalleryModel: Gallery, ImageModel: Image, authenticate })

  app.use(errorHandler)

  return app
}
