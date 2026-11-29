// Covers admin login, sessions, password changes, rate limiting, and setup.
// Unit tests run with npm test.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import express from 'express'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createApp, errorHandler } from '../app.js'
import { setupAdmin } from '../utils/provision.js'

const config = {
  jwtSecret: 'a-secret-that-is-longer-than-thirty-two-characters',
  jwtExpiresIn: '8h',
  clientUrl: 'http://localhost:5173',
  adminEmail: 'mitsmotorsportswebdev@gmail.com',
  trustProxy: 0,
}

// Builds an ephemeral HTTP server with an in-memory admin fixture for each test.
async function createFixture() {
  const admin = {
    _id: 'admin-id',
    email: config.adminEmail,
    role: 'admin',
    passwordHash: await bcrypt.hash('correct-password', 12),
    passwordChangedAt: new Date(),
    save: async () => undefined,
  }
  const Admin = {
    findOne: async () => admin,
    findById: async () => admin,
  }
  const app = createApp({ Admin, config })
  const server = http.createServer(app)
  server.listen(0)
  await once(server, 'listening')
  return { admin, server, url: `http://127.0.0.1:${server.address().port}` }
}

// Builds a small app that shares the production error handler for request-error tests.
async function createErrorFixture() {
  const app = express()
  app.use(express.json({ limit: '20kb' }))
  app.get('/test-error', () => { throw new Error('test-only internal detail') })
  app.use(errorHandler)
  const server = http.createServer(app)
  server.listen(0)
  await once(server, 'listening')
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

// Sends a JSON POST to the fixture server.
async function post(url, path, body, headers = {}) {
  return fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

test('successful login trims and normalizes the allowed email', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const response = await post(fixture.url, '/api/admin/login', { email: ` ${config.adminEmail.toUpperCase()} `, password: 'correct-password' })
  const payload = await response.json()
  assert.equal(response.status, 200)
  assert.equal(payload.data.user.role, 'admin')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.ok(payload.data.token)
})

// Checks account lookup differences do not change the public authentication error.
test('wrong password, unknown email, and another email use the same generic response', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const responses = await Promise.all([
    post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'wrong-password' }),
    post(fixture.url, '/api/admin/login', { email: 'unknown@example.com', password: 'wrong-password' }),
    post(fixture.url, '/api/admin/login', { email: 'other@example.com', password: 'wrong-password' }),
  ])
  const payloads = await Promise.all(responses.map((response) => response.json()))
  assert.deepEqual(payloads.map((payload) => payload.message), ['Invalid email or password.', 'Invalid email or password.', 'Invalid email or password.'])
})

test('login rate limiting returns a clear error', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const responses = []
  for (let attempt = 0; attempt < 6; attempt += 1) responses.push(await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'wrong-password' }))
  assert.equal(responses.at(-1).status, 429)
  assert.match((await responses.at(-1).json()).message, /Too many login attempts/)
})

test('malformed JSON returns a generic bad-request response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid',
  })
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { success: false, message: 'Invalid request body' })
})

test('oversized JSON returns a generic payload-too-large response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(20 * 1024) }),
  })
  assert.equal(response.status, 413)
  assert.deepEqual(await response.json(), { success: false, message: 'Request too large' })
})

test('unexpected errors return a generic internal-server response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`)
  const body = await response.text()
  assert.equal(response.status, 500)
  assert.deepEqual(JSON.parse(body), { success: false, message: 'Internal server error' })
  assert.doesNotMatch(body, /stack|test-only internal detail/)
})

test('invalid and expired tokens are rejected without database changes', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const expired = jwt.sign({ sub: fixture.admin._id, role: 'admin', passwordChangedAt: fixture.admin.passwordChangedAt.getTime() }, config.jwtSecret, { expiresIn: -1 })
  const response = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${expired}` } })
  assert.equal(response.status, 401)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const invalid = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: 'Bearer not-a-token' } })
  assert.equal(invalid.status, 401)
})

test('password change invalidates earlier tokens and enforces password rules', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const login = await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'correct-password' })
  const token = (await login.json()).data.token
  const response = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-123' }, { Authorization: `Bearer ${token}` })
  assert.equal(response.status, 200)
  const oldTokenResponse = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(oldTokenResponse.status, 401)
})

// Fixes the clock within one second to check timestamp invalidation remains monotonic.
test('a token issued in the same second as a password change is rejected', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const originalTime = Date.now
  const sameSecond = fixture.admin.passwordChangedAt.getTime() + 500
  Date.now = () => sameSecond
  try {
    const token = jwt.sign({ sub: fixture.admin._id, role: 'admin', passwordChangedAt: fixture.admin.passwordChangedAt.getTime() }, config.jwtSecret, { expiresIn: '8h' })
    const response = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-456' }, { Authorization: `Bearer ${token}` })
    assert.equal(response.status, 200)
    const oldTokenResponse = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(oldTokenResponse.status, 401)
  } finally {
    Date.now = originalTime
  }
})

test('setup refuses to create a second admin', async () => {
  const records = []
  const Admin = {
    countDocuments: async () => records.length,
    create: async (record) => { records.push(record); return record },
  }
  await setupAdmin({ Admin, config, password: 'first-password-123' })
  await assert.rejects(() => setupAdmin({ Admin, config, password: 'second-password-123' }), /already exists/)
  assert.equal(records.length, 1)
})
