// Covers gallery model constraints and route validation/authentication.
// Unit tests run with npm test.
import assert from 'node:assert/strict'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import test from 'node:test'
import { Gallery } from '../models/gallery-model.js'
import { mountGalleryRoutes } from '../routes/gallery-routes.js'

const valid = { program: 'gkdc', number: 1, title: 'Title', description: 'Description' }

test('Gallery model validates fields and photo cap', () => {
  assert.equal(new Gallery(valid).validateSync(), undefined)
  assert.ok(new Gallery({ ...valid, program: 'other' }).validateSync().errors.program)
  assert.ok(new Gallery({ ...valid, number: 0 }).validateSync().errors.number)
  assert.ok(new Gallery({ ...valid, title: 'x'.repeat(81) }).validateSync().errors.title)
  assert.ok(new Gallery({ ...valid, description: 'x'.repeat(121) }).validateSync().errors.description)
  assert.ok(new Gallery({ ...valid, caption: 'x'.repeat(201) }).validateSync().errors.caption)
  assert.ok(new Gallery({ ...valid, year: 1999 }).validateSync().errors.year)
  assert.ok(new Gallery({ ...valid, photos: Array.from({ length: 7 }, () => new mongoose.Types.ObjectId()) }).validateSync().errors.photos)
})

test('Gallery model defaults published and photos', () => {
  const entry = new Gallery(valid)
  assert.equal(entry.published, true)
  assert.deepEqual(entry.photos, [])
})

test('Gallery admin routes reject unknown programs and invalid ids', async () => {
  const app = express()
  app.use(express.json())
  mountGalleryRoutes(app, { GalleryModel: {}, ImageModel: {}, authenticate: (_request, _response, next) => next() })
  assert.equal((await request(app).post('/api/admin/gallery').send({ ...valid, program: 'other' })).status, 400)
  assert.equal((await request(app).get('/api/admin/gallery/not-an-id')).status, 400)
  assert.equal((await request(app).delete('/api/admin/gallery/not-an-id/photos/not-an-id')).status, 400)
})

test('Gallery admin routes require authentication', async () => {
  const app = express()
  const authenticate = (_request, response) => response.status(401).json({ success: false })
  mountGalleryRoutes(app, { GalleryModel: {}, ImageModel: {}, authenticate })
  assert.equal((await request(app).get('/api/admin/gallery')).status, 401)
  assert.equal((await request(app).post('/api/admin/gallery')).status, 401)
})

test('Gallery create reports duplicate numbers as 409', async () => {
  const app = express()
  app.use(express.json())
  const Model = { create: async () => { const error = new Error('duplicate'); error.code = 11000; throw error } }
  mountGalleryRoutes(app, { GalleryModel: Model, ImageModel: {}, authenticate: (_request, _response, next) => next() })
  const response = await request(app).post('/api/admin/gallery').send(valid)
  assert.equal(response.status, 409)
  assert.equal(response.body.message, 'Number already used in this program.')
})
