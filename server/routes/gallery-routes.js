// Implements public gallery reads and authenticated gallery-card management.
// Mounted by app.js; images are stored through the shared team image model.
import express from 'express'
import { z } from 'zod'
import { Gallery } from '../models/gallery-model.js'
import { Image } from '../models/team-model.js'
import { idSchema, imageType } from '../utils/team-utils.js'

const programs = ['gkdc', 'fkdc', 'baja']
const programSchema = z.enum(programs)
const createSchema = z.strictObject({
  program: programSchema,
  number: z.number().int().min(1),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(200).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  published: z.boolean().optional(),
})
const updateSchema = createSchema.partial()

function error(response, status, message, fields) {
  return response.status(status).json({ success: false, message, ...(fields ? { fields } : {}) })
}

function parsed(schema, body, response) {
  const result = schema.safeParse(body)
  if (!result.success) {
    error(response, 400, 'Please correct the highlighted fields.', result.error.flatten().fieldErrors)
    return null
  }
  return result.data
}

function validId(value) {
  return idSchema(value)
}

function absoluteImageUrl(request, id) {
  return id ? `${request.protocol}://${request.get('host')}/api/images/${id}` : null
}

function output(request, entry, includePublished = false) {
  return {
    id: String(entry._id),
    program: entry.program,
    number: entry.number,
    title: entry.title,
    description: entry.description,
    caption: entry.caption ?? null,
    year: entry.year ?? null,
    photos: entry.photos.map((photo) => absoluteImageUrl(request, photo)),
    ...(includePublished ? { published: entry.published } : {}),
  }
}

function duplicate(response) {
  return error(response, 409, 'Number already used in this program.')
}

function handleSaveError(response, saveError) {
  if (saveError?.code === 11000) return duplicate(response)
  if (saveError?.name === 'ValidationError') return error(response, 400, 'Please correct the highlighted fields.')
  throw saveError
}

async function findEntry(id, response) {
  if (!validId(id)) {
    error(response, 400, 'Invalid gallery item id.')
    return null
  }
  const entry = await Gallery.findById(id)
  if (!entry) {
    error(response, 404, 'Gallery item not found.')
    return null
  }
  return entry
}

export function mountGalleryRoutes(app, { GalleryModel = Gallery, ImageModel = Image, authenticate }) {
  // Image uploads accept JPEG, PNG, and WebP bodies up to 400 KB.
  const rawImage = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '400kb' })

  // GET /api/gallery: public; returns published cards grouped by program.
  app.get('/api/gallery', async (request, response) => {
    const entries = await GalleryModel.find({ published: true }).sort({ number: 1 })
    const grouped = { gkdc: [], fkdc: [], baja: [] }
    entries.forEach((entry) => grouped[entry.program].push(output(request, entry)))
    return response.set('Cache-Control', 'no-cache').json({ success: true, data: { programs: grouped } })
  })

  app.use('/api/admin/gallery', (request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  app.use('/api/admin/gallery/:id', (request, response, next) => {
    if (!validId(request.params.id)) return error(response, 400, 'Invalid gallery item id.')
    next()
  })
  app.use('/api/admin/gallery/:id/photos/:photoId', (request, response, next) => {
    if (!validId(request.params.photoId)) return error(response, 400, 'Invalid gallery photo id.')
    next()
  })

  // GET /api/admin/gallery: admin; lists cards, optionally filtered by program.
  app.get('/api/admin/gallery', authenticate, async (request, response) => {
    const filter = {}
    if (request.query.program !== undefined) {
      const parsedProgram = programSchema.safeParse(request.query.program)
      if (!parsedProgram.success) return error(response, 400, 'Invalid gallery program.')
      filter.program = parsedProgram.data
    }
    const entries = await GalleryModel.find(filter).sort({ program: 1, number: 1 })
    return response.json({ success: true, data: entries.map((entry) => output(request, entry, true)) })
  })

  // POST /api/admin/gallery: admin; creates a card.
  app.post('/api/admin/gallery', authenticate, async (request, response) => {
    const data = parsed(createSchema, request.body, response)
    if (!data) return
    try {
      const entry = await GalleryModel.create(data)
      return response.status(201).json({ success: true, data: output(request, entry, true) })
    } catch (saveError) {
      return handleSaveError(response, saveError)
    }
  })

  // PUT /api/admin/gallery/:id: admin; updates a card.
  app.put('/api/admin/gallery/:id', authenticate, async (request, response) => {
    const entry = await findEntry(request.params.id, response)
    if (!entry) return
    const data = parsed(updateSchema, request.body, response)
    if (!data) return
    Object.assign(entry, data)
    try {
      await entry.save()
      return response.json({ success: true, data: output(request, entry, true) })
    } catch (saveError) {
      return handleSaveError(response, saveError)
    }
  })

  // DELETE /api/admin/gallery/:id: admin; removes a card and its stored images.
  app.delete('/api/admin/gallery/:id', authenticate, async (request, response) => {
    const entry = await findEntry(request.params.id, response)
    if (!entry) return
    const imageIds = entry.photos.slice()
    await entry.deleteOne()
    if (imageIds.length) await ImageModel.deleteMany({ _id: { $in: imageIds } })
    return response.json({ success: true })
  })

  // POST /api/admin/gallery/:id/photos: admin; adds a photo, up to six per card.
  app.post('/api/admin/gallery/:id/photos', authenticate, rawImage, async (request, response) => {
    const entry = await findEntry(request.params.id, response)
    if (!entry) return
    if (entry.photos.length >= 6) return error(response, 409, 'A gallery item can have at most 6 photos.')
    if (!Buffer.isBuffer(request.body)) return error(response, 415, 'A JPEG, PNG, or WebP image is required.')
    if (request.body.length > 400 * 1024) return error(response, 413, 'Image is too large.')
    const detected = imageType(request.body)
    if (!detected || detected !== request.get('content-type')) return error(response, 415, 'Image bytes do not match the declared image type.')
    const image = await ImageModel.create({ data: request.body, contentType: detected, size: request.body.length })
    try {
      entry.photos.push(image._id)
      await entry.save()
    } catch (saveError) {
      await ImageModel.deleteOne({ _id: image._id })
      return handleSaveError(response, saveError)
    }
    return response.status(201).json({ success: true, data: output(request, entry, true) })
  })

  // DELETE /api/admin/gallery/:id/photos/:photoId: admin; removes a photo and its stored image.
  app.delete('/api/admin/gallery/:id/photos/:photoId', authenticate, async (request, response) => {
    const entry = await findEntry(request.params.id, response)
    if (!entry) return
    const index = entry.photos.findIndex((photo) => String(photo) === request.params.photoId)
    if (index < 0) return error(response, 404, 'Gallery photo not found.')
    const [imageId] = entry.photos.splice(index, 1)
    await entry.save()
    await ImageModel.deleteOne({ _id: imageId })
    return response.json({ success: true, data: output(request, entry, true) })
  })

  // PUT /api/admin/gallery/:id/cover/:photoId: admin; moves the selected photo to the first slot.
  app.put('/api/admin/gallery/:id/cover/:photoId', authenticate, async (request, response) => {
    const entry = await findEntry(request.params.id, response)
    if (!entry) return
    const index = entry.photos.findIndex((photo) => String(photo) === request.params.photoId)
    if (index < 0) return error(response, 404, 'Gallery photo not found.')
    if (index > 0) entry.photos.unshift(...entry.photos.splice(index, 1))
    await entry.save()
    return response.json({ success: true, data: output(request, entry, true) })
  })
}
