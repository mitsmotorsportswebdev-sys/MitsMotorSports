// Covers database-backed gallery routes, ordering, and image cleanup.
// Run with npm run test:integration and EVENTS_TEST_MONGODB_URI pointing to a dedicated database ending in _test.
// The _test suffix is enforced; never point this test at the real database.
import assert from 'node:assert/strict'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import test from 'node:test'
import { Gallery } from '../models/gallery-model.js'
import { Image } from '../models/team-model.js'
import { mountGalleryRoutes } from '../routes/gallery-routes.js'

const uri = process.env.EVENTS_TEST_MONGODB_URI
if (!uri) throw new Error('EVENTS_TEST_MONGODB_URI is required; refusing to run Gallery integration tests')
const databaseName = new URL(uri).pathname.replace(/^\/+/, '')
if (!databaseName.endsWith('_test')) throw new Error('EVENTS_TEST_MONGODB_URI database name must end in _test')

const app = express()
app.use(express.json())
const authenticate = (request, response, next) => {
  if (request.get('authorization') !== 'Bearer test-token') return response.status(401).json({ success: false })
  next()
}
mountGalleryRoutes(app, { Gallery, ImageModel: Image, authenticate, config: { teamRateLimitWindowMs: 60_000, teamRateLimitMax: 1000 } })
const api = request(app)
const auth = { Authorization: 'Bearer test-token' }
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// Connects to the explicitly configured test database.
test.before(async () => mongoose.connect(uri))
// Clears gallery cards and their referenced images before each case.
test.beforeEach(async () => {
  const entries = await Gallery.find({}, { photos: 1 })
  const ids = entries.flatMap((entry) => entry.photos)
  await Gallery.deleteMany({})
  if (ids.length) await Image.deleteMany({ _id: { $in: ids } })
})
// Closes the database connection after this file's tests.
test.after(async () => mongoose.disconnect())

// Creates a gallery card with stable defaults and unique test titles.
function data(overrides = {}) {
  return { ...{ program: 'gkdc', number: 1, title: `Title-${Date.now()}`, description: 'Description' }, ...overrides }
}

test('create, duplicate number, and public unpublished filtering work', async () => {
  const created = await api.post('/api/admin/gallery').set(auth).send(data())
  assert.equal(created.status, 201)
  const duplicate = await api.post('/api/admin/gallery').set(auth).send(data({ title: 'Duplicate' }))
  assert.equal(duplicate.status, 409)
  await api.post('/api/admin/gallery').set(auth).send(data({ program: 'fkdc', number: 1, published: false }))
  const publicResponse = await api.get('/api/gallery')
  assert.equal(publicResponse.status, 200)
  assert.equal(publicResponse.body.data.programs.gkdc.length, 1)
  assert.equal(publicResponse.body.data.programs.fkdc.length, 0)
})

test('public route groups published items by program and sorts by number', async () => {
  await Gallery.create([
    data({ program: 'gkdc', number: 3, title: 'Three' }),
    data({ program: 'gkdc', number: 1, title: 'One' }),
    data({ program: 'fkdc', number: 2, title: 'Two' }),
    data({ program: 'baja', number: 1, title: 'Baja One' }),
    data({ program: 'gkdc', number: 2, title: 'Hidden', published: false }),
  ])
  const response = await api.get('/api/gallery')
  assert.equal(response.status, 200)
  assert.deepEqual(response.body.data.programs.gkdc.map((item) => item.number), [1, 3])
  assert.deepEqual(response.body.data.programs.fkdc.map((item) => item.number), [2])
  assert.deepEqual(response.body.data.programs.baja.map((item) => item.number), [1])
})

// Verifies card operations remove database images when those images are no longer referenced.
test('photo add, cover, remove, cap, and item deletion clean up images', async () => {
  const created = await Gallery.create(data())
  const path = `/api/admin/gallery/${created._id}/photos`
  const photoIds = []
  for (let index = 0; index < 6; index += 1) {
    const response = await api.post(path).set(auth).set('Content-Type', 'image/png').send(Buffer.concat([png, Buffer.from([index])]))
    assert.equal(response.status, 201)
    photoIds.push((await Gallery.findById(created._id)).photos.at(-1))
  }
  assert.equal((await api.post(path).set(auth).set('Content-Type', 'image/png').send(png)).status, 409)
  const item = await Gallery.findById(created._id)
  const cover = await api.put(`/api/admin/gallery/${created._id}/cover/${item.photos[4]}`).set(auth)
  assert.equal(cover.status, 200)
  assert.equal(String((await Gallery.findById(created._id)).photos[0]), String(item.photos[4]))
  assert.equal((await api.delete(`/api/admin/gallery/${created._id}/photos/${item.photos[4]}`).set(auth)).status, 200)
  assert.equal(await Image.exists({ _id: item.photos[4] }), null)
  assert.equal((await api.delete(`/api/admin/gallery/${created._id}`).set(auth)).status, 200)
  assert.equal(await Gallery.exists({ _id: created._id }), null)
  assert.equal(await Image.countDocuments({ _id: { $in: photoIds } }), 0)
})

// Forces document saving to fail and checks the just-created image is rolled back.
test('failed photo save removes the newly stored image', async () => {
  const created = await Gallery.create(data())
  const originalSave = Gallery.prototype.save
  Gallery.prototype.save = async function saveWithFailure() { throw new Error('forced gallery save failure') }
  try {
    const response = await api.post(`/api/admin/gallery/${created._id}/photos`).set(auth).set('Content-Type', 'image/png').send(png)
    assert.equal(response.status, 500)
    assert.equal(await Image.countDocuments({}), 0)
    assert.deepEqual((await Gallery.findById(created._id)).photos, [])
  } finally {
    Gallery.prototype.save = originalSave
  }
})

test('bad ids return 400', async () => {
  assert.equal((await api.get('/api/admin/gallery/bad-id').set(auth)).status, 400)
  assert.equal((await api.post('/api/admin/gallery/bad-id/photos').set(auth)).status, 400)
  assert.equal((await api.delete('/api/admin/gallery/bad-id/photos/bad-id').set(auth)).status, 400)
  assert.equal((await api.put('/api/admin/gallery/bad-id/cover/bad-id').set(auth)).status, 400)
})
